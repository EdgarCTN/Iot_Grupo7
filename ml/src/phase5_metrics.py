"""Regression comparisons, causal event replay, and paired blocked uncertainty."""
import numpy as np
import pandas as pd

from prepare import HORIZONS, KEY
from phase5_data import rolling_trend


def regression(actual, predicted, mask):
    actual = np.asarray(actual, dtype=float)
    ok = mask & np.isfinite(actual) & np.isfinite(predicted)
    n = int(ok.sum())
    total = int(mask.sum())
    result = dict(eligible=total, predicted=n, coverage=n / total if total else None)
    if not n:
        return result
    y = actual[ok]
    error = predicted[ok] - y
    ae = np.abs(error)
    variance = np.square(y - y.mean()).sum()
    return dict(result, mae=ae.mean(), rmse=np.sqrt(np.square(error).mean()), bias=error.mean(),
                median_abs=np.median(ae), p90_abs=np.quantile(ae, .9),
                r2=1 - np.square(error).sum() / variance if variance > 0 else None)


def first_crossing(current, prediction, threshold=1000):
    eta = np.full(len(current), np.nan)
    first = np.full(len(current), np.nan)
    last_y, last_x = current.copy(), np.zeros(len(current))
    for i, h in enumerate(HORIZONS):
        values = prediction[:, i]
        valid = np.isfinite(values) & (current < threshold) & ~np.isfinite(eta)
        crossed = valid & (values >= threshold)
        eta[crossed] = (last_x[crossed] + (h - last_x[crossed]) *
                        (threshold - last_y[crossed]) / (values[crossed] - last_y[crossed]))
        first[crossed] = h
        last_x[valid], last_y[valid] = h, values[valid]
    return eta, first


