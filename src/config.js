import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = ['simulator', 'mqtt', 'http', 'replay'];

function parseEnvFile(path) {
  const out = {};
  if (!existsSync(path)) return out;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    out[m[1]] = m[2].replace(/\s+#.*$/, '').replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

export function loadConfig(overrides = {}) {
  const env = { ...parseEnvFile(resolve(ROOT, '.env')), ...process.env };
  const num = (k, d) => {
    const v = Number(env[k]);
    return env[k] !== undefined && env[k] !== '' && Number.isFinite(v) && v > 0 ? v : d;
  };
  const dataSource = (env.DATA_SOURCE || 'simulator').toLowerCase();
  if (!SOURCES.includes(dataSource)) throw new Error(`DATA_SOURCE invalido: "${dataSource}" (usa ${SOURCES.join(' | ')})`);

  const base = {
    port: num('PORT', 3000),
    dataSource,
    replayFile: env.REPLAY_FILE || '',
    dbPath: env.DB_PATH || 'data/app.db',
    deviceId: env.DEVICE_ID || 'esp32-aula01',
    simIntervalSeconds: num('SIM_INTERVAL_SECONDS', 3),
    simStepMinutes: 5,
    seed: env.SEED !== 'false',
    deviceIntervalSeconds: num('DEVICE_INTERVAL_SECONDS', 300),
    appMode: env.APP_MODE || 'local',
    publicOrigin: env.PUBLIC_ORIGIN || '',
    proxyToken: env.PROXY_TOKEN || '',
    ingestToken: env.INGEST_TOKEN || '',
    quiet: false,
    mqtt: {
      url: env.MQTT_URL || 'mqtt://127.0.0.1:1883',
      base: (env.MQTT_TOPIC_BASE || 'iot/grupo07/aire').replace(/\/+$/, ''),
      username: env.MQTT_USERNAME || undefined,
      password: env.MQTT_PASSWORD || undefined,
    },
  };
  const cfg = { ...base, ...overrides, mqtt: { ...base.mqtt, ...overrides.mqtt } };
  if (!['local', 'development', 'remote'].includes(cfg.appMode)) throw new Error('APP_MODE inválido');
  if (cfg.dataSource === 'replay') {
    if (cfg.appMode !== 'local' || !cfg.replayFile) throw new Error('La reproducción requiere APP_MODE=local y REPLAY_FILE');
    cfg.dbPath = ':memory:';
    cfg.replayFile = resolve(ROOT, cfg.replayFile);
  }
  if (cfg.appMode === 'remote') {
    let origin;
    try { origin = new URL(cfg.publicOrigin); } catch { throw new Error('PUBLIC_ORIGIN HTTPS obligatorio'); }
    if (origin.protocol !== 'https:' || origin.origin !== cfg.publicOrigin || cfg.proxyToken.length < 32) {
      throw new Error('Modo remoto requiere PUBLIC_ORIGIN HTTPS y PROXY_TOKEN de al menos 32 caracteres');
    }
  }
  if (cfg.dataSource === 'http' && (!cfg.ingestToken || cfg.ingestToken === 'cambia-este-token'
    || (cfg.appMode === 'remote' && (cfg.ingestToken.length < 32 || cfg.ingestToken === cfg.proxyToken)))) {
    throw new Error('Configura un INGEST_TOKEN propio, distinto del token del proxy');
  }
  let broker;
  try { broker = new URL(cfg.mqtt.url); } catch { throw new Error('MQTT_URL inválida'); }
  if (!['mqtt:', 'mqtts:'].includes(broker.protocol) || broker.username || broker.password || broker.search
    || broker.hash || !['', '/'].includes(broker.pathname) || !broker.hostname
    || !/^[\w.-]+(?:\/[\w.-]+)*$/.test(cfg.mqtt.base)) throw new Error('Configuración MQTT inválida');
  if (cfg.dataSource === 'mqtt') {
    const localBroker = ['localhost', '127.0.0.1', '[::1]'].includes(broker.hostname);
    if ((!localBroker || cfg.appMode === 'remote') &&
      (broker.protocol !== 'mqtts:' || !cfg.mqtt.username || !cfg.mqtt.password)) {
      throw new Error('MQTT remoto requiere TLS y credenciales de un broker autorizado');
    }
  }
  if (cfg.dbPath !== ':memory:' && !isAbsolute(cfg.dbPath)) cfg.dbPath = resolve(ROOT, cfg.dbPath);
  return cfg;
}
