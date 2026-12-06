"""Reconcile advanced campaign summaries with individual CSVs (stdlib only)."""
import csv
import json
import math
import sys
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path


def rows(root, filename):
    with (root / filename).open(encoding="utf-8", newline="") as stream:
        yield from csv.DictReader(stream)


def verify(directory):
    manifest = json.loads((directory / "manifest.json").read_bytes())
    for name, digest in manifest["sources"].items():
        assert sha256(Path(name).read_bytes()).hexdigest() == digest, name
    sessions = {r["session_id"]: r for r in rows(directory, "sessions.csv")}
    assert len(sessions) == manifest["sessions"]
    counts = Counter()
    paired = {}
    for r in rows(directory, "readings.csv"):
        sid = r["session_id"]
        preset, sigma, _, replica = sid.split("/")
        minute = r.get("t", "")
        latent = float(r.get("latent", r.get("latent_ppm")))
        innovation = (float(r["ppm"]) - latent) / int(sigma)
        key = preset, replica, minute
        if key in paired:
            previous_latent, previous_innovation = paired[key]
            assert latent == previous_latent and math.isclose(innovation, previous_innovation, abs_tol=1e-10), sid
        else:
            paired[key] = latent, innovation
        counts[sid] += 1
    assert set(counts) == set(sessions) and set(counts.values()) == {31}
    assert sum(counts.values()) == manifest["readings"]
    grouped = defaultdict(Counter)
    for row in rows(directory, "episodes.csv"):
        s = sessions[row["session_id"]]
        key = s["preset"], s["sigma"], s["transport"], row["method"]
        tally = grouped[key]
        category = row["classification"]
        tally[category] += 1
        if row["cross"] and category != "not_evaluable":
            tally["positive"] += 1
        if category in {"false_alarm", "negative_no_warning"}:
            tally["negative"] += 1
        tally["repetitions"] += int(row["repeats"])
    summary = list(rows(directory, "summary.csv"))
    assert len(summary) == len(grouped)
    for row in summary:
        key = row["preset"], row["sigma"], row["transport"], row["method"]
        tally = grouped[key]
        for field in ("correct", "positive", "false_alarm", "negative", "censored", "not_evaluable", "repetitions"):
            assert int(row[field]) == tally[field], (key, field)
    print(f"{directory.name}: {len(sessions)} sessions, {sum(counts.values())} readings and {len(summary)} groups reconciled")


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        verify(Path(arg))
