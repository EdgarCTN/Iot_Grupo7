import test from 'node:test';
import assert from 'node:assert/strict';
import { firstForecastCrossing, persistenceForecast, resolveForecast } from '../src/core/forecast.js';

const fixture = {
  device_id: 'aula', threshold: 1000, cadence_ms: 300000, min_points: 3, reference_at: 600000, quality: 'regular',
  window: [800, 850, 900].map((co2, i) => ({ timestamp: i * 300000, co2 })),
};

test('el contrato conserva cuatro horizontes y no depende solo del de 20 min', () => {
  const forecast = resolveForecast(fixture);
  assert.deepEqual(forecast.concentrations.map((p) => p.co2_ppm), [950, 1000, 1050, 1100]);
  assert.deepEqual(firstForecastCrossing(900, [
    { horizon_min: 5, co2_ppm: 1100 }, { horizon_min: 20, co2_ppm: 800 },
  ], 1000), { type: 'preventive', horizon_min: 5, eta_min: 2.5 });
  assert.equal(resolveForecast(fixture, persistenceForecast).method, 'persistence');
});

test('un predictor fallido, inválido o vencido utiliza tendencia', () => {
  assert.equal(resolveForecast(fixture, () => { throw new Error('fallo'); }).reason, 'predictor_error');
  assert.equal(resolveForecast(fixture, () => ({ available: false })).method, 'linear-trend');
  assert.equal(resolveForecast(fixture, () => ({ valid_until: fixture.reference_at })).reason, 'expired_predictor');
});

test('sin historial vigente queda el aviso reactivo y un pronóstico no disponible', () => {
  assert.equal(resolveForecast(fixture, null, 900000).reason, 'expired_window');
  const reactive = resolveForecast({ ...fixture, window: [{ timestamp: 600000, co2: 1000 }] });
  assert.equal(reactive.available, false);
  assert.deepEqual(reactive.crossing, { type: 'reactive', eta_min: 0 });
  const invalid = resolveForecast({ ...fixture, window: [fixture.window[0], fixture.window[2]] });
  assert.equal(invalid.reason, 'invalid_window');
});
