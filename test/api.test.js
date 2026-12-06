import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import WebSocket from 'ws';
import { start } from '../src/server.js';

const T0 = Date.parse('2026-10-10T09:00:00-05:00');
const auth = { 'content-type': 'application/json', authorization: 'Bearer tok' };

test('API en modo http: ingesta, alerta, cierre, CSV, ajustes', async (t) => {
  let now = T0;
  const app = await start({ port: 0, dataSource: 'http', dbPath: ':memory:', ingestToken: 'tok', seed: false, quiet: true, now: () => now });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(() => app.close());
  const get = (p) => fetch(base + p).then(async (r) => ({ status: r.status, body: await r.json() }));
  const post = (min, co2, extra = {}) => {
    now = Math.max(now, T0 + min * 60000);
    return fetch(`${base}/api/ingest`, {
    method: 'POST',
    headers: auth,
    body: JSON.stringify({ device_id: 'esp32-aula01', ts: new Date(T0 + min * 60000).toISOString(), co2_ppm: co2, temp_c: 22.6, hum_pct: 49, mq135: 195, ...extra }),
    });
  };

  assert.equal((await get('/api/health')).body.data_source, 'http');
  assert.equal(Object.hasOwn((await get('/api/connection')).body.http, 'token'), false);
  assert.equal((await fetch(`${base}/api/settings`, { method: 'PUT',
    headers: { origin: 'https://other.example', 'content-type': 'application/json' }, body: '{}' })).status, 403);

  await t.test('ingesta exige token y valida', async () => {
    assert.equal((await fetch(`${base}/api/ingest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 401);
    assert.equal((await post(0, 9999)).status, 422);
    assert.equal((await post(0, 600, { temp_c: 'x' })).status, 422);
    assert.equal((await get('/api/discards')).body.total, 2);
    assert.equal((await get('/api/readings')).body.total, 0);
  });

  await t.test('WebSocket de mismo origen recibe la configuración inicial', async () => {
    const socket = new WebSocket(base.replace('http:', 'ws:') + '/ws', { origin: base });
    try {
      const [message] = await once(socket, 'message', { signal: AbortSignal.timeout(5000) });
      const event = JSON.parse(message.toString());
      assert.equal(event.type, 'settings');
      assert.equal(event.data.threshold_ppm, 1000);
    } finally { socket.terminate(); }
  });

  await t.test('alerta temprana, actuadores y cierre', async () => {
    for (const [i, v] of [600, 660, 720].entries()) assert.equal((await post(i * 5, v)).status, 202);
    assert.equal((await get('/api/readings/latest')).body.status, 'En ascenso');

    await post(15, 780);
    let latest = (await get('/api/readings/latest')).body;
    assert.equal(latest.status, 'Alerta temprana');
    assert.equal(latest.actuators.led, 'rojo');
    assert.equal(latest.actuators.buzzer, true);
    assert.equal(latest.actuators.fan, false);

    await post(20, 840);
    latest = (await get('/api/readings/latest')).body;
    assert.equal(latest.actuators.fan, true);
    assert.equal((await get('/api/alerts')).body.items.length, 1);

    for (const [i, v] of [700, 500, 450, 440].entries()) await post(25 + i * 5, v);
    latest = (await get('/api/readings/latest')).body;
    assert.equal(latest.status, 'Normal');
    assert.equal(latest.actuators.fan, false);

    const alerts = (await get('/api/alerts')).body.items;
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].co2_max, 840);
    assert.equal(alerts[0].eta_initial_min, 18.3);
    assert.equal(alerts[0].open, false);
    assert.equal(alerts[0].duration_min, 10);
  });

  await t.test('lecturas paginadas, CSV y KPIs', async () => {
    const r = (await get('/api/readings?limit=3&order=desc')).body;
    assert.equal(r.items.length, 3);
    assert.equal(r.total, 9);
    assert.ok(r.items[0].ts > r.items[1].ts);
    assert.equal((await get('/api/readings?last_minutes=15')).body.items.length, 4);
    assert.equal((await get('/api/readings?status=Alerta%20temprana')).body.total, 2);

    const csv = await fetch(`${base}/api/export.csv`);
    assert.match(csv.headers.get('content-type'), /text\/csv/);
    const lines = (await csv.text()).trim().split('\n');
    assert.equal(lines.length, 10);
    assert.match(lines[0], /co2_ppm/);

    const k = (await get('/api/kpis')).body;
    assert.equal(k.alerts_total, 1);
    assert.equal(k.alerts_correct_pct, 0); // nunca cruzo 1000: falsa alarma
    assert.equal(k.co2_variation_ppm, 840 - 440);
  });

  await t.test('ajustes editables y validados', async () => {
    const put = (b) => fetch(`${base}/api/settings`, { method: 'PUT', headers: auth, body: JSON.stringify(b) });
    assert.equal((await put({ threshold_ppm: 1200 })).status, 200);
    assert.equal((await get('/api/settings')).body.threshold_ppm, 1200);
    assert.equal((await put({ threshold_ppm: 10 })).status, 400);
    assert.equal((await put({ desconocido: 1 })).status, 400);
    assert.equal((await put({ fan_off_ppm: 1300 })).status, 400);
  });

  await t.test('simulador inactivo y dispositivos', async () => {
    assert.equal((await get('/api/simulator/status')).body.active, false);
    const r = await fetch(`${base}/api/simulator/scenario`, { method: 'POST', headers: auth, body: JSON.stringify({ scenario: 'ocupado' }) });
    assert.equal(r.status, 409);
    const d = (await get('/api/devices')).body.items;
    assert.equal(d[0].device_id, 'esp32-aula01');
    assert.equal(d[0].online, true);
    assert.equal((await get('/api/nada')).status, 404);
  });
});

test('modo simulador: seed de 24 h, escenarios y bloqueo de /ingest', async (t) => {
  const app = await start({ port: 0, dataSource: 'simulator', dbPath: ':memory:', ingestToken: 'tok', seed: true, simIntervalSeconds: 3600, quiet: true });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(() => app.close());
  const get = (p) => fetch(base + p).then((r) => r.json());
  const post = (p, b) => fetch(base + p, { method: 'POST', headers: auth, body: JSON.stringify(b) });

  const all = await get('/api/readings?limit=1000');
  assert.equal(all.total, 288);
  assert.equal(all.items.length, 288);

  const alerts = (await get('/api/alerts')).items;
  assert.ok(alerts.length >= 2, `alertas sembradas: ${alerts.length}`);
  const k = await get('/api/kpis');
  assert.ok(k.ventilation_episodes >= 1);
  assert.ok(k.alerts_correct_pct !== null);
  assert.equal((await get('/api/discards')).total, 0);

  const s = await get('/api/simulator/status');
  assert.equal(s.active, true);
  assert.equal(s.scenario, 'vacio');

  const r = await post('/api/simulator/scenario', { scenario: 'ocupado_sin_ventilacion', paused: true });
  assert.equal((await r.json()).scenario, 'ocupado_sin_ventilacion');
  assert.equal((await post('/api/simulator/scenario', { scenario: 'otro' })).status, 400);
  assert.equal((await post('/api/ingest', {})).status, 409);

  // el escenario sin ventilacion lleva a Alerta temprana en pocos pasos
  app.source.simulator.setPaused(false);
  for (let i = 0; i < 12; i++) app.source.simulator.tick();
  const latest = await get('/api/readings/latest');
  assert.equal(latest.status, 'Alerta temprana');
  assert.equal(latest.actuators.led, 'rojo');
  assert.equal(latest.actuators.fan, true);
});
