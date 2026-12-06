import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ENVIRONMENTS, RoomScenario, ROOM_DEFAULTS, transportEvent } from '../../src/simulation/environment.js';
import { csv, checksums, createOutput, json, sha256, writeText } from '../src/files.js';
import { quantile } from '../src/metrics.js';
import { alertEntries, crossings, score, trace } from './episodes.js';

const version = 'aulaco2-advanced-v1';
const seedMaster = 42;
const duration = 150;
const cadence = 5;
const repeats = 30;
const sigmas = [4, 12];
const links = ['nominal', 'interrupcion'];
const methods = ['fixed800', 'fixed1000', 'trend'];
const ref = 'evaluation/advanced/PROTOCOL.md';
const root = fileURLToPath(new URL('../..', import.meta.url));
const average = (rows) => rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : null;
const ratio = (a, b) => b ? a / b : null;

function aggregate(group, rows) {
  const tally = Object.fromEntries(['correct', 'beyond', 'false_alarm', 'negative_no_warning', 'reactive',
    'post', 'omitted', 'censored', 'not_evaluable'].map((key) => [key, rows.filter((r) => r.classification === key).length]));
  const positive = rows.filter((r) => r.cross !== null && r.classification !== 'not_evaluable').length;
  const negative = tally.false_alarm + tally.negative_no_warning;
  const availableAlerts = tally.correct + tally.beyond + tally.false_alarm;
  const lead = rows.flatMap((r) => r.lead === null ? [] : [r.lead]).sort((a, b) => a - b);
  const errors = rows.flatMap((r) => r.errors.map((e) => e.error));
  const reactiveDelays = rows.filter((r) => r.cross !== null && r.reactive_at !== null).map((r) => r.reactive_at - r.cross);
  return {
    ...group, sessions: repeats, opportunities: rows.length, evaluated: positive + negative, positive, negative, ...tally,
    reactive_entries_in_cycles: rows.filter((r) => r.reactive_at !== null).length,
    post_entries_in_cycles: rows.filter((r) => r.post_at !== null).length,
    repetitions: rows.reduce((a, b) => a + b.repeats, 0),
    omitted_preventive: positive - tally.correct - tally.beyond,
    preventive_evaluable: availableAlerts,
    correct_per_positive: ratio(tally.correct, positive), accuracy: ratio(tally.correct, availableAlerts),
    coverage: ratio(tally.correct + tally.beyond, positive), false_alarm_rate: ratio(tally.false_alarm, negative),
    lead_n: lead.length, q1: quantile(lead, 0.25), lead_median: quantile(lead, 0.5), q3: quantile(lead, 0.75),
    eta_n: errors.length, eta_mae: average(errors.map(Math.abs)), eta_bias: average(errors),
    eta_cycles: rows.filter((r) => r.errors.length).length,
    mean_reactive_delay: average(reactiveDelays), reactive_delay_n: reactiveDelays.length,
  };
}

function generate(preset, sigma, transport, seed) {
  const room = new RoomScenario({ preset, seed, parameters: { noise_ppm: sigma } });
  const latent = [];
  const points = [];
  for (let t = 0; t <= duration; t++) {
    room.advance(t ? 1 : 0);
    latent.push({ t, ppm: room.co2 });
    if (t % cadence === 0) {
      const value = room.sample();
      const event = transportEvent(transport, t / cadence);
      points.push({ t, ppm: value.observed_ppm, latent: value.latent_ppm, ach: value.controls.ach,
        generation_l_s: value.controls.generation_l_s, event, received: event !== 'offline' });
    }
  }
  return { latent, points, received: points.filter((p) => p.received) };
}

