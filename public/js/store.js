const subs = new Map();

export const store = {
  state: { settings: null, devices: [], deviceId: null, latest: Object.create(null), conn: null, health: null, ws: false },
  on(evt, fn) {
    if (!subs.has(evt)) subs.set(evt, new Set());
    subs.get(evt).add(fn);
    return () => subs.get(evt).delete(fn);
  },
  emit(evt, data) {
    subs.get(evt)?.forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } });
  },
  set(patch) { Object.assign(store.state, patch); store.emit('state', store.state); },
};

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const num = (v, d = 1) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? '—' : Number(v).toFixed(d));
export const fmtDate = (ts, sec = false) => (ts ? new Date(ts).toLocaleString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: sec ? '2-digit' : undefined, hour12: false }) : '—');
export const fmtDur = (min) => {
  if (min === null || min === undefined) return '—';
  const m = Math.round(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
};
export const STATUS_CLASS = { Normal: 'ok', 'En ascenso': 'warn', 'Alerta temprana': 'bad' };
export const SOURCE_LABEL = { simulator: 'Simulador', replay: 'Reproducción de terceros', mqtt: 'MQTT', http: 'HTTP' };
export const badge = (s) => `<span class="badge ${STATUS_CLASS[s] ?? 'idle'}">${esc(s)}</span>`;

export function toast(msg, kind = 'ok') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`;
  t.textContent = msg;
  document.getElementById('toasts').append(t);
  setTimeout(() => t.remove(), 3800);
}
