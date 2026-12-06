import { join } from 'node:path';
import { csv, writeText } from './files.js';
import { config } from './series.js';

const base = (r) => r.sigma === config.baseline_sigma_ppm && r.variant === 'base';
const article = (r) => r.detector === 'trend' && r.profile === 'article';
const fixed800 = (r) => r.detector === 'fixed800';
const positive = (r) => r.latent_kind === 'positive';
const negative = (r) => r.latent_kind === 'negative';
const h20 = (r) => r.horizon === config.trend.horizon;

function tableV(summary) {
  return config.positive_rates.map((rate) => {
    const group = summary.filter((r) => base(r) && positive(r) && r.rate === rate);
    const tr = group.find(article);
    const fixed = group.find((r) => fixed800(r) && h20(r));
    const reactive = group.find((r) => r.detector === 'fixed1000');
    const counts = Object.fromEntries(group.filter(fixed800).flatMap((r) => [
      [`fixed800_correct_h${r.horizon}`, r.correct], [`fixed800_positive_h${r.horizon}`, r.positive],
      [`fixed800_evaluable_alerts_h${r.horizon}`, r.preventive_evaluable],
    ]));
    return {
      rate_ppm_min: rate, trend_sessions: tr.sessions, trend_positive: tr.positive, trend_lead_n: tr.lead_n,
      trend_q1: tr.lead_q1, trend_median: tr.lead_median, trend_q3: tr.lead_q3,
      trend_correct: tr.correct, trend_evaluable_alerts: tr.preventive_evaluable,
      trend_alert_accuracy: tr.accuracy_among_alerts, trend_detection: tr.timely_detection,
      trend_coverage: tr.preventive_coverage, trend_omitted: tr.omitted_preventive,
      fixed800_lead_n: fixed.lead_n, fixed800_q1: fixed.lead_q1,
      fixed800_median: fixed.lead_median, fixed800_q3: fixed.lead_q3, ...counts,
      reactive_count: reactive.reactive, reactive_delay_median: reactive.reactive_delay_median,
      reactive_delay_mean: reactive.reactive_delay_mean, trend_eta_bias: tr.eta_bias,
      trend_eta_mae: tr.eta_mae, trend_eta_readings: tr.eta_readings, trend_eta_sessions: tr.eta_sessions,
    };
  });
}

const historical = {
  3: { article: [0, 0, 0], fixed: [0, 194, 194] },
  6: { article: [0, 2, 200], fixed: [0, 200, 200] },
  12: { article: [25, 200, 200], fixed: [0, 200, 200] },
};
const historicalV = {
  3: { correct: 136, lead: 18.3, mae: 2.3 },
  6: { correct: 160, lead: 17.8, mae: 1 },
  9: { correct: 172, lead: 17.2, mae: 0.7 },
  12: { correct: 166, lead: 16.8, mae: 0.5 },
  15: { correct: 185, lead: 16.8, mae: 0.4 },
  20: { correct: 200, lead: 17.5, mae: 0.3 },
};

function historicalComparison(summary) {
  const compare = (source, row, metric, historicalValue, newValue, digits = 0, historicalN = null, newN = null) => ({
    manuscript_source: source, rate: row.rate, cap: row.cap, detector: row.detector, metric,
    historic_value: historicalValue, historic_denominator: historicalN, new_value: newValue,
    new_denominator: newN, same_at_printed_precision: newValue === null ? null
      : Number(newValue.toFixed(digits)) === historicalValue,
    historic_experiment_status: 'not_verifiable_without_original_artifacts',
  });
  const rows = [];
  for (const r of summary.filter((r) => base(r) && h20(r))) {
    if (negative(r) && (article(r) || fixed800(r))) {
      const k = article(r) ? 'article' : 'fixed';
      rows.push(compare('Table VI', r, 'false_alarms', historical[r.rate][k][config.caps_ppm.indexOf(r.cap)],
        r.false_alarm, 0, 200, r.negative));
    }
    if (positive(r) && article(r)) {
      const h = historicalV[r.rate];
      rows.push(compare('Table V', r, 'correct', h.correct, r.correct, 0, 200, r.positive));
      rows.push(compare('Table V', r, 'lead_median_min', h.lead, r.lead_median, 1));
      rows.push(compare('Table V', r, 'eta_mae_min', h.mae, r.eta_mae, 1));
    }
  }
  return rows;
}

