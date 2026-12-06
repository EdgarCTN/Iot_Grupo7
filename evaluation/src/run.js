import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { platform, release, arch } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { detectorRuns, outcome } from './detectors.js';
import { checksums, createOutput, csv, filesBelow, json, openCsv, sha256, writeText } from './files.js';
import { criterion, errorStats, summarize } from './metrics.js';
import { compareOracle } from './oracle.js';
import { writeReports } from './reports.js';
import { config, generateSession, observedCrossing, scenarios } from './series.js';

const root = fileURLToPath(new URL('../..', import.meta.url));
const columns = {
  sessions: 'session_id key seed sigma_ppm latent_kind rate cap replicate samples start end plateau_start plateau_first_sample plateau_effective_min plateau_observable_min latent_cross observed_cross threshold_sample observed_class disagreement invalid_reason bracket_left_min bracket_left_ppm bracket_right_min bracket_right_ppm observed_minus_latent_min max_observed_ppm',
  readings: 'session_id sample_index minute elapsed_ms latent_ppm observed_ppm standard_normal',
  detections: 'session_id detector profile variant horizon trigger_horizon preventive_min reactive_min preventive_episodes repeated_alerts observed_class observed_category observed_reason observed_followup_complete lead_min observed_reactive_delay_min theory_category theory_reason theory_followup_complete theory_lead_min theory_reactive_delay_min eta_readings eta_bias eta_mae',
  eta_errors: 'session_id profile variant minute co2_ppm eta_min remaining_min signed_error_min absolute_error_min',
  preventive_episodes: 'session_id detector profile variant episode counted start_min last_min n_readings',
  profile_comparison: 'session_id sigma_ppm latent_kind rate cap compared_readings differing_states first_state_difference_min different_eta_availability different_eta_values article_first_preventive_min backend_first_preventive_min different_first_preventive article_outcome backend_outcome',
  historical_cases: 'session_id seed rate cap plateau_start plateau_first_sample plateau_effective_min plateau_observable_min first_band_min first_band_ppm max_observed_ppm threshold_cross observed_cross horizon followup_complete category reason',
};

