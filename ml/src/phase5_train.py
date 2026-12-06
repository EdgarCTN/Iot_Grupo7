"""Develop and seal Phase 5 candidates using only train and validation."""
import argparse
import importlib.metadata
import platform
import time
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingRegressor, RandomForestRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from threadpoolctl import threadpool_limits

from acquire import digest
from phase5_data import (BASELINES, bundle_predictions, config, conventional, design, forecast, json_write,
                         load_partition, predict_matrix, require, source_hashes, subset)
from phase5_metrics import regression, score_alerts
from prepare import HORIZONS, write_csv

SIMPLICITY = ("ridge", "hist_gradient", "xgboost", "random_forest")


def estimator(family, params, seed, threads):
    if family == "ridge":
        return make_pipeline(StandardScaler(), Ridge(**params))
    if family == "random_forest":
        return RandomForestRegressor(**params, n_jobs=threads, random_state=seed)
    if family == "hist_gradient":
        return HistGradientBoostingRegressor(**params, early_stopping=False, random_state=seed)
    if family == "xgboost":
        from xgboost import XGBRegressor
        return XGBRegressor(**params, n_jobs=threads, random_state=seed, tree_method="hist", device="cpu")
    raise ValueError(family)


def fit(spec, data, cfg):
    _, features, labels, _ = data
    x, valid, columns = design(features, spec["window"], spec["suite"])
    models, fits = [], []
    for horizon in HORIZONS:
        target = labels[f"co2_target_{horizon}min"].to_numpy(dtype=float)
        rows = valid & np.isfinite(target)
        model = estimator(spec["family"], spec["params"], cfg["seed"], cfg["threads"])
        start = time.perf_counter()
        model.fit(x[rows], target[rows])
        fits.append(dict(horizon=horizon, train_rows=int(rows.sum()), fit_s=time.perf_counter() - start))
        models.append(model)
    return dict(spec, version=cfg["version"], horizons=list(HORIZONS), models=models, columns=columns), fits


def specifications(family, options, windows):
    return [
        dict(candidate=f"{family}-{w}-co2-{i}", family=family, window=w, suite="co2", option=i, params=options[i])
        for w, i in [*((window, 0) for window in windows), (30, 1)]
    ]


def compare_validation(spec, bundle, fits, validation, baselines, cfg):
    _, features, labels, index = validation
    predictions = bundle_predictions(bundle, features)
    metrics, baseline, full = [], [], []
    for i, h in enumerate(HORIZONS):
        target = labels[f"co2_target_{h}min"]
        common = index[f"common_regression_{h}min"].to_numpy()
        info = regression(target, predictions[:, i], common)
        metrics.append(dict(candidate=spec["candidate"], family=spec["family"], window=spec["window"],
                            suite=spec["suite"], option=spec["option"], seed=cfg["seed"],
                            params=spec["params"], **fits[i], **info))
        comparable = common & np.isfinite(predictions[:, i])
        baseline.append(regression(target, baselines["trend_common"][:, i], comparable)["mae"])
        full.append(info["mae"])
    alert = score_alerts(spec["family"], validation, predictions, 20, cfg)[0]
    summary = dict(spec, mae=float(np.mean(full)), trend_paired_mae=float(np.mean(baseline)),
                   coverage=min(m["coverage"] for m in metrics), detected=alert["detected"],
                   far=alert["far"], precision=alert["precision"], lead=float(alert["lead_median"])
                   if alert["lead_count"] else None, alert_coverage=alert["coverage_evaluable"])
    return summary, metrics, alert


def choose_variant(summaries):
    valid = [s for s in summaries if s["coverage"] >= .99]
    require(valid, "No family configuration with sufficient validation coverage")
    best = min(s["mae"] for s in valid)
    return min((s for s in valid if s["mae"] <= best + 1),
               key=lambda s: (s["suite"] != "co2", s["window"], s["option"], s["candidate"]))


