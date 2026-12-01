"""Sharpness with the Aures / von Bismarck / Fastl weightings, TNR, PR (ECMA-74) and SII: the module and the metric dispatch.

No server needed. Run it from the `backend` folder with its virtualenv:

    cd backend
    .venv\\Scripts\\python.exe ..\\dev-tests\\test_extra_metrics.py

It must end with `FAILS: []`.
"""
import os
import sys
import warnings

warnings.filterwarnings("ignore")
sys.path.insert(0, os.getcwd())

import numpy as np
from scipy.signal import butter, sosfilt

from mosqito.sq_metrics import sharpness_din_st, tnr_ecma_st
from psychoacoustics import extra_metrics as em

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail)[:200] if detail != "" else ""), flush=True)
    if not ok:
        fails.append(name)


def scale(x, db):
    """Scale to an RMS of `db` dB re 20 uPa (the signal is then in pascals)."""
    return x * (2e-5 * 10 ** (db / 20) / np.sqrt(np.mean(x ** 2)))


FS = 48000
RNG = np.random.default_rng(1)
T = np.arange(2 * FS) / FS

# ── Sharpness variants ───────────────────────────────────────────────────────
SIG = scale(RNG.normal(size=T.size) + 0.5 * np.sin(2 * np.pi * 3000 * T), 70)
for key, weighting in em.SHARPNESS_WEIGHTINGS.items():
    r = em.sharpness_weighted(SIG, FS, key)
    ref = float(sharpness_din_st(SIG, FS, weighting=weighting, field_type="free"))
    check(f"{key}: global equals MoSQITo's sharpness_din_st({weighting})", abs(r["global"] - ref) < 1e-3, f"{r['global']} vs {ref:.4f}")
    check(f"{key}: the curve integrates to the global value", abs(np.sum(r["y_axis"]) * 0.1 - r["global"]) < 2e-3)
    check(f"{key}: 240 Bark bands", len(r["x_axis"]) == len(r["y_axis"]) == 240)
check("sharpness: diffuse field differs from free field",
      em.sharpness_weighted(SIG, FS, "sharpness_aures", diffuse=True)["global"] != em.sharpness_weighted(SIG, FS, "sharpness_aures")["global"])

BAND = scale(sosfilt(butter(4, [920, 1080], "bandpass", fs=FS, output="sos"), RNG.normal(size=2 * FS)), 60)
anchor = {k: em.sharpness_weighted(BAND, FS, k)["global"] for k in em.SHARPNESS_WEIGHTINGS}
check("sharpness: one critical band at 1 kHz, 60 dB is about 1 acum for every weighting", all(0.8 < v < 1.2 for v in anchor.values()), anchor)
for name, x in (("silence", np.zeros(FS)), ("5 dB noise", scale(RNG.normal(size=FS), 5))):
    r = em.sharpness_weighted(x, FS, "sharpness_aures")
    check(f"sharpness Aures of {name} is finite", np.isfinite(r["global"]) and np.all(np.isfinite(r["y_axis"])), r["global"])

# ── TNR / PR ─────────────────────────────────────────────────────────────────
TONES = scale(RNG.normal(0, 0.5, T.size) + np.sin(2 * np.pi * 1000 * T) + 0.5 * np.sin(2 * np.pi * 3000 * T), 60)
for kind in ("tnr", "pr"):
    r = em.tonal_ratio(TONES, FS, kind)
    freqs = np.array(r["x_axis"])
    check(f"{kind}: finds the 1 kHz and 3 kHz tones as prominent",
          r["n_prominent"] >= 2 and all(r["prominent"][int(np.argmin(abs(freqs - f)))] for f in (1000, 3000)), (r["x_axis"], r["prominent"]))
    check(f"{kind}: global is not below the strongest tone", r["global"] >= r["max_value"], (r["global"], r["max_value"]))
    check(f"{kind}: tones sorted by frequency", r["x_axis"] == sorted(r["x_axis"]))
    check(f"{kind}: plain Python types (JSON)", all(isinstance(v, bool) for v in r["prominent"]) and isinstance(r["n_prominent"], int))
check("tnr: global equals the one MoSQITo gives for the prominent tones",
      abs(em.tonal_ratio(TONES, FS, "tnr")["global"] - float(np.asarray(tnr_ecma_st(TONES, FS, prominence=True)[0]).ravel()[0])) < 1e-2)
r = em.tonal_ratio(scale(RNG.normal(size=T.size), 60), FS, "tnr")
check("tnr: noise alone has no prominent tone and 0 dB", r["n_prominent"] == 0 and r["global"] == 0.0 and r["max_value"] is None)
for fs2 in (44100, 32000):
    t2 = np.arange(2 * fs2) / fs2
    r = em.tonal_ratio(scale(RNG.normal(0, 0.5, t2.size) + np.sin(2 * np.pi * 1000 * t2), 60), fs2, "tnr")
    check(f"tnr at {fs2} Hz finds 1 kHz", r["n_prominent"] >= 1 and abs(r["x_axis"][0] - 1000) < 5, r["x_axis"])

# ── SII ──────────────────────────────────────────────────────────────────────
QUIET, LOUD = scale(RNG.normal(size=T.size), 30), scale(RNG.normal(size=T.size), 70)
sq, sl = em.speech_intelligibility(QUIET, FS), em.speech_intelligibility(LOUD, FS)
check("SII is between 0 and 1 and falls as the noise rises", 0 <= sl["global"] < sq["global"] <= 1, (sq["global"], sl["global"]))
check("SII: 21 critical bands that add up to the index", len(sq["x_axis"]) == len(sq["y_axis"]) == 21 and abs(sum(sq["y_axis"]) - sq["global"]) < 5e-3)

# ── Metric dispatch of the app ───────────────────────────────────────────────
try:
    from services import audio_service as svc
except Exception as exc:  # the dispatch needs the whole backend (FastAPI, sottek-hearing-model...)
    svc = None
    check("services.audio_service can be imported", False, repr(exc))
if svc is not None:
    for key in ("sharpness_aures", "sharpness_bismarck", "sharpness_fastl", "tnr_ecma", "pr_ecma", "sii_ansi"):
        r = svc._dispatch_metric(TONES, FS, key)
        check(f"dispatch {key}: no error and a global value", "error" not in r and isinstance(r.get("global"), float), r.get("error", r.get("global")))
    check("dispatch sharpness_aures honours the diffuse field",
          svc._dispatch_metric(SIG, FS, "sharpness_aures", field_type="diffuse")["global"] != svc._dispatch_metric(SIG, FS, "sharpness_aures")["global"])
    check("dispatch sii_ansi below 16 kHz is refused with a message", "error" in svc._dispatch_metric(scale(RNG.normal(size=16000), 50), 8000, "sii_ansi"))
    try:
        svc._dispatch_metric(TONES, FS, "nope")
        check("dispatch of an unknown key still raises", False)
    except ValueError:
        check("dispatch of an unknown key still raises", True)
    from utils import limits
    for key in ("sharpness_aures", "sharpness_bismarck", "sharpness_fastl", "tnr_ecma", "pr_ecma", "sii_ansi"):
        check(f"limits know {key}", limits.estimate_mb(key, 10, 48000) is not None and limits.label(key) != key)

print("\nFAILS:", fails)
sys.exit(1 if fails else 0)
