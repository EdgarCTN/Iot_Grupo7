"""Read frozen Phase 4 inputs and expose a portable offline prediction contract."""
import json
from pathlib import Path

import numpy as np
import pandas as pd

from acquire import ROOT, digest
from prepare import HORIZONS, KEY, feature_sets, slope

CONFIG = Path("ml/configs/phase5.json")
PROTOCOL = Path("ml/configs/PHASE5_PROTOCOL.md")
RUNS = Path("data/evaluation/ml/runs")
INDEX = KEY + ["reference_at", "split", "grid_segment_id"]
BASELINES = ("persistence", "trend_common", "trend_original", "fixed800", "fixed1000")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def json_write(path, obj):
    path.write_text(json.dumps(obj, indent=2, ensure_ascii=False, allow_nan=False) + "\n",
                    encoding="utf-8", newline="\n")


def config():
    return json.loads(CONFIG.read_bytes())


def source_hashes():
    paths = [CONFIG, PROTOCOL, Path("ml/requirements-phase5.txt"), Path("ml/requirements.txt"),
             Path("ml/src/prepare.py"), Path("src/core/trend.js"), Path("src/core/status.js"),
             Path("src/core/forecast.js"), *(Path("ml/src") / (n + ".py")
                                           for n in ("phase5_data", "phase5_metrics", "phase5_train"))]
    return {p.as_posix(): digest(p) for p in paths}


