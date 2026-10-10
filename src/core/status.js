export const STATUS = Object.freeze({
  NORMAL: 'Normal',
  RISING: 'En ascenso',
  ALERT: 'Alerta temprana',
});

export const DEFAULT_SETTINGS = Object.freeze({
  threshold_ppm: 1000,
  trend_n: 3,
  eta_alert_min: 20,
  rise_ppm_min: 2,
  fan_off_ppm: 700,
  fan_on_readings: 2,
});

/** @param {{co2: number, trend: number, eta: number|null}} m */
export function classify({ co2, trend, eta }, s = DEFAULT_SETTINGS) {
  if (co2 >= s.threshold_ppm) return STATUS.ALERT;
  if (trend > s.rise_ppm_min) {
    return eta !== null && eta !== undefined && eta <= s.eta_alert_min ? STATUS.ALERT : STATUS.RISING;
  }
  return STATUS.NORMAL;
}
