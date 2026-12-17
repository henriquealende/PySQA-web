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

from mosqito.sq_metrics import sharpness_din_st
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
    check(f"{kind}: global is the largest tone (#145), at its frequency", r["global"] == r["max_value"] == max(round(v, 3) for v in r["y_axis"])
          and r["max_tone_hz"] is not None, (r["global"], r["max_value"]))
    check(f"{kind}: prominent flag and energy sum of the prominent tones kept", r["prominent_any"] is True and r["total_prominent"] >= r["global"] - 1e-6)
    cr = r["criterion"]
    check(f"{kind}: criterion line, flat above 1 kHz and higher below", len(cr["f"]) == len(cr["values"]) > 10
          and cr["values"][-1] == (8.0 if kind == "tnr" else 9.0) and cr["values"][0] > cr["values"][-1])
    check(f"{kind}: tones sorted by frequency", r["x_axis"] == sorted(r["x_axis"]))
    check(f"{kind}: plain Python types (JSON)", all(isinstance(v, bool) for v in r["prominent"]) and isinstance(r["n_prominent"], int))
r = em.tonal_ratio(TONES, FS, "tnr")
check("tnr: total_prominent is the energy sum of the prominent tones",
      abs(r["total_prominent"] - 10 * np.log10(sum(10 ** (v / 10) for v, p in zip(r["y_axis"], r["prominent"]) if p))) < 1e-2)


def tone_in_noise(f0, lt, ns, secs=10, seed=3):
    """Sine of `lt` dB SPL + white noise of spectrum level `ns` dB/Hz (Pa)."""
    t = np.arange(secs * FS) / FS
    noise = np.random.default_rng(seed).standard_normal(t.size) * np.sqrt((2e-5) ** 2 * 10 ** (ns / 10) * FS / 2)
    return np.sqrt(2) * 2e-5 * 10 ** (lt / 20) * np.sin(2 * np.pi * f0 * t) + noise


def dfc(f):
    return 25 + 75 * (1 + 1.4 * (f / 1000) ** 2) ** 0.69


# ECMA-74 D: TNR = L_tone - (noise spectrum level + 10 lg delta_fc). MoSQITo 1.2.1 gave 2.8 dB for the 500 Hz case (issue #35)
for f0 in (500, 1000, 125):
    r = em.tonal_ratio(tone_in_noise(f0, 75 if f0 == 125 else 70, 40 if f0 == 125 else 30), FS, "tnr")
    exp = (75 if f0 == 125 else 70) - (40 if f0 == 125 else 30) - 10 * np.log10(dfc(f0))
    i = int(np.argmin(np.abs(np.array(r["x_axis"]) - f0)))
    check(f"tnr of a {f0} Hz tone in white noise follows the definition", abs(r["y_axis"][i] - exp) < 0.5, (r["y_axis"][i], round(exp, 2)))
# PR of a 125 Hz tone: the lower band (20-75 Hz) lies below the tone search; MoSQITo 1.2.1 left it empty (PR 3 dB high)
r = em.tonal_ratio(tone_in_noise(125, 75, 40), FS, "pr")
i = int(np.argmin(np.abs(np.array(r["x_axis"]) - 125)))
check("pr of a 125 Hz tone in white noise is about 10 lg(W_tone / W_band + 1)", abs(r["y_axis"][i] - 15.0) < 0.5, r["y_axis"][i])
r = em.tonal_ratio(scale(RNG.normal(size=T.size), 60), FS, "tnr")
check("tnr: noise alone has no prominent tone, and no 0 dB that reads as a value (#145)",
      r["n_prominent"] == 0 and r["prominent_any"] is False and r["total_prominent"] is None
      and (r["global"] is None or r["global"] == r["max_value"]), (r["global"], r["max_value"]))
# a tone just under the criterion: the global value is its TNR, not 0 (#145)
r = em.tonal_ratio(tone_in_noise(1250, 60, 33), FS, "tnr")
check("tnr: a tone under the criterion keeps its value as the global (not 0)", r["global"] is not None and 0 < r["global"] < 8
      and r["prominent_any"] is False and abs(r["max_tone_hz"] - 1250) < 5, (r["global"], r["max_tone_hz"], r["prominent"]))
for fs2 in (44100, 32000):
    t2 = np.arange(2 * fs2) / fs2
    r = em.tonal_ratio(scale(RNG.normal(0, 0.5, t2.size) + np.sin(2 * np.pi * 1000 * t2), 60), fs2, "tnr")
    check(f"tnr at {fs2} Hz finds 1 kHz", r["n_prominent"] >= 1 and abs(r["x_axis"][0] - 1000) < 5, r["x_axis"])

# ── SII ──────────────────────────────────────────────────────────────────────
QUIET, LOUD = scale(RNG.normal(size=T.size), 30), scale(RNG.normal(size=T.size), 70)
sq, sl = em.speech_intelligibility(QUIET, FS), em.speech_intelligibility(LOUD, FS)
check("SII is between 0 and 1 and falls as the noise rises", 0 <= sl["global"] < sq["global"] <= 1, (sq["global"], sl["global"]))
check("SII: 18 one-third octave bands that add up to the index", len(sq["x_axis"]) == len(sq["y_axis"]) == 18 and abs(sum(sq["y_axis"]) - sq["global"]) < 5e-4)
from psychoacoustics import sii as sii_mod  # noqa: E402
SSL = np.array([90, 5] + [40] * 12 + [-10] * 4, float)
NSL = np.array([10, -10, -10, 75] + [-10] * 10 + [10] * 4, float)
THR = np.array([90] + [0] * 17, float)
check("SII core: first case of the ANSI working group's program (0.445)", abs(sii_mod.sii_core(SSL, NSL, THR)[0] - 0.445) < 1e-3)
check("SII core: second case, own band importance (0.438)",
      abs(sii_mod.sii_core(SSL, NSL, THR, np.array([0] * 9 + [0.1] * 7 + [0.3, 0]))[0] - 0.438) < 1e-3)
for ns in (0, 10, 20):
    w = RNG.standard_normal(10 * FS) * np.sqrt((2e-5) ** 2 * 10 ** (ns / 10) * FS / 2)
    got, _, nsl = sii_mod.sii_from_noise(w, FS)
    exp = sii_mod.sii_core(sii_mod.SPEECH["normal"], np.full(18, float(ns)))[0]
    check(f"SII of white noise of {ns} dB/Hz equals the core with N' = {ns} dB", abs(got - exp) < 0.01 and np.all(np.abs(nsl - ns) < 1), (round(got, 4), round(exp, 4)))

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
