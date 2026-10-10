const round = (x, d = 1) => (x === null || x === undefined ? null : Math.round(x * 10 ** d) / 10 ** d);
const avg = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

/**
 * @param {{t: number, co2: number, trend: number}[]} readings ordenadas por t ascendente
 * @param {{co2_start: number, co2_max: number, threshold: number}[]} alerts
 */
export function computeKpis(readings, alerts, { threshold }) {
  let min = Infinity;
  let max = -Infinity;
  for (const r of readings) {
    if (r.co2 < min) min = r.co2;
    if (r.co2 > max) max = r.co2;
  }
  const has = readings.length > 0;

  const rises = readings.filter((r) => r.trend > 0.5).map((r) => r.trend);

  // Tiempo desde que inicia el ascenso (ultima lectura sin ascenso) hasta cruzar el umbral
  const toThreshold = [];
  let riseStart = null;
  let above = false;
  for (const r of readings) {
    if (r.co2 >= threshold) {
      if (!above && riseStart) toThreshold.push((r.t - riseStart.t) / 60000);
      above = true;
    } else {
      if (above || r.trend <= 2) riseStart = { t: r.t };
      above = false;
    }
  }

  // Reduccion de CO2 en tramos de descenso sostenido (tendencia < -2 ppm/min)
  const drops = [];
  const pcts = [];
  let seg = null;
  const close = () => {
    if (seg && seg.start > seg.end) {
      drops.push(seg.start - seg.end);
      pcts.push(((seg.start - seg.end) / seg.start) * 100);
    }
    seg = null;
  };
  readings.forEach((r, i) => {
    if (r.trend < -2) {
      if (!seg) seg = { start: readings[i - 1]?.co2 ?? r.co2, end: r.co2 };
      else seg.end = r.co2;
    } else close();
  });
  close();

  // Alerta correcta: se activo antes de cruzar el umbral y luego el CO2 lo alcanzo
  const correct = alerts.filter((a) => a.co2_start < a.threshold && a.co2_max >= a.threshold).length;

  return {
    samples: readings.length,
    co2_min: has ? min : null,
    co2_max: has ? max : null,
    co2_variation_ppm: has ? max - min : null,
    avg_rise_ppm_min: round(avg(rises), 2),
    threshold_crossings: toThreshold.length,
    avg_time_to_threshold_min: round(avg(toThreshold)),
    ventilation_episodes: drops.length,
    avg_reduction_ppm: round(avg(drops)),
    avg_reduction_pct: round(avg(pcts)),
    alerts_total: alerts.length,
    alerts_correct: correct,
    alerts_correct_pct: alerts.length ? round((correct / alerts.length) * 100) : null,
  };
}
