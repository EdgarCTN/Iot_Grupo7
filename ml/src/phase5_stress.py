"""Stress frozen predictors without modifying measured or simulated evidence."""
import zipfile
from pathlib import Path

import numpy as np
import pandas as pd

from acquire import digest
from phase5_data import bundle_predictions, conventional, json_write
from phase5_metrics import first_crossing, regression
from prepare import HORIZONS, features, write_csv

ARCHIVE = Path("data/evaluation/evidence/advanced-v1-traces.zip")


def segment_grid(data):
    new = data.copy()
    split = new.grid_segment_id.ne(new.grid_segment_id.shift())
    split |= new.reference_at.diff().ne(pd.Timedelta(minutes=5))
    new["grid_segment_id"] = split.cumsum()
    return new


def predictions_for(bundle, grid, zone):
    models = conventional(grid)
    model = bundle_predictions(bundle, features(grid, zone))
    models[bundle["family"]] = model
    use = np.isfinite(model).all(axis=1)
    models["research_with_trend_fallback"] = np.where(use[:, None], model, models["trend_common"])
    return models, use


def score_scenario(population, scenario, predictions, targets, eligible, primary, current):
    result = []
    for i, h in enumerate(HORIZONS):
        mask = eligible[:, i]
        for method, p in predictions.items():
            coverage = np.isfinite(p[:, i]).sum()
            eta, first = first_crossing(current, p)
            for cohort, shared in (
                ("stress_anchor", mask),
                ("same_available_refs", mask & np.isfinite(predictions[primary][:, i]) &
                 np.isfinite(predictions["trend_common"][:, i])),
            ):
                result.append(dict(population=population, scenario=scenario, method=method, horizon=h, cohort=cohort,
                                   reference_rows=len(current), forecast_available=int(coverage),
                                   preventive_proposals=int(((first <= h) & shared).sum()),
                                   finite_eta=int(np.isfinite(eta[shared]).sum()),
                                   **regression(targets[:, i], p[:, i], shared)))
    return result


def simulate(bundle):
    with zipfile.ZipFile(ARCHIVE) as archive:
        with archive.open("principal/readings.csv") as stream:
            raw = pd.read_csv(stream)
    raw = raw.loc[raw.received].copy()
    raw["dataset_id"] = "phase3_principal_simulated"
    raw["building_id"] = "synthetic"
    raw["classroom_id"] = raw.session_id
    raw["device_id"] = raw.session_id
    raw["grid_segment_id"] = raw.session_id
    # Synthetic local elapsed times only; epoch is a placeholder to reuse the grid calculation.
    raw["reference_at"] = pd.Timestamp("2000-01-01", tz="UTC") + pd.to_timedelta(raw.t, unit="min")
    raw["timestamp"] = raw.reference_at
    raw["split"] = "synthetic"
    raw["co2_ppm"] = raw.ppm
    raw["temperature_c"] = raw["humidity_pct"] = np.nan
    grid = segment_grid(raw)
    transport = grid.session_id.str.split("/").str[2]
    group = grid.groupby("grid_segment_id")
    targets = np.column_stack([group.co2_ppm.shift(-h // 5) for h in HORIZONS])
    reference = group.cumcount().ge(12).to_numpy()[:, None] & np.isfinite(targets)
    rows = []
    predictions, _ = predictions_for(bundle, grid, "UTC")
    for mode in ("nominal", "interrupcion"):
        where = transport.eq(mode).to_numpy()
        rows.extend(score_scenario("phase3_simulated", mode, {k: v[where] for k, v in predictions.items()},
                                   targets[where], reference[where], bundle["family"], grid.co2_ppm.to_numpy()[where]))
    return rows


def robustness(data, bundle, cfg, output):
    grid, features_frame, labels, index = data
    rng = np.random.default_rng(cfg["seed"])
    n = len(grid)
    clean = grid.co2_ppm.to_numpy(dtype=float)
    targets = labels[[f"co2_target_{h}min" for h in HORIZONS]].to_numpy(dtype=float)
    eligible = index[[f"common_regression_{h}min" for h in HORIZONS]].to_numpy(dtype=bool)
    minute = grid.groupby("grid_segment_id").cumcount().to_numpy()
    cases = (
        ("clean", np.ones(n, bool), clean),
        ("noise_12ppm", np.ones(n, bool), np.maximum(1, clean + rng.normal(0, 12, n))),
        ("noise_30ppm", np.ones(n, bool), np.maximum(1, clean + rng.normal(0, 30, n))),
        ("missing_5pct", rng.random(n) >= .05, clean),
        ("gap_4_of_96", ~np.isin(minute % 96, np.arange(35, 39)), clean),
    )
    results = []
    coverage = []
    for name, retained, values in cases:
        altered = grid.loc[retained].copy()
        altered["co2_ppm"] = values[retained]
        frame = segment_grid(altered)
        predicted, _ = predictions_for(bundle, frame, "Asia/Dhaka")
        expanded = {k: np.full((n, len(HORIZONS)), np.nan) for k in predicted}
        for k, prediction in predicted.items():
            expanded[k][retained] = prediction
        actual_current = np.where(retained, values, np.nan)
        results.extend(score_scenario("bangladesh_test", name, expanded, targets, eligible, bundle["family"],
                                      actual_current))
        for scope, selection in (
            ("all", np.ones(n, bool)),
            ("near_1000", grid.co2_ppm.between(900, 1000, inclusive="left").to_numpy()),
            ("slope_change_ge5", features_frame.co2_slope_change_15min.abs().ge(5).to_numpy()),
        ):
            forecast_ready = np.isfinite(expanded[bundle["family"]]).all(axis=1)
            recovered = ~forecast_ready & np.isfinite(expanded["trend_common"]).all(axis=1)
            coverage.append(dict(scenario=name, scope=scope, anchors=int(selection.sum()),
                                 observation_missing=int((selection & ~retained).sum()),
                                 research_available=int((selection & forecast_ready).sum()),
                                 trend_fallback=int((selection & recovered).sum()),
                                 no_forecast=int((selection & ~(forecast_ready | recovered)).sum()),
                                 reactive_only=int((selection & retained & ~forecast_ready & ~recovered & (values >= 1000)).sum())))
    results.extend(simulate(bundle))
    write_csv(output / "stress_coverage.csv", pd.DataFrame(coverage))
    json_write(output / "stress_sources.json", dict(phase3_zip_sha256=digest(ARCHIVE), synthetic_csv="principal/readings.csv",
               trace_used="received observed ppm at exact minute; targets from same contiguous segment",
               masking="seeded 5% or remove positions 35..38 every 96 readings in original segment",
               forecast_family=bundle["family"]))
    return pd.DataFrame(results)
