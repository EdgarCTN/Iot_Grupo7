import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_SETTINGS } from './core/status.js';

const iso = (t) => new Date(t).toISOString();
const r1 = (x) => Math.round(x * 10) / 10;

export function toApi(r) {
  const simulated = r.source === 'simulator' || r.source === 'seed';
  const replay = r.source === 'replay';
  return {
    device_id: r.device_id,
    ts: r.ts,
    co2_ppm: r.co2_ppm,
    temp_c: r.temp_c,
    hum_pct: r.hum_pct,
    mq135: r.mq135,
    trend_ppm_min: r.trend,
    eta_min: r.eta_min,
    status: r.status,
    actuators: { led: r.led, buzzer: !!r.buzzer, fan: !!r.fan },
    source: r.source,
    provenance: replay ? 'third_party_replay' : simulated ? 'simulated' : 'unverified_telemetry',
    transport: simulated || replay ? 'internal' : r.source,
    received_at: r.received_t == null ? null : iso(r.received_t),
    clock: r.clock,
    disposition: r.disposition ?? 'live',
    temporal_quality: r.quality,
    decision: r.decision,
    simulation: !replay && r.simulation ? JSON.parse(r.simulation) : null,
    replay: replay && r.simulation ? JSON.parse(r.simulation) : null,
    forecast: r.forecast ? JSON.parse(r.forecast) : null,
  };
}

export function alertToApi(a) {
  const open = a.end_t == null;
  return {
    id: a.id,
    device_id: a.device_id,
    start_ts: iso(a.start_t),
    end_ts: open ? null : iso(a.end_t),
    duration_min: open ? null : r1((a.end_t - a.start_t) / 60000),
    co2_start: a.co2_start,
    co2_max: a.co2_max,
    eta_initial_min: a.eta_initial_min,
    threshold_ppm: a.threshold,
    trigger: a.trigger,
    close_reason: a.close_reason,
    settings: a.decision_settings ? JSON.parse(a.decision_settings) : null,
    open,
  };
}