function plot(points, theoretical) {
  const x = (t) => 55 + t * 4;
  const y = (ppm) => 285 - (ppm - 350) * 0.13;
  const pointList = (rows, field) => rows.map((r) => `${x(r.t)},${y(r[field]).toFixed(2)}`).join(' ');
  const markers = points.filter((p) => p.received).map((p) =>
    `<circle cx="${x(p.t)}" cy="${y(p.ppm).toFixed(2)}" r="3" fill="#1d4c8d"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="710" height="340" viewBox="0 0 710 340" role="img" aria-label="CO₂ sintético, generación intermitente, con pérdida de comunicaciones">
  <rect width="710" height="340" fill="white"/>
  <g fill="#222" font-family="sans-serif" font-size="13">
  <text x="55" y="20">Generación intermitente · σ=4 ppm · réplica 1 · lazo abierto</text>
  <text x="55" y="318">Minutos · línea gris: latente; puntos azules: observaciones recibidas</text>
  <line x1="55" y1="285" x2="655" y2="285" stroke="#222"/>
  <line x1="55" y1="${y(1000)}" x2="655" y2="${y(1000)}" stroke="#a03025" stroke-dasharray="4 4"/>
  <text x="8" y="${y(1000) + 4}">1000</text>
  ${[0, 30, 60, 90, 120, 150].map((t) => `<text x="${x(t)}" y="301">${t}</text>`).join('\n')}
  ${theoretical.map(({ cross }) => `<line x1="${x(cross)}" x2="${x(cross)}" y1="34" y2="285" stroke="#a03025" stroke-dasharray="3 5"/>`).join('\n')}
  <polyline points="${pointList(points, 'latent')}" fill="none" stroke="#555"/>${markers.join('\n')}
  </g></svg>\n`;
}

if (process.argv.length !== 3) throw new Error('Uso: node evaluation/advanced/run.js DIRECTORIO_NUEVO');
const directory = resolve(process.argv[2]);
mkdirSync(dirname(directory), { recursive: true });
createOutput(directory);
const sessions = [];
const readings = [];
const latentReadings = [];
const individual = [];
const alerts = [];
const errors = [];
const summary = [];
const published = new Map();
const seeds = new Map();
let figure;
for (const preset of Object.keys(ENVIRONMENTS)) {
  for (const sigma of sigmas) {
    for (const transport of links) {
      const rows = Object.fromEntries(methods.map((method) => [method, []]));
      for (let replica = 1; replica <= repeats; replica++) {
        const key = `${preset}|${replica}`;
        const seed = createHash('sha256').update(`${version}|${seedMaster}|${key}`).digest().readUInt32BE(0);
        if (seeds.has(seed) && seeds.get(seed) !== key) throw new Error('Colisión de semillas');
        seeds.set(seed, key);
        const session_id = `${preset}/${sigma}/${transport}/${replica}`;
        const { latent, points, received } = generate(preset, sigma, transport, seed);
        const cycles = crossings(latent, 1, 950);
        const observed = crossings(received, 5);
        sessions.push({ session_id, seed, preset, sigma, transport, replica, duration_min: duration,
          expected_readings: points.length, received_readings: received.length,
          theoretical_crossings_min: JSON.stringify(cycles.flatMap((c) => c.cross === null ? [] : [c.cross])),
          observed_crossings_min: JSON.stringify(observed.map((c) => c.cross)),
        });
        readings.push(...points.map((point) => ({ session_id, ...point })));
        latentReadings.push(...latent.map((point) => ({ session_id, ...point })));
        for (const method of methods) {
          const sequence = trace(received, method);
          const preventive = alertEntries(sequence, 'preventive');
          const reactive = alertEntries(sequence, 'reactive');
          alerts.push(...preventive.map((r) => ({ session_id, method, minute: r.t, kind: 'preventive', eta: r.eta })),
            ...reactive.map((r) => ({ session_id, method, minute: r.t, kind: 'reactive', eta: r.eta })));
          const records = cycles.map((cycle, i) => {
            const episode = i + 1;
            const scored = score(cycle, sequence, preventive, reactive, episode === cycles.length);
            const { errors: individualErrors, ...result } = scored;
            individual.push({ session_id, method, episode, ...cycle, ...result });
            errors.push(...individualErrors.map((entry) => ({ session_id, method, episode, ...entry })));
            return { ...cycle, ...scored };
          });
          rows[method].push(...records);
        }
        if (preset === 'generacion_intermitente' && sigma === 4 && transport === 'interrupcion' && replica === 1) {
          figure = { session_id, points, cycles: cycles.filter((c) => c.cross !== null) };
        }
      }
      for (const method of methods) summary.push(aggregate({ preset, sigma, transport, method }, rows[method]));
    }
  }
}
csv(join(directory, 'sessions.csv'), sessions);
csv(join(directory, 'readings.csv'), readings);
csv(join(directory, 'latent_1min.csv'), latentReadings);
csv(join(directory, 'episodes.csv'), individual);
csv(join(directory, 'alerts.csv'), alerts);
csv(join(directory, 'eta_errors.csv'), errors, ['session_id', 'method', 'episode', 't', 'eta', 'error']);
csv(join(directory, 'summary.csv'), summary);
for (const row of summary) {
  const key = JSON.stringify([row.sigma, row.transport, row.method]);
  if (!published.has(key)) published.set(key, {
    sigma: row.sigma, transport: row.transport, method: row.method, correct: 0, positive: 0, false_alarm: 0, negative: 0,
    censored: 0, not_evaluable: 0, omitted_preventive: 0,
  });
  const target = published.get(key);
  for (const field of ['correct', 'positive', 'false_alarm', 'negative', 'censored', 'not_evaluable', 'omitted_preventive']) {
    target[field] += row[field];
  }
}
csv(join(directory, 'tables', 'by-condition.csv'), [...published.values()]);
csv(join(directory, 'figures', 'illustration.csv'), figure.points.map((point) => ({ session_id: figure.session_id, ...point })));
writeText(join(directory, 'figures', 'illustration.svg'), plot(figure.points, figure.cycles));
const sources = ['evaluation/advanced/run.js', 'evaluation/advanced/episodes.js', ref, 'evaluation/src/files.js',
  'evaluation/src/metrics.js', 'src/simulation/environment.js', 'src/sources/random.js',
  'src/core/trend.js', 'src/core/status.js', 'src/core/time.js'];
const revision = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' });
if (revision.status !== 0) throw new Error('No se pudo capturar el commit del repositorio');
writeText(join(directory, 'manifest.json'), json({
  protocol: ref, version, seedMaster, revision: revision.stdout.trim(), node: process.version, v8: process.versions.v8,
  platform: process.platform, architecture: process.arch, mode: 'open', duration, cadence, replicates: repeats, sigmas, links,
  room: ROOM_DEFAULTS, environments: ENVIRONMENTS, methods, illustration: figure.session_id,
  sources: Object.fromEntries(sources.map((path) => [path, sha256(readFileSync(join(root, path)))])),
  sessions: sessions.length, latent_1min_samples: sessions.length * (duration + 1),
  readings: readings.length, received: readings.filter((r) => r.received).length,
  episode_detector_rows: individual.length,
}));
writeText(join(directory, 'checksums.sha256'), checksums(directory));
console.log(`${sessions.length} sesiones, ${readings.length} observaciones generadas, ${individual.length} filas episodio × detector`);
