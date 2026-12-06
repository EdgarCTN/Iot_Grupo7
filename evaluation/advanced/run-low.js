import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ENVIRONMENTS, ROOM_DEFAULTS, RoomScenario, transportEvent } from '../../src/simulation/environment.js';
import { checksums, createOutput, csv, json, sha256, writeText } from '../src/files.js';
import { alertEntries, crossings, score, trace } from './episodes.js';

if (process.argv.length !== 3) throw new Error('Uso: node evaluation/advanced/run-low.js DIRECTORIO_NUEVO');
const directory = resolve(process.argv[2]);
mkdirSync(dirname(directory), { recursive: true });
createOutput(directory);

const version = 'aulaco2-advanced-low-v1';
const root = fileURLToPath(new URL('../..', import.meta.url));
const roomDefaults = { ...ROOM_DEFAULTS, occupants: 4, ach: 0.95 };
const sessions = [];
const readings = [];
const latentReadings = [];
const individual = [];
const summary = [];
const seeds = new Map();
for (const preset of Object.keys(ENVIRONMENTS)) for (const sigma of [4, 12]) for (const transport of ['nominal', 'interrupcion']) {
  const counts = new Map(['fixed800', 'fixed1000', 'trend'].map((method) => [method, {
    preset, sigma, transport, method, positive: 0, negative: 0, false_alarm: 0, correct: 0,
    beyond: 0, censored: 0, not_evaluable: 0, reactive: 0, post: 0, omitted: 0, repetitions: 0,
  }]));
  for (let replica = 1; replica <= 20; replica++) {
    const session_id = `${preset}/${sigma}/${transport}/${replica}`;
    const key = `${preset}|${replica}`;
    const seed = createHash('sha256').update(`${version}|42|${key}`).digest().readUInt32BE(0);
    if (seeds.has(seed) && seeds.get(seed) !== key) throw new Error('Colisión de semillas');
    seeds.set(seed, key);
    const room = new RoomScenario({ preset, seed, parameters: { ...roomDefaults, noise_ppm: sigma } });
    const received = [];
    const latent = [];
    for (let t = 0; t <= 150; t++) {
      room.advance(t ? 1 : 0);
      latent.push({ t, ppm: room.co2 });
      if (t % 5 !== 0) continue;
      const { observed_ppm: ppm } = room.sample();
      const event = transportEvent(transport, t / 5);
      readings.push({ session_id, t, ppm, latent_ppm: room.co2, event });
      if (event !== 'offline') received.push({ t, ppm });
    }
    const cycles = crossings(latent, 1, 950);
    latentReadings.push(...latent.map((point) => ({ session_id, ...point })));
    sessions.push({ session_id, seed, preset, sigma, transport, replica, received: received.length,
      latent_crossings: cycles.filter((c) => c.cross !== null).length, observed_crossings: crossings(received, 5).length });
    for (const [method, tally] of counts) {
      const observations = trace(received, method);
      const preventive = alertEntries(observations, 'preventive');
      const reactive = alertEntries(observations, 'reactive');
      cycles.forEach((cycle, i) => {
        const { errors, ...result } = score(cycle, observations, preventive, reactive, i === cycles.length - 1);
        individual.push({ session_id, method, episode: i + 1, ...cycle, ...result,
          eta_n: errors.length, eta_abs_sum: errors.reduce((sum, row) => sum + Math.abs(row.error), 0) });
        if (result.classification !== 'negative_no_warning') tally[result.classification]++;
        if (result.classification === 'false_alarm' || result.classification === 'negative_no_warning') tally.negative++;
        if (cycle.cross !== null && result.classification !== 'not_evaluable') tally.positive++;
        tally.repetitions += result.repeats;
      });
    }
  }
  for (const row of counts.values()) summary.push({ ...row,
    false_alarm_rate: row.negative ? row.false_alarm / row.negative : null,
    correct_per_positive: row.positive ? row.correct / row.positive : null,
  });
}
csv(join(directory, 'sessions.csv'), sessions);
csv(join(directory, 'readings.csv'), readings);
csv(join(directory, 'latent_1min.csv'), latentReadings);
csv(join(directory, 'episodes.csv'), individual);
csv(join(directory, 'summary.csv'), summary);
const sources = ['evaluation/advanced/PROTOCOL_LOW_LOAD.md', 'evaluation/advanced/PROTOCOL.md', 'evaluation/advanced/run-low.js',
  'evaluation/advanced/episodes.js', 'evaluation/src/files.js', 'src/simulation/environment.js', 'src/sources/random.js',
  'src/core/trend.js', 'src/core/time.js', 'src/core/status.js'];
writeText(join(directory, 'manifest.json'), json({
  version, node: process.version, v8: process.versions.v8, platform: process.platform,
  room: roomDefaults, duration_min: 150, step_min: 5, seed_master: 42, mode: 'open',
  sessions: sessions.length, readings: readings.length, episode_detector_rows: individual.length,
  sources: Object.fromEntries(sources.map((path) => [path, sha256(readFileSync(join(root, path)))])),
}));
writeText(join(directory, 'checksums.sha256'), checksums(directory));
console.log(`${sessions.length} sesiones de carga baja, ${readings.length} observaciones generadas`);
