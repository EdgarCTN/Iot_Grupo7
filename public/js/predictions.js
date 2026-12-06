export const HORIZONS = [5, 10, 15, 20];

const reasons = {
  artifact_integrity: 'Huella del artefacto incorrecta',
  artifact_schema: 'Formato del artefacto incompatible',
  artifact_unavailable: 'Artefacto no disponible',
  insufficient_window: 'Faltan lecturas para completar la ventana',
  invalid_window: 'Ventana inválida',
  invalid_cadence: 'La ventana no tiene pasos exactos de 5 min',
  unsupported_cadence: 'Cadencia configurada incompatible con Ridge',
  expired_or_future_window: 'Referencia fuera de vigencia',
  expired_window: 'Pronóstico vencido',
  invalid_co2: 'Concentración inválida',
  invalid_prediction: 'Salida inválida',
  predictor_error: 'Error de inferencia',
};

export function predictionView(reading, forecast, now, connected) {
  const since = Date.parse(reading?.received_at);
  const fresh = forecast?.available && connected && forecast.reference_at === Date.parse(reading?.ts)
    && since <= now && now < forecast.display_valid_until;
  if (!fresh) {
    return { values: [], points: [], state: forecast?.available ? 'Pronóstico desactualizado'
      : reasons[forecast?.reason] ?? 'Sin pronóstico disponible', eta: null };
  }
  return {
    state: 'Vigente', values: HORIZONS.map((h) => forecast.concentrations.find((p) => p.horizon_min === h)?.co2_ppm),
    eta: forecast.crossing?.eta_min ?? null,
    points: [{ x: forecast.reference_at, y: reading.co2_ppm },
      ...forecast.concentrations.map((p) => ({ x: forecast.reference_at + p.horizon_min * 60_000, y: p.co2_ppm }))],
  };
}

export function comparisonText(comparison, current) {
  if (!current) return 'Sin comparación vigente. Las alertas operativas siguen bajo control convencional.';
  const labels = { preventive: 'preventiva', reactive: 'reactiva', none: 'sin propuesta' };
  if (comparison.outcome === 'different_thresholds') return 'Umbrales distintos: no se comparan las decisiones.';
  if (comparison.outcome === 'conventional_unavailable') return 'Ventana convencional no disponible.';
  const outcome = comparison.outcome === 'agreement' ? 'Coinciden' : 'Discrepan';
  return `${outcome}: convencional ${labels[comparison.conventional]}, Ridge ${labels[comparison.experimental]}.`;
}
