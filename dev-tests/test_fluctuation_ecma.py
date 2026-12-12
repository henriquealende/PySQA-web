"""Fluctuation strength ECMA-418-2 (psychoacoustics/fluctuation_ecma.py): the calibration tone, the modulation-frequency sweep,
the input checks, and the metric dispatch and limits. No server needed. Run it from the `backend` folder with its virtualenv:

    cd backend
    .venv\\Scripts\\python.exe ..\\dev-tests\\test_fluctuation_ecma.py

It must end with `FAILS: []`. The reference values come from the README of ecma418-torch (1 kHz, 100 % AM at 4 Hz, 60 dB overall,
10 s: 0.99579 vacil with the printed parameters) and from this module's own checks against that package's test files (relative
difference at most 2e-4 with the reference-code parameters, which are this module's defaults).
"""
import os
import sys
import warnings

warnings.filterwarnings("ignore")
sys.path.insert(0, os.getcwd())

import numpy as np
from scipy.signal import resample_poly

from psychoacoustics import fluctuation_ecma as fe
from services import audio_service as svc
from utils import limits

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail)[:200] if detail != "" else ""), flush=True)
    if not ok:
        fails.append(name)


FS = 48000
T = np.arange(10 * FS) / FS


def am(fm, db=60.0, dur=10):
    t = T[: int(dur * FS)]
    return 2e-5 * 10 ** (db / 20) * np.sqrt(2) / np.sqrt(1.5) * (1 + np.sin(2 * np.pi * fm * t)) * np.sin(2 * np.pi * 1000 * t)


r = fe.fluctuation_strength(am(4), FS, newton_cap=2e-4, require_fundamental=False, eps=2.2e-16)
check("calibration tone with the printed parameters = 0.99579 vacil", abs(r["single"] - 0.99579) < 2e-3, r["single"])
r = fe.fluctuation_strength(am(4), FS)
check("calibration tone with the defaults is close to 1 vacil", 0.98 < r["single"] < 1.01, r["single"])
check("output shapes", r["specific"].shape[1] == 53 and r["specific_avg"].shape == (53,) and len(r["time"]) == len(r["time_dependent"]))
check("the peak is at the 1 kHz band (z around 8.5 Bark)", abs(fe.Z[int(np.argmax(r["specific_avg"]))] - 8.5) <= 1.0)

sweep = {fm: fe.fluctuation_strength(am(fm), FS)["single"] for fm in (1, 4, 16, 32)}
check("sweep: maximum at 4 Hz, falls at 1 Hz and 16 Hz, near zero at 32 Hz",
      sweep[4] > sweep[1] and sweep[4] > sweep[16] and sweep[32] < 0.05, sweep)
check("unmodulated tone gives ~0", fe.fluctuation_strength(am(0.0) * 0 + 0.0283 * np.sin(2 * np.pi * 1000 * T), FS)["single"] < 0.02)
check("44.1 kHz input is resampled", abs(fe.fluctuation_strength(resample_poly(am(4), 441, 480), 44100)["single"] - r["single"]) < 0.05)

for name, x in (("short", am(4, dur=0.5)), ("nan", np.full(2 * FS, np.nan))):
    try:
        fe.fluctuation_strength(x, FS)
        check("refuses " + name, False)
    except fe.FluctuationInputError:
        check("refuses " + name, True)

out = svc._dispatch_metric(am(4, dur=3), FS, "fluctuation_ecma")
check("dispatch: dictionary contract", out.get("unit") == "vacil" and len(out["x_axis"]) == 53 == len(out["y_axis"])
      and out["plot_type"] == "bar_or_line" and len(out["time_data"]["t"]) == len(out["time_data"]["values"]) > 0, list(out))
check("dispatch: too short is an error message", "error" in svc._dispatch_metric(am(4, dur=0.5), FS, "fluctuation_ecma"))
check("limits: COST and LABELS", "fluctuation_ecma" in limits.COST and "fluctuation_ecma" in limits.LABELS and "fluctuation_ecma" in limits.TIME)

print("FAILS:", fails)
sys.exit(1 if fails else 0)
