import { Router } from 'express';
import { readingsQuery, alertsQuery, rangeQuery, settingsSchema, scenarioSchema } from './schemas.js';
import { toApi } from '../db.js';
import { computeKpis } from '../core/kpis.js';
import { ingestHandler } from '../sources/http.js';
import { DEFAULT_SETTINGS } from '../core/status.js';

const started = Date.now();
const csvCell = (v) => {
  if (v === null || v === undefined) return '';
  const s = typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** from/to absolutos o last_minutes relativo a la ultima lectura (el simulador avanza mas rapido que el reloj). */
function filterOf(q, db) {
  let fromMs = q.from ? Date.parse(q.from) : null;
  const toMs = q.to ? Date.parse(q.to) : null;
  if (q.last_minutes) fromMs = (db.latestT(q.device_id, q.scope === 'live') ?? Date.now()) - q.last_minutes * 60000;
  if (fromMs !== null && toMs !== null && fromMs > toMs) return null;
  return { device_id: q.device_id, fromMs, toMs, status: q.status, liveOnly: q.scope === 'live' };
}

export function createRouter(ctx) {
  const { db, pipeline, bus, config } = ctx;
  const r = Router();

  r.get('/health', (req, res) => res.json({
    ok: true,
    version: '1.0.0',
    uptime_s: Math.round((Date.now() - started) / 1000),
    data_source: config.dataSource,
    source: ctx.source?.status?.() ?? null,
    ridge: pipeline.ridge.status,
    readings: db.countReadings({}),
    discards: db.discardCount(),
  }));

  r.get('/devices', (req, res) => res.json({ items: pipeline.deviceList() }));

  r.get('/readings', (req, res) => {
    const q = readingsQuery.parse(req.query);
    const f = filterOf(q, db);
    if (!f) return res.status(400).json({ error: 'rango temporal invertido' });
    res.json({
      items: db.readings({ ...f, limit: q.limit, offset: q.offset, order: q.order }).map(toApi),
      total: db.countReadings(f),
      limit: q.limit,
      offset: q.offset,
    });
  });

  r.get('/readings/latest', (req, res) => {
    const id = rangeQuery.parse(req.query).device_id || db.defaultDeviceId();
    const row = id && db.latest(String(id));
    if (!row) return res.status(404).json({ error: 'sin lecturas' });
    res.json(toApi(row));
  });

  r.get('/alerts', (req, res) => {
    const q = alertsQuery.parse(req.query);
    const f = filterOf(q, db);
    if (!f) return res.status(400).json({ error: 'rango temporal invertido' });
    res.json({ items: db.alerts({ ...f, limit: q.limit }) });
  });

  r.get('/kpis', (req, res) => {
    const q = rangeQuery.parse(req.query);
    const device_id = q.device_id ?? db.defaultDeviceId();
    const threshold = db.settings().threshold_ppm;
    if (!device_id) return res.json({ device_id: null, threshold_ppm: threshold, ...computeKpis([], [], { threshold }) });
    const f = filterOf({ ...q, device_id, scope: 'live' }, db);
    if (!f) return res.status(400).json({ error: 'rango temporal invertido' });
    const rows = db.readings({ ...f, limit: 200000, order: 'asc' });
    const alerts = db.alerts({ ...f, limit: 10000 }).map((a) => ({ co2_start: a.co2_start, co2_max: a.co2_max, threshold: a.threshold_ppm }));
    res.json({
      device_id,
      threshold_ppm: threshold,
      metric_scope: 'operational',
      readings_truncated: db.countReadings(f) > rows.length,
      range: { from: rows[0]?.ts ?? null, to: rows.at(-1)?.ts ?? null },
      ...computeKpis(rows.map((x) => ({ t: x.t, co2: x.co2_ppm, trend: x.trend })), alerts, { threshold }),
    });
  });

  r.get('/export.csv', (req, res) => {
    const q = rangeQuery.parse(req.query);
    const f = filterOf(q, db);
    if (!f) return res.status(400).json({ error: 'rango temporal invertido' });
    const limit = 50_000;
    if (db.countReadings(f) > limit) return res.status(413).json({ error: 'CSV supera 50000 filas; acota el intervalo' });
    const rows = db.readings({ ...f, limit, order: 'asc' }).map(toApi);
    const head = ['device_id', 'ts', 'co2_ppm', 'temp_c', 'hum_pct', 'mq135', 'trend_ppm_min', 'eta_min', 'status',
      'led', 'buzzer', 'fan', 'source', 'provenance', 'transport', 'received_at',
      'clock', 'disposition', 'temporal_quality', 'decision', 'simulation'];
    const lines = rows.map((x) => [
      x.device_id, x.ts, x.co2_ppm, x.temp_c, x.hum_pct, x.mq135, x.trend_ppm_min, x.eta_min, x.status,
      x.actuators.led, x.actuators.buzzer ? 1 : 0, x.actuators.fan ? 1 : 0, x.source, x.provenance, x.transport, x.received_at,
      x.clock, x.disposition, x.temporal_quality, x.decision, x.simulation ? JSON.stringify(x.simulation) : null,
    ].map(csvCell).join(','));
    res.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="lecturas_${new Date().toISOString().slice(0, 10)}.csv"`,
    });
    res.send(`\ufeff${head.join(',')}\n${lines.join('\n')}\n`);
  });

  r.get('/settings', (req, res) => res.json(db.settings()));

  r.put('/settings', (req, res) => {
    const patch = settingsSchema.parse(req.body ?? {});
    const merged = { ...db.settings(), ...patch };
    if (merged.fan_off_ppm >= merged.threshold_ppm) {
      return res.status(400).json({ error: 'fan_off_ppm debe ser menor que threshold_ppm' });
    }
    const s = db.updateSettings(patch);
    bus.emit('settings', s);
    res.json(s);
  });

  r.get('/connection', (req, res) => {
    const { base, url } = config.mqtt;
    res.json({
      data_source: config.dataSource,
      app_mode: config.appMode,
      defaults: DEFAULT_SETTINGS,
      reading_interval_s: config.dataSource === 'simulator' || config.dataSource === 'replay'
        ? config.simIntervalSeconds : config.deviceIntervalSeconds,
      device_id: config.deviceId,
      mqtt: {
        broker: url,
        topics: { telemetria: `${base}/<device_id>/telemetria`, alerta: `${base}/<device_id>/alerta`, estado: `${base}/<device_id>/estado` },
      },
      http: { endpoint: '/api/ingest', header: 'Authorization: Bearer <INGEST_TOKEN>' },
      example: { device_id: config.deviceId, ts: '2026-10-10T09:05:00-05:00', co2_ppm: 705, temp_c: 22.6, hum_pct: 49, mq135: 195 },
    });
  });

  r.get('/discards', (req, res) => res.json({
    total: db.discardCount(), items: db.discards(100).map(({ payload, ...item }) => item),
  }));

  r.post('/ingest', ingestHandler({ pipeline, config }));

  r.get('/simulator/status', (req, res) => {
    const sim = ctx.source?.simulator;
    res.json(sim ? { active: true, ...sim.status() } : { active: false });
  });

  r.post('/simulator/scenario', (req, res) => {
    const sim = ctx.source?.simulator;
    if (!sim) return res.status(409).json({ error: 'el simulador no esta activo (DATA_SOURCE != simulator)' });
    const b = scenarioSchema.parse(req.body ?? {});
    const { paused, ...configuration } = b;
    try {
      if (Object.keys(configuration).length) sim.configure(configuration);
    } catch (error) {
      if (error instanceof RangeError) return res.status(400).json({ error: error.message });
      throw error;
    }
    if (paused !== undefined) sim.setPaused(paused);
    res.json({ active: true, ...sim.status() });
  });

  return r;
}
