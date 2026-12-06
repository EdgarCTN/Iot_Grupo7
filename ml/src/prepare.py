"""Normalize and prepare observed CO₂ for future evaluation; no fit or prediction."""
import argparse
import csv
import gzip
import io
import json
import platform
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
import pandas as pd

from acquire import CONFIG, ROOT, digest, verify
from quality import report_quality

HORIZONS = (5, 10, 15, 20)
WINDOWS = (15, 30, 60)
KEY = ["dataset_id", "building_id", "classroom_id", "device_id"]
VALUES = ["co2_ppm", "temperature_c", "humidity_pct"]
STEP = pd.Timedelta(minutes=5)
MAX_GAP = pd.Timedelta(minutes=6)
TOLERANCE = pd.Timedelta(seconds=90)
THRESHOLD = 1000
REARM = 950
VERSION = "aulaco2-real-v1"


def read_csv(path, nested=False):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.reader(stream, strict=True)
        header = next(reader)
        if nested:
            header = next(csv.reader(header, strict=True))
        rows = []
        for outer in reader:
            line = reader.line_num
            if nested and len(outer) != 1:
                raise ValueError(f"{path}:{line}: expected one outer field")
            row = next(csv.reader(outer, strict=True)) if nested else outer
            if len(row) != len(header):
                raise ValueError(f"{path}:{line}: column count differs from header")
            rows.append([line, *row])
    return pd.DataFrame(rows, columns=["source_row", *header])


def parse_time(text, zone=None):
    if zone:
        naive = pd.to_datetime(text, format="%Y-%m-%d %H:%M:%S", errors="coerce")
        return naive.dt.tz_localize(ZoneInfo(zone), ambiguous="NaT", nonexistent="NaT").dt.tz_convert("UTC")
    explicit = text.str.contains(r"(?:Z|[+-]\d{2}:?\d{2})$", case=False, na=False)
    return pd.to_datetime(text.where(explicit), format="ISO8601", utc=True, errors="coerce")


def co2_to_ppm(values, unit="ppm"):
    factors = {"ppm": 1, "ppb": 0.001, "mol/mol": 1_000_000}
    if unit not in factors:
        raise ValueError(f"Unsupported CO₂ unit: {unit}")
    return pd.to_numeric(values, errors="coerce") * factors[unit]


def normalize(raw, dataset, spec, config):
    result = raw[["source_row"]].copy()
    result["source_file"] = spec["name"]
    result["dataset_id"] = dataset
    result["building_id"] = spec["building"]
    result["device_id"] = raw[config["device"]].str.strip()
    result["classroom_id"] = spec.get("classroom", result["device_id"])
    result["source_type"] = "third_party_observed"
    result["timestamp_original"] = raw[config["timestamp"]]
    result["timestamp"] = parse_time(result["timestamp_original"], config.get("timezone"))
    result["co2_ppm"] = co2_to_ppm(raw[config["co2"]], config.get("co2_unit", "ppm"))
    for output, column in (("temperature_c", "temperature"), ("humidity_pct", "humidity")):
        result[output] = pd.to_numeric(raw[config[column]], errors="coerce")
    result["quality_flags"] = ""
    checks = {
        "invalid_timestamp": result.timestamp.isna(),
        "missing_device": result.device_id.eq(""),
        "invalid_co2": ~result.co2_ppm.gt(0) | ~result.co2_ppm.le(1_000_000),
        "co2_below_250": result.co2_ppm.between(1, 249.999),
        "co2_at_or_above_sensor_limit": result.co2_ppm.ge(config["sensor_limit_ppm"]),
        "invalid_temperature": ~result.temperature_c.between(-40, 70),
        "invalid_humidity": ~result.humidity_pct.between(0, 100),
    }
    for flag, mask in checks.items():
        result.loc[mask, "quality_flags"] += flag + ";"
    result["out_of_order"] = result.groupby(KEY).timestamp.diff().lt(pd.Timedelta(0))
    usable = result.loc[~(checks["invalid_timestamp"] | checks["missing_device"] | checks["invalid_co2"])].copy()
    same_time = KEY + ["timestamp"]
    usable["duplicate"] = usable.duplicated(same_time, keep=False)
    conflicts = usable.groupby(same_time)[VALUES].transform("nunique", dropna=False).gt(1).any(axis=1)
    rejected = usable.index[conflicts | usable.duplicated(same_time, keep="first")]
    result.loc[usable.index[usable.duplicate], "quality_flags"] += "duplicate_timestamp;"
    result.loc[usable.index[conflicts], "quality_flags"] += "conflicting_duplicate;"
    result["retained"] = result.index.isin(usable.index.difference(rejected))
    clean = result.loc[result.retained].copy()
    clean.loc[checks["invalid_temperature"], "temperature_c"] = np.nan
    clean.loc[checks["invalid_humidity"], "humidity_pct"] = np.nan
    return result, clean


