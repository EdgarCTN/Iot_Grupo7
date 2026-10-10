import { SimModel, mulberry32 } from './sources/simulator.js';

/** Ciclo: ocupado -> sin ventilacion hasta objetivo -> ventilacion -> vacio. Algunos objetivos no cruzan el umbral (falsas alarmas). */
let cycleNo = 0;
function makeCycle(rng) {
  const falseAlarm = cycleNo++ === 1; // 2.o ciclo: asciende, alerta y se ventila antes de cruzar el umbral
  const target = [1150, 1250, 1100][Math.floor(rng() * 3)];
  return [
    { sc: 'ocupado', maxMin: falseAlarm ? 30 : 45 + Math.floor(rng() * 30) },
    { sc: 'ocupado_sin_ventilacion', maxMin: falseAlarm ? 10 : 90, until: falseAlarm ? undefined : (c) => c >= target },
    { sc: 'ventilacion', maxMin: 60, until: (c) => c <= 600 },
    { sc: 'vacio', maxMin: 45 + Math.floor(rng() * 45) },
  ];
}

/** Precarga 24 h (una lectura cada simStepMinutes) terminando "ahora". */
export function seedHistory({ pipeline, db, config, endT = Date.now() }) {
  const stepMin = config.simStepMinutes;
  const n = Math.round((24 * 60) / stepMin);
  cycleNo = 0;
  const rng = mulberry32(42);
  const model = new SimModel({ rng, co2: 450 });
  let queue = [{ sc: 'vacio', maxMin: 120 }];
  let phase = queue.shift();
  let elapsed = 0;
  let lastT = endT;

  db.tx(() => {
    for (let i = 0; i < n; i++) {
      const t = endT - (n - 1 - i) * stepMin * 60000;
      const tail = i >= n - 18; // ultimos 90 min: ventilar y quedar en reposo
      model.scenario = tail ? (model.co2 > 560 ? 'ventilacion' : 'vacio') : phase.sc;
      const r = model.step(stepMin);
      pipeline.ingest({ device_id: config.deviceId, ts: new Date(t).toISOString(), ...r }, { source: 'seed', emit: false });
      lastT = t;
      elapsed += stepMin;
      if (elapsed >= phase.maxMin || phase.until?.(model.co2)) {
        if (!queue.length) queue = makeCycle(rng);
        phase = queue.shift();
        elapsed = 0;
      }
    }
  });
  model.scenario = 'vacio';
  model.rng = Math.random;
  return { model, lastT };
}
