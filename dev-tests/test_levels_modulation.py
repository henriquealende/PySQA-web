"""Phase 3A: time-weighted levels (IEC 61672-1), the modulation spectrum and the library of reference sounds.

Run from the backend folder:  python ../dev-tests/test_levels_modulation.py      (no server: TestClient, temporary session folder)

The reference values of the standards are checked by validation.py; this file checks the plumbing: the result dictionaries, the dispatch,
the limits and standards tables, the error messages, the router of the reference sounds and the round trip of a library file through
an upload with the stated calibration. It must end with `FAILS: []`.
"""
import io
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_3a_")
sys.path.insert(0, os.getcwd())

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import main
import services.audio_service as svc
from psychoacoustics import levels, modulation
from utils import limits, provenance, reference_sounds as rs
from utils.lang import set_lang
set_lang("en")

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail)[:200] if detail != "" else ""), flush=True)
    if not ok:
        fails.append(name)


FS = 48000
P0 = 2e-5


def tone(f, spl, dur):
    return P0 * 10 ** (spl / 20) * np.sqrt(2) * np.sin(2 * np.pi * f * np.arange(int(dur * FS)) / FS)


# ── Levels ──
r = levels.time_weighted_levels(tone(1000, 94, 3.0), FS, "F")
for k in ("global", "unit", "x_axis", "x_label", "y_axis", "y_label", "plot_type", "time_data", "interval", "levels"):
    check(f"levels result has {k}", k in r)
check("levels: plot type line, 99 points of the distribution", r["plot_type"] == "line" and len(r["x_axis"]) == 99 == len(r["y_axis"]))
check("levels: distribution falls with N", all(a >= b - 1e-9 for a, b in zip(r["y_axis"], r["y_axis"][1:])))
check("levels: global is LAeq", r["global"] == r["levels"]["laeq"])
check("levels: interval of 0.125 s under 5 s", r["interval"]["seconds"] == 0.125 and len(r["interval"]["values"]) == 24)
check("levels: LAeq,1s of a long tone", levels.time_weighted_levels(tone(1000, 94, 6.0), FS, "F")["interval"]["seconds"] == 1.0)
check("levels: the curve is in dB, at 10 ms", abs(r["dt_s"] - 0.01) < 1e-9 and abs(r["time_data"]["values"][-1] - 93.98) < 0.05)
check("levels: JSON-safe (no NaN or inf)", all(v is None or np.isfinite(v) for v in r["y_axis"] + r["time_data"]["values"]))
s = svc._dispatch_metric(tone(1000, 94, 3.0), FS, "level_las")
check("dispatch level_las: S weighting", s.get("time_weighting") == "S" and s.get("tau_s") == 1.0)
e = svc._dispatch_metric(tone(1000, 94, 1.5), FS, "level_las")
check("dispatch level_las: too short for S is an error with the length", "error" in e and "2 s" in e["error"], e)
silence = svc._dispatch_metric(np.zeros(FS * 2), FS, "level_laf")
check("levels of silence do not crash and stay JSON-safe", "error" not in silence and silence["global"] is None, silence.get("error"))

# ── Modulation ──
t = np.arange(4 * FS) / FS
am = (1 + 0.8 * np.cos(2 * np.pi * 8 * t)) * np.sin(2 * np.pi * 2500 * t) * 0.02
m = svc._dispatch_metric(am, FS, "modulation_spectrum")
for k in ("global", "map", "x_axis", "y_axis", "peak_fm_hz", "band_peak_m", "band_peak_hz"):
    check(f"modulation result has {k}", k in m)
