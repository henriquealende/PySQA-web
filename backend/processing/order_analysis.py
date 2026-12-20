"""Order and RPM analysis (#45, stage 1: RPM, maps and order cuts).

Written from the usual practice of order analysis (no code copied):

* **RPM from a tachometer channel**: edges found with a Schmitt trigger (two levels, so noise near one level does not make extra
  edges; levels from the signal's own low and high states), the time of each rising edge interpolated linearly between samples,
  RPM = 60 / (dt * pulses per revolution) at the middle of each interval, intervals far from the running median (a missed or an
  extra pulse) dropped, then one value per revolution (the mean of `ppr` intervals).
* **RPM from the sound itself** (no tachometer): the ridge of one known order in a short-time spectrum, searched between
  rpm_min and rpm_max with a Viterbi path (largest summed level, a penalty for jumps), refined by parabolic interpolation.
* **RPM x frequency map**: short-time spectra (Hann), each frame placed at its mean RPM, frames of the same RPM step averaged
  in power.
* **RPM x order map**: computed order tracking. The signal is resampled at constant shaft-angle steps (angle = integral of the
  RPM curve), cut into blocks of `1/order_resolution` revolutions with 50 % overlap, Hann window, one spectrum per block, so an
  order stays on one line whatever the speed (no smearing in a run-up).
* **Order cut**: the RMS level of one order against RPM, from the block spectra: power summed over three lines (the order's
  line and its neighbours) divided by the window's noise bandwidth: exact for an order on a line, -0.1 dB half a line off.
  Orders closer than three lines (3 x order resolution) leak into each other's cut: choose a finer resolution for them.

All levels are RMS of each line ("spectrum" scaling, as the spectrogram view): 1 Pa RMS reads 94 dB SPL; uncalibrated,
0 dBFS is a full-scale sine.
"""
from __future__ import annotations

import numpy as np
from scipy.signal import get_window, resample_poly, butter, sosfiltfilt

HANN_ENBW = 1.5          # equivalent noise bandwidth of the Hann window, in lines
CUT_HALF_LINES = 1       # half-width of the band summed for an order cut, in lines: an on-line order is exact, half a line off reads -0.1 dB


# ── RPM from a tachometer ──────────────────────────────────────────────────────────────────────────────────────────────────

def tacho_edges(x: np.ndarray, fs: float, level: float | None = None, hysteresis: float = 0.1) -> np.ndarray:
    """Times (s) of the rising edges of a pulse train. `level` (signal units) is the trigger level, default halfway between the
    low and high states (1st and 99th percentiles); `hysteresis` is the fraction of the low-high distance between the two
    trigger levels."""
    x = np.asarray(x, dtype=np.float64)
    lo, hi = np.percentile(x, [1.0, 99.0])
    span = hi - lo
    if not np.isfinite(span) or span <= 0:
        return np.zeros(0)
    mid = (lo + hi) / 2.0 if level is None else float(level)
    h = max(float(hysteresis), 0.0) * span / 2.0
    up, down = mid + h, mid - h
    # Schmitt trigger, vectorised: the state changes only when the signal leaves the band [down, up]
    state = np.full(x.shape, np.nan)
    state[x >= up] = 1.0
    state[x <= down] = 0.0
    idx = np.arange(x.size)
    last = np.maximum.accumulate(np.where(np.isnan(state), -1, idx))
    filled = np.where(last >= 0, state[np.maximum(last, 0)], np.nan)
    rises = np.flatnonzero((filled[1:] == 1.0) & (filled[:-1] == 0.0)) + 1
    if rises.size == 0:
        return np.zeros(0)
    # The edge time: where the signal crosses `mid`, searched back from the sample where it reached `up`
    times = np.empty(rises.size)
    for k, i in enumerate(rises):
        j = i
        while j > 0 and x[j - 1] >= mid:
            j -= 1
        if j == 0:
            times[k] = 0.0
            continue
        a, b = x[j - 1], x[j]
        frac = (mid - a) / (b - a) if b != a else 0.0
        times[k] = (j - 1 + frac) / fs
    return times


