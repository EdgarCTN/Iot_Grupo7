import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

export const config = JSON.parse(readFileSync(new URL('../configs/aulaco2-v1.json', import.meta.url), 'utf8'));

export function sessionKey(kind, rate, cap, replica) {
  return `${kind}/r${rate}/${cap === null ? 'none' : `c${cap}`}/${replica}`;
}

export function seedFor(key) {
  return createHash('sha256').update(`${config.version}|${config.master_seed}|${key}`).digest();
}

export function gaussian(seed, index) {
  const counter = Buffer.alloc(4);
  counter.writeUInt32BE(index);
  const bytes = createHash('sha256').update(seed).update(counter).digest();
  const uniform = (offset) => (Number(bytes.readBigUInt64BE(offset) >> 12n) + 0.5) / 2 ** 52;
  return Math.sqrt(-2 * Math.log(uniform(0))) * Math.cos(2 * Math.PI * uniform(7));
}

export function* scenarios() {
  for (const rate of config.positive_rates) yield { kind: 'positive', rate, cap: null };
  for (const rate of config.negative_rates) {
    for (const cap of config.caps_ppm) yield { kind: 'negative', rate, cap };
  }
}

export function generateSession({ kind, rate, cap }, replica, sigma) {
  const { initial_ppm: initial, target_ppm: target, step_min: step } = config;
  const key = sessionKey(kind, rate, cap, replica);
  const seed = seedFor(key);
  const theoretical = cap === null ? (target - initial) / rate : null;
  const plateauStart = cap === null ? null : (cap - initial) / rate;
  const plateauSample = plateauStart === null ? null : step * Math.ceil(plateauStart / step);
  const end = plateauSample === null
    ? step * Math.ceil((theoretical + config.positive_followup_min) / step)
    : plateauSample + config.plateau_observed_min;
  const readings = Array.from({ length: end / step + 1 }, (_, i) => {
    const t = i * step;
    const ramp = initial + rate * t;
    const latent = cap === null ? ramp : Math.min(ramp, cap);
    const z = gaussian(seed, i);
    return { t, latent, z, co2: latent + sigma * z };
  });
  return {
    id: `s${sigma}/${key}`, key, seed: seed.toString('hex'), kind, rate, cap, replica, sigma,
    theoretical, plateauStart, plateauSample, end, readings,
  };
}

export function observedCrossing(readings, target = config.target_ppm, step = config.step_min) {
  if (!readings.length) return { reason: 'empty' };
  for (let i = 0; i < readings.length; i++) {
    const { t, co2 } = readings[i];
    if (!Number.isFinite(t) || !Number.isFinite(co2)) return { reason: 'non_finite' };
    if (i && t - readings[i - 1].t !== step) return { reason: 'invalid_grid' };
  }
  if (readings[0].co2 >= target) return { reason: 'starts_at_or_above_target' };
  const idx = readings.findIndex(({ co2 }) => co2 >= target);
  if (idx === -1) return { time: null, sample: null };
  const a = readings[idx - 1];
  const b = readings[idx];
  const time = a.t + (b.t - a.t) * (target - a.co2) / (b.co2 - a.co2);
  return { time, sample: b.t, left: a, right: b };
}