check("modulation: heatmap, log axis", m["plot_type"] == "heatmap" and m["x_scale"] == "log")
check("modulation: 8 Hz, m = 0.8", abs(m["peak_fm_hz"] - 8) <= 0.25 and abs(m["global"] - 0.8) < 0.03, (m["peak_fm_hz"], m["global"]))
row = m["map"]["z"][m["map"]["y_hz"].index(2500.0)]
cell = int(np.argmin(np.abs(np.asarray(m["map"]["x"]) - 8.0)))
check("modulation: the 2.5 kHz band reads m = 0.8 at 8 Hz on the map", abs(row[cell] - 0.8) < 0.03, row[cell])
check("modulation: no band reads less than the carrier's own band (skirts read deeper, never shallower)", m["band_peak_m"] >= row[cell] - 1e-9)
check("modulation: map shape bands x grid", len(m["map"]["z"]) == len(m["map"]["y"]) and all(len(row) == len(m["map"]["x"]) for row in m["map"]["z"]))
check("modulation: weak bands are left out (None)", any(v is None for row in m["map"]["z"] for v in row))
check("modulation: 16 kHz file keeps only the bands below 8 kHz", max(svc._dispatch_metric(am[::3], 16000, "modulation_spectrum")["map"]["y_hz"]) < 8000)
check("modulation: under 1 s is an error", "error" in svc._dispatch_metric(am[: FS // 2], FS, "modulation_spectrum"))
check("modulation: silence is an error", "error" in svc._dispatch_metric(np.zeros(FS * 2), FS, "modulation_spectrum"))
long = np.sin(2 * np.pi * 1000 * np.arange(int(3.3 * FS)) / FS) * (1 + 0.5 * np.cos(2 * np.pi * 4 * np.arange(int(3.3 * FS)) / FS))
check("modulation: blocks of the band filters join without a seam (file longer than one block)",
      abs(modulation.modulation_spectrum(long, FS)["global"] - 0.5) < 0.03)

# ── Tables ──
for key in ("level_laf", "level_las", "modulation_spectrum"):
    check(f"limits know {key}", limits.estimate_mb(key, 10, 48000) is not None and limits.label(key) != key)
    check(f"standard of {key}", provenance.metric_standard(key) is not None)
    check(f"time label of {key}", key == "modulation_spectrum" or key in svc._T_LABELS)

# ── Reference sounds ──
check("library: 8 sounds, unique ids", len(rs.SOUNDS) == 8 and len(set(rs.ids())) == 8)
check("library: calibration 100 mV/Pa for 10 Pa full scale", abs(rs.SENSITIVITY_MV_PA - 100.0) < 1e-12)
for snd in rs.SOUNDS:
    x = rs.pressure(snd["id"])
    check(f"library {snd['id']}: length and no clipping", abs(x.size / rs.FS - snd["seconds"]) < 1e-6 and np.max(np.abs(x)) < rs.FULL_SCALE_PA)
    for ex in snd["expect"]:
        known = ex.get("analysis") == "octave" or ex["metric"] in svc.REMOVED_METRICS or ex["metric"] in limits.LABELS
        check(f"library {snd['id']}: expectation names a metric of the app ({ex.get('metric') or ex.get('analysis')})", known)
client = TestClient(main.app, raise_server_exceptions=False)
cat = client.get("/api/reference-sounds", headers={"Accept-Language": "pt-BR"}).json()
check("GET /api/reference-sounds: catalogue", len(cat["sounds"]) == 8 and cat["sensitivity_mv_pa"] == 100.0 and cat["fs_voltage"] == 1.0)
cat_en = client.get("/api/reference-sounds", headers={"Accept-Language": "en"}).json()
check("catalogue follows the language", cat["sounds"][0]["title"] != cat_en["sounds"][0]["title"], (cat["sounds"][0]["title"], cat_en["sounds"][0]["title"]))
w = client.get("/api/reference-sounds/calibrator.wav")
check("GET a sound: WAV", w.status_code == 200 and w.headers["content-type"].startswith("audio/wav") and w.content[:4] == b"RIFF")
data, fs = sf.read(io.BytesIO(w.content), dtype="float64")
check("the WAV is float, 48 kHz, 1 Pa RMS at 10 Pa full scale", fs == 48000 and abs(np.sqrt(np.mean(data[FS:-FS] ** 2)) * rs.FULL_SCALE_PA - 1.0) < 1e-4)
check("unknown sound: 404", client.get("/api/reference-sounds/nope.wav").status_code == 404)
bad = client.get("/api/reference-sounds/..%2Fmain.wav")       # the path is normalised before routing: at most the app's own index.html comes back
check("a path out of the folder serves no file of the server", not bad.headers.get("content-type", "").startswith("audio/") and b"import" not in bad.content[:2000], bad.status_code)
# Round trip: upload the library file, set the stated calibration, compute LAeq
sess = "3a" + "0" * 30
up = client.post("/api/audio/upload", data={"session_id": sess}, files={"files": ("pysqa_ref_calibrator.wav", w.content, "audio/wav")})
check("upload of a library file", up.status_code == 200, up.text[:200])
if up.status_code == 200:
    body = up.json()
    aid = body[0]["audio_id"]
    c = client.post(f"/api/audio/{sess}/{aid}/calibrate", json={"sensitivity_mv_pa": cat["sensitivity_mv_pa"], "fs_voltage": 1.0})
    check("calibration with the stated sensitivity", c.status_code == 200, c.text[:200])
    res = client.post(f"/api/audio/{sess}/{aid}/metrics", json={"metric_key": "level_laf"}).json()
    check("round trip: LAeq 93.98 dB (1 Pa)", abs(res.get("global", 0) - 93.98) < 0.05, res.get("global", res))
    st, lv = res.get("stats") or {}, res.get("levels") or {}
    # since #308 the meter starts settled, so nothing is skipped (settle_s 0); the minimum now sees the file's own fade-in
    check("#141: statistics card and level table agree (min, max, L5, L90, L95); no rise from silence to skip (#308)",
          st.get("min") == lv.get("lmin") and st.get("max") == lv.get("lmax") and st.get("settle_s") == 0
          and all(st.get("exceeded", {}).get(q) == lv.get(f"l{q}") for q in ("5", "90", "95")), (st, lv))

print("\nFAILS:", fails)
sys.exit(1 if fails else 0)
