import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadRidge, ridgeFeatures, RIDGE_SHA256 } from '../src/core/ridge.js';
import { firstForecastCrossing } from '../src/core/forecast.js';
import { Pipeline } from '../src/pipeline.js';
import { openDb } from '../src/db.js';
import { createRouter } from '../src/api/routes.js';
import { attachWs } from '../src/api/ws.js';
import { createReplaySource, replayRows } from '../src/sources/replay.js';
import { Simulator } from '../src/sources/simulator.js';
import { predictionView, comparisonText } from '../public/js/predictions.js';
import { makeCo2Chart } from '../public/js/charts.js';

const oracle = new URL('./fixtures/phase6-parity.json', import.meta.url);
const fixture = JSON.parse(readFileSync(oracle));
const params = JSON.parse(readFileSync(new URL('../data/evaluation/evidence/ml-v1/model/ridge_parameters.json', import.meta.url)));
const epoch = Date.parse('2025-01-01T00:00:00Z');
const step = 300_000;
const iso = (t) => new Date(t).toISOString();
const input = (window, cadence_ms = step) => ({ window, cadence_ms, reference_at: window.at(-1).timestamp, quality: 'regular' });

test('Python y Node reproducen características, escalado, concentración y ETA', (t) => {
  const ridge = loadRidge();
  assert.equal(ridge.status.ready, true);
  assert.equal(fixture.parameter_sha256, RIDGE_SHA256);
  const errors = { features: 0, scaled: 0, ppm: 0, eta_min: 0 };
  function numeric(kind, actual, expected, label) {
    const error = Math.abs(actual - expected);
    assert.ok(error <= fixture.tolerance_ppm, `${label}: desviación ${kind} ${error}`);
    errors[kind] = Math.max(errors[kind], error);
  }
  for (const entry of fixture.cases) {
    const actual = ridge.predict(input(entry.window), entry.now);
    assert.equal(actual.available, entry.output.available, entry.name);
    if (!actual.available) {
      assert.equal(actual.reason, entry.output.reason, entry.name);
      assert.deepEqual(actual.concentrations, []);
      continue;
    }
    assert.equal(actual.reference_at, entry.output.reference_at);
    assert.equal(actual.valid_until, entry.output.valid_until);
    const { values } = ridgeFeatures(entry.window);
    values.forEach((v, i) => numeric('features', v, entry.features[i], entry.name));
    for (const [i, head] of params.models.entries()) {
      values.forEach((v, j) => numeric('scaled', (v - head.mean[j]) / head.scale[j], entry.scaled[i][j], entry.name));
      assert.equal(actual.concentrations[i].horizon_min, entry.output.concentrations[i].horizon_min);
      numeric('ppm', actual.concentrations[i].co2_ppm, entry.output.concentrations[i].co2_ppm, entry.name);
    }
    if (!entry.crossing) assert.equal(actual.crossing, null);
    else {
      assert.equal(actual.crossing.type, entry.crossing.type, entry.name);
      assert.equal(actual.crossing.horizon_min, entry.crossing.horizon_min, entry.name);
      numeric('eta_min', actual.crossing.eta_min, entry.crossing.eta_min, entry.name);
    }
  }
  t.diagnostic(`${fixture.cases.length} casos; errores absolutos máximos: ${JSON.stringify(errors)}`);
});

test('integridad, cadencia y cruce entre pronósticos no monótonos', () => {
  assert.equal(loadRidge(oracle).status.reason, 'artifact_integrity');
  assert.equal(loadRidge(new URL('./no-model.tmp', import.meta.url)).status.reason, 'artifact_unavailable');
  const window = fixture.cases.find((item) => item.name === 'stable').window;
  assert.equal(loadRidge().predict(input(window, 60_000), window.at(-1).timestamp).reason, 'unsupported_cadence');
  const crossing = firstForecastCrossing(850, [900, 1100, 840, 800].map((co2_ppm, i) =>
    ({ horizon_min: 5 * (i + 1), co2_ppm })), 1000);
  assert.deepEqual(crossing, { type: 'preventive', horizon_min: 10, eta_min: 7.5 });
});

function rig(t, overrides = {}) {
  const db = openDb(':memory:');
  t.after(() => db.close());
  const bus = new EventEmitter();
  let now = epoch;
  const config = { dataSource: 'http', deviceIntervalSeconds: 300, now: () => now, ...overrides };
  const pipeline = new Pipeline({ config, db, bus });
  function ingest(i, co2_ppm, source = 'http') {
    now = epoch + i * step;
    return pipeline.ingest({ device_id: 'aula', ts: iso(now), co2_ppm, temp_c: 22, hum_pct: 50 }, { source }).reading;
  }
  return { db, bus, pipeline, config, ingest };
}

