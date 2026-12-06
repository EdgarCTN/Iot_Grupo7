import { mulberry32 } from '../sources/random.js';

export const ROOM_DEFAULTS = Object.freeze({
  volume_m3: 160, initial_ppm: 450, outdoor_ppm: 420, occupants: 16,
  generation_l_s_person: 0.0042, ach: 0.35, fan_ach: 2, noise_ppm: 4,
});

// [minute, relative synthetic generation, ACH added to the base room].
export const ENVIRONMENTS = Object.freeze({
  constante: [[0, 1, 0]],
  acelerada: [[0, 0.45, 0], [20, 0.75, 0], [40, 1, 0], [60, 1.5, 0]],
  desacelerada: [[0, 1.5, 0], [25, 1, 0], [50, 0.65, 0], [75, 0.3, 0]],
  cambio_pendiente: [[0, 0.35, 0], [35, 1.6, 0], [85, 0.25, 0]],
  estabilizacion: [[0, 1.1, 0], [30, 0.65, 1.1]],
  ventilacion_repentina: [[0, 1.3, 0], [45, 1, 3], [75, 1.3, 0]],
  ventilacion_gradual: [[0, 1.3, 0], [40, 1, 0.6], [55, 1, 1.2], [70, 1, 2.4]],
  generacion_intermitente: [[0, 1.5, 0], [30, 0, 1.4], [55, 1.5, 0], [85, 0, 1.4], [110, 1.5, 0]],
});

export const TRANSPORTS = ['nominal', 'faltantes', 'duplicados', 'retrasados', 'interrupcion'];

export function balanceStep(co2, { outdoor_ppm, volume_m3, generation_l_s, ach }, minutes) {
  const nonnegative = [co2, outdoor_ppm, generation_l_s, ach, minutes].every((x) => Number.isFinite(x) && x >= 0);
  if (!nonnegative || !Number.isFinite(volume_m3) || volume_m3 <= 0) throw new RangeError('Parámetros de balance de masa inválidos');
  const source = generation_l_s * 60_000 / volume_m3;
  const exchange = ach / 60;
  if (exchange === 0) return co2 + minutes * source;
  const replaced = -Math.expm1(-exchange * minutes);
  return co2 + replaced * (outdoor_ppm - co2) + source * (replaced / exchange);
}

export class RoomScenario {
  constructor({ preset, parameters = {}, seed, mode = 'open' }) {
    if (!Object.hasOwn(ENVIRONMENTS, preset) || !['open', 'closed'].includes(mode)
      || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new RangeError('Escenario, modo o semilla inválidos');
    const room = { ...ROOM_DEFAULTS, ...parameters };
    if (Object.keys(room).some((key) => !Object.hasOwn(ROOM_DEFAULTS, key))
      || Object.values(room).some((value) => !Number.isFinite(value) || value < 0)
      || room.volume_m3 <= 0 || !Number.isInteger(room.occupants)) throw new RangeError('Configuración de recinto inválida');
    this.preset = preset;
    this.parameters = room;
    this.seed = seed;
    this.mode = mode;
    this.minute = 0;
    this.co2 = room.initial_ppm;
    this.rng = mulberry32(seed);
  }

  #controls(fan) {
    const room = this.parameters;
    const schedule = ENVIRONMENTS[this.preset];
    const [event_min, occupancy, added] = schedule.findLast(([starts]) => starts <= this.minute);
    return {
      event_min, volume_m3: room.volume_m3, outdoor_ppm: room.outdoor_ppm,
      generation_l_s: occupancy * room.occupants * room.generation_l_s_person,
      ach: room.ach + added + (fan && this.mode === 'closed' ? room.fan_ach : 0),
    };
  }

  advance(minutes, fan = false) {
    if (!Number.isFinite(minutes) || minutes < 0) throw new RangeError('Intervalo inválido');
    const end = this.minute + minutes;
    while (this.minute < end) {
      const next = ENVIRONMENTS[this.preset].find(([starts]) => starts > this.minute)?.[0] ?? end;
      const until = Math.min(next, end);
      this.co2 = balanceStep(this.co2, this.#controls(fan), until - this.minute);
      this.minute = until;
    }
  }

  sample(minutes = 0, fan = false) {
    this.advance(minutes, fan);
    const gaussian = Math.sqrt(-2 * Math.log(1 - this.rng())) * Math.cos(2 * Math.PI * this.rng());
    return {
      minute: this.minute, latent_ppm: this.co2, observed_ppm: this.co2 + gaussian * this.parameters.noise_ppm,
      controls: this.#controls(fan), fan_applied: fan && this.mode === 'closed',
    };
  }
}

export function transportEvent(mode, index) {
  switch (mode) {
    case 'faltantes': return index % 7 === 3 ? 'missing' : 'deliver';
    case 'duplicados': return index % 5 === 2 ? 'duplicate' : 'deliver';
    case 'retrasados': return index % 6 === 2 ? 'delay' : 'deliver';
    case 'interrupcion': {
      const cycle = index % 24;
      return cycle >= 7 && cycle <= 10 ? 'offline' : cycle === 11 ? 'recovered' : 'deliver';
    }
    default: return 'deliver';
  }
}
