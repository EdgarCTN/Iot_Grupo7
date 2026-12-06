import { randomUUID } from 'node:crypto';
import { ENVIRONMENTS, RoomScenario, TRANSPORTS, transportEvent } from '../simulation/environment.js';
export { mulberry32 } from './random.js';

export const SCENARIO_PARAMS = {
  vacio: { rate: 0.5, temp: 22, hum: 46 },
  ocupado: { rate: 6, temp: 24.5, hum: 52 },
  ocupado_sin_ventilacion: { rate: 12, temp: 26, hum: 57 },
  ventilacion: { rate: -25, temp: 23, hum: 45 },
};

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
    this.advanced = null;
    this.transport = 'nominal';
    this.delayed = [];
    this.sampleIndex = 0;
    this.activeFan = false;
    this.lastDelivery = -Infinity;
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
    this.timer = setInterval(() => {
      try { this.tick(); } catch (error) { this.paused = true; this.failure = error.code ?? 'simulation_error'; }
    }, this.config.simIntervalSeconds * 1000);
  }

  stop() { clearInterval(this.timer); }

  tick() {
    if (this.paused) return;
    this.simT += this.config.simStepMinutes * 60000;
    if (this.advanced) return this.#advancedTick();
    const r = this.model.step(this.config.simStepMinutes);
    this.pipeline.ingest({ device_id: this.config.deviceId, ts: new Date(this.simT).toISOString(), ...r }, { source: 'simulator' });
  }

  #log(kind, details) {
    this.db.logSimulation(this.config.deviceId, new Date(this.simT).toISOString(), kind, details);
  }

  #deliver({ reading, metadata }) {
    const result = this.pipeline.ingest(reading, { source: 'simulator', simulation: metadata });
    if (result.ok && result.reading.disposition === 'live') {
      this.activeFan = result.reading.actuators.fan;
      this.lastDelivery = this.sampleIndex;
    }
    return result.ok ? result.reading.disposition : result.reason;
  }

  #advancedTick() {
    const index = ++this.sampleIndex;
    const fan = this.activeFan && index - this.lastDelivery <= 2;
    const observation = this.advanced.sample(this.config.simStepMinutes, fan);
    const kind = transportEvent(this.transport, index);
    const metadata = {
      ...observation, scenario: this.advanced.preset, mode: this.advanced.mode, seed: this.advanced.seed,
      transport: this.transport, kind, run_id: this.advancedId,
    };
    const packet = {
      reading: { device_id: this.config.deviceId, ts: new Date(this.simT).toISOString(),
        co2_ppm: observation.observed_ppm, temp_c: 22, hum_pct: 46 },
      metadata,
    };
    if (kind === 'offline' || kind === 'missing') {
      this.#log(kind, metadata);
      if (kind === 'offline') this.pipeline.setDeviceState(this.config.deviceId, false);
      return;
    }
    if (kind === 'delay') {
      this.delayed.push({ due: index + 2, packet });
      this.#log(kind, metadata);
      return;
    }
    this.#deliver(packet);
    if (kind === 'duplicate') this.#log(kind, { ...metadata, disposition: this.#deliver(packet) });
    if (kind === 'recovered') this.#log(kind, metadata);
    const due = this.delayed.filter((item) => item.due <= index);
    this.delayed = this.delayed.filter((item) => item.due > index);
    for (const item of due) this.#log('delivered_late', {
      measured_at: item.packet.reading.ts, disposition: this.#deliver(item.packet),
    });
  }

  setScenario(name) { this.configure({ scenario: name }); }

  configure({ scenario, mode, seed, parameters, transport }) {
    const name = scenario ?? this.advanced?.preset ?? this.model.scenario;
    if (Object.hasOwn(SCENARIO_PARAMS, name)) {
      if (mode || seed !== undefined || parameters || transport) throw new RangeError('El escenario clásico no admite controles avanzados');
      if (this.advanced) this.pipeline.resetWindow(this.config.deviceId);
      this.advanced = null;
      this.model.scenario = name;
      return;
    }
    const room = new RoomScenario({
      preset: name, mode: mode ?? this.advanced?.mode ?? 'open', seed: seed ?? this.advanced?.seed ?? 42,
      parameters: { ...this.advanced?.parameters, ...parameters },
    });
    const link = transport ?? this.transport;
    const runId = randomUUID();
    this.#log('configured', {
      run_id: runId, scenario: name, seed: room.seed, mode: room.mode, transport: link,
      parameters: room.parameters, pending_discarded: this.delayed.length,
    });
    this.advancedId = runId;
    this.transport = link;
    this.advanced = room;
    this.sampleIndex = 0;
    this.delayed = [];
    this.activeFan = false;
    this.lastDelivery = -Infinity;
    this.pipeline.resetWindow(this.config.deviceId);
  }

  setPaused(v) { this.paused = v; if (!v) this.failure = null; }

  status() {
    return {
      scenario: this.advanced?.preset ?? this.model.scenario,
      paused: this.paused,
      interval_s: this.config.simIntervalSeconds,
      step_minutes: this.config.simStepMinutes,
      sim_time: new Date(this.simT).toISOString(),
      device_id: this.config.deviceId,
      scenarios: Object.keys(SCENARIO_PARAMS),
      advanced_scenarios: Object.keys(ENVIRONMENTS),
      transports: TRANSPORTS,
      advanced: this.advanced ? {
        run_id: this.advancedId, mode: this.advanced.mode, transport: this.transport, seed: this.advanced.seed,
        parameters: this.advanced.parameters, fan: this.activeFan,
        recent_events: this.db.simulationEvents(this.config.deviceId),
      } : null,
      failure: this.failure ?? null,
    };
  }
}
