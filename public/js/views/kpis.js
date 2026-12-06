import { store, esc, fmtDate, fmtDur, num } from '../store.js';
import { api } from '../api.js';

const RANGES = [['Última hora', 60], ['6 horas', 360], ['24 horas', 1440], ['7 días', 10080], ['Todo', 0]];

export function mount(root) {
  const S = store.state;
  let range = 1440;
  let seq = 0;
  root.innerHTML = `
  <div class="view-head"><h2>Indicadores operativos</h2>
    <div class="toolbar"><label class="field inline"><span>Dispositivo</span><select id="dev">${S.devices.map((d) => `<option value="${esc(d.device_id)}" ${d.device_id === S.deviceId ? 'selected' : ''}>${esc(d.device_id)}</option>`).join('')}</select></label>
    <div class="segmented" id="ranges">${RANGES.map(([l, m]) => `<button data-m="${m}" class="${m === range ? 'on' : ''}">${l}</button>`).join('')}</div></div></div>
  <div id="msg" class="state-box loading">Cargando…</div>
  <section class="kpis hidden" id="grid"></section>
  <p class="hint" id="note"></p>`;
  const $ = (s) => root.querySelector(s);

  const kpi = (label, value, unit, sub) => `<div class="card"><div class="card-label">${label}</div><div class="card-value">${value}${unit && value !== '—' ? `<small>${unit}</small>` : ''}</div><div class="card-sub">${sub}</div></div>`;

  async function load() {
    const my = ++seq;
    try {
      const k = await api.get('/api/kpis', { device_id: $('#dev').value || undefined, last_minutes: range || undefined });
      if (my !== seq) return;
      const none = k.samples === 0;
      $('#msg').className = none ? 'state-box' : 'hidden';
      $('#msg').textContent = 'Sin lecturas en el rango seleccionado.';
      $('#grid').classList.toggle('hidden', none);
      $('#grid').innerHTML = [
        kpi('Variación de CO₂ (máx − mín)', num(k.co2_variation_ppm, 0), 'ppm', `mín ${num(k.co2_min, 0)} · máx ${num(k.co2_max, 0)} ppm`),
        kpi('Tasa de incremento promedio', num(k.avg_rise_ppm_min, 2), 'ppm/min', 'Promedio en tramos de ascenso'),
        kpi('Tiempo hasta alcanzar el umbral', k.avg_time_to_threshold_min === null ? '—' : fmtDur(k.avg_time_to_threshold_min), '', `${k.threshold_crossings} cruce(s) de ${k.threshold_ppm} ppm`),
        kpi('Reducción de CO₂ tras ventilar', num(k.avg_reduction_ppm, 0), 'ppm', k.ventilation_episodes ? `${num(k.avg_reduction_pct, 0)} % · ${k.ventilation_episodes} episodio(s)` : 'Sin episodios de ventilación'),
        kpi('Alertas correctas', k.alerts_correct_pct === null ? '—' : num(k.alerts_correct_pct, 0), '%', k.alerts_total ? `${k.alerts_correct} de ${k.alerts_total} antecedieron al cruce del umbral` : 'Sin alertas en el rango'),
        kpi('Lecturas analizadas', k.samples.toLocaleString('es-PE'), '', `${fmtDate(k.range.from)} → ${fmtDate(k.range.to)}`),
      ].join('');
      $('#note').textContent = 'Alerta correcta: se activó con el CO₂ por debajo del umbral y luego lo alcanzó. Tiempo hasta el umbral: desde el inicio del ascenso hasta el primer cruce.';
    } catch (e) {
      if (my !== seq) return;
      $('#msg').className = 'state-box err';
      $('#msg').textContent = e.message;
    }
  }

  $('#dev').onchange = load;
  $('#ranges').onclick = (e) => {
    const m = e.target.dataset.m;
    if (m === undefined) return;
    range = Number(m);
    root.querySelectorAll('#ranges button').forEach((b) => b.classList.toggle('on', b.dataset.m === m));
    load();
  };
  const timer = setInterval(load, 10000);
  load();
  return () => clearInterval(timer);
}
