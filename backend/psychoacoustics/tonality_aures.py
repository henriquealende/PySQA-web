"""
Tonality of Aures (1985), built on the tone extraction of Terhardt, Stoll and Seewann (1982).
Part of PySQA Web, licensed under the GNU Affero General Public License v3.0 (see LICENSE).

This is a NumPy port of ``Tonality_Aures1985.m`` of the SQAT toolbox (https://github.com/ggrecow/SQAT, main branch as of
December 2026), which is under the GNU General Public License v3.0 (section 13 of both licences allows the combination):

    Authors: Gil Felix Greco (2020, 2023, 2025); Sergio Aguirre and Gil Felix Greco (September 2026).
    This file is part of the SQAT toolbox and is subject to the GPL-3.0 license. It is provided "as is", WITHOUT WARRANTY
    OF ANY KIND, express or implied, including but not limited to the warranties of MERCHANTABILITY and FITNESS FOR A
    PARTICULAR PURPOSE.

References:
    W. Aures (1985), "Berechnungsverfahren fuer den sensorischen Wohlklang beliebiger Schallsignale", Acustica 59, 130-141.
    E. Terhardt, G. Stoll, M. Seewann (1982), "Algorithm for extraction of pitch and pitch salience from complex tonal
    signals", J. Acoust. Soc. Am. 71, 679-688.
    S. Hastings (2004), PhD thesis, Purdue University, appendix A.3.8 (FindBand_V: the geometry of the narrow band search).

The model, per frame of 250 ms (Hann, 50 % overlap, 4 Hz resolution):
    K = C * w_T^0.29 * w_Gr^0.79,   w_T = sqrt(sum_i (w1' w2' w3')^2),   w_Gr = 1 - N_noise / N_total
where w1 weights the bandwidth of each tonal component, w2 its frequency, w3 its level excess over masking (Terhardt) and N
is the stationary loudness ISO 532-1 of the frame with and without the tonal components. A 1 kHz tone at 60 dB SPL is 1 t.u.

What changed in the port:
    * the signal is resampled to 48 kHz whatever its rate (SQAT keeps 44.1 and 48 kHz and resamples the rest to 44.1 kHz):
      the frame then always has an even number of samples and the spectrum always goes back to the time domain whole;
    * only complete frames are analysed (SQAT drops the last column of MATLAB's ``buffer``), and the time of a frame is its
      centre (SQAT gives its first sample);
    * the stationary loudness of each frame is MoSQITo's ``loudness_zwst`` (ISO 532-1) instead of SQAT's own;
    * the constant C is taken from SQAT (1.1055), which this port reproduces within the validation tolerance.
Indices are 0-based; every other step follows the original line by line.
"""

from __future__ import annotations

from typing import Any, Dict, List, Tuple

import numpy as np

FS = 48000
FRAME_S = 0.25
F_MIN = 20.0
F_MAX = 5000.0
THRESHOLD_DB = 7.0
C_AURES = 1.1055
TINY = 1e-99
P_REF2 = 4e-10
MIN_S = 2 * FRAME_S      # at least two frames


class AuresInputError(ValueError):
    """Raised for an input the model cannot analyse (too short, not finite)."""


def _bark(f):
    f = np.asarray(f, dtype=float) / 1000.0
    return 13.0 * np.arctan(0.76 * f) + 3.5 * np.arctan((f / 7.5) ** 2)


def _threshold_db(f):
    f = np.asarray(f, dtype=float) / 1000.0
    return 3.64 * f ** -0.8 - 6.5 * np.exp(-0.6 * (f - 3.3) ** 2) + 1e-3 * f ** 4


def _find_sinusoids(spl, lo, hi, df, threshold):
    """Terhardt et al. (1982), eq. (1) and (2): local maxima at least `threshold` dB above the bins 25 and 37.5 Hz away."""
    k2 = max(int(round(25.0 / df)), 1)
    k3 = max(int(round(37.5 / df)), 2)
    out = []
    n = len(spl)
    for j in range(lo, hi + 1):
        if j - k3 < 0 or j + k3 > n - 1:
            continue
        s = spl[j]
        if (s > spl[j - 1] and s >= spl[j + 1] and s - spl[j - k3] >= threshold and s - spl[j - k2] >= threshold
                and s - spl[j + k2] >= threshold and s - spl[j + k3] >= threshold):
            out.append(j - lo)
    return np.asarray(out, dtype=int)


