import json
import math
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from acquire import acquire, digest, verify
from prepare import (HORIZONS, co2_to_ppm, episodes, evaluation_index, features, labels,
                     normalize, parse_time, read_csv, segment_points, validate, write_csv)


def series(times=None, values=None):
    values = values if values is not None else list(range(800, 830))
    times = pd.date_range("2025-01-01", periods=len(values), freq="5min", tz="UTC") if times is None else times
    return pd.DataFrame({
        "dataset_id": "demo", "building_id": "b", "classroom_id": "c", "device_id": "1",
        "timestamp": times, "co2_ppm": values, "temperature_c": 24., "humidity_pct": 40.,
        "source_row": range(2, len(values) + 2), "source_file": "trace.csv",
    })


class PreparationTests(unittest.TestCase):
    def test_units(self):
        self.assertEqual(co2_to_ppm(pd.Series(["1000000"]), "ppb").iloc[0], 1000)
        self.assertEqual(co2_to_ppm(pd.Series([.001]), "mol/mol").iloc[0], 1000)
        self.assertTrue(math.isnan(co2_to_ppm(pd.Series(["err"])).iloc[0]))
        with self.assertRaises(ValueError):
            co2_to_ppm(pd.Series([1]), "mg/m3")

    def test_explicit_timestamp_and_dhaka(self):
        values = pd.Series(["2025-01-01T02:00:00+02:00", "2025-01-01T00:00:00", "bad"])
        parsed = parse_time(values)
        self.assertEqual(parsed.iloc[0], pd.Timestamp("2025-01-01T00:00:00Z"))
        self.assertTrue(parsed.iloc[1:].isna().all())
        local = parse_time(pd.Series(["2025-01-01 06:00:00"]), "Asia/Dhaka")
        self.assertEqual(local.iloc[0], parsed.iloc[0])

    def test_dst_unresolved(self):
        times = pd.Series(["2025-03-30 02:30:00", "2025-10-26 02:30:00", "2025-06-01 06:00:00"])
        parsed = parse_time(times, "Europe/Madrid")
        self.assertTrue(parsed.iloc[:2].isna().all())
        self.assertEqual(parsed.iloc[2], pd.Timestamp("2025-06-01T04:00:00Z"))

    def test_duplicates_order_and_extremes(self):
        raw = pd.DataFrame(
            [(2, "00:05", "410"), (3, "00:00", "850"), (4, "00:00", "850"),
             (5, "00:10", "450"), (6, "00:10", "1400"), (7, "00:15", "5100")],
            columns=["source_row", "clock", "co2"],
        ).assign(dev=" 1 ", temp="26.5", humidity="105")
        raw["clock"] = "2025-01-01T" + raw.clock + ":00Z"
        audit, cleaned = normalize(raw, "demo", {"name": "trace.csv", "building": "b"},
                                   {"timestamp": "clock", "co2": "co2", "device": "dev", "temperature": "temp",
                                    "humidity": "humidity", "sensor_limit_ppm": 5000})
        self.assertEqual(list(cleaned.source_row), [2, 3, 7])
        self.assertEqual(audit.out_of_order.sum(), 1)
        self.assertEqual(audit.quality_flags.str.contains("conflicting_duplicate").sum(), 2)
        self.assertTrue(cleaned.humidity_pct.isna().all())
        self.assertEqual(cleaned.co2_ppm.max(), 5100)

    def test_nested_csv_source_row(self):
        with TemporaryDirectory() as directory:
            source = Path(directory) / "nested.csv"
            source.write_text('"date,""co2"""\n"test,450"\n', encoding="utf-8")
            result = read_csv(source, nested=True)
            self.assertEqual(result.to_dict("records"), [{"source_row": 2, "date": "test", "co2": "450"}])

    def test_grid_last_causal_and_gap(self):
        times = pd.to_datetime(["2025-01-01T00:00:06Z", "2025-01-01T00:00:20Z",
                               "2025-01-01T00:05:05Z", "2025-01-01T00:15:05Z"])
        native, grid = segment_points(series(times, [800, 850, 900, 950]), [], 30)
        self.assertEqual(list(grid.co2_ppm), [850, 900, 950])
        self.assertTrue(grid.timestamp.le(grid.reference_at).all())
        self.assertEqual(native.segment_id.nunique(), 2)
        self.assertEqual(grid.grid_segment_id.nunique(), 2)

    def test_window_and_future_perturbation(self):
        data = series()
        _, grid = segment_points(data, [], 0)
        before = features(grid, "UTC")
        data.loc[21:, "co2_ppm"] += 300
        _, changed = segment_points(data, [], 0)
        after = features(changed, "UTC")
        pd.testing.assert_frame_equal(before.iloc[:21], after.iloc[:21])
        self.assertEqual(before.valid_15min.idxmax(), 3)
        self.assertEqual(before.valid_30min.idxmax(), 6)
        self.assertEqual(before.valid_60min.idxmax(), 12)
        self.assertAlmostEqual(before.co2_slope_15min.iloc[3], .2)

    def test_label_tolerance_and_crossing(self):
        times = pd.to_datetime(["2025-01-01T00:00:00Z", "2025-01-01T00:03:00Z",
                               "2025-01-01T00:09:40Z", "2025-01-01T00:15:00Z"])
        native, grid = segment_points(series(times, [800, 1100, 800, 820]), [], 0)
        events, ids = episodes(native)
        target = labels(grid, native, ids)
        self.assertEqual(target.event_5min.iloc[0], "positive")
        self.assertFalse(target.available_5min.iloc[0])
        self.assertTrue(pd.isna(target.co2_target_5min.iloc[0]))
        self.assertEqual(target.first_crossing_5min.iloc[0], times[1])
        self.assertEqual(target.event_5min.iloc[1], "reactive")
        self.assertEqual(target.event_5min.iloc[2], "negative")
        self.assertEqual(target.target_timestamp_5min.iloc[2], times[3])
        self.assertEqual(target.event_20min.iloc[-1], "censored")
        self.assertEqual(target.episode_id_5min.iloc[0], events.episode_id.iloc[0])

    def test_episode_hysteresis_and_left_censor(self):
        native, _ = segment_points(series(values=[1100, 970, 1100, 950, 1050]), [], 0)
        events, ids = episodes(native)
        self.assertEqual(len(events), 2)
        self.assertTrue(events.left_censored.iloc[0])
        self.assertEqual(ids.iloc[0], ids.iloc[2])
        self.assertNotEqual(ids.iloc[2], ids.iloc[4])

    def test_split_purge_and_separation(self):
        data = series(values=list(range(700, 760)))
        cuts = [data.timestamp.iloc[20], data.timestamp.iloc[40]]
        native, grid = segment_points(data, cuts, 0)
        _, event_ids = episodes(native)
        inputs = features(grid, "UTC")
        outputs = labels(grid, native, event_ids)
        cohort = evaluation_index(grid, inputs, outputs)
        validate(grid, inputs, outputs, cohort, cuts)
        self.assertEqual(cohort.groupby("split").common_regression_all.sum().to_dict(),
                         {"train": 4, "validation": 4, "test": 4})
        self.assertTrue((~outputs.available_5min.iloc[[19, 39, 59]]).all())
        self.assertTrue((~cohort.valid_60min.iloc[[0, 20, 40]]).all())
        with self.assertRaises(ValueError):
            validate(grid, inputs.assign(co2_target_5min=123), outputs, cohort, cuts)

    def test_input_and_output_shape_matches_product_horizons(self):
        contract = Path("src/core/forecast.js").read_text(encoding="utf-8")
        self.assertIn("Object.freeze([5, 10, 15, 20])", contract)
        native, grid = segment_points(series(), [], 0)
        targets = labels(grid, native, episodes(native)[1])
        self.assertEqual([c for c in targets if c.startswith("co2_target_")],
                         [f"co2_target_{h}min" for h in HORIZONS])

    def test_gzip_byte_reproducibility(self):
        with TemporaryDirectory() as directory:
            a, b = (Path(directory) / name for name in ("a.csv.gz", "b.csv.gz"))
            write_csv(a, series())
            write_csv(b, series())
            self.assertEqual(digest(a), digest(b))
            with self.assertRaises(FileExistsError):
                write_csv(a, series())

    def test_manifest_and_raw_integrity(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            path = root / "demo" / "raw" / "data.csv"
            path.parent.mkdir(parents=True)
            path.write_bytes(b"co2\n900\n")
            sha = digest(path)
            spec = {"name": path.name, "size": path.stat().st_size, "checksum": f"sha256:{sha}"}
            config = dict(doi="test", version="test", license="test", reference="test", files=[spec])
            acquire("demo", config, root)
            receipt = json.loads((root / "demo" / "metadata" / "data.csv.json").read_bytes())
            self.assertEqual(receipt["sha256"], sha)
            self.assertIsNone(receipt["downloaded_at_utc"])
            self.assertEqual(verify(path, spec), sha)
            path.write_bytes(b"co2\n901\n")
            with self.assertRaises(ValueError):
                acquire("demo", config, root)
            self.assertEqual(path.read_bytes(), b"co2\n901\n")