def looks_like_tacho(x: np.ndarray, fs: float, max_s: float = 10.0) -> bool:
    """True when x looks like a pulse train (a tachometer): nearly every sample sits at one of two levels and there are at
    least 3 rising edges in the first `max_s` seconds. A sine keeps about half of its samples near its extremes, noise fewer."""
    x = np.asarray(x[: int(max_s * fs)], dtype=np.float64)
    if x.size < 16:
        return False
    lo, hi = np.percentile(x, [0.1, 99.9])
    span = hi - lo
    if not np.isfinite(span) or span <= 0:
        return False
    near_lo = np.mean(x <= lo + 0.15 * span)
    near_hi = np.mean(x >= hi - 0.15 * span)
    if near_lo + near_hi < 0.9 or min(near_lo, near_hi) < 0.003:
        return False
    return tacho_edges(x, fs).size >= 3


def rpm_from_tacho(x: np.ndarray, fs: float, ppr: int = 1, level: float | None = None, hysteresis: float = 0.1,
                   per_revolution: bool = True) -> dict:
    """RPM curve from a tachometer channel. Returns {t, rpm, n_edges, n_dropped}."""
    ppr = max(int(ppr), 1)
    edges = tacho_edges(x, fs, level, hysteresis)
    if edges.size < 3:
        raise ValueError("tacho: fewer than 3 pulses found")
    dt = np.diff(edges)
    # A missed pulse doubles an interval, an extra one splits it: drop intervals far from the median of their neighbours
    k = min(max(2 * ppr + 1, 5), dt.size if dt.size % 2 else dt.size - 1)
    med = _running_median(dt, max(k, 1))
    keep = np.abs(dt - med) <= 0.2 * med
    n_dropped = int(np.sum(~keep))
    tm = (edges[:-1] + edges[1:]) / 2.0
    dt, tm = dt[keep], tm[keep]
    if dt.size < 2:
        raise ValueError("tacho: pulses too irregular")
    if per_revolution and ppr > 1 and dt.size >= ppr:
        # one value per revolution: duration of ppr consecutive intervals (evens out unequal pulse spacing on the shaft)
        n = dt.size // ppr
        dt_rev = dt[: n * ppr].reshape(n, ppr).sum(axis=1)
        t_rev = tm[: n * ppr].reshape(n, ppr).mean(axis=1)
        rpm, t = 60.0 / dt_rev, t_rev
    else:
        rpm, t = 60.0 / (dt * ppr), tm
    return {"t": t, "rpm": rpm, "n_edges": int(edges.size), "n_dropped": n_dropped}


def _running_median(v: np.ndarray, k: int) -> np.ndarray:
    if k <= 1 or v.size < 3:
        return np.full(v.shape, np.median(v))
    from scipy.ndimage import median_filter
    return median_filter(v, size=k, mode="nearest")


# ── RPM from the sound (ridge of a known order) ────────────────────────────────────────────────────────────────────────────

