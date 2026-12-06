import { linearTrend } from './trend.js';

export const HORIZONS = Object.freeze([5, 10, 15, 20]);
const minute = 60_000;

export function conventionalForecast(input) {
  const slope = linearTrend(input.window.map(({ timestamp, co2 }) => ({ t: timestamp, v: co2 })));
  const concentration = input.window.at(-1).co2;
  return {
    method: 'linear-trend', version: '1', reference_at: input.reference_at,
    valid_until: input.reference_at + input.cadence_ms,
    concentrations: HORIZONS.map((horizon) => ({ horizon_min: horizon, co2_ppm: Math.max(0, concentration + slope * horizon) })),
  };
}

export function persistenceForecast(input) {
  const common = conventionalForecast(input);
  const co2 = input.window.at(-1).co2;
  return { ...common, method: 'persistence', concentrations: HORIZONS.map((horizon) => ({ horizon_min: horizon, co2_ppm: co2 })) };
}

function validateForecast(output, input, now) {
  return output?.available !== false && typeof output?.method === 'string' && output.method.length > 0
    && typeof output.version === 'string' && output.version.length > 0
    && output.reference_at === input.reference_at && Number.isFinite(output.valid_until)
    && output.valid_until > now && Array.isArray(output.concentrations)
    && output.concentrations.length === HORIZONS.length
    && output.concentrations.every((p, i) => p?.horizon_min === HORIZONS[i]
      && Number.isFinite(p.co2_ppm) && p.co2_ppm >= 0);
}

export function firstForecastCrossing(current, predictions, target) {
  if (current >= target) return { type: 'reactive', eta_min: 0 };
  let previous = { horizon_min: 0, co2_ppm: current };
  for (const point of predictions) {
    if (point.co2_ppm >= target) {
      const span = point.horizon_min - previous.horizon_min;
      return {
        type: 'preventive', horizon_min: point.horizon_min,
        eta_min: previous.horizon_min + span * (target - previous.co2_ppm) / (point.co2_ppm - previous.co2_ppm),
      };
    }
    previous = point;
  }
  return null;
}

export function resolveForecast(input, predictor, now = input.reference_at) {
  const { window, reference_at, cadence_ms, quality, threshold, min_points } = input;
  const current = window.at(-1)?.co2;
  const base = { available: false, reference_at, prediction_at: now, quality, concentrations: [],
    crossing: current >= threshold ? { type: 'reactive', eta_min: 0 } : null };
  const invalid = !Number.isFinite(reference_at) || !Number.isFinite(now)
    || cadence_ms <= 0 || !Number.isFinite(cadence_ms) || !Number.isFinite(threshold)
    || !Number.isInteger(min_points) || min_points < 2
    || window.some((row, i) => !Number.isFinite(row.timestamp) || !Number.isFinite(row.co2) || row.co2 < 0
      || i && (row.timestamp <= window[i - 1].timestamp || row.timestamp - window[i - 1].timestamp > cadence_ms * 1.5));
  if (invalid || window.at(-1)?.timestamp !== reference_at) return { ...base, reason: 'invalid_window' };
  if (window.length < min_points) return { ...base, reason: 'insufficient_window' };
  if (now >= reference_at + cadence_ms) return { ...base, reason: 'expired_window' };
  let reason = null;
  if (predictor) {
    try {
      const output = predictor({ ...input, horizons_min: HORIZONS });
      if (validateForecast(output, input, now)) {
        return { ...output, prediction_at: now, available: true, quality, reason: null,
          crossing: firstForecastCrossing(current, output.concentrations, threshold) };
      }
      reason = output?.valid_until <= now ? 'expired_predictor' : 'unavailable_predictor';
    } catch {
      reason = 'predictor_error';
    }
  }
  const fallback = conventionalForecast(input);
  return { ...fallback, prediction_at: now, available: true, quality, reason,
    crossing: firstForecastCrossing(current, fallback.concentrations, threshold) };
}