def get_boundaries(clean, role):
    if role == "external":
        return []
    start = clean.timestamp.min()
    elapsed = clean.timestamp.max() - start
    boundaries = [(start + elapsed * fraction).normalize() for fraction in (.70, .85)]
    if not start < boundaries[0] < boundaries[1] < clean.timestamp.max():
        raise ValueError("Insufficient calendar duration for three chronological partitions")
    return boundaries


def assign_split(timestamps, boundaries):
    if not boundaries:
        return "external"
    first, second = boundaries
    return np.select([timestamps < first, timestamps < second], ["train", "validation"], default="test")


def segment_points(clean, boundaries, offset_seconds):
    clean = clean.sort_values(KEY + ["timestamp"], kind="stable").reset_index(drop=True)
    clean["split"] = assign_split(clean.timestamp, boundaries)
    earlier = clean.groupby(KEY + ["split"]).timestamp.diff()
    clean["segment_id"] = (earlier.isna() | earlier.gt(MAX_GAP)).cumsum()
    offset = pd.Timedelta(seconds=offset_seconds)
    clean["reference_at"] = (clean.timestamp - offset).dt.ceil(STEP) + offset
    on_partition = clean.split.eq(assign_split(clean.reference_at, boundaries))
    grid = clean.loc[on_partition].drop_duplicates(KEY + ["reference_at"], keep="last").copy()
    gap = grid.reference_at.diff().ne(STEP) | grid.segment_id.ne(grid.segment_id.shift())
    grid["grid_segment_id"] = gap.cumsum()
    return clean, grid.reset_index(drop=True)


def episodes(native):
    """Return one record per excursion and map every native high to its episode."""
    records = []
    ids = pd.Series("", index=native.index, dtype="str")
    for segment, series in native.groupby("segment_id", sort=False):
        event = None
        seen_below = False
        for point in series.itertuples():
            if event and point.co2_ppm <= REARM:
                event["rearmed_at"] = point.timestamp
                event = None
            if point.co2_ppm < THRESHOLD:
                seen_below = True
            else:
                if event is None:
                    event = dict(zip(KEY, (getattr(point, k) for k in KEY)))
                    event.update(episode_id=f"{point.dataset_id}:{segment}:{point.source_row}",
                                 split=point.split, first_high=point.timestamp,
                                 first_high_source_row=point.source_row, first_high_source_file=point.source_file,
                                 left_censored=not seen_below, peak_ppm=point.co2_ppm, rearmed_at=None)
                    records.append(event)
                event["peak_ppm"] = max(event["peak_ppm"], point.co2_ppm)
                ids.at[point.Index] = event["episode_id"]
    return pd.DataFrame(records, columns=KEY + [
        "episode_id", "split", "first_high", "first_high_source_row", "first_high_source_file",
        "left_censored", "peak_ppm", "rearmed_at"
    ]), ids


def slope(values):
    time = np.arange(len(values), dtype=float) * 5
    time -= time.mean()
    return np.dot(time, values) / np.dot(time, time)


