import assert from 'node:assert/strict';
import test from 'node:test';
import { detectorRuns, episodes, outcome, trendTrace } from '../src/detectors.js';
import { canonicalManifest, sha256 } from '../src/files.js';
import { criterion, errorStats, quantile, summarize } from '../src/metrics.js';
import { compareOracle } from '../src/oracle.js';
import { config, generateSession, observedCrossing, scenarios, seedFor, sessionKey } from '../src/series.js';

const samples = (values) => values.map((co2, index) => ({ t: index * 5, co2 }));
const scenario = (rate, cap = null) => ({ kind: cap === null ? 'positive' : 'negative', rate, cap });

test('semillas estables e innovaciones pareadas en la cuadrícula publicada', () => {
  const keys = new Set();
  const seeds = new Set();
  const combinations = [...scenarios()];
  assert.equal(combinations.filter((s) => s.kind === 'positive').length, 6);
  assert.equal(combinations.filter((s) => s.kind === 'negative').length, 9);
  assert.equal(config.replicates, 200);
  assert.deepEqual(config.sigmas_ppm, [4, 8, 12]);
  for (const { kind, rate, cap } of combinations) {
    for (let replica = 1; replica <= config.replicates; replica++) {
      const key = sessionKey(kind, rate, cap, replica);
      keys.add(key);
      seeds.add(seedFor(key).toString('hex'));
    }
  }
  assert.equal(keys.size, 3000);
  assert.equal(seeds.size, 3000);
  assert.equal(keys.size * config.sigmas_ppm.length, 9000);
  const first = generateSession(scenario(6), 1, 4);
  const second = generateSession(scenario(6), 1, 12);
  assert.deepEqual(first, generateSession(scenario(6), 1, 4));
  assert.notEqual(first.seed, generateSession(scenario(6), 2, 4).seed);
  assert.equal(first.seed, second.seed);
  assert.deepEqual(first.readings.map((p) => p.z), second.readings.map((p) => p.z));
  assert.notEqual(first.readings[0].co2, 450);
  assert.equal(second.readings[0].co2, 450 + 12 * first.readings[0].z);
});

test('rampas y mesetas sin ruido, muestreo final decidido por trayectoria latente', () => {
  const positive = generateSession(scenario(3), 1, 0);
  assert.equal(positive.theoretical, 550 / 3);
  assert.equal(positive.end, 205);
  assert.ok(positive.readings.every((r) => r.latent === 450 + 3 * r.t && r.latent === r.co2));
  const crossing = observedCrossing(positive.readings);
  assert.equal(crossing.time, positive.theoretical);
  assert.equal(crossing.sample, 185);
  for (const cap of [750, 850, 950]) {
    const session = generateSession(scenario(3, cap), 1, 0);
    assert.equal(session.end - session.plateauSample, 150);
    assert.equal(session.readings.at(-1).latent, cap);
    assert.equal(session.readings.find((r) => r.latent === cap).t, session.plateauSample);
    assert.equal(observedCrossing(session.readings).time, null);
    const fixed = detectorRuns(session, { time: null }).find((r) => r.detector === 'fixed800');
    assert.equal(fixed.episodes[0]?.[0].t ?? null, cap === 750 ? null : 120);
  }
});

test('primera interpolación ascendente, igualdad, arranque sobre umbral y huecos', () => {
  assert.equal(observedCrossing(samples([700, 990, 1010, 980, 1030])).time, 7.5);
  assert.equal(observedCrossing(samples([700, 990, 1000])).time, 10);
  assert.equal(observedCrossing(samples([1000, 1020])).reason, 'starts_at_or_above_target');
  assert.equal(observedCrossing([{ t: 0, co2: 900 }, { t: 0, co2: 1000 }]).reason, 'invalid_grid');
  assert.equal(observedCrossing([{ t: 0, co2: 900 }, { t: 10, co2: 1000 }]).reason, 'invalid_grid');
});

test('umbrales fijos inclusivos y reaperturas sin nuevas oportunidades', () => {
  const readings = samples([799, 800, 799, 820, 1000, 999, 1001]);
  const runs = detectorRuns({ readings }, observedCrossing(readings));
  const reactive = runs.find((r) => r.detector === 'fixed1000');
  const preventive = runs.find((r) => r.detector === 'fixed800');
  assert.equal(reactive.reactive, 20);
  assert.deepEqual(reactive.episodes, []);
  assert.deepEqual(preventive.horizons, [20, 30, 60]);
  assert.deepEqual(preventive.episodes.map((e) => e[0].t), [5, 15, 25]);
  assert.equal(episodes([{ preventive: true }, { preventive: true }, {}, { preventive: true }]).length, 2);
});

