import { Simulator } from './simulator.js';
import { createMqttSource } from './mqtt.js';
import { createReplaySource } from './replay.js';

export async function startSource({ config, db, pipeline }) {
  if (config.dataSource === 'simulator') {
    const sim = new Simulator({ config, db, pipeline });
    await sim.start();
    return { name: 'simulator', simulator: sim, stop: () => sim.stop(), status: () => sim.status() };
  }
  if (config.dataSource === 'mqtt') {
    const m = createMqttSource({ config, pipeline });
    return { name: 'mqtt', stop: m.stop, status: m.status };
  }
  if (config.dataSource === 'replay') return createReplaySource({ config, pipeline });
  return { name: 'http', stop() {}, status: () => ({ endpoint: '/api/ingest' }) };
}