def _interp_pair(y0, y1, x0, x1, y):
    """MATLAB interp1 on two points with the levels as abscissa (NaN when they are equal or y is outside)."""
    if y1 == y0:
        return np.nan
    lo, hi = min(y0, y1), max(y0, y1)
    if y < lo or y > hi:
        return np.nan
    return x0 + (x1 - x0) * (y - y0) / (y1 - y0)


def _find_narrowband(spl, f, threshold, fmin, fmax):
    """Aures (1985) 2.3.2 regions narrower than a critical band, with the geometry of Hastings' FindBand_V (see SQAT)."""
    spl = np.asarray(spl, dtype=float)
    n_bins = len(spl)
    df = f[1] - f[0]
    min_peak, max_count, fraction, pct_below, bwt = 0.0, 20, 0.5, 0.1, 3
    side = (bwt - 1) // 2

    lin = 10.0 ** (spl / 10.0)
    yav = spl.copy()
    csum = np.convolve(lin, np.ones(bwt), mode="valid")          # sums of bins k-side..k+side for k = side..n-1-side
    yav[side:n_bins - side] = 10 * np.log10(csum) - 10 * np.log10(bwt)

    ysearch = yav.copy()
    ysearch[(f < fmin) | (f > fmax)] = -100.0
    taken = np.zeros(n_bins, dtype=bool)
    ywork = spl.copy()
    z_all = _bark(f)
    found: List[Tuple[float, float, float, np.ndarray, np.ndarray]] = []

    for _ in range(max_count):
        peak = int(np.argmax(ysearch))
        ymax = ysearch[peak]
        if ymax < min_peak:
            break
        lflag = rflag = False
        ink = 0
        while True:
            ink += 1
            if peak - ink < 0:
                left = 0; break
            if yav[peak - ink] + 3 < ymax:
                left = peak - ink; break
            if taken[peak - ink]:
                left = peak - ink; lflag = True; break
        ink = 0
        while True:
            ink += 1
            if peak + ink > n_bins - 1:
                right = n_bins - 1; break
            if yav[peak + ink] + 3 < ymax:
                right = peak + ink; break
            if taken[peak + ink]:
                right = peak + ink; rflag = True; break

        if f[left] < 500:
            start_left = left - int(round(fraction * 100 / df))
        else:
            start_left = left - int(round(fraction * 0.2 * f[left] / df))
        start_left = max(start_left, 0)
        if lflag:
            left_region = left
        else:
            tmp = np.sort(yav[start_left:left + 1])
            ti = max(int(np.floor(pct_below * len(tmp))) - 1, 1)     # MATLAB index, 1-based
            floor_l = tmp[ti - 1]
            left_region = start_left
            for k in range(left, start_left - 1, -1):
                if taken[k]:
                    left_region = k + 1; break
                if yav[k] <= floor_l:
                    left_region = k; break

        if f[right] < 500:
            stop_right = right + int(round(fraction * 100 / df))
        else:
            stop_right = right + int(round(fraction * 0.2 * f[right] / df))
        stop_right = min(stop_right, n_bins - 1)
        if rflag:
            right_region = right
        else:
            tmp = np.sort(yav[right:stop_right + 1])
            ti = max(int(np.floor(pct_below * len(tmp))) - 1, 1)
            floor_r = tmp[ti - 1]
            right_region = stop_right
            for k in range(right, stop_right + 1):
                if taken[k]:
                    right_region = k - 1; break
                if yav[k] <= floor_r:
                    right_region = k; break

        taken[left_region:right_region + 1] = True
        ysearch[left_region:right_region + 1] = -100.0

        idx = np.arange(left_region, right_region + 1)
        span = max(right_region - left_region, 1)
        bridge = ywork[left_region] + (ywork[right_region] - ywork[left_region]) * (idx - left_region) / span

        fc = np.sqrt(f[left] * f[right]) if f[left] > 0 else 0.0
        bwp = f[right] - f[left]
        cbw = 25 + 75 * (1 + 1.4 * (fc / 1000) ** 2) ** 0.69
        if fc <= 0 or bwp <= 0 or bwp >= cbw:
            continue

        zc = _bark(fc)
        own = (z_all >= zc - 0.5) & (z_all <= zc + 0.5)
        low = (z_all >= zc - 1.5) & (z_all < zc - 0.5)
        upp = (z_all > zc + 0.5) & (z_all <= zc + 1.5)
        if not low.any() or not upp.any():
            continue
        l_own = 10 * np.log10(np.sum(10 ** (ywork[own] / 10)))
        l_low = 10 * np.log10(np.sum(10 ** (ywork[low] / 10)))
        l_upp = 10 * np.log10(np.sum(10 ** (ywork[upp] / 10)))
        if not (l_own - l_low >= threshold and l_own - l_upp >= threshold):
            continue

        in_half = (idx >= left) & (idx <= right)
        p_old = np.sum(10 ** (ywork[left:right + 1] / 10))
        p_new = np.sum(10 ** (bridge[in_half] / 10))
        if p_old <= p_new:
            continue

        preg = 10 ** (ywork[idx] / 10) - 10 ** (bridge / 10)
        preg[preg < 0] = 0
        if preg.sum() <= 0:
            continue
        freg = f[idx]
        cw = np.cumsum(preg) / preg.sum() + np.arange(1, len(preg) + 1) * 1e-12
        flo90 = _interp_extrap(cw, freg, 0.05)
        fhi90 = _interp_extrap(cw, freg, 0.95)
        wrms = (fhi90 - flo90) / 0.9

        ywork[left_region:right_region + 1] = bridge
        found.append((float(fc), float(wrms), float(10 * np.log10(p_old - p_new)), idx, bridge))

    return found


