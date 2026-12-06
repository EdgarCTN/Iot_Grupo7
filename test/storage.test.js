import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { openDb } from '../src/db.js';
import { Pipeline } from '../src/pipeline.js';
import { Simulator } from '../src/sources/simulator.js';
import { mergeLive } from '../public/js/live-data.js';

const epoch = Date.parse('2027-01-01T00:00:00Z');
const at = (minute) => epoch + minute * 60000;
const payload = (minute, co2 = 1100) => ({
  device_id: 'aula', ts: new Date(at(minute)).toISOString(), co2_ppm: co2, temp_c: 22, hum_pct: 50,
});

test('duplicados, historia tardía, reinicio por hueco y eventos monótonos', (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  let now = at(5);
  const config = { dataSource: 'http', deviceIntervalSeconds: 300, now: () => now };
  const pipeline = new Pipeline({ db, bus: new EventEmitter(), config });
  const ingest = (minute, ppm) => pipeline.ingest(payload(minute, ppm), { source: 'http' });
  assert.equal(ingest(5).reading.decision, 'reactive');
  assert.equal(ingest(5, 600).reason, 'duplicate');
  assert.equal(ingest(3, 600).reading.status, 'Histórica');
  assert.equal(db.latest('aula').co2_ppm, 1100);
  assert.equal(db.readings({ liveOnly: true }).length, 1);
  now = at(20);
  assert.equal(ingest(20, 700).reading.temporal_quality, 'gap');
  const [closed] = db.alerts({ device_id: 'aula' });
  assert.equal(closed.close_reason, 'gap');
  assert.equal(closed.duration_min, 0);
  assert.equal(closed.settings.threshold_ppm, 1000);
  assert.equal(ingest(6, 600).reading.disposition, 'late');
  assert.equal(db.alerts({ device_id: 'aula' }).length, 1);
  assert.equal(new Pipeline({ db, bus: new EventEmitter(), config }).ingest(payload(20)).reason, 'duplicate');
});

test('reinicio restaura ajustes sin cambiar el snapshot de eventos anteriores', (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  const config = { dataSource: 'http', deviceIntervalSeconds: 300, now: () => at(10) };
  const first = new Pipeline({ db, bus: new EventEmitter(), config });
  first.ingest(payload(5), { source: 'http' });
  db.updateSettings({ threshold_ppm: 1150 });
  const second = new Pipeline({ db, bus: new EventEmitter(), config });
  second.ingest(payload(10, 1200), { source: 'http' });
  const [current, past] = db.alerts({});
  assert.equal(current.settings.threshold_ppm, 1150);
  assert.equal(past.settings.threshold_ppm, 1000);
  assert.equal(past.close_reason, 'settings_changed');
});

test('simulador avanzado conserva eventos y una reconexión no une ventanas', (t) => {
  const db = openDb(':memory:');
  t.after(() => db.close());
  const config = { dataSource: 'simulator', deviceId: 'aula', simStepMinutes: 5, simIntervalSeconds: 3, seed: false };
  const pipeline = new Pipeline({ db, bus: new EventEmitter(), config });
  const simulator = new Simulator({ config, db, pipeline });
  simulator.configure({ scenario: 'constante', mode: 'closed', transport: 'interrupcion' });
  for (let i = 0; i < 11; i++) simulator.tick();
  assert.equal(db.countReadings({}), 7);
  assert.equal(db.latest('aula').quality, 'gap');
  assert.equal(db.latest('aula').disposition, 'live');
  assert.ok(simulator.status().advanced.recent_events.some((event) => event.kind === 'recovered'));
});

test('snapshot y eventos de reconexión conservan orden y no duplican', () => {
  const rows = [payload(15), payload(5), { ...payload(10), disposition: 'late' }];
  const recovered = mergeLive('aula', 10, rows, [payload(5, 711), payload(20, 800)]);
  assert.deepEqual(recovered.map(({ ts }) => ts), [payload(15).ts, payload(20).ts]);
  assert.equal(mergeLive('aula', 30, rows, [payload(5, 711)])[0].co2_ppm, 711);
});

test('la orden real del ventilador virtual cambia solo la latente en lazo cerrado', (t) => {
  function simulate(mode) {
    const db = openDb(':memory:');
    t.after(() => db.close());
    const config = { dataSource: 'simulator', deviceId: 'aula', simStepMinutes: 5, simIntervalSeconds: 3, seed: false };
    const pipeline = new Pipeline({ config, db, bus: new EventEmitter() });
    const simulator = new Simulator({ config, db, pipeline });
    simulator.configure({ scenario: 'constante', mode, parameters: { initial_ppm: 1100, noise_ppm: 0 } });
    for (let i = 0; i < 3; i++) simulator.tick();
    const reading = db.latest('aula');
    assert.equal(reading.fan, 1);
    return JSON.parse(reading.simulation);
  }
  const open = simulate('open');
  const closed = simulate('closed');
  assert.equal(open.fan_applied, false);
  assert.equal(closed.fan_applied, true);
  assert.ok(closed.latent_ppm < open.latent_ppm);
});
