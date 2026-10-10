export const SCENARIO_PARAMS = {
  vacio: { rate: 0.5, temp: 22, hum: 46 },
  ocupado: { rate: 6, temp: 24.5, hum: 52 },
  ocupado_sin_ventilacion: { rate: 12, temp: 26, hum: 57 },
  ventilacion: { rate: -25, temp: 23, hum: 45 },
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Modelo fisico simple: CO2 integra la tasa del escenario + ruido. */
export class SimModel {
  constructor({ rng = Math.random, co2 = 450, temp = 22, hum = 46, scenario = 'vacio' } = {}) {
    Object.assign(this, { rng, co2, temp, hum, scenario });
  }

  #gauss() {
    const u = 1 - this.rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * this.rng());
  }

  step(dtMin) {
    const sc = SCENARIO_PARAMS[this.scenario];
    this.co2 = clamp(this.co2 + sc.rate * dtMin + this.#gauss() * 3, 420, 5000);
    this.temp += (sc.temp - this.temp) * 0.08 + this.#gauss() * 0.05;
    this.hum = clamp(this.hum + (sc.hum - this.hum) * 0.08 + this.#gauss() * 0.2, 5, 95);
    return {
      co2_ppm: Math.round(this.co2),
      temp_c: Math.round(this.temp * 10) / 10,
      hum_pct: Math.round(this.hum),
      mq135: Math.round(130 + (this.co2 - 400) * 0.2 + this.#gauss() * 4),
    };
  }
}

export class Simulator {
  constructor({ config, db, pipeline }) {
    this.config = config;
    this.db = db;
    this.pipeline = pipeline;
    this.model = new SimModel();
    this.simT = Date.now();
    this.paused = false;
    this.timer = null;
  }

  async start() {
    const { deviceId } = this.config;
    const last = this.db.latest(deviceId);
    if (last) {
      this.model = new SimModel({ co2: last.co2_ppm, temp: last.temp_c, hum: last.hum_pct });
      this.simT = last.t;
    } else if (this.config.seed) {
      const { seedHistory } = await import('../seed.js');
      const res = seedHistory({ pipeline: this.pipeline, db: this.db, config: this.config });
      this.model = res.model;
      this.simT = res.lastT;
    }
    this.timer = setInterval(() => this.tick(), this.config.simIntervalSeconds * 1000);
  }

  stop() { clearInterval(this.timer); }

  tick() {
    if (this.paused) return;
    this.simT += this.config.simStepMinutes * 60000;
    const r = this.model.step(this.config.simStepMinutes);
    this.pipeline.ingest({ device_id: this.config.deviceId, ts: new Date(this.simT).toISOString(), ...r }, { source: 'simulator' });
  }

  setScenario(name) { this.model.scenario = name; }
  setPaused(v) { this.paused = v; }

  status() {
    return {
      scenario: this.model.scenario,
      paused: this.paused,
      interval_s: this.config.simIntervalSeconds,
      step_minutes: this.config.simStepMinutes,
      sim_time: new Date(this.simT).toISOString(),
      device_id: this.config.deviceId,
      scenarios: Object.keys(SCENARIO_PARAMS),
    };
  }
}
