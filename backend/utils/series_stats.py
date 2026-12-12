"""Summary statistics of a metric that varies in time (loudness, roughness, tonality...).

The percentiles follow the habit of sound quality work: Nx is the value that the metric exceeds in x % of the time,
so N5 is the 95th percentile of the series. The same names are used for every metric (N5 of a loudness is the
loudness N5 of ISO 532-1; for a roughness it is simply the value exceeded in 5 % of the time).

The time steps of the metric series are uniform, so every point counts the same.
"""
from typing import Any, Dict, Optional, Sequence

import numpy as np

#: Shares of the time (in %) for which the exceeded value is given.
EXCEEDED_PERCENT = (5, 10, 50, 90, 95)

#: Fewest finite points that make statistics worth showing.
MIN_POINTS = 3


def series_statistics(t: Sequence[float], values: Sequence[float]) -> Optional[Dict[str, Any]]:
    """Statistics of a time series, or None when it has too few finite points.

    Returns n, mean, std, min, max, t_min, t_max, duration_s and ``exceeded``: {"5": value exceeded in 5 % of the
    time, ...}. Points that are not finite (NaN, inf) are left out.
    """
    t = np.asarray(t, dtype=float).ravel()
    v = np.asarray(values, dtype=float).ravel()
    n = min(len(t), len(v))
    t, v = t[:n], v[:n]
    ok = np.isfinite(v) & np.isfinite(t)
    t, v = t[ok], v[ok]
    if len(v) < MIN_POINTS:
        return None
    i_max, i_min = int(np.argmax(v)), int(np.argmin(v))
    exceeded = {str(p): float(np.percentile(v, 100 - p)) for p in EXCEEDED_PERCENT}
    return {
        "n": int(len(v)),
        "mean": float(v.mean()),
        "std": float(v.std()),
        "min": float(v[i_min]),
        "max": float(v[i_max]),
        "t_min": float(t[i_min]),
        "t_max": float(t[i_max]),
        "duration_s": float(t[-1] - t[0]),
        "exceeded": exceeded,
    }


#: Statistics a batch column can show, besides the global value of the metric.
BATCH_STATISTICS = ("global", "n5", "n10", "max")


def pick_statistic(result: Dict[str, Any], stat: str) -> tuple:
    """(value, statistic used) of a metric result: its global value, N5, N10 (the value exceeded in 5 % / 10 % of the time) or the maximum.

    A result without a time series has no percentiles: it falls back to the global value and says so in the second item.
    """
    stat = (stat or "global").lower()
    glob = result.get("global")
    stats = result.get("stats")
    if stat == "global" or not stats:
        return glob, "global"
    if stat == "n5":
        return stats["exceeded"]["5"], "n5"
    if stat == "n10":
        return stats["exceeded"]["10"], "n10"
    if stat == "max":
        return stats["max"], "max"
    return glob, "global"


def default_batch_statistic(metric_key: str) -> str:
    """Global value for every metric, except the ISO 532-1 loudness, for which the standard recommends N5 (time-varying sounds)."""
    return "n5" if metric_key == "loudness_zwk" else "global"
