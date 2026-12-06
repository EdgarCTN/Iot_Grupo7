export const categories = [
  'correct', 'beyond_horizon', 'false_alarm', 'reactive', 'post_crossing',
  'cross_without_warning', 'negative_no_warning', 'censored', 'invalid',
];

export function quantile(sorted, p) {
  if (!sorted.length) return null;
  const index = (sorted.length - 1) * p;
  const low = Math.floor(index);
  const high = Math.ceil(index);
  return sorted[low] + (index - low) * (sorted[high] - sorted[low]);
}

const ratio = (numerator, denominator) => denominator ? numerator / denominator : null;
const mean = (values) => ratio(values.reduce((sum, x) => sum + x, 0), values.length);

export function errorStats(errors) {
  const values = errors.map(({ error }) => error);
  return {
    count: values.length,
    signed: values.reduce((a, b) => a + b, 0),
    absolute: values.reduce((a, b) => a + Math.abs(b), 0),
  };
}

export function summarize(rows) {
  const counts = Object.fromEntries(categories.map((name) => [name, 0]));
  const theory = { ...counts };
  const sums = { cover: 0, positive: 0, negative: 0, repeated: 0, reactives: 0, discordant: 0,
    etaCount: 0, etaSigned: 0, etaAbsolute: 0 };
  const lead = [];
  const delays = [];
  const etaSessionMean = [];
  const etaSessionMae = [];
  for (const row of rows) {
    const { observed, theoretical, errors } = row;
    counts[observed.category]++;
    theory[theoretical.category]++;
    sums.repeated += row.repeats;
    if (row.reactive !== null) sums.reactives++;
    if (row.discordant) sums.discordant++;
    if (observed.category === 'invalid' || observed.category === 'censored') continue;
    if (row.positive) sums.positive++;
    else sums.negative++;
    if (observed.lead !== null) {
      sums.cover++;
      lead.push(observed.lead);
    }
    if (row.delay !== null) delays.push(row.delay);
    if (errors.count) {
      sums.etaCount += errors.count;
      sums.etaSigned += errors.signed;
      sums.etaAbsolute += errors.absolute;
      etaSessionMean.push(errors.signed / errors.count);
      etaSessionMae.push(errors.absolute / errors.count);
    }
  }
  const alerts = counts.correct + counts.beyond_horizon + counts.false_alarm;
  lead.sort((a, b) => a - b);
  delays.sort((a, b) => a - b);
  const q1 = quantile(lead, 0.25);
  const q3 = quantile(lead, 0.75);
  return {
    sessions: rows.length, evaluated: sums.positive + sums.negative,
    positive: sums.positive, negative: sums.negative, ...counts,
    ...Object.fromEntries(Object.entries(theory).map(([key, value]) => [`theory_${key}`, value])),
    observed_latent_disagreements: sums.discordant, threshold_samples_with_reactive_state: sums.reactives,
    repeated_alerts: sums.repeated, omitted_preventive: sums.positive - sums.cover,
    preventive_evaluable: alerts, timely_positive: counts.correct, covered_positive: sums.cover,
    accuracy_among_alerts: ratio(counts.correct, alerts),
    timely_detection: ratio(counts.correct, sums.positive),
    preventive_coverage: ratio(sums.cover, sums.positive),
    false_alarm_rate: ratio(counts.false_alarm, sums.negative),
    lead_n: lead.length, lead_q1: q1, lead_median: quantile(lead, 0.5), lead_q3: q3,
    lead_iqr: q1 === null ? null : q3 - q1,
    eta_readings: sums.etaCount, eta_sessions: etaSessionMean.length,
    eta_bias: ratio(sums.etaSigned, sums.etaCount), eta_mae: ratio(sums.etaAbsolute, sums.etaCount),
    eta_mean_session_bias: mean(etaSessionMean), eta_mean_session_mae: mean(etaSessionMae),
    reactive_delay_n: delays.length, reactive_delay_mean: mean(delays),
    reactive_delay_median: quantile(delays, 0.5),
  };
}

export function criterion(value, threshold, atLeast = true) {
  if (value === null) return 'not_evaluable';
  const meets = atLeast ? value >= threshold : value <= threshold;
  return meets ? 'pass' : 'fail';
}
