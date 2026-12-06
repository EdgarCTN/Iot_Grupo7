import { telemetrySchema } from './api/schemas.js';
import { filterReading } from './core/filter.js';
import { linearTrend, etaToThreshold } from './core/trend.js';
import { classify, STATUS } from './core/status.js';
import { advanceWindow, measurementTime, temporalDisposition } from './core/time.js';
import { resolveForecast } from './core/forecast.js';
import { compareShadow, loadRidge } from './core/ridge.js';
import { nextActuators } from './core/actuators.js';
import { trackAlert } from './core/alerts.js';
import { isOnline } from './core/device.js';
import { toApi, alertToApi } from './db.js';

const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;

/** validar -> filtrar -> tendencia -> estado -> guardar -> emitir. Comun a simulador, MQTT y HTTP. */
export class Pipeline {
  constructor({ db, bus, config }) {
    this.db = db;
    this.bus = bus;
    const demo = config.dataSource === 'simulator' || config.dataSource === 'replay';
    this.expectedMs = (demo ? config.simIntervalSeconds : config.deviceIntervalSeconds) * 1000;
    this.measurementMs = (demo ? config.simStepMinutes * 60 : config.deviceIntervalSeconds) * 1000;
    this.now = config.now ?? Date.now;
    this.predictor = config.predictor;
    this.ridge = config.ridge ?? loadRidge();
    this.devices = new Map(); // id -> {lastSeenMs, online}
    this.states = new Map(); // id -> {window, fan, streak, open}
    this.timer = null;
    for (const d of db.devices()) this.devices.set(d.device_id, { lastSeenMs: 0, online: false });
  }