function command(binary, args) {
  const result = spawnSync(binary, args, { cwd: root, encoding: 'utf8', timeout: 30_000, maxBuffer: 4 * 1024 * 1024 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${binary} ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trimEnd();
}

function inputs(python) {
  const docx = 'Articulo_G7_IoT_CO2.docx';
  const paths = [
    ...filesBelow(join(root, 'evaluation')).map((p) => relative(root, p).replaceAll('\\', '/')),
    'package.json', 'src/core/trend.js', 'src/core/status.js', 'src/pipeline.js',
    'docs/audit/FASE_1_1_CIERRE.md', 'docs/audit/FASE_2_PROTOCOLO_PROPUESTO.md',
  ].sort();
  const head = command('git', ['rev-parse', 'HEAD']);
  const status = command('git', ['status', '--porcelain=v1', '--untracked-files=all', '--', '.',
    ':(exclude)data/evaluation/simulation/**']);
  const optionalDocs = [docx, 'docs/research/Articulo_G7_IoT_CO2.docx'];
  const manuscript = optionalDocs.flatMap((p) => {
    try { return [{ path: p, sha256: sha256(readFileSync(join(root, p))) }]; }
    catch (e) { if (e.code === 'ENOENT') return []; throw e; }
  });
  return {
    code: { git_head: head, working_tree: status.split(/\r?\n/).filter(Boolean), status_excludes: ['data/evaluation/simulation/'],
      files: Object.fromEntries(paths.map((p) => [p, sha256(readFileSync(join(root, p)))])) },
    manuscript,
    environment: {
      node: process.version, v8: process.versions.v8, python: command(python, ['-I', '-S', '-B', '--version']),
      os: platform(), os_release: release(), architecture: arch(),
    },
  };
}

function sessionRecord(session, crossing) {
  const observedClass = crossing.reason ? 'invalid' : crossing.time === null ? 'negative' : 'positive';
  return {
    session_id: session.id, key: session.key, seed: session.seed, sigma_ppm: session.sigma,
    latent_kind: session.kind, rate: session.rate, cap: session.cap, replicate: session.replica,
    samples: session.readings.length, start: session.readings[0].t, end: session.end,
    plateau_start: session.plateauStart, plateau_first_sample: session.plateauSample,
    plateau_effective_min: session.cap === null ? null : session.end - session.plateauStart,
    plateau_observable_min: session.cap === null ? null : session.end - session.plateauSample,
    latent_cross: session.theoretical, observed_cross: crossing.time, threshold_sample: crossing.sample,
    observed_class: observedClass, disagreement: observedClass !== 'invalid' && observedClass !== session.kind,
    invalid_reason: crossing.reason,
    bracket_left_min: crossing.left?.t, bracket_left_ppm: crossing.left?.co2,
    bracket_right_min: crossing.right?.t, bracket_right_ppm: crossing.right?.co2,
    observed_minus_latent_min: crossing.time == null || session.theoretical === null
      ? null : crossing.time - session.theoretical,
    max_observed_ppm: Math.max(...session.readings.map((r) => r.co2)),
  };
}

function compareProfiles(session, articleRun, backendRun, results) {
  const pairs = articleRun.trace.map((p, i) => [p, backendRun.trace[i]]);
  const states = pairs.filter(([a, b]) => a.status !== b.status);
  const articleFirst = articleRun.episodes[0]?.[0].t ?? null;
  const backendFirst = backendRun.episodes[0]?.[0].t ?? null;
  return {
    session_id: session.id, sigma_ppm: session.sigma, latent_kind: session.kind, rate: session.rate, cap: session.cap,
    compared_readings: pairs.length, differing_states: states.length, first_state_difference_min: states[0]?.[0].t,
    different_eta_availability: pairs.filter(([a, b]) => (a.eta === null) !== (b.eta === null)).length,
    different_eta_values: pairs.filter(([a, b]) => a.eta !== null && b.eta !== null && a.eta !== b.eta).length,
    article_first_preventive_min: articleFirst, backend_first_preventive_min: backendFirst,
    different_first_preventive: articleFirst !== backendFirst,
    article_outcome: results.article, backend_outcome: results.backend,
  };
}

function evaluate(session, crossing, record, writers, groups, examples) {
  const runs = detectorRuns(session, crossing);
  const profiles = {};
  const baseResults = {};
  for (const run of runs) {
    const preventive = run.episodes[0]?.[0].t ?? null;
    const repeats = Math.max(0, run.episodes.length - 1);
    const stats = errorStats(run.errors ?? []);
    run.episodes.forEach((episode, index) => writers.preventive_episodes.write({
      session_id: session.id, detector: run.detector, profile: run.profile, variant: run.variant,
      episode: index + 1, counted: index === 0, start_min: episode[0].t,
      last_min: episode.at(-1).t, n_readings: episode.length,
    }));
    for (const { t, co2, eta, error } of run.errors ?? []) {
      writers.eta_errors.write({
        session_id: session.id, profile: run.profile, variant: run.variant, minute: t, co2_ppm: co2,
        eta_min: eta, remaining_min: crossing.time - t, signed_error_min: error, absolute_error_min: Math.abs(error),
      });
    }
    for (const horizon of run.horizons) {
      const common = {
        invalid: crossing.reason, preventive, reactive: run.reactive, start: record.start, end: record.end, horizon,
      };
      const observed = outcome({ ...common, reference: crossing.time });
      const theoretical = outcome({ ...common, reference: session.theoretical });
      const delay = run.reactive === null || crossing.time == null ? null : run.reactive - crossing.time;
      const group = {
        sigma: session.sigma, latent_kind: session.kind, rate: session.rate, cap: session.cap,
        detector: run.detector, profile: run.profile, variant: run.variant, horizon,
        trigger_horizon: run.ownHorizon ?? null,
      };
      const key = JSON.stringify(group);
      if (!groups.has(key)) groups.set(key, { group, rows: [] });
      groups.get(key).rows.push({
        observed, theoretical, positive: record.observed_class === 'positive', repeats, reactive: run.reactive,
        discordant: record.disagreement, delay, errors: stats,
      });
      writers.detections.write({
        session_id: session.id, ...group, preventive_min: preventive, reactive_min: run.reactive,
        preventive_episodes: run.episodes.length, repeated_alerts: repeats, observed_class: record.observed_class,
        observed_category: observed.category, observed_reason: observed.reason, observed_followup_complete: observed.complete,
        lead_min: observed.lead, observed_reactive_delay_min: delay, theory_category: theoretical.category,
        theory_reason: theoretical.reason, theory_followup_complete: theoretical.complete, theory_lead_min: theoretical.lead,
        theory_reactive_delay_min: run.reactive === null || session.theoretical === null ? null : run.reactive - session.theoretical,
        eta_readings: stats.count, eta_bias: stats.count ? stats.signed / stats.count : null,
        eta_mae: stats.count ? stats.absolute / stats.count : null,
      });
      if (run.variant === 'base' && run.detector === 'trend') {
        profiles[run.profile] = run;
        baseResults[run.profile] = observed.category;
      }
      if (session.sigma === config.baseline_sigma_ppm && session.rate === 3 && (session.cap === 850 || session.cap === 950)
        && run.detector === 'fixed800' && horizon === config.trend.horizon) {
        writers.historical_cases.write({
          session_id: session.id, seed: session.seed, rate: session.rate, cap: session.cap,
          plateau_start: record.plateau_start, plateau_first_sample: record.plateau_first_sample,
          plateau_effective_min: record.plateau_effective_min, plateau_observable_min: record.plateau_observable_min,
          first_band_min: preventive, first_band_ppm: run.episodes[0]?.[0].co2,
          max_observed_ppm: record.max_observed_ppm, threshold_cross: crossing.time != null,
          observed_cross: crossing.time, horizon, followup_complete: observed.complete,
          category: observed.category, reason: observed.reason,
        });
      }
    }
  }
  const profile = compareProfiles(session, profiles.article, profiles.backend, baseResults);
  writers.profile_comparison.write(profile);
  if (session.sigma === config.baseline_sigma_ppm && session.kind === 'positive'
    && config.figure.rates.includes(session.rate) && session.replica === config.figure.replicate) {
    examples.push({ session, crossing, fixed: runs.find((r) => r.detector === 'fixed800').episodes[0]?.[0].t,
      trend: profiles.article.episodes[0]?.[0].t });
  }
  return profile;
}

function criteriaFor(rows) {
  const thresholds = config.criteria;
  return rows.map((r) => ({
    sigma: r.sigma, latent_kind: r.latent_kind, rate: r.rate, cap: r.cap,
    detector: r.detector, profile: r.profile, variant: r.variant, horizon: r.horizon,
    trigger_horizon: r.trigger_horizon, evaluated: r.evaluated, lead_n: r.lead_n, lead_median: r.lead_median,
    lead_at_least_10: criterion(r.lead_median, thresholds.lead_min),
    correct: r.correct, evaluable_alerts: r.preventive_evaluable, accuracy_among_alerts: r.accuracy_among_alerts,
    accuracy_at_least_70_pct: criterion(r.accuracy_among_alerts, thresholds.alert_accuracy),
    positive: r.positive, timely_detection: r.timely_detection, eta_readings: r.eta_readings, eta_mae: r.eta_mae,
    eta_mae_at_most_5: criterion(r.eta_mae, thresholds.eta_mae_min, false),
    physical_latency_at_most_5s: 'pending_physical_validation',
  }));
}

function run(dir, python) {
  const started = new Date();
  const stamp = inputs(python);
  mkdirSync(dirname(dir), { recursive: true });
  createOutput(dir);
  const groups = new Map();
  const examples = [];
  const oracleSessions = [];
  const seeds = new Map();
  const counts = {};
  const profileTotals = new Map();
  const writers = {};
  try {
    for (const [name, schema] of Object.entries(columns)) {
      writers[name] = openCsv(join(dir, `${name}.csv`), schema.split(' '));
    }
    for (const sigma of config.sigmas_ppm) {
      counts[sigma] = { positive: 0, negative: 0, readings: 0, observed_disagreements: 0, invalid: 0 };
      for (const scenario of scenarios()) {
        for (let replica = 1; replica <= config.replicates; replica++) {
          const session = generateSession(scenario, replica, sigma);
          const originalKey = seeds.get(session.seed);
          if (originalKey && originalKey !== session.key) throw new Error(`Seed collision: ${originalKey}, ${session.key}`);
          seeds.set(session.seed, session.key);
          const crossing = observedCrossing(session.readings);
          const record = sessionRecord(session, crossing);
          counts[sigma][scenario.kind]++;
          counts[sigma].readings += session.readings.length;
          counts[sigma].observed_disagreements += Number(record.disagreement);
          counts[sigma].invalid += Number(Boolean(crossing.reason));
          writers.sessions.write(record);
          session.readings.forEach((point, index) => writers.readings.write({
            session_id: session.id, sample_index: index, minute: point.t, elapsed_ms: point.t * 60000,
            latent_ppm: point.latent, observed_ppm: point.co2, standard_normal: point.z,
          }));
          const profile = evaluate(session, crossing, record, writers, groups, examples);
          const key = JSON.stringify([sigma, session.kind, session.rate, session.cap]);
          if (!profileTotals.has(key)) profileTotals.set(key, {
            sigma, latent_kind: session.kind, rate: session.rate, cap: session.cap, sessions: 0, readings: 0,
            state_differences: 0, eta_availability_differences: 0, eta_value_differences: 0,
            first_preventive_differences: 0, outcome_differences: 0,
          });
          const totals = profileTotals.get(key);
          totals.sessions++;
          totals.readings += profile.compared_readings;
          totals.state_differences += profile.differing_states;
          totals.eta_availability_differences += profile.different_eta_availability;
          totals.eta_value_differences += profile.different_eta_values;
          totals.first_preventive_differences += Number(profile.different_first_preventive);
          totals.outcome_differences += Number(profile.article_outcome !== profile.backend_outcome);
          if (scenario.kind === 'positive' && sigma === config.baseline_sigma_ppm
            && replica <= config.oracle.replicates_per_rate) oracleSessions.push(session);
        }
      }
    }
  } finally {
    for (const writer of Object.values(writers)) writer.close();
  }
  const summary = [...groups.values()].map(({ group, rows }) => ({ ...group, ...summarize(rows) }));
  const criteria = criteriaFor(summary);
  const comparison = compareOracle(oracleSessions, python);
  const mismatches = comparison.rows.filter((r) => !r.state_match || !r.numerical_match);
  csv(join(dir, 'summary.csv'), summary);
  csv(join(dir, 'criteria.csv'), criteria);
  csv(join(dir, 'comparison.csv'), comparison.rows);
  csv(join(dir, 'tables', 'profiles.csv'), [...profileTotals.values()]);
  writeReports(dir, summary, criteria, examples);
  const manifest = {
    run_directory: dir, started_at_utc: started.toISOString(), elapsed_ms: Date.now() - started.getTime(),
    campaign: 'new_evidence_not_historical_replication', ...stamp, configuration: config,
    protocol: 'evaluation/configs/PROTOCOLO_V1.md',
    seed_derivation: 'SHA-256 UTF-8 version|master_seed|stable_session_key; excludes sigma',
    prng: 'SHA-256 counter mode over seed bytes || uint32be(sample index), two 52-bit open uniforms',
    gaussian: 'Box–Muller cosine; observed = latent + sigma*z',
    duration: 'positive ceil_to_grid(theoretical_cross+20); negative first_grid_plateau_sample+150',
    profiles: { article: 'full OLS window, literal ETA', backend: 'partial OLS window, clamped ETA rounded to 0.1 before classification' },
    metrics: {
      temporal_reference: 'first interpolated observed crossing; theoretical contrast retained',
      alert_accuracy: 'correct/(correct+beyond_horizon+false_alarm)', timely_detection: 'correct/valid observed positives',
      coverage: '(correct+beyond_horizon)/valid observed positives',
      false_alarm_rate: 'false_alarm/evaluable observed negatives', excluded: 'invalid grid or insufficient followup',
      quantile: 'linear type 7', eta: 'before observed crossing, first contiguous preventive episode, reading and session weights',
    },
    numerics_and_export: 'float64; round-trip decimal CSV, UTF-8 LF; empty cells are not applicable or not evaluable',
    canonical_manifest_excludes: ['run_directory', 'started_at_utc', 'elapsed_ms'],
    counts_by_sigma: counts, unique_base_seeds: seeds.size,
    oracle: { campaign_series: comparison.campaign_series, deterministic_fixtures: comparison.fixture_count,
      reading_profile_pairs: comparison.rows.length, mismatches: mismatches.length },
  };
  writeText(join(dir, 'manifest.json'), json(manifest));
  writeText(join(dir, 'checksums.sha256'), checksums(dir));
  console.log(JSON.stringify({ directory: dir, elapsed_ms: manifest.elapsed_ms, counts, oracle: manifest.oracle }, null, 2));
  if (mismatches.length) throw new Error(`${mismatches.length} oracle discrepancies; see comparison.csv`);
}

const { values: options } = parseArgs({ options: { out: { type: 'string' }, python: { type: 'string', default: 'python' } } });
const out = options.out ?? join(root, 'data', 'evaluation', 'simulation', new Date().toISOString().replace(/[:.]/g, '-'));
run(resolve(out), options.python);