const f = (x) => x.toFixed(2);
const text = (x, y, value, extra = '') => `<text x="${f(x)}" y="${f(y)}" ${extra}>${value}</text>`;
const line = (x1, y1, x2, y2, extra = '') =>
  `<line x1="${f(x1)}" y1="${f(y1)}" x2="${f(x2)}" y2="${f(y2)}" ${extra}/>`;
const dash = 'stroke-dasharray="5 4"';
const poly = (points, color) => `<polyline fill="none" stroke="${color}" stroke-width="2" points="${points
  .map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}"/>`;

function axes(left, title, xTicks, yTicks, x, y, xLabel, yLabel) {
  const bottom = 266;
  return [
    text(left + 140, 29, title, 'text-anchor="middle" font-weight="bold"'),
    line(left, bottom, left + 278, bottom), line(left, 53, left, bottom),
    ...xTicks.map((t) => text(x(t), bottom + 15, t, 'text-anchor="middle"')),
    ...yTicks.flatMap((v) => [
      line(left, y(v), left + 278, y(v), 'stroke="#dedede"'),
      text(left - 5, y(v) + 4, v, 'text-anchor="end"'),
    ]),
    text(left + 139, bottom + 33, xLabel, 'text-anchor="middle"'),
    text(left, 45, yLabel),
  ].join('\n');
}

