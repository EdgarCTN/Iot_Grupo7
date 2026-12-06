import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from threadpoolctl import threadpool_limits

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from phase5_data import config, conventional, design, forecast, window_features
from phase5_metrics import emissions, first_crossing, paired_blocks, proposed_alerts, regression, score_alerts
from phase5_stress import segment_grid
from phase5_train import choose_variant, determine_selection, fit
from prepare import HORIZONS, features


def sample(values=tuple(range(850, 930)), start="2025-01-01"):
    return pd.DataFrame(dict(dataset_id="demo", building_id="b", classroom_id="c", device_id="d",
                             split="train", grid_segment_id=1, co2_ppm=values, temperature_c=24.,
                             humidity_pct=40., reference_at=pd.date_range(start, periods=len(values), freq="5min", tz="UTC"))
                        ).assign(timestamp=lambda df: df.reference_at)


def points(frame):
    return [dict(timestamp=int(r.reference_at.timestamp() * 1000), co2=r.co2_ppm,
                 temperature=r.temperature_c, humidity=r.humidity_pct) for r in frame.itertuples()]


class Phase5Tests(unittest.TestCase):
    def setUp(self):
        self.cfg = config()

    def test_inference_feature_order_matches_phase4_and_is_causal(self):
        grid = sample()
        grid["co2_ppm"] = 850 + ((np.arange(len(grid)) % 8) ** 2)
        reference = features(grid, "UTC")
        for w in (15, 30, 60):
            for suite in ("co2", "aux"):
                matrix, valid, columns = design(reference, w, suite)
                self.assertEqual(len(columns), len(set(columns)))
                for i in (np.flatnonzero(valid)[0], 20, len(grid) - 1):
                    _, values = window_features(points(grid.iloc[:i + 1]), w, suite)
                    np.testing.assert_allclose(matrix[i], values, rtol=0, atol=1e-10)
        mutated = grid.copy()
        mutated.loc[41:, "co2_ppm"] += 900
        pd.testing.assert_frame_equal(reference.iloc[:41], features(mutated, "UTC").iloc[:41])

    def test_incomplete_or_cross_gap_is_unavailable(self):
        grid = sample().iloc[[0, 1, 3, 4, 5, 6, 7]].copy()
        with self.assertRaisesRegex(ValueError, "invalid_cadence"):
            window_features(points(grid.iloc[:4]), 15, "co2")
        frame = segment_grid(grid)
        _, valid, _ = design(features(frame, "UTC"), 15, "co2")
        self.assertEqual(list(valid), [False, False, False, False, False, True, True])
        tail = points(grid.iloc[-4:])
        tail[-1]["humidity"] = None
        with self.assertRaisesRegex(ValueError, "missing_auxiliary"):
            window_features(tail, 15, "aux")

    def test_conventional_trend_matches_node_and_original_rounding(self):
        # The three points yield slope 2.1 and ETA 20.02 before r1.
        grid = sample([936.958, 947.458, 957.958])
        formula = conventional(grid)
        self.assertTrue(np.array_equal(formula["persistence"][-1], [957.958] * 4))
        proposed, _, eta = proposed_alerts("trend_original", grid, None, 20, self.cfg)
        js = """
import { classify, STATUS } from './src/core/status.js';
import { etaToThreshold, linearTrend } from './src/core/trend.js';
import { conventionalForecast } from './src/core/forecast.js';
const window = JSON.parse(process.argv[1]);
const co2 = window.at(-1).co2;
const slope = linearTrend(window.map(p => ({t:p.timestamp,v:p.co2})));
const eta = Math.round(10*etaToThreshold(co2,1000,slope))/10;
const result = conventionalForecast({window, reference_at:window.at(-1).timestamp, cadence_ms:300000});
console.log(JSON.stringify([result.concentrations.map(p=>p.co2_ppm), eta, classify({co2,trend:slope,eta})===STATUS.ALERT]));
"""
        process = subprocess.run(["node", "--input-type=module", "-e", js, json.dumps(points(grid))],
                                 capture_output=True, text=True, check=True)
        proxy, actual_eta, decision = json.loads(process.stdout)
        np.testing.assert_allclose(formula["trend_common"][-1], proxy)
        self.assertTrue(decision)
        self.assertEqual(eta[-1], actual_eta)
        self.assertEqual(proposed[-1], decision)

    def test_nonmonotonic_and_missing_horizons(self):
        patch = np.array([[900, 1100, 800, 750], [np.nan, 1100, 900, 815], [500, 750, 920, 980]])
        eta, h = first_crossing(np.array([850., 900., 900.]), patch)
        np.testing.assert_allclose(eta, [7.5, 5., np.nan], equal_nan=True)
        np.testing.assert_allclose(h, [10, 10, np.nan], equal_nan=True)

    def test_latch_does_not_rearm_on_high_or_carry_through_gap(self):
        grid = sample([850, 880, 1001, 980, 940, 930, 935, 935])
        grid.loc[7, "grid_segment_id"] = 2
        proposed = np.array([True, True, False, True, False, True, True, True])
        emitted, reactive = emissions(grid, proposed, self.cfg)
        self.assertEqual(np.flatnonzero(emitted).tolist(), [0, 5, 7])
        self.assertEqual(np.flatnonzero(reactive).tolist(), [2])

    def test_episode_count_censorship_and_denominators(self):
        g = sample([850, 860, 875, 1005, 920, 920, 940, 960, 1000])
        events = ["positive", "positive", "positive", "reactive", "negative", "negative", "negative", "censored", "reactive"]
        crossing = pd.Series(pd.NaT, index=g.index, dtype=g.reference_at.dtype)
        crossing.iloc[:3] = g.reference_at.iloc[3]
        label = pd.DataFrame(dict(event_20min=events, first_crossing_20min=crossing,
                                  episode_id_20min=["p", "p", "p", None, None, None, None, None, None]))
        mask = pd.DataFrame(dict(valid_60min=[True] * len(g)))
        prediction = np.repeat(np.array([1100., 1100., 1100., 1050., 930., 1080., 1090., 1100., 1000.])[:, None], 4, axis=1)
        stats, rows, scored = score_alerts("demo", (g, None, label, mask), prediction, 20, self.cfg)
        self.assertEqual((stats["detected"], stats["positive_anchors"], stats["positive_episodes"]), (1, 3, 1))
        self.assertEqual((stats["false_emissions"], stats["false_proposals"], stats["negative_anchors"]), (1, 2, 3))
        self.assertEqual((stats["reactives"], stats["censored"]), (2, 1))
        self.assertEqual(len(scored), 1)
        self.assertEqual(int(rows.proposal.sum()), 6)

    def test_regression_denominators_and_signed_error(self):
        result = regression(np.array([8, 11, 20]), np.array([10, 10, np.nan]), np.ones(3, bool))
        self.assertEqual((result["eligible"], result["predicted"], result["coverage"]), (3, 2, 2 / 3))
        self.assertEqual((result["mae"], result["bias"], result["median_abs"]), (1.5, .5, 1.5))
        self.assertAlmostEqual(result["rmse"], np.sqrt(2.5))

    def test_paired_resampling_respects_groups_and_small_samples(self):
        g = pd.DataFrame({"room": [1, 1, 2, 2, 3, 3]})
        a, b = np.arange(6.), np.arange(6.) + 2
        test = paired_blocks(g, (a, b), self.cfg)
        self.assertEqual((test["pairs"], test["blocks"], test["difference"]), (6, 3, -2))
        self.assertIsNone(test["lower"])
        test = paired_blocks(g, (a, b), dict(self.cfg, bootstrap_min_blocks=3))
        np.testing.assert_allclose((test["lower"], test["upper"]), (-2, -2), rtol=0, atol=1e-12)

    def test_fit_is_repeatable_and_serialization_yields_four_horizons(self):
        g = sample()
        feat = features(g, "UTC")
        y = pd.DataFrame({f"co2_target_{h}min": g.co2_ppm.shift(-h // 5) for h in HORIZONS})
        spec = dict(candidate="demo", family="ridge", window=15, suite="co2", option=0, params={"alpha": 10})
        data = (g, feat, y, None)
        with threadpool_limits(limits=1):
            a, info = fit(spec, data, self.cfg)
            b, _ = fit(spec, data, self.cfg)
        self.assertEqual([item["train_rows"] for item in info], [76, 75, 74, 73])
        values = points(g)
        now = values[-1]["timestamp"]
        one = forecast(a, values, now)
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "regressor.joblib"
            joblib.dump(b, path)
            result = forecast(joblib.load(path), values, now)
        self.assertEqual(result, one)
        self.assertEqual([p["horizon_min"] for p in result["concentrations"]], list(HORIZONS))
        self.assertEqual(result["valid_until"], now + 300_000)
        self.assertFalse(forecast(a, values, now + 300_000)["available"])
        self.assertFalse(forecast(a, values, now - 1)["available"])
        self.assertFalse(forecast(a, values[:2], now)["available"])

    def test_validation_gate_rejects_loss_of_utility(self):
        trend = {"detected": 12, "far": .005}
        item = dict(family="ridge", detected=14, far=.004, precision=.7, lead=10, mae=30, trend_paired_mae=33,
                    coverage=1, alert_coverage=1, p95_ms=1, bytes=100)
        self.assertEqual(determine_selection([item], {"trend_original": trend}, self.cfg)[0], "ridge")
        self.assertEqual(determine_selection([dict(item, far=.006)], {"trend_original": trend}, self.cfg)[0],
                         "trend_original")
        candidates = [dict(item, coverage=1, suite="aux", window=30, mae=20., option=0, candidate="a"),
                      dict(item, coverage=1, suite="co2", window=15, mae=20.9, option=0, candidate="b")]
        self.assertEqual(choose_variant(candidates)["candidate"], "b")


if __name__ == "__main__":
    unittest.main()
