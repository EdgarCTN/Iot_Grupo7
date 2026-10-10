import { STATUS } from './status.js';

/**
 * Maquina de estados de eventos de alerta (pura, sin duplicados).
 * @param {object|null} open evento abierto actual
 * @returns {{event: object|null, current: object|null, opened: boolean, closed: boolean, changed: boolean}}
 *   event: evento afectado; current: evento abierto tras esta lectura
 */
export function trackAlert(open, { status, t, co2, eta, threshold, device_id }) {
  const inAlert = status === STATUS.ALERT;
  const none = { event: null, current: open, opened: false, closed: false, changed: false };
  if (inAlert && !open) {
    const event = { device_id, start_t: t, end_t: null, co2_start: co2, co2_max: co2, eta_initial_min: eta, threshold };
    return { event, current: event, opened: true, closed: false, changed: false };
  }
  if (inAlert && open) {
    if (co2 > open.co2_max) {
      const event = { ...open, co2_max: co2 };
      return { event, current: event, opened: false, closed: false, changed: true };
    }
    return none;
  }
  if (!inAlert && open) {
    const event = { ...open, end_t: t };
    return { event, current: null, opened: false, closed: true, changed: false };
  }
  return none;
}
