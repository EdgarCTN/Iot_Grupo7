import { STATUS } from './status.js';

const LED = { [STATUS.NORMAL]: 'verde', [STATUS.RISING]: 'amarillo', [STATUS.ALERT]: 'rojo' };

/**
 * @param {{fan: boolean, streak: number}} prev
 * @returns {{led: string, buzzer: boolean, fan: boolean, streak: number}}
 */
export function nextActuators(prev, { status, co2 }, s) {
  const alert = status === STATUS.ALERT;
  const streak = alert ? prev.streak + 1 : 0;
  let fan = prev.fan;
  if (streak >= s.fan_on_readings) fan = true;
  else if (co2 < s.fan_off_ppm) fan = false;
  return { led: LED[status], buzzer: alert, fan, streak };
}