def features(grid, zone):
    identifiers = KEY + ["reference_at", "split", "grid_segment_id"]
    result = grid[identifiers + ["co2_ppm", "temperature_c", "humidity_pct"]].copy()
    result["sample_age_s"] = (grid.reference_at - grid.timestamp).dt.total_seconds()
    grouped = grid.groupby("grid_segment_id", sort=False)
    for lag in range(1, 13):
        result[f"co2_lag_{lag * 5}min"] = grouped.co2_ppm.shift(lag)
    result["co2_delta_5min"] = grid.co2_ppm - result.co2_lag_5min
    for minutes in WINDOWS:
        size = minutes // 5 + 1
        rolling = grouped.co2_ppm.rolling(size)
        suffix = f"{minutes}min"
        result[f"valid_{suffix}"] = grouped.cumcount().ge(size - 1)
        result[f"aux_complete_{suffix}"] = (
            grid[VALUES[1:]].notna().all(axis=1).groupby(grid.grid_segment_id).rolling(size)
            .sum().droplevel(0).reindex(grid.index).eq(size)
        )
        for name, series in (("mean", rolling.mean()), ("sd", rolling.std(ddof=0)),
                             ("min", rolling.min()), ("max", rolling.max()),
                             ("slope", rolling.apply(slope, raw=True))):
            result[f"co2_{name}_{suffix}"] = series.droplevel(0).reindex(grid.index)
        half = size // 2 + 1
        half_slopes = grouped.co2_ppm.rolling(half).apply(slope, raw=True).droplevel(0).reindex(grid.index)
        previous_half = half_slopes.groupby(grid.grid_segment_id).shift(size - half)
        result[f"co2_slope_change_{suffix}"] = (half_slopes - previous_half).where(result[f"valid_{suffix}"])
    local = grid.reference_at.dt.tz_convert(zone)
    result["local_hour"] = local.dt.hour
    result["local_weekday"] = local.dt.dayofweek
    return result


def labels(grid, native, episode_ids):
    result = grid[KEY + ["reference_at", "split", "grid_segment_id"]].copy()
    groups = grid.groupby("grid_segment_id", sort=False)
    highs = native.loc[native.co2_ppm.ge(THRESHOLD), ["segment_id", "timestamp"]].copy()
    highs["episode_id"] = episode_ids.loc[highs.index]
    following = pd.merge_asof(
        grid[["reference_at", "segment_id"]].assign(row=grid.index).sort_values("reference_at"),
        highs.sort_values("timestamp"), left_on="reference_at", right_on="timestamp",
        by="segment_id", direction="forward", allow_exact_matches=False,
    ).set_index("row").reindex(grid.index)
    last_point = groups.reference_at.transform("max")
    for horizon in HORIZONS:
        suffix = f"{horizon}min"
        steps = horizon // 5
        actual = groups.timestamp.shift(-steps)
        edge = grid.reference_at + steps * STEP
        available = (edge - actual).between(pd.Timedelta(0), TOLERANCE)
        result[f"available_{suffix}"] = available
        result[f"co2_target_{suffix}"] = groups.co2_ppm.shift(-steps).where(available)
        result[f"target_timestamp_{suffix}"] = actual.where(available)
        result[f"target_source_file_{suffix}"] = groups.source_file.shift(-steps).where(available)
        result[f"target_source_row_{suffix}"] = groups.source_row.shift(-steps).where(available).astype("Int64")
        crossing = following.timestamp.le(edge) & following.timestamp.le(last_point)
        active = grid.co2_ppm.ge(THRESHOLD)
        positive = ~active & crossing
        result[f"event_{suffix}"] = np.select(
            [active, positive, available], ["reactive", "positive", "negative"], default="censored"
        )
        result[f"first_crossing_{suffix}"] = following.timestamp.where(positive)
        result[f"episode_id_{suffix}"] = following.episode_id.where(positive)
        result[f"crosses_1000_{suffix}"] = pd.Series(pd.NA, index=grid.index, dtype="boolean")
        result.loc[result[f"event_{suffix}"].eq("negative"), f"crosses_1000_{suffix}"] = False
        result.loc[positive, f"crosses_1000_{suffix}"] = True
    return result


def evaluation_index(grid, features_frame, targets):
    index = targets[KEY + ["reference_at", "split", "grid_segment_id"]].copy()
    index["source_row"] = grid.source_row
    index["source_file"] = grid.source_file
    for minutes in WINDOWS:
        index[f"valid_{minutes}min"] = features_frame[f"valid_{minutes}min"]
        index[f"aux_complete_{minutes}min"] = features_frame[f"aux_complete_{minutes}min"]
    for horizon in HORIZONS:
        suffix = f"{horizon}min"
        index[f"common_regression_{suffix}"] = index.valid_60min & targets[f"available_{suffix}"]
        index[f"common_event_{suffix}"] = index.valid_60min & targets[f"event_{suffix}"].isin(["positive", "negative"])
    index["common_regression_all"] = index[[f"common_regression_{h}min" for h in HORIZONS]].all(axis=1)
    return index


