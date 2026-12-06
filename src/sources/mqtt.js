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
    log('conectado');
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
  client.on('error', () => console.error('[mqtt] error de conexión'));

  const ingest = (data) => {
    try {
      const result = pipeline.ingest(data, { source: 'mqtt' });
      if (!result.ok) log(`lectura descartada (${result.reason})`);
    } catch (error) {
      console.error('[mqtt] no se pudo almacenar la lectura:', error.code ?? error.name);
    }
  };
  client.on('message', (topic, buf) => {
    const identity = mqttIdentity(topic, base);
    if (!identity || buf.length > 8192) return;
    const { device, kind } = identity;
    const text = buf.toString().trim();
    if (kind === 'telemetria') {
      let obj;
      try { obj = JSON.parse(text); } catch { return ingest(text); }
      const telemetry = mqttTelemetry(obj, device);
      if (telemetry) ingest(telemetry);
    } else if (kind === 'estado') {
      let v = text;
      try { const j = JSON.parse(text); v = j.status ?? j.estado ?? text; } catch { /* texto plano */ }
      const s = String(v).toLowerCase();
      if (s === 'offline') pipeline.setDeviceState(device, false);
    } else if (kind === 'alerta') {
      log(`aviso local de ${device}`); // el backend calcula sus propias alertas
    }
  });

  return {
    stop: () => client.end(true),
    status: () => ({ connected: client.connected, url, base }),
  };
}

export function mqttIdentity(topic, base) {
  if (!topic.startsWith(`${base}/`)) return null;
  const parts = topic.slice(base.length + 1).split('/');
  const [device, kind] = parts;
  if (parts.length !== 2 || !/^[\w.-]{1,64}$/.test(device)
    || !['telemetria', 'estado', 'alerta'].includes(kind)) return null;
  return { device, kind };
}

export function mqttTelemetry(value, device) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || value.device_id !== undefined && value.device_id !== device) return null;
  return { ...value, device_id: device };
}
