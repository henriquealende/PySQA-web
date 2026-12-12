"""Names of the quantity over time ("Loudness N(t)") that the server sends with every metric result (audit 2.5).

Run from the backend folder:  python ../dev-tests/test_t_labels.py      (no server)
"""
import os
import sys
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
sys.path.insert(0, os.getcwd())

import numpy as np

import services.audio_service as svc
from services.session_store import AudioEntry
from utils.lang import set_lang
set_lang("en")

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


FS = 48000
rng = np.random.default_rng(11)
sigma_pa = 20e-6 * 10 ** (65 / 20)
short = AudioEntry(audio_id="s", name="s", sample_rate=FS, channels=1, duration_s=2.0,
                   data=(sigma_pa * rng.standard_normal(FS * 2)).reshape(-1, 1), raw_path=Path("x"), calibration_pa=1.0)
expected = {"loudness_zwk": "Loudness N(t)", "sharpness_din": "Sharpness S(t)", "roughness_dw": "Roughness R(t)",
            "fluctuation_strength": "Fluctuation strength F(t)"}
for k, lab in expected.items():
    rr = svc.compute_metric(short, k)
    check(f"{k}: t_label is '{lab}'", rr.get("t_label") == lab, rr.get("t_label"))
    again = svc.compute_metric(short, k)
    check(f"{k}: the cached result keeps it", again.get("t_label") == lab)
for k, lab in svc._T_LABELS.items():
    check(f"{k} has a time label ending in (t)", isinstance(lab, str) and lab.endswith("(t)"), lab)
# every metric key the dispatcher knows has a label
keys = ["loudness_zwk", "loudness_ecma", "sharpness_din", "sharpness_aures", "sharpness_bismarck", "sharpness_fastl", "roughness_dw",
        "roughness_ecma", "fluctuation_strength", "fluctuation_ecma", "tonality_ecma", "ipm"]
check("every metric with a time series has a label", all(k in svc._T_LABELS for k in keys))

print()
print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
