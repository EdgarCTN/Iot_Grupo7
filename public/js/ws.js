import { store } from './store.js';

let retry = 1000;

export function connectWs() {
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  sock.onopen = () => { retry = 1000; store.set({ ws: true }); };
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
      S.latest[m.data.device_id] = m.data;
      let d = S.devices.find((x) => x.device_id === m.data.device_id);
      if (!d) { d = { device_id: m.data.device_id, online: true }; S.devices.push(d); }
      d.online = true;
      d.last_seen = m.data.ts;
      if (!S.deviceId) S.deviceId = d.device_id;
    }
    if (m.type === 'device_status') {
      const d = S.devices.find((x) => x.device_id === m.data.device_id);
      if (d) d.online = m.data.online;
      else S.devices.push({ device_id: m.data.device_id, online: m.data.online, last_seen: m.data.last_seen });
    }
    store.emit(m.type, m.data);
  };
}
