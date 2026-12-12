"""
Audibility of tones in noise, ISO/TS 20065:2022 (engineering method, from DIN 45681).
Part of PySQA Web, licensed under the GNU Affero General Public License v3.0 (see LICENSE).

Written from the text of the standard (no code copied). The steps, by clause:

    4.2  narrow-band spectra with a Hann window and a line spacing of 1.9 to 4 Hz (here 48 kHz / 16384 = 2.93 Hz);
    4.3  spectra merged line by line (energy mean) over about 3 s (here: consecutive 3 s blocks, Hann frames with 50 % overlap);
    5.2  critical band around the tone, delta_fc = 25 + 75 (1 + 1.4 (fT/1000)^2)^0.69, placed geometrically:
         f1 = -delta_fc/2 + sqrt((delta_fc/2)^2 + fT^2), f2 = f1 + delta_fc;
    5.3.2 mean narrow-band level of the masking noise L_S: energy mean of the lines of the critical band (the tone lines left out,
         each line weighted by delta_f / delta_fe, delta_fe = 1.5 delta_f for Hann), iterated: a line more than 6 dB above the mean
         is dropped, until the mean changes by no more than 0.005 dB; critical band level L_G = L_S + 10 lg(delta_fc / delta_f);
    5.3.3 a line at least 6 dB above L_S is a tone; the lines beside it belong to the tone while they are within 10 dB of its maximum
         and more than 6 dB above L_S; tone level L_T = the line level (one line) or the energy sum of its lines weighted by
         delta_f / delta_fe; tones in the same critical band are added;
    masking index a_v = -2 - lg(1 + (fT / 502)^2.5) dB; audibility delta_L = L_T - L_G - a_v;
    3.24/3.25 decisive audibility of a spectrum = the largest delta_L in it; mean audibility = energy mean of the decisive ones.

Not done here (the extract of the standard available when this was written does not give them in full): the distinctness
criterion (edge steepness and bandwidth limit delta_fR of 5.1, Formula 9), the uncertainty of clause 6 (the result only reports
how many spectra it averaged; the standard asks for about 12 for +/-1.5 dB) and tones below 50 Hz (not validated by the standard).
A spectrum with no tone does not enter the mean; the result says in how many spectra a tone was found.
"""

from __future__ import annotations

from typing import Any, Dict, List

import numpy as np

FS = 48000
NFFT = 16384
BLOCK_S = 3.0
MIN_S = 1.0
F_LO = 50.0
F_HI = 10000.0
TONE_DB = 6.0
SIDE_DB = 10.0
CONV_DB = 0.005
P_REF2 = 4e-10


class AudibilityInputError(ValueError):
    pass


def critical_band(ft):
    dfc = 25.0 + 75.0 * (1.0 + 1.4 * (np.asarray(ft, dtype=float) / 1000.0) ** 2) ** 0.69
    f1 = -dfc / 2 + np.sqrt((dfc / 2) ** 2 + np.asarray(ft, dtype=float) ** 2)
    return dfc, f1, f1 + dfc


def masking_index(ft):
    return -2.0 - np.log10(1.0 + (np.asarray(ft, dtype=float) / 502.0) ** 2.5)


def _mean_db(lin):
    return 10 * np.log10(np.mean(lin))


def _masking_level(lin, sel, w_db):
    """L_S of 5.3.2: iterated energy mean of the selected lines (weighted by delta_f / delta_fe, `w_db`)."""
    vals = lin[sel]
    if vals.size == 0:
        return None
    ls = _mean_db(vals)
    for _ in range(100):
        keep = vals <= 10 ** ((ls + TONE_DB) / 10)
        if not keep.any():
            break
        new = _mean_db(vals[keep])
        vals = vals[keep]
        if abs(new - ls) <= CONV_DB:
            ls = new
            break
        ls = new
    return ls + w_db


