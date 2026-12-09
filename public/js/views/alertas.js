import { store, esc, fmtDate, fmtDur, num } from '../store.js';
import { api } from '../api.js';

export function mount(root) {
  const S = store.state;
  let seq = 0;
  root.innerHTML = `
  <div class="view-head"><h2>Eventos de alerta</h2>
    <div class="toolbar"><label class="field inline"><span>Dispositivo</span><select id="dev"><option value="">Todos</option>${S.devices.map((d) => `<option value="${esc(d.device_id)}" ${d.device_id === S.deviceId ? 'selected' : ''}>${esc(d.device_id)}</option>`).join('')}</select></label>
    <button class="btn" id="refresh">Actualizar</button></div></div>
  <section class="panel">
    <div id="msg" class="state-box loading">Cargando…</div>
    <div class="table-wrap"><table class="hidden" id="tbl"><thead><tr><th>Inicio</th><th>Fin</th><th>Duración</th><th>CO₂ al inicio</th><th>CO₂ máx. (ppm)</th><th>ETA inicial</th><th>Dispositivo</th></tr></thead><tbody></tbody></table></div>
    <div class="pager"><span id="info"></span></div>
  </section>`;
  const $ = (s) => root.querySelector(s);

  async function load() {
    const my = ++seq;
    try {
      const r = await api.get('/api/alerts', { device_id: $('#dev').value || undefined, limit: 200 });
      if (my !== seq) return;
      $('#tbl tbody').innerHTML = r.items.map((a) => `<tr><td>${fmtDate(a.start_ts)}</td><td>${a.open ? '<span class="badge bad">En curso</span>' : fmtDate(a.end_ts)}</td><td>${fmtDur(a.duration_min)}</td><td>${num(a.co2_start, 0)}</td><td><strong>${num(a.co2_max, 0)}</strong>${a.co2_max >= a.threshold_ppm ? ` <span class="badge bad">≥ ${a.threshold_ppm}</span>` : ''}</td><td>${a.eta_initial_min === null ? '—' : `${num(a.eta_initial_min, 1)} min`}</td><td>${esc(a.device_id)}</td></tr>`).join('');
      $('#msg').className = r.items.length ? 'hidden' : 'state-box';
      $('#msg').textContent = 'Todavía no se registraron alertas.';
      $('#tbl').classList.toggle('hidden', !r.items.length);
      const open = r.items.filter((a) => a.open).length;
      $('#info').textContent = `${r.items.length} evento(s)${open ? ` · ${open} en curso` : ''}`;
    } catch (e) {
      if (my !== seq) return;
      $('#msg').className = 'state-box err';
      $('#msg').textContent = e.message;
    }
  }

  $('#dev').onchange = load;
  $('#refresh').onclick = load;
  const off = store.on('alert', load);
  const resync = store.on('resync', load);
  load();
  return () => { off(); resync(); };
}