test('Ridge y tendencia usan ventanas independientes; errores no cambian alertas ni actuadores', (t) => {
  const valid = rig(t);
  const missing = rig(t, { ridge: loadRidge(oracle) });
  const failing = rig(t, { ridge: { status: loadRidge().status, predict() { throw new Error('fallo'); } } });
  for (const [i, ppm] of [640, 720, 840, 960, 1100].entries()) {
    const row = valid.ingest(i, ppm);
    for (const [sample, reason] of [[missing, 'artifact_integrity'], [failing, 'predictor_error']]) {
      const fallback = sample.ingest(i, ppm);
      assert.equal(fallback.forecast.ridge.reason, reason);
      assert.equal(fallback.decision, row.decision);
      assert.deepEqual(fallback.actuators, row.actuators);
      assert.deepEqual(fallback.forecast.concentrations, row.forecast.concentrations);
    }
    if (i === 2) assert.equal(row.forecast.ridge.reason, 'insufficient_window');
    if (i === 3) {
      assert.equal(row.forecast.ridge.available, true);
      assert.equal(row.forecast.ridge.display_valid_until, epoch + 4 * step);
    }
    if (i === 4) assert.equal(row.forecast.comparison.outcome, 'agreement');
  }
  assert.deepEqual(valid.db.alerts({}).map((x) => x.trigger), missing.db.alerts({}).map((x) => x.trigger));
  assert.equal(valid.ingest(8, 800).forecast.ridge.window_points, 1);
});

test('una propuesta exclusiva de Ridge queda registrada sin alerta ni actuación', (t) => {
  const sample = rig(t, { ridge: { status: loadRidge().status, predict: () => ({
    available: true, threshold_ppm: 1000, valid_until: epoch + 10 * step, crossing: { type: 'preventive', eta_min: 7 },
  }) } });
  const row = [740, 740, 740, 740].map((p, i) => sample.ingest(i, p)).at(-1);
  assert.equal(row.forecast.comparison.outcome, 'disagreement');
  assert.equal(row.decision, null);
  assert.equal(row.actuators.buzzer, false);
  assert.equal(row.actuators.fan, false);
  assert.equal(sample.db.alerts({}).length, 0);
  assert.equal(JSON.parse(sample.db.latest('aula').forecast).comparison.experimental, 'preventive');
  sample.db.updateSettings({ threshold_ppm: 1100 });
  assert.equal(sample.ingest(4, 740).forecast.comparison.outcome, 'different_thresholds');
});

test('REST y emisor WebSocket serializan los pronósticos desde SQLite sin sockets', async (t) => {
  const r = rig(t);
  const router = createRouter(r);
  const read = (path) => new Promise((resolve, reject) => {
    router.handle({ url: path, method: 'GET', query: {} }, { json: resolve }, reject);
  });
  const health = await read('/health');
  assert.equal(health.ridge.artifact_sha256, RIDGE_SHA256);
  const ws = attachWs({ ...r, server: new EventEmitter() });
  const messages = [];
  const client = { readyState: 1, send: (body) => messages.push(JSON.parse(body)) };
  ws.clients.add(client);
  t.after(() => { ws.clients.delete(client); ws.close(); });
  for (let i = 0; i < 4; i++) r.ingest(i, 780);
  const latest = await read('/readings/latest');
  assert.equal(latest.forecast.ridge.available, true);
  assert.deepEqual(messages.filter((event) => event.type === 'reading').at(-1).data.forecast, latest.forecast);
});

test('simulador sostiene ambos pronósticos y reinicia Ridge tras interrupción', (t) => {
  const source = rig(t, { dataSource: 'simulator', deviceId: 'aula', simIntervalSeconds: 3, simStepMinutes: 5, seed: false });
  const sim = new Simulator(source);
  sim.configure({ scenario: 'constante', transport: 'interrupcion', parameters: { noise_ppm: 0 } });
  const samples = [];
  source.bus.on('reading', (sample) => samples.push(sample));
  for (let k = 0; k < 15; k++) sim.tick();
  assert.ok(samples.some((row) => row.forecast.available && row.forecast.ridge.available));
  const resumption = samples.findLast((row) => row.temporal_quality === 'gap');
  assert.ok(resumption);
  assert.equal(resumption.forecast.ridge.reason, 'insufficient_window');
  assert.equal(samples.at(-1).provenance, 'simulated');
});

