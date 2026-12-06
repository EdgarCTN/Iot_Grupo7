"""Export a bounded, causal product demo from one Phase 4 grid series."""
import argparse
import csv
import gzip
from datetime import datetime, timezone
from itertools import islice
from pathlib import Path

FIELDS = ("dataset_id", "series_id", "reference_at", "observed_at", "co2_ppm", "temperature_c", "humidity_pct")
LIMITS = {"co2_ppm": (400, 5000), "temperature_c": (-10, 60), "humidity_pct": (0, 100)}


def timestamp(text):
    value = datetime.fromisoformat(text)
    if value.tzinfo is None:
        raise ValueError("Se requiere una marca de tiempo con zona")
    return value.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def in_product_range(row):
    return all(row[field] and lo <= float(row[field]) <= hi for field, (lo, hi) in LIMITS.items())


def export(dataset, target, limit, series=None, start=None):
    source = Path("data/evaluation/external") / dataset / "phase4-a/processed/grid.csv.gz"
    with gzip.open(source, "rt", encoding="utf-8", newline="") as stream:
        reader = csv.DictReader(stream)
        selected = None

        def candidates():
            nonlocal selected
            for row in reader:
                key = "/".join(row[column] for column in ("building_id", "classroom_id", "device_id"))
                if (series and key != series) or not in_product_range(row):
                    continue
                reference = timestamp(row["reference_at"])
                if start and reference < start:
                    continue
                if selected is None:
                    selected = key
                if key == selected:
                    yield {**row, "series_id": key, "reference_at": reference, "observed_at": timestamp(row["timestamp"])}

        rows = list(islice(candidates(), limit))
    if not rows:
        raise ValueError("No hay observaciones elegibles para la serie solicitada")
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("x", encoding="utf-8", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=FIELDS, extrasaction="ignore", lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    print(f"{dataset} {selected}: {len(rows)} filas en {target}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", choices=["bangladesh", "castellon"])
    parser.add_argument("output", type=Path)
    parser.add_argument("--rows", type=int, choices=range(4, 289), default=48, metavar="4..288")
    parser.add_argument("--series", help="Edificio/aula/dispositivo")
    parser.add_argument("--from-utc", type=timestamp)
    args = parser.parse_args()
    export(args.dataset, args.output, args.rows, args.series, args.from_utc)