def proposed_alerts(method, grid, prediction, h, cfg):
    current = grid.co2_ppm.to_numpy(dtype=float)
    threshold = cfg["threshold"]
    if method.startswith("fixed"):
        has = np.isfinite(current)
        proposed = has & (current >= 800) & (current < threshold) if method == "fixed800" else np.zeros(len(grid), bool)
        return proposed, has, np.full(len(grid), np.nan)
    if method == "trend_original":
        slope = rolling_trend(grid)
        has = np.isfinite(slope)
        eta = np.divide(threshold - current, slope, out=np.full(len(grid), np.nan), where=slope > .5)
        # pipeline.js rounds nonnegative ETA before passing it to classify().
        eta = np.floor(np.maximum(eta, 0) * 10 + .5) / 10
        return has & (current < threshold) & (slope > 2) & (eta <= h), has, eta
    eta, first = first_crossing(current, prediction, threshold)
    has = np.isfinite(prediction[:, :h // 5]).any(axis=1)
    return first <= h, has, eta


def emissions(grid, proposed, cfg):
    current = grid.co2_ppm.to_numpy(dtype=float)
    segments = grid.grid_segment_id.to_numpy()
    emitted = np.zeros(len(grid), bool)
    reactive = np.zeros(len(grid), bool)
    armed = True
    active = False
    for i, c in enumerate(current):
        if i == 0 or segments[i] != segments[i - 1]:
            armed, active = True, False
        if c >= cfg["threshold"]:
            reactive[i] = not active
            active, armed = True, False
        elif c <= cfg["rearm"] and not proposed[i]:
            armed, active = True, False
        if proposed[i] and armed:
            emitted[i] = True
            armed = False
    return emitted, reactive


def week(time):
    dates = time.dt.normalize()
    return dates - pd.to_timedelta(dates.dt.dayofweek, unit="D")


def score_alerts(method, data, forecast, h, cfg, own=None):
    grid, _, labels, index = data
    suffix = f"{h}min"
    proposal, available, eta = proposed_alerts(method, grid, forecast, h, cfg)
    emitted, reactive = emissions(grid, proposal, cfg)
    # Eligibility, coverage, and event truth are kept separate even for abstentions.
    eligible = index.valid_60min.to_numpy() if own is None else own
    events = labels[f"event_{suffix}"]
    rows = grid[KEY + ["reference_at", "grid_segment_id", "co2_ppm"]].copy()
    rows["event"] = events
    rows["episode_id"] = labels[f"episode_id_{suffix}"]
    rows["crossing"] = labels[f"first_crossing_{suffix}"]
    rows["available"] = available
    rows["proposal"] = proposal
    rows["emitted"] = emitted
    rows["reactive_emitted"] = reactive
    rows["eligible"] = eligible
    rows["eta"] = np.where(proposal, eta, np.nan)
    rows["lead"] = (rows.crossing - rows.reference_at).dt.total_seconds() / 60
    seen = rows.loc[eligible & events.eq("positive")]
    detected = seen.loc[seen.emitted].drop_duplicates("episode_id", keep="first")
    events_by_id = seen.drop_duplicates("episode_id").set_index("episode_id")
    scored = events_by_id[KEY + ["crossing"]].copy()
    scored["detected"] = scored.index.isin(detected.episode_id)
    hit_details = detected.set_index("episode_id")
    for field in ("reference_at", "lead", "eta"):
        scored[field] = hit_details[field]
    scored["eta_abs_error"] = (scored.eta - scored.lead).abs()
    negative = eligible & events.eq("negative")
    false = negative & emitted
    upcoming = labels.first_crossing_20min.groupby(grid.grid_segment_id).bfill()
    later = (upcoming - rows.reference_at).dt.total_seconds().gt(h * 60)
    rows["late_crossing_outside_horizon"] = false & later
    rows["in_reactive_state"] = grid.co2_ppm.ge(cfg["threshold"])
    n_pos, n_neg = int(len(seen)), int(negative.sum())
    tp = int(scored.detected.sum())
    fp = int(false.sum())
    recall = tp / len(scored) if len(scored) else None
    precision = tp / (tp + fp) if tp + fp else None
    prop_pos = int((proposal & eligible & events.eq("positive")).sum())
    prop_neg = int((proposal & negative).sum())
    usable_leads = scored.loc[scored.detected, "lead"]
    stats = dict(
        horizon=h, method=method, opportunity_scope="common60" if own is None else "own",
        total_rows=len(rows), eligible=int(sum(eligible)), available=int(sum(eligible & available)),
        available_evaluable=int(sum((eligible & available) & events.isin(["positive", "negative"]))),
        coverage_evaluable=float(sum((eligible & available) & events.isin(["positive", "negative"])) / (n_pos + n_neg))
        if n_pos + n_neg else None,
        positive_anchors=n_pos, negative_anchors=n_neg, positive_episodes=len(scored),
        detected=tp, omitted=len(scored) - tp, recall=recall, false_emissions=fp,
        false_proposals=prop_neg, far=prop_neg / n_neg if n_neg else None,
        precision=precision, f1=2 * tp / (len(scored) + tp + fp) if len(scored) + tp + fp else None,
        positive_proposals=prop_pos, proposal_precision=prop_pos / (prop_pos + prop_neg) if prop_pos + prop_neg else None,
        repeated_proposals=int((eligible & proposal & ~emitted).sum()),
        duplicate_positive_emissions=int(seen.emitted.sum()) - tp,
        outside_horizon=int((false & later).sum()), censored=int((eligible & events.eq("censored")).sum()),
        censored_emissions=int((eligible & events.eq("censored") & emitted).sum()),
        reactives=int((eligible & events.eq("reactive")).sum()), reactive_emissions=int((eligible & reactive).sum()),
        not_evaluable=int((~eligible).sum()), lead_count=len(usable_leads),
        lead_median=usable_leads.median(), lead_q25=usable_leads.quantile(.25), lead_q75=usable_leads.quantile(.75),
        eta_n=int(scored.eta_abs_error.count()), eta_mae=scored.eta_abs_error.mean(),
    )
    return stats, rows, scored.reset_index()


def paired_blocks(groups, values, cfg, root_mean_square=False):
    """Bootstrap paired sums and sample counts, with shared resampled blocks."""
    detail = groups.copy()
    detail["a"], detail["b"], detail["n"] = values[0], values[1], 1
    units = detail.groupby(list(groups.columns), dropna=False)[["a", "b", "n"]].sum().to_numpy()
    n = len(units)
    if not n:
        return dict(pairs=0, blocks=0, difference=None, lower=None, upper=None)

    def difference(v):
        rates = v[..., :2] / v[..., 2:]
        if root_mean_square:
            rates = np.sqrt(rates)
        return rates[..., 0] - rates[..., 1]

    summary = dict(pairs=len(detail), blocks=n, difference=difference(units.sum(axis=0)), lower=None, upper=None)
    if n >= cfg["bootstrap_min_blocks"]:
        rng = np.random.default_rng(cfg["seed"])
        draw = rng.integers(0, n, size=(cfg["bootstrap_repeats"], n))
        summary["lower"], summary["upper"] = np.quantile(difference(units[draw].sum(axis=1)), [.025, .975])
    return summary
