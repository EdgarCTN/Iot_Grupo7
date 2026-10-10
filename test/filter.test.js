import test from 'node:test';
import assert from 'node:assert/strict';
import { filterReading } from '../src/core/filter.js';

const ok = { co2_ppm: 700, temp_c: 22, hum_pct: 50 };

test('acepta lectura valida y limites inclusivos', () => {
  assert.equal(filterReading(ok).ok, true);
  assert.equal(filterReading({ co2_ppm: 400, temp_c: -10, hum_pct: 0 }).ok, true);
  assert.equal(filterReading({ co2_ppm: 5000, temp_c: 60, hum_pct: 100 }).ok, true);
});

test('descarta valores fuera de rango o no numericos', () => {
  assert.equal(filterReading({ ...ok, co2_ppm: 399 }).ok, false);
  assert.equal(filterReading({ ...ok, co2_ppm: 5001 }).ok, false);
  assert.equal(filterReading({ ...ok, temp_c: 61 }).ok, false);
  assert.equal(filterReading({ ...ok, hum_pct: 101 }).ok, false);
  const r = filterReading({ co2_ppm: NaN, temp_c: 99, hum_pct: -1 });
  assert.equal(r.ok, false);
  assert.equal(r.reasons.length, 3);
});
