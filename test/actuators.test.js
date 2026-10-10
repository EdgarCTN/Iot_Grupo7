import test from 'node:test';
import assert from 'node:assert/strict';
import { nextActuators } from '../src/core/actuators.js';
import { isOnline } from '../src/core/device.js';
import { STATUS, DEFAULT_SETTINGS as S } from '../src/core/status.js';

test('LED y buzzer segun estado', () => {
  const p = { fan: false, streak: 0 };
  assert.deepEqual(nextActuators(p, { status: STATUS.NORMAL, co2: 500 }, S), { led: 'verde', buzzer: false, fan: false, streak: 0 });
  assert.equal(nextActuators(p, { status: STATUS.RISING, co2: 700 }, S).led, 'amarillo');
  const a = nextActuators(p, { status: STATUS.ALERT, co2: 900 }, S);
  assert.equal(a.led, 'rojo');
  assert.equal(a.buzzer, true);
});

test('ventilador: on tras 2 alertas seguidas, off con CO2 < 700', () => {
  let st = { fan: false, streak: 0 };
  st = nextActuators(st, { status: STATUS.ALERT, co2: 900 }, S);
  assert.equal(st.fan, false);
  st = nextActuators(st, { status: STATUS.ALERT, co2: 950 }, S);
  assert.equal(st.fan, true);
  st = nextActuators(st, { status: STATUS.NORMAL, co2: 850 }, S);
  assert.equal(st.fan, true);
  assert.equal(st.streak, 0);
  st = nextActuators(st, { status: STATUS.NORMAL, co2: 699 }, S);
  assert.equal(st.fan, false);
});

test('una alerta aislada reinicia la racha', () => {
  let st = nextActuators({ fan: false, streak: 0 }, { status: STATUS.ALERT, co2: 900 }, S);
  st = nextActuators(st, { status: STATUS.NORMAL, co2: 600 }, S);
  st = nextActuators(st, { status: STATUS.ALERT, co2: 900 }, S);
  assert.equal(st.fan, false);
});

test('dispositivo sin conexion tras 2x el intervalo', () => {
  assert.equal(isOnline(0, 5999, 3000), true);
  assert.equal(isOnline(0, 6000, 3000), true);
  assert.equal(isOnline(0, 6001, 3000), false);
});
