import { store } from './store.js';
import { api } from './api.js';

let retry = 1000;

export function connectWs() {
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  const updatedDevices = new Set();
  sock.onopen = async () => {
    try {
      const [devices, health] = await Promise.all([api.get('/api/devices'), api.get('/api/health')]);
      if (sock.readyState !== WebSocket.OPEN) return;
      const latest = new Map(devices.items.map((d) => [d.device_id, d]));
      for (const d of store.state.devices) if (updatedDevices.has(d.device_id)) latest.set(d.device_id, d);
      retry = 1000;
      store.set({ ws: true, devices: [...latest.values()], health });
      store.emit('resync');
    } catch {
      sock.close();
    }
  };
  sock.onclose = () => {
    store.set({ ws: false });
    setTimeout(connectWs, retry);
    retry = Math.min(retry * 2, 10000);
  };
  sock.onerror = () => sock.close();
  sock.onmessage = (e) => {
    let m;
    try { m = JSON.parse(e.data); } catch { return; }
    const S = store.state;
    if (m.type === 'settings') S.settings = m.data;
    if (m.type === 'reading') {
      if (S.latest[m.data.device_id]?.ts >= m.data.ts) return;
      updatedDevices.add(m.data.device_id);
      S.latest[m.data.device_id] = m.data;
      let d = S.devices.find((x) => x.device_id === m.data.device_id);
      if (!d) { d = { device_id: m.data.device_id, online: true }; S.devices.push(d); }
      d.online = true;
      d.last_seen = m.data.ts;
      if (!S.deviceId) S.deviceId = d.device_id;
    }
    if (m.type === 'device_status') {
      updatedDevices.add(m.data.device_id);
      const d = S.devices.find((x) => x.device_id === m.data.device_id);
      if (d) d.online = m.data.online;
      else S.devices.push({ device_id: m.data.device_id, online: m.data.online, last_seen: m.data.last_seen });
    }
    store.emit(m.type, m.data);
  };
}
