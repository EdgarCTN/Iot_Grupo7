import test from 'node:test';
import assert from 'node:assert/strict';
import { requestAccess } from '../src/api/access.js';
import { mqttIdentity, mqttTelemetry } from '../src/sources/mqtt.js';
import { loadConfig } from '../src/config.js';

test('política de acceso local, enlace HTTPS designado y secreto del proxy', () => {
  const local = { appMode: 'local' };
  const intended = { headers: { host: '127.0.0.1:3000', origin: 'http://127.0.0.1:3000' } };
  assert.equal(requestAccess(intended, local), 0);
  assert.equal(requestAccess({ headers: { host: 'localhost:3000', origin: 'https://example.test' } }, local), 403);
  const remote = { appMode: 'remote', publicOrigin: 'https://aire.example.test', proxyToken: 'x'.repeat(32) };
  const headers = { host: 'aire.example.test', origin: remote.publicOrigin };
  assert.equal(requestAccess({ headers }, remote), 401);
  assert.equal(requestAccess({ headers: { ...headers, authorization: `Bearer ${remote.proxyToken}` } }, remote), 0);
});

test('MQTT exige identidad de tópico estructurada y configuración remota explícita', () => {
  assert.deepEqual(mqttIdentity('lab/aula/telemetria', 'lab'), { device: 'aula', kind: 'telemetria' });
  assert.equal(mqttIdentity('lab/aula/estado/extra', 'lab'), null);
  assert.equal(mqttTelemetry({ device_id: 'otra', co2_ppm: 620 }, 'aula'), null);
  assert.deepEqual(mqttTelemetry({ co2_ppm: 620 }, 'aula'), { device_id: 'aula', co2_ppm: 620 });
  assert.throws(() => loadConfig({
    dataSource: 'mqtt', appMode: 'local', mqtt: { url: 'mqtt://broker.example.test', base: 'lab' },
  }), /requiere TLS/);
});
