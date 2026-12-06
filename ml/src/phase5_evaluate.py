"""Run the reserved evaluations using sealed estimators; never call fit."""
import argparse
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from threadpoolctl import threadpool_limits

from acquire import digest
from phase5_data import (BASELINES, bundle_predictions, config, conventional, design, json_write, load_partition,
                         require, source_hashes)
from phase5_metrics import paired_blocks, regression, score_alerts, week
from phase5_reporting import figures
from phase5_stress import robustness
from prepare import HORIZONS, KEY, write_csv

BASELINE_PAIRS = ("persistence", "trend_common")


def load_frozen(development):
    freeze_path = development / "freeze.json"
    freeze = json.loads(freeze_path.read_bytes())
    require(freeze["sources"] == source_hashes(), "Sealed development inputs changed")
    for entry, sha in freeze["outputs"].items():
        require(digest(development / entry) == sha, f"Frozen evidence changed: {entry}")
    bundles = {}
    for item in freeze["finalists"]:
        path = development / item["path"]
        require(digest(path) == item["sha256"], f"Invalid model: {path}")
        bundle = joblib.load(path)  # Only local artifacts produced by phase5_train and validated above.
        require(bundle["candidate"] == item["candidate"] and bundle["columns"] == item["columns"],
                "Serialized model differs from the frozen schema")
        bundles[item["family"]] = bundle
    return freeze, bundles


def regression_tables(data, predictions, dataset, cfg):
    grid, feature, labels, index = data
    partitions = grid[["building_id", "classroom_id"]]
    groups = [(("dataset", "all"), np.ones(len(grid), bool))]
    for (b, c), portion in partitions.groupby(["building_id", "classroom_id"]):
        groups.append((("classroom", f"{b}/{c}"), grid.index.isin(portion.index)))
    for b, portion in grid.groupby("building_id"):
        groups.append((("building", b), grid.index.isin(portion.index)))
    for low, high, label in [(0, 800, "<800"), (800, 900, "800–899"), (900, 1000, "900–999"), (1000, np.inf, ">=1000")]:
        groups.append((("current_co2", label), grid.co2_ppm.between(low, high, inclusive="left").to_numpy()))
    change = feature.co2_slope_change_15min.abs().ge(5).to_numpy()
    groups.append((("dynamics", "slope_change_ge5"), change))
    out, paired = [], []
    for i, h in enumerate(HORIZONS):
        y = labels[f"co2_target_{h}min"].to_numpy(dtype=float)
        common = index[f"common_regression_{h}min"].to_numpy()
        valid_all = np.logical_and.reduce([np.isfinite(p[:, i]) for p in predictions.values()])
        for name, p in predictions.items():
            for (scope, group), mask in groups:
                for cohort, eligible in (("shared", common & valid_all), ("phase4_common", common),
                                         ("own_with_target", np.isfinite(y))):
                    result = regression(y, p[:, i], eligible & mask)
                    out.append(dict(dataset=dataset, method=name, horizon=h, scope=scope, group=group,
                                    cohort=cohort, **result))
            if name in BASELINE_PAIRS:
                continue
            for reference in BASELINE_PAIRS:
                use = common & valid_all
                e1, e2 = p[use, i] - y[use], predictions[reference][use, i] - y[use]
                blocks = grid.loc[use, KEY[1:3]].copy()
                blocks["week"] = week(grid.loc[use, "reference_at"])
                for metric, errors in (("mae", (abs(e1), abs(e2))), ("rmse", (e1 ** 2, e2 ** 2))):
                    paired.append(dict(dataset=dataset, method=name, reference=reference, horizon=h, metric=metric,
                                       **paired_blocks(blocks, errors, cfg, metric == "rmse")))
    return pd.DataFrame(out), paired


def available_reference(method, bundles, features, grid):
    if method in bundles:
        bundle = bundles[method]
        return design(features, bundle["window"], bundle["suite"])[1]
    if method in ("trend_original", "trend_common"):
        return grid.groupby("grid_segment_id").cumcount().ge(2).to_numpy()
    return np.ones(len(grid), bool)


def details_alerts(data, predictions, bundles, dataset, cfg):
    summary, episodes, genuine_alerts, uncertainties, byroom = [], [], [], [], []
    cache = {}
    grid, features, _, _ = data
    for h in HORIZONS:
        for method in (*BASELINES, *bundles):
            prediction = predictions.get(method)
            stats, rows, scored = score_alerts(method, data, prediction, h, cfg)
            summary.append(dict(dataset=dataset, **stats))
            own = available_reference(method, bundles, features, grid)
            summary.append(dict(dataset=dataset, **score_alerts(method, data, prediction, h, cfg, own)[0]))
            e = scored.assign(dataset=dataset, horizon=h, method=method)
            episodes.append(e)
            keep = rows.emitted | rows.reactive_emitted
            genuine_alerts.append(rows.loc[keep].assign(dataset=dataset, horizon=h, method=method))
            cache[method] = (rows, scored)
            if h == 20:
                for (b, c), area in rows.loc[rows.eligible].groupby(["building_id", "classroom_id"]):
                    referents = scored.loc[(scored.building_id == b) & (scored.classroom_id == c)]
                    negative = area.event.eq("negative")
                    byroom.append(dict(dataset=dataset, building_id=b, classroom_id=c, method=method, horizon=h,
                                       episodes=len(referents), detected=int(referents.detected.sum()),
                                       negative=int(negative.sum()), false_proposals=int((negative & area.proposal).sum()),
                                       false_emissions=int((negative & area.emitted).sum()), censored=int(area.event.eq("censored").sum())))
        for method in bundles:
            for reference in ("trend_original", "trend_common", "fixed800"):
                rows, ep = cache[method]
                reference_rows, reference_ep = cache[reference]
                aligned = reference_ep.set_index("episode_id").reindex(ep.episode_id)
                require(aligned.detected.notna().all(), "Different positive episode cohort")
                episode_groups = ep[KEY[1:3]].copy()
                episode_groups["week"] = week(ep.crossing)
                use = rows.eligible & rows.event.eq("negative")
                negative_groups = rows.loc[use, KEY[1:3]].copy()
                negative_groups["week"] = week(rows.loc[use, "reference_at"])
                for metric, groups, paired in (
                    ("episode_recall", episode_groups, (ep.detected.astype(float), aligned.detected.to_numpy(float))),
                    ("far", negative_groups, (rows.loc[use, "proposal"].astype(float),
                                               reference_rows.loc[use, "proposal"].astype(float))),
                ):
                    uncertainties.append(dict(dataset=dataset, method=method, reference=reference, horizon=h, metric=metric,
                                              **paired_blocks(groups, paired, cfg)))
    return (pd.DataFrame(summary), pd.concat(episodes, ignore_index=True),
            pd.concat(genuine_alerts, ignore_index=True), uncertainties, pd.DataFrame(byroom))