function drawFigure(examples, positiveRows) {
  const dark = '#242424';
  const grey = '#616161';
  const blue = '#15508b';
  const red = '#a63326';
  const orange = '#9b6900';
  const panels = examples.map(({ session, crossing, fixed, trend }, index) => {
    const left = 57 + index * 360;
    const end = session.end;
    const ymax = Math.ceil(Math.max(1000, ...session.readings.map((r) => r.co2)) / 200) * 200;
    const x = (t) => left + 278 * t / end;
    const y = (ppm) => 266 - 213 * (ppm - 400) / (ymax - 400);
    const xStep = end > 100 ? 30 : 15;
    const xTicks = Array.from({ length: Math.floor(end / xStep) + 1 }, (_, i) => i * xStep);
    const yTicks = Array.from({ length: (ymax - 400) / 200 + 1 }, (_, i) => 400 + 200 * i);
    const guides = [[fixed, grey], [trend, blue], [crossing.time, red]]
      .filter(([t]) => t != null).map(([t, color]) => line(x(t), 53, x(t), 266, `stroke="${color}" ${dash}`));
    return [
      axes(left, `(${index === 0 ? 'a' : 'b'}) ${session.rate} ppm/min`, xTicks, yTicks, x, y, 'Tiempo (min)', 'CO₂ (ppm)'),
      line(left, y(800), left + 278, y(800), `stroke="${grey}" ${dash}`),
      line(left, y(1000), left + 278, y(1000), `stroke="${red}" ${dash}`),
      ...guides, poly(session.readings.map((p) => [x(p.t), y(p.co2)]), dark),
      ...session.readings.map((p) => `<circle cx="${f(x(p.t))}" cy="${f(y(p.co2))}" r="2" fill="${dark}"/>`),
    ].join('\n');
  });
  const left = 777;
  const x = (r) => left + 278 * (r - 2) / 19;
  const ymax = Math.ceil(Math.max(20, ...positiveRows.flatMap((r) => [r.trend_q3, r.fixed800_q3])) / 10) * 10;
  const y = (lead) => 266 - 213 * lead / ymax;
  const lines = [['trend', blue], ['fixed800', grey]].map(([key, color]) => {
    const valid = positiveRows.filter((r) => r[`${key}_median`] !== null);
    return [
      poly(valid.map((r) => [x(r.rate_ppm_min), y(r[`${key}_median`])]), color),
      ...valid.flatMap((r) => {
        const at = x(r.rate_ppm_min);
        const q1 = y(r[`${key}_q1`]);
        const q3 = y(r[`${key}_q3`]);
        return [line(at, q1, at, q3, `stroke="${color}"`),
          line(at - 4, q1, at + 4, q1, `stroke="${color}"`),
          line(at - 4, q3, at + 4, q3, `stroke="${color}"`),
          `<circle cx="${f(at)}" cy="${f(y(r[`${key}_median`]))}" r="3" fill="${color}"/>`];
      }),
    ].join('\n');
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="350" viewBox="0 0 1080 350" role="img" aria-label="Series de referencia y anticipación">
<rect width="100%" height="100%" fill="white"/>
<g font-family="sans-serif" font-size="12" stroke="${dark}">
${panels.join('\n')}
${axes(left, '(c) Anticipación: mediana y Q1–Q3', config.positive_rates,
    Array.from({ length: Math.floor(ymax / 20) + 1 }, (_, i) => i * 20), x, y, 'Tasa (ppm/min)', 'Anticipación (min)')}
${line(left, y(20), left + 278, y(20), `stroke="${orange}" ${dash}`)}
${lines.join('\n')}
${text(57, 330, 'Tendencia', `fill="${blue}"`)}
${text(150, 330, 'Preventivo 800 ppm', `fill="${grey}"`)}
${text(298, 330, 'Cruce interpolado de 1000 ppm', `fill="${red}"`)}
${text(527, 330, 'Horizonte de 20 min', `fill="${orange}"`)}
</g><style>text{stroke:none}</style>
</svg>\n`;
}

export function writeReports(dir, summary, criteria, examples) {
  const tables = join(dir, 'tables');
  const figures = join(dir, 'figures');
  const v = tableV(summary);
  csv(join(tables, 'table-v.csv'), v);
  csv(join(tables, 'table-vi.csv'), summary.filter((r) => base(r) && negative(r) && h20(r)
    && r.profile !== 'backend').map((r) => ({
    rate: r.rate, cap: r.cap, detector: r.detector, false_alarms: r.false_alarm, negative: r.negative,
    censored: r.censored, invalid: r.invalid, observed_positive: r.positive, false_alarm_rate: r.false_alarm_rate,
  })));
  csv(join(tables, 'table-vii.csv'), summary.filter((r) => r.sigma === config.baseline_sigma_ppm && positive(r)
    && article(r)).map((r) => ({
    rate: r.rate, variant: r.variant, trigger_horizon: r.trigger_horizon, evaluated_horizon: r.horizon,
    correct: r.correct, positive: r.positive, evaluable_alerts: r.preventive_evaluable,
    accuracy: r.accuracy_among_alerts, timely_detection: r.timely_detection, lead_median: r.lead_median,
  })));
  csv(join(tables, 'criteria-by-scenario.csv'), criteria);
  csv(join(tables, 'robustness.csv'), summary.filter((r) => r.variant === 'base' && article(r)));
  csv(join(tables, 'historical-vs-new.csv'), historicalComparison(summary));
  csv(join(figures, 'figure-2-series.csv'), examples.flatMap(({ session, crossing, fixed, trend }) =>
    session.readings.map((r) => ({
      session_id: session.id, rate: session.rate, minute: r.t, observed_ppm: r.co2, latent_ppm: r.latent,
      fixed800_start: fixed, trend_start: trend, observed_cross: crossing.time, theoretical_cross: session.theoretical,
    }))));
  csv(join(figures, 'figure-2-lead.csv'), v.map(({ rate_ppm_min, trend_lead_n, trend_q1, trend_median, trend_q3,
    fixed800_lead_n, fixed800_q1, fixed800_median, fixed800_q3 }) => ({
    rate_ppm_min, trend_lead_n, trend_q1, trend_median, trend_q3,
    fixed800_lead_n, fixed800_q1, fixed800_median, fixed800_q3,
  })));
  writeText(join(figures, 'figure-2.svg'), drawFigure(examples, v));
}