def _interp_extrap(x, y, xq):
    """MATLAB interp1(x, y, xq, 'linear', 'extrap') for increasing x."""
    if len(x) == 1:
        return float(y[0])
    if xq <= x[0]:
        i = 0
    elif xq >= x[-1]:
        i = len(x) - 2
    else:
        i = int(np.searchsorted(x, xq) - 1)
    return float(y[i] + (y[i + 1] - y[i]) * (xq - x[i]) / (x[i + 1] - x[i]))


def _spl_excess(freq, lnoise, tone_f, tone_l, exact_bins):
    """Level excess of each component over noise, the other components and the threshold (Terhardt et al. 1982, eq. 4-7)."""
    intensity = 10 ** (lnoise / 10)
    tone_bark = _bark(tone_f)
    spec_bark = _bark(freq)
    n_tones = len(tone_f)
    lx = np.zeros(n_tones)
    for i in range(n_tones):
        idx_cb = (spec_bark >= tone_bark[i] - 0.5) & (spec_bark <= tone_bark[i] + 0.5)
        hit = np.flatnonzero(spec_bark == tone_bark[i]) if exact_bins[i] else np.array([], dtype=int)
        if hit.size:
            k = int(hit[0])
            idx_cb[max(k - 2, 0):k + 3] = False
        egr = intensity[idx_cb].sum()
        sumlo = sumhi = 1e-99
        for j in range(n_tones):
            if j < i:
                s = -24 - 230.0 / tone_f[j] + 0.2 * tone_l[j]
                sumlo += 10 ** ((tone_l[j] - s * (tone_bark[j] - tone_bark[i])) / 20)
            elif j > i:
                sumhi += 10 ** ((tone_l[j] - 27.0 * (tone_bark[j] - tone_bark[i])) / 20)
        aek = sumlo + sumhi
        ehs = 10 ** (_threshold_db(tone_f[i]) / 10)
        if n_tones == 1:
            lxi = tone_l[i] - 10 * np.log10(egr + ehs)
        else:
            lxi = tone_l[i] - 10 * np.log10(aek ** 2 + egr + ehs)
        if lxi > 0:
            lx[i] = lxi
    return lx


def _tonal_weighting(bw, fc, lx, wfoot):
    wtrue = np.sqrt(np.maximum(bw ** 2 - wfoot ** 2, 0))
    dz = _bark(fc + wtrue / 2) - _bark(fc - wtrue / 2)
    w1 = 0.13 / (dz + 0.13)
    w2 = (1.0 / np.sqrt(1 + 0.2 * (fc / 700 + 700 / fc) ** 2)) ** 0.29
    w3 = (1 - np.exp(-lx / 15)) ** 0.29
    ww = w1 ** (1 / 0.29) * w2 ** (1 / 0.29) * w3 ** (1 / 0.29)
    return float(np.sqrt(np.sum(ww ** 2)))


LOUD_BATCH = 32          # frames whose loudness is computed together (one filter design for all of them)


