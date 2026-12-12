"""Processing keeps every channel (filter, window, weighting and loudness adjustment on a stereo file with different L/R)
and metric results carry the `calibrated` flag.

No server needed. Run from `backend/`:

    python ../dev-tests/test_channels.py

It must end with `FAILS: []`.
"""
import os
import sys
import tempfile
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
os.environ.setdefault("PYSQA_TMP_DIR", tempfile.mkdtemp(prefix="pysqa_ch_"))
sys.path.insert(0, os.getcwd())

import numpy as np
from services import audio_service as A
from services.session_store import AudioEntry

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail)[:200] if detail != "" else ""), flush=True)
    if not ok:
        fails.append(name)


fs = 48000
t = np.arange(fs * 2) / fs


def make(left, right, name="st.wav"):
    data = np.stack([left, right], axis=1)
    return AudioEntry(audio_id="x", name=name, sample_rate=fs, channels=2, duration_s=len(t) / fs, data=data, raw_path=Path("x"))


def rms(x):
    x = x[fs // 2: -fs // 2]
    return float(np.sqrt(np.mean(x ** 2)))


tone = lambda f, a=0.1: a * np.sin(2 * np.pi * f * t)

# L = 200 Hz, R = 5 kHz: a 1 kHz low-pass must keep L and remove R (the old code copied L onto R)
e = make(tone(200), tone(5000))
out = A.apply_filter_to_entry(e, "Low-pass", cutoff=1000.0)
check("filter: stereo output", out.data.ndim == 2 and out.data.shape == e.data.shape, out.data.shape)
check("filter: left kept", rms(out.data[:, 0]) > 0.9 * rms(e.data[:, 0]))
check("filter: right filtered on its own", rms(out.data[:, 1]) < 0.01 * rms(e.data[:, 1]), rms(out.data[:, 1]))
out = A.apply_filter_to_entry(e, "Band-pass", cutoff=[3000.0, 8000.0])
check("band-pass: right kept, left removed", rms(out.data[:, 1]) > 0.9 * rms(e.data[:, 1]) and rms(out.data[:, 0]) < 0.01 * rms(e.data[:, 0]))
e_n = make(tone(200), tone(1100))                           # 1100 Hz is not a harmonic of 200 Hz
out = A.apply_filter_to_entry(e_n, "Harmonic Notch", fundamental=200.0, q_factor=30.0)
check("notch: left removed, right kept", rms(out.data[:, 0]) < 0.05 * rms(e_n.data[:, 0]) and rms(out.data[:, 1]) > 0.9 * rms(e_n.data[:, 1]))
out = A.apply_filter_to_entry(e, "1/3-Octave band", octave_gains_db=[0.0] * 31)
check("octave EQ (flat): both unchanged", np.allclose(out.data, e.data, atol=1e-9))

# Right channel silent stays silent; left stays non-silent
e = make(tone(500), np.zeros_like(t))
for label, fn in [("filter", lambda x: A.apply_filter_to_entry(x, "High-pass", cutoff=100.0)),
                  ("window", lambda x: A.apply_window_to_entry(x, 0, len(t), "Hanning")),
                  ("weighting", lambda x: A.apply_weighting_to_entry(x, "A"))]:
    o = fn(e)
    check(f"{label}: silent right stays silent", np.max(np.abs(o.data[:, 1])) < 1e-12, np.max(np.abs(o.data[:, 1])))
    check(f"{label}: left not silent", np.max(np.abs(o.data[:, 0])) > 1e-3)

# Window: same window on both channels, segment length from start/end
e = make(np.ones_like(t), 2 * np.ones_like(t))
o = A.apply_window_to_entry(e, 1000, 5000, "Hanning")
check("window: segment length", o.data.shape == (4000, 2), o.data.shape)
check("window: channel ratio kept", np.allclose(o.data[:, 1], 2 * o.data[:, 0]))

# A-weighting: 100 Hz is about -19 dB, 1 kHz about 0 dB, per channel
e = make(tone(100), tone(1000))
o = A.apply_weighting_to_entry(e, "A")
g_l = 20 * np.log10(rms(o.data[:, 0]) / rms(e.data[:, 0]))
g_r = 20 * np.log10(rms(o.data[:, 1]) / rms(e.data[:, 1]))
check("A-weighting: left 100 Hz about -19 dB", abs(g_l + 19.1) < 0.5, g_l)
check("A-weighting: right 1 kHz about 0 dB", abs(g_r) < 0.3, g_r)

# Loudness adjustment: one gain for both channels, interaural level difference kept
rng = np.random.default_rng(0)
noise = rng.standard_normal(len(t))
src = make(0.05 * noise, 0.025 * noise)                     # R is 6 dB below L
ref = make(0.2 * noise, 0.2 * noise)
o = A.apply_loudness_adj_to_entry(src, ref)
ratio = o.data[:, 0] / src.data[:, 0]
ratio_r = o.data[:, 1] / src.data[:, 1]
check("loudness adj: same gain on both channels", np.allclose(ratio, ratio_r[0], rtol=1e-6) and np.allclose(ratio_r, ratio_r[0], rtol=1e-6))
check("loudness adj: ILD kept (6 dB)", abs(20 * np.log10(rms(o.data[:, 0]) / rms(o.data[:, 1])) - 6.02) < 0.01)
check("loudness adj: gain increased", ratio[0] > 1.5, ratio[0])
# Louder channel is the one matched: swapping channels gives the same gain
o2 = A.apply_loudness_adj_to_entry(make(0.025 * noise, 0.05 * noise), ref)
check("loudness adj: gain independent of channel order", abs(o2.data[0, 1] / (0.05 * noise[0]) - ratio[0]) < 1e-6 * ratio[0])

# Mono input still works
m = AudioEntry(audio_id="m", name="m.wav", sample_rate=fs, channels=1, duration_s=2.0, data=tone(300), raw_path=Path("x"))
check("mono filter still 1-D", A.apply_filter_to_entry(m, "Low-pass", cutoff=1000.0).data.ndim == 1)
check("mono loudness adj still 1-D", A.apply_loudness_adj_to_entry(m, ref).data.ndim == 1)

# Calibration flag in the metric result (the UI shows a warning badge when it is False)
c = make(0.05 * noise, 0.05 * noise)
r = A.compute_metric(c, "loudness_zwk")
check("metric result: calibrated False without calibration", r.get("calibrated") is False, r.get("calibrated"))
c.calibration_pa = 2.0
r2 = A.compute_metric(c, "loudness_zwk")
check("metric result: calibrated True with calibration", r2.get("calibrated") is True, r2.get("calibrated"))
check("metric result: calibration changes the value", r2["global"] != r["global"])
c.calibration_pa = None
check("metric result: flag back to False (cache key follows calibration)", A.compute_metric(c, "loudness_zwk").get("calibrated") is False)
c._cache.clear(); c._cache["metric_loudness_zwk_free_raw"] = {"global": 1.0}      # a result saved before the field existed
check("metric result: old cached result gets the flag", A.compute_metric(c, "loudness_zwk").get("calibrated") is False)

print("FAILS:", fails)
sys.exit(1 if fails else 0)
