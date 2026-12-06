import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceStep, RoomScenario, transportEvent } from '../src/simulation/environment.js';

const room = { volume_m3: 100, outdoor_ppm: 400, generation_l_s: 0.01, ach: 1 };
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} versus ${b}`);

test('balance en ppm/min, sin renovación y sin fuentes', () => {
  close(balanceStep(500, { ...room, ach: 0 }, 10), 560);
  close(balanceStep(500, { ...room, generation_l_s: 0 }, 60), 400 + 100 / Math.E);
  close(balanceStep(400, room, 60), 400 + 360 * (1 - 1 / Math.E));
  close(balanceStep(500, room, 1e5), 760);
  close(balanceStep(500, { ...room, ach: 1e-12 }, 10), 560);
  assert.throws(() => balanceStep(500, { ...room, volume_m3: 0 }, 10), RangeError);
  assert.throws(() => balanceStep(500, { ...room, ach: -1 }, 10), RangeError);
});

test('intervalos que cruzan eventos conservan la evolución exacta', () => {
  const settings = { preset: 'ventilacion_repentina', seed: 194 };
  const a = new RoomScenario(settings);
  const b = new RoomScenario(settings);
  const whole = a.sample(60);
  b.advance(45);
  assert.deepEqual(whole, b.sample(15));
  assert.ok(whole.latent_ppm < new RoomScenario({ ...settings, preset: 'constante' }).sample(60).latent_ppm);
});

test('lazo abierto ignora al ventilador; cerrado incrementa el ACH y reduce la latente', () => {
  const fixture = { preset: 'constante', seed: 42, parameters: { initial_ppm: 1100 } };
  const open = new RoomScenario(fixture);
  const control = new RoomScenario(fixture);
  const closed = new RoomScenario({ ...fixture, mode: 'closed' });
  const baseline = open.sample(5, true);
  assert.deepEqual(baseline, control.sample(5, false));
  assert.equal(baseline.fan_applied, false);
  const intervention = closed.sample(5, true);
  assert.equal(intervention.fan_applied, true);
  assert.ok(intervention.controls.ach > baseline.controls.ach);
  assert.ok(intervention.latent_ppm < baseline.latent_ppm);
});

test('fallos de transporte son deterministas y la interrupción se recupera', () => {
  assert.equal(transportEvent('faltantes', 3), 'missing');
  assert.equal(transportEvent('duplicados', 2), 'duplicate');
  assert.equal(transportEvent('retrasados', 2), 'delay');
  assert.equal(transportEvent('interrupcion', 9), 'offline');
  assert.equal(transportEvent('interrupcion', 11), 'recovered');
});