function where({ device_id, fromMs, toMs, status, liveOnly }, col = 't') {
  const c = [];
  const p = {};
  if (device_id) { c.push('device_id = @device_id'); p.device_id = device_id; }
  if (fromMs != null) { c.push(`${col} >= @fromMs`); p.fromMs = fromMs; }
  if (toMs != null) { c.push(`${col} <= @toMs`); p.toMs = toMs; }
  if (status) { c.push('status = @status'); p.status = status; }
  if (liveOnly) c.push("disposition = 'live'");
  return { sql: c.length ? `WHERE ${c.join(' AND ')}` : '', p };
}

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.exec(`
    CREATE TABLE IF NOT EXISTS readings (
      id INTEGER PRIMARY KEY, device_id TEXT NOT NULL, ts TEXT NOT NULL, t INTEGER NOT NULL,
      co2_ppm REAL NOT NULL, temp_c REAL NOT NULL, hum_pct REAL NOT NULL, mq135 REAL,
      trend REAL NOT NULL, eta_min REAL, status TEXT NOT NULL, led TEXT NOT NULL,
      buzzer INTEGER NOT NULL, fan INTEGER NOT NULL, streak INTEGER NOT NULL, source TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_readings_dev_t ON readings(device_id, t);
    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY, device_id TEXT NOT NULL, start_t INTEGER NOT NULL, end_t INTEGER,
      co2_start REAL NOT NULL, co2_max REAL NOT NULL, eta_initial_min REAL, threshold REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_alerts_dev_t ON alerts(device_id, start_t);
    CREATE TABLE IF NOT EXISTS devices (
      device_id TEXT PRIMARY KEY, last_seen TEXT NOT NULL, last_t INTEGER NOT NULL, source TEXT
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS discards (
      id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, device_id TEXT, reason TEXT NOT NULL, payload TEXT
    );
    CREATE TABLE IF NOT EXISTS simulation_events (
      id INTEGER PRIMARY KEY, device_id TEXT NOT NULL, simulated_ts TEXT NOT NULL,
      kind TEXT NOT NULL, details TEXT NOT NULL
    );
  `);
  // Add columns without rebuilding tables or rewriting historical readings.
  db.transaction(() => {
    const additions = {
      readings: {
        received_t: 'INTEGER', clock: 'TEXT', disposition: "TEXT NOT NULL DEFAULT 'live'",
        quality: 'TEXT', decision: 'TEXT', simulation: 'TEXT', forecast: 'TEXT',
      },
      alerts: { trigger: 'TEXT', close_reason: 'TEXT', decision_settings: 'TEXT' },
    };
    for (const [table, definitions] of Object.entries(additions)) {
      const existing = new Set(db.pragma(`table_info(${table})`).map(({ name }) => name));
      for (const [name, type] of Object.entries(definitions)) {
        if (!existing.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
      }
    }
  }).immediate();
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_readings_new_dev_t ON readings(device_id, t) WHERE received_t IS NOT NULL');

  let cache = null;
  const settings = () => {
    if (!cache) {
      cache = { ...DEFAULT_SETTINGS };
      for (const r of db.prepare('SELECT key, value FROM settings').all()) {
        if (r.key in DEFAULT_SETTINGS) cache[r.key] = JSON.parse(r.value);
      }
    }
    return cache;
  };
  const updateSettings = (patch) => {
    const st = db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    db.transaction(() => { for (const [k, v] of Object.entries(patch)) st.run(k, JSON.stringify(v)); })();
    cache = null;
    return settings();
  };

  const insReading = db.prepare(`INSERT INTO readings
    (device_id, ts, t, co2_ppm, temp_c, hum_pct, mq135, trend, eta_min, status, led, buzzer, fan, streak, source,
      received_t, clock, disposition, quality, decision, simulation, forecast)
    VALUES (@device_id, @ts, @t, @co2_ppm, @temp_c, @hum_pct, @mq135, @trend, @eta_min, @status, @led, @buzzer, @fan, @streak, @source,
      @received_t, @clock, @disposition, @quality, @decision, @simulation, @forecast)`);
  const upDevice = db.prepare(`INSERT INTO devices(device_id, last_seen, last_t, source) VALUES (?, ?, ?, ?)
    ON CONFLICT(device_id) DO UPDATE SET last_seen = excluded.last_seen, last_t = excluded.last_t, source = excluded.source
    WHERE excluded.last_t >= devices.last_t`);
  const insAlert = db.prepare(`INSERT INTO alerts (device_id, start_t, end_t, co2_start, co2_max,
    eta_initial_min, threshold, trigger, decision_settings)
    VALUES (@device_id, @start_t, @end_t, @co2_start, @co2_max, @eta_initial_min, @threshold, @trigger, @decision_settings)`);
  const updAlert = db.prepare(`UPDATE alerts SET end_t = @end_t, co2_max = @co2_max,
    close_reason = @close_reason WHERE id = @id`);
  const sameTime = db.prepare('SELECT 1 FROM readings WHERE device_id = ? AND t = ? LIMIT 1');

  return {
    raw: db,
    tx: (fn) => db.transaction(fn).immediate(),
    close: () => db.close(),
    settings,
    updateSettings,

    insertReading: (row) => insReading.run(row),
    logSimulation: (id, ts, kind, details) => db.prepare(
      'INSERT INTO simulation_events(device_id, simulated_ts, kind, details) VALUES (?, ?, ?, ?)',
    ).run(id, ts, kind, JSON.stringify(details)),
    simulationEvents: (id) => db.prepare(
      'SELECT simulated_ts, kind, details FROM simulation_events WHERE device_id = ? ORDER BY id DESC LIMIT 12',
    ).all(id).map((row) => ({ ...row, details: JSON.parse(row.details) })),
    hasReadingAt: (id, t) => !!sameTime.get(id, t),
    upsertDevice: (id, ts, t, source) => upDevice.run(id, ts, t, source),
    devices: () => db.prepare('SELECT device_id, last_seen, source FROM devices ORDER BY last_t DESC').all(),
    defaultDeviceId() { return this.devices()[0]?.device_id ?? null; },
    latestT(device_id, liveOnly = false) {
      const { sql, p } = where({ device_id, liveOnly });
      return db.prepare(`SELECT MAX(t) AS m FROM readings ${sql}`).get(p)?.m ?? null;
    },
    latest: (device_id) => db.prepare("SELECT * FROM readings WHERE device_id = ? AND disposition = 'live' ORDER BY t DESC, id DESC LIMIT 1").get(device_id),
    lastReadings: (device_id, n) => db.prepare(
      "SELECT * FROM (SELECT * FROM readings WHERE device_id = ? AND disposition = 'live' ORDER BY t DESC, id DESC LIMIT ?) ORDER BY t ASC, id ASC",
    ).all(device_id, n),

    /** q: {device_id, fromMs, toMs, status, limit, offset, order}. 'asc' devuelve la ventana mas reciente en orden ascendente. */
    readings(q) {
      const { sql, p } = where(q);
      const inner = `SELECT * FROM readings ${sql} ORDER BY t DESC, id DESC LIMIT @lim OFFSET @off`;
      const full = q.order === 'desc' ? inner : `SELECT * FROM (${inner}) ORDER BY t ASC, id ASC`;
      return db.prepare(full).all({ ...p, lim: q.limit ?? 500, off: q.offset ?? 0 });
    },
    countReadings(q) {
      const { sql, p } = where(q);
      return db.prepare(`SELECT COUNT(*) AS n FROM readings ${sql}`).get(p).n;
    },

    openAlert: (device_id) => db.prepare('SELECT * FROM alerts WHERE device_id = ? AND end_t IS NULL ORDER BY start_t DESC LIMIT 1').get(device_id) ?? null,
    insertAlert: (ev) => Number(insAlert.run(ev).lastInsertRowid),
    updateAlert: (ev) => updAlert.run({ id: ev.id, end_t: ev.end_t, co2_max: ev.co2_max, close_reason: ev.close_reason ?? null }),
    alerts(q) {
      const { sql, p } = where({ device_id: q.device_id, fromMs: q.fromMs, toMs: q.toMs }, 'start_t');
      return db.prepare(`SELECT * FROM alerts ${sql} ORDER BY start_t DESC LIMIT @lim`).all({ ...p, lim: q.limit ?? 200 }).map(alertToApi);
    },

    insertDiscard: ({ device_id, reason, payload }) => db.prepare(
      'INSERT INTO discards(created_at, device_id, reason, payload) VALUES (?, ?, ?, ?)',
    ).run(new Date().toISOString(), device_id ?? null, reason, payload ?? null),
    discardCount: () => db.prepare('SELECT COUNT(*) AS n FROM discards').get().n,
    discards: (limit = 100) => db.prepare('SELECT * FROM discards ORDER BY id DESC LIMIT ?').all(limit),
  };
}
