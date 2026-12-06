import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceWindow, measurementTime, temporalDisposition } from '../src/core/time.js';

test('distingue reloj de recepción y fecha válida con zona', () => {
  assert.deepEqual(measurementTime(undefined, 7), { t: 7, clock: 'receipt' });
  assert.equal(measurementTime('2026-02-30T12:00:00Z', 7), null);
  assert.equal(measurementTime('2026-02-28T12:00:00', 7), null);
  assert.deepEqual(measurementTime('2024-02-29T07:00:00-05:00', 7),
    { t: Date.parse('2024-02-29T12:00:00Z'), clock: 'measurement' });
});

test('ventana declara irregularidad y se corta ante huecos', () => {
  const last = [{ t: 0, v: 450 }];
  assert.equal(advanceWindow(last, { t: 5, v: 500 }, 5).quality, 'regular');
  assert.equal(advanceWindow(last, { t: 6, v: 500 }, 5).quality, 'irregular');
  assert.deepEqual(advanceWindow(last, { t: 10, v: 500 }, 5),
    { points: [{ t: 10, v: 500 }], quality: 'gap' });
});

test('los datos tardíos, vencidos y futuros no deciden el estado', () => {
  const policy = (opts) => temporalDisposition({ t: 300, received: 300, last: 200, cadenceMs: 100, simulated: false, ...opts });
  assert.equal(policy({}), 'live');
  assert.equal(policy({ t: 199 }), 'late');
  assert.equal(policy({ received: 501 }), 'stale');
  assert.equal(policy({ t: 60301 }), 'future');
  assert.equal(policy({ t: 60301, simulated: true }), 'live');
});
