import { store, esc, fmtDate, num, STATUS_CLASS, SOURCE_LABEL, toast } from '../store.js';
import { api } from '../api.js';
import { makeCo2Chart, makeEnvChart } from '../charts.js';
import { mergeLive } from '../live-data.js';
import { HORIZONS, comparisonText, predictionView } from '../predictions.js';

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
    ${card('mq', 'MQ-135 (analógico)', '')}${card('trend', 'Tendencia operativa', 'ppm/min')}${card('eta', 'ETA operativa', '')}
  </section>
  <div class="grid2">
    <section class="panel"><h3>CO₂ observado y proyecciones</h3><div class="chart-box"><canvas id="co2" role="img" aria-label="Histórico de CO₂, proyecciones y umbrales" aria-describedby="chart-note prediction-status"></canvas></div><p class="hint" id="chart-note">El histórico muestra lecturas; la proyección lineal y Ridge se extienden desde la última lectura con trazos distintos. Un hueco en el histórico se marca con un trazo discontinuo.</p><div id="chartMsg" class="state-box hidden" role="status"></div></section>
    <section class="panel">
      <h3>Actuadores virtuales</h3>
      <div class="act"><span>LED</span><span class="leds"><i class="led g" id="led-verde" title="Verde"></i><i class="led y" id="led-amarillo" title="Amarillo"></i><i class="led r" id="led-rojo" title="Rojo"></i></span></div>
      <div class="act"><span>Buzzer</span><span class="chip" id="buz">Silencio</span></div>
      <div class="act"><span>Ventilador</span><span class="chip fan" id="fan">${FAN}<span>Apagado</span></span></div>
      <p class="hint" id="fan-rule"></p>
    </section>
  </div>
  <section class="panel" aria-labelledby="prediction-title">
    <div class="eyebrow">AulaCO₂ · Aire CO₂</div>
    <h3 id="prediction-title">Pronóstico de CO₂</h3>
    <p id="prediction-status" role="status"></p>
    <p class="hint" id="prediction-comparison" aria-live="polite"></p>
    <div class="table-wrap"><table class="forecast-table">
      <caption>Concentración futura (ppm). Ridge es experimental y no controla actuadores.</caption>
      <thead><tr><th scope="col">Horizonte</th><th scope="col">Tendencia lineal</th><th scope="col">Ridge</th></tr></thead>
      <tbody>${HORIZONS.map((h) => `<tr><th scope="row">${h} min</th><td id="linear-${h}">—</td><td id="ridge-${h}">—</td></tr>`).join('')}
        <tr><th scope="row">ETA estimada</th><td id="linear-eta">—</td><td id="ridge-eta">—</td></tr></tbody>
    </table></div>
    <details class="model-evidence">
      <summary>Evidencia científica de la Fase 5</summary>
      <p>Ridge Regression · 15 min de historial · 5, 10, 15 y 20 min de pronóstico. Evaluación retrospectiva de terceros a 20 min:</p>
      <ul>
        <li>Bangladesh, prueba: MAE 60,91 ppm; 30/40 episodios detectados frente a 27/40 de la tendencia original.</li>
        <li>Castellón, evaluación externa: MAE 27,65 ppm (persistencia: 19,73); 26/41 episodios con ambos métodos de alerta. Anticipación mediana: 9,61 min de Ridge frente a 14,57 de la tendencia original.</li>
      </ul>
      <p class="hint">Resultados históricos, no KPIs actuales ni evidencia física propia. La transferencia entre aulas fue parcial; no valida el desempeño en Perú.</p>
    </details>
  </section>
  <div class="grid2">
    <section class="panel"><h3>Temperatura y humedad</h3><div class="chart-box"><canvas id="env"></canvas></div></section>
    <section class="panel" id="side"></section>
  </div>`;

  const $ = (s) => root.querySelector(s);
  const co2Chart = makeCo2Chart($('#co2'));
  const envChart = makeEnvChart($('#env'));

  const point = (r) => ({ x: Date.parse(r.ts), y: r.co2_ppm, s: r.status, gap: r.temporal_quality === 'gap' });
  const envPoint = (r) => ({ x: Date.parse(r.ts), t: r.temp_c, h: r.hum_pct });
  const device = () => S.devices.find((d) => d.device_id === S.deviceId);
  let projectionKey;
  let expiryTimer;

  function renderPrediction() {
    clearTimeout(expiryTimer);
    const r = latest;
    const forecast = r?.forecast;
    const ridge = forecast?.ridge;
    const now = Date.now();
    const connected = !!S.ws && !!device()?.online;
    const linear = predictionView(r, forecast, now, connected);
    const experimental = predictionView(r, ridge, now, connected);
    const update = (sel, text) => { if ($(sel).textContent !== text) $(sel).textContent = text; };
    const version = ridge?.version ?? S.health?.ridge?.version ?? 'sin versión';
    const points = ridge ? ` · ${ridge.window_points}/4 lecturas · calidad ${r.temporal_quality}` : '';
    update('#prediction-status', !r ? 'Sin lecturas para pronosticar.' :
      `Tendencia operativa: ${linear.state} · Ridge ${version}: ${experimental.state}${points}.`);
    update('#prediction-comparison', comparisonText(forecast?.comparison, !!forecast?.comparison && experimental.points.length > 0));
    for (const [i, h] of HORIZONS.entries()) {
      update(`#linear-${h}`, Number.isFinite(linear.values[i]) ? num(linear.values[i], 1) : '—');
      update(`#ridge-${h}`, Number.isFinite(experimental.values[i]) ? num(experimental.values[i], 1) : '—');
    }
    const eta = (v) => v === null ? '—' : v === 0 ? 'Umbral alcanzado' : `${num(v, 1)} min`;
    update('#linear-eta', eta(linear.eta));
    update('#ridge-eta', eta(experimental.eta));
    const key = JSON.stringify([linear.points, experimental.points]);
    if (projectionKey !== key) {
      co2Chart.setProjections(linear.points, experimental.points);
      projectionKey = key;
    }
    const nextExpiry = Math.min(linear.points.length ? forecast.display_valid_until : Infinity,
      experimental.points.length ? ridge.display_valid_until : Infinity);
    if (Number.isFinite(nextExpiry)) expiryTimer = setTimeout(renderPrediction, nextExpiry - now);
  }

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
    if (r && (!S.ws || (device() && !device().online))) {
      b.className = 'banner idle';
      b.textContent = 'Datos desactualizados o conexión en recuperación. Se muestra la última lectura.';
    } else if (r?.status === 'Alerta temprana') {
      b.className = 'banner bad';
      const reactive = r.decision ? r.decision === 'reactive' : r.co2_ppm >= thr();
      b.textContent = reactive
        ? `Aviso reactivo: se alcanzó el umbral configurado (${num(r.co2_ppm, 0)} ppm).`
        : `Alerta preventiva: tiempo estimado al umbral ~${Math.round(r.eta_min)} min.`;
    } else if (r?.temporal_quality === 'gap' || r?.temporal_quality === 'irregular') {
      b.className = 'banner idle';
      b.textContent = r.temporal_quality === 'gap' ? 'Hueco de datos: se reinició la ventana.' : 'Intervalo irregular de muestreo.';
    } else b.className = 'banner hidden';
  }

  function renderLatest() {
    const r = latest;
    const cls = STATUS_CLASS[r?.status] ?? '';
    const set = (id, v, sub = '') => { $(`#v-${id}`).textContent = v; $(`#s-${id}`).textContent = sub; };
    $('#badge').className = `badge xl ${cls || 'idle'}`;
    $('#badge').textContent = r?.status ?? 'Sin datos';
    $('#c-co2').className = `card ${cls}`;
    $('#fan-rule').textContent = `Ventilador virtual: ${S.settings.fan_on_readings} lecturas en alerta; apagado por debajo de ${S.settings.fan_off_ppm} ppm.`;
    if (!r) {
      ['co2', 'temp', 'hum', 'mq', 'trend', 'eta'].forEach((k) => set(k, '—'));
      $('#meta').textContent = 'Esperando datos del dispositivo…';
    } else {
      const t = r.trend_ppm_min;
      set('co2', num(r.co2_ppm, 0), `Umbral: ${thr()} ppm`);
      set('temp', num(r.temp_c));
      set('hum', num(r.hum_pct, 0));
      set('mq', num(r.mq135, 0), 'Valor crudo ADC');
      set('trend', `${t > 0 ? '+' : ''}${num(t, 2)}`, t > 0.5 ? '↑ subiendo' : t < -0.5 ? '↓ bajando' : '→ estable');
      const reached = r.co2_ppm >= thr(); // el umbral ya superado tiene prioridad sobre "sin tendencia"
      set('eta', reached || r.eta_min === 0 ? 'Superado' : r.eta_min === null ? '—' : `${Math.round(r.eta_min)} min`,
        reached ? `${thr()} ppm alcanzado` : r.eta_min === null ? 'Sin tendencia al alza' : `hasta ${thr()} ppm`);
      const provenance = r.replay ? `Reproducción de terceros: ${r.replay.dataset_id} · ${r.replay.series_id} · observada ${fmtDate(r.replay.observed_at, true)}` : r.simulation
        ? `Simulación ambiental: ${r.simulation.scenario.replaceAll('_', ' ')} · ${r.simulation.mode === 'closed' ? 'lazo cerrado' : 'lazo abierto'}`
        : isSim ? 'Simulación' : `Telemetría vía ${SOURCE_LABEL[r.source] ?? r.source} · origen físico no verificado`;
      const environment = r.simulation
        ? ` Latente ${num(r.simulation.latent_ppm, 1)} ppm; renovación ${num(r.simulation.controls.ach, 2)} h⁻¹; aporte virtual ${r.simulation.fan_applied ? 'aplicado' : 'inactivo'}.` : '';
      $('#meta').textContent = `Última lectura: ${fmtDate(r.ts, true)} · ${provenance}.${environment}`;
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
    renderPrediction();
  }

  function renderSide() {
    const side = $('#side');
    if (!isSim) {
      const c = S.health?.source;
      if (S.health?.data_source === 'replay') {
        side.innerHTML = `<h3>Reproducción cronológica</h3><p>Extracto de ${esc(c?.dataset_id ?? 'datos de terceros')} (CC BY 4.0) reproducido en una base temporal. Los actuadores son virtuales.</p>`;
        return;
      }
      side.innerHTML = `<h3>Fuente de datos</h3><p>Modo <strong>${esc(SOURCE_LABEL[S.health?.data_source])}</strong>. ${S.health?.data_source === 'mqtt' ? `Broker: <code>${esc(c?.url ?? '')}</code> (${c?.connected ? 'conectado' : 'sin conexión'}).` : 'Los datos llegan por <code>POST /api/ingest</code>.'}</p><p class="hint">Los datos de conexión para el ESP32 están en Configuración.</p>`;
      return;
    }
    const advanced = sim?.advanced;
    const modes = [['open', 'Lazo abierto'], ['closed', 'Lazo cerrado']];
    const fields = [
      ['volume_m3', 'Volumen (m³)', 30, 2000, 1], ['initial_ppm', 'CO₂ inicial (ppm)', 400, 4000, 1],
      ['outdoor_ppm', 'CO₂ exterior (ppm)', 400, 1000, 1], ['occupants', 'Ocupantes sintéticos', 0, 100, 1],
      ['generation_l_s_person', 'Generación (L/s por persona)', 0, 0.03, 0.0001], ['ach', 'Renovación (h⁻¹)', 0, 20, 0.01],
      ['fan_ach', 'Aporte virtual (h⁻¹)', 0, 20, 0.01], ['noise_ppm', 'Ruido σ (ppm)', 0, 40, 0.1],
    ];
    side.innerHTML = `<h3>Simulador · escenarios clásicos</h3>
      <div class="scen">${SCEN.map(([k, l, d]) => `<button type="button" data-s="${k}" aria-pressed="${sim?.scenario === k}" class="${sim?.scenario === k ? 'on' : ''}">${l}<small>${d}</small></button>`).join('')}</div>
      <h3>Simulación ambiental</h3>
      <form id="environment-form" class="form-grid">
        <label class="field">Escenario <select name="scenario" required>${(sim?.advanced_scenarios ?? []).map((id) =>
          `<option value="${esc(id)}"${id === sim?.scenario ? ' selected' : ''}>${esc(id.replaceAll('_', ' '))}</option>`).join('')}</select></label>
        <label class="field">Modo <select name="mode">${modes.map(([id, label]) =>
          `<option value="${id}"${id === advanced?.mode ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
        <label class="field">Transporte <select name="transport">${(sim?.transports ?? []).map((id) =>
          `<option value="${esc(id)}"${id === advanced?.transport ? ' selected' : ''}>${esc(id)}</option>`).join('')}</select></label>
        <label class="field">Semilla <input name="seed" type="number" value="${advanced?.seed ?? 42}" min="0" max="4294967295" required></label>
        ${fields.map(([key, label, min, max, step]) =>
          `<label class="field">${label}<input name="${key}" type="number" min="${min}" max="${max}" step="${step}" value="${advanced?.parameters[key] ?? ''}" placeholder="Predeterminado"></label>`).join('')}
        <button class="btn primary" type="submit"${sim ? '' : ' disabled'}>Iniciar escenario</button>
      </form>
      <p class="hint">En lazo cerrado, el ventilador cambia la renovación simulada; no representa una intervención medida.</p>
      <p class="hint" id="sim-event" aria-live="polite"></p>
      <p class="toolbar"><button type="button" class="btn" id="pause">${sim?.paused ? 'Reanudar' : 'Pausar'}</button><span class="hint">Cada ${sim?.interval_s ?? 3} s = ${sim?.step_minutes ?? 5} min simulados</span></p>`;
    $('#environment-form').onsubmit = (e) => {
      e.preventDefault();
      const form = new FormData(e.currentTarget);
      const parameters = Object.fromEntries(fields.map(([key]) => [key, form.get(key)])
        .filter(([, value]) => value !== '').map(([key, value]) => [key, Number(value)]));
      simCall({ scenario: form.get('scenario'), mode: form.get('mode'), transport: form.get('transport'),
        seed: Number(form.get('seed')), parameters, paused: false });
    };
    renderSimEvent();
  }

  function renderSimEvent() {
    const note = $('#sim-event');
    if (!note) return;
    const event = sim?.advanced?.recent_events[0];
    const activeMode = sim?.advanced ? `Escenario activo: ${sim.scenario.replaceAll('_', ' ')} · ${sim.advanced.mode === 'closed' ? 'lazo cerrado' : 'lazo abierto'}.` : '';
    const text = sim?.failure ? 'Simulador detenido por un error de operación.'
      : `${activeMode}${event ? ` Último evento: ${event.kind.replaceAll('_', ' ')}.` : ''}`.trim();
    if (note.textContent !== text) note.textContent = text;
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
      const id = S.deviceId;
      const r = await api.get('/api/readings', { device_id: id, last_minutes: range, scope: 'live', limit: 5000 });
      if (my !== seq) return;
      series = mergeLive(id, range, r.items, series);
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

  $('#dev').onchange = (e) => {
    store.state.deviceId = e.target.value;
    latest = S.latest[S.deviceId] ?? null;
    series = [];
    co2Chart.setData([], thr());
    envChart.setData([]);
    renderDevice();
    renderLatest();
    loadSeries();
  };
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
      if (r.device_id !== S.deviceId || latest?.ts >= r.ts) return;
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
    store.on('device_status', () => { renderDevice(); renderLatest(); }),
    store.on('state', renderLatest),
    store.on('resync', () => { renderDevice(); loadSeries(); }),
    store.on('settings', () => { co2Chart.setThreshold(thr()); renderLatest(); }),
    store.on('theme', () => { co2Chart.applyTheme(); envChart.applyTheme(); }),
  ];

  renderDevice();
  renderLatest();
  renderSide();
  loadSeries();
  let active = true;
  if (isSim) api.get('/api/simulator/status').then((s) => { if (active) { sim = s; renderSide(); } }).catch(() => {});
  const refreshSim = isSim && setInterval(async () => {
    try {
      const current = await api.get('/api/simulator/status');
      if (!active) return;
      const changed = current.scenario !== sim?.scenario || current.paused !== sim?.paused;
      sim = current;
      if (changed && !$('#environment-form')?.contains(document.activeElement)) renderSide();
      else renderSimEvent();
    } catch { /* the connection pill exposes connectivity */ }
  }, 5000);
  document.addEventListener('visibilitychange', renderLatest);

  return () => {
    active = false;
    seq++;
    clearInterval(refreshSim);
    clearTimeout(expiryTimer);
    document.removeEventListener('visibilitychange', renderLatest);
    offs.forEach((f) => f());
    co2Chart.destroy();
    envChart.destroy();
  };
}