def rpm_from_sound(x: np.ndarray, fs: float, order: float, rpm_min: float, rpm_max: float,
                   frame_s: float | None = None, max_jump_rpm_s: float | None = None) -> dict:
    """RPM curve from the ridge of one order (`order` x shaft frequency) between rpm_min and rpm_max. Returns {t, rpm, strength}
    where strength is the ridge level above the median of the search band (dB), per frame, and the plausibility of the ridge
    (#205): `at_edge` (share of frames on an end of the range), `jumps` (sudden changes of slope), `sub` ({m: share of frames
    with a line at 1/m of the ridge frequency nearly as strong as the ridge itself: the reference order may be a multiple})."""
    if order <= 0 or rpm_min <= 0 or rpm_max <= rpm_min:
        raise ValueError("rpm_from_sound: order > 0 and 0 < rpm_min < rpm_max are required")
    f_lo, f_hi = order * rpm_min / 60.0, order * rpm_max / 60.0
    if f_hi >= fs / 2:
        raise ValueError("rpm_from_sound: order x rpm_max is above the Nyquist frequency")
    x = np.asarray(x, dtype=np.float64)
    # Frame long enough for 4 lines across the lowest frequency of the band, at most 0.5 s
    if frame_s is None:
        frame_s = min(max(8.0 / max(f_hi - f_lo, 1e-9), 4.0 / f_lo, 0.05), 0.5)
    nperseg = int(2 ** np.ceil(np.log2(max(frame_s * fs, 64))))
    nfft = nperseg * 4                       # zero padding: finer search grid (the resolution stays that of the frame)
    hop = max(nperseg // 4, 1)
    if x.size < nperseg:
        raise ValueError("rpm_from_sound: the signal is shorter than one analysis frame")
    win = get_window("hann", nperseg)
    starts = np.arange(0, x.size - nperseg + 1, hop)
    f = np.fft.rfftfreq(nfft, 1.0 / fs)
    band = np.flatnonzero((f >= f_lo) & (f <= f_hi))
    if band.size < 3:
        raise ValueError("rpm_from_sound: the search band is too narrow")
    P = np.empty((starts.size, band.size))
    for i0 in range(0, starts.size, 256):                 # blocks of frames: bounded memory
        s = starts[i0:i0 + 256]
        frames = np.stack([x[a:a + nperseg] for a in s]) * win
        spec = np.abs(np.fft.rfft(frames, n=nfft, axis=1))[:, band]
        P[i0:i0 + s.size] = 20.0 * np.log10(np.maximum(spec, 1e-12))
    t = (starts + nperseg / 2.0) / fs
    # Viterbi: maximise the summed level along the path; a jump costs in proportion to its size beyond the allowed one
    df = f[1] - f[0]
    dt_frame = hop / fs
    if max_jump_rpm_s is None:
        max_jump_rpm_s = (rpm_max - rpm_min) / 2.0          # half the search range per second
    allowed = max(int(np.ceil(order * max_jump_rpm_s / 60.0 * dt_frame / df)), 1)
    nb = band.size
    score = P[0].copy()
    back = np.zeros((starts.size, nb), dtype=np.int32)
    offs = np.arange(-allowed, allowed + 1)
    pen = 0.5 * np.abs(offs) / allowed                       # dB per step, small: continuity without hiding a real change
    for i in range(1, starts.size):
        best = np.full(nb, -np.inf)
        arg = np.zeros(nb, dtype=np.int32)
        for o, p in zip(offs, pen):
            src = np.arange(nb) - o
            ok = (src >= 0) & (src < nb)
            cand = np.full(nb, -np.inf)
            cand[ok] = score[src[ok]] - p
            better = cand > best
            best[better] = cand[better]
            arg[better] = src[better]
        score = best + P[i]
        back[i] = arg
    path = np.empty(starts.size, dtype=np.int64)
    path[-1] = int(np.argmax(score))
    for i in range(starts.size - 1, 0, -1):
        path[i - 1] = back[i, path[i]]
    # Parabolic refinement around each ridge line
    fr = np.empty(starts.size)
    for i, k in enumerate(path):
        if 0 < k < nb - 1:
            a, b, c = P[i, k - 1], P[i, k], P[i, k + 1]
            den = a - 2 * b + c
            d = 0.5 * (a - c) / den if den != 0 else 0.0
            fr[i] = f[band[k]] + float(np.clip(d, -0.5, 0.5)) * df
        else:
            fr[i] = f[band[k]]
    strength = P[np.arange(starts.size), path] - np.median(P, axis=1)
    rpm = fr / order * 60.0
    out = {"t": t, "rpm": rpm, "strength": strength}
    out.update(ridge_plausibility(x, fs, starts, nperseg, nfft, win, fr, rpm, rpm_min, rpm_max))
    return out


SUB_RATIOS = (2, 3)


def ridge_plausibility(x: np.ndarray, fs: float, starts: np.ndarray, nperseg: int, nfft: int, win: np.ndarray, fr: np.ndarray,
                       rpm: np.ndarray, rpm_min: float, rpm_max: float, n_frames: int = 120) -> dict:
    """How far a ridge can be trusted as the reference order (#205). `at_edge`: share of frames on an end of the RPM range (the
    ridge was cut by the range: wrong order or range). `jumps`: changes of slope worth 10 % of the speed between two frames
    (a shaft does not do that: the ridge switched order). `sub[m]`: share of frames (up to `n_frames`, evenly spread) where
    the full spectrum has a line at fr/m no more than 10 dB under the ridge and 15 dB over the local floor: the ridge may be
    order m·k of a shaft whose order k is the one at fr/m, so the RPM would be 1/m of what it reads."""
    at_edge = float(np.mean((rpm <= rpm_min * 1.01) | (rpm >= rpm_max * 0.99))) if rpm.size else 0.0
    jumps = int(np.sum(np.abs(np.diff(rpm, 2)) > 0.1 * rpm[1:-1])) if rpm.size > 2 else 0
    pick = np.unique(np.linspace(0, starts.size - 1, min(n_frames, starts.size)).round().astype(int))
    f = np.fft.rfftfreq(nfft, 1.0 / fs)
    df = f[1] - f[0]
    reach = max(int(round(1.5 * fs / nperseg / df)), 1)           # ± 1.5 resolution lines around a frequency
    hits = {m: 0 for m in SUB_RATIOS}
    used = 0
    for i in pick:
        spec = 20.0 * np.log10(np.maximum(np.abs(np.fft.rfft(x[starts[i]:starts[i] + nperseg] * win, n=nfft)), 1e-12))

        def level(fq: float) -> float:
            k = int(round(fq / df))
            return float(np.max(spec[max(k - reach, 0):k + reach + 1]))
        fq = float(fr[i])
        lo_k = max(int(fq / max(SUB_RATIOS) * 0.5 / df), 1)
        hi_k = min(int(fq * 1.5 / df) + 1, spec.size)
        if hi_k - lo_k < 8:
            continue
        floor = float(np.median(spec[lo_k:hi_k]))
        lr = level(fq)
        used += 1
        for m in SUB_RATIOS:
            ls = level(fq / m)
            if ls >= lr - 10.0 and ls - floor >= 15.0 and fq / m > 2 * df * reach:
                hits[m] += 1
    sub = {m: (hits[m] / used if used else 0.0) for m in SUB_RATIOS}
    return {"at_edge": at_edge, "jumps": jumps, "sub": sub}


# ── Shaft angle and resampling ─────────────────────────────────────────────────────────────────────────────────────────────

def rpm_at(t: np.ndarray, t_rpm: np.ndarray, rpm: np.ndarray) -> np.ndarray:
    """RPM at times t: linear between the curve's points, held flat beyond its ends."""
    return np.interp(t, t_rpm, rpm)


def shaft_revolutions(n: int, fs: float, t_rpm: np.ndarray, rpm: np.ndarray) -> np.ndarray:
    """Shaft angle in revolutions at each sample (integral of RPM/60, trapezoids), from 0 at the first sample."""
    t = np.arange(n) / fs
    r = rpm_at(t, t_rpm, rpm) / 60.0
    rev = np.empty(n)
    rev[0] = 0.0
    np.cumsum((r[1:] + r[:-1]) * (0.5 / fs), out=rev[1:])
    return rev


def angular_resample(x: np.ndarray, fs: float, t_rpm: np.ndarray, rpm: np.ndarray, max_order: float,
                     max_samples: int = 16_000_000) -> tuple[np.ndarray, int, np.ndarray, float]:
    """The signal at constant shaft-angle steps. Returns (y, samples per revolution, RPM at each new sample, f_cut).

    Samples per revolution (spr): a power of two, enough for the highest order at the highest speed to stay below the angle
    Nyquist at the lowest speed (spr >= 2 x max_order x rpm_max / rpm_min, at least 2.56 x max_order), at most 4096 and within
    `max_samples`. Before resampling the signal is low-passed at f_cut, 90 % of the angle Nyquist at the lowest speed, so
    nothing folds onto the orders; when spr had to be capped, an order above f_cut at some speed is not measured there
    (`order_blocks` leaves it empty). The time signal is upsampled 4x so that linear interpolation is accurate."""
    x = np.asarray(x, dtype=np.float64)
    rpm_lo, rpm_hi = float(np.min(rpm)), float(np.max(rpm))
    if rpm_lo <= 0:
        raise ValueError("the RPM curve must be positive")
    revs = float(np.trapezoid(rpm_at(np.arange(0, x.size, max(x.size // 4000, 1)) / fs, t_rpm, rpm) / 60.0,
                              dx=max(x.size // 4000, 1) / fs))
    need = max(2.56 * max_order, 2.0 * max_order * rpm_hi / rpm_lo / 0.9)
    spr = int(2 ** np.ceil(np.log2(need)))
    spr = min(spr, 4096)
    while spr > 16 and revs * spr > max_samples:
        spr //= 2
    if spr < 2.56 * max_order:
        raise ValueError("too many revolutions for this highest order (lower the highest order or analyse a shorter section)")
    f_cut = 0.45 * spr * rpm_lo / 60.0
    if f_cut < fs / 2 * 0.95:
        sos = butter(8, f_cut, btype="low", fs=fs, output="sos")
        x = sosfiltfilt(sos, x)
    else:
        f_cut = fs / 2
    rev = shaft_revolutions(x.size, fs, t_rpm, rpm)           # at the original rate: the angle is smooth
    n_out = int(np.floor(rev[-1] * spr))
    if n_out < 2 * spr:
        raise ValueError("fewer than 2 revolutions in the signal")
    up = 4
    xu = resample_poly(x, up, 1)
    del x
    y = np.empty(n_out)
    t_out = np.empty(n_out)
    chunk = 1 << 20                                           # in pieces: bounded memory for the index arrays
    idx = np.arange(rev.size, dtype=np.float64)
    for a in range(0, n_out, chunk):
        grid = np.arange(a, min(a + chunk, n_out)) / spr      # revolutions
        pos = np.interp(grid, rev, idx) * up                  # fractional sample of the upsampled signal at each angle step
        i = np.minimum(pos.astype(np.int64), xu.size - 2)
        f = pos - i
        y[a:a + grid.size] = xu[i] * (1.0 - f) + xu[i + 1] * f
        t_out[a:a + grid.size] = pos / (fs * up)
    return y, spr, rpm_at(t_out, t_rpm, rpm), float(f_cut)


# ── Maps ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────

def rpm_bins(rpm_values: np.ndarray, step: float | None) -> tuple[np.ndarray, float]:
    lo, hi = float(np.min(rpm_values)), float(np.max(rpm_values))
    if step is None or step <= 0:
        raw = max((hi - lo) / 80.0, 1.0)
        nice = np.array([1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000])
        step = float(nice[np.searchsorted(nice, raw)] if raw <= nice[-1] else raw)
    first = np.floor(lo / step) * step
    centres = np.arange(first, hi + step, step)
    return centres, float(step)


_NICE_STEPS = np.array([1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000])


def auto_rpm_step(rpm_curve: np.ndarray, block_rpm: np.ndarray) -> float:
    """The automatic RPM step of the order analysis (#223): the usual ~80 steps over the range, but never finer than the RPM change
    between two consecutive order blocks (90th percentile), so every step of a fast run-up holds at least one block (no empty
    cells between filled ones in the order cuts)."""
    base = rpm_bins(np.asarray(rpm_curve, float), None)[1]
    d = np.abs(np.diff(np.asarray(block_rpm, float)))
    need = float(np.percentile(d, 90)) if d.size else 0.0
    want = max(base, need)
    return float(_NICE_STEPS[np.searchsorted(_NICE_STEPS, want)] if want <= _NICE_STEPS[-1] else np.ceil(want))


def _bin_power(rows_rpm: np.ndarray, rows_pow: np.ndarray, centres: np.ndarray, step: float) -> np.ndarray:
    """Mean power of the rows that fall in each RPM step (NaN where none does)."""
    k = np.clip(np.round((rows_rpm - centres[0]) / step).astype(int), 0, centres.size - 1)
    out = np.zeros((centres.size, rows_pow.shape[1]))
    cnt = np.bincount(k, minlength=centres.size).astype(float)
    np.add.at(out, k, rows_pow)
    with np.errstate(invalid="ignore", divide="ignore"):
        out = out / cnt[:, None]
    out[cnt == 0] = np.nan
    return out


def rpm_frequency_map(x: np.ndarray, fs: float, t_rpm: np.ndarray, rpm: np.ndarray, nfft: int = 4096,
                      overlap: float = 0.75, rpm_step: float | None = None, fmax: float | None = None) -> dict:
    """Mean-square level of each frequency line per RPM step (Hann, "spectrum" scaling)."""
    x = np.asarray(x, dtype=np.float64)
    nfft = int(min(nfft, x.size))
    hop = max(int(nfft * (1 - overlap)), 1)
    win = get_window("hann", nfft)
    scale = 2.0 / np.sum(win) ** 2
    starts = np.arange(0, x.size - nfft + 1, hop)
    f = np.fft.rfftfreq(nfft, 1.0 / fs)
    fmax = min(fmax or fs / 2, fs / 2)
    nf = int(np.searchsorted(f, fmax, side="right"))
    t_mid = (starts + nfft / 2.0) / fs
    frame_rpm = rpm_at(t_mid, t_rpm, rpm)
    pw = np.empty((starts.size, nf))
    for i0 in range(0, starts.size, 128):
        s = starts[i0:i0 + 128]
        X = np.fft.rfft(np.stack([x[a:a + nfft] for a in s]) * win, axis=1)[:, :nf]
        pw[i0:i0 + s.size] = scale * np.abs(X) ** 2
    pw[:, 0] /= 2.0
    centres, step = rpm_bins(frame_rpm, rpm_step)
    return {"rpm": centres, "f": f[:nf], "power": _bin_power(frame_rpm, pw, centres, step), "rpm_step": step,
            "df": fs / nfft}


def order_blocks(y: np.ndarray, spr: int, rpm_y: np.ndarray, order_resolution: float = 0.125, max_order: float = 20.0,
                 overlap: float = 0.5, f_cut: float | None = None) -> dict:
    """Spectra of blocks of 1/order_resolution revolutions of the angle-domain signal. Returns {order, rpm, power}
    (power per block and order line, "spectrum" scaling, Hann)."""
    n_rev = max(int(round(1.0 / order_resolution)), 1)
    nb = n_rev * spr
    if y.size < nb:
        raise ValueError("fewer revolutions than one analysis block (coarser order resolution or a longer signal)")
    hop = max(int(nb * (1 - overlap)), 1)
    starts = np.arange(0, y.size - nb + 1, hop)
    win = get_window("hann", nb)
    scale = 2.0 / np.sum(win) ** 2
    orders = np.fft.rfftfreq(nb, 1.0 / spr)                   # cycles per revolution
    no = int(np.searchsorted(orders, max_order + CUT_HALF_LINES / n_rev, side="right"))
    pw = np.empty((starts.size, no))
    for i0 in range(0, starts.size, 64):
        s = starts[i0:i0 + 64]
        X = np.fft.rfft(np.stack([y[a:a + nb] for a in s]) * win, axis=1)[:, :no]
        pw[i0:i0 + s.size] = scale * np.abs(X) ** 2
    pw[:, 0] /= 2.0
    blk_rpm = np.array([float(np.mean(rpm_y[a:a + nb])) for a in starts])
    if f_cut is not None:
        # lines above the low-pass at the block's highest speed were removed before resampling: not measured
        blk_hi = np.array([float(np.max(rpm_y[a:a + nb])) for a in starts])
        pw[orders[:no][None, :] * blk_hi[:, None] / 60.0 > 0.95 * f_cut] = np.nan
    return {"order": orders[:no], "rpm": blk_rpm, "power": pw, "order_resolution": 1.0 / n_rev}


def order_cut(blocks: dict, order: float) -> np.ndarray:
    """Mean-square value of one order in each block: power over its line and the two next to it / the window's noise bandwidth."""
    o = blocks["order"]
    k = int(np.argmin(np.abs(o - order)))
    lo, hi = max(k - CUT_HALF_LINES, 0), min(k + CUT_HALF_LINES + 1, o.size)
    return blocks["power"][:, lo:hi].sum(axis=1) / HANN_ENBW     # NaN where the order was not measured


def level_db(power: np.ndarray, ref: float) -> np.ndarray:
    with np.errstate(divide="ignore", invalid="ignore"):
        return 10.0 * np.log10(np.maximum(power, 1e-30) / (ref * ref))
