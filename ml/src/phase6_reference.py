"""Generate a small Python oracle for JS, without fitting or scoring a model."""
import argparse
import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from threadpoolctl import threadpool_limits

from acquire import digest
from phase5_data import config, forecast, window_features
from phase5_metrics import first_crossing

PACKAGE = Path("data/evaluation/evidence/ml-v1/model")


def fixture(destination):
    manifest = json.loads((PACKAGE / "manifest.json").read_bytes())
    model = PACKAGE / "ridge.joblib"
    assert digest(model) == manifest["outputs"][model.name]
    bundle = joblib.load(model)
    cases = []
    inputs = {}

    def add(name, points, now, provenance=None):
        result = forecast(bundle, points, now)
        item = dict(name=name, window=points, now=now, output=result)
        if provenance:
            item["provenance"] = provenance
        if result["available"]:
            _, x = window_features(points, 15, "co2")
            item["features"] = x.tolist()
            item["scaled"] = [est.named_steps["standardscaler"].transform([x])[0].tolist() for est in bundle["models"]]
            current = points[-1]["co2"]
            ppm = [p["co2_ppm"] for p in result["concentrations"]]
            eta, horizon = first_crossing(np.array([current], dtype=float), np.array([ppm], dtype=float))
            item["crossing"] = (dict(type="reactive", eta_min=0) if current >= 1000 else
                                dict(type="preventive", horizon_min=int(horizon[0]), eta_min=float(eta[0]))
                                if np.isfinite(eta[0]) else None)
        cases.append(item)

    for name in ("bangladesh", "castellon"):
        directory = Path("data/evaluation/external") / name / "phase4-a"
        assert digest(directory / "manifest.json") == config()["phase4_manifests"][name]
        meta = json.loads((directory / "manifest.json").read_bytes())
        relative = "processed/grid.csv.gz"
        path = directory / relative
        inputs[name] = digest(path)
        assert inputs[name] == meta["outputs"][relative]
        grid = pd.read_csv(path, usecols=["grid_segment_id", "co2_ppm", "reference_at", "source_row", "source_file", "split"])
        grid = grid.loc[grid.split.isin(["test", "external"])].reset_index(drop=True)
        grid["reference_at"] = pd.to_datetime(grid.reference_at, utc=True, format="mixed")
        valid = grid.groupby("grid_segment_id").cumcount().ge(3)
        positions = {int((grid.loc[valid, "co2_ppm"] - level).abs().idxmin())
                     for level in (450, 800, 970, 1000, 1400)}
        rate = grid.groupby("grid_segment_id").co2_ppm.diff(3)
        positions.update([rate.loc[valid].idxmin(), rate.loc[valid].idxmax()])
        for i in sorted(positions):
            tail = grid.iloc[i - 3:i + 1]
            points = [dict(timestamp=int(row.reference_at.timestamp() * 1000), co2=row.co2_ppm)
                      for row in tail.itertuples()]
            add(f"{name}-{i}", points, points[-1]["timestamp"],
                dict(dataset=name, source_file=tail.source_file.iloc[-1], source_rows=tail.source_row.tolist()))

    anchor = 1_700_000_000_000

    def points(values):
        return [dict(timestamp=anchor + i * 300_000, co2=value) for i, value in enumerate(values)]

    for name, values in (("stable", [900] * 4), ("increasing", [640, 720, 840, 960]), ("threshold", [1000] * 4),
                         ("clipping", [5000, 3500, 10, 1]), ("uneven", [810, 815, 975, 960])):
        window = points(values)
        add(name, window, window[-1]["timestamp"] + 299_999)
    window = points([800, 850, 900, 950])
    add("short", window[:3], window[2]["timestamp"])
    add("gap", [*window[:3], dict(window[-1], timestamp=window[-1]["timestamp"] + 1)], window[-1]["timestamp"] + 1)
    add("duplicate", [*window[:3], dict(window[-1], timestamp=window[-2]["timestamp"])], window[-2]["timestamp"])
    add("invalid_co2", points([800, 850, 900, 0]), window[-1]["timestamp"])
    add("expired", window, window[-1]["timestamp"] + 300_000)
    add("future", window, window[-1]["timestamp"] - 1)
    contents = dict(model_sha256=digest(model), parameter_sha256=manifest["outputs"]["ridge_parameters.json"],
                    inputs=inputs, tolerance_ppm=1e-8, cases=cases)
    with destination.open("x", encoding="utf-8", newline="\n") as stream:
        json.dump(contents, stream, indent=2, allow_nan=False)
        stream.write("\n")
    print(len(cases), "reference cases")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    with threadpool_limits(limits=1):
        fixture(parser.parse_args().output)
