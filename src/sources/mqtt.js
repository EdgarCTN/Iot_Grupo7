import mqtt from 'mqtt';

/** Suscripcion a <base>/<device>/{telemetria,alerta,estado}. */
export function createMqttSource({ config, pipeline }) {
  const { url, base, username, password } = config.mqtt;
  const log = (...a) => { if (!config.quiet) console.log('[mqtt]', ...a); };
  const client = mqtt.connect(url, {
    clientId: `aire-co2-${Math.random().toString(16).slice(2, 8)}`,
    username, password, reconnectPeriod: 5000, connectTimeout: 10000, clean: true,
  });

  client.on('connect', () => {
    log('conectado a', url);
    client.subscribe(
      {
        [`${base}/+/telemetria`]: { qos: 0 },
        [`${base}/+/alerta`]: { qos: 1 },
        [`${base}/+/estado`]: { qos: 1 },
      },
      (err) => (err ? console.error('[mqtt] suscripcion fallida:', err.message) : log('suscrito a', `${base}/+/{telemetria,alerta,estado}`)),
    );
  });
  client.on('reconnect', () => log('reconectando...'));
  client.on('error', (e) => console.error('[mqtt]', e.message));

  client.on('message', (topic, buf) => {
    if (!topic.startsWith(`${base}/`)) return;
    const [device, kind] = topic.slice(base.length + 1).split('/');
    const text = buf.toString().trim();
    if (kind === 'telemetria') {
      let obj;
      try { obj = JSON.parse(text); } catch { return pipeline.ingest(text, { source: 'mqtt' }); }
      const r = pipeline.ingest({ device_id: device, ...obj }, { source: 'mqtt' });
      if (!r.ok) log(`descartado (${r.reason}):`, r.detail);
    } else if (kind === 'estado') {
      let v = text;
      try { const j = JSON.parse(text); v = j.status ?? j.estado ?? text; } catch { /* texto plano */ }
      const s = String(v).toLowerCase();
      if (s === 'online' || s === 'offline') pipeline.setDeviceState(device, s === 'online');
    } else if (kind === 'alerta') {
      log(`alerta local de ${device}:`, text); // el backend calcula sus propias alertas
    }
  });

  return {
    stop: () => client.end(true),
    status: () => ({ connected: client.connected, url, base }),
  };
}
