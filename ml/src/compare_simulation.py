"""Compare descriptive distributions without mixing real and simulated records."""
import argparse
import json
import zipfile
from pathlib import Path

import pandas as pd

from acquire import digest
from prepare import write_csv
from quality import distribution, quantiles, svg

ARCHIVE = Path("data/evaluation/evidence/advanced-v1-traces.zip")


def compare(runs, output):
    output.mkdir(parents=True, exist_ok=False)
    sources = {}
    summaries = []
    histograms = []
    with zipfile.ZipFile(ARCHIVE) as archive:
        for group in ("principal", "carga-baja"):
            entry = f"{group}/readings.csv"
            with archive.open(entry) as stream:
                values = pd.read_csv(stream, usecols=["ppm"]).ppm
            sources[f"simulated:{group}"] = values
    manifests = {"phase3_archive": digest(ARCHIVE)}
    for run in runs:
        source = run / "processed" / "observed.csv.gz"
        frame = pd.read_csv(source, usecols=["dataset_id", "co2_ppm"])
        dataset = frame.dataset_id.iloc[0]
        sources[f"real:{dataset}"] = frame.co2_ppm
        manifests[dataset] = digest(source)
    for name, values in sources.items():
        summaries.append(dict(population=name, records=len(values), fraction_at_or_above_1000=values.ge(1000).mean(),
                              **quantiles(values, "co2")))
        histograms.append(distribution(values).assign(population=name))
    hist = pd.concat(histograms)
    lines = [(name, [(r.lower_ppm, 100 * r.share) for r in frame.itertuples() if r.lower_ppm < 5000])
             for name, frame in hist.groupby("population", sort=False)]
    svg(output / "distributions.svg", "CO₂ real y simulado — descripción por fuente", "Límite inferior (ppm)",
        "% por intervalo", lines, (0, 5000), (0, 100))
    write_csv(output / "summary.csv", pd.DataFrame(summaries))
    write_csv(output / "histograms.csv", hist)
    metadata = dict(inputs=manifests, script=digest(Path(__file__)),
                    outputs={p.name: digest(p) for p in sorted(output.iterdir())})
    (output / "manifest.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("runs", nargs="+", type=Path)
    args = parser.parse_args()
    compare(args.runs, args.output)
