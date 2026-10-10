export const LIMITS = Object.freeze({
  co2_ppm: [400, 5000],
  temp_c: [-10, 60],
  hum_pct: [0, 100],
});

/** @returns {{ok: true} | {ok: false, reasons: string[]}} */
export function filterReading(r) {
  const reasons = [];
  for (const [k, [lo, hi]] of Object.entries(LIMITS)) {
    const v = r[k];
    if (!Number.isFinite(v) || v < lo || v > hi) reasons.push(`${k} fuera de rango [${lo}, ${hi}]: ${v}`);
  }
  return reasons.length ? { ok: false, reasons } : { ok: true };
}
