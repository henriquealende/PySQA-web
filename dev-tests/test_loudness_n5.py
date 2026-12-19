"""ISO 532-1 loudness: N5 as the headline of a time-varying sound, and the statistic a Batch column returns.

Run from the backend folder:  python ../dev-tests/test_loudness_n5.py      (no server: TestClient, temporary session folder)

Reference: the loudness of the loud part of the sound computed alone with the stationary method of ISO 532-1 (MoSQITo
loudness_zwst). A sound that is silent half of the time and loud the other half has N5 (the loudness exceeded in 5 % of
the time) equal to the loudness of the loud part, because the loud part lasts 50 % of the time.
"""
import io
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_n5_")
sys.path.insert(0, os.getcwd())

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import main
import services.audio_service as svc
from utils.lang import set_lang
from utils.series_stats import pick_statistic, default_batch_statistic, series_statistics
set_lang("en")

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


FS = 48000
rng = np.random.default_rng(11)
# 65 dB SPL of white noise in the loud halves (calibration: full scale = 1 Pa, so the samples are in Pa), silence in the others
sigma_pa = 20e-6 * 10 ** (65 / 20)
loud = sigma_pa * rng.standard_normal(FS * 2)
x = np.concatenate([loud, np.zeros(FS * 2), loud, np.zeros(FS * 2)])           # 4 s of sound and 4 s of silence, interleaved
x_loud_only = loud

# reference: stationary loudness of the loud part alone
ref = svc._metric_loudness_zwk(x_loud_only, FS, compute_time_varying=False)["global"]
res = svc._dispatch_metric(x, FS, "loudness_zwk")
svc._add_statistics(res)
n5 = res["stats"]["exceeded"]["5"]
nmax = res["stats"]["max"]
check(f"half silent, half loud: N5 {n5:.2f} sone is within 5 % of the loudness of the loud part {ref:.2f} sone", abs(n5 / ref - 1) < 0.05, f"{(n5 / ref - 1) * 100:+.1f} %")
check(f"the stationary N of the whole file ({res['global']:.2f} sone) is not the loudness of the loud part (it averages the silence in)", abs(res["global"] / ref - 1) > 0.10, f"{(res['global'] / ref - 1) * 100:+.1f} %")
check("Nmax is at least N5", nmax >= n5)

# Through the service (cache, calibration flag)
from services.session_store import AudioEntry
from pathlib import Path
entry = AudioEntry(audio_id="n5", name="n5", sample_rate=FS, channels=1, duration_s=len(x) / FS,
                   data=x.reshape(-1, 1), raw_path=Path("x"), calibration_pa=1.0)
r = svc.compute_metric(entry, "loudness_zwk")
check("compute_metric: stats present, N5 within 5 % of the reference", abs(r["stats"]["exceeded"]["5"] / ref - 1) < 0.05)

# pick_statistic
t = np.arange(100) / 10.0
v = np.linspace(0, 10, 100)
fake = {"global": 3.0, "stats": series_statistics(t, v)}
check("pick_statistic: global / n5 / n10 / max", pick_statistic(fake, "global") == (3.0, "global")
      and abs(pick_statistic(fake, "n5")[0] - np.percentile(v, 95)) < 1e-9 and abs(pick_statistic(fake, "n10")[0] - np.percentile(v, 90)) < 1e-9
      and pick_statistic(fake, "max") == (10.0, "max"))
check("pick_statistic: a result without a series falls back to the global value", pick_statistic({"global": 2.0}, "n5") == (2.0, "global"))
check("default statistic: N5 for the ISO 532-1 loudness, global for the rest", default_batch_statistic("loudness_zwk") == "n5" and default_batch_statistic("sharpness_din") == "global" and default_batch_statistic("loudness_ecma") == "global")

# Batch endpoint
client = TestClient(main.app, raise_server_exceptions=False)
buf = io.BytesIO()
sf.write(buf, (x / 1.0).astype("float32"), FS, format="WAV", subtype="FLOAT")
sess = "n5test01"
up = client.post("/api/audio/upload", data={"session_id": sess}, files=[("files", ("halves.wav", buf.getvalue(), "audio/wav"))])
check("upload", up.status_code == 200, up.text[:100])
aid = up.json()[0]["audio_id"]
client.post(f"/api/audio/{sess}/{aid}/calibrate", json={"sensitivity_mv_pa": 1000.0, "fs_voltage": 1.0})      # 1000 mV/Pa, 1 V full scale: 1 Pa