test('reproducción respeta el reloj, la procedencia, separaciones y ninguna fila futura', (t) => {
  const header = 'dataset_id,series_id,reference_at,observed_at,co2_ppm,temperature_c,humidity_pct';
  const csv = [header, ...[0, 1, 3, 4, 5, 6].map((i) =>
    `castellon,edificio/aula/co2,${iso(epoch + step * i)},${iso(epoch + step * i - 1000)},901,22,55`)].join('\n');
  assert.throws(() => replayRows(csv.replace(iso(epoch - 1000), iso(epoch + 1000))));
  assert.throws(() => replayRows(csv.replace(/co2(?=,2025-01-01T00:05)/, 'co3')));
  const folder = mkdtempSync(join(tmpdir(), 'aulaco2-replay-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const replayFile = join(folder, 'demo.csv');
  writeFileSync(replayFile, csv);
  const r = rig(t, { dataSource: 'replay', simIntervalSeconds: 3, simStepMinutes: 5, now: Date.now });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const source = createReplaySource({ config: { ...r.config, replayFile }, pipeline: r.pipeline });
  t.after(() => source.stop());
  assert.equal(r.db.countReadings({}), 0);
  t.mock.timers.tick(1);
  const latest = () => JSON.parse(r.db.latest('replay-castellon').forecast);
  assert.equal(latest().ridge.window_points, 1);
  t.mock.timers.tick(3000);
  assert.equal(latest().ridge.window_points, 2);
  t.mock.timers.tick(3000);
  assert.equal(r.db.countReadings({}), 2);
  t.mock.timers.tick(3000);
  assert.equal(latest().ridge.window_points, 1);
  for (let i = 0; i < 3; i++) t.mock.timers.tick(3000);
  assert.equal(latest().ridge.available, true);
  assert.equal(latest().provenance, 'third_party_replay');
  assert.equal(source.status().ended, true);
});

test('dashboard retira pronósticos vencidos, desconectados o asociados a otra referencia', () => {
  const reading = { ts: iso(epoch), received_at: iso(epoch), co2_ppm: 850, forecast: {
    comparison: { outcome: 'disagreement', conventional: 'none', experimental: 'preventive' },
    ridge: { available: true, reference_at: epoch, display_valid_until: epoch + 3000, concentrations: [900, 940, 980, 1020]
      .map((co2_ppm, i) => ({ horizon_min: 5 * (i + 1), co2_ppm })) },
  } };
  const { ridge, comparison } = reading.forecast;
  const fresh = predictionView(reading, ridge, epoch + 2000, true);
  assert.deepEqual(fresh.values, [900, 940, 980, 1020]);
  assert.equal(fresh.points.at(-1).x, ridge.reference_at + 20 * 60_000);
  assert.equal(predictionView(reading, ridge, epoch + 3000, true).points.length, 0);
  assert.equal(predictionView(reading, ridge, epoch + 2000, false).values.length, 0);
  assert.equal(predictionView({ ...reading, ts: iso(epoch + step) }, ridge, epoch + 2000, true).values.length, 0);
  assert.match(comparisonText(comparison, false), /Sin comparación vigente/);
});

test('el gráfico separa observaciones, proyecciones y umbrales', (t) => {
  let chart;
  globalThis.document = { documentElement: {} };
  globalThis.getComputedStyle = () => ({ getPropertyValue: (token) => token });
  globalThis.Chart = class { constructor(_, options) { Object.assign(this, options); chart = this; } update() {} };
  t.after(() => { delete globalThis.Chart; delete globalThis.document; delete globalThis.getComputedStyle; });
  const view = makeCo2Chart({});
  view.setData([{ x: epoch, y: 850 }], 1100);
  const series = [{ x: epoch, y: 850 }, { x: epoch + step, y: 900 }];
  view.setProjections([], series);
  const [observed, reference, trend, ridge, operating] = chart.data.datasets;
  assert.equal(observed.data.length, 1);
  assert.equal(reference.data.at(-1).y, 1000);
  assert.equal(reference.data.at(-1).x, epoch + step);
  assert.equal(operating.data.at(-1).y, 1100);
  assert.deepEqual(trend.data, []);
  assert.notDeepEqual(trend.borderDash, ridge.borderDash);
  view.setProjections([], []);
  assert.equal(ridge.data.length, 0);
});
