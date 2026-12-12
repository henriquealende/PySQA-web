"""
Modulation spectrum per critical band: how deep the envelope of each band is modulated, against the modulation frequency.
Part of PySQA Web, licensed under the GNU Affero General Public License v3.0 (see LICENSE).

It is the diagnosis behind roughness (modulations around 70 Hz) and fluctuation strength (around 4 Hz): which band is modulated,
at which rate and how deeply. It is an analysis, not a standardized metric.

Method
------
1. Each of the 24 critical bands of Zwicker (centre and width from Zwicker & Terhardt / Fastl & Zwicker, table 6.1) is isolated by
   complex demodulation: the signal is multiplied by exp(-j 2 pi fc t) and low-passed (4th-order Butterworth, cut-off half the critical
   bandwidth), which is a band-pass filter one critical band wide centred at fc. The magnitude of the result is the Hilbert envelope
   of the band. The filters run block by block with their state carried over, so memory does not grow with the length of the file.
2. The envelope is low-passed (8th-order Butterworth at 400 Hz) and decimated to 1 kHz.
3. Its amplitude spectrum is taken with a flat-top window (amplitude-correct for a sinusoidal modulation wherever it falls between
   bins), averaged over 4 s blocks with 50 % overlap (one block of the whole signal when it is shorter), and divided by the mean of
   the envelope. The first and last 0.1 s of every envelope (the filters settling) are left out. For an amplitude-modulated band, A (1 + m cos 2 pi fm t), the result at fm is the modulation depth m.

The band filter is one critical band wide, as the ear's: a modulation faster than about half the critical bandwidth (above ~50 Hz
under 500 Hz) has its side bands attenuated by the filter and reads lower, and it is split over the neighbouring bands. Bands more than
40 dB below the strongest one are left out (their envelope is noise). A random noise has a modulation spectrum of its own (its
envelope fluctuates): about 0.2 in each band for white noise, the floor against which a modulation stands out; much less in the
power-weighted mean, since the bands fluctuate independently.

Output on the result dictionary: ``map {x: fm (Hz), y: band centre (Bark), y_hz, z: m [band][fm]}`` on a logarithmic grid of the
modulation frequency (the largest value of each grid cell); ``x_axis``/``y_axis`` = the modulation depth of the signal as a whole, the
mean of the bands weighted by their power; ``global`` = its peak and ``peak_fm_hz`` where it is. The deepest modulation of any single
band is ``band_peak_m`` (at ``band_peak_fm_hz``, in band ``band_peak_bark`` / ``band_peak_hz``). Peaks are read on the full-resolution
spectrum. A band at the skirt of a strong tone sees the carrier and one side band unequally and reads deeper than the signal is
modulated: the weighted mean is not fooled by it, the single-band peak can be.

References
----------
Zwicker E. & Fastl H. (2007), Psychoacoustics - Facts and Models, 3rd ed., ch. 6 (critical bands), 10 and 11 (fluctuation strength,
roughness); Dau T., Kollmeier B. & Kohlrausch A. (1997), JASA 102 (modulation filterbank, the idea of an envelope spectrum per band).
"""

from __future__ import annotations

from typing import Dict

import numpy as np

# Critical bands of Zwicker: centre frequency and bandwidth (Hz), bands 1 to 24
BAND_FC = np.array([50, 150, 250, 350, 450, 570, 700, 840, 1000, 1170, 1370, 1600, 1850, 2150, 2500, 2900, 3400, 4000,
                    4800, 5800, 7000, 8500, 10500, 13500], dtype=float)
BAND_BW = np.array([100, 100, 100, 100, 110, 120, 140, 150, 160, 190, 210, 240, 280, 320, 380, 450, 550, 700, 900, 1100,
                    1300, 1800, 2500, 3500], dtype=float)
BAND_BARK = np.arange(1, 25) - 0.5                 # band k covers k-1 .. k Bark

FS_ENV = 1000                                      # Hz, sample rate of the envelopes
FM_MIN, FM_MAX = 0.5, 300.0                        # Hz, range shown
N_GRID = 48                                        # points of the logarithmic fm grid
BLOCK_S = 4.0                                      # s, averaging block of the envelope spectrum
MIN_S = 1.0                                        # s, shortest signal accepted
FLOOR_DB = 40.0                                    # bands this far below the strongest are left out
EDGE_S = 0.1                                       # s cut from both ends of every envelope (the filters settling)
_CHUNK = 1 << 16                                   # samples per block of the band filters


class ModulationInputError(ValueError):
    pass


def _band_envelopes(x: np.ndarray, fs: int, bands: np.ndarray):
    """Decimated envelopes (FS_ENV) of the bands ``bands`` (indices), and the mean square of each band."""
    from scipy.signal import butter, resample_poly, sosfilt, sosfilt_zi
    from math import gcd

    n = x.size
    g = gcd(int(fs), FS_ENV)
    up, down = FS_ENV // g, int(fs) // g
    env_lp = butter(8, 400.0, fs=fs, output="sos")
    envs, power = [], []
    t_chunk = np.arange(_CHUNK) / fs
    for b in bands:
        lp = butter(4, BAND_BW[b] / 2.0, fs=fs, output="sos")
        zi_b = np.zeros((lp.shape[0], 2), dtype=complex)
        zi_e = sosfilt_zi(env_lp) * 0.0
        w = 2 * np.pi * BAND_FC[b]
        out = np.empty(n)
        acc = 0.0
        for s in range(0, n, _CHUNK):
            e = min(n, s + _CHUNK)
            # exp(-j w t) with t counted from the start of the file, built from the chunk's own phase so it stays accurate for long files
            rot = np.exp(-1j * (w * t_chunk[: e - s] + (w * s / fs) % (2 * np.pi)))
            z, zi_b = sosfilt(lp, x[s:e] * rot, zi=zi_b)
            env = 2.0 * np.abs(z)
            acc += float(np.sum(env * env)) / 2.0
            out[s:e], zi_e = sosfilt(env_lp, env, zi=zi_e)
        env_d = resample_poly(out, up, down)
        cut = int(EDGE_S * FS_ENV)
        envs.append(env_d[cut: env_d.size - cut] if env_d.size > 4 * cut else env_d)
        power.append(acc / n)
    return envs, np.array(power)


