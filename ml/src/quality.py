"""Descriptive diagnostics and SVG figures; no quality statistic feeds features."""
from html import escape

import numpy as np
import pandas as pd

SERIES = ["building_id", "classroom_id", "device_id"]


def quantiles(values, prefix):
    probs = [0, .01, .05, .25, .50, .75, .95, .99, 1]
    names = ["min", "p01", "p05", "p25", "median", "p75", "p95", "p99", "max"]
    return {f"{prefix}_{name}": value for name, value in zip(names, values.quantile(probs))}


def svg(path, title, x_label, y_label, lines, x_range, y_range):
    """Write a deterministic plot with explicit scales; the CSV holds all source data."""
    xmin, xmax = x_range
    ymin, ymax = y_range

    def x(v):
        return 72 + 670 * (v - xmin) / (xmax - xmin)

    def y(v):
        return 290 - 245 * (v - ymin) / (ymax - ymin)

    parts = [
        '<svg xmlns="http://www.w3.org/2000/svg" width="780" height="360" viewBox="0 0 780 360" role="img">',
        f"<title>{escape(title)}</title>",
        '<rect width="780" height="360" fill="white"/>',
        '<g font-family="sans-serif" fill="#182638" font-size="12">',
        f'<text x="72" y="23" font-size="17">{escape(title)}</text>',
    ]
    for i in range(6):
        xtick = xmin + (xmax - xmin) * i / 5
        ytick = ymin + (ymax - ymin) * i / 5
        parts.extend([
            f'<line x1="72" y1="{y(ytick):.1f}" x2="742" y2="{y(ytick):.1f}" stroke="#d6dee6"/>',
            f'<text x="65" y="{y(ytick) + 4:.1f}" text-anchor="end">{ytick:.4g}</text>',
            f'<text x="{x(xtick):.1f}" y="309" text-anchor="middle">{xtick:.4g}</text>',
        ])
    colors = ("#075985", "#a33a08", "#167451", "#713b82")
    for index, (label, points) in enumerate(lines):
        coordinates = " ".join(f"{x(a):.2f},{y(b):.2f}" for a, b in points)
        color = colors[index % len(colors)]
        parts.append(f'<polyline points="{coordinates}" fill="none" stroke="{color}" stroke-width="2"/>')
        parts.append(f'<text x="{74 + 166 * index}" y="347" fill="{color}">{escape(label)}</text>')
    parts += [f'<text x="405" y="328" text-anchor="middle">{escape(x_label)}</text>',
              f'<text x="12" y="172" transform="rotate(-90 12 172)" text-anchor="middle">{escape(y_label)}</text>',
              "</g></svg>\n"]
    path.write_text("\n".join(parts), encoding="utf-8", newline="\n")


def distribution(values):
    counts = pd.cut(values, bins=[0, 400, 600, 750, 850, 950, 1000, 1050, 1500, 2500, 5000, 1_000_001],
                    right=False).value_counts(sort=False)
    return pd.DataFrame({"lower_ppm": [r.left for r in counts.index],
                         "upper_ppm_exclusive": [r.right for r in counts.index],
                         "records": counts.to_numpy(), "share": counts.to_numpy() / len(values)})


