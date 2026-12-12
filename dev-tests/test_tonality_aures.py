"""Phase 3B: Aures tonality (port of SQAT's Tonality_Aures1985, GPL-3.0) and its plumbing.

Run from the backend folder:  python ../dev-tests/test_tonality_aures.py      (no server)

The value that defines the unit (1 kHz, 60 dB = 1 t.u.) is checked by validation.py; this file checks the result dictionary, the dispatch,
the limits and standards tables, the error messages, the behaviour the model is built to have (noise is not tonal, a tone in noise is less
tonal than the tone alone, a tone between two bins reads as one on a bin) and that the frames are independent of the sample rate.
It must end with `FAILS: []`.
"""
import os
import sys
import warnings

warnings.filterwarnings("ignore")
sys.path.insert(0, os.getcwd())

import numpy as np

import services.audio_service as svc
from psychoacoustics import tonality_aures as ta
from utils import limits, provenance
from utils.lang import set_lang
set_lang("en")

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail)[:200] if detail != "" else ""), flush=True)
    if not ok:
        fails.append(name)


FS = 48000
P0 = 2e-5
T = np.arange(int(2.0 * FS)) / FS


def tone(f, spl, t=T):
    return P0 * 10 ** (spl / 20) * np.sqrt(2) * np.sin(2 * np.pi * f * t)


rng = np.random.default_rng(5)
noise = rng.standard_normal(T.size) * P0 * 10 ** (60 / 20)

r = ta.tonality_aures(tone(1000, 60), FS)
for k in ("global", "unit", "x_axis", "x_label", "y_axis", "y_label", "plot_type", "time_data", "tonal_weighting", "loudness_weighting"):
    check(f"result has {k}", k in r)
check("unit t.u., stem plot of the components", r["unit"] == "tu" and r["plot_type"] == "stem" and r["y_unit"] == "dB")
check("frames of 250 ms with 50 % overlap: 15 in 2 s", len(r["time_data"]["t"]) == 15 and abs(r["time_data"]["t"][1] - r["time_data"]["t"][0] - 0.125) < 1e-9)
check("one component at 1 kHz", len(r["x_axis"]) == 1 and abs(r["x_axis"][0] - 1000) < 2, r["x_axis"])
check("w_Gr of a pure tone is 1", min(r["loudness_weighting"]) > 0.99)

k_noise = ta.tonality_aures(noise, FS)["global"]
k_mix = ta.tonality_aures(tone(1000, 60) + noise * 10 ** (-10 / 20), FS)["global"]
check("white noise is not tonal (K < 0.05)", k_noise < 0.05, k_noise)
check("a tone 10 dB over the noise level reads between noise and tone", k_noise < k_mix < r["global"], (k_noise, k_mix, r["global"]))
k_off = ta.tonality_aures(tone(1002, 60), FS)["global"]
check("a tone between two bins reads as one on a bin (1002 Hz vs 1000 Hz)", abs(k_off - r["global"]) < 0.01, k_off)
k_lo, k_hi = ta.tonality_aures(tone(1000, 40), FS)["global"], ta.tonality_aures(tone(1000, 80), FS)["global"]
check("tonality grows with the level excess (40 < 60 <= 80 dB)", k_lo < r["global"] <= k_hi + 1e-9, (k_lo, k_hi))
k_44 = ta.tonality_aures(tone(1000, 60, np.arange(int(2.0 * 44100)) / 44100), 44100)["global"]
check("a 44.1 kHz file gives the same value (resampled to 48 kHz)", abs(k_44 - r["global"]) < 0.01, k_44)

try:
    ta.tonality_aures(tone(1000, 60)[: int(0.4 * FS)], FS)
    check("shorter than two frames is refused", False)
except ta.AuresInputError as e:
    check("shorter than two frames is refused", str(e).startswith("too_short"))

d = svc._dispatch_metric(tone(1000, 60), FS, "tonality_aures", field_type="diffuse")
check("dispatch tonality_aures", abs(d.get("global", 0) - r["global"]) < 0.02, d.get("global"))
e = svc._dispatch_metric(tone(1000, 60)[: int(0.3 * FS)], FS, "tonality_aures")
check("dispatch: short input gives a message", "error" in e and "0.5 s" in e["error"], e)
check("limits: COST, TIME and LABELS", "tonality_aures" in limits.COST and "tonality_aures" in limits.TIME and "tonality_aures" in limits.LABELS)
check("provenance: standard of the metric", "Aures" in provenance.METRIC_STANDARDS["tonality_aures"][0])
check("time label", svc._T_LABELS.get("tonality_aures") == "Tonality K(t)")

print("FAILS:", len(fails), fails)
sys.exit(1 if fails else 0)
