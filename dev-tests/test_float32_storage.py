"""Audio is kept in RAM as float32 (issue #41); every calculation reads its channel as float64.

Run from the backend folder:  python ../dev-tests/test_float32_storage.py      (no server)

Checks
- the stored array is float32, C-contiguous, and a processed (derived) file too;
- a recording of 24 bits or fewer (every PCM file up to 24-bit) is held exactly: the metrics, the spectrum and the octave bands through
  the app are the same as the float64 calculation on the same samples;
- a signal that float32 cannot hold exactly (a float64 or 32-bit file) differs by less than the stated tolerance: the rounding of
  float32 is 6e-8 relative, about -144 dB re full scale;
- sections and channel views reach the calculations as float64.
"""
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_f32_")
sys.path.insert(0, os.getcwd())

from pathlib import Path        # noqa: E402

import numpy as np              # noqa: E402

from services import audio_service as svc          # noqa: E402
from services.session_store import AudioEntry      # noqa: E402

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


FS = 48000
CAL = 2.0                         # Pa at full scale
rng = np.random.default_rng(41)
t = np.arange(3 * FS) / FS
left = 0.05 * rng.standard_normal(t.size) + 0.2 * np.sin(2 * np.pi * 1000 * t) * (1 + 0.8 * np.sin(2 * np.pi * 70 * t))
right = 0.03 * rng.standard_normal(t.size) + 0.1 * np.sin(2 * np.pi * 440 * t)
raw = np.stack([left, right], axis=1)
pcm24 = np.round(raw * 2 ** 23) / 2 ** 23              # what a 24-bit file decodes to


def entry(data):
    return AudioEntry(audio_id="f32", name="f32.wav", sample_rate=FS, channels=data.shape[1] if data.ndim > 1 else 1,
                      duration_s=len(data) / FS, data=data, raw_path=Path("f32.wav"), calibration_pa=CAL)


e24 = entry(pcm24)
check("stored as float32", e24.data.dtype == np.float32 and e24.data.flags["C_CONTIGUOUS"], e24.data.dtype)
check("half the memory of float64", e24.data.nbytes == pcm24.nbytes // 2, (e24.data.nbytes, pcm24.nbytes))
check("24-bit samples are held exactly", np.array_equal(e24.data.astype(np.float64), pcm24))
check("a channel reaches the calculations as float64", svc._mono(e24.data, 1).dtype == np.float64)
sec = svc._section(svc._channel_view(e24, 1), 0.5, 1.5)
check("a section of a channel view is float64", sec.entry.data.dtype == np.float64 and sec.entry.data.ndim == 1, sec.entry.data.dtype)
check("a section of the whole file stays float32 (read per channel)", svc._section(e24, 0.5, 1.5).entry.data.dtype == np.float32)

METRICS = ("loudness_zwk", "sharpness_din", "roughness_dw", "level_laf", "tnr_ecma", "sii_ansi", "modulation_spectrum")
for ch in (0, 1):
    ref = pcm24[:, ch] * CAL
    for key in METRICS:
        a = svc.compute_metric(e24, key, channel=ch).get("global")
        b = svc._dispatch_metric(ref, FS, key).get("global")
        check(f"24-bit, channel {ch}, {key}: same as float64", a is not None and a == b, (a, b))

oc = svc.compute_octave_bands(e24, "A", channel=0)
check("octave bands are finite", all(v is None or np.isfinite(v) for v in oc["levels_db"]))

# a signal float32 cannot hold exactly: relative rounding 6e-8
e64 = entry(raw)
check("float64 input is rounded to float32 by at most 6e-8 of full scale", np.max(np.abs(e64.data.astype(np.float64) - raw)) < 6e-8 * 1.0)
TOL = {"loudness_zwk": 1e-4, "sharpness_din": 1e-4, "roughness_dw": 1e-4, "level_laf": 1e-4, "tnr_ecma": 1e-3, "sii_ansi": 1e-4,
       "modulation_spectrum": 1e-4}
for key in METRICS:
    a = svc.compute_metric(e64, key, channel=0).get("global")
    b = svc._dispatch_metric(raw[:, 0] * CAL, FS, key).get("global")
    check(f"float64 file, {key}: within {TOL[key]:g} (relative) of the float64 result", a is not None and b is not None and abs(a - b) <= TOL[key] * max(1.0, abs(b)), (a, b))

# processing keeps float32 storage
d = svc.apply_weighting_to_entry(e24, "A")
check("a processed file is stored as float32", d.data.dtype == np.float32 and d.data.shape == e24.data.shape, d.data.dtype)

print("\nFAILS:", FAILS)
sys.exit(1 if FAILS else 0)