def feature_sets():
    sets = {}
    for minutes in WINDOWS:
        suffix = f"{minutes}min"
        co2 = ["co2_ppm", "co2_delta_5min"] + [f"co2_lag_{lag}min" for lag in range(5, minutes + 1, 5)]
        co2 += [f"co2_{name}_{suffix}" for name in ("mean", "sd", "min", "max", "slope", "slope_change")]
        sets[suffix] = {
            "co2": co2, "co2_temperature_humidity": co2 + ["temperature_c", "humidity_pct"],
            "optional_context": ["sample_age_s", "local_hour", "local_weekday"],
        }
    return sets


def validate(grid, predictor_inputs, targets, index, boundaries):
    if grid.duplicated(KEY + ["reference_at"]).any():
        raise ValueError("Duplicate evaluation key")
    if not grid.timestamp.le(grid.reference_at).all():
        raise ValueError("An input uses a future reading")
    if any(name.startswith(("target_", "co2_target_", "event_", "first_crossing_", "crosses_"))
           for name in predictor_inputs):
        raise ValueError("Label found in inputs")
    for suffix, columns in feature_sets().items():
        if predictor_inputs.loc[index[f"valid_{suffix}"], columns["co2"]].isna().any(axis=None):
            raise ValueError(f"Incomplete feature vector in valid {suffix} window")
    groups = grid.groupby("grid_segment_id", sort=False)
    if not groups.split.nunique().eq(1).all():
        raise ValueError("Segment crosses a split boundary")
    for horizon in HORIZONS:
        suffix = f"{horizon}min"
        selected = targets[f"available_{suffix}"]
        stamp = targets.loc[selected, f"target_timestamp_{suffix}"]
        edge = grid.loc[selected, "reference_at"] + pd.Timedelta(minutes=horizon)
        if not (edge - stamp).between(pd.Timedelta(0), TOLERANCE).all():
            raise ValueError("Target outside tolerance")
        if not grid.loc[selected, "split"].eq(assign_split(stamp, boundaries)).all():
            raise ValueError("Target crosses split boundary")
    common = index.common_regression_all
    history = grid.loc[common, "reference_at"] - pd.Timedelta(minutes=60)
    if not grid.loc[common, "split"].eq(assign_split(history, boundaries)).all():
        raise ValueError("Common history crosses split boundary")


def write_csv(path, frame):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("xb") as stream:
        if path.suffix == ".gz":
            with gzip.GzipFile(fileobj=stream, filename="", mode="wb", mtime=0) as compressed:
                with io.TextIOWrapper(compressed, encoding="utf-8", newline="") as text:
                    frame.to_csv(text, index=False, lineterminator="\n", float_format="%.10g")
        else:
            frame.to_csv(stream, index=False, lineterminator="\n", float_format="%.10g")


def split_summary(targets, index, events):
    entries = []
    for split, block in index.groupby("split", sort=False):
        part = targets.loc[block.index]
        for horizon in HORIZONS:
            suffix = f"{horizon}min"
            labels_h = part[f"event_{suffix}"]
            valid = block.valid_60min
            positive = valid & labels_h.eq("positive")
            early_seconds = ((part.reference_at + pd.Timedelta(minutes=horizon)) -
                             part[f"target_timestamp_{suffix}"]).dt.total_seconds()
            entries.append({
                "split": split, "horizon_min": horizon, "grid_rows": len(block),
                "classrooms": len(block[["building_id", "classroom_id"]].drop_duplicates()),
                "grid_start_utc": block.reference_at.min(), "grid_end_utc": block.reference_at.max(),
                "common_classrooms": len(block.loc[block[f"common_regression_{suffix}"],
                                                     ["building_id", "classroom_id"]].drop_duplicates()),
                "targets_observed": int(part[f"available_{suffix}"].sum()),
                "target_early_median_s": early_seconds.median(),
                "target_early_max_s": early_seconds.max(),
                **{f"windows_{w}min": int((block[f"valid_{w}min"] & part[f"available_{suffix}"]).sum()) for w in WINDOWS},
                "common_all_horizons": int(block.common_regression_all.sum()),
                "auxiliary_common": int((block.aux_complete_60min & block[f"common_regression_{suffix}"]).sum()),
                "positive_anchors": int(positive.sum()), "negative_anchors": int((valid & labels_h.eq("negative")).sum()),
                "censored_anchors": int((valid & labels_h.eq("censored")).sum()),
                "reactive_anchors": int((valid & labels_h.eq("reactive")).sum()),
                "insufficient_history": int((~valid).sum()),
                "evaluable_episodes": part.loc[positive, f"episode_id_{suffix}"].nunique(),
                "observed_episodes": int(events.split.eq(split).sum()),
            })
    return pd.DataFrame(entries)


