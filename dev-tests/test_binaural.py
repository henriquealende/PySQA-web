"""Phase 3B: binaural loudness and roughness of ECMA-418-2 (the two ears combined band by band, Formulas 118 and 112).

Run from the backend folder:  python ../dev-tests/test_binaural.py      (no server; ~30 s: ECMA-418-2 is slow)

validation.py checks the combination against the formula; this file checks the plumbing: the request option, its cache key, the refusals
(another metric, a mono file), the ears in the result and that the time and memory checks count both ears. It must end with `FAILS: []`.
"""
import os
import sys
import tempfile
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
os.environ.setdefault("PYSQA_TMP_DIR", tempfile.mkdtemp(prefix="pysqa_bin_"))
sys.path.insert(0, os.getcwd())

import numpy as np

from services import audio_service as A
from services.session_store import AudioEntry
from psychoacoustics.binaural import BINAURAL_METRICS
from utils import limits
from utils.lang import set_lang
set_lang("en")

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail)[:200] if detail != "" else ""), flush=True)
    if not ok:
        fails.append(name)


FS = 48000
t = np.arange(int(1.5 * FS)) / FS
x = np.sqrt(2) * 2e-5 * 100 * np.sin(2 * np.pi * 1000 * t)          # 1 kHz, 40 dB


def entry(data, name="b.wav"):
    data = np.asarray(data)
    ch = 1 if data.ndim == 1 else data.shape[1]
    return AudioEntry(audio_id="b", name=name, sample_rate=FS, channels=ch, duration_s=len(t) / FS, data=data, raw_path=Path("b"), calibration_pa=1.0)


st = entry(np.stack([x, 0.5 * x], axis=1))
r = A.compute_metric(st, "loudness_ecma", binaural=True)
check("binaural loudness has both ears and the flag", r.get("binaural") is True and set(r.get("ears", {})) == {"L", "R"}, r.get("ears"))
check("left ear louder than right", r["ears"]["L"] > r["ears"]["R"] > 0)
check("binaural value between the ears (root mean square of the specific loudness)", r["ears"]["R"] < r["global"] < r["ears"]["L"], r["global"])
check("labelled L+R", r.get("channel_name") == "L+R")
check("cached apart from the left channel alone", any(k.endswith("_bin") for k in st._cache))
mono = A.compute_metric(st, "loudness_ecma")
check("the one-channel result is still the left ear", abs(mono["global"] - r["ears"]["L"]) < 0.02, (mono["global"], r["ears"]["L"]))
for bad, ent, why in (("sharpness_din", st, "another metric"), ("loudness_ecma", entry(x), "a mono file")):
    try:
        A.compute_metric(ent, bad, binaural=True)
        check(f"binaural refused for {why}", False)
    except A.ChannelError as e:
        check(f"binaural refused for {why}", "binaural" in str(e).lower(), str(e))
check("loudness and roughness have a binaural form, tonality has none", set(BINAURAL_METRICS) == {"loudness_ecma", "roughness_ecma"})

# The time check counts both ears: a length that fits for one channel but not for two is refused only when binaural
if limits.MAX_COMPUTE_S:
    one = limits.estimate_s("roughness_ecma", 1.0, FS)
    secs = 0.75 * limits.MAX_COMPUTE_S / one
    try:
        limits.check_time("roughness_ecma", secs, FS)
        ok1 = True
    except limits.ResourceLimitError:
        ok1 = False
    try:
        limits.check_time("roughness_ecma", secs * 2, FS)
        ok2 = False
    except limits.ResourceLimitError:
        ok2 = True
    check("time check: twice the length is what two ears cost", ok1 and ok2, secs)

print("FAILS:", len(fails), fails)
sys.exit(1 if fails else 0)
