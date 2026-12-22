"""
Time-weighted sound levels of a sound level meter (IEC 61672-1): LAF(t) or LAS(t), Leq per interval, statistical levels.
Part of PySQA Web, licensed under the GNU Affero General Public License v3.0 (see LICENSE).

The signal (in pascals) is A-weighted with the exact magnitude response of IEC 61672-1 (``processing.filtering.apply_weighting``,
zero phase), squared and passed through the exponential time weighting of the standard,

    p_tau^2(t) = (1/tau) * integral of p_A^2(xi) * exp(-(t - xi)/tau) d xi,   tau = 0.125 s (F) or 1 s (S),

computed sample by sample as a one-pole filter. The curve LAF(t) / LAS(t) is that output read every ``dt`` seconds (what the
display of a meter shows); the maximum and minimum are taken from every sample. The statistical levels LN (the level exceeded in
N % of the time) are percentiles of the sampled curve. In digital silence the time-weighted level decays without end (34.7 dB/s with F),
so the curve, the minimum and the LN stop at ``FLOOR_DB`` = -20 dB, far below the hearing threshold and the self-noise of any microphone. Leq, SEL and the peak levels do not depend on the time weighting.

The first 5 tau seconds (tau for a sound shorter than 10 tau) are the rise of the filter from silence; LAFmin and the statistics skip them, as a
meter that is started before the sound would. The frequency weighting is zero phase, so a peak level can differ slightly from that of
a causal meter on very impulsive sounds.

References
----------
IEC 61672-1:2013, Electroacoustics - Sound level meters - Part 1: Specifications (5.5 frequency weightings, 5.8 time weightings,
3.9 time-averaged level, 3.13 sound exposure level, 5.13 C-weighted peak level).
"""

from __future__ import annotations

from typing import Dict

import numpy as np

P_REF = 20e-6                                   # Pa
TAU = {"F": 0.125, "S": 1.0}                    # s, IEC 61672-1 5.8
PERCENT_AXIS = np.arange(1, 100)                # the statistical distribution is drawn for L1 ... L99
FLOOR_DB = -20.0                                # time-weighted levels are not shown below this (digital silence decays without end)


def _db(ms):
    """10 log10 of a mean square in Pa^2 re (20 uPa)^2; -inf where it is zero."""
    with np.errstate(divide="ignore"):
        return 10.0 * np.log10(np.asarray(ms, dtype=float) / P_REF ** 2)


def _num(v) -> float | None:
    v = float(v)
    return round(v, 2) if np.isfinite(v) else None


def exponential_mean_square(sq: np.ndarray, fs: int, tau: float, start: float = 0.0) -> np.ndarray:
    """Exponentially time-weighted mean square of ``sq`` (already squared), from the state ``start`` (0: a meter switched on with
    the sound; see ``meter_start`` for one that was already running)."""
    from scipy.signal import lfilter
    a = 1.0 - np.exp(-1.0 / (fs * tau))
    if not start:
        return lfilter([a], [1.0, -(1.0 - a)], sq)
    y, _ = lfilter([a], [1.0, -(1.0 - a)], sq, zi=[(1.0 - a) * start])
    return y


def meter_start(sq: np.ndarray, fs: int, tau: float) -> float:
    """State of a meter that was already running before the recording (#308): the mean square of the first tau. A stationary
    sound then reads its level from the first sample, whatever the length; starting from zero, the rise read up to 2 dB low in
    LAmin and LN for a file shorter than 10 tau (only the first tau of the rise was skipped)."""
    m = max(1, min(sq.size, int(round(tau * fs))))
    return float(np.mean(sq[:m])) if sq.size else 0.0


