"""Check full-run artifacts against raw records; no product modules are imported."""
import csv
import json
import math
from collections import Counter, defaultdict
from pathlib import Path
import sys
from xml.etree import ElementTree


def rows(run, name):
    with (run / name).open(encoding="utf-8", newline="") as stream:
        yield from csv.DictReader(stream)


def check(run):
    manifest = json.loads((run / "manifest.json").read_text(encoding="utf-8"))
    config = manifest["configuration"]
    sessions = {r["session_id"]: r for r in rows(run, "sessions.csv")}
    assert len(sessions) == 9000
    combinations = Counter((r["sigma_ppm"], r["latent_kind"], r["rate"], r["cap"]) for r in sessions.values())
    assert len(combinations) == 45 and set(combinations.values()) == {200}
    assert Counter(r["seed"] for r in sessions.values()).most_common(1)[0][1] == 3
    reading_counts = Counter()
    for r in rows(run, "readings.csv"):
        s = sessions[r["session_id"]]
        reading_counts[r["session_id"]] += 1
        assert float(r["observed_ppm"]) == float(r["latent_ppm"]) + int(s["sigma_ppm"]) * float(r["standard_normal"])
    assert all(int(s["samples"]) == reading_counts[sid] for sid, s in sessions.items())
    assert all(float(s["plateau_observable_min"]) == 150 for s in sessions.values() if s["cap"])

    def scenario(s):
        return s["sigma_ppm"], s["latent_kind"], s["rate"], s["cap"]

    def method(r):
        return r["detector"], r["profile"], r["variant"], r["horizon"]

    outcomes = defaultdict(Counter)
    for r in rows(run, "detections.csv"):
        s = sessions[r["session_id"]]
        outcomes[scenario(s) + method(r)][r["observed_category"]] += 1
    summary = {(r["sigma"], r["latent_kind"], r["rate"], r["cap"]) + method(r): r
               for r in rows(run, "summary.csv")}
    assert set(outcomes) == set(summary)
    for key, counted in outcomes.items():
        s = summary[key]
        assert sum(counted.values()) == int(s["sessions"])
        assert all(int(s[category]) == count for category, count in counted.items())
        assert int(s["evaluated"]) + counted["censored"] + counted["invalid"] == int(s["sessions"])
        total = counted["correct"] + counted["beyond_horizon"] + counted["false_alarm"]
        assert total == int(s["preventive_evaluable"])
        if total:
            assert float(s["accuracy_among_alerts"]) == counted["correct"] / total
        else:
            assert not s["accuracy_among_alerts"]

    for r in rows(run, "tables/table-v.csv"):
        s = summary[("4", "positive", r["rate_ppm_min"], "", "trend", "article", "base", "20")]
        assert r["trend_correct"] == s["correct"] and r["trend_eta_mae"] == s["eta_mae"]
        assert r["trend_median"] == s["lead_median"]
    for r in rows(run, "tables/table-vi.csv"):
        profile = "article" if r["detector"] == "trend" else "fixed"
        s = summary[("4", "negative", r["rate"], r["cap"], r["detector"], profile, "base", "20")]
        assert r["false_alarms"] == s["false_alarm"] and r["negative"] == s["negative"]
    for r in rows(run, "tables/table-vii.csv"):
        s = summary[("4", "positive", r["rate"], "", "trend", "article", r["variant"], r["evaluated_horizon"])]
        assert r["correct"] == s["correct"] and r["lead_median"] == s["lead_median"]
    assert len(list(rows(run, "criteria.csv"))) == len(summary)
    cases = Counter()
    for r in rows(run, "historical_cases.csv"):
        assert r["rate"] == "3" and r["cap"] in {"850", "950"}
        assert sessions[r["session_id"]]["seed"] == r["seed"]
        cases[r["cap"]] += 1
    assert cases == {"850": 200, "950": 200}
    oracle = list(rows(run, "comparison.csv"))
    assert all(r["state_match"] == r["numerical_match"] == "true" for r in oracle)
    assert len(oracle) == manifest["oracle"]["reading_profile_pairs"]
    assert len({r["session_id"] for r in oracle if not r["session_id"].startswith("fixture/")}) == 60
    profile = list(rows(run, "profile_comparison.csv"))
    assert set(r["session_id"] for r in profile) == set(sessions)
    assert sum(int(r["compared_readings"]) for r in profile) == sum(reading_counts.values())
    for r in rows(run, "eta_errors.csv"):
        assert float(r["minute"]) < float(sessions[r["session_id"]]["observed_cross"])
        assert math.isclose(float(r["signed_error_min"]), float(r["eta_min"]) - float(r["remaining_min"]))
    source = {r["session_id"] for r in rows(run, "figures/figure-2-series.csv")}
    expected = {s["session_id"] for s in sessions.values() if s["sigma_ppm"] == "4" and s["latent_kind"] == "positive"
                and int(s["rate"]) in config["figure"]["rates"] and int(s["replicate"]) == config["figure"]["replicate"]}
    assert source == expected and len(source) == 2
    assert ElementTree.parse(run / "figures/figure-2.svg").getroot().tag.endswith("}svg")
    print(f"{run.name}: 9000 sessions, {sum(reading_counts.values())} readings, {len(summary)} summary rows; tables and sources checked")


if __name__ == "__main__":
    for directory in sys.argv[1:]:
        check(Path(directory))
