"""
Extra metrics computed with MoSQITo (Apache-2.0), which PySQA Web already depends on.
Part of PySQA Web, licensed under the GNU Affero General Public License v3.0 (see LICENSE).

* Sharpness with the weighting functions of Aures, von Bismarck and Fastl (the DIN 45692 weighting stays in
  ``sharpness_din.py``). Same specific-loudness input as the DIN sharpness (ISO 532-1, stationary), so the cost is the same.
* Tone-to-noise ratio (TNR) and prominence ratio (PR), ECMA-74 Annex D method, from the spectrum of the whole signal.
* Speech Intelligibility Index (ANSI S3.5), the recording being the background noise and the standard "normal" speech
  spectrum being the signal. It only means something when the file is calibrated (pascals).

Every function returns the same kind of dictionary as the metrics in ``services/audio_service.py``
(``global``, ``unit``, ``x_axis``, ``y_axis``, labels, ``plot_type``); exceptions are left to the caller.

References
----------
DIN 45692:2009 (sharpness); Aures W. (1985), Acustica 59; von Bismarck G. (1974), Acustica 30; Fastl H. & Zwicker E. (2007),
Psychoacoustics - Facts and Models, 3rd ed.; ECMA-74 (17th ed., 2019) Annex D; ANSI S3.5-1997 (R2017).
"""

from __future__ import annotations

import numpy as np

# metric key -> MoSQITo weighting name
SHARPNESS_WEIGHTINGS = {
    "sharpness_aures": "aures",
    "sharpness_bismarck": "bismarck",
    "sharpness_fastl": "fastl",
}

_DZ_BARK = 0.1  # the specific loudness of ISO 532-1 is sampled every 0.1 Bark


def sharpness_weighted(mono: np.ndarray, sr: int, key: str, diffuse: bool = False) -> dict:
    """Sharpness [acum] with the weighting of ``key`` and its specific curve [acum/Bark]."""
    from mosqito.sq_metrics import loudness_zwst
    from mosqito.sq_metrics.sharpness.sharpness_din.sharpness_din_from_loudness import sharpness_din_from_loudness

    weighting = SHARPNESS_WEIGHTINGS[key]
    loudness, spec_loudness, bark = loudness_zwst(mono, sr, field_type="diffuse" if diffuse else "free")
    loudness = float(np.asarray(loudness).ravel()[0])
    spec_loudness = np.asarray(spec_loudness, dtype=float).ravel()
    bark = np.asarray(bark, dtype=float).ravel()

    if not np.isfinite(loudness) or loudness <= 0.0:
        per_band = np.zeros_like(spec_loudness)
    else:
        # One column per Bark band holding only that band's specific loudness, all with the global loudness N: each result is
        # the contribution of that band to S = 0.11 * sum(N'(z) g(z) dz) / N, so they add up to the sharpness of the signal
        # (and the weighting of Aures, which depends on N, is the one of the whole signal).
        columns = np.diag(spec_loudness)
        per_band = np.asarray(
            sharpness_din_from_loudness(np.full(spec_loudness.size, loudness), columns, weighting=weighting), dtype=float
        ).ravel()

    return {
        "global": round(float(per_band.sum()), 3),
        "unit": "acum",
        "x_axis": bark.tolist(),
        "x_label": "Bark",
        "y_axis": (per_band / _DZ_BARK).tolist(),
        "y_label": "Specific Sharpness (acum/Bark)",
        "plot_type": "bar_or_line",
        "weighting": weighting,
    }


def tonal_ratio(mono: np.ndarray, sr: int, kind: str) -> dict:
    """TNR (``kind='tnr'``) or PR (``kind='pr'``) of every tone found, with the prominent ones flagged.

    ``global`` is the largest TNR/PR of the tones found, prominent or not (#145: it used to be the energy sum of the prominent
    tones, 0 when none was prominent, which read as a real 0 dB and hid a tone just under the criterion); ``None`` when no tone
    was found. ``prominent_any`` says whether any tone passes the ECMA-74 criterion, ``max_tone_hz`` / ``max_prominent`` describe
    the largest one, and ``total_prominent`` keeps the former value (MoSQITo's global for the prominent tones). ``criterion``
    is the frequency-dependent limit of Annex D, drawn as a line. The per-tone values come from ``ecma74_tonal`` (MoSQITo's
    method with two corrections, see that module).
    """
    from psychoacoustics import ecma74_tonal

    freqs, values, prominent = (ecma74_tonal.tnr if kind == "tnr" else ecma74_tonal.pr)(mono, sr)
    values = np.atleast_1d(np.asarray(values, dtype=float)).ravel()
    prominent = np.atleast_1d(np.asarray(prominent, dtype=bool)).ravel()
    freqs = np.atleast_1d(np.asarray(freqs, dtype=float)).ravel()
    n = min(values.size, prominent.size, freqs.size)
    values, prominent, freqs = values[:n], prominent[:n], freqs[:n]

    order = np.argsort(freqs)
    values, prominent, freqs = values[order], prominent[order], freqs[order]

    total = round(float(10.0 * np.log10(np.sum(10.0 ** (values[prominent] / 10.0)))), 3) if prominent.any() else None
    if n:
        top = int(np.argmax(values))
        max_value, max_freq, max_prom = round(float(values[top]), 3), round(float(freqs[top]), 1), bool(prominent[top])
    else:
        max_value, max_freq, max_prom = None, None, False

    name = "TNR" if kind == "tnr" else "PR"
    # ECMA-74 Annex D criterion: TNR 8 dB from 1 kHz up, 8 + 8.33 lg(1000/f) below; PR 9 dB, 9 + 10 lg(1000/f) (the same as ecma74_tonal)
    cf = np.geomspace(89.1, 11200.0, 64)
    base, slope = (8.0, 8.33) if kind == "tnr" else (9.0, 10.0)
    crit = np.where(cf < 1000.0, base + slope * np.log10(1000.0 / cf), base)
    return {
        "global": max_value,
        "unit": "dB",
        "x_axis": freqs.tolist(),
        "x_label": "Frequency (Hz)",
        "y_axis": values.tolist(),
        "y_label": f"{name} per tone (dB)",
        "plot_type": "stem",
        "x_scale": "log",
        "prominent": prominent.tolist(),
        "n_tones": int(n),
        "n_prominent": int(prominent.sum()),
        "max_value": max_value,
        "max_tone_hz": max_freq,
        "max_prominent": max_prom,
        "prominent_any": bool(prominent.any()),
        "total_prominent": total,
        "criterion": {"f": np.round(cf, 1).tolist(), "values": np.round(crit, 2).tolist()},
    }


def speech_intelligibility(mono: np.ndarray, sr: int, speech_level: str = "normal") -> dict:
    """SII (0 to 1) of the standard speech spectrum over the recording as noise, ANSI S3.5 one-third octave procedure
    (``psychoacoustics/sii.py``), and its band values."""
    from psychoacoustics import sii as sii_mod

    sii, spec, noise = sii_mod.sii_from_noise(mono, sr, speech_level=speech_level)
    return {
        "global": round(float(sii), 4),
        "unit": "",
        "x_axis": sii_mod.CENTRES.tolist(),
        "x_label": "Frequency (Hz)",
        "y_axis": np.asarray(spec, dtype=float).ravel().tolist(),
        "y_label": "Band SII",
        "plot_type": "line",
        "x_scale": "log",
        "speech_level": speech_level,
        "noise_spectrum_level": [round(float(v), 2) for v in noise],
        "method": "one-third octave (ANSI S3.5-1997, Table 3)",
    }