  #state(id) {
    let st = this.states.get(id);
    if (!st) {
      const rows = this.db.lastReadings(id, 50);
      const last = rows.at(-1);
      st = {
        window: [...new Map(rows.map((row) => [row.t, row])).values()].reduce((points, r) => advanceWindow(points, { t: r.t, v: r.co2_ppm },
          this.measurementMs, r.quality === 'gap').points, []),
        last,
        fan: !!last?.fan,
        streak: last?.streak ?? 0,
        open: this.db.openAlert(id),
      };
      this.states.set(id, st);
    }
    return st;
  }

  #discard(device_id, reason) {
    const id = typeof device_id === 'string' && /^[\w.-]{1,64}$/.test(device_id) ? device_id : null;
    this.db.insertDiscard({ device_id: id, reason, payload: null });
  }

  #status(id, online, emit) {
    if (emit) this.bus.emit('device_status', { device_id: id, online, last_seen: this.db.latest(id)?.ts ?? null });
  }

  setDeviceState(id, online, emit = true) {
    let d = this.devices.get(id);
    if (!d) { d = { lastSeenMs: 0, online: false }; this.devices.set(id, d); }
    if (online) d.lastSeenMs = this.now();
    if (d.online !== online) { d.online = online; this.#status(id, online, emit); }
  }

  deviceList() {
    return this.db.devices().map((d) => ({ ...d, online: this.devices.get(d.device_id)?.online ?? false }));
  }

  startMonitor(everyMs = 1000) {
    this.timer = setInterval(() => {
      const now = this.now();
      for (const [id, d] of this.devices) {
        if (d.online && !isOnline(d.lastSeenMs, now, this.expectedMs)) this.setDeviceState(id, false);
      }
    }, everyMs);
  }

  stopMonitor() { clearInterval(this.timer); }

  resetWindow(id) { this.#state(id).reset = true; }

  /** @returns {{ok: true, reading: object} | {ok: false, reason: string, detail: string}} */
  ingest(raw, { source = 'unknown', emit = true, simulation = null, replay = null } = {}) {
    const parsed = telemetrySchema.safeParse(raw);
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join('.') || 'cuerpo'}: ${i.message}`).join('; ');
      this.#discard(raw?.device_id, `esquema: ${detail}`);
      return { ok: false, reason: 'esquema', detail };
    }
    const p = parsed.data;
    const id = p.device_id;
    const f = filterReading(p);
    if (!f.ok) {
      const detail = f.reasons.join('; ');
      this.#discard(id, `rango: ${detail}`);
      return { ok: false, reason: 'rango', detail };
    }

    const received = this.now();
    const time = measurementTime(p.ts, received);
    if (!time) {
      this.#discard(id, 'timestamp inválido');
      return { ok: false, reason: 'timestamp', detail: 'Formato ISO 8601 con zona requerido' };
    }
    const { t, clock } = time;
    const simulated = source === 'seed' || source === 'simulator' || source === 'replay';
    const st = this.#state(id);
    const disposition = temporalDisposition({ t, received, last: st.last?.t, cadenceMs: this.measurementMs, simulated });
    if (disposition === 'future' || this.db.hasReadingAt(id, t)) {
      const reason = disposition === 'future' ? 'future' : 'duplicate';
      this.#discard(id, reason);
      return { ok: false, reason, detail: reason === 'future' ? 'Fecha futura' : 'Marca ya registrada para este dispositivo' };
    }

    const common = {
      device_id: id, ts: new Date(t).toISOString(), t, received_t: received, clock, disposition,
      co2_ppm: p.co2_ppm, temp_c: p.temp_c, hum_pct: p.hum_pct, mq135: p.mq135 ?? null, source,
      simulation: simulation || replay ? JSON.stringify(simulation ?? replay) : null,
    };
    if (disposition !== 'live') {
      const row = { ...common, status: 'Histórica', trend: 0, eta_min: null, led: 'verde',
        buzzer: 0, fan: 0, streak: 0, quality: disposition, decision: null, forecast: null };
      this.db.insertReading(row);
      return { ok: true, reading: toApi(row) };
    }

    const s = this.db.settings();
    const snapshot = JSON.stringify(s);
    const reset = st.reset || st.last?.clock && st.last.clock !== clock
      || st.last?.received_t != null && received - st.last.received_t > 2 * this.expectedMs;
    const { points: window, quality } = advanceWindow(st.window, { t, v: p.co2_ppm }, this.measurementMs, reset);
    const trend = window.length >= s.trend_n ? linearTrend(window.slice(-s.trend_n)) : 0;
    const etaRaw = etaToThreshold(p.co2_ppm, s.threshold_ppm, trend);
    const eta = etaRaw === null ? null : r1(etaRaw);
    const forecast = resolveForecast({
      device_id: id, reference_at: t, cadence_ms: this.measurementMs, quality,
      threshold: s.threshold_ppm, min_points: s.trend_n,
      environment: { temp_c: p.temp_c, hum_pct: p.hum_pct },
      window: window.slice(-s.trend_n).map(({ t: timestamp, v: co2 }) => ({ timestamp, co2 })),
    }, this.predictor, simulated ? t : received);
    const status = classify({ co2: p.co2_ppm, trend, eta }, s);
    const decision = status !== STATUS.ALERT ? null : p.co2_ppm >= s.threshold_ppm ? 'reactive' : 'preventive';
    const ridgeWindow = [...(reset || quality === 'gap' || st.last?.source !== source ? [] : st.ridgeWindow ?? []),
      { timestamp: t, co2: p.co2_ppm }].slice(-4);
    const logicalNow = simulated ? t : received;
    let ridge;
    try {
      ridge = this.ridge.predict({ window: ridgeWindow, reference_at: t,
        cadence_ms: this.measurementMs, quality }, logicalNow);
    } catch {
      ridge = { ...this.ridge.status, available: false, reference_at: t, prediction_at: logicalNow,
        valid_until: null, quality, window_points: ridgeWindow.length, concentrations: [], crossing: null,
        reason: 'predictor_error' };
    }
    const provenance = source === 'replay' ? 'third_party_replay' : simulated ? 'simulated' : 'unverified_telemetry';
    const displayExpiry = (result) => result.available ? (simulated ? received + this.expectedMs : result.valid_until) : null;
    forecast.provenance = ridge.provenance = provenance;
    forecast.display_valid_until = displayExpiry(forecast);
    ridge.display_valid_until = displayExpiry(ridge);
    forecast.threshold_ppm = s.threshold_ppm;
    forecast.ridge = ridge;
    forecast.comparison = compareShadow(ridge, forecast, decision, s.threshold_ppm);
    const act = nextActuators({ fan: st.fan, streak: quality === 'gap' ? 0 : st.streak }, { status, co2: p.co2_ppm }, s);
    const settingsChanged = st.open?.decision_settings && st.open.decision_settings !== snapshot;
    const priorClosed = st.open && (quality === 'gap' || settingsChanged) ? {
      ...st.open, end_t: Math.max(st.open.start_t, st.last?.t ?? t),
      close_reason: quality === 'gap' ? 'gap' : 'settings_changed',
    } : null;
    const al = trackAlert(priorClosed ? null : st.open, { status, t, co2: p.co2_ppm, eta, threshold: s.threshold_ppm, device_id: id });
    if (al.opened) Object.assign(al.event, { trigger: decision, decision_settings: snapshot });

    const row = {
      ...common, trend: r2(trend), eta_min: eta, status, quality, decision, forecast: JSON.stringify(forecast),
      led: act.led, buzzer: act.buzzer ? 1 : 0, fan: act.fan ? 1 : 0, streak: act.streak,
    };

    this.db.tx(() => {
      this.db.insertReading(row);
      this.db.upsertDevice(id, row.ts, t, source);
      if (priorClosed) this.db.updateAlert(priorClosed);
      if (al.opened) al.event.id = this.db.insertAlert(al.event);
      else if (al.closed || al.changed) this.db.updateAlert(al.event);
    });

    st.window = window;
    st.ridgeWindow = ridgeWindow;
    st.last = row;
    st.reset = false;
    st.fan = act.fan;
    st.streak = act.streak;
    st.open = al.current;
    this.setDeviceState(id, true, emit);

    const reading = toApi(row);
    if (emit) {
      this.bus.emit('reading', reading);
      if (priorClosed) this.bus.emit('alert', { action: 'close', alert: alertToApi(priorClosed) });
      if (al.opened) this.bus.emit('alert', { action: 'open', alert: alertToApi(al.event) });
      if (al.closed) this.bus.emit('alert', { action: 'close', alert: alertToApi(al.event) });
    }
    return { ok: true, reading };
  }
}