def individual_artifact(data, predictions):
    grid, _, target, index = data
    out = grid[KEY + ["reference_at", "timestamp", "source_file", "source_row", "co2_ppm", "grid_segment_id"]].copy()
    for i, h in enumerate(HORIZONS):
        for field in (f"co2_target_{h}min", f"target_timestamp_{h}min", f"event_{h}min", f"episode_id_{h}min"):
            out[field] = target[field]
        for field in (f"common_regression_{h}min", f"common_event_{h}min"):
            out[field] = index[field]
        for method, forecast in predictions.items():
            out[f"{method}_{h}min"] = forecast[:, i]
    return out


def evaluate(development, output):
    cfg = config()
    freeze, bundles = load_frozen(development)
    output.mkdir(parents=True, exist_ok=False)
    scripts = {p.as_posix(): digest(p) for p in sorted(Path("ml/src").glob("phase5*.py"))}
    frozen = digest(development / "freeze.json")
    json_write(output / "evaluation_lock.json", dict(freeze_sha256=frozen, scripts=scripts, phase4=freeze["phase4_manifests"]))
    collected_reg, collected_alert, uncertainty, stress_results = [], [], [], []
    figure_data = {}
    for dataset in ("bangladesh", "castellon"):
        data = load_partition(dataset, "holdout", cfg)
        predictions = conventional(data[0])
        predictions.update({k: bundle_predictions(model, data[1]) for k, model in bundles.items()})
        reg, paired = regression_tables(data, predictions, dataset, cfg)
        table, events, alerts, uncertainty_alert, byroom = details_alerts(data, predictions, bundles, dataset, cfg)
        individuals = individual_artifact(data, predictions)
        write_csv(output / "predictions" / f"{dataset}.csv.gz", individuals)
        write_csv(output / "alerts" / f"{dataset}_episodes.csv", events)
        write_csv(output / "alerts" / f"{dataset}_emissions.csv.gz", alerts)
        write_csv(output / "alerts" / f"{dataset}_classrooms.csv", byroom)
        collected_reg.append(reg)
        collected_alert.append(table)
        uncertainty.extend(paired + uncertainty_alert)
        primary = freeze["research"]
        figure_data[dataset] = (individuals, events.loc[events.method.eq(primary)], alerts.loc[alerts.method.eq(primary)])
        if dataset == "bangladesh":
            stress_results.append(robustness(data, bundles[primary], cfg, output))
        print("evaluated", dataset, len(data[0]), "grid anchors", flush=True)
    reg = pd.concat(collected_reg, ignore_index=True)
    alert = pd.concat(collected_alert, ignore_index=True)
    paired = pd.DataFrame(uncertainty)
    write_csv(output / "regression.csv", reg)
    write_csv(output / "alerts.csv", alert)
    write_csv(output / "uncertainty.csv", paired)
    write_csv(output / "robustness.csv", pd.concat(stress_results, ignore_index=True))
    write_csv(output / "primary_regression.csv", reg.loc[reg.scope.eq("dataset") & reg.cohort.eq("shared")])
    write_csv(output / "primary_alerts.csv", alert.loc[alert.opportunity_scope.eq("common60") & alert.horizon.eq(20)])
    fits = pd.read_csv(development / "validation_fits.csv")
    fit_totals = fits.groupby("candidate").fit_s.sum()
    efficiency = pd.DataFrame({k: item[k] for k in ("candidate", "family", "window", "suite", "median_ms", "p95_ms",
                                                  "timed_windows", "bytes")} for item in freeze["finalists"])
    efficiency["fit_total_s"] = efficiency.candidate.map(fit_totals)
    write_csv(output / "efficiency.csv", efficiency)
    figures(output, figure_data, reg, paired, freeze["research"])
    require(digest(development / "freeze.json") == frozen, "Frozen selection changed during evaluation")
    require(all(digest(Path(p)) == sha for p, sha in scripts.items()), "Evaluation sources changed")
    json_write(output / "manifest.json", dict(version=cfg["version"], frozen_selection=freeze["selection"],
               research_candidate=freeze["research"], freeze_sha256=frozen, source_sha256=scripts,
               outputs={p.relative_to(output).as_posix(): digest(p) for p in sorted(output.rglob("*")) if p.is_file()}))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("development", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with threadpool_limits(limits=1):
        evaluate(args.development, args.output)