def process(dataset, config, root, output):
    source = root / dataset
    raw_frames, frames, inventory, schema = [], [], [], {}
    for spec in config["files"]:
        path = source / "raw" / spec["name"]
        inventory.append(dict(spec, sha256=verify(path, spec)))
        if "building" in spec:
            raw = read_csv(path, spec.get("nested_csv", False))
            schema[path.name] = inspect_schema(raw)
            audit, clean = normalize(raw, dataset, spec, config)
            raw_frames.append(audit)
            frames.append(clean)
    audit = pd.concat(raw_frames, ignore_index=True)
    normalized = pd.concat(frames, ignore_index=True)
    boundaries = get_boundaries(normalized, config["role"])
    native, grid = segment_points(normalized, boundaries, config["grid_offset_seconds"])
    events, event_ids = episodes(native)
    predictor_inputs = features(grid, config.get("timezone", "Europe/Madrid"))
    targets = labels(grid, native, event_ids)
    index = evaluation_index(grid, predictor_inputs, targets)
    validate(grid, predictor_inputs, targets, index, boundaries)
    output.mkdir(parents=True, exist_ok=False)
    outputs = {
        "processed/observed.csv.gz": native.drop(columns="reference_at"),
        "processed/grid.csv.gz": grid,
        "processed/features.csv.gz": predictor_inputs,
        "processed/targets.csv.gz": targets,
        "quality/excluded.csv.gz": audit.loc[~audit.retained],
        "splits/evaluation_index.csv.gz": index,
        "splits/episodes.csv": events,
        "splits/summary.csv": split_summary(targets, index, events),
    }
    outputs.update(report_quality(audit, native, grid, config["sensor_limit_ppm"], output))
    for filename, frame in outputs.items():
        write_csv(output / filename, frame)
    for item in inventory:
        if verify(source / "raw" / item["name"], item) != item["sha256"]:
            raise ValueError("Original changed during processing")
    inputs = [CONFIG, Path("ml/configs/PROTOCOL.md"), Path("ml/requirements.txt"), *sorted(Path(__file__).parent.glob("*.py"))]
    manifest = {
        "pipeline": VERSION, "dataset": dataset, "role": config["role"], "doi": config["doi"],
        "version": config["version"], "license": config["license"], "reference": config["reference"],
        "python": platform.python_version(), "pandas": pd.__version__, "numpy": np.__version__,
        "boundaries_utc": [d.isoformat() for d in boundaries], "measured_schema": schema,
        "feature_sets": feature_sets(),
        "raw": inventory, "inputs": {p.name: digest(p) for p in inputs},
        "outputs": {p.relative_to(output).as_posix(): digest(p) for p in sorted(output.rglob("*")) if p.is_file()},
    }
    (output / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n",
                                         encoding="utf-8", newline="\n")
    print(dataset, "raw", len(audit), "normalized", len(native), "grid", len(grid), "episodes", len(events), flush=True)


def inspect_schema(raw):
    schema = {}
    for column in raw:
        values = pd.to_numeric(raw[column], errors="coerce").replace([np.inf, -np.inf], np.nan)
        schema[column] = {
            "missing_raw": int(raw[column].astype("str").str.strip().eq("").sum()),
            "parsed_input": "int" if column == "source_row" else "text",
            "finite_numeric": int(values.count()),
        }
        if values.notna().any():
            schema[column].update(min=float(values.min()), median=float(values.median()), max=float(values.max()))
    return schema


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset")
    parser.add_argument("output", type=Path)
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args()
    configs = json.loads(CONFIG.read_text(encoding="utf-8"))
    process(args.dataset, configs[args.dataset], args.root, args.output)
