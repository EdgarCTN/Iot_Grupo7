import { linearTrend, etaToThreshold } from '../../src/core/trend.js';
import { classify, STATUS } from '../../src/core/status.js';
import { config } from './series.js';

export function trendTrace(readings, profile, settings = config.trend) {
  const target = config.target_ppm;
  return readings.map(({ t, co2 }, i) => {
    const points = readings.slice(Math.max(0, i + 1 - settings.n), i + 1)
      .map((r) => ({ t: r.t * 60000, v: r.co2 }));
    const available = profile === 'backend' || points.length === settings.n;
    const slope = available ? linearTrend(points) : null;
    const etaRaw = slope > settings.eta_min_slope ? (target - co2) / slope : null;
    const backendEta = profile === 'backend'
      ? etaToThreshold(co2, target, slope, settings.eta_min_slope) : null;
    const eta = profile === 'backend'
      ? backendEta === null ? null : Math.round(backendEta * 10) / 10
      : etaRaw;
    const status = classify({ co2, trend: slope, eta }, {
      threshold_ppm: target, rise_ppm_min: settings.rise, eta_alert_min: settings.horizon,
    });
    return { t, co2, slope, eta, status, preventive: co2 < target && status === STATUS.ALERT };
  });
}

export function episodes(trace) {
  const out = [];
  let open = null;
  for (const point of trace) {
    if (point.preventive) {
      if (!open) {
        open = [];
        out.push(open);
      }
      open.push(point);
    } else {
      open = null;
    }
  }
  return out;
}

export function detectorRuns(session, crossing) {
  const anchors = session.readings;
  const targetSample = anchors.find(({ co2 }) => co2 >= config.target_ppm)?.t ?? null;
  const fixed = episodes(anchors.map(({ t, co2 }) => ({
    t, co2, eta: null, preventive: config.preventive_ppm <= co2 && co2 < config.target_ppm,
  })));
  const runs = [
    { detector: 'fixed1000', profile: 'fixed', variant: 'base', horizons: [config.trend.horizon],
      episodes: [], reactive: targetSample },
    { detector: 'fixed800', profile: 'fixed', variant: 'base', horizons: config.preventive_horizons_min,
      episodes: fixed, reactive: null },
  ];
  function addTrend(profile, { id = 'base', ...variation } = {}) {
    const settings = { ...config.trend, ...variation };
    const trace = trendTrace(anchors, profile, settings);
    const detected = episodes(trace);
    const horizons = settings.horizon === config.trend.horizon
      ? [settings.horizon] : [settings.horizon, config.trend.horizon];
    runs.push({
      detector: 'trend', profile, variant: id, ownHorizon: settings.horizon, horizons,
      episodes: detected, reactive: targetSample, trace,
      errors: crossing.time == null ? [] : (detected[0] ?? [])
        .filter(({ t, eta }) => t < crossing.time && eta !== null)
        .map(({ t, co2, eta }) => ({ t, co2, eta, error: eta - (crossing.time - t) })),
    });
  }
  addTrend('article');
  addTrend('backend');
  if (session.kind === 'positive' && session.sigma === config.baseline_sigma_ppm) {
    for (const variant of config.sensitivity) addTrend('article', variant);
  }
  return runs;
}

export function outcome({ reference, invalid, preventive, reactive, start, end, horizon }) {
  const result = (category, reason, lead = null, complete = null) =>
    ({ category, reason, lead, complete });
  if (invalid) return result('invalid', invalid);
  if (reference !== null) {
    if (preventive !== null) {
      const lead = reference - preventive;
      if (lead === 0) return result('reactive', 'preventive_timestamp_equals_crossing');
      if (lead < 0) return result('post_crossing', 'first_preventive_after_crossing');
      return lead <= horizon
        ? result('correct', 'crossing_within_horizon', lead)
        : result('beyond_horizon', 'crossing_after_horizon', lead);
    }
    return reactive !== null
      ? result('reactive', 'threshold_sample_without_preventive')
      : result('cross_without_warning', 'no_preventive_or_threshold_warning');
  }
  const complete = end - (preventive ?? start) >= horizon;
  if (!complete) {
    return result('censored', preventive === null ? 'short_session_without_warning' : 'short_followup_after_warning',
      null, complete);
  }
  if (preventive !== null) return result('false_alarm', 'horizon_observed_without_crossing', null, complete);
  return result('negative_no_warning', 'no_crossing_or_preventive_warning', null, complete);
}
