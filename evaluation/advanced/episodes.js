import { linearTrend, etaToThreshold } from '../../src/core/trend.js';
import { classify, DEFAULT_SETTINGS, STATUS } from '../../src/core/status.js';
import { advanceWindow } from '../../src/core/time.js';

const target = 1000;
export const horizon = 20;

export function crossings(points, maxGap, rearm = null) {
  const results = [];
  let start = 0;
  let active = null;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1], points[i]];
    if (active && b.ppm <= rearm) {
      active.end = b.t;
      active = null;
      start = b.t;
    }
    if (!active && a.ppm < target && b.ppm >= target && b.t - a.t <= maxGap) {
      const cross = a.t + (b.t - a.t) * (target - a.ppm) / (b.ppm - a.ppm);
      const cycle = { start, cross, end: null };
      results.push(cycle);
      if (rearm !== null) active = cycle;
    }
  }
  if (rearm === null) return results;
  const end = points.at(-1).t;
  if (active) active.end = end;
  else results.push({ start, cross: null, end });
  return results;
}

export function trace(points, method) {
  let window = [];
  return points.map((point) => {
    const { points: next, quality } = advanceWindow(window, { t: point.t * 60000, v: point.ppm }, 300000);
    window = next;
    const available = window.length >= DEFAULT_SETTINGS.trend_n;
    const slope = available ? linearTrend(window.slice(-DEFAULT_SETTINGS.trend_n)) : 0;
    const estimate = etaToThreshold(point.ppm, target, slope);
    const eta = estimate == null ? null : Math.round(estimate * 10) / 10;
    const state = classify({ co2: point.ppm, trend: slope, eta });
    const predictive = method === 'trend' && state === STATUS.ALERT && point.ppm < target;
    return {
      ...point, gap: quality === 'gap', window_valid: available, eta: method === 'trend' ? eta : null,
      preventive: method === 'fixed800' ? point.ppm >= 800 && point.ppm < target : predictive,
      reactive: method !== 'fixed800' && point.ppm >= target,
    };
  });
}

export function alertEntries(rows, field) {
  return rows.filter((row, i) => row[field] && (row.gap || !rows[i - 1]?.[field]));
}

export function score(cycle, rows, preventive, reactive, includeEnd) {
  const inRange = (r) => r.t >= cycle.start && (includeEnd ? r.t <= cycle.end : r.t < cycle.end);
  const before = (r) => cycle.cross === null || r.t < cycle.cross;
  const available = rows.filter(inRange);
  const inputs = available.filter(before);
  const entries = preventive.filter(inRange);
  const pre = entries.find(before);
  const post = cycle.cross === null ? undefined : entries.find((r) => !before(r));
  const actual = reactive.find(inRange);
  const first = pre ?? post;
  const lead = pre && cycle.cross !== null ? cycle.cross - pre.t : null;
  const result = {
    classification: 'not_evaluable', predicted_at: first?.t ?? null, post_at: post?.t ?? null,
    reactive_at: actual?.t ?? null, repeats: Math.max(0, entries.length - 1), lead, errors: [],
    observations_pre_cross: inputs.length, valid_windows_pre_cross: inputs.filter((r) => r.window_valid).length,
  };
  const followup = (pre?.t ?? cycle.start) + horizon;
  if (!inputs.length) return result;
  if (lead !== null) {
    result.classification = lead <= horizon ? 'correct' : 'beyond';
    for (const point of available.slice(available.indexOf(pre))) {
      if (!before(point) || !point.preventive || (point !== pre && point.gap)) break;
      if (point.eta !== null) result.errors.push({ t: point.t, eta: point.eta, error: point.eta - (cycle.cross - point.t) });
    }
  } else if (cycle.cross !== null) {
    result.classification = post ? 'post' : actual ? 'reactive' : 'omitted';
  } else if (cycle.end < followup || !available.some(({ t }) => t > followup - 5 && t <= followup)) {
    result.classification = 'censored';
  } else {
    result.classification = pre ? 'false_alarm' : 'negative_no_warning';
  }
  return result;
}
