"""
Binaural loudness and roughness of ECMA-418-2 (4th ed., 2025): the two ears computed separately and combined band by band.
Part of PySQA Web, licensed under the GNU Affero General Public License v3.0 (see LICENSE).

The standard combines the specific values of the two ears at each time step and band as their root mean square
(loudness 8.1.5, Formula 118; roughness 7.1.11, Formula 112):  X'_B(l, z) = sqrt((X'_L(l, z)^2 + X'_R(l, z)^2) / 2),
and integrates and averages the combined pattern like a single channel. The tonality of the standard has no binaural
combination. Both calculations are the ones of the Sottek Hearing Model reference code (``sottek-hearing-model``, the same
the single-channel metrics use; loudness through the lean copy in ``ecma_fast``), called with the two channels and
``binaural=True``; this module only picks the outputs.

Input: an array of shape (n, 2) in pascals, the first column the left ear.
"""

from __future__ import annotations

from typing import Any, Dict

import numpy as np

BINAURAL_METRICS = ("loudness_ecma", "roughness_ecma")


def _bark_hms(f_hz) -> np.ndarray:
    # ECMA-418-2 critical-band rate, Formula (16)
    return (1.0 / 0.1618) * np.arcsinh(np.asarray(f_hz, dtype=float) * 0.1618 / 81.9289)


def _ears(values) -> Dict[str, float]:
    v = np.asarray(values, dtype=float).ravel()
    return {"L": round(float(v[0]), 4), "R": round(float(v[1]), 4)}


def _pick(r: Dict[str, Any], name: str):
    """(left and right, binaural) of an output: the reference code returns the binaural one under `<name>_bin`."""
    v = np.asarray(r[name])
    if name + "_bin" in r:
        return v, np.asarray(r[name + "_bin"])
    return v[..., :2], v[..., 2]


def binaural_metric(p: np.ndarray, fs: int, key: str, field_type: str = "free") -> Dict[str, Any]:
    p = np.asarray(p, dtype=float)
    if p.ndim != 2 or p.shape[1] != 2:
        raise ValueError("binaural input must have two columns (left, right)")
    soundfield = "diffuse" if str(field_type).lower() == "diffuse" else "free_frontal"
    if key == "loudness_ecma":
        try:
            from psychoacoustics.ecma_fast.loudness_exact import shm_loudness_ecma
            r = shm_loudness_ecma(p, fs, soundfield=soundfield, binaural=True)
        except ImportError:
            from sottek_hearing_model import shm_loudness_ecma
            r = shm_loudness_ecma(p, fs, soundfield=soundfield, binaural=True, wait_bar=False)
        g, gb = _pick(r, "loudness_powavg")
        _, spec_b = _pick(r, "spec_loudness_powavg")
        _, t_b = _pick(r, "loudness_t")
        out = {"global": round(float(gb), 3), "unit": "sone", "x_label": "Bark HMS",
               "y_label": "Specific Loudness ECMA (sone/Bark HMS)", "ears": _ears(g)}
    elif key == "roughness_ecma":
        try:
            from psychoacoustics.ecma_fast.roughness_exact import shm_roughness_ecma
        except ImportError:
            from sottek_hearing_model import shm_roughness_ecma
        r = shm_roughness_ecma(p, fs, soundfield=soundfield, binaural=True, wait_bar=False)
        g, gb = _pick(r, "roughness90pc")
        _, spec_b = _pick(r, "spec_roughness_avg")
        _, t_b = _pick(r, "roughness_t")
        out = {"global": round(float(gb), 4), "unit": "asper", "x_label": "Bark HMS",
               "y_label": "Specific Roughness ECMA (asper/Bark HMS)", "ears": _ears(g)}
    else:
        raise ValueError(f"no binaural combination for {key}")
    bark = _bark_hms(r["band_centre_freqs"])
    out.update({
        "x_axis": bark.tolist(),
        "y_axis": np.asarray(spec_b, dtype=float).ravel()[: len(bark)].tolist(),
        "plot_type": "bar_or_line",
        "binaural": True,
        "time_data": {"t": np.asarray(r["time_out"]).ravel().tolist(), "values": np.asarray(t_b, dtype=float).ravel().tolist()},
    })
    return out
