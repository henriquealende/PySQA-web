"""Sensitivity from a calibrator recording: services/calibrator_service.py and POST /api/audio/{session}/{audio}/calibrator.

Run from the backend folder:  python ../dev-tests/test_calibrator.py      (no server: TestClient, temporary session folder)

Reference: a calibrator at L dB SPL produces p_rms = 20e-6 * 10^(L/20) Pa. A microphone of sensitivity S mV/Pa behind a chain whose full
scale is V volts records a sine of RMS p_rms * S / 1000 volts, i.e. samples of RMS p_rms * S / (1000 * V) (full scale = 1). The function
must give back S within 0.05 dB for 94 dB and 114 dB, with noise, with a fade-in and a stretch cut at the end, and with a hum outside the band.
"""
import io
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_cal_")
sys.path.insert(0, os.getcwd())

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import main
from services import calibrator_service as cs
from utils.lang import set_lang
set_lang("en")

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


def db(a, b):
    return 20 * np.log10(a / b)


def tone(level_db, sens_mv_pa, fs_voltage=1.0, f=1000.0, fs=48000, dur=5.0, fade=0.0, tail=0.0, noise_db=None, hum=0.0, phase=0.3):
    """Samples of a calibrator recording: the microphone has `sens_mv_pa`, the chain `fs_voltage` volts at full scale."""
    t = np.arange(int(dur * fs)) / fs
    p_rms = 20e-6 * 10 ** (level_db / 20)
    amp = np.sqrt(2) * p_rms * sens_mv_pa / (1000.0 * fs_voltage)
    x = amp * np.sin(2 * np.pi * f * t + phase)
    env = np.ones_like(t)
    if fade > 0:
        env = np.minimum(env, np.clip(t / fade, 0, 1))
    if tail > 0:                                           # the calibrator is pulled away: level drops to nothing for the last `tail` seconds
        env = np.where(t > dur - tail, 0.05, env)
    x = x * env
    rng = np.random.default_rng(5)
    if noise_db is not None:                                # broadband noise, level in dB SPL
        x = x + 20e-6 * 10 ** (noise_db / 20) * sens_mv_pa / (1000.0 * fs_voltage) * rng.standard_normal(len(t))
    if hum:
        x = x + hum * np.sin(2 * np.pi * 50 * t)
    return x, fs


TOL = 0.05    # dB
for level in (94.0, 114.0):
    for sens in (12.5, 50.0, 250.0):
        x, fs = tone(level, sens)
        r = cs.measure_calibrator(x, fs, level_db=level)
        check(f"{level:.0f} dB, {sens} mV/Pa, clean: {r['sensitivity_mv_pa']:.3f}", abs(db(r["sensitivity_mv_pa"], sens)) < TOL, f"{db(r['sensitivity_mv_pa'], sens):+.4f} dB")

x, fs = tone(94, 50.0, noise_db=60)
r = cs.measure_calibrator(x, fs, level_db=94)
check("94 dB with 60 dB SPL broadband noise", abs(db(r["sensitivity_mv_pa"], 50.0)) < TOL, f"{db(r['sensitivity_mv_pa'], 50.0):+.4f} dB")

x, fs = tone(94, 50.0, fade=1.5, noise_db=55)
r = cs.measure_calibrator(x, fs, level_db=94)
check("94 dB with a 1.5 s fade-in and noise: the steady part is used", abs(db(r["sensitivity_mv_pa"], 50.0)) < TOL and r["span_s"][0] >= 1.4, f"{db(r['sensitivity_mv_pa'], 50.0):+.4f} dB, span {r['span_s']}")

x, fs = tone(114, 20.0, fade=0.8, tail=1.0, noise_db=70)
r = cs.measure_calibrator(x, fs, level_db=114)
check("114 dB with fade-in, a drop at the end and noise", abs(db(r["sensitivity_mv_pa"], 20.0)) < TOL and r["span_s"][1] <= 4.1, f"{db(r['sensitivity_mv_pa'], 20.0):+.4f} dB, span {r['span_s']}")

x, fs = tone(94, 50.0, hum=0.02)
r = cs.measure_calibrator(x, fs, level_db=94)
check("a 50 Hz hum outside the band does not count", abs(db(r["sensitivity_mv_pa"], 50.0)) < TOL, f"{db(r['sensitivity_mv_pa'], 50.0):+.4f} dB")

x, fs = tone(94, 50.0, f=1003.0)
r = cs.measure_calibrator(x, fs, level_db=94, freq_hz=1000.0)
check("a generator 0.3 % off the nominal frequency", abs(db(r["sensitivity_mv_pa"], 50.0)) < TOL and abs(r["measured_freq_hz"] - 1003) < 2, f"measured {r['measured_freq_hz']:.1f} Hz")

x, fs = tone(94, 40.0, f=250.0, fs=44100)
r = cs.measure_calibrator(x, fs, level_db=94, freq_hz=250.0)
check("250 Hz pistonphone at 44.1 kHz", abs(db(r["sensitivity_mv_pa"], 40.0)) < TOL, f"{db(r['sensitivity_mv_pa'], 40.0):+.4f} dB")

