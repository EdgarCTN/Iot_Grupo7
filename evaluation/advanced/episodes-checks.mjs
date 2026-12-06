import test from 'node:test';
import assert from 'node:assert/strict';
import { alertEntries, crossings, score, trace } from './episodes.js';

const readings = (values) => values.map((ppm, i) => ({ t: i * 5, ppm }));

test('ciclos con rearme explícito y primer cruce por ciclo', () => {
  const cycles = crossings(readings([900, 1100, 990, 1010, 940, 1060]), 5, 950);
  assert.deepEqual(cycles, [{ start: 0, cross: 2.5, end: 20 }, { start: 20, cross: 22.5, end: 25 }]);
  assert.deepEqual(crossings([{ t: 0, ppm: 900 }, { t: 10, ppm: 1100 }], 5), []);
});

test('ventana vencida no extrapola y umbral reactivo se mantiene', () => {
  const rows = trace([...readings([900, 960]), { t: 15, ppm: 990 }, { t: 20, ppm: 1010 }], 'trend');
  assert.equal(rows[2].gap, true);
  assert.equal(rows[2].window_valid, false);
  assert.equal(rows[2].preventive, false);
  assert.equal(rows[3].reactive, true);
});

test('repeticiones no crean oportunidades y el seguimiento incompleto censura', () => {
  const rows = trace(readings([790, 830, 790, 850, 975, 1010]), 'fixed800');
  const entries = alertEntries(rows, 'preventive');
  const value = score({ start: 0, end: 25, cross: 24 }, rows, entries, [], true);
  assert.equal(value.classification, 'correct');
  assert.equal(value.repeats, 1);
  assert.equal(value.lead, 19);
  const negative = score({ start: 0, end: 20, cross: null }, rows.slice(0, 5), entries, [], true);
  assert.equal(negative.classification, 'censored');
});
