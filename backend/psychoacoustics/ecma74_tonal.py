"""Tone-to-noise ratio (TNR) and prominence ratio (PR), ECMA-74 Annex D, for one spectrum.

Modified copy of MoSQITo 1.2.1 ``_tnr_main_calc`` and ``_pr_main_calc`` (mosqito/sq_metrics/tonality/, Apache License 2.0,
Copyright the MoSQITo authors, https://github.com/Eomys/MoSQITo). The tone search and the band edges are MoSQITo's own functions,
imported unchanged. Changes made here (PySQA Web, December 2026, issue #35), each found by comparing with a tone in white noise
whose TNR and PR follow from the definitions of Annex D:

1. TNR: when the second-highest candidate lies farther than delta_f from the tone, MoSQITo took the level of the single highest
   FFT line as the tone level. A windowed tone spreads over several lines, so the rest of its energy was counted as noise and the
   TNR fell by ~16 dB (1 kHz-like tones in a 10 s record: 2.8 dB instead of 19.3 dB). The tone level is now always the sum of
   the lines of its peak (``_peak_level``), as MoSQITo already did in its other branches.
2. TNR and PR: the critical bands were summed over the spectrum cut at 89.1 Hz (the limit of the tone search). The lower band
   of a tone below ~300 Hz then lost part or all of its noise (for 125 Hz all of it: PR 3 dB too high). Bands are now summed
   over the whole spectrum; tones are still searched from 89.1 Hz to 11.2 kHz.

Only the single-spectrum path is kept (PySQA computes one spectrum of the whole recording).
"""
import numpy as np
from mosqito.sound_level_meter.comp_spectrum import comp_spectrum
from mosqito.sq_metrics.tonality.tone_to_noise_ecma._critical_band import (
    _critical_band, _lower_critical_band, _upper_critical_band)
from mosqito.sq_metrics.tonality.tone_to_noise_ecma._find_highest_tone import _find_highest_tone
from mosqito.sq_metrics.tonality.tone_to_noise_ecma._peak_level import _peak_level
from mosqito.sq_metrics.tonality.tone_to_noise_ecma._screening_for_tones import _screening_for_tones

F_MIN, F_MAX = 89.1, 11200.0


def _band_sum(freq, spec, f1, f2):
    """Energy (sum of 10^(L/10)) of the lines between f1 and f2, as MoSQITo indexes them, and the index range."""
    lo = int(np.argmin(np.abs(freq - f1)))
    hi = int(np.argmin(np.abs(freq - f2)))
    return float(np.sum(10.0 ** (spec[lo:hi] / 10.0))), lo, hi


def _spectrum(signal, fs):
    spec, freq = comp_spectrum(np.asarray(signal, dtype=float), fs, db=True)
    spec = np.asarray(spec, dtype=float).ravel()
    freq = np.asarray(freq, dtype=float).ravel()
    keep = np.where((freq > F_MIN) & (freq < F_MAX))[0]
    return spec, freq, keep


def tnr(signal, fs):
    """(freqs, tnr_db, prominent) of every tone found with TNR > 0."""
    spec_all, freq_all, keep = _spectrum(signal, fs)
    fr, spec = freq_all[keep], spec_all[keep]
    df = freq_all[1] - freq_all[0]
    peaks = np.asarray(_screening_for_tones(fr, spec, "smoothed", 90, 11200)).astype(int)
    nb = len(peaks)
    out_f, out_v, out_p = [], [], []
    while nb > 0:
        ind = int(peaks[0])
        ind_s = None
        if len(peaks) > 1:
            ind_p, ind_s, peaks, nb = _find_highest_tone(fr, spec, peaks.astype(int), nb, ind)
        else:
            ind_p = ind
        fp = fr[ind_p]
        f1, f2 = _critical_band(fp)
        total, lo, hi = _band_sum(freq_all, spec_all, f1, f2)
        dft = df
        if ind_s is not None and abs(fr[ind_s] - fp) < 21 * 10 ** (1.2 * abs(np.log10(fp / 212)) ** 1.8):
            lt = 10 * np.log10(10 ** (_peak_level(fr, spec, ind_p) / 10) + 10 ** (_peak_level(fr, spec, ind_s) / 10))
            peaks = np.delete(peaks, np.where(peaks == ind_s)[0])
            nb -= 1
            dft = 2 * df
        else:
            lt = _peak_level(fr, spec, ind_p)  # change 1: MoSQITo used spec[ind_p] when the second tone was far away
        peaks = np.delete(peaks, np.where(peaks == ind_p)[0])
        nb -= 1
        noise = total - 10 ** (lt / 10)
        if noise <= 0:
            continue
        ln = 10 * np.log10(noise) + 10 * np.log10((f2 - f1) / (freq_all[hi] - freq_all[lo] - dft))
        d = lt - ln
        if d > 0:
            out_f.append(fp)
            out_v.append(d)
            out_p.append(bool(d >= (8 + 8.33 * np.log10(1000 / fp) if fp < 1000 else 8)))
    return np.array(out_f), np.array(out_v), np.array(out_p, dtype=bool)


def pr(signal, fs):
    """(freqs, pr_db, prominent) of every tone found with PR > 0."""
    spec_all, freq_all, keep = _spectrum(signal, fs)
    fr, spec = freq_all[keep], spec_all[keep]
    peaks = np.asarray(_screening_for_tones(fr, spec, "smoothed", 90, 11200)).astype(int)
    nb = len(peaks)
    out_f, out_v, out_p = [], [], []
    while nb > 0:
        ind = int(peaks[0])
        if len(peaks) > 1:
            ind, _, peaks, nb = _find_highest_tone(fr, spec, peaks.astype(int), nb, ind)
        ft = fr[ind]
        wm, _, _ = _band_sum(freq_all, spec_all, *_critical_band(ft))      # change 2: whole spectrum
        lf1, lf2 = _lower_critical_band(ft)
        wl, _, _ = _band_sum(freq_all, spec_all, lf1, lf2)
        wu, _, _ = _band_sum(freq_all, spec_all, *_upper_critical_band(ft))
        if ft <= 171.4:
            ref = ((100 / (lf2 - lf1)) * wl + wu) * 0.5
        else:
            ref = (wl + wu) * 0.5
        d = 10 * np.log10(wm) - 10 * np.log10(ref) if wm > 0 and ref > 0 else 0.0
        if d > 0:
            out_f.append(ft)
            out_v.append(d)
            out_p.append(bool(d >= (9 + 10 * np.log10(1000 / ft) if ft <= 1000 else 9)))
        f1, f2 = _critical_band(ft)
        lo = int(np.argmin(np.abs(fr - f1)))
        hi = int(np.argmin(np.abs(fr - f2)))
        sup = np.where((peaks >= lo) & (peaks <= hi))[0]
        peaks = np.delete(peaks, sup)
        nb -= len(sup)
        if len(sup) == 0 and nb > 0 and int(peaks[0]) == ind:
            peaks = peaks[1:]
            nb -= 1
    return np.array(out_f), np.array(out_v), np.array(out_p, dtype=bool)
