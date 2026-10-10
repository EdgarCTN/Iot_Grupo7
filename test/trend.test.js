import test from 'node:test';
import assert from 'node:assert/strict';
import { linearTrend, etaToThreshold } from '../src/core/trend.js';

const T0 = Date.parse('2026-10-10T09:00:00Z');
const pts = (vals, stepMin = 5) => vals.map((v, i) => ({ t: T0 + i * stepMin * 60000, v }));

test('pendiente en ppm/min con timestamps reales', () => {
  assert.ok(Math.abs(linearTrend(pts([600, 660, 720])) - 12) < 1e-9);
  assert.ok(Math.abs(linearTrend(pts([720, 660, 600])) + 12) < 1e-9);
  assert.ok(Math.abs(linearTrend(pts([600, 600, 600]))) < 1e-9);
});

test('usa tiempos reales, no indices (intervalos irregulares)', () => {
  const p = [{ t: T0, v: 500 }, { t: T0 + 60000, v: 510 }, { t: T0 + 600000, v: 1000 }];
  assert.ok(Math.abs(linearTrend(p) - 51.8) < 0.1); // por indice daria 250
});

test('casos borde: <2 puntos o misma marca de tiempo', () => {
  assert.equal(linearTrend([]), 0);
  assert.equal(linearTrend(pts([700])), 0);
  assert.equal(linearTrend([{ t: T0, v: 1 }, { t: T0, v: 5 }]), 0);
});

test('ETA solo con tendencia > 0.5', () => {
  assert.equal(etaToThreshold(700, 1000, 0.5), null);
  assert.equal(etaToThreshold(700, 1000, -3), null);
  assert.equal(etaToThreshold(700, 1000, 10), 30);
  assert.equal(etaToThreshold(1100, 1000, 10), 0);
});
