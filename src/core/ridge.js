import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { HORIZONS, firstForecastCrossing } from './forecast.js';
import { linearTrend } from './trend.js';

export const RIDGE_SHA256 = '8d00d85b04b54063c60082e7f52037257b8668e65b45dc9336004ab8ad72ceb0';
const artifact = new URL('../../data/evaluation/evidence/ml-v1/model/ridge_parameters.json', import.meta.url);
const cadence = 300_000;
const features = [
  'co2_ppm', 'co2_delta_5min', 'co2_lag_5min', 'co2_lag_10min', 'co2_lag_15min',
  'co2_mean_15min', 'co2_sd_15min', 'co2_min_15min', 'co2_max_15min',
  'co2_slope_15min', 'co2_slope_change_15min',
];

export function ridgeFeatures(window) {
  if (window.length < 4) return { reason: 'insufficient_window' };
  const tail = window.slice(-4);
  if (tail.some((p, i) => !Number.isFinite(p.timestamp) || i && p.timestamp - tail[i - 1].timestamp !== cadence)) {
    return { reason: 'invalid_cadence' };
  }
  const [a, b, c, d] = tail.map((p) => p.co2);
  const values = [a, b, c, d];
  if (values.some((v) => !Number.isFinite(v) || v <= 0)) return { reason: 'invalid_co2' };
  const mean = (a + b + c + d) / 4;
  const sd = Math.sqrt(values.reduce((sum, x) => sum + (x - mean) ** 2, 0) / 4);
  const points = tail.map(({ timestamp: t, co2: v }) => ({ t, v }));
  return { values: [d, d - c, c, b, a, mean, sd, Math.min(...values), Math.max(...values),
    linearTrend(points), linearTrend(points.slice(1)) - linearTrend(points.slice(0, 3))] };
}

export function ridgeLinear(head, values) {
  return Math.max(0, head.intercept + head.weights.reduce((sum, weight, i) =>
    sum + weight * ((values[i] - head.mean[i]) / head.scale[i]), 0));
}

export function loadRidge(path = artifact) {
  const info = { method: 'ridge', version: 'aulaco2-ml-v1', artifact_sha256: RIDGE_SHA256,
    threshold_ppm: 1000, window_minutes: 15, required_points: 4, mode: 'shadow' };
  let model;
  let reason = null;
  try {
    const bytes = readFileSync(path);
    if (createHash('sha256').update(bytes).digest('hex') !== RIDGE_SHA256) reason = 'artifact_integrity';
    else {
      model = JSON.parse(bytes);
      const vector = (x) => Array.isArray(x) && x.length === features.length && x.every(Number.isFinite);
      if (model.version !== info.version || model.cadence_ms !== cadence || model.window_min !== 15
        || model.input_set !== 'co2' || JSON.stringify(model.feature_order) !== JSON.stringify(features)
        || model.models?.length !== HORIZONS.length || !model.models.every((head, i) =>
          head.horizon_min === HORIZONS[i] && vector(head.mean) && vector(head.weights)
          && vector(head.scale) && head.scale.every((x) => x > 0) && Number.isFinite(head.intercept))) {
        reason = 'artifact_schema';
      }
    }
  } catch {
    reason = 'artifact_unavailable';
  }
  return {
    status: { ...info, ready: reason === null, reason },
    predict({ window, reference_at, cadence_ms, quality }, now) {
      const base = { ...info, available: false, reference_at, prediction_at: now, quality,
        window_points: window.length, concentrations: [], crossing: null, valid_until: null };
      if (reason) return { ...base, reason };
      if (cadence_ms !== cadence) return { ...base, reason: 'unsupported_cadence' };
      const extraction = ridgeFeatures(window);
      if (extraction.reason) return { ...base, reason: extraction.reason };
      if (!Number.isFinite(now) || window.at(-1).timestamp !== reference_at || now < reference_at
        || now >= reference_at + cadence) return { ...base, reason: 'expired_or_future_window' };
      const concentrations = model.models.map((head) => ({
        horizon_min: head.horizon_min, co2_ppm: ridgeLinear(head, extraction.values),
      }));
      if (concentrations.some((p) => !Number.isFinite(p.co2_ppm))) return { ...base, reason: 'invalid_prediction' };
      return { ...base, available: true, reason: null, valid_until: reference_at + cadence, concentrations,
        crossing: firstForecastCrossing(window.at(-1).co2, concentrations, info.threshold_ppm) };
    },
  };
}

export function compareShadow(ridge, forecast, decision, threshold) {
  const experimental = ridge.available ? ridge.crossing?.type ?? 'none' : null;
  const conventional = decision ?? 'none';
  const outcome = !ridge.available ? 'ridge_unavailable'
    : threshold !== ridge.threshold_ppm ? 'different_thresholds'
    : !forecast.available && conventional !== 'reactive' ? 'conventional_unavailable'
    : experimental === conventional ? 'agreement' : 'disagreement';
  return { conventional, experimental, outcome };
}
