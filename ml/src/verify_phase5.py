"""Independently reconcile Phase 5 tables and figures with sealed predictions."""
import argparse
import json
from pathlib import Path
from xml.etree import ElementTree

import joblib
import numpy as np
import pandas as pd
from threadpoolctl import threadpool_limits

from acquire import digest
from phase5_data import forecast, require


def manifest(directory, name):
    document = json.loads((directory / name).read_bytes())
    entries = {p.relative_to(directory).as_posix(): digest(p) for p in directory.rglob("*")
               if p.is_file() and p != directory / name}
    require(entries == document["outputs"], f"Artifact inventory differs: {directory}")
    return document


def reconcile(development, final):
    seal = manifest(development, "freeze.json")
    run = manifest(final, "manifest.json")
    require(run["freeze_sha256"] == digest(development / "freeze.json"), "Frozen selection mismatch")
    require(run["frozen_selection"] == seal["selection"], "Evaluation changed selected family")
    for key, sha in run["source_sha256"].items():
        require(digest(Path(key)) == sha, f"Source mismatch: {key}")
    for key, sha in seal["sources"].items():
        require(digest(Path(key)) == sha, f"Development source mismatch: {key}")
    cohort = pd.read_csv(final / "primary_regression.csv")
    alerted = pd.read_csv(final / "primary_alerts.csv")
    expected_plot = pd.read_csv(final / "figures" / "horizon_source.csv")
    pd.testing.assert_frame_equal(cohort, expected_plot)
    for svg in (final / "figures").glob("*.svg"):
        require(ElementTree.parse(svg).getroot().tag == "{http://www.w3.org/2000/svg}svg", f"Invalid SVG: {svg}")
    for dataset in cohort.dataset.unique():
        individual = pd.read_csv(final / "predictions" / f"{dataset}.csv.gz", low_memory=False)
        episodes = pd.read_csv(final / "alerts" / f"{dataset}_episodes.csv")
        emissions = pd.read_csv(final / "alerts" / f"{dataset}_emissions.csv.gz", low_memory=False)
        key = ["building_id", "classroom_id", "device_id", "reference_at"]
        require(not individual.duplicated(key).any(), "Duplicate individual forecast")
        family = cohort.loc[cohort.dataset.eq(dataset)]
        names = family.method.unique()
        for h, group in family.groupby("horizon"):
            suffix = f"{h}min"
            model_columns = [f"{m}_{suffix}" for m in names]
            y = f"co2_target_{suffix}"
            keep = individual[f"common_regression_{suffix}"] & individual[model_columns].notna().all(axis=1)
            for row in group.itertuples():
                error = individual.loc[keep, f"{row.method}_{suffix}"] - individual.loc[keep, y]
                require(len(error) == row.predicted == row.eligible, "Regression count mismatch")
                np.testing.assert_allclose([np.abs(error).mean(), np.sqrt(np.square(error).mean()), error.mean()],
                                           [row.mae, row.rmse, row.bias], rtol=0, atol=1e-5)
        for row in alerted.loc[alerted.dataset.eq(dataset)].itertuples():
            positive = episodes.loc[episodes.method.eq(row.method) & episodes.horizon.eq(20)]
            emit = emissions.loc[emissions.method.eq(row.method) & emissions.horizon.eq(20) & emissions.eligible]
            require(positive.episode_id.is_unique and len(positive) == row.positive_episodes and
                    positive.detected.sum() == row.detected, "Episode count mismatch")
            require((emit.emitted & emit.event.eq("negative")).sum() == row.false_emissions, "False emissions mismatch")
            require(individual.common_event_20min.where(individual.event_20min.eq("negative"), False).sum() ==
                    row.negative_anchors, "Negative denominator mismatch")
        print(dataset, len(individual), "individual rows; metrics, episodes and emissions reconciled")
    example = json.loads((development / "example.json").read_bytes())
    research = next(item for item in seal["finalists"] if item["family"] == seal["research"])
    bundle = joblib.load(development / research["path"])
    response = forecast(bundle, example["input"], example["now_ms"])
    require(response["available"] and response["reference_at"] == example["output"]["reference_at"] and
            [p["horizon_min"] for p in response["concentrations"]] == seal["horizons"], "Example contract mismatch")
    np.testing.assert_allclose([p["co2_ppm"] for p in response["concentrations"]],
                               [p["co2_ppm"] for p in example["output"]["concentrations"]], rtol=0, atol=1e-8)
    print(len(seal["outputs"]), "frozen artifacts;", len(run["outputs"]), "final artifacts verified")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("development", type=Path)
    parser.add_argument("final", type=Path)
    args = parser.parse_args()
    with threadpool_limits(limits=1):
        reconcile(args.development, args.final)
