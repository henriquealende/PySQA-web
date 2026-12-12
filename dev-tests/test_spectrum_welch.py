"""Averaged spectrum and PSD (Welch): levels against known signals.

Run from the backend folder:  python ../dev-tests/test_spectrum_welch.py      (no server)

References that do not come from the code under test: a sine of known RMS (94 dB SPL = 1 Pa RMS), white noise of
known variance (PSD = variance / (fs/2)), Parseval (the integral of the PSD is the mean square), and scipy.signal.welch.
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
from scipy.signal import welch                      # noqa: E402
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
P0 = 20e-6
rng = np.random.default_rng(3)

# (1) calibrated 1 kHz sine of 94 dB SPL: 1 Pa RMS. Digital amplitude 0.5 with calibration 2 * sqrt(2) Pa/FS -> 1 Pa RMS
t = np.arange(FS * 6) / FS
cal = 2.0 * np.sqrt(2.0)
x = 0.5 * np.sin(2 * np.pi * 1000.0 * t)           # amplitude 0.5 FS = sqrt(2) Pa peak = 1 Pa RMS
for label, prm in (("default (Welch 8192, 50 %, Hann)", {}), ("whole file", {"nperseg": 0}),
                   ("Blackman", {"window": "blackman"}), ("flat top", {"window": "flattop"}), ("1024 rect", {"nperseg": 1024, "window": "rect"})):
    r = svc.compute_spectrum(entry(x, FS, cal), params=prm)
    peak = max(r["magnitude_db"])
    # a tone that falls exactly on a line reads its level; between lines the Hann scalloping loss is up to 1.42 dB (flat top: 0.01 dB)
    tol = 0.2 if (r["params"]["window"] in ("flattop",) or 1000.0 % r["params"]["df_hz"] < 1e-9) else \
        {"hann": 1.5, "blackman": 1.2, "boxcar": 4.0}[r["params"]["window"]]      # scalloping loss of the window (worst case between lines)
    check(f"94 dB SPL sine, {label}: peak {peak:.2f} dB, unit {r['unit']}", abs(peak - 93.98) < tol, f"df {r['params']['df_hz']:.3f} Hz, tolerance {tol}")
# a tone exactly on a line (1000 Hz = 48 x 1000/48 ... use fs/nperseg = 46.875 Hz: 1031.25 Hz is line 22)
f_on = 22 * FS / 1024
x_on = 0.5 * np.sin(2 * np.pi * f_on * t)
r = svc.compute_spectrum(entry(x_on, FS, cal), params={"nperseg": 1024})
check("94 dB SPL sine on a line reads 94 +- 0.2 dB (Hann, 1024)", abs(max(r["magnitude_db"]) - 93.98) < 0.2, f"{max(r['magnitude_db']):.2f} dB")
# any frequency, flat-top window: within 0.2 dB
r = svc.compute_spectrum(entry(x, FS, cal), params={"nperseg": 4096, "window": "flattop"})
check("94 dB SPL sine at any frequency, flat-top window: 94 +- 0.2 dB", abs(max(r["magnitude_db"]) - 93.98) < 0.2, f"{max(r['magnitude_db']):.2f} dB")
# uncalibrated: a full-scale sine reads 0 dBFS (peak convention kept from before)
fs_sine = np.sin(2 * np.pi * f_on * t)
r = svc.compute_spectrum(entry(fs_sine, FS, None), params={"nperseg": 1024})
check("uncalibrated full-scale sine reads 0 dBFS, unit dBFS", abs(max(r["magnitude_db"])) < 0.2 and r["unit"] == "dBFS", f"{max(r['magnitude_db']):.2f} {r['unit']}")

# (2) white noise of known variance: PSD = sigma^2 / (fs/2) per hertz
sigma = 0.1
noise = sigma * rng.standard_normal(FS * 30)
for cal_, unit_ref in ((None, 1.0), (3.0, P0)):
    sc = cal_ if cal_ else 1.0
    r = svc.compute_spectrum(entry(noise, FS, cal_), params={"scaling": "psd"})
    f = np.array(r["freqs"]); y = np.array(r["magnitude_db"])
    expect = 10 * np.log10((sigma * sc) ** 2 / (FS / 2) / unit_ref ** 2)
    band = (f > 200) & (f < 20000)
    check(f"white-noise PSD level ({'calibrated' if cal_ else 'uncalibrated'}): {np.mean(y[band]):.2f} dB vs {expect:.2f} dB, unit {r['unit']}",
          abs(np.mean(y[band]) - expect) < 0.5)
# Parseval with the raw lines (no reduction): integral of the PSD = mean square
x2 = 0.2 * rng.standard_normal(FS * 10) + 0.3 * np.sin(2 * np.pi * 440.3 * np.arange(FS * 10) / FS)
e2 = entry(x2, FS, 5.0)
r = svc.compute_spectrum(e2, params={"scaling": "psd", "nperseg": 2048})
f = np.array(r["freqs"]); psd = P0 ** 2 * 10 ** (np.array(r["magnitude_db"]) / 10)
check("lines are not reduced for 2048 points of the block (1025 lines)", len(f) == 1025)
integral = float(np.sum(psd) * (f[1] - f[0]))
ms = float(np.mean((x2 * 5.0) ** 2))
check("Parseval: integral of the PSD equals the mean square (1 %)", abs(integral / ms - 1) < 0.01, f"{integral:.4f} vs {ms:.4f} Pa^2")
# and the one-sided spectrum scaling: sum of the lines equals the mean square too
r = svc.compute_spectrum(e2, params={"scaling": "spectrum", "nperseg": 2048})
lines = P0 ** 2 * 10 ** (np.array(r["magnitude_db"]) / 10)
enbw_bins = r["params"]["enbw_hz"] / r["params"]["df_hz"]
check("spectrum scaling: sum of the lines equals the mean square times the ENBW in bins (1 %)", abs(np.sum(lines) / (ms * enbw_bins) - 1) < 0.01, f"{np.sum(lines):.4f} vs {ms * enbw_bins:.4f} (ENBW {enbw_bins:.3f} bins)")

# (3) against scipy.signal.welch
xs = rng.standard_normal(FS * 5)
r = svc.compute_spectrum(entry(xs, FS, None), params={"scaling": "psd", "nperseg": 4096, "overlap": 50, "window": "hann"})
fw, pw = welch(xs, fs=FS, window="hann", nperseg=4096, noverlap=2048, detrend=False, scaling="density")
mine = 10 ** (np.array(r["magnitude_db"]) / 10)
check("PSD equals scipy.signal.welch (0.01 dB)", len(mine) == len(pw) and np.max(np.abs(10 * np.log10(mine[1:-1] / pw[1:-1]))) < 0.01,
      f"{np.max(np.abs(10 * np.log10(mine[1:-1] / pw[1:-1]))):.4f} dB")
check("parameters returned", r["params"]["nperseg"] == 4096 and r["params"]["n_averages"] == 1 + (len(xs) - 4096) // 2048
      and abs(r["params"]["df_hz"] - FS / 4096) < 1e-9 and abs(r["params"]["enbw_hz"] - 1.5 * FS / 4096) < 0.01 and r["params"]["window"] == "hann",
      str(r["params"]))

# (4) averaging smooths noise: the scatter of the curve falls with the number of averages
w1 = svc.compute_spectrum(entry(noise, FS, None), params={"nperseg": 0})
w2 = svc.compute_spectrum(entry(noise, FS, None), params={"nperseg": 8192})
sd = lambda r: np.std(np.array(r["magnitude_db"])[(np.array(r["freqs"]) > 1000) & (np.array(r["freqs"]) < 10000)])
check("Welch average makes the noise floor smoother than one FFT of the whole file", sd(w2) < sd(w1) / 2, f"std {sd(w1):.2f} dB -> {sd(w2):.2f} dB ({w2['params']['n_averages']} averages)")

# (5) defaults: 8192 at 48 kHz, half of it at 24 kHz; a short file is one block
d = svc.compute_spectrum(entry(noise, FS, None))
check("default is Welch, 8192 samples, 50 % overlap, Hann at 48 kHz", d["params"]["nperseg"] == 8192 and d["params"]["overlap_pct"] == 50 and d["params"]["window"] == "hann" and d["scaling"] == "spectrum")
check("default block size follows the sample rate", svc.default_spectrum_nperseg(24000) == 4096 and svc.default_spectrum_nperseg(96000) == 16384 and svc.default_spectrum_nperseg(44100) == 8192)
sh = svc.compute_spectrum(entry(0.1 * np.sin(2 * np.pi * 440 * np.arange(1000) / FS), FS, None))
check("a file shorter than the block is one block (old look)", sh["params"]["single_block"] and len(sh["freqs"]) == 501 and sh["params"]["n_averages"] == 1)
dd = svc.compute_spectrum(entry(noise, FS, None), params={"df": 1.0})
check("df sets the resolution", abs(dd["params"]["df_hz"] - 1.0) < 1e-6 and dd["params"]["nperseg"] == FS)
# plotting reduction keeps the peak of a tone (a long block has more lines than the plot has points)
tone = 0.3 * np.sin(2 * np.pi * 7001.3 * t)
rr = svc.compute_spectrum(entry(tone + 0.001 * rng.standard_normal(len(tone)), FS, None), params={"nperseg": 0})
check("reduced curve keeps the tone peak (-10.46 dBFS peak reading within 1.5 dB)", len(rr["freqs"]) <= 2400 and abs(max(rr["magnitude_db"]) - 20 * np.log10(0.3)) < 1.5, f"{max(rr['magnitude_db']):.2f}")
# stereo
st = entry(x, FS, cal); st.data = np.stack([x, 0.1 * x], axis=1)
rs = svc.compute_spectrum(st, params={"scaling": "psd"})
check("stereo: two curves, same parameters", [c["name"] for c in rs["channels"]] == ["L", "R"] and rs["magnitude_db"] == rs["channels"][0]["magnitude_db"])
for bad in ({"scaling": "x"}, {"window": "x"}):
    try:
        svc.compute_spectrum(entry(x, FS, None), params=bad)
        check(f"bad parameter {bad} refused", False)
    except svc.SectionError:
        check(f"bad parameter {bad} refused", True)

print()
print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
