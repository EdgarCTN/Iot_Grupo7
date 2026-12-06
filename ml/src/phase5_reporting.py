"""Generate figures and retain the exact plotted source samples."""
import numpy as np
import pandas as pd
import matplotlib

matplotlib.use("Agg")
from matplotlib import pyplot as plt

from prepare import HORIZONS, write_csv

matplotlib.rcParams["svg.hashsalt"] = "aulaco2-ml-v1"


def save(figure, path):
    figure.savefig(path, bbox_inches="tight", metadata={"Date": None})
    plt.close(figure)


def curves(folder, regression):
    main = regression.loc[regression.cohort.eq("shared") & regression.scope.eq("dataset")].copy()
    write_csv(folder / "horizon_source.csv", main)
    fig, axes = plt.subplots(2, 2, figsize=(10, 6), sharex=True, layout="constrained")
    for column, (dataset, portion) in enumerate(main.groupby("dataset", sort=False)):
        for row, metric in enumerate(("mae", "rmse")):
            ax = axes[row, column]
            for model, points in portion.groupby("method"):
                ax.plot(points.horizon, points[metric], "o-", label=model, ms=3)
            ax.set(title=f"{dataset} — {metric.upper()}", ylabel="ppm", xticks=HORIZONS)
            ax.grid(alpha=.25)
    axes[0, 1].legend(fontsize=7, loc="upper left")
    for axis in axes[-1]:
        axis.set_xlabel("Horizonte (min)")
    save(fig, folder / "horizons.svg")


def residuals(folder, figure_data, method):
    records, samples = [], []
    fig, axes = plt.subplots(2, 2, figsize=(11, 6), layout="constrained")
    for row, (name, (data, _, _)) in enumerate(figure_data.items()):
        valid = data.loc[data.common_regression_20min & data[f"{method}_20min"].notna()].copy()
        sample = valid.iloc[np.linspace(0, len(valid) - 1, min(1800, len(valid)), dtype=int)]
        for model in (method, "trend_common"):
            errors = valid[f"{model}_20min"] - valid.co2_target_20min
            counts, boundaries = np.histogram(np.clip(errors, -1000, 1000), bins=np.linspace(-1000, 1000, 51))
            centers = (boundaries[:-1] + boundaries[1:]) / 2
            axes[row, 0].step(centers, counts / len(valid), where="mid", label=model)
            records += [dict(dataset=name, model=model, left=a, right=b, count=int(c), denominator=len(valid))
                        for a, b, c in zip(boundaries[:-1], boundaries[1:], counts)]
        samples.append(sample[["reference_at", "building_id", "classroom_id", "co2_target_20min", f"{method}_20min"]]
                       .assign(dataset=name))
        ax = axes[row, 1]
        x, y = sample.co2_target_20min, sample[f"{method}_20min"]
        ax.scatter(x, y, alpha=.3, s=6)
        bounds = [min(x.min(), y.min()), max(x.max(), y.max())]
        ax.plot(bounds, bounds, "--", color="gray", lw=1)
        ax.set(title=f"{name} — {method}", xlabel="Observado (ppm)", ylabel="Pronosticado (ppm)")
        axes[row, 0].set(title=f"{name} — error a 20 min", xlabel="Error firmado (ppm; colas saturadas a ±1000)",
                         ylabel="Fracción")
        axes[row, 0].legend(fontsize=7)
    write_csv(folder / "error_histogram_source.csv", pd.DataFrame(records))
    write_csv(folder / "observed_predicted_source.csv", pd.concat(samples))
    save(fig, folder / "errors.svg")


def cases(folder, figure_data, method):
    collected = []
    fig, axes = plt.subplots(len(figure_data), 3, figsize=(13, 6), layout="constrained")
    for row, (dataset, (data, ep, alerts)) in enumerate(figure_data.items()):
        ep = ep.loc[ep.horizon.eq(20)].sort_values(["crossing", "building_id", "classroom_id"])
        false = alerts.loc[alerts.horizon.eq(20) & alerts.eligible & alerts.event.eq("negative") & alerts.emitted]
        groups = ((ep.loc[ep.detected], "detectado", "reference_at"),
                  (ep.loc[~ep.detected], "omitido", "crossing"),
                  (false.sort_values(["reference_at", "building_id", "classroom_id"]), "falso", "reference_at"))
        for column, (candidates, kind, key) in enumerate(groups):
            ax = axes[row, column]
            ax.set(title=f"{dataset}: {kind}", xlabel="Minutos desde el evento", ylabel="CO₂ (ppm)")
            if candidates.empty:
                ax.text(.5, .5, "Sin casos", transform=ax.transAxes, ha="center")
                continue
            selected = candidates.iloc[0]
            key_time = selected[key]
            same = data.building_id.eq(selected.building_id) & data.classroom_id.eq(selected.classroom_id)
            elapsed = (data.reference_at - key_time).dt.total_seconds() / 60
            clipped = data.loc[same & elapsed.between(-35, 30)].copy()
            clipped["relative_min"] = elapsed.loc[clipped.index]
            fields = ["building_id", "classroom_id", "reference_at", "relative_min", "grid_segment_id",
                      "co2_ppm", "target_timestamp_20min", f"{method}_20min"]
            collected.append(clipped[fields].assign(dataset=dataset, case=kind, anchor=key_time))
            for _, segment in clipped.groupby("grid_segment_id"):
                ax.plot(segment.relative_min, segment.co2_ppm, "o-", ms=2, color="#19517e")
                future = (segment.target_timestamp_20min - key_time).dt.total_seconds() / 60
                ax.scatter(future, segment[f"{method}_20min"], marker="+", s=16, color="#bd4b22")
            ax.axhline(1000, ls="--", lw=1, color="gray")
            ax.axvline(0, ls=":", lw=1, color="gray")
    if collected:
        write_csv(folder / "temporal_case_source.csv", pd.concat(collected))
    save(fig, folder / "temporal_cases.svg")


def intervals(folder, paired, method):
    selected = paired.loc[paired.method.eq(method) & paired.reference.isin(["trend_common", "trend_original"])].copy()
    write_csv(folder / "uncertainty_source.csv", selected)
    fig, axes = plt.subplots(1, 3, figsize=(11, 3.6), layout="constrained")
    for ax, (measure, baseline) in zip(axes, (("mae", "trend_common"), ("episode_recall", "trend_original"),
                                            ("far", "trend_original"))):
        current = selected.loc[selected.metric.eq(measure) & selected.reference.eq(baseline)]
        for name, rows in current.groupby("dataset"):
            ax.plot(rows.horizon, rows.difference, "o-", label=name)
            ci = rows.dropna(subset=["lower", "upper"])
            if len(ci):
                ax.vlines(ci.horizon, ci.lower, ci.upper, alpha=.6)
        ax.axhline(0, color="gray", lw=1, ls="--")
        ax.set(title=measure, xlabel="Horizonte (min)", xticks=HORIZONS)
    axes[0].legend(fontsize=7)
    save(fig, folder / "paired_uncertainty.svg")


def figures(output, figure_data, regression, paired, method):
    folder = output / "figures"
    folder.mkdir()
    curves(folder, regression)
    residuals(folder, figure_data, method)
    cases(folder, figure_data, method)
    intervals(folder, paired, method)
