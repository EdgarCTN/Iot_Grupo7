import test from 'node:test';
import assert from 'node:assert/strict';
import { computeKpis } from '../src/core/kpis.js';

const mk = (min, co2, trend) => ({ t: min * 60000, co2, trend });
const data = [mk(0, 500, 0), mk(5, 700, 12), mk(10, 900, 12), mk(15, 1100, 12), mk(20, 900, -10), mk(25, 600, -12), mk(30, 500, -5), mk(35, 500, 0)];

test('KPIs de CO2 sobre una serie sintetica', () => {
  const k = computeKpis(data, [], { threshold: 1000 });
  assert.equal(k.samples, 8);
  assert.equal(k.co2_variation_ppm, 600);
  assert.equal(k.avg_rise_ppm_min, 12);
  assert.equal(k.threshold_crossings, 1);
  assert.equal(k.avg_time_to_threshold_min, 15);
  assert.equal(k.ventilation_episodes, 1);
  assert.equal(k.avg_reduction_ppm, 600);
});

test('porcentaje de alertas correctas', () => {
  const alerts = [
    { co2_start: 800, co2_max: 1100, threshold: 1000 },
    { co2_start: 900, co2_max: 950, threshold: 1000 },
    { co2_start: 1050, co2_max: 1200, threshold: 1000 },
  ];
  const k = computeKpis(data, alerts, { threshold: 1000 });
  assert.equal(k.alerts_total, 3);
  assert.equal(k.alerts_correct, 1);
  assert.equal(k.alerts_correct_pct, 33.3);
});

test('rango vacio no falla', () => {
  const k = computeKpis([], [], { threshold: 1000 });
  assert.equal(k.samples, 0);
  assert.equal(k.co2_variation_ppm, null);
  assert.equal(k.alerts_correct_pct, null);
});
