/**
 * Pendiente de la regresion lineal (minimos cuadrados) en unidades/min.
 * @param {{t: number, v: number}[]} points t en ms (timestamps reales)
 */
export function linearTrend(points) {
  const n = points.length;
  if (n < 2) return 0;
  const t0 = points[0].t;
  const xs = points.map((p) => (p.t - t0) / 60000);
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = points.reduce((a, p) => a + p.v, 0) / n;
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - mx;
    num += dx * (points[i].v - my);
    den += dx * dx;
  }
  return den === 0 ? 0 : num / den;
}

/** Minutos hasta alcanzar el umbral; null si la tendencia no supera minTrend. */
export function etaToThreshold(co2, threshold, trend, minTrend = 0.5) {
  if (!(trend > minTrend)) return null;
  return Math.max(0, (threshold - co2) / trend);
}