def _spectrum_tones(power, f, df, w_db):
    """Tones of one averaged spectrum (power per line, Pa^2): list of dicts with frequency, lines, L_T, L_S, L_G, a_v, delta_L."""
    spl = 10 * np.log10(power / P_REF2 + 1e-30)
    lin = 10 ** (spl / 10)
    n = len(spl)
    band = (f >= F_LO) & (f <= F_HI)
    # candidates: local maxima of the range, 6 dB above a rough floor (the median of +-100 lines), strongest first
    from scipy.ndimage import median_filter
    floor = median_filter(spl, size=201, mode="nearest")
    cand = np.flatnonzero(band[1:-1] & (spl[1:-1] > spl[:-2]) & (spl[1:-1] >= spl[2:]) & (spl[1:-1] >= floor[1:-1] + TONE_DB)) + 1
    cand = cand[np.argsort(-spl[cand])]
    used = np.zeros(n, dtype=bool)
    tones: List[Dict[str, Any]] = []
    for k in cand:
        if used[k]:
            continue
        dfc, f1, f2 = critical_band(f[k])
        sel = (f >= f1) & (f <= f2) & ~used
        sel[k] = False
        ls = _masking_level(lin, sel, w_db)
        if ls is None or spl[k] < ls + TONE_DB:
            continue
        lo = hi = k
        while lo - 1 >= 0 and not used[lo - 1] and spl[lo - 1] >= spl[k] - SIDE_DB and spl[lo - 1] > ls + TONE_DB:
            lo -= 1
        while hi + 1 < n and not used[hi + 1] and spl[hi + 1] >= spl[k] - SIDE_DB and spl[hi + 1] > ls + TONE_DB:
            hi += 1
        lines = np.arange(lo, hi + 1)
        lt = float(spl[k]) if len(lines) == 1 else float(10 * np.log10(np.sum(lin[lines])) + w_db)
        used[lines] = True
        tones.append({"k": int(k), "f": float(f[k]), "lines": lines, "lt": lt})
    # L_S again with every tone line left out, tones of the same critical band added, audibility of each tone
    out = []
    for t in tones:
        dfc, f1, f2 = critical_band(t["f"])
        sel = (f >= f1) & (f <= f2) & ~used
        ls = _masking_level(lin, sel, w_db)
        if ls is None:
            continue
        same = [u["lt"] for u in tones if f1 <= u["f"] <= f2]
        lt = float(10 * np.log10(np.sum(10 ** (np.asarray(same) / 10))))
        lg = float(ls + 10 * np.log10(dfc / df))
        av = float(masking_index(t["f"]))
        n_left, n_right = int(np.sum(sel & (f < t["f"]))), int(np.sum(sel & (f > t["f"])))
        out.append({"f": t["f"], "lt": lt, "lt_tone": t["lt"], "ls": float(ls), "lg": lg, "av": av, "dl": lt - lg - av,
                    "dfc": float(dfc), "n_tones_band": len(same), "lines_ok": n_left >= 5 and n_right >= 5})
    return out


def tonal_audibility(p: np.ndarray, fs: int) -> Dict[str, Any]:
    x = np.asarray(p, dtype=float).ravel()
    if not np.all(np.isfinite(x)):
        raise AudibilityInputError("not_finite")
    if fs != FS:
        from math import gcd
        from scipy.signal import resample_poly
        g = gcd(int(fs), FS)
        x = resample_poly(x, FS // g, int(fs) // g)
    if len(x) < MIN_S * FS:
        raise AudibilityInputError(f"too_short:{MIN_S}")
    from scipy.signal import welch
    df = FS / NFFT
    w_db = 10 * np.log10(1 / 1.5)                  # delta_f / delta_fe for the Hann window
    nb = max(1, int(len(x) // int(BLOCK_S * FS)))
    edges = np.linspace(0, len(x), nb + 1).astype(int)
    t_mid, decisive, spectra = [], [], []
    for a, b in zip(edges[:-1], edges[1:]):
        f, pxx = welch(x[a:b], fs=FS, window="hann", nperseg=min(NFFT, b - a), noverlap=None, scaling="spectrum", detrend=False)
        if len(f) != NFFT // 2 + 1:                 # a block shorter than one frame: zero-padded to the same line spacing
            f, pxx = welch(x[a:b], fs=FS, window="hann", nperseg=b - a, nfft=NFFT, scaling="spectrum", detrend=False)
        tones = _spectrum_tones(pxx, f, df, w_db)
        spectra.append(tones)
        t_mid.append((a + b) / 2 / FS)
        decisive.append(max(tones, key=lambda u: u["dl"]) if tones else None)
    found = [d for d in decisive if d is not None]
    if found:
        mean_dl = float(10 * np.log10(np.mean([10 ** (d["dl"] / 10) for d in found])))
        top = int(np.argmax([d["dl"] if d else -np.inf for d in decisive]))
        stem = sorted(spectra[top], key=lambda u: u["f"])
        best = decisive[top]
    else:
        mean_dl, stem, best = None, [], None
    return {
        "global": None if mean_dl is None else round(mean_dl, 2),
        "unit": "dB",
        "x_axis": [round(u["f"], 2) for u in stem],
        "x_label": "Frequency (Hz)",
        "y_axis": [round(u["dl"], 2) for u in stem],
        "y_label": "Audibility of each tone, decisive spectrum (dB)",
        "plot_type": "stem",
        "x_scale": "log",
        "prominent": [bool(u["dl"] > 0) for u in stem],
        # the decisive audibility of each 3 s spectrum over time, when every spectrum has a tone (statistics need a value at each point)
        "time_data": {"t": [round(v, 3) for v in t_mid], "values": [round(d["dl"], 2) for d in decisive]} if nb > 1 and len(found) == nb else None,
        "n_spectra": nb,
        "n_spectra_tonal": len(found),
        "block_s": round(len(x) / FS / nb, 3),
        "line_spacing_hz": round(df, 3),
        "decisive": None if best is None else {k: (round(v, 2) if isinstance(v, float) else v) for k, v in best.items()},
        "no_tone": mean_dl is None,
    }