def _amplitude_spectrum(env: np.ndarray):
    """(f, amplitude spectrum of the envelope's variation / mean of the envelope) with a flat-top window, block-averaged."""
    from scipy.signal.windows import flattop

    mean = float(np.mean(env))
    nb = env.size if env.size < BLOCK_S * FS_ENV else int(BLOCK_S * FS_ENV)
    win = flattop(nb, sym=False)
    hop = max(1, nb // 2)
    acc = None
    count = 0
    for s in range(0, env.size - nb + 1, hop):
        seg = env[s:s + nb]
        spec = np.abs(np.fft.rfft((seg - seg.mean()) * win)) * 2.0 / win.sum()
        acc = spec ** 2 if acc is None else acc + spec ** 2
        count += 1
    amp = np.sqrt(acc / count)
    f = np.fft.rfftfreq(nb, 1.0 / FS_ENV)
    return f, (amp / mean if mean > 0 else np.zeros_like(amp)), nb


def modulation_spectrum(x: np.ndarray, fs: int) -> Dict:
    x = np.asarray(x, dtype=np.float64).ravel()
    if x.size < MIN_S * fs:
        raise ModulationInputError(f"too_short:{MIN_S:g}")
    if not np.all(np.isfinite(x)):
        raise ModulationInputError("not_finite")
    bands = np.flatnonzero(BAND_FC + BAND_BW / 2.0 < fs / 2.0)
    envs, power = _band_envelopes(x, fs, bands)
    top = float(np.max(power)) if power.size else 0.0
    if top <= 0.0:
        raise ModulationInputError("silent")

    grid = np.geomspace(FM_MIN, FM_MAX, N_GRID)
    edges = np.sqrt(grid[:-1] * grid[1:])
    edges = np.concatenate([[grid[0] ** 2 / edges[0]], edges, [grid[-1] ** 2 / edges[-1]]])

    def on_grid(f, m, ok, f_lo):
        """The largest value of ``m`` in each cell of the logarithmic grid (the bin under the centre when a cell is narrower than a bin)."""
        row = []
        for lo, hi in zip(edges[:-1], edges[1:]):
            sel = ok & (f >= lo) & (f < hi)
            if not sel.any() and lo >= f_lo:
                j = int(np.argmin(np.abs(f - np.sqrt(lo * hi))))
                sel = np.zeros_like(ok)
                sel[j] = ok[j]
            row.append(round(float(np.max(m[sel])), 4) if sel.any() else None)
        return row

    rows, band_peak = [], (0.0, None, None)
    weighted, wsum, f, ok, f_lo = None, 0.0, None, None, FM_MIN
    for b, env, pw in zip(bands, envs, power):
        if pw < top * 10 ** (-FLOOR_DB / 10.0):
            rows.append([None] * N_GRID)
            continue
        f, m, nb = _amplitude_spectrum(env)
        f_lo = max(FM_MIN, 2.0 * FS_ENV / nb)          # below two bins the flat-top window cannot separate a modulation from the mean
        ok = (f >= f_lo) & (f <= FM_MAX)
        if ok.any():
            i = int(np.argmax(np.where(ok, m, -1.0)))
            if m[i] > band_peak[0]:
                band_peak = (float(m[i]), float(f[i]), int(b))
        weighted = pw * m if weighted is None else weighted + pw * m
        wsum += pw
        rows.append(on_grid(f, m, ok, f_lo))

    # The modulation of the signal as a whole: the depth of every band weighted by its power. A band at the skirt of a strong tone sees
    # the carrier and one side band unequally and reads a deeper modulation than the signal has; its small power keeps it out of this mean.
    mean_m = weighted / wsum
    i = int(np.argmax(np.where(ok, mean_m, -1.0)))
    m_glob, fm_glob = float(mean_m[i]), float(f[i])
    profile = on_grid(f, mean_m, ok, f_lo)
    m_band, fm_band, b_peak = band_peak
    return {
        "global": round(m_glob, 3),
        "unit": "",
        "x_axis": np.round(grid, 3).tolist(),
        "x_label": "Modulation frequency (Hz)",
        "y_axis": profile,
        "y_label": "Modulation depth m",
        "x_scale": "log",
        "plot_type": "heatmap",
        "map": {"x": np.round(grid, 3).tolist(), "y": BAND_BARK[bands].tolist(), "y_hz": BAND_FC[bands].tolist(), "z": rows},
        "peak_fm_hz": round(fm_glob, 2),
        "band_peak_m": round(m_band, 3),
        "band_peak_fm_hz": None if fm_band is None else round(fm_band, 2),
        "band_peak_bark": None if b_peak is None else float(BAND_BARK[b_peak]),
        "band_peak_hz": None if b_peak is None else float(BAND_FC[b_peak]),
    }