def _loudness(frames: np.ndarray, field_type: str) -> np.ndarray:
    """Stationary loudness ISO 532-1 of each column, the same steps as MoSQITo's ``loudness_zwst`` on a 2-D array."""
    from mosqito.sound_level_meter import noct_spectrum
    from mosqito.sq_metrics.loudness.loudness_zwst._main_loudness import _main_loudness
    from mosqito.sq_metrics.loudness.loudness_zwst._calc_slopes import _calc_slopes
    from mosqito.utils import amp2db
    spec, _ = noct_spectrum(frames, FS, fmin=24, fmax=12600)
    n, _ = _calc_slopes(_main_loudness(amp2db(spec, ref=2e-5), field_type))
    return np.atleast_1d(np.asarray(n, dtype=float))


def _frame(x, window, fftgain, enbw, freq, lo, hi, df):
    """Tonal weighting, number of components, windowed frame and the same frame without its tonal components
    (None when the frame has no tonal component). The loudness weighting is computed afterwards, for many frames at once."""
    n = len(x)
    y = window * x
    spec = np.fft.fft(y)
    spl = 10 * np.log10((np.abs(spec * fftgain) ** 2 + TINY) / P_REF2)
    splcrop = spl[lo:hi + 1]
    fcrop = freq[lo:hi + 1]

    tidx = _find_sinusoids(spl, lo, hi, df, THRESHOLD_DB)
    tone_l = splcrop[tidx]
    tone_f = fcrop[tidx]
    bw = np.ones(len(tidx))
    for i in range(len(tidx)):
        hafmax = tone_l[i] - 3
        idx = int(np.argmin(np.abs(freq - tone_f[i])))
        below = np.flatnonzero(spl[:idx + 1] < hafmax)
        r1 = int(below[-1]) if below.size else 3
        if r1 < 3:
            r1 = 3                                   # MATLAB idxrng1 < 4 -> 4 (1-based)
        above = np.flatnonzero(spl[idx + 1:] < hafmax)
        if not above.size:
            bw[i] = 1.0
            continue
        r2 = int(above[0]) + idx + 1
        flow = _interp_pair(spl[r1], spl[r1 + 1], freq[r1], freq[r1 + 1], hafmax)
        fhigh = _interp_pair(spl[r2 - 1], spl[r2], freq[r2 - 1], freq[r2], hafmax)
        b = fhigh - flow
        bw[i] = 1.0 if (not np.isfinite(b) or b == 0) else b
    bw_notch = np.maximum(bw, 4 * df)

    n_half = (n + 2) // 2
    regions = _find_narrowband(spl[:n_half], freq[:n_half], THRESHOLD_DB, F_MIN, F_MAX)
    nb_f = np.array([r[0] for r in regions])
    nb_bw = np.array([r[1] for r in regions])
    nb_l = np.array([r[2] for r in regions]) - 10 * np.log10(enbw)

    keep = np.ones(len(tidx), dtype=bool)
    for r in regions:
        keep &= ~((tone_f >= freq[r[3][0]]) & (tone_f <= freq[r[3][-1]]))
    tone_l, tone_f, bw, bw_notch = tone_l[keep], tone_f[keep], bw[keep], bw_notch[keep]
    pos = tone_l > 0
    tone_l, tone_f, bw, bw_notch = tone_l[pos], tone_f[pos], bw[pos], bw_notch[pos]

    if not len(tone_f) and not len(regions):
        return None

    ss = spec[:n_half].copy()
    fss = np.arange(n_half) * FS / n
    for i in range(len(tone_f)):
        lo_i = np.flatnonzero(fss >= tone_f[i] - bw_notch[i] / 2)
        up_i = np.flatnonzero(fss >= tone_f[i] + bw_notch[i] / 2)
        il = int(lo_i[0]) if lo_i.size else 0
        iu = int(up_i[0]) if up_i.size else n_half - 1
        nxt = min(iu + 1, n_half - 1)
        if il == 0:
            magn = 0.5 * (abs(ss[il]) + abs(ss[nxt]))
        else:
            magn = 0.5 * (abs(ss[il - 1]) + abs(ss[nxt]))
        ss[il:iu + 1] = magn * np.exp(1j * np.angle(ss[il:iu + 1]))

    wfoot = np.full(len(tone_f), 1.43 * df)
    exact = np.ones(len(tone_f), dtype=bool)
    for r in regions:
        rr, bridge = r[3], r[4]
        magn = np.sqrt(10 ** (bridge / 10) * P_REF2) / fftgain
        ss[rr] = magn * np.exp(1j * np.angle(ss[rr]))
    if len(regions):
        tone_f = np.concatenate([tone_f, nb_f])
        tone_l = np.concatenate([tone_l, nb_l])
        bw = np.concatenate([bw, nb_bw])
        wfoot = np.concatenate([wfoot, np.full(len(regions), 2.667 * df)])
        exact = np.concatenate([exact, np.zeros(len(regions), dtype=bool)])
        order = np.argsort(tone_f, kind="stable")
        tone_f, tone_l, bw, wfoot, exact = tone_f[order], tone_l[order], bw[order], wfoot[order], exact[order]

    spl_noise = 10 * np.log10((np.abs(ss) * fftgain) ** 2 / P_REF2 + TINY)
    filtered = np.fft.irfft(ss, n=n)

    lnoise = np.interp(fcrop, fss, spl_noise)
    lx = _spl_excess(fcrop, lnoise, tone_f, tone_l, exact)
    w_t = _tonal_weighting(bw, tone_f, lx, wfoot)
    return w_t, (tone_f, lx), y, filtered