def metrics(raw, clean, grid, sensor_limit):
    times = raw.sort_values(SERIES + ["timestamp"])
    diffs = times.groupby(SERIES).timestamp.diff().dt.total_seconds()
    diffs = diffs.loc[diffs.gt(0)]
    counts = diffs.round().value_counts()
    adjacent = clean.groupby("segment_id", sort=False)
    dt = adjacent.timestamp.diff().dt.total_seconds()
    delta = adjacent.co2_ppm.diff()
    rate = delta / dt * 60
    rate_change = rate.groupby(clean.segment_id).diff()
    stable = clean.co2_ppm.ne(adjacent.co2_ppm.shift()).cumsum()
    lengths = clean.groupby(stable).size()
    previous = adjacent.co2_ppm.shift()
    segments = adjacent.timestamp.agg(["min", "max", "size"])
    durations = (segments["max"] - segments["min"]).dt.total_seconds() / 60
    spans = grid.groupby(SERIES).reference_at.agg(["min", "max"])
    expected = int(((spans["max"] - spans["min"]).dt.total_seconds() / 300 + 1).sum())
    return {
        "raw_rows": len(raw), "observed_rows": len(clean), "grid_rows": len(grid),
        "devices": len(raw[SERIES].drop_duplicates()), "classrooms": len(raw[SERIES[:2]].drop_duplicates()),
        "start_utc": times.timestamp.min(), "end_utc": times.timestamp.max(),
        "days_with_measurements_utc": times.timestamp.dt.normalize().nunique(),
        "invalid_timestamps": raw.timestamp.isna().sum(), "backward_in_file": raw.out_of_order.sum(),
        "duplicate_timestamp_rows": raw.quality_flags.str.contains("duplicate_timestamp;").sum(),
        "conflicting_duplicate_rows": raw.quality_flags.str.contains("conflicting_duplicate;").sum(),
        "missing_or_invalid_co2": raw.quality_flags.str.contains("invalid_co2;").sum(),
        "missing_or_invalid_temp": raw.quality_flags.str.contains("invalid_temperature;").sum(),
        "missing_or_invalid_humidity": raw.quality_flags.str.contains("invalid_humidity;").sum(),
        "coverage_grid": len(grid) / expected if expected else None, "missing_grid_intervals": expected - len(grid),
        "cadence_mode_s": counts.index[0] if len(counts) else None,
        "within_30s_of_5min": diffs.between(270, 330).mean(),
        "intervals_over_6min": diffs.gt(360).sum(),
        "segments_native_partitioned": len(segments), "segments_grid_partitioned": grid.grid_segment_id.nunique(),
        "segments_with_60min": durations.ge(60).sum(), "largest_grid_segment_rows": grid.groupby("grid_segment_id").size().max(),
        "co2_below_250": clean.co2_ppm.lt(250).sum(), "co2_sensor_limit_hits": clean.co2_ppm.ge(sensor_limit).sum(),
        "co2_near_800_pm50": clean.co2_ppm.between(750, 850).sum(),
        "co2_near_1000_pm50": clean.co2_ppm.between(950, 1050).sum(),
        "co2_at_or_above_1000": clean.co2_ppm.ge(1000).sum(),
        **{f"observed_upcrossings_{level}": (previous.lt(level) & clean.co2_ppm.ge(level)).sum()
           for level in (800, 950, 1000)},
        "jumps_abs_ge_200": delta.abs().ge(200).sum(), "rises_ge_2_ppm_min": rate.ge(2).sum(),
        "decreases_le_minus2_ppm_min": rate.le(-2).sum(), "abs_rate_lt_2_ppm_min": rate.abs().lt(2).sum(),
        "rate_change_abs_ge_5": rate_change.abs().ge(5).sum(),
        "identical_run_ge_30": lengths.ge(30).sum(), "longest_identical_run": lengths.max(),
        "equal_neighbor_pairs": delta.eq(0).sum(),
        "pearson_temperature_co2": clean.co2_ppm.corr(clean.temperature_c),
        "pearson_humidity_co2": clean.co2_ppm.corr(clean.humidity_pct),
        **quantiles(diffs, "cadence_s"), **quantiles(durations, "segment_min"),
        **quantiles(raw.co2_ppm.replace([np.inf, -np.inf], np.nan), "raw_co2"),
        **quantiles(clean.co2_ppm, "co2"), **quantiles(clean.temperature_c, "temp"),
        **quantiles(clean.humidity_pct, "humidity"),
    }


def report_quality(audit, native, grid, sensor_limit, output):
    directory = output / "quality"
    directory.mkdir()
    summaries = [dict(scope="dataset", **metrics(audit, native, grid, sensor_limit))]
    for key, raw in audit.groupby(SERIES, sort=True):
        selector = pd.Series(True, index=native.index)
        grid_selector = pd.Series(True, index=grid.index)
        for col, value in zip(SERIES, key):
            selector &= native[col].eq(value)
            grid_selector &= grid[col].eq(value)
        summaries.append(dict(scope="device_in_classroom", **dict(zip(SERIES, key)),
                              **metrics(raw, native.loc[selector], grid.loc[grid_selector], sensor_limit)))
    summary = pd.DataFrame(summaries)
    corr = []
    for key, group in grid.groupby(SERIES, sort=True):
        for minutes in (5, 10, 15, 20, 30, 60, 120):
            lag = group.groupby("grid_segment_id").co2_ppm.shift(minutes // 5)
            corr.append(dict(zip(SERIES, key), lag_min=minutes, pairs=lag.notna().sum(),
                             pearson=group.co2_ppm.corr(lag) if lag.notna().sum() > 1 else None))
    hist = distribution(native.co2_ppm)
    daily = (grid.assign(day_utc=grid.reference_at.dt.normalize()).groupby(SERIES + ["day_utc"])
             .agg(grid_rows=("co2_ppm", "size"), median_ppm=("co2_ppm", "median"),
                  readings_at_or_above_1000=("co2_ppm", lambda x: x.ge(1000).sum())).reset_index())
    shown = hist.iloc[:-1]
    points = [(r.lower_ppm, 100 * r.share) for r in shown.itertuples()]
    svg(directory / "distribution.svg", "Distribución observada de CO₂", "Límite inferior del intervalo (ppm)",
        "% de lecturas", [("Intervalos", points)], (0, 5000), (0, max(1, max(y for _, y in points))))
    eligible = grid.groupby("grid_segment_id", sort=False).size()
    example = grid.loc[grid.grid_segment_id.eq(eligible.loc[eligible.ge(13)].index[0])].head(289).copy()
    example["minute"] = (example.reference_at - example.reference_at.iloc[0]).dt.total_seconds() / 60
    ymax = max(1050, example.co2_ppm.max())
    xmax = example.minute.max()
    svg(directory / "example.svg", "Primer tramo continuo elegible", "Minutos desde inicio", "CO₂ (ppm)",
        [("Observado", list(zip(example.minute, example.co2_ppm))), ("Umbral", [(0, 1000), (xmax, 1000)])],
        (0, xmax), (min(350, example.co2_ppm.min()), ymax))
    return {
        "quality/summary.csv": summary,
        "quality/histogram.csv": hist,
        "quality/daily_coverage.csv": daily,
        "quality/example.csv": example[SERIES + ["minute", "reference_at", "timestamp", "co2_ppm", "source_file", "source_row"]],
        "quality/autocorrelation.csv": pd.DataFrame(corr),
    }
