import test from 'node:test';
import assert from 'node:assert/strict';
import { classify, STATUS, DEFAULT_SETTINGS as S } from '../src/core/status.js';

test('Normal: tendencia <= 2 y CO2 bajo el umbral', () => {
  assert.equal(classify({ co2: 600, trend: 1, eta: 400 }, S), STATUS.NORMAL);
  assert.equal(classify({ co2: 600, trend: 2, eta: 200 }, S), STATUS.NORMAL);
  assert.equal(classify({ co2: 900, trend: -10, eta: null }, S), STATUS.NORMAL);
});

test('En ascenso: tendencia > 2 con ETA > 20', () => {
  assert.equal(classify({ co2: 600, trend: 3, eta: 133 }, S), STATUS.RISING);
  assert.equal(classify({ co2: 700, trend: 12, eta: 25 }, S), STATUS.RISING);
});

test('Alerta temprana: ETA <= 20 con tendencia > 2, o CO2 >= umbral', () => {
  assert.equal(classify({ co2: 900, trend: 6, eta: 16.7 }, S), STATUS.ALERT);
  assert.equal(classify({ co2: 800, trend: 10, eta: 20 }, S), STATUS.ALERT);
  assert.equal(classify({ co2: 1000, trend: 0, eta: null }, S), STATUS.ALERT);
  assert.equal(classify({ co2: 1300, trend: -20, eta: null }, S), STATUS.ALERT);
});

test('respeta parametros editables', () => {
  const s = { ...S, threshold_ppm: 800 };
  assert.equal(classify({ co2: 850, trend: 0, eta: null }, s), STATUS.ALERT);
});
