import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';
import { start } from '../src/server.js';

/*
 * Prueba de extremo a extremo MQTT sin hardware ni broker externo:
 *   cliente MQTT  ->  broker aedes (mismo proceso, puerto libre)  ->  backend con DATA_SOURCE=mqtt
 *   ->  pipeline  ->  SQLite en memoria  ->  API REST.
 * El reloj del backend se inyecta (config.now) para publicar telemetría con "ts" espaciados 5 min
 * reales de medición sin esperar: en modo MQTT el pipeline descarta como "histórica" toda marca
 * con más de 2 cadencias de antigüedad y rechaza las futuras (> +60 s).
 */

const T0 = Date.parse('2026-10-10T09:00:00-05:00');
const MIN = 60_000;
const BASE = 'iot/grupo07/aire';

async function startBroker() {
  const aedes = await Aedes.createBroker();
  const server = createServer(aedes.handle);
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  return {
    aedes, url: `mqtt://127.0.0.1:${port}`,
    async close() {
      await new Promise((resolve) => aedes.close(resolve));
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function waitFor(check, what, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Tiempo agotado esperando: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

/** Arranca el backend contra el broker y espera a que su suscripción esté activa. */
async function startBackend(broker, clock, overrides = {}) {
  const subscribed = new Promise((resolve) => {
    const onSubscribe = (subscriptions) => {
      if (subscriptions.some((s) => s.topic === `${BASE}/+/telemetria`)) {
        broker.aedes.off('subscribe', onSubscribe);
        resolve();
      }
    };
    broker.aedes.on('subscribe', onSubscribe);
  });
  const app = await start({
    port: 0, dataSource: 'mqtt', dbPath: ':memory:', seed: false, quiet: true,
    mqtt: { url: broker.url, base: BASE }, deviceIntervalSeconds: 300, now: () => clock.now, ...overrides,
  });
  await subscribed;
  const api = `http://127.0.0.1:${app.server.address().port}`;
  const get = (path) => fetch(api + path).then(async (r) => ({ status: r.status, body: await r.json() }));
  return { app, get };
}

test('MQTT de extremo a extremo con broker local aedes', { timeout: 60_000 }, async (t) => {
  const broker = await startBroker();
  const publisher = mqtt.connect(broker.url, { reconnectPeriod: 0 });
  await new Promise((resolve, reject) => { publisher.once('connect', resolve); publisher.once('error', reject); });
  const clock = { now: T0 };
  t.after(async () => { await publisher.endAsync(true); await broker.close(); });

  /** Publica en iot/grupo07/aire/<device>/telemetria con ts = reloj lógico + minutos de medición. */
  const publish = async (device, minute, co2, extra = {}) => {
    clock.now = T0 + minute * MIN;
    const payload = { device_id: device, ts: new Date(clock.now).toISOString(), co2_ppm: co2, temp_c: 23, hum_pct: 50, ...extra };
    await publisher.publishAsync(`${BASE}/${device}/telemetria`, JSON.stringify(payload), { qos: 1 });
  };

  await t.test('lecturas válidas, descarte fuera de rango y estados según la regla (cadencia 300 s)', async (st) => {
    const { app, get } = await startBackend(broker, clock);
    st.after(() => app.close());
    const device = 'esp32-e2e';
    const readings = () => get(`/api/readings?device_id=${device}&order=asc`).then((r) => r.body);
    const accepted = (n) => waitFor(async () => (await readings()).total === n, `${n} lecturas aceptadas`);

    const health = (await get('/api/health')).body;
    assert.equal(health.data_source, 'mqtt');
    assert.equal(health.source.connected, true);

    // Lecturas válidas con ts espaciados 5 min.
    const sequence = [[0, 600], [5, 660], [10, 720], [15, 780], [20, 840]];
    for (const [i, [minute, co2]] of sequence.entries()) {
      await publish(device, minute, co2);
      await accepted(i + 1);
    }

    // Valor fuera de rango: se descarta, no entra a lecturas y queda en /api/discards.
    await publish(device, 25, 9000);
    await waitFor(async () => (await get('/api/discards')).body.total === 1, 'descarte registrado');
    const discards = (await get('/api/discards')).body;
    assert.equal(discards.items[0].device_id, device);
    assert.match(discards.items[0].reason, /^rango: co2_ppm fuera de rango \[400, 5000\]: 9000/);
    assert.equal((await readings()).total, 5);

    // Lecturas posteriores siguen aceptándose: la ventana no se contaminó con el valor descartado.
    await publish(device, 25, 1010);
    await accepted(6);
    await publish(device, 30, 500);
    await accepted(7);

    const { items } = await readings();
    assert.deepEqual(items.map((r) => r.co2_ppm), [600, 660, 720, 780, 840, 1010, 500]);
    assert.ok(items.every((r) => r.source === 'mqtt' && r.clock === 'measurement' && r.disposition === 'live'));
    assert.deepEqual(items.map((r) => r.ts), sequence.map(([m]) => new Date(T0 + m * MIN).toISOString())
      .concat([new Date(T0 + 25 * MIN).toISOString(), new Date(T0 + 30 * MIN).toISOString()]));
    // Estados según la regla: tendencia con 3 puntos (N = 3), umbral 1000 ppm, ETA <= 20 min con tendencia > 2.
    assert.deepEqual(items.map((r) => r.status),
      ['Normal', 'Normal', 'En ascenso', 'Alerta temprana', 'Alerta temprana', 'Alerta temprana', 'Normal']);
    assert.deepEqual(items.map((r) => r.decision), [null, null, null, 'preventive', 'preventive', 'reactive', null]);
    // La tendencia usa el ts de medición (12 ppm/min), no la hora de llegada.
    assert.equal(items[2].trend_ppm_min, 12);
    assert.equal(items[3].actuators.led, 'rojo');

    // Ridge opera con 4 puntos exactos de 300 s y se abstiene antes de tenerlos.
    assert.equal(items[2].forecast.ridge.available, false);
    assert.equal(items[2].forecast.ridge.reason, 'insufficient_window');
    assert.equal(items[3].forecast.ridge.available, true);
    assert.equal(items[3].forecast.ridge.reason, null);
    assert.equal(items[3].forecast.ridge.concentrations.length, 4);
    assert.equal(items[3].forecast.ridge.mode, 'shadow');

    // Alerta registrada: abierta con la primera lectura en alerta y cerrada al volver a Normal.
    const alerts = (await get(`/api/alerts?device_id=${device}`)).body.items;
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].open, false);
    assert.equal(alerts[0].co2_max, 1010);
  });

  await t.test('Ridge se abstiene si el espaciado real no es de 300 s', async (st) => {
    const { app, get } = await startBackend(broker, clock);
    st.after(() => app.close());
    const device = 'esp32-irregular';
    // Cuatro lecturas separadas 7 min: ventana irregular, no hay pasos exactos de 5 min.
    for (const [i, minute] of [60, 67, 74, 81].entries()) {
      await publish(device, minute, 700 + i * 20);
      await waitFor(async () => (await get(`/api/readings?device_id=${device}`)).body.total === i + 1, `lectura ${i + 1}`);
    }
    const latest = (await get(`/api/readings/latest?device_id=${device}`)).body;
    assert.equal(latest.temporal_quality, 'irregular');
    assert.equal(latest.forecast.ridge.available, false);
    assert.equal(latest.forecast.ridge.reason, 'invalid_cadence');
    assert.equal(latest.forecast.ridge.window_points, 4);
  });

  await t.test('Ridge se abstiene si la cadencia configurada no es de 300 s', async (st) => {
    const { app, get } = await startBackend(broker, clock, { deviceIntervalSeconds: 60 });
    st.after(() => app.close());
    const device = 'esp32-60s';
    // Cuatro lecturas separadas 1 min con DEVICE_INTERVAL_SECONDS=60.
    for (const [i, minute] of [100, 101, 102, 103].entries()) {
      await publish(device, minute, 700 + i * 20);
      await waitFor(async () => (await get(`/api/readings?device_id=${device}`)).body.total === i + 1, `lectura ${i + 1}`);
    }
    const latest = (await get(`/api/readings/latest?device_id=${device}`)).body;
    assert.equal(latest.forecast.ridge.available, false);
    assert.equal(latest.forecast.ridge.reason, 'unsupported_cadence');
  });
});
