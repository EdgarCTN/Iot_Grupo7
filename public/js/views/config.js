import { store, esc, toast } from '../store.js';
import { api } from '../api.js';

const FIELDS = [
  ['threshold_ppm', 'Umbral de CO₂ (ppm)', 'Nivel que se considera crítico', 400, 5000, 1],
  ['trend_n', 'Lecturas para la tendencia (N)', 'Ventana de la regresión lineal', 2, 20, 1],
  ['eta_alert_min', 'ETA para alerta temprana (min)', 'Alerta si se alcanzaría el umbral en este tiempo', 1, 240, 1],
  ['rise_ppm_min', 'Tendencia "En ascenso" (ppm/min)', 'Pendiente mínima para considerar ascenso', 0.1, 50, 0.1],
  ['fan_off_ppm', 'Apagar ventilador bajo (ppm)', 'Debe ser menor que el umbral', 400, 5000, 1],
  ['fan_on_readings', 'Lecturas en alerta para ventilar', 'Alertas seguidas que encienden el ventilador', 1, 20, 1],
];
const MEMBERS = ['Espinoza Llacma Karim Andre', 'Victoria Escudero Raul Antonio', 'Romani Moscoso Anthony Paolo', 'Tejeda Navarro Edgar Carlos', 'Gutierrez Campos Edson Luis', 'Rojas Huamaní Percy Ares'];

const box = (x, w, t, s, hl) => `<rect class="${hl ? 'hl' : ''}" x="${x}" y="30" width="${w}" height="64" rx="10"/><text x="${x + w / 2}" y="58">${t}</text><text class="s" x="${x + w / 2}" y="77">${s}</text>`;
const arrow = (x1, x2) => `<path d="M${x1} 62H${x2 - 4}"/>`;
const DIAGRAM = `<svg viewBox="0 0 880 124" role="img" aria-label="Arquitectura: simulador o reproducción de datos reales, pipeline, SQLite, REST y WebSocket, dashboard"><defs><marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--muted)" stroke="none"/></marker></defs>${box(10, 140, 'Fuente de datos', 'simulador · reproducción')}${arrow(150, 190)}${box(190, 140, 'Pipeline', 'filtro · tendencia · Ridge', true)}${arrow(330, 370)}${box(370, 140, 'SQLite', 'persistencia local')}${arrow(510, 550)}${box(550, 140, 'REST / WebSocket', 'API en tiempo real')}${arrow(690, 730)}${box(730, 140, 'Dashboard', 'Chart.js')}</svg>`;

export function mount(root) {
  const S = store.state;
  const c = S.conn;
  const cur = S.settings;
  const topic = (k) => c.mqtt.topics[k].replace('<device_id>', c.device_id);
  const copy = (id) => `<button class="btn" data-copy="${id}">Copiar</button>`;
  const example = JSON.stringify(c.example, null, 2);

  root.innerHTML = `
  <div class="view-head"><h2>Configuración y acerca de</h2></div>
  <section class="panel"><h3>Parámetros del sistema</h3>
    <form id="f"><div class="form-grid">${FIELDS.map(([k, l, h, min, max, step]) => `<label class="field">${l}<input type="number" name="${k}" min="${min}" max="${max}" step="${step}" value="${cur[k]}" required><small>${h}</small></label>`).join('')}</div>
    <p class="actions" style="margin:1rem 0 0"><button class="btn primary" type="submit">Guardar cambios</button><button class="btn" type="button" id="reset">Valores por defecto</button><span id="err" class="hint" style="margin:0"></span></p></form></section>

  <section class="panel"><h3>Datos de conexión para un ESP32 (integración futura)</h3>
    <p class="hint" style="margin-top:-.4rem">Modo actual del backend: <strong>${esc(c.data_source)}</strong>. Se cambia con <code>DATA_SOURCE</code> en <code>.env</code>.</p>
    <dl class="kv">
      <dt>Broker MQTT</dt><dd><code>${esc(c.mqtt.broker)}</code></dd>
      <dt>Telemetría (QoS 0)</dt><dd><code>${esc(topic('telemetria'))}</code></dd>
      <dt>Alerta (QoS 1)</dt><dd><code>${esc(topic('alerta'))}</code></dd>
      <dt>Estado / Last Will (QoS 1)</dt><dd><code>${esc(topic('estado'))}</code> — <code>online</code> / <code>offline</code></dd>
      <dt>Endpoint HTTP</dt><dd><code>POST ${esc(location.origin)}${esc(c.http.endpoint)}</code></dd>
      <dt>Cabecera</dt><dd><code>${esc(c.http.header)}</code> · Configurar fuera del navegador.</dd>
      <dt>JSON de ejemplo</dt><dd><div class="copy"><pre id="ex">${esc(example)}</pre>${copy('ex')}</div></dd>
    </dl></section>

  <section class="panel"><h3>Arquitectura</h3><div class="diagram">${DIAGRAM}</div><p class="hint">El nodo ESP32 es una integración futura por MQTT o HTTP: el sketch de referencia no se ha compilado ni validado en hardware.</p></section>

  <section class="panel"><h3>Acerca de</h3>
    <p><strong>Monitoreo y alerta temprana de la calidad del aire (CO₂) en ambientes cerrados</strong><br>
    Universidad Nacional Mayor de San Marcos · Ingeniería de Software · Curso: Internet de las Cosas · Grupo 07</p>
    <p><strong>Docente:</strong> Ronald Alfonso Melgarejo Solis</p>
    <strong>Integrantes</strong><ul class="members">${MEMBERS.map((m) => `<li>${m}</li>`).join('')}</ul></section>`;

  const $ = (s) => root.querySelector(s);
  const form = $('#f');

  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(FIELDS.map(([k]) => [k, Number(form.elements[k].value)]));
    $('#err').textContent = '';
    try {
      store.state.settings = await api.put('/api/settings', body);
      toast('Parámetros guardados');
    } catch (err) {
      $('#err').textContent = err.message;
      toast(err.message, 'err');
    }
  };
  $('#reset').onclick = () => FIELDS.forEach(([k]) => { form.elements[k].value = c.defaults[k]; });
  root.addEventListener('click', async (e) => {
    const id = e.target.dataset?.copy;
    if (!id) return;
    try { await navigator.clipboard.writeText($(`#${id}`).textContent); toast('Copiado'); } catch { toast('No se pudo copiar', 'err'); }
  });

  return store.on('settings', (s) => FIELDS.forEach(([k]) => { if (document.activeElement !== form.elements[k]) form.elements[k].value = s[k]; }));
}