def tonality_aures(p: np.ndarray, fs: int, field_type: str = "free") -> Dict[str, Any]:
    """Aures tonality of a signal in pascals. `field_type` ("free" or "diffuse") goes to the ISO 532-1 loudness of w_Gr."""
    x = np.asarray(p, dtype=float).ravel()
    if not np.all(np.isfinite(x)):
        raise AuresInputError("not_finite")
    if fs != FS:
        from math import gcd
        from scipy.signal import resample_poly
        g = gcd(int(fs), FS)
        x = resample_poly(x, FS // g, int(fs) // g)
    n = int(round(FS * FRAME_S))
    if len(x) < 2 * n:
        raise AuresInputError(f"too_short:{MIN_S}")
    hop = n - int(round(0.5 * n))
    window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(1, n + 1) / (n + 1))   # MATLAB hann(N)
    fftgain = np.sqrt(2) / (n * window.mean())
    enbw = n * np.sum(window ** 2) / np.sum(window) ** 2
    freq = FS * np.arange(n) / n
    lo = int(np.ceil(1 + F_MIN * n / FS)) - 1
    hi = int(np.ceil(1 + F_MAX * n / FS)) - 1
    df = freq[lo + 1] - freq[lo]
    ft = "diffuse" if str(field_type).lower() == "diffuse" else "free"

    starts = np.arange(0, len(x) - n + 1, hop)
    m = len(starts)
    k = np.zeros(m); wt = np.zeros(m); wg = np.zeros(m); nc = np.zeros(m, dtype=int)
    comps: Dict[int, Tuple[np.ndarray, np.ndarray]] = {}
    pending: List[Tuple[int, np.ndarray, np.ndarray]] = []

    def flush():
        if not pending:
            return
        cols = np.stack([p_[1] for p_ in pending] + [p_[2] for p_ in pending], axis=1)
        loud = _loudness(cols, ft)
        half = len(pending)
        for j, (i, _, _) in enumerate(pending):
            n_total, n_noise = loud[j], loud[half + j]
            # filtering the tones out may raise the noise slightly: then the frame is not tonal (w_Gr = 0), as in SQAT
            wg[i] = max(1 - n_noise / n_total, 0.0) if n_total > 0 else 0.0
            k[i] = abs(C_AURES * wt[i] ** 0.29 * wg[i] ** 0.79)
        pending.clear()

    for i, s in enumerate(starts):
        res = _frame(x[s:s + n], window, fftgain, enbw, freq, lo, hi, df)
        if res is None:
            continue
        wt[i], comps[i], y, filtered = res
        nc[i] = len(comps[i][0])
        pending.append((i, y, filtered))
        if len(pending) >= LOUD_BATCH:
            flush()
    flush()
    t = (starts + n / 2) / FS

    # The components of the most tonal frame, with their level excess over masking: what made the tonality there
    top = int(np.argmax(k))
    cf, clx = comps.get(top, (np.zeros(0), np.zeros(0)))
    return {
        "global": round(float(np.mean(k)), 4),
        "unit": "tu",
        "x_axis": [round(float(v), 2) for v in cf],
        "x_label": "Frequency (Hz)",
        "y_axis": [round(float(v), 2) for v in clx],
        "y_label": "Level excess of each component, most tonal frame (dB)",
        "y_unit": "dB",
        "plot_type": "stem",
        "x_scale": "log",
        "prominent": [bool(v > 0) for v in clx],
        "top_frame_s": round(float(t[top]), 3),
        "time_data": {"t": t.tolist(), "values": k.tolist()},
        "tonal_weighting": wt.tolist(),
        "loudness_weighting": wg.tolist(),
        "components": nc.tolist(),
        "k_max": round(float(k.max()), 4),
    }