def load_partition(name, stage, cfg, root=ROOT):
    directory = root / name / "phase4-a"
    manifest_path = directory / "manifest.json"
    require(digest(manifest_path) == cfg["phase4_manifests"][name], f"Unexpected Phase 4 manifest: {name}")
    manifest = json.loads(manifest_path.read_bytes())
    developing = stage == "development"
    require(not developing or name == "bangladesh", "External data forbidden during development")
    limit = cfg["development_rows"] if developing else None
    relevant = ("train", "validation") if developing else ("test",) if name == "bangladesh" else ("external",)
    frames = []
    for entry in ("processed/grid.csv.gz", "processed/features.csv.gz", "processed/targets.csv.gz",
                  "splits/evaluation_index.csv.gz"):
        path = directory / entry
        require(digest(path) == manifest["outputs"][entry], f"Invalid Phase 4 artifact: {path}")
        frame = pd.read_csv(path, nrows=limit, low_memory=False, dtype={"device_id": str})
        frame = frame.loc[frame.split.isin(relevant)].reset_index(drop=True)
        frame["reference_at"] = pd.to_datetime(frame.reference_at, utc=True, format="mixed")
        frames.append(frame)
    grid, features, labels, index = frames
    require(len(grid) and set(grid.split) == set(relevant), f"Unexpected split in {name}")
    require(all(grid[INDEX].equals(other[INDEX]) for other in frames[1:]), "Phase 4 key mismatch")
    require(not grid.duplicated(KEY + ["reference_at"]).any(), "Duplicate predictor anchor")
    require(not features.columns.str.startswith(("target_", "co2_target_", "event_", "first_crossing_")).any(),
            "Future column in feature input")
    require(all(set(columns).issubset(features.columns) for sets in manifest["feature_sets"].values()
                for columns in sets.values()), "Phase 4 feature contract mismatch")
    grid["timestamp"] = pd.to_datetime(grid.timestamp, utc=True, format="mixed")
    require(grid.timestamp.le(grid.reference_at).all(), "Feature after reference")
    grouped = grid.groupby("grid_segment_id")
    require(grouped.split.nunique().eq(1).all() and grouped.reference_at.diff().dropna().eq(pd.Timedelta(minutes=5)).all(),
            "Window crosses partition or gap")
    if name == "bangladesh":
        lo, hi = pd.to_datetime(manifest["boundaries_utc"], utc=True)
        assigned = np.select([grid.reference_at.lt(lo), grid.reference_at.lt(hi)], ["train", "validation"], "test")
        require(np.array_equal(assigned, grid.split), "Partition boundaries changed")
        if developing:
            require(len(grid) == limit and grid.reference_at.max() < hi, "Unexpected development extent")
    for h in HORIZONS:
        stamp = f"target_timestamp_{h}min"
        found = f"first_crossing_{h}min"
        for c in (stamp, found):
            labels[c] = pd.to_datetime(labels[c], utc=True, format="mixed")
        selected = labels[f"available_{h}min"]
        lookup = grouped.timestamp.shift(-h // 5)
        require(labels.loc[selected, stamp].equals(lookup.loc[selected]), "Future target crosses split or segment")
        target = labels.loc[selected, f"co2_target_{h}min"]
        require(target.eq(grouped.co2_ppm.shift(-h // 5).loc[selected]).all(), "Target differs from source")
        expected = grid.reference_at + pd.Timedelta(minutes=h)
        require((expected[selected] - lookup[selected]).between(pd.Timedelta(0), pd.Timedelta(seconds=90)).all(),
                "Unexpected target tolerance")
    require(index.valid_60min.eq(grouped.cumcount().ge(12)).all(), "Unexpected history")
    return grid, features, labels, index


def subset(data, where):
    return tuple(frame.loc[where].reset_index(drop=True) for frame in data)


def eligibility(frame, window, suite):
    suffix = f"{window}min"
    return frame[f"valid_{suffix}"].to_numpy(dtype=bool) & (
        frame[f"aux_complete_{suffix}"].to_numpy(dtype=bool) if suite == "aux" else True
    )


def design(frame, window, suite):
    lists = feature_sets()[f"{window}min"]
    columns = lists["co2_temperature_humidity" if suite == "aux" else "co2"]
    x = frame[columns].to_numpy(dtype=float)
    valid = eligibility(frame, window, suite) & np.isfinite(x).all(axis=1)
    return x, valid, columns


def rolling_trend(grid):
    g = grid.groupby("grid_segment_id", sort=False)
    y = np.column_stack((g.co2_ppm.shift(2), g.co2_ppm.shift(1), grid.co2_ppm))
    reference = g.timestamp.shift(2)
    x = np.column_stack((np.zeros(len(grid)), (g.timestamp.shift(1) - reference).dt.total_seconds() / 60,
                         (grid.timestamp - reference).dt.total_seconds() / 60))
    dx = x - np.mean(x, axis=1, keepdims=True)
    return (dx * (y - y.mean(axis=1, keepdims=True))).sum(axis=1) / np.square(dx).sum(axis=1)


def conventional(grid):
    current = grid.co2_ppm.to_numpy(dtype=float)
    trend = rolling_trend(grid)
    persistence = np.repeat(current[:, None], 4, axis=1)
    linear = np.maximum(0, current[:, None] + trend[:, None] * HORIZONS)
    return {"persistence": persistence, "trend_common": linear}


def window_features(points, window, suite):
    """Create a feature vector for the offline model from 5-min grid points in UTC ms."""
    n = window // 5 + 1
    require(len(points) >= n, "insufficient_window")
    tail = points[-n:]
    t = np.array([row["timestamp"] for row in tail], dtype=float)
    x = np.array([row["co2"] for row in tail], dtype=float)
    require(np.isfinite(t).all() and np.all(np.diff(t) == 300_000), "invalid_cadence")
    require(np.isfinite(x).all() and np.all(x > 0), "invalid_co2")
    half = n // 2 + 1
    feature = [x[-1], x[-1] - x[-2], *x[-2::-1], x.mean(), x.std(), x.min(), x.max(),
               slope(x), slope(x[-half:]) - slope(x[:half])]
    if suite == "aux":
        values = np.array([[row.get("temperature", np.nan), row.get("humidity", np.nan)] for row in tail], dtype=float)
        require(np.isfinite(values).all() and np.all((values[:, 0] >= -40) & (values[:, 0] <= 70)) and
                np.all((values[:, 1] >= 0) & (values[:, 1] <= 100)), "missing_auxiliary")
        feature.extend(values[-1])
    return t[-1], np.array(feature, dtype=float)


def bundle_predictions(bundle, frame):
    x, valid, names = design(frame, bundle["window"], bundle["suite"])
    require(names == bundle["columns"] and bundle["horizons"] == list(HORIZONS), "Bundle schema mismatch")
    output = np.full((len(frame), len(HORIZONS)), np.nan)
    if valid.any():
        output[valid] = predict_matrix(bundle, x[valid])
    return output


def predict_matrix(bundle, x):
    return np.maximum(0, np.column_stack([estimator.predict(x) for estimator in bundle["models"]]))


def forecast(bundle, points, now_ms):
    """Offline exemplar. A future product integration may call equivalent logic."""
    try:
        t, features = window_features(points, bundle["window"], bundle["suite"])
        require(np.isfinite(now_ms) and t <= now_ms < t + 300_000, "expired_or_future_window")
        result = predict_matrix(bundle, features.reshape(1, -1))[0]
        require(np.isfinite(result).all(), "invalid_prediction")
        return dict(method=bundle["family"], version=bundle["version"], available=True,
                    reference_at=int(t), valid_until=int(t) + 300_000,
                    concentrations=[dict(horizon_min=h, co2_ppm=float(v)) for h, v in zip(HORIZONS, result)])
    except (ValueError, TypeError, KeyError, IndexError) as exc:
        return dict(available=False, reason=str(exc), concentrations=[])
