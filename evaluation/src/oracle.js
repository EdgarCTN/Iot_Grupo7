import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { trendTrace } from './detectors.js';
import { config } from './series.js';

const fixtures = [
  ['flat_threshold', [1000, 1000, 1000]],
  ['slope_half', [899, 901.5, 904]],
  ['slope_two', [900, 910, 920]],
  ['eta_exact', [700, 750, 800, 850, 900, 950, 1000]],
  ['eta_rounds_down', [699.6, 749.6, 799.6, 849.6]],
  ['eta_rounds_up', [699.4, 749.4, 799.4]],
  ['eta_negative_above', [930, 980, 1030]],
  ['falling', [990, 945, 900, 855, 810]],
  ['irregular', [500, 510, 1000], [0, 1, 10]],
].map(([id, values, timestamps]) => ({
  id: `fixture/${id}`, readings: values.map((co2, i) => ({ t: timestamps?.[i] ?? i * 5, co2 })),
}));

export function compareOracle(sessions, python = 'python') {
  const cases = [...sessions, ...fixtures];
  const request = {
    target: config.target_ppm, settings: config.trend,
    cases: cases.map(({ id, readings }) => ({ id, readings: readings.map(({ t, co2 }) => [t, co2]) })),
  };
  const child = spawnSync(python, ['-I', '-S', '-B', fileURLToPath(new URL('../reference/oracle.py', import.meta.url))], {
    input: JSON.stringify(request), encoding: 'utf8', timeout: 30_000, maxBuffer: 8 * 1024 * 1024,
  });
  if (child.error) throw child.error;
  if (child.status !== 0) throw new Error(`Python oracle exited ${child.status}: ${child.stderr}`);
  const ref = child.stdout.trim().split(/\r?\n/).map((line) => JSON.parse(line));
  const rows = [];
  const { absolute_tolerance: abs, relative_tolerance: rel } = config.oracle;
  const equal = (a, b) => a === null || b === null
    ? a === b : Math.abs(a - b) <= abs + rel * Math.max(Math.abs(a), Math.abs(b));
  const difference = (a, b) => a === null || b === null ? null : a - b;
  for (const { id, readings } of cases) {
    for (const profile of ['article', 'backend']) {
      trendTrace(readings, profile).forEach((reading, index) => {
        const other = ref[rows.length];
        const { slope, eta, status, t, co2 } = reading;
        if (!other || other.id !== id || other.profile !== profile || other.index !== index || other.t !== t) {
          throw new Error(`Unaligned oracle reading: ${id}, ${profile}, ${index}`);
        }
        rows.push({
          session_id: id, profile, sample_index: index, minute: t, elapsed_ms: t * 60000, co2_ppm: co2,
          node_slope: slope, python_slope: other.slope, slope_delta: difference(slope, other.slope),
          node_eta: eta, python_eta: other.eta, eta_delta: difference(eta, other.eta),
          node_state: status, python_state: other.status, state_match: status === other.status,
          numerical_match: equal(slope, other.slope) && equal(eta, other.eta),
        });
      });
    }
  }
  if (rows.length !== ref.length) throw new Error('Unexpected additional oracle rows');
  return { rows, fixture_count: fixtures.length, campaign_series: sessions.length };
}
