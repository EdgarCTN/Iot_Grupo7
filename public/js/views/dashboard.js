import { store, esc, fmtDate, num, STATUS_CLASS, SOURCE_LABEL, toast } from '../store.js';
import { api } from '../api.js';
import { makeCo2Chart, makeEnvChart } from '../charts.js';

const RANGES = [['1 h', 60], ['6 h', 360], ['24 h', 1440], ['7 d', 10080]];
const SCEN = [
  ['vacio', 'Vacío', 'Sin ocupantes · +0,5 ppm/min'],
  ['ocupado', 'Ocupado', 'Con ventilación · +6 ppm/min'],
  ['ocupado_sin_ventilacion', 'Ocupado sin ventilación', 'Ascenso rápido · +12 ppm/min'],
  ['ventilacion', 'Ventilación', 'Ventanas abiertas · −25 ppm/min'],
];
const FAN = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M12 12c0-4 1-7 4-7s3 4 0 6zM12 12c4 0 7 1 7 4s-4 3-6 0zM12 12c0 4-1 7-4 7s-3-4 0-6zM12 12c-4 0-7-1-7-4s4-3 6 0z"/></svg>';
const card = (id, label, unit) => `<div class="card" id="c-${id}"><div class="card-label">${label}</div><div class="card-value"><span id="v-${id}" class="tint">—</span>${unit ? `<small>${unit}</small>` : ''}</div><div class="card-sub" id="s-${id}"></div></div>`;