def time_weighted_levels(p: np.ndarray, fs: int, time_weighting: str = "F", dt: float | None = None) -> Dict:
    """Levels of ``p`` (Pa) as a sound level meter with A weighting and time weighting F or S.

    Returns the result dictionary of a PySQA metric: ``global`` = LAeq, ``time_data`` = LAF(t) or LAS(t), ``x_axis``/``y_axis`` = the
    statistical distribution (level exceeded in N % of the time against N), ``interval`` = LAeq per interval, and the single levels
    (``laeq``, ``lafmax``, ``lafmin``, ``l5`` ... ``l95``, ``lcpeak``, ``lzpeak``, ``lceq``, ``lzeq``, ``sel``) under ``levels``.
    """
    from processing.filtering import apply_weighting

    tw = time_weighting.upper()
    if tw not in TAU:
        raise ValueError(f"time weighting must be F or S, not {time_weighting!r}")
    tau = TAU[tw]
    p = np.asarray(p, dtype=np.float64).ravel()
    n = p.size
    dur = n / fs
    if dur < 2 * tau:
        raise ValueError(f"too_short:{2 * tau:g}")

    pa = apply_weighting(p, int(fs), "A")
    pc = apply_weighting(p, int(fs), "C")
    sq = pa * pa
    laeq = _db(np.mean(sq))
    lceq = _db(np.mean(pc * pc))
    lzeq = _db(np.mean(p * p))
    lcpeak = _db(np.max(np.abs(pc)) ** 2)
    lzpeak = _db(np.max(np.abs(p)) ** 2)
    del pc

    # LAeq per interval: 1 s (0.125 s for a sound shorter than 5 s)
    t_int = 1.0 if dur >= 5.0 else 0.125
    m = int(round(t_int * fs))
    k = n // m
    blocks = np.mean(sq[: k * m].reshape(k, m), axis=1) if k else np.zeros(0)

    # The maximum: the meter switched on with the sound (from zero), so an event at the start is not counted twice. The minimum,
    # the curve and the statistics (#308): the meter as if it had been running before the recording, so there is no rise from
    # silence to skip and a stationary sound reads its level at any length (from zero, only the first tau of the rise was
    # skipped under 10 tau: LAmin and L90 read up to 2 dB low).
    lmax = _db(np.max(exponential_mean_square(sq, fs, tau)))
    y = exponential_mean_square(sq, fs, tau, meter_start(sq, fs, tau))
    del sq, pa
    settle = 0
    lmin = max(FLOOR_DB, float(_db(np.min(y))))
    lmax = max(lmax, lmin)   # a file shorter than 5 tau: the rise from zero never reaches the steady level

    if dt is None:
        dt = max(0.01, dur / 20000.0)            # at most ~20 000 points on the curve
    step = max(1, int(round(dt * fs)))
    idx = np.arange(step - 1, n, step)
    curve = np.maximum(_db(np.maximum(y[idx], 1e-30)), FLOOR_DB)
    t = (idx + 1) / fs
    kept = curve[idx >= settle]
    exceeded = {str(q): float(np.percentile(kept, 100 - q)) for q in (5, 10, 50, 90, 95)} if kept.size else {}
    distribution = np.percentile(kept, 100 - PERCENT_AXIS) if kept.size else np.full(PERCENT_AXIS.size, np.nan)

    name = f"LA{tw}"
    levels = {
        "laeq": _num(laeq), "lceq": _num(lceq), "lzeq": _num(lzeq),
        "lmax": _num(lmax), "lmin": _num(lmin),
        "lcpeak": _num(lcpeak), "lzpeak": _num(lzpeak),
        "sel": _num(laeq + 10 * np.log10(dur)),
        **{f"l{q}": _num(v) for q, v in exceeded.items()},
    }
    return {
        "global": levels["laeq"],
        "unit": "dB",
        "time_weighting": tw,
        "tau_s": tau,
        "dt_s": step / fs,
        "settle_s": settle / fs,                 # nothing left out since #308 (the meter starts settled); kept so both tables read the levels
        "x_axis": PERCENT_AXIS.tolist(),
        "x_label": "Percentage of time exceeded (%)",
        "y_axis": [_num(v) for v in distribution],
        "y_label": f"Level exceeded {name} (dB)",
        "plot_type": "line",
        "time_data": {"t": np.round(t, 4).tolist(), "values": [_num(v) for v in curve]},
        "interval": {"t": np.round((np.arange(k) + 0.5) * t_int, 4).tolist(), "values": [_num(v) for v in _db(np.maximum(blocks, 1e-30))],
                     "seconds": t_int},
        "levels": levels,
    }
