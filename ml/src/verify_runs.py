"""Verify original files, output manifests, and observable causal invariants."""
import argparse
import json
from pathlib import Path

import pandas as pd

from acquire import ROOT, digest, verify
from prepare import HORIZONS, KEY, STEP, TOLERANCE, WINDOWS

ID = KEY + ["reference_at", "split", "grid_segment_id"]


def require(condition, message):
    if not condition:
        raise ValueError(message)


def read(directory, filename, dates=()):
    frame = pd.read_csv(directory / filename, dtype={"device_id": "str"}, low_memory=False)
    for column in dates:
        frame[column] = pd.to_datetime(frame[column], utc=True, format="mixed")
    return frame


def reconcile(directory, root):
    manifest = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))
    for item in manifest["raw"]:
        path = root / manifest["dataset"] / "raw" / item["name"]
        require(verify(path, item) == item["sha256"], path)
    actual = {p.relative_to(directory).as_posix(): digest(p) for p in directory.rglob("*")
              if p.is_file() and p != directory / "manifest.json"}
    require(actual == manifest["outputs"], f"Output hashes differ in {directory}")
    grid = read(directory, "processed/grid.csv.gz", ("reference_at", "timestamp"))
    features = read(directory, "processed/features.csv.gz", ("reference_at",))
    dates = ["reference_at"] + [f"target_timestamp_{h}min" for h in HORIZONS]
    targets = read(directory, "processed/targets.csv.gz", dates)
    index = read(directory, "splits/evaluation_index.csv.gz", ("reference_at",))
    obs = read(directory, "processed/observed.csv.gz", ("timestamp",))
    require(all(grid[ID].equals(frame[ID]) for frame in (features, targets, index)), "Output grid keys differ")
    require(grid.reference_at.ge(grid.timestamp).all(), "Input after reference")
    require(not obs.duplicated(["source_file", "source_row"]).any(), "Repeated original observation")
    require(not grid.duplicated(KEY + ["reference_at"]).any(), "Repeated reference")
    grouped = grid.groupby("grid_segment_id")
    difference = grouped.reference_at.diff()
    require(difference.dropna().eq(STEP).all() and grouped.split.nunique().eq(1).all(), "Invalid segment")
    for window in WINDOWS:
        requires = grouped.cumcount().ge(window // 5)
        require(requires.equals(index[f"valid_{window}min"]), f"Incomplete {window} min window")
    originals = obs.set_index(["source_file", "source_row"])[KEY + ["timestamp", "co2_ppm", "split", "segment_id"]]
    source_rows = originals.reindex(pd.MultiIndex.from_frame(grid[["source_file", "source_row"]]))
    same = source_rows.reset_index(drop=True).eq(grid[source_rows.columns]).all(axis=None)
    require(same, "A grid point does not match its observation")
    for h in HORIZONS:
        suffix = f"{h}min"
        selected = targets[f"available_{suffix}"]
        pair = targets.loc[selected, [f"target_source_file_{suffix}", f"target_source_row_{suffix}"]]
        found = originals.reindex(pd.MultiIndex.from_frame(pair)).reset_index(drop=True)
        expected = grid.loc[selected, KEY + ["split", "segment_id"]].reset_index(drop=True)
        require(found[expected.columns].equals(expected), f"Provenance or split mismatch at {h} min")
        require(found.co2_ppm.eq(targets.loc[selected, f"co2_target_{suffix}"].to_numpy()).all(),
                f"Nonobserved target at {h} min")
        stamp = targets.loc[selected, f"target_timestamp_{suffix}"]
        require(found.timestamp.eq(stamp.array).all(), f"Timestamp mismatch at {h} min")
        require(((grid.loc[selected, "reference_at"] + pd.Timedelta(minutes=h)) - stamp)
                .between(pd.Timedelta(0), TOLERANCE).all(), f"Target outside tolerance at {h} min")
        require((selected & index.valid_60min).equals(index[f"common_regression_{suffix}"]), "Wrong denominator")
    if manifest["role"] == "external":
        require(set(grid.split) == {"external"}, "External data in development split")
    else:
        for first, second in [("train", "validation"), ("validation", "test")]:
            require(grid.loc[grid.split.eq(first), "reference_at"].max() <
                    grid.loc[grid.split.eq(second), "reference_at"].min(), "Temporal overlap")
    return manifest


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("runs", nargs="+", type=Path)
    parser.add_argument("--root", type=Path, default=ROOT)
    args = parser.parse_args()
    manifests = [reconcile(path, args.root) for path in args.runs]
    baseline = manifests[0]
    require(all(m == baseline for m in manifests), "Runs differ")
    require(all(digest(path / "manifest.json") == digest(args.runs[0] / "manifest.json")
                for path in args.runs), "Manifest bytes differ")
    print(f"{baseline['dataset']}: {len(manifests)} verified runs, "
          f"{len(baseline['outputs'])} output hashes; manifest {digest(args.runs[0] / 'manifest.json')}")