# Full-scale voltage: the same recording with another full scale means another voltage, i.e. a proportional sensitivity
x, fs = tone(94, 50.0, fs_voltage=2.0)
r = cs.measure_calibrator(x, fs, level_db=94, fs_voltage=2.0)
check("full-scale voltage 2 V: the recording of a 50 mV/Pa microphone gives 50 mV/Pa", abs(db(r["sensitivity_mv_pa"], 50.0)) < TOL, f"{r['sensitivity_mv_pa']:.3f}")
r1 = cs.measure_calibrator(x, fs, level_db=94, fs_voltage=1.0)
check("the same samples read with 1 V full scale give half", abs(r1["sensitivity_mv_pa"] / r["sensitivity_mv_pa"] - 0.5) < 1e-9)
# The rule the server uses afterwards inverts it: calibration_pa = fs_voltage * 1000 / sensitivity; the tone must read back 94 dB SPL
rms_pa = np.sqrt(np.mean((x * r["calibration_pa"]) ** 2))
check("applying the result gives the calibrator level back (94.00 dB SPL)", abs(20 * np.log10(rms_pa / 20e-6) - 94.0) < TOL, f"{20 * np.log10(rms_pa / 20e-6):.3f} dB")

# Noise only: no tone must not be mistaken for one -> refused, saying it is only noise (#278: it was a warning with a sensitivity);
# digital silence and short files fail with a message
rng = np.random.default_rng(1)
try:
    cs.measure_calibrator(1e-3 * rng.standard_normal(48000 * 3), 48000, level_db=94)
    check("noise only is refused", False)
except cs.CalibratorError as e:
    check("noise only is refused as noise, naming no frequency", "only noise" in str(e), str(e))
for name, args in (("silence", (np.zeros(48000 * 2), 48000)), ("too short", (np.sin(np.arange(4800) / 7.0), 48000))):
    try:
        cs.measure_calibrator(*args)
        check(f"{name} is refused", False)
    except cs.CalibratorError as e:
        check(f"{name} is refused with a message", len(str(e)) > 10, str(e))
x, fs = tone(94, 50.0)
check("clipping is reported", any("clipping" in w for w in cs.measure_calibrator(np.clip(x * 40, -1, 1), fs)["warnings"]))

# Endpoint
client = TestClient(main.app, raise_server_exceptions=False)
x, fs = tone(94, 50.0, fade=0.5, noise_db=50)
buf = io.BytesIO()
sf.write(buf, x.astype("float32"), fs, format="WAV", subtype="FLOAT")
sess = "caltest01"
up = client.post("/api/audio/upload", data={"session_id": sess}, files=[("files", ("cal94.wav", buf.getvalue(), "audio/wav"))])
check("upload", up.status_code == 200, up.text[:100])
aid = up.json()[0]["audio_id"]
r = client.post(f"/api/audio/{sess}/{aid}/calibrator", json={"level_db": 94, "freq_hz": 1000, "fs_voltage": 1.0})
check("endpoint: 200 and 50 mV/Pa within 0.05 dB", r.status_code == 200 and abs(db(r.json()["sensitivity_mv_pa"], 50.0)) < TOL, r.text[:200])
r2 = client.post(f"/api/audio/{sess}/{aid}/calibrator", json={"level_db": 114, "fs_voltage": 1.0})
check("endpoint: 114 dB read of the same file is 10x lower (20 dB)", abs(db(r.json()["sensitivity_mv_pa"], r2.json()["sensitivity_mv_pa"]) - 20.0) < 1e-6)
check("endpoint does not calibrate the file by itself", client.get(f"/api/audio/{sess}/{aid}/waveform").json().get("calibrated") is False)
r3 = client.post(f"/api/audio/{sess}/{aid}/calibrator", json={"level_db": 94, "freq_hz": 5})
check("endpoint: an impossible frequency is a 400 with a message", r3.status_code == 400 and "detail" in r3.json(), r3.text[:120])
r4 = client.post(f"/api/audio/{sess}/nonexistent1/calibrator", json={})
check("endpoint: unknown file is 404", r4.status_code == 404)
# Apply and read back
cal = client.post(f"/api/audio/{sess}/{aid}/calibrate", json={"sensitivity_mv_pa": r.json()["sensitivity_mv_pa"], "fs_voltage": 1.0})
check("the measured sensitivity can be applied with /calibrate", cal.status_code == 200 and abs(cal.json()["calibration_pa"] - 1000.0 / r.json()["sensitivity_mv_pa"]) < 1e-9)
spec = client.get(f"/api/audio/{sess}/{aid}/waveform").json()
lv = ((spec.get("stats") or {}).get("levels") or {})
check("after applying, the file (0.5 s fade-in included) reads LZeq within 0.5 dB of 94 dB SPL", lv.get("lzeq") is not None and abs(lv["lzeq"] - 94.0) < 0.5, str(lv.get("lzeq")))

print()
print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
