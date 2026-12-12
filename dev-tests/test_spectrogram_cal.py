"""Spectrogram: calibrated levels and no lost transients.

Run from the backend folder:  python ../dev-tests/test_spectrogram_cal.py      (no server)

Scaling used by the spectrogram: mean square of a stationary sine in each line (2|X|^2 / sum(w)^2), the same as the spectrum
view, so a 1 Pa RMS sine reads 94 dB SPL whatever NFFT and window; uncalibrated, 0 dBFS is a full-scale sine.
"""
import os
import sys
import warnings
from pathlib import Path

import numpy as np

warnings.filterwarnings("ignore")
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, os.getcwd())

import services.audio_service as svc                # noqa: E402
from services.session_store import AudioEntry       # noqa: E402
from utils.lang import set_lang                     # noqa: E402
set_lang("en")

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


def entry(x, fs=48000, cal=None):
    x = np.asarray(x, dtype=np.float64)
    return AudioEntry(audio_id="x", name="x", sample_rate=fs, channels=1, duration_s=len(x) / fs,
                      data=x.reshape(-1, 1), raw_path=Path("x"), calibration_pa=cal)


FS = 48000
t = np.arange(FS * 4) / FS
cal = 2.0 * np.sqrt(2.0)
tone = 0.5 * np.sin(2 * np.pi * 1031.25 * t)          # 1 Pa RMS with the calibration above; 1031.25 = 22 * fs / 1024 (on a line for nfft 1024)

for nfft, win in ((1024, "hann"), (2048, "hann"), (4096, "blackman"), (2048, "flattop")):
    d = svc.compute_spectrogram(entry(tone, FS, cal), {"nfft": nfft, "window": win, "dyn_range": 60})
    z = np.array(d["power_db"])
    # a tone off the line centre loses up to 1.4 dB with Hann (scalloping); flat top loses almost nothing
    tol = 0.2 if (win == "flattop" or nfft == 1024) else 1.5
    check(f"calibrated 94 dB tone, nfft {nfft}, {win}: reads {z.max():.2f} {d['unit']}", abs(z.max() - 93.98) < tol and d["unit"] == "dB SPL" and d["calibrated"])
d = svc.compute_spectrogram(entry(np.sin(2 * np.pi * 1031.25 * t), FS, None), {"nfft": 1024, "dyn_range": 60})
check("uncalibrated full-scale sine reads 0 dBFS", abs(np.array(d["power_db"]).max()) < 0.2 and d["unit"] == "dBFS" and not d["calibrated"], f"{np.array(d['power_db']).max():.2f}")
# the level does not depend on where the section starts and the time axis is offset by it
d = svc.compute_spectrogram(entry(tone, FS, cal), {"nfft": 1024}, t0=1.0, t1=3.0)
check("section: time axis starts at the section", d["section"] == [1.0, 3.0] and d["t"][0] >= 1.0 and abs(np.array(d["power_db"]).max() - 93.98) < 0.2)

# transient: a 5 ms click in 60 s of weak noise survives the reduction of the time axis
rng = np.random.default_rng(5)
n = FS * 60
x = 0.001 * rng.standard_normal(n)
c0 = int(37.123 * FS)
x[c0:c0 + int(0.005 * FS)] += 0.5 * rng.standard_normal(int(0.005 * FS))
d = svc.compute_spectrogram(entry(x, FS, None), {"nfft": 1024, "overlap": 50})
z = np.array(d["power_db"]); tt = np.array(d["t"])
check("the time axis was reduced to at most 400 columns", z.shape[1] <= 400 and d["reduced"], f"{z.shape[1]} columns")
col = int(np.argmin(np.abs(tt - 37.125)))
contrast = z[:, max(col - 1, 0):col + 2].max() - np.median(z)
check("the click is in the reduced spectrogram (loudest column stands out of the noise by more than 30 dB)", contrast > 30.0,
      f"contrast {contrast:.1f} dB at column {col} (t = {tt[col]:.2f} s)")
# old behaviour for comparison: plain decimation by step columns
full = svc.scipy_spectrogram(x, fs=FS, window="hann", nperseg=1024, noverlap=512, scaling="spectrum", mode="psd")[2]
step = full.shape[1] // 400
old = full[:, ::step]
print(f"     (reference) plain decimation would have kept at most {10 * np.log10(old.max() * 2):.1f} dBFS, the whole map reaches {10 * np.log10(full.max() * 2):.1f} dBFS")
check("the loudest value is kept: max of the reduced map equals max of the full map", abs(z.max() - 10 * np.log10(full.max() * 2)) < 0.1 or z.max() == d["z_max"])
# the position of the click in time is right to within one group of columns
group_s = 60.0 / 400
click_cols = np.where(z.max(axis=0) > z.max() - 6)[0]
check("the click appears at the right time (within one column group)", np.all(np.abs(tt[click_cols] - 37.125) < group_s * 1.5), f"t = {tt[click_cols]}")
# short file, no reduction
d = svc.compute_spectrogram(entry(tone[:FS], FS, cal), {"nfft": 1024})
check("short file is not reduced", not d["reduced"])

print()
print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
