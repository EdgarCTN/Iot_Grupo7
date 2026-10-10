import test from 'node:test';
import assert from 'node:assert/strict';
import { trackAlert } from '../src/core/alerts.js';
import { STATUS } from '../src/core/status.js';

const base = { threshold: 1000, device_id: 'd1' };
const m = (n) => n * 60000;

test('abre, actualiza maximo y cierra sin duplicados', () => {
  let open = null;
  let r = trackAlert(open, { ...base, status: STATUS.NORMAL, t: 0, co2: 600, eta: null });
  assert.equal(r.event, null);

  r = trackAlert(open, { ...base, status: STATUS.ALERT, t: m(5), co2: 850, eta: 14 });
  assert.equal(r.opened, true);
  assert.equal(r.event.eta_initial_min, 14);
  assert.equal(r.event.co2_start, 850);
  open = r.current;

  r = trackAlert(open, { ...base, status: STATUS.ALERT, t: m(10), co2: 800, eta: 10 });
  assert.equal(r.opened, false);
  assert.equal(r.changed, false);

  r = trackAlert(open, { ...base, status: STATUS.ALERT, t: m(15), co2: 1050, eta: 0 });
  assert.equal(r.changed, true);
  assert.equal(r.event.co2_max, 1050);
  assert.equal(r.event.eta_initial_min, 14);
  open = r.current;

  r = trackAlert(open, { ...base, status: STATUS.NORMAL, t: m(25), co2: 700, eta: null });
  assert.equal(r.closed, true);
  assert.equal(r.event.end_t, m(25));
  assert.equal(r.current, null);
});

test('estado En ascenso cierra la alerta abierta', () => {
  const open = { ...base, start_t: 0, end_t: null, co2_start: 900, co2_max: 900, eta_initial_min: 5 };
  const r = trackAlert(open, { ...base, status: STATUS.RISING, t: m(5), co2: 880, eta: 30 });
  assert.equal(r.closed, true);
});
