"""Phase 3B: audibility of tones in noise, ISO/TS 20065 (written from the standard) and its plumbing.

Run from the backend folder:  python ../dev-tests/test_tonal_audibility.py      (no server)

validation.py checks the audibility of a tone in white noise against the definition (delta_L = L_T - L_G - a_v, L_G = the noise power in the
critical band); this file checks the formulas of the critical band and of the masking index, the result dictionary, the dispatch and the tables.
It must end with `FAILS: []`.
"""
import os
import sys
import warnings

warnings.filterwarnings("ignore")
sys.path.insert(0, os.getcwd())

import numpy as np

import services.audio_service as svc
from psychoacoustics import tonal_audibility as tam
from utils import limits, provenance
from utils.lang import set_lang
set_lang("en")

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail)[:200] if detail != "" else ""), flush=True)
    if not ok:
        fails.append(name)


FS, P0 = 48000, 2e-5
rng = np.random.default_rng(8)

dfc, f1, f2 = tam.critical_band(1000.0)
check("critical band at 1 kHz: 25 + 75 (1 + 1.4)^0.69 = 162.2 Hz", abs(dfc - (25 + 75 * 2.4 ** 0.69)) < 1e-9 and abs(dfc - 162.2) < 0.1, dfc)
check("critical band placed geometrically: f1 f2 = fT^2, f2 - f1 = delta_fc", abs(f1 * f2 - 1e6) < 1e-6 and abs(f2 - f1 - dfc) < 1e-9)
check("masking index at 502 Hz: -2 - lg 2", abs(tam.masking_index(502.0) - (-2 - np.log10(2))) < 1e-12)
check("masking index falls with frequency", tam.masking_index(100.0) > tam.masking_index(1000.0) > tam.masking_index(5000.0))

t = np.arange(9 * FS) / FS
w = rng.standard_normal(t.size)
noise = w / np.sqrt(np.mean(w ** 2)) * P0 * 1e3                # 60 dB white noise
x = noise + np.sqrt(2) * P0 * 10 ** (50 / 20) * np.sin(2 * np.pi * 1000 * t)
r = tam.tonal_audibility(x, FS)
for k in ("global", "unit", "x_axis", "y_axis", "plot_type", "n_spectra", "n_spectra_tonal", "decisive"):
    check(f"result has {k}", k in r)
check("three spectra of 3 s, each with the tone", r["n_spectra"] == 3 and r["n_spectra_tonal"] == 3 and r["block_s"] == 3.0)
check("line spacing within 1.9 to 4 Hz (4.2)", 1.9 <= r["line_spacing_hz"] <= 4.0, r["line_spacing_hz"])
check("the decisive tone is at 1 kHz, one tone in its band", abs(r["decisive"]["f"] - 1000) < 3 and r["decisive"]["n_tones_band"] == 1)
check("time curve of the decisive audibility", r["time_data"] and len(r["time_data"]["values"]) == 3)
n = tam.tonal_audibility(noise, FS)
check("white noise alone: no tone, no value", n["global"] is None and n["no_tone"] and n["time_data"] is None, n["global"])
two = x + np.sqrt(2) * P0 * 10 ** (50 / 20) * np.sin(2 * np.pi * 1040 * t)
r2 = tam.tonal_audibility(two, FS)
check("two tones in one critical band are added (about +3 dB)", 2.0 < r2["global"] - r["global"] < 4.0, (r["global"], r2["global"]))

d = svc._dispatch_metric(x, FS, "tonal_audibility")
check("dispatch tonal_audibility", abs(d.get("global", 0) - r["global"]) < 1e-9)
e = svc._dispatch_metric(x[: FS // 2], FS, "tonal_audibility")
check("dispatch: short input gives a message", "error" in e and "1 s" in e["error"], e)
check("limits: COST and LABELS", "tonal_audibility" in limits.COST and "tonal_audibility" in limits.LABELS)
check("provenance: standard of the metric", "20065" in provenance.METRIC_STANDARDS["tonal_audibility"][0])

print("FAILS:", len(fails), fails)
sys.exit(1 if fails else 0)
