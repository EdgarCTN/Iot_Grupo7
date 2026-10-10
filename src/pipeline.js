import { telemetrySchema } from './api/schemas.js';
import { filterReading } from './core/filter.js';
import { linearTrend, etaToThreshold } from './core/trend.js';
import { classify } from './core/status.js';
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
    this.expectedMs = (config.dataSource === 'simulator' ? config.simIntervalSeconds : config.deviceIntervalSeconds) * 1000;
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
        window: rows.map((r) => ({ t: r.t, v: r.co2_ppm })),
        fan: !!last?.fan,
        streak: last?.streak ?? 0,
        open: this.db.openAlert(id),
      };
      this.states.set(id, st);
    }
    return st;
  }

  #discard(device_id, reason, raw) {
    let payload = null;
    try { payload = JSON.stringify(raw)?.slice(0, 500) ?? null; } catch { /* ignorar */ }
    this.db.insertDiscard({ device_id: typeof device_id === 'string' ? device_id : null, reason, payload });
  }

  #status(id, online, emit) {
    if (emit) this.bus.emit('device_status', { device_id: id, online, last_seen: this.db.latest(id)?.ts ?? null });
  }

  setDeviceState(id, online, emit = true) {
    let d = this.devices.get(id);
    if (!d) { d = { lastSeenMs: 0, online: false }; this.devices.set(id, d); }
    if (online) d.lastSeenMs = Date.now();
    if (d.online !== online) { d.online = online; this.#status(id, online, emit); }
  }

  deviceList() {
    return this.db.devices().map((d) => ({ ...d, online: this.devices.get(d.device_id)?.online ?? false }));
  }

  startMonitor(everyMs = 1000) {
    this.timer = setInterval(() => {
      const now = Date.now();
      for (const [id, d] of this.devices) {
        if (d.online && !isOnline(d.lastSeenMs, now, this.expectedMs)) this.setDeviceState(id, false);
      }
    }, everyMs);
  }

  stopMonitor() { clearInterval(this.timer); }

  /** @returns {{ok: true, reading: object} | {ok: false, reason: string, detail: string}} */
  ingest(raw, { source = 'unknown', emit = true } = {}) {
    const parsed = telemetrySchema.safeParse(raw);
    if (!parsed.success) {
      const detail = parsed.error.issues.map((i) => `${i.path.join('.') || 'cuerpo'}: ${i.message}`).join('; ');
      this.#discard(raw?.device_id, `esquema: ${detail}`, raw);
      return { ok: false, reason: 'esquema', detail };
    }
    const p = parsed.data;
    const id = p.device_id;
    this.setDeviceState(id, true, emit);

    const f = filterReading(p);
    if (!f.ok) {
      const detail = f.reasons.join('; ');
      this.#discard(id, `rango: ${detail}`, raw);
      return { ok: false, reason: 'rango', detail };
    }

    let t = p.ts ? Date.parse(p.ts) : NaN;
    if (!Number.isFinite(t)) t = Date.now();

    const s = this.db.settings();
    const st = this.#state(id);
    const window = [...st.window, { t, v: p.co2_ppm }].sort((a, b) => a.t - b.t).slice(-50);
    const trend = linearTrend(window.slice(-s.trend_n));
    const etaRaw = etaToThreshold(p.co2_ppm, s.threshold_ppm, trend);
    const eta = etaRaw === null ? null : r1(etaRaw);
    const status = classify({ co2: p.co2_ppm, trend, eta }, s);
    const act = nextActuators({ fan: st.fan, streak: st.streak }, { status, co2: p.co2_ppm }, s);
    const al = trackAlert(st.open, { status, t, co2: p.co2_ppm, eta, threshold: s.threshold_ppm, device_id: id });

    const row = {
      device_id: id, ts: new Date(t).toISOString(), t,
      co2_ppm: p.co2_ppm, temp_c: p.temp_c, hum_pct: p.hum_pct, mq135: p.mq135 ?? null,
      trend: r2(trend), eta_min: eta, status,
      led: act.led, buzzer: act.buzzer ? 1 : 0, fan: act.fan ? 1 : 0, streak: act.streak, source,
    };

    this.db.tx(() => {
      this.db.insertReading(row);
      this.db.upsertDevice(id, row.ts, t, source);
      if (al.opened) al.event.id = this.db.insertAlert(al.event);
      else if (al.closed || al.changed) this.db.updateAlert(al.event);
    });

    st.window = window;
    st.fan = act.fan;
    st.streak = act.streak;
    st.open = al.current;

    const reading = toApi(row);
    if (emit) {
      this.bus.emit('reading', reading);
      if (al.opened) this.bus.emit('alert', { action: 'open', alert: alertToApi(al.event) });
      if (al.closed) this.bus.emit('alert', { action: 'close', alert: alertToApi(al.event) });
    }
    return { ok: true, reading };
  }
}