export function mount(root) {
  const S = store.state;
  let range = 360;
  let series = [];
  let latest = S.latest[S.deviceId] ?? null;
  let sim = null;
  let seq = 0;
  const isSim = S.health?.data_source === 'simulator';
  const thr = () => S.settings?.threshold_ppm ?? 1000;

  root.innerHTML = `
  <div class="view-head">
    <div class="toolbar">
      <label class="field inline"><span>Dispositivo</span><select id="dev"></select></label>
      <span class="pill" id="devPill"><i class="dot"></i><span></span></span>
    </div>
    <div class="segmented" id="ranges" role="group" aria-label="Rango de tiempo">${RANGES.map(([l, m]) => `<button data-m="${m}" class="${m === range ? 'on' : ''}">${l}</button>`).join('')}</div>
  </div>
  <div id="banner" class="banner hidden" role="alert"></div>
  <section class="hero panel">
    <div><div class="eyebrow">Estado de la calidad del aire</div><div id="badge" class="badge xl idle">Sin datos</div></div>
    <div class="hero-meta" id="meta">Esperando datos del dispositivo…</div>
  </section>
  <section class="cards">
    ${card('co2', 'CO₂', 'ppm')}${card('temp', 'Temperatura', '°C')}${card('hum', 'Humedad relativa', '%')}
    ${card('mq', 'MQ-135 (analógico)', '')}${card('trend', 'Tendencia', 'ppm/min')}${card('eta', 'ETA al umbral', '')}
  </section>
  <div class="grid2">
    <section class="panel"><h3>CO₂ en el tiempo</h3><div class="chart-box"><canvas id="co2"></canvas></div><div id="chartMsg" class="state-box hidden"></div></section>
    <section class="panel">
      <h3>Actuadores virtuales</h3>
      <div class="act"><span>LED</span><span class="leds"><i class="led g" id="led-verde" title="Verde"></i><i class="led y" id="led-amarillo" title="Amarillo"></i><i class="led r" id="led-rojo" title="Rojo"></i></span></div>
      <div class="act"><span>Buzzer</span><span class="chip" id="buz">Silencio</span></div>
      <div class="act"><span>Ventilador</span><span class="chip fan" id="fan">${FAN}<span>Apagado</span></span></div>
      <p class="hint">El buzzer suena solo en alerta. El ventilador se enciende tras 2 lecturas seguidas en alerta y se apaga con CO₂ &lt; 700 ppm.</p>
    </section>
  </div>
  <div class="grid2">
    <section class="panel"><h3>Temperatura y humedad</h3><div class="chart-box"><canvas id="env"></canvas></div></section>
    <section class="panel" id="side"></section>
  </div>`;

  const $ = (s) => root.querySelector(s);
  const co2Chart = makeCo2Chart($('#co2'));
  const envChart = makeEnvChart($('#env'));

  const point = (r) => ({ x: Date.parse(r.ts), y: r.co2_ppm, s: r.status });
  const envPoint = (r) => ({ x: Date.parse(r.ts), t: r.temp_c, h: r.hum_pct });
  const device = () => S.devices.find((d) => d.device_id === S.deviceId);

  function renderDevice() {
    const sel = $('#dev');
    sel.innerHTML = S.devices.length ? S.devices.map((d) => `<option value="${esc(d.device_id)}" ${d.device_id === S.deviceId ? 'selected' : ''}>${esc(d.device_id)}</option>`).join('') : `<option>${esc(S.deviceId ?? 'Sin dispositivos')}</option>`;
    const d = device();
    const pill = $('#devPill');
    pill.className = `pill ${d?.online ? 'ok' : ''}`;
    pill.lastElementChild.textContent = d?.online ? 'En línea' : 'Sin conexión';
  }

  function renderBanner() {
    const b = $('#banner');
    const r = latest;
    if (r && device() && !device().online) {
      b.className = 'banner idle';
      b.textContent = 'Dispositivo sin conexión: no se reciben datos (se muestra la última lectura).';
    } else if (r?.status === 'Alerta temprana') {
      b.className = 'banner bad';
      b.innerHTML = r.co2_ppm >= thr()
        ? `<strong>ALERTA:</strong> el CO₂ (${r.co2_ppm} ppm) superó el umbral de ${thr()} ppm. Ventile el ambiente.`
        : `<strong>ALERTA TEMPRANA:</strong> el CO₂ alcanzaría ${thr()} ppm en ~${Math.round(r.eta_min)} min. Ventile el ambiente.`;
    } else b.className = 'banner hidden';
  }

  function renderLatest() {
    const r = latest;
    const cls = STATUS_CLASS[r?.status] ?? '';
    const set = (id, v, sub = '') => { $(`#v-${id}`).textContent = v; $(`#s-${id}`).textContent = sub; };
    $('#badge').className = `badge xl ${cls || 'idle'}`;
    $('#badge').textContent = r?.status ?? 'Sin datos';
    $('#c-co2').className = `card ${cls}`;
    if (!r) {
      ['co2', 'temp', 'hum', 'mq', 'trend', 'eta'].forEach((k) => set(k, '—'));
      $('#meta').textContent = 'Esperando datos del dispositivo…';
    } else {
      const t = r.trend_ppm_min;
      set('co2', r.co2_ppm, `Umbral: ${thr()} ppm`);
      set('temp', num(r.temp_c));
      set('hum', num(r.hum_pct, 0));
      set('mq', r.mq135 ?? '—', 'Valor crudo ADC');
      set('trend', `${t > 0 ? '+' : ''}${num(t, 2)}`, t > 0.5 ? '↑ subiendo' : t < -0.5 ? '↓ bajando' : '→ estable');
      set('eta', r.eta_min === null ? '—' : r.eta_min === 0 ? 'Superado' : `${Math.round(r.eta_min)} min`, r.eta_min === null ? 'Sin tendencia al alza' : `hasta ${thr()} ppm`);
      $('#meta').innerHTML = `Última lectura: <strong>${fmtDate(r.ts, true)}</strong>${isSim ? ' (hora simulada)' : ''}<br>Fuente: ${esc(SOURCE_LABEL[r.source] ?? r.source)}`;
    }
    const a = r?.actuators;
    ['verde', 'amarillo', 'rojo'].forEach((c) => $(`#led-${c}`).classList.toggle('on', a?.led === c));
    const buz = $('#buz');
    buz.classList.toggle('on', !!a?.buzzer);
    buz.textContent = a?.buzzer ? 'Sonando' : 'Silencio';
    const fan = $('#fan');
    fan.classList.toggle('on', !!a?.fan);
    fan.lastElementChild.textContent = a?.fan ? 'Encendido' : 'Apagado';
    renderBanner();
  }

  function renderSide() {
    const side = $('#side');
    if (!isSim) {
      const c = S.health?.source;
      side.innerHTML = `<h3>Fuente de datos</h3><p>Modo <strong>${esc(SOURCE_LABEL[S.health?.data_source])}</strong>. ${S.health?.data_source === 'mqtt' ? `Broker: <code>${esc(c?.url ?? '')}</code> (${c?.connected ? 'conectado' : 'sin conexión'}).` : 'Los datos llegan por <code>POST /api/ingest</code>.'}</p><p class="hint">Los datos de conexión para el ESP32 están en Configuración.</p>`;
      return;
    }
    side.innerHTML = `<h3>Simulador</h3>
      <div class="scen">${SCEN.map(([k, l, d]) => `<button data-s="${k}" class="${sim?.scenario === k ? 'on' : ''}">${l}<small>${d}</small></button>`).join('')}</div>
      <p style="margin:.75rem 0 0" class="toolbar"><button class="btn" id="pause">${sim?.paused ? '▶ Reanudar' : '⏸ Pausar'}</button><span class="hint" style="margin:0">Cada ${sim?.interval_s ?? 3} s = 5 min simulados</span></p>`;
  }

  async function simCall(body) {
    try { sim = await api.post('/api/simulator/scenario', body); renderSide(); } catch (e) { toast(e.message, 'err'); }
  }

  async function loadSeries() {
    const my = ++seq;
    const msg = $('#chartMsg');
    msg.className = 'state-box loading';
    msg.textContent = 'Cargando datos…';
    try {
      const r = await api.get('/api/readings', { device_id: S.deviceId, last_minutes: range, limit: 5000 });
      if (my !== seq) return;
      series = r.items;
      latest = series.at(-1) ?? latest;
      co2Chart.setData(series.map(point), thr());
      envChart.setData(series.map(envPoint));
      msg.className = series.length ? 'hidden' : 'state-box';
      msg.textContent = 'Aún no hay lecturas para este dispositivo.';
      renderLatest();
    } catch (e) {
      if (my !== seq) return;
      msg.className = 'state-box err';
      msg.innerHTML = `${esc(e.message)}<br><br><button class="btn" id="retry">Reintentar</button>`;
      $('#retry').onclick = loadSeries;
    }
  }

  $('#dev').onchange = (e) => { store.state.deviceId = e.target.value; latest = S.latest[S.deviceId] ?? null; renderDevice(); loadSeries(); };
  $('#ranges').onclick = (e) => {
    const m = Number(e.target.dataset.m);
    if (!m) return;
    range = m;
    root.querySelectorAll('#ranges button').forEach((b) => b.classList.toggle('on', Number(b.dataset.m) === m));
    loadSeries();
  };
  $('#side').onclick = (e) => {
    const s = e.target.closest('[data-s]')?.dataset.s;
    if (s) simCall({ scenario: s });
    else if (e.target.id === 'pause') simCall({ paused: !sim?.paused });
  };

  const offs = [
    store.on('reading', (r) => {
      if (r.device_id !== S.deviceId) return;
      const first = !latest;
      latest = r;
      if (first && !series.length) { renderDevice(); return loadSeries(); }
      const minX = Date.parse(r.ts) - range * 60000;
      series.push(r);
      while (series.length && Date.parse(series[0].ts) < minX) series.shift();
      co2Chart.push(point(r), thr(), minX);
      envChart.push(envPoint(r), minX);
      $('#chartMsg').className = 'hidden';
      renderLatest();
    }),
    store.on('device_status', () => { renderDevice(); renderBanner(); }),
    store.on('settings', () => { co2Chart.setThreshold(thr()); renderLatest(); }),
    store.on('theme', () => { co2Chart.applyTheme(); envChart.applyTheme(); }),
  ];

  renderDevice();
  renderLatest();
  renderSide();
  loadSeries();
  if (isSim) api.get('/api/simulator/status').then((s) => { sim = s; renderSide(); }).catch(() => {});

  return () => { offs.forEach((f) => f()); co2Chart.destroy(); envChart.destroy(); };
}