test('fronteras de pendiente, ETA, arranque parcial y redondeo del backend', () => {
  assert.equal(trendTrace(samples([900, 902.5, 905]), 'article').at(-1).eta, null);
  assert.equal(trendTrace(samples([900, 910, 920]), 'article').at(-1).status, 'Normal');
  assert.equal(trendTrace(samples([700, 750, 800]), 'article').at(-1).preventive, true);
  assert.equal(trendTrace(samples([699.6, 749.6, 799.6]), 'article').at(-1).preventive, false);
  assert.equal(trendTrace(samples([699.6, 749.6, 799.6]), 'backend').at(-1).preventive, true);
  assert.equal(trendTrace(samples([699.4, 749.4, 799.4]), 'backend').at(-1).preventive, false);
  assert.equal(trendTrace(samples([850, 900]), 'article').at(-1).slope, null);
  assert.equal(trendTrace(samples([850, 900]), 'backend').at(-1).preventive, true);
  assert.equal(trendTrace(samples([930, 980, 1030]), 'article').at(-1).eta, -3);
  assert.equal(trendTrace(samples([930, 980, 1030]), 'backend').at(-1).eta, 0);
});

test('cada categoría es explícita, incluido empate entre alerta y cruce', () => {
  const classify = (patch) => outcome({ reference: null, preventive: null, reactive: null, start: 0,
    end: 60, horizon: 20, ...patch }).category;
  assert.equal(classify({ invalid: 'gap' }), 'invalid');
  assert.equal(classify({ reference: 25, preventive: 5 }), 'correct');
  assert.equal(classify({ reference: 25.1, preventive: 5 }), 'beyond_horizon');
  assert.equal(classify({ reference: 25, preventive: 26 }), 'post_crossing');
  assert.equal(classify({ reference: 25, preventive: 25 }), 'reactive');
  assert.equal(classify({ reference: 25, reactive: 30 }), 'reactive');
  assert.equal(classify({ reference: 25 }), 'cross_without_warning');
  assert.equal(classify({ preventive: 40 }), 'false_alarm');
  assert.equal(classify({ preventive: 45 }), 'censored');
  assert.equal(classify({ end: 5 }), 'censored');
  assert.equal(classify({}), 'negative_no_warning');
});

test('resúmenes reconcilian categorías, censura, soporte y tipo 7', () => {
  const row = (positive, category, lead, errors = []) => ({
    positive, observed: { category, lead }, theoretical: { category }, repeats: 0,
    reactive: null, discordant: false, delay: null, errors: errorStats(errors.map((error) => ({ error }))),
  });
  const result = summarize([
    row(true, 'correct', 15, [1, 3]), row(true, 'beyond_horizon', 25, [-2]),
    row(true, 'cross_without_warning', null), row(false, 'false_alarm', null),
    row(false, 'negative_no_warning', null), row(false, 'censored', null), row(false, 'invalid', null),
  ]);
  assert.equal(result.sessions, 7);
  assert.equal(result.evaluated, 5);
  assert.equal(result.accuracy_among_alerts, 1 / 3);
  assert.equal(result.timely_detection, 1 / 3);
  assert.equal(result.preventive_coverage, 2 / 3);
  assert.equal(result.omitted_preventive, 1);
  assert.equal(result.false_alarm_rate, 1 / 2);
  assert.equal(result.lead_iqr, 5);
  assert.equal(result.eta_readings, 3);
  assert.equal(result.eta_sessions, 2);
  assert.equal(result.eta_bias, 2 / 3);
  assert.equal(result.eta_mean_session_bias, 0);
  assert.equal(quantile([1, 2, 3, 4], 0.25), 1.75);
  assert.equal(summarize([]).eta_mae, null);
  assert.equal(criterion(summarize([]).accuracy_among_alerts, 0.7), 'not_evaluable');
});

test('oráculo independiente concuerda en fronteras y series de las seis tasas', () => {
  const sessions = config.positive_rates.map((rate) => generateSession(scenario(rate), 1, 4));
  const result = compareOracle(sessions, process.env.AULACO2_PYTHON || 'python');
  assert.equal(result.campaign_series, 6);
  assert.equal(result.fixture_count, 9);
  assert.ok(result.rows.length > 100);
  assert.deepEqual(result.rows.filter((row) => !row.state_match || !row.numerical_match), []);
});

test('huella del manifiesto ignora únicamente los tres campos declarados', () => {
  const before = { run_directory: 'first', started_at_utc: 'today', elapsed_ms: 1, stable: { sessions: 10 } };
  const after = { ...before, run_directory: 'second', elapsed_ms: 8, started_at_utc: 'tomorrow' };
  assert.equal(sha256(canonicalManifest(before)), sha256(canonicalManifest(after)));
  assert.notEqual(sha256(canonicalManifest(before)), sha256(canonicalManifest({ ...after, stable: { sessions: 11 } })));
});