def batch(stats=None, keys=("loudness_zwk",)):
    body = {"audio_ids": [aid], "metric_keys": list(keys)}
    if stats is not None:
        body["statistics"] = stats
    r = client.post(f"/api/audio/{sess}/batch", json=body)
    return r.status_code, (r.json()["rows"][0] if r.status_code == 200 else r.text)

code, row_def = batch()
code, row_glob = batch({"loudness_zwk": "global"})
code, row_n5 = batch({"loudness_zwk": "n5"})
code, row_n10 = batch({"loudness_zwk": "n10"})
code, row_max = batch({"loudness_zwk": "max"})
vals = row_def["values"]["loudness_zwk"]
check("batch default for loudness_zwk is N5", row_def["statistic"]["loudness_zwk"] == "n5" and abs(row_def["loudness_zwk"] - vals["n5"]) < 1e-9, f"{row_def['loudness_zwk']}")
check("batch 'global' returns the stationary value", row_glob["statistic"]["loudness_zwk"] == "global" and abs(row_glob["loudness_zwk"] - vals["global"]) < 1e-9)
check("batch 'n5' returns N5, within 5 % of the loud part", abs(row_n5["loudness_zwk"] / ref - 1) < 0.05, f"{row_n5['loudness_zwk']:.2f} vs {ref:.2f}")
check("batch 'n10' returns N10 (never above N5)", abs(row_n10["loudness_zwk"] - vals["n10"]) < 1e-9 and row_n10["loudness_zwk"] <= row_n5["loudness_zwk"] + 1e-9)
check("batch 'max' returns Nmax", abs(row_max["loudness_zwk"] - vals["max"]) < 1e-9 and row_max["loudness_zwk"] >= row_n5["loudness_zwk"])
check("the five answers differ where they should (global != N5)", abs(row_glob["loudness_zwk"] - row_n5["loudness_zwk"]) > 0.1 * ref)
code, row_other = batch(None, ("sharpness_din",))
check("another metric defaults to the global value", row_other["statistic"]["sharpness_din"] == "global" and row_other["sharpness_din"] is not None)

# ── #162: N5 leaves out the digital silence at the ends (ISO 532-1 Annex B) ──────────────────────────────────────────
span = svc.sound_span
z = np.zeros(FS // 2)
burst = rng.standard_normal(2 * FS) * 0.02
check("sound_span: silence at both ends", span(np.r_[z, burst, z, z], FS) == [0.5, 2.5], span(np.r_[z, burst, z, z], FS))
check("sound_span: none to leave out", span(burst, FS) is None)
check("sound_span: all silence", span(np.zeros(FS), FS) is None)
check("sound_span: a sound shorter than MIN_SOUND_S keeps the whole file", span(np.r_[z, burst[: FS // 2], z], FS) is None)
floor = np.r_[z, burst, z] + rng.standard_normal(len(z) * 2 + len(burst)) * 0.02 * 1e-3      # background noise, -60 dB: not silence
check("sound_span: a noise floor is not silence", span(floor, FS) is None)
dither = np.r_[z, burst, z]
dither[: len(z)] = rng.choice([-1, 0, 1], len(z)) * 2 ** -23                                       # a few LSB of dither at the start
check("sound_span: a dither of a few LSB is silence", span(dither, FS) == [0.5, 2.5], span(dither, FS))


def n5_of(x):
    r = svc._dispatch_metric(x, FS, "loudness_zwk")
    svc._add_statistics(r)
    return r, r["stats"]["exceeded"]["5"]


loud = rng.standard_normal(3 * FS) * 0.05
r_bare, n5_bare = n5_of(loud)
r_pad, n5_pad = n5_of(np.r_[np.zeros(FS // 10), loud, np.zeros(FS // 2)])
check("padding with silence (100 ms + 500 ms) leaves N5 within 1 %", abs(n5_pad / n5_bare - 1) < 0.01, f"{n5_pad:.3f} vs {n5_bare:.3f}")
check("the result and its statistics name the span used", r_pad.get("sound_span") == [0.1, 3.1] and r_pad["stats"].get("sound_span") == [0.1, 3.1],
      r_pad.get("sound_span"))
check("the time curve itself is not cut", len(r_pad["time_data"]["t"]) > len(r_bare["time_data"]["t"]))
check("a file without silent ends has no span", "sound_span" not in r_bare and "sound_span" not in r_bare["stats"])
r_sec = svc._shift_time(dict(r_pad, time_data=dict(r_pad["time_data"])), 2.0)
check("a section moves the span with the time axis", r_sec["sound_span"] == [2.1, 5.1], r_sec["sound_span"])

print()
print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
