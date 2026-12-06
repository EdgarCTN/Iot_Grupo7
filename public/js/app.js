import { store, SOURCE_LABEL, esc } from './store.js';
import { api } from './api.js';
import { connectWs } from './ws.js';

const ic = (p) => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const ROUTES = {
  dashboard: { label: 'Dashboard', icon: ic('<path d="M3 12h4l3-8 4 16 3-8h4"/>'), load: () => import('./views/dashboard.js') },
  historial: { label: 'Historial', icon: ic('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), load: () => import('./views/historial.js') },
  alertas: { label: 'Alertas', icon: ic('<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21a2 2 0 0 0 4 0"/>'), load: () => import('./views/alertas.js') },
  kpis: { label: 'Indicadores', icon: ic('<path d="M4 20V10M10 20V4M16 20v-8M2 20h20"/>'), load: () => import('./views/kpis.js') },
  config: { label: 'Configuración', icon: ic('<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>'), load: () => import('./views/config.js') },
};
const MOON = ic('<path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10z"/>');
const SUN = ic('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6L19 19M5 19l1.4-1.4M17.6 6.4L19 5"/>');

const root = document.getElementById('root');
let unmount = null;
let navToken = 0;
let baseTitle = 'Aire CO₂';

function refreshTitle() {
  const S = store.state;
  const alert = S.latest[S.deviceId]?.status === 'Alerta temprana';
  document.title = `${alert ? '⚠ ' : ''}${baseTitle}`;
  document.querySelector('link[rel="icon"]').href = alert ? '/favicon-alert.svg' : '/favicon.svg';
}

function shell() {
  root.innerHTML = `
  <div class="app">
    <aside class="sidebar">
      <div class="brand"><img src="/favicon.svg" alt=""><div><strong>Aire CO₂</strong><small>Implementación de AulaCO₂</small></div></div>
      <nav>${Object.entries(ROUTES).map(([k, r]) => `<a href="#/${k}" data-r="${k}">${r.icon}<span>${r.label}</span></a>`).join('')}</nav>
      <div class="side-foot">UNMSM · Grupo 07<br>Internet de las Cosas</div>
    </aside>
    <div class="main">
      <header class="topbar">
        <h1 id="title"></h1>
        <div class="pills"><span class="pill" id="p-ws"><i class="dot"></i><span></span></span><span class="pill" id="p-src"><i class="dot"></i><span></span></span></div>
        <button class="icon-btn" id="theme" aria-label="Cambiar tema claro/oscuro"></button>
      </header>
      <main id="view"></main>
    </div>
  </div>`;
  const btn = document.getElementById('theme');
  const paint = () => { btn.innerHTML = document.documentElement.dataset.theme === 'dark' ? SUN : MOON; };
  paint();
  btn.onclick = () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('theme', t); } catch { /* sin almacenamiento */ }
    paint();
    store.emit('theme', t);
  };
}

function pills() {
  const S = store.state;
  const ws = document.getElementById('p-ws');
  ws.className = `pill ${S.ws ? 'ok' : 'warn'}`;
  ws.lastElementChild.textContent = S.ws ? 'Tiempo real' : 'Reconectando…';
  const src = document.getElementById('p-src');
  src.className = 'pill';
  src.lastElementChild.textContent = `Fuente: ${SOURCE_LABEL[S.health?.data_source] ?? '—'}`;
}

async function route() {
  const key = location.hash.replace(/^#\/?/, '');
  const name = ROUTES[key] ? key : 'dashboard';
  const token = ++navToken;
  unmount?.();
  unmount = null;
  const view = document.getElementById('view');
  view.innerHTML = '<div class="state-box loading">Cargando…</div>';
  document.getElementById('title').textContent = ROUTES[name].label;
  baseTitle = `${ROUTES[name].label} · Aire CO₂`;
  refreshTitle();
  document.querySelectorAll('nav a').forEach((a) => a.classList.toggle('on', a.dataset.r === name));
  try {
    const mod = await ROUTES[name].load();
    if (token !== navToken) return;
    view.innerHTML = '';
    unmount = mod.mount(view) ?? null;
    window.scrollTo(0, 0);
  } catch (e) {
    console.error(e);
    view.innerHTML = `<div class="state-box err panel">No se pudo cargar la vista: ${esc(e.message)}</div>`;
  }
}

async function boot() {
  root.innerHTML = '<div class="state-box loading" style="padding-top:20vh">Conectando con el servidor…</div>';
  try {
    const [health, settings, devs, conn] = await Promise.all([api.get('/api/health'), api.get('/api/settings'), api.get('/api/devices'), api.get('/api/connection')]);
    Object.assign(store.state, { health, settings, conn, devices: devs.items, deviceId: devs.items[0]?.device_id ?? conn.device_id });
  } catch (e) {
    root.innerHTML = `<div class="state-box err" style="padding-top:20vh">No se pudo iniciar: ${esc(e.message)}<br><br><button class="btn primary" id="retry">Reintentar</button></div>`;
    document.getElementById('retry').onclick = boot;
    return;
  }
  shell();
  store.on('state', pills);
  store.on('reading', refreshTitle);
  pills();
  connectWs();
  window.addEventListener('hashchange', route);
  route();
}

boot();