def determine_selection(finalists, comparators, cfg):
    legacy = comparators["trend_original"]
    for item in finalists:
        noninferior = item["detected"] >= legacy["detected"] and item["far"] <= legacy["far"]
        useful = (item["detected"] - legacy["detected"] >= cfg["meaningful_events"] or
                  legacy["far"] - item["far"] >= cfg["meaningful_far"])
        dominated = any(
            c["detected"] >= item["detected"] and c["far"] <= item["far"] and
            (c["detected"] > item["detected"] or c["far"] < item["far"])
            for c in comparators.values()
        )
        checks = dict(noninferior=noninferior, meaningful=useful, not_dominated=not dominated,
                      regression=item["mae"] <= item["trend_paired_mae"],
                      coverage=item["coverage"] >= .99 and item["alert_coverage"] >= .99,
                      latency=item["p95_ms"] <= cfg["latency_budget_ms"],
                      size=item["bytes"] <= cfg["size_budget_bytes"])
        item["selection_checks"] = checks
    eligible = [c for c in finalists if all(c["selection_checks"].values())]
    research = min(finalists, key=lambda s: (s["mae"], SIMPLICITY.index(s["family"])))
    if not eligible:
        return "trend_original", research
    winner = min(eligible, key=lambda c: (-c["detected"], c["far"], -(c["precision"] or 0),
                                         -(c["lead"] or 0), c["mae"], SIMPLICITY.index(c["family"])))
    return winner["family"], winner


def benchmark(bundle, data):
    x, valid, _ = design(data[1], bundle["window"], bundle["suite"])
    ready = x[valid]
    selected = ready[np.linspace(0, len(ready) - 1, 128, dtype=int)]
    predict_matrix(bundle, selected[:1])
    durations = []
    for row in selected:
        start = time.perf_counter()
        predict_matrix(bundle, row.reshape(1, -1))
        durations.append((time.perf_counter() - start) * 1000)
    values = np.quantile(durations, [.5, .95])
    return {"median_ms": float(values[0]), "p95_ms": float(values[1]), "timed_windows": len(durations)}


def interpretation(bundle, validation, output, cfg):
    grid, feature, target, index = validation
    structural = []
    for h, estimator_ in zip(HORIZONS, bundle["models"]):
        if bundle["family"] == "ridge":
            values = estimator_.named_steps["ridge"].coef_
            measure = "coef_standardized_ppm"
        elif hasattr(estimator_, "feature_importances_"):
            values = estimator_.feature_importances_
            measure = "tree_importance_default"
        else:
            continue
        structural.extend(dict(horizon=h, feature=c, measure=measure, value=v) for c, v in zip(bundle["columns"], values))
    if structural:
        write_csv(output / "structural_importance.csv", pd.DataFrame(structural))
    x, valid, columns = design(feature, bundle["window"], bundle["suite"])
    eligible = valid & index.common_regression_20min
    blocks = []
    for _, section in grid.loc[eligible].groupby("grid_segment_id"):
        ids = section.index.to_numpy()
        for offset in range(0, len(ids) - 11, 12):
            block = ids[offset:offset + 12]
            if np.all(np.diff(block) == 1):
                blocks.append(block)
    if not blocks:
        return
    blocks = np.array(blocks)
    order = blocks.ravel()
    inputs = x[order]
    y = target.co2_target_20min.to_numpy()[order]
    model = bundle["models"][-1]
    base = np.abs(np.maximum(0, model.predict(inputs)) - y).mean()
    rng = np.random.default_rng(cfg["seed"])
    records = []
    for index_, column in enumerate(columns):
        deltas = []
        for _ in range(3):
            replaced = inputs.copy()
            shuffled = blocks[rng.permutation(len(blocks))].ravel()
            replaced[:, index_] = x[shuffled, index_]
            deltas.append(np.abs(np.maximum(0, model.predict(replaced)) - y).mean() - base)
        records.append(dict(feature=column, delta_mae_ppm=float(np.mean(deltas)), blocks=len(blocks), rows=len(order)))
    write_csv(output / "permutation_validation.csv", pd.DataFrame(records))


def example(bundle, validation):
    grid, _, _, _ = validation
    n = bundle["window"] // 5 + 1
    _, ready, _ = design(validation[1], bundle["window"], bundle["suite"])
    last = np.flatnonzero(ready)[0]
    window = grid.iloc[last - n + 1:last + 1]
    points = [dict(timestamp=int(r.reference_at.timestamp() * 1000), co2=r.co2_ppm,
                   temperature=r.temperature_c, humidity=r.humidity_pct) for r in window.itertuples()]
    return dict(input=points, now_ms=points[-1]["timestamp"],
                output=forecast(bundle, points, points[-1]["timestamp"]))


