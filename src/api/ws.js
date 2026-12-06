import { WebSocketServer } from 'ws';
import { requestAccess } from './access.js';

const EVENTS = ['reading', 'alert', 'device_status', 'settings'];

export function attachWs({ server, bus, db, config }) {
  const wss = new WebSocketServer({
    server, path: '/ws', maxPayload: 4096,
    verifyClient: ({ req }, done) => {
      const denied = requestAccess(req, config);
      done(!denied && wss.clients.size < 32, denied || 503);
    },
  });
  const broadcast = (type, data) => {
    const msg = JSON.stringify({ type, data });
    for (const c of wss.clients) {
      if (c.bufferedAmount > 256_000) c.terminate();
      else if (c.readyState === 1) c.send(msg);
    }
  };
  const handlers = EVENTS.map((type) => {
    const fn = (data) => broadcast(type, data);
    bus.on(type, fn);
    return [type, fn];
  });

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    ws.on('error', () => {});
    ws.send(JSON.stringify({ type: 'settings', data: db.settings() }));
  });

  const hb = setInterval(() => {
    for (const c of wss.clients) {
      if (!c.isAlive) { c.terminate(); continue; }
      c.isAlive = false;
      c.ping();
    }
  }, 30000);

  wss.on('close', () => {
    clearInterval(hb);
    for (const [type, fn] of handlers) bus.off(type, fn);
  });
  return wss;
}
