import { store, esc, fmtDate, num, badge } from '../store.js';
import { api } from '../api.js';

const PAGE = 25;
const STATES = ['Normal', 'En ascenso', 'Alerta temprana'];

export function mount(root) {
  const S = store.state;
  let page = 0;
  let total = 0;
  let seq = 0;

  root.innerHTML = `
  <div class="view-head"><h2>Historial de lecturas</h2>
    <div class="actions"><button class="btn" id="refresh">Actualizar</button><a class="btn primary" id="csv" href="/api/export.csv" download>Exportar CSV</a></div></div>
  <form class="panel filters" id="f">
    <label class="field">Dispositivo<select name="device_id"><option value="">Todos</option>${S.devices.map((d) => `<option value="${esc(d.device_id)}" ${d.device_id === S.deviceId ? 'selected' : ''}>${esc(d.device_id)}</option>`).join('')}</select></label>
    <label class="field">Desde<input type="datetime-local" name="from"></label>
    <label class="field">Hasta<input type="datetime-local" name="to"></label>
    <label class="field">Estado<select name="status"><option value="">Todos</option>${STATES.map((s) => `<option>${s}</option>`).join('')}</select></label>
    <button class="btn primary" type="submit">Aplicar</button><button class="btn" type="reset" id="clear">Limpiar</button>
  </form>
  <section class="panel">
    <div id="msg" class="state-box loading">Cargando…</div>
    <div class="table-wrap"><table class="hidden" id="tbl"><thead><tr><th>Fecha y hora</th><th>Dispositivo</th><th>CO₂ (ppm)</th><th>Temp (°C)</th><th>Hum (%)</th><th>MQ-135</th><th>Tend. (ppm/min)</th><th>ETA (min)</th><th>Estado</th><th>Fuente</th></tr></thead><tbody></tbody></table></div>
    <div class="pager"><span id="info"></span><span class="actions"><button class="btn" id="prev">← Anterior</button><button class="btn" id="next">Siguiente →</button></span></div>
  </section>`;

  const $ = (s) => root.querySelector(s);
  const iso = (v) => (v ? new Date(v).toISOString() : undefined);

  function params() {
    const f = new FormData($('#f'));
    return { device_id: f.get('device_id') || undefined, from: iso(f.get('from')), to: iso(f.get('to')), status: f.get('status') || undefined };
  }

  async function load() {
    const my = ++seq;
    const p = params();
    $('#csv').href = `/api/export.csv?${new URLSearchParams(Object.entries(p).filter(([, v]) => v))}`;
    const msg = $('#msg');
    msg.className = 'state-box loading';
    msg.textContent = 'Cargando…';
    $('#tbl').classList.add('hidden');
    try {
      const r = await api.get('/api/readings', { ...p, limit: PAGE, offset: page * PAGE, order: 'desc' });
      if (my !== seq) return;
      total = r.total;
      $('#tbl tbody').innerHTML = r.items.map((x) => `<tr><td>${fmtDate(x.ts, true)}</td><td>${esc(x.device_id)}</td><td><strong>${num(x.co2_ppm, 0)}</strong></td><td>${num(x.temp_c)}</td><td>${num(x.hum_pct, 0)}</td><td>${num(x.mq135, 0)}</td><td>${num(x.trend_ppm_min, 2)}</td><td>${num(x.eta_min, 1)}</td><td>${badge(x.status)}</td><td>${esc(x.source)}</td></tr>`).join('');
      msg.className = r.items.length ? 'hidden' : 'state-box';
      msg.textContent = 'Sin lecturas para los filtros seleccionados.';
      $('#tbl').classList.toggle('hidden', !r.items.length);
      const from = total ? page * PAGE + 1 : 0;
      $('#info').textContent = `${from}–${Math.min(total, (page + 1) * PAGE)} de ${total.toLocaleString('es-PE')} lecturas`;
      $('#prev').disabled = page === 0;
      $('#next').disabled = (page + 1) * PAGE >= total;
    } catch (e) {
      if (my !== seq) return;
      msg.className = 'state-box err';
      msg.textContent = e.message;
    }
  }

  $('#f').onsubmit = (e) => { e.preventDefault(); page = 0; load(); };
  $('#clear').onclick = () => setTimeout(() => { page = 0; load(); });
  $('#refresh').onclick = load;
  $('#prev').onclick = () => { page = Math.max(0, page - 1); load(); };
  $('#next').onclick = () => { page += 1; load(); };
  load();
}
