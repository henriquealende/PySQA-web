"""Bank of example sounds (#116): every scale goes low < medium < high in its own metric, every file is a valid calibrated WAV
that does not clip, the router serves them and refuses unknown ids, and the run-up's tachometer gives the RPM it was made with.

Run from backend/: python ../dev-tests/test_example_sounds.py
"""
import io
import os
import sys
import warnings

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))
os.chdir(os.path.join(os.path.dirname(__file__), "..", "backend"))
warnings.filterwarnings("ignore")

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

from main import app
from services import audio_service as svc
from utils import example_sounds as ex
from utils import reference_sounds as rs

FAILS = []


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name + (f"  {detail}" if detail else ""))
    if not ok:
        FAILS.append(name)


check("same calibration as the reference sounds", ex.FULL_SCALE_PA == rs.FULL_SCALE_PA and ex.SENSITIVITY_MV_PA == rs.SENSITIVITY_MV_PA)
check("ids are unique and do not clash with the reference sounds", len(set(ex.ids())) == len(ex.ids()) and not set(ex.ids()) & set(rs.ids()))

for s in ex.SETS:
    vals = []
    for lv in ex.LEVELS:
        r = svc._dispatch_metric(ex.pressure(f"{s['id']}_{lv}"), ex.FS, s["metric"])
        vals.append(r.get("global"))
    ok = all(v is not None for v in vals) and vals[0] < vals[1] < vals[2] and vals[2] > 1.5 * vals[0]
    check(f"scale {s['id']}: {s['metric']} grows low < mid < high", ok, str([round(v, 3) if v is not None else None for v in vals]))

for sid in ex.ids():
    x, fs = sf.read(io.BytesIO(ex.wav_bytes(sid)))
    check(f"{sid}: float WAV at {ex.FS} Hz, no clipping", fs == ex.FS and np.max(np.abs(x)) < 1.0 and np.all(np.isfinite(x)))

# run-up: one tachometer pulse per revolution, 1200 -> 4200 RPM in 10 s
x = ex.pressure("runup")
tacho = x[:, 1] > 0.25 * ex.FULL_SCALE_PA
rises = np.flatnonzero(np.diff(tacho.astype(int)) > 0) / ex.FS
rpm = 60 / np.diff(rises)
check("run-up tachometer: about 1200 RPM at the start and 4200 at the end", abs(rpm[0] - 1200) < 30 and abs(rpm[-1] - 4200) < 60,
      f"{rpm[0]:.0f} .. {rpm[-1]:.0f}")
check("run-up has two channels", x.ndim == 2 and x.shape[1] == 2)

c = TestClient(app)
r = c.get("/api/example-sounds", headers={"Accept-Language": "pt-BR"})
cat = r.json()
check("catalogue: scales and scenes", r.status_code == 200 and len(cat["scales"]) == len(ex.SETS) and len(cat["scenes"]) == len(ex.SCENES))
check("catalogue: three items per scale, low/mid/high", all([i["level"] for i in s["items"]] == list(ex.LEVELS) for s in cat["scales"]))
r = c.get("/api/example-sounds/loudness_low.wav")
check("a WAV is served", r.status_code == 200 and r.headers["content-type"] == "audio/wav" and r.content[:4] == b"RIFF")
check("an unknown id is 404", c.get("/api/example-sounds/nope.wav").status_code == 404)
check("a bad id is refused", c.get("/api/example-sounds/Bad-Id.wav").status_code == 422)

print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
