import { readFileSync, statSync } from 'node:fs';
import { measurementTime } from '../core/time.js';
import { filterReading } from '../core/filter.js';

const step = 300_000;
const header = 'dataset_id,series_id,reference_at,observed_at,co2_ppm,temperature_c,humidity_pct';

export function replayRows(csv) {
  const [fields, ...records] = csv.trimEnd().split(/\r?\n/);
  if (fields !== header || !records.length || records.length > 288) throw new Error('Extracto de reproducción inválido');
  let previous;
  let dataset;
  let series;
  return records.map((line) => {
    const values = line.split(',');
    const [name, room, ts, observed, ...numbers] = values;
    const t = measurementTime(ts, 0)?.t;
    const original = measurementTime(observed, 0)?.t;
    const [co2_ppm, temp_c, hum_pct] = numbers.map((v) => v.trim() ? Number(v) : NaN);
    const reading = { ts, co2_ppm, temp_c, hum_pct };
    if (values.length !== 7 || !['bangladesh', 'castellon'].includes(name) || (dataset && dataset !== name)
      || !/^[\w.-]+\/[\w.-]+\/[\w.-]+$/.test(room) || (series && series !== room)
      || !Number.isFinite(t) || !Number.isFinite(original) || original > t || t - original >= step
      || (previous !== undefined && (t <= previous || (t - previous) % step !== 0))
      || !filterReading(reading).ok) throw new Error('Fila de reproducción inválida');
    previous = t;
    dataset = name;
    series = room;
    return { t, reading, provenance: { dataset_id: name, series_id: room, observed_at: observed, license: 'CC BY 4.0' } };
  });
}

export function createReplaySource({ config, pipeline }) {
  if (statSync(config.replayFile).size > 65_536) throw new Error('El extracto CSV supera 64 KiB');
  const rows = replayRows(readFileSync(config.replayFile, 'utf8'));
  const delay = (i) => (rows[i].t - rows[i - 1].t) / step * config.simIntervalSeconds * 1000;
  if (rows.some((_, i) => i && delay(i) >= 2 ** 31)) throw new Error('Pausa de reproducción demasiado larga');
  let cursor = 0;
  let timer;
  function next() {
    const row = rows[cursor++];
    pipeline.ingest({ ...row.reading, device_id: `replay-${row.provenance.dataset_id}` },
      { source: 'replay', replay: row.provenance });
    if (cursor < rows.length) timer = setTimeout(next, delay(cursor));
  }
  timer = setTimeout(next, 0);
  return {
    name: 'replay',
    stop: () => clearTimeout(timer),
    status: () => ({ dataset_id: rows[0].provenance.dataset_id, records: rows.length,
      emitted: cursor, ended: cursor === rows.length }),
  };
}
