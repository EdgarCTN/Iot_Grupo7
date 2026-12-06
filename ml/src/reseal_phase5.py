"""Replay the product ETA rounding correction on development; do not refit."""
import argparse
import json
import shutil
from pathlib import Path

import pandas as pd
from threadpoolctl import threadpool_limits

from acquire import digest
from phase5_data import config, json_write, load_partition, require, source_hashes, subset
from phase5_metrics import score_alerts
from phase5_train import determine_selection
from prepare import write_csv


def reseal(previous, output):
    initial_path = previous / "freeze.json"
    old = json.loads(initial_path.read_bytes())
    current = source_hashes()
    changed = [name for name, sha in current.items() if sha != old["sources"].get(name)]
    require(changed == ["ml/src/phase5_metrics.py"], "Only the comparator correction may be resealed")
    require(all(digest(previous / name) == sha for name, sha in old["outputs"].items()), "Original seal mismatch")
    cfg = config()
    data = load_partition("bangladesh", "development", cfg)
    val = subset(data, data[0].split.eq("validation"))
    rounded = score_alerts("trend_original", val, None, 20, cfg)[0]
    alerts = pd.read_csv(previous / "validation_alerts.csv")
    original_row = alerts.method.eq("trend_original") & alerts.candidate.isna()
    before = alerts.loc[original_row].iloc[0]
    for key in ("detected", "false_proposals", "false_emissions", "positive_episodes", "negative_anchors"):
        require(before[key] == rounded[key], f"Development decision changed for {key}")
    for key, value in rounded.items():
        alerts.loc[original_row, key] = value
    refs = alerts.loc[alerts.candidate.isna()].set_index("method").to_dict("index")
    selection, model = determine_selection(old["finalists"], refs, cfg)
    require(selection == old["selection"] and model["family"] == old["research"], "Original selection changed")
    output.mkdir(parents=True, exist_ok=False)
    for name in old["outputs"]:
        if name in ("validation_alerts.csv", "protocol_lock.json"):
            continue
        new = output / name
        new.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(previous / name, new)
    write_csv(output / "validation_alerts.csv", alerts)
    json_write(output / "protocol_lock.json", {"sources": current, "configuration": cfg})
    old["sources"] = current
    old["comparator_correction"] = {
        "parent_freeze_sha256": digest(initial_path), "method": "trend_original",
        "detail": "Apply the unchanged backend rule to ETA rounded to one decimal; validation decisions unchanged.",
        "script_sha256": digest(Path(__file__)), "models_refit": False, "holdouts_used_for_selection": False,
    }
    old["outputs"] = {p.relative_to(output).as_posix(): digest(p) for p in sorted(output.rglob("*")) if p.is_file()}
    json_write(output / "freeze.json", old)
    print("resealed", selection, digest(output / "freeze.json"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("previous", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with threadpool_limits(limits=1):
        reseal(args.previous, args.output)