def develop(output):
    cfg = config()
    output.mkdir(parents=True, exist_ok=False)
    initial = source_hashes()
    json_write(output / "protocol_lock.json", {"sources": initial, "configuration": cfg})
    data = load_partition("bangladesh", "development", cfg)
    train = subset(data, data[0].split.eq("train"))
    val = subset(data, data[0].split.eq("validation"))
    baselines = conventional(val[0])
    ref_alerts = {name: score_alerts(name, val, baselines.get(name), 20, cfg)[0] for name in BASELINES}
    ref_reg = []
    for name, prediction in baselines.items():
        for i, h in enumerate(HORIZONS):
            ref_reg.append(dict(method=name, horizon=h, **regression(val[2][f"co2_target_{h}min"], prediction[:, i],
                                                                    val[3][f"common_regression_{h}min"].to_numpy())))
    write_csv(output / "validation_baselines.csv", pd.DataFrame(ref_reg))
    finalists, fits, alerts, candidates, failures = [], [], [], [], []
    for family, options in cfg["families"].items():
        completed, bundles = [], {}

        def run(spec):
            print("development:", spec["candidate"], flush=True)
            try:
                bundle, duration = fit(spec, train, cfg)
                summary, records, alert = compare_validation(spec, bundle, duration, val, baselines, cfg)
            except (ImportError, ValueError, RuntimeError, OSError) as exc:
                failures.append(dict(candidate=spec["candidate"], error=str(exc)))
                print(type(exc).__name__, exc, flush=True)
                return
            completed.append(summary)
            bundles[spec["candidate"]] = bundle
            fits.extend(records)
            alerts.append(dict(alert, candidate=spec["candidate"]))

        for spec in specifications(family, options, cfg["windows"]):
            run(spec)
            if failures and failures[-1]["candidate"] == spec["candidate"] and "No module named" in failures[-1]["error"]:
                break
        if not completed or not any(r["coverage"] >= .99 for r in completed):
            continue
        co2 = choose_variant(completed)
        aux = {k: co2[k] for k in ("family", "option", "params", "window")}
        run(dict(aux, suite="aux", candidate=f"{family}-{co2['window']}-aux-{co2['option']}"))
        best = choose_variant(completed)
        candidates.extend(completed)
        bundle = bundles[best["candidate"]]
        path = output / "models" / f"{family}.joblib"
        path.parent.mkdir(exist_ok=True)
        joblib.dump(bundle, path, compress=3)
        finalists.append(dict(best, columns=bundle["columns"], path=path.relative_to(output).as_posix(),
                              sha256=digest(path), bytes=path.stat().st_size, **benchmark(bundle, val)))
    require(finalists, "No fitted finalists")
    selection, research = determine_selection(finalists, ref_alerts, cfg)
    bundle = joblib.load(output / research["path"])
    repeated, repeat_fits = fit({k: research[k] for k in ("candidate", "family", "window", "option", "params", "suite")},
                                train, cfg)
    original_pred = bundle_predictions(bundle, val[1])
    repeated_pred = bundle_predictions(repeated, val[1])
    require(np.allclose(original_pred, repeated_pred, rtol=0, atol=1e-8, equal_nan=True), "Repeat fit differs")
    interpretation(bundle, val, output, cfg)
    json_write(output / "example.json", example(bundle, val))
    write_csv(output / "validation_fits.csv", pd.DataFrame(fits))
    write_csv(output / "validation_alerts.csv", pd.DataFrame(alerts + list(ref_alerts.values())))
    write_csv(output / "validation_candidates.csv", pd.DataFrame(candidates))
    require(initial == source_hashes(), "A sealed source changed during development")
    deps = {}
    for name in ("numpy", "pandas", "scipy", "scikit-learn", "xgboost", "joblib", "threadpoolctl", "matplotlib"):
        try:
            deps[name] = importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError:
            deps[name] = None
    freeze = dict(version=cfg["version"], baseline_commit=cfg["base_commit"], seed=cfg["seed"], python=platform.python_version(),
                  platform=platform.platform(), dependencies=deps, sources=initial, selection=selection, research=research["family"],
                  finalists=finalists, failures=failures, development_rows=len(data[0]), phase4_manifests=cfg["phase4_manifests"],
                  train_rows=len(train[0]), validation_rows=len(val[0]), horizons=list(HORIZONS),
                  reproducibility=dict(candidate=research["candidate"], max_abs_ppm=float(np.nanmax(np.abs(
                      original_pred - repeated_pred))), repeat_fits=repeat_fits),
                  outputs={p.relative_to(output).as_posix(): digest(p) for p in sorted(output.rglob("*")) if p.is_file()})
    json_write(output / "freeze.json", freeze)
    print("sealed", selection, "research", research["family"], "SHA-256", digest(output / "freeze.json"), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    with threadpool_limits(limits=1):
        develop(parser.parse_args().output)
