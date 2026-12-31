"""Batch processing flow (#174/#175): POST /api/flow/run, a chain of blocks and one analysis per request.

Run from the backend folder:  python ../dev-tests/test_flow.py      (no server: TestClient, temporary session folder)

Every expected value is a definition of the synthetic signal: two equal tones (100 Hz and 1 kHz) for the weighting and the
filter, a run-up with a tachometer for the order cuts (order 2 at RMS 0.125 = -15.05 dBFS, 0 dBFS = full-scale sine).
The flow must give the same numbers as the processing endpoints + the views/metrics of Post-Processing, keep the
session's file list unchanged (no derived files), and refuse bad blocks with a 400 that names the block.
`--measure` prints the peak memory of the chain (the COST of "flow_steps"). It must end with `FAILS: []`.
"""
import io
import os
import sys
import tempfile
import tracemalloc
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_flow_")
sys.path.insert(0, os.getcwd())

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import main
from services import audio_service as svc_audio
from services import flow_service
from services.session_store import AudioEntry
from utils import limits
from utils.lang import set_lang
set_lang("en")

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  -> {detail}"))
    if not ok:
        fails.append(name)


FS = 48000
client = TestClient(main.app, raise_server_exceptions=False)
SESS = "f1" + "0" * 30


def upload(name, data):
    buf = io.BytesIO()
    sf.write(buf, data.astype(np.float32), FS, subtype="FLOAT", format="WAV")
    r = client.post("/api/audio/upload", data={"session_id": SESS}, files={"files": (name, buf.getvalue(), "audio/wav")})
    assert r.status_code == 200, r.text
    return r.json()[0]["audio_id"]


def run(aid, steps, analysis, **kw):
    return client.post("/api/flow/run", json={"session_id": SESS, "audio_id": aid, "steps": steps, "analysis": analysis, **kw},
                       headers={"Accept-Language": "en"})


def sc_unit(res, key):
    return next(s["unit"] for s in res["scalars"] if s["key"] == key)


def at(curve, x):
    xs = np.array(curve["x"], float)
    return curve["y"][int(np.argmin(np.abs(xs - x)))]


# ── Signals
t = np.arange(int(FS * 4.0)) / FS
tones = 0.2 * np.sin(2 * np.pi * 100 * t) + 0.2 * np.sin(2 * np.pi * 1000 * t)
T, R0, R1 = 6.0, 600.0, 3600.0
tr = np.arange(int(FS * T)) / FS
rev = R0 / 60 * tr + (R1 - R0) / 60 * tr ** 2 / (2 * T)
runup = 0.25 * np.sqrt(2) * np.sin(2 * np.pi * rev) + 0.125 * np.sqrt(2) * np.sin(2 * np.pi * 2 * rev)
tacho = np.where(np.mod(rev, 1.0) < 0.5, 0.5, -0.5)
a_tones = upload("tones.wav", tones)
a_run = upload("runup.wav", np.stack([runup, tacho], axis=1))
rpm_t = R0 + (R1 - R0) * tr / T
swell = 0.05 * (rpm_t / R0) * np.sin(2 * np.pi * 1000 * tr)          # a 1 kHz tone whose amplitude follows the RPM (#186)
a_swell = upload("swell.wav", np.stack([swell, tacho], axis=1))
n_files = len(client.get(f"/api/audio/list/{SESS}").json())

# ── Catalogue
b = client.get("/api/flow/blocks").json()
check("GET /api/flow/blocks lists the blocks and analyses",
      set(b["steps"]) >= {"weighting", "filter", "window", "trim", "gain"} and set(b["analyses"]) >= {"spectrum", "octave", "orders", "metric"}, b)

# ── Spectrum: A-weighting lowers 100 Hz by 19.1 dB relative to 1 kHz (IEC 61672-1)
z = run(a_tones, [], {"type": "spectrum", "params": {"df": 1}}).json()
a = run(a_tones, [{"type": "weighting", "params": {"curve": "A"}}], {"type": "spectrum", "params": {"df": 1}}).json()
check("spectrum: one curve with x in Hz and the peak level as a scalar", len(z["curves"]) == 1 and z["curves"][0]["x_scale"] == "log"
      and any(s["key"] == "peak_db" for s in z["scalars"]), z.get("curves", z)[:1] if "curves" in z else z)
dz = at(z["curves"][0], 1000) - at(z["curves"][0], 100)
da = at(a["curves"][0], 1000) - at(a["curves"][0], 100)
check("weighting A: 100 Hz drops 19.1 dB against 1 kHz (± 0.2)", abs((da - dz) - 19.1) < 0.2, (dz, da))
check("the chain is described", a["steps"] == ["A-weighting"], a["steps"])

# ── 1/3 octave: a 4th-order high-pass at 500 Hz removes the 100 Hz band (Butterworth: 4 x 12 dB/oct, > 40 dB two octaves down)
o0 = run(a_tones, [], {"type": "octave", "params": {"weighting": "Z"}}).json()
o1 = run(a_tones, [{"type": "filter", "params": {"kind": "highpass", "f1": 500, "order": 4}}], {"type": "octave", "params": {"weighting": "Z"}}).json()
c0, c1 = o0["curves"][0], o1["curves"][0]
check("1/3 octave: 31 bands with the total level as a scalar", len(c0["x"]) == 31 and o0["scalars"][0]["key"] == "total_db", len(c0["x"]))
check("high-pass 500 Hz: the 100 Hz band falls by more than 40 dB", at(c0, 100) - at(c1, 100) > 40, (at(c0, 100), at(c1, 100)))
check("high-pass 500 Hz: the 1 kHz band stays within 1 dB", abs(at(c0, 1000) - at(c1, 1000)) < 1, (at(c0, 1000), at(c1, 1000)))

# ── Trim, gain and the window
r = run(a_tones, [{"type": "trim", "params": {"start_s": 0.5, "end_cut_s": 1.0}}], {"type": "spectrum", "params": {"df": 2}}).json()
check("trim: 4 s minus 0.5 s and 1 s leaves 2.5 s", abs(r["duration_s"] - 2.5) < 1e-3, r.get("duration_s"))
g0 = run(a_tones, [], {"type": "metric", "params": {"key": "level_laf"}}).json()
g6 = run(a_tones, [{"type": "gain", "params": {"db": 6}}], {"type": "metric", "params": {"key": "level_laf"}}).json()
sc = lambda res, k: next(s["value"] for s in res["scalars"] if s["key"] == k)
check("gain +6 dB raises LAeq by 6.00 dB", abs(sc(g6, "global") - sc(g0, "global") - 6.0) < 0.01, (sc(g0, "global"), sc(g6, "global")))
check("metric with a time series: a time curve and a distribution curve, N5 and max", [c["key"] for c in g0["curves"]] == ["time", "specific"]
      and {s["key"] for s in g0["scalars"]} == {"global", "n5", "max"}, [c["key"] for c in g0["curves"]])
# a fade longer than the meter's time constant (the meter starts settled since #308, on the mean square of its first 125 ms)
w = run(a_tones, [{"type": "window", "params": {"kind": "tukey", "fade_ms": 500}}], {"type": "metric", "params": {"key": "level_laf"}}).json()
tc = w["curves"][0]
check("Tukey fade: the level is low at the start and unchanged in the middle",
      tc["y"][2] < sc(g0, "global") - 10 and abs(at(tc, 2.0) - at(g0["curves"][0], 2.0)) < 0.05, (tc["y"][2], at(tc, 2.0)))

# ── Same numbers as Post-Processing: weighting A as a derived file, then the loudness metric. A numerical check of the chain only:
#    acoustically a weighting before a psychoacoustic model counts the ear twice, and the browser warns about it (flowWarnings)
short = upload("short.wav", tones[: 2 * FS])
d = client.post("/api/processing/weighting", json={"session_id": SESS, "audio_id": short, "curve": "A"}).json()
ref = client.post(f"/api/audio/{SESS}/{d['audio_id']}/metrics", json={"metric_key": "loudness_zwk"}).json()
fl = run(short, [{"type": "weighting", "params": {"curve": "A"}}], {"type": "metric", "params": {"key": "loudness_zwk"}}).json()
check("flow = processing endpoint + metric (loudness ISO 532-1 of the A-weighted file)", abs(sc(fl, "global") - ref["global"]) < 1e-3,
      (sc(fl, "global"), ref.get("global")))
check("loudness: the specific loudness curve against Bark is returned", any(c["key"] == "specific" and "Bark" in c["x_label"] for c in fl["curves"]),
      [c["x_label"] for c in fl["curves"]])
client.delete(f"/api/audio/{SESS}/{d['audio_id']}")
client.delete(f"/api/audio/{SESS}/{short}")

# ── Orders: cuts × RPM from the tachometer channel; order 2 has RMS 0.125 = -15.05 dBFS
od = run(a_run, [], {"type": "orders", "params": {"cuts": "1,2", "rpm_source": "tacho", "max_order": 10}}, channel=0, tacho_channel=1)
check("orders: 200", od.status_code == 200, od.text[:300])
if od.status_code == 200:
    od = od.json()
    o2 = next(c for c in od["curves"] if c["key"] == "order_2")
    lv = np.array([v for v in o2["y"] if v is not None])
    check("order 2 cut: median within 0.5 dB of -15.05 dBFS", abs(np.median(lv) + 15.05) < 0.5, np.median(lv))
    check("orders: max of each cut and RPM range as scalars", {"order_1_max", "order_2_max", "rpm_min", "rpm_max"} <= {s["key"] for s in od["scalars"]})
    check("orders: RPM range of the run-up (the first revolutions average upwards)", abs(sc(od, "rpm_min") - R0) < 100 and abs(sc(od, "rpm_max") - R1) < 60, (sc(od, "rpm_min"), sc(od, "rpm_max")))
    hp = run(a_run, [{"type": "filter", "params": {"kind": "highpass", "f1": 60, "order": 8}}],
             {"type": "orders", "params": {"cuts": "1,2", "max_order": 10}}, channel=0, tacho_channel=1).json()
    h1 = np.array([v if v is not None else np.nan for v in next(c for c in hp["curves"] if c["key"] == "order_1")["y"]])
    rp = np.array(next(c for c in hp["curves"] if c["key"] == "order_1")["x"])
    low = h1[(rp > 700) & (rp < 1500)]          # order 1 at 12-25 Hz: far below the 60 Hz cut
    check("a high-pass before the order map lowers order 1 at low RPM but not the tachometer (RPM still found)",
          np.nanmedian(low) < -40 and abs(sc(hp, "rpm_max") - R1) < 60, (np.nanmedian(low), sc(hp, "rpm_max")))

# ── Vold-Kalman block (#177): take order 1 out, keep order 2, then the order map of what is left
vk = {"type": "vk", "params": {"mode": "remove", "orders": "1", "bandwidth": 5, "poles": 2, "rpm_source": "tacho"}}
vr = run(a_run, [vk], {"type": "orders", "params": {"cuts": "1,2", "max_order": 10}}, channel=0, tacho_channel=1)
check("Vold-Kalman remove: 200", vr.status_code == 200, vr.text[:300])
if vr.status_code == 200:
    vr = vr.json()
    cut = lambda r, k: np.array([v if v is not None else np.nan for v in next(c for c in r["curves"] if c["key"] == k)["y"]])
    mid = slice(len(cut(vr, "order_1")) // 5, -len(cut(vr, "order_1")) // 5)      # the ends of the run-up are the filter's own transients
    check("Vold-Kalman remove order 1: order 1 falls by more than 25 dB, order 2 stays within 0.5 dB of -15.05 dBFS",
          np.nanmedian(cut(vr, "order_1")[mid]) < -9.03 - 25 and abs(np.nanmedian(cut(vr, "order_2")[mid]) + 15.05) < 0.5,
          (np.nanmedian(cut(vr, "order_1")[mid]), np.nanmedian(cut(vr, "order_2")[mid])))
    check("the chain names the Vold-Kalman block", vr["steps"] == ["VK −1"], vr["steps"])
    keep = dict(vk, params=dict(vk["params"], mode="extract", orders="2"))
    vk2 = run(a_run, [keep], {"type": "metric", "params": {"key": "level_laf"}}, channel=0, tacho_channel=1)
    check("Vold-Kalman keep order 2 before a metric: LAeq of the order alone (tacho needed by the block, not the analysis)",
          vk2.status_code == 200 and vk2.json()["steps"] == ["VK 2"], vk2.text[:200])
check("Vold-Kalman without a tachometer channel: 400", run(a_run, [vk], {"type": "spectrum"}).status_code == 400)

# ── Refusals
check("orders without a tachometer channel: 400 naming the Channels block",
      run(a_run, [], {"type": "orders", "params": {"cuts": "2"}}).status_code == 400)

# ── NVH review, wave 1 (#180, #181, #182): units follow the chain, metric statistics keep their symbol, RPM sanity
wA = [{"type": "weighting", "params": {"curve": "A"}}]
su = run(a_tones, wA, {"type": "spectrum", "params": {"df": 4}}).json()
s0 = run(a_tones, [], {"type": "spectrum", "params": {"df": 4}}).json()
check("#180: spectrum after an A block is in dBFS(A) (uncalibrated file), without it in dBFS",
      su["curves"][0]["unit"] == "dBFS(A)" and sc_unit(su, "peak_db") == "dBFS(A)" and s0["curves"][0]["unit"] == "dBFS", (su["curves"][0]["unit"], s0["curves"][0]["unit"]))
oz = run(a_tones, wA, {"type": "octave", "params": {"weighting": "Z"}}).json()
oa = run(a_tones, [], {"type": "octave", "params": {"weighting": "A"}}).json()
check("#180: 1/3 octave: chain A + bands Z = dBFS(A), bands A alone = dBFS(A)", oz["curves"][0]["unit"] == "dBFS(A)" and oa["curves"][0]["unit"] == "dBFS(A)",
      (oz["curves"][0]["unit"], oa["curves"][0]["unit"]))
ow = run(a_run, wA, {"type": "orders", "params": {"cuts": "1,2", "max_order": 10}}, channel=0, tacho_channel=1).json()
check("#180: order cuts after an A block are in dBFS(A), RPM stays rpm",
      ow["curves"][0]["unit"] == "dBFS(A)" and sc_unit(ow, "rpm_max") == "rpm" and ow["warnings"] == [], (ow["curves"][0]["unit"], ow.get("warnings")))
check("#180: weighted_unit on calibrated and already weighted units",
      flow_service.weighted_unit("dB SPL", ["A"]) == "dB(A)" and flow_service.weighted_unit("dB(A)", ["C"]) == "dB(C+A)"
      and flow_service.weighted_unit("sone", ["A"]) == "sone" and flow_service.weighted_unit("dB SPL", []) == "dB SPL")
lv = run(a_tones, [], {"type": "metric", "params": {"key": "level_laf"}}).json()
check("#181: LAF statistics are LAeq, LAF5 and LAFmax (keys unchanged)",
      [(s["key"], s["label"]) for s in lv["scalars"]] == [("global", "LAeq"), ("n5", "LAF5"), ("max", "LAFmax")], lv["scalars"])
lvA = run(a_tones, [{"type": "weighting", "params": {"curve": "A"}}], {"type": "metric", "params": {"key": "level_laf"}}).json()
check("#229: LAF after an A block says the double weighting in its unit (dB(A+A) / dBFS(A+A))",
      all("A+A" in s["unit"] for s in lvA["scalars"]) and "A+A" not in lv["scalars"][0]["unit"], [s["unit"] for s in lvA["scalars"]])
rw = run(a_run, [], {"type": "orders", "params": {"cuts": "1", "max_order": 10, "rpm_min": 100, "rpm_max": 1000}}, channel=0, tacho_channel=1).json()
check("#227: the tachometer's RPM warning is a recording warning", rw.get("recording_warnings") == rw["warnings"], rw.get("recording_warnings"))
check("#182: tachometer RPM above the block's range is reported (and suggests a ppr)", len(rw["warnings"]) == 1 and "ppr" not in rw["warnings"][0]
      and "pulses per revolution" in rw["warnings"][0] and "With 4 pulses" in rw["warnings"][0], rw.get("warnings"))
check("#182: the RPM warnings function stays quiet inside the range and fires above 20 000 rpm",
      flow_service.rpm_warnings(600, 3600, 500, 6000, 1) == [] and len(flow_service.rpm_warnings(48000, 360000, 500, 400000, 1)) == 1)
# ── Wave 2 (#183, #186, #187): maps per file, metric × RPM, the limit message of the flow
mp = run(a_run, [], {"type": "orders", "params": {"cuts": "1,2", "max_order": 10}}, channel=0, tacho_channel=1).json()
maps = {m["key"]: m for m in mp.get("maps", [])}
check("#187: the order analysis returns the order map and the RPM × frequency map of the file",
      set(maps) == {"order_map", "freq_map"} and all(len(m["z"]) == len(m["y"]) and all(len(r) == len(m["x"]) for r in m["z"]) for m in maps.values())
      and len(maps["freq_map"]["y"]) <= flow_service.MAX_MAP_ROWS and maps["order_map"]["x"] == [c for c in mp["curves"][0]["x"]], {k: (len(m["y"]), len(m["x"])) for k, m in maps.items()})
om_ = maps["order_map"]
row2 = om_["z"][int(np.argmin(np.abs(np.array(om_["y"]) - 2)))]
check("#187: the order map holds order 2 at its level (−15.05 dBFS, ± 1 dB in the middle of the run-up)",
      abs(float(np.nanmedian([v for v in row2 if v is not None])) + 15.05) < 1.0, np.nanmedian([v for v in row2 if v is not None]))
check("#187: the cut orders come back for the Campbell lines", mp["info"]["cut_orders"] == [1, 2], mp["info"].get("cut_orders"))
check("#187: maps after an A block are in dBFS(A)", all(m["unit"] == "dBFS(A)" for m in run(a_run, wA, {"type": "orders", "params": {"cuts": "1"}}, channel=0, tacho_channel=1).json()["maps"]))
mr = run(a_swell, [], {"type": "metric", "params": {"key": "level_laf", "x_rpm": True, "ppr": 1}}, channel=0, tacho_channel=1)
check("#186: metric × RPM: 200", mr.status_code == 200, mr.text[:300])
if mr.status_code == 200:
    mr = mr.json()
    cr = next(c for c in mr["curves"] if c["key"] == "rpm")
    lv = lambda r: at(cr, r)
    check("#186: LAF × RPM rises 20·lg(3000/1200) = 7.96 dB (± 0.7) between 1200 and 3000 rpm", abs((lv(3000) - lv(1200)) - 7.96) < 0.7, (lv(1200), lv(3000)))
    check("#186: the RPM axis covers the run-up and the curve comes first", mr["curves"][0]["key"] == "rpm" and min(cr["x"]) < 800 and max(cr["x"]) > 3400, (min(cr["x"]), max(cr["x"])))
    check("#186: the RPM of the maximum is a single value", any(s["key"] == "rpm_of_max" and s["value"] > 3300 for s in mr["scalars"]), mr["scalars"])
check("#186: × RPM without a tachometer channel: 400", run(a_swell, [], {"type": "metric", "params": {"key": "level_laf", "x_rpm": True}}).status_code == 400)
ms_ = run(a_swell, [], {"type": "metric", "params": {"key": "level_laf", "x_rpm": True, "rpm_source": "sound", "ref_order": 1, "rpm_min": 300, "rpm_max": 5000}}, channel=0)
check("#186: × RPM from the sound runs too", ms_.status_code in (200, 400), ms_.text[:200])
check("#183: the flow's limit message points to a Trim block, not the Section bar",
      "Trim block" in flow_service.flow_limit_text("x (the Section bar above the chart) y") and "Recorte" in flow_service.flow_limit_text("x (a barra Trecho acima do gráfico) y"))
ct = run(a_run, [], {"type": "orders", "params": {"cuts": "1", "max_order": 10}}, channel=1, tacho_channel=1).json()
check("#182: analysing the tachometer channel itself is reported", any("tachometer channel" in w for w in ct.get("warnings", [])), ct.get("warnings"))
e = run(a_tones, [{"type": "filter", "params": {"kind": "bandpass", "f1": 2000, "f2": 1000}}], {"type": "spectrum"})
check("band-pass with f2 < f1: 400 with a sentence", e.status_code == 400 and "upper" in e.json().get("detail", ""), e.text[:200])
check("unknown block: 400", run(a_tones, [{"type": "nope"}], {"type": "spectrum"}).status_code == 400)
check("unknown analysis: 400", run(a_tones, [], {"type": "nope"}).status_code == 400)
check("unknown metric: 400", run(a_tones, [], {"type": "metric", "params": {"key": "nope"}}).status_code == 400)
check("removed metric: 410", run(a_tones, [], {"type": "metric", "params": {"key": "fluctuation_strength"}}).status_code == 410)
check("a trim that leaves nothing: 400", run(a_tones, [{"type": "trim", "params": {"start_s": 3, "end_cut_s": 2}}], {"type": "spectrum"}).status_code == 400)
check("unknown file: 404", run("nope0000", [], {"type": "spectrum"}).status_code == 404)
check("too many blocks: 422", run(a_tones, [{"type": "gain", "params": {"db": 0}}] * 13, {"type": "spectrum"}).status_code == 422)
check("bad channel: 400", run(a_tones, [], {"type": "spectrum"}, channel=3).status_code == 400)

# ── Wave 5 (#198, #203, #204, #208)
am = (1 + 0.9 * np.cos(2 * np.pi * 70 * t)) * 0.2 * np.sin(2 * np.pi * 1000 * t)        # AM tone: m = 0.9 at 70 Hz
a_am = upload("am.wav", am)
a_loud = upload("loud.wav", 0.4 * np.sin(2 * np.pi * 1000 * t))                         # a louder tone, no modulation
ea = run(a_am, [], {"type": "envelope"}).json()
mod = {s["key"]: s["value"] for s in ea["scalars"]}
check("#203: the strongest modulation is the 70 Hz AM, not a line next to DC", abs(mod["mod_peak_hz"] - 70) < 0.5, mod)
check("#203: modulation depth m = 0.9 reads 90 % (flat-top, ±2 %)", abs(mod["mod_depth"] - 90) < 2 and sc_unit(ea, "mod_depth") == "%", mod)
check("#203: the envelope curve is a depth in % and starts above DC", ea["curves"][0]["unit"] == "%" and ea["curves"][0]["x"][0] >= 1.0,
      (ea["curves"][0]["unit"], ea["curves"][0]["x"][:2]))
el = run(a_loud, [], {"type": "envelope"}).json()
check("#203: a louder steady tone has no modulation (depth < 1 %)", next(s["value"] for s in el["scalars"] if s["key"] == "mod_depth") < 1,
      el["scalars"])
noise = np.random.default_rng(3).standard_normal(len(t)) * 0.1
a_noise = upload("noise.wav", noise)
n_files += 3                                   # am, loud and noise are uploads, not files left by the flow
sp = run(a_noise, [], {"type": "spectrum", "params": {"df": 2}}).json()["curves"][0]
check("#204: a reduced spectrum carries the whole curve for statistics and exports", sp.get("n_points") == 12000
      and len(sp["full"]["x"]) == 12000 and len(sp["x"]) <= 2000 and "averaged" not in sp["full"], (sp.get("n_points"), len(sp.get("full", {}).get("x", []))))
fy, dy = np.array(sp["full"]["y"], float), np.array(sp["y"], float)
hi_f, hi_d = np.array(sp["full"]["x"]) > 5000, np.array(sp["x"]) > 5000
check("#204: the drawn curve keeps the maxima, the full one the true noise floor (≥ 2 dB lower above 5 kHz)",
      np.nanmax(dy) == np.nanmax(fy) and np.mean(dy[hi_d]) - np.mean(fy[hi_f]) > 2, (np.mean(dy[hi_d]) - np.mean(fy[hi_f])))
sp2 = run(a_noise, [], {"type": "spectrum", "params": {"df": 0.25}}).json()["curves"][0]
check("#204: above 16384 points the full curve is an energy mean per bucket", len(sp2["full"]["x"]) <= flow_service.FULL_CURVE_POINTS
      and sp2["full"].get("averaged") == "energy" and sp2["n_points"] > flow_service.FULL_CURVE_POINTS, (sp2.get("n_points"), sp2["full"].get("averaged")))
check("#204: a short curve has no extra copy", "full" not in run(a_tones, [], {"type": "octave"}).json()["curves"][0])
for bad in ({"type": "orders", "params": {"rpm_step": "abc"}}, {"type": "orders", "params": {"order_resolution": "x"}},
            {"type": "metric", "params": {"key": "level_laf", "x_rpm": True, "rpm_step": "abc"}}):
    r = run(a_run, [], bad, channel=0, tacho_channel=1)
    check(f"#208: {bad['params']} gives 400 with the parameter named, not 500", r.status_code == 400 and ("rpm_step" in r.text or "order_resolution" in r.text),
          (r.status_code, r.text[:200]))
check("#208: an empty RPM step is automatic", run(a_run, [], {"type": "orders", "params": {"rpm_step": "", "cuts": "2"}}, channel=0, tacho_channel=1).status_code == 200)
vkw = run(a_run, [dict(vk, params=dict(vk["params"], rpm_min=100, rpm_max=1500))], {"type": "spectrum"}, channel=0, tacho_channel=1).json()
check("#198: the Vold-Kalman block reports a tachometer RPM outside its range", any(w.startswith("Vold-Kalman") for w in vkw.get("warnings", [])),
      vkw.get("warnings"))
vkw2 = run(a_run, [dict(vk, params=dict(vk["params"], rpm_min=100, rpm_max=1500))], {"type": "octave"}, channel=0, tacho_channel=1).json()
check("#198: the warning comes back when the chain is read from the cache", vkw2["cached_chain"] and vkw2.get("warnings") == vkw.get("warnings"),
      (vkw2.get("cached_chain"), vkw2.get("warnings")))

lvl = run(a_tones, [], {"type": "metric", "params": {"key": "level_laf"}}).json()
check("#207: the sound level meter's values and curves say A and the scale (dBFS(A) uncalibrated)",
      {s["unit"] for s in lvl["scalars"]} == {"dBFS(A)"} and all(c["unit"] == "dBFS(A)" for c in lvl["curves"]), (lvl["scalars"], [c["unit"] for c in lvl["curves"]]))
lz = run(a_tones, [], {"type": "metric", "params": {"key": "loudness_zwk"}}).json()
check("#207: the specific loudness curve has its unit", any(c["key"] == "specific" and c["unit"] == "sone/Bark" for c in lz["curves"]),
      [(c["key"], c["unit"]) for c in lz["curves"]])

# ── Wave 6 (#205, #213, #214)
# #213: one tone, one dBFS: 0.2 peak at 1 kHz = -13.98 dBFS (0 dBFS = full-scale sine) in the spectrum and in the 1/3 octave
sp_t = run(a_tones, [], {"type": "spectrum", "params": {"df": 2}}).json()
oc_t = run(a_tones, [], {"type": "octave", "params": {"weighting": "Z"}}).json()
want = 20 * np.log10(0.2)
pk = at(sp_t["curves"][0], 1000)
ob = at(oc_t["curves"][0], 1000)
check("#213: the same tone reads the same dBFS in the spectrum and in the 1/3 octave (-13.98, ±0.2 dB)",
      abs(pk - want) < 0.2 and abs(ob - want) < 0.2 and abs(pk - ob) < 0.2, (pk, ob, want))
# #214: "Modulation up to" bounds the search: the 70 Hz AM is found up to 100 Hz and not up to 50 Hz
e100 = {s["key"]: s["value"] for s in run(a_am, [], {"type": "envelope", "params": {"mod_max_hz": 100}}).json()["scalars"]}
e50r = run(a_am, [], {"type": "envelope", "params": {"mod_max_hz": 50}}).json()
e50 = {s["key"]: s["value"] for s in e50r["scalars"]}
check("#214: up to 100 Hz the 70 Hz AM reads 90 %", abs(e100["mod_peak_hz"] - 70) < 0.5 and abs(e100["mod_depth"] - 90) < 2, e100)
check("#214: up to 50 Hz the curve stops at 50 Hz and no modulation is found (< 2 %)",
      max(e50r["curves"][0]["x"]) <= 50 and e50["mod_depth"] < 2, (max(e50r["curves"][0]["x"]), e50))
check("#214: an old flow's lpf_hz is ignored (default 500 Hz)",
      abs({s["key"]: s["value"] for s in run(a_am, [], {"type": "envelope", "params": {"lpf_hz": 10}}).json()["scalars"]}["mod_peak_hz"] - 70) < 0.5)
# #205: the RPM from the sound is checked. A 1 kHz tone has no order in 500-6000 rpm (order 1 = 8-100 Hz): warned.
a_sine = upload("sine1k.wav", 0.3 * np.sin(2 * np.pi * 1000 * tr))
snd = {"rpm_source": "sound", "ref_order": 1, "rpm_min": 500, "rpm_max": 6000, "cuts": "1"}
ws = run(a_sine, [], {"type": "orders", "params": snd}).json()
check("#205: a 1 kHz tone with the RPM from the sound gives configuration warnings", len(ws.get("warnings", [])) > 0, ws.get("warnings"))
# orders 1 and 2 of a 1200 -> 2400 rpm run-up, order 2 louder: with reference order 1 the ridge takes order 2 (RPM x 2)
rv2 = 1200 / 60 * tr + 1200 / 60 * tr ** 2 / (2 * T)
two = 0.25 * np.sin(2 * np.pi * rv2) + 0.5 * np.sin(2 * np.pi * 2 * rv2)
a_two = upload("orders12.wav", two)
wt = run(a_two, [], {"type": "orders", "params": snd}).json()
check("#205/#222: a ridge with a strong line at half its frequency gets a note (not a warning: the right reference looks the same)",
      any("1/2" in w for w in wt.get("notes", [])) and not any("1/2" in w for w in wt.get("warnings", [])), (wt.get("notes"), wt.get("warnings")))
one = 0.5 * np.sin(2 * np.pi * rv2) + 0.12 * np.sin(2 * np.pi * 2 * rv2)
a_one = upload("order1.wav", one)
wo = run(a_one, [], {"type": "orders", "params": snd}).json()
rng_ = {s["key"]: s["value"] for s in wo["scalars"]}
check("#205: the right reference order (order 1 the strongest, order 2 12 dB under) gives no warning and the true RPM",
      not wo.get("warnings") and abs(rng_["rpm_min"] - 1250) < 60 and abs(rng_["rpm_max"] - 2350) < 60, (wo.get("warnings"), rng_))   # frames of ~0.5 s: centres at 0.25 s from the ends
wm = run(a_sine, [], {"type": "metric", "params": {"key": "level_laf", "x_rpm": True, "rpm_source": "sound", "ref_order": 1, "rpm_min": 500, "rpm_max": 6000}}).json()
check("#205: metric × RPM from the sound warns as well", len(wm.get("warnings", [])) > 0, wm.get("warnings"))
wv = run(a_sine, [{"type": "vk", "params": {"mode": "extract", "orders": "1", "rpm_source": "sound", "ref_order": 1, "rpm_min": 500, "rpm_max": 6000}}],
         {"type": "spectrum"}).json()
check("#205: the Vold-Kalman block from the sound warns as well", any(w.startswith("Vold-Kalman: RPM") for w in wv.get("warnings", [])), wv.get("warnings"))
n_files += 3                                   # sine1k, orders12, order1

# ── Wave 7 (#219, #221, #222, #223)
lv0 = run(a_sine, [], {"type": "metric", "params": {"key": "level_laf"}}).json()
g0 = next(s for s in lv0["scalars"] if s["key"] == "global")
tc0 = next(c for c in lv0["curves"] if c["key"] == "time")
want0 = 20 * np.log10(0.3)                       # 0.3 peak at 1 kHz (A = 0 dB there): -10.46 dBFS(A)
check("#219: LAeq of an uncalibrated 1 kHz tone of 0.3 peak reads -10.46 dBFS(A) (0 dBFS = full-scale sine), not +80.5",
      g0["unit"] == "dBFS(A)" and abs(g0["value"] - want0) < 0.1 and abs(np.median([v for v in tc0["y"] if v is not None]) - want0) < 0.1, (g0, want0))
check("#221: every answer carries the analysed channel's level (RMS 0 dBFS = full-scale sine) and no clipping on a clean file",
      abs(lv0["signal"]["rms_dbfs"] - want0) < 0.05 and lv0["signal"]["clipped"] == 0 and not any("lipping" in w for w in lv0["warnings"]), lv0.get("signal"))
a_clip = upload("clipped.wav", np.clip(2.0 * np.sin(2 * np.pi * 1000 * tr), -1, 1))
wc = run(a_clip, [], {"type": "spectrum"}).json()
check("#221: a clipped recording is a configuration warning", wc["signal"]["clipped"] > 100 and any("Clipping" in w for w in wc["warnings"]), (wc.get("signal"), wc.get("warnings")))
o7 = run(a_run, [], {"type": "orders", "params": {"cuts": "2"}}, channel=0, tacho_channel=1).json()
check("#222: the order map returns the RPM it used over time", any(c["key"] == "rpm_time" and c["unit"] == "rpm" and len(c["x"]) > 10 for c in o7["curves"]),
      [c["key"] for c in o7["curves"]])
cut = next(c for c in o7["curves"] if c["key"] == "order_2")
filled = [i for i, v in enumerate(cut["y"]) if v is not None]
holes = sum(1 for i in range(filled[0], filled[-1] + 1) if cut["y"][i] is None)
check("#223: a fast run-up (600 -> 3600 rpm in 6 s) has no empty RPM step between filled ones in an order cut", holes == 0, (holes, len(cut["y"])))
n_files += 1                                   # clipped

# ── Cache and the session
x1 = run(a_tones, [{"type": "weighting", "params": {"curve": "C"}}], {"type": "spectrum", "params": {"df": 4}}).json()
x2 = run(a_tones, [{"type": "weighting", "params": {"curve": "C"}}], {"type": "octave"}).json()
check("the same chain on the same file comes from the cache the second time", not x1["cached_chain"] and x2["cached_chain"], (x1["cached_chain"], x2["cached_chain"]))
# #395: the id alone does not say which audio it is (a project file keeps the ids)
def chain_rms(entry):
    y, _, _, cached = flow_service.process(entry, [{"type": "weighting", "params": {"curve": "C"}}])
    return float(np.sqrt(np.mean(y ** 2))), cached


def same_id(amp):
    sig = amp * np.sin(2 * np.pi * 1000 * np.arange(FS) / FS)
    return AudioEntry(audio_id="sameid000001", name="x.wav", sample_rate=FS, channels=1, duration_s=1.0, data=sig, raw_path=Path("x.wav"))


e1, e2 = same_id(0.1), same_id(0.4)
r1, r2, r1b = chain_rms(e1), chain_rms(e2), chain_rms(e1)
check("#395: another content (or session) under the same id gets its own signal, not the cached one",
      not r2[1] and abs(r2[0] / r1[0] - 4) < 1e-3, (r1, r2))
check("#395: the unchanged file still comes from the cache", r1b[1] and abs(r1b[0] / r1[0] - 1) < 1e-6, (r1, r1b))
d1 = svc_audio._derive(e1, 0.2 * np.sin(2 * np.pi * 500 * np.arange(FS) / FS), "[x]", audio_id="sameid000001")
check("#395: a file made from another one under the same id is another audio", d1.content_uid != e1.content_uid and not chain_rms(d1)[1])
d1.raw_path.unlink(missing_ok=True)
check("no derived file is left in the session", len(client.get(f"/api/audio/list/{SESS}").json()) == n_files)
check("flow_steps is in COST and LABELS", "flow_steps" in limits.COST and "flow_steps" in limits.LABELS)

if "--measure" in sys.argv:
    for sec in (10, 30, 60):
        x = np.random.default_rng(0).standard_normal(FS * sec)
        tracemalloc.start()
        for s in [{"type": "weighting", "params": {"curve": "A"}}, {"type": "filter", "params": {"kind": "bandpass", "f1": 50, "f2": 5000, "order": 4}},
                  {"type": "window", "params": {"kind": "tukey"}}]:
            x, _, _ = flow_service.apply_step(x, FS, s, None)
        peak = tracemalloc.get_traced_memory()[1] / 1048576
        tracemalloc.stop()
        print(f"chain of 3 blocks, {sec} s: peak {peak:.1f} MB ({peak / sec:.2f} MB/s)")

print("\nFAILS:", fails)
sys.exit(1 if fails else 0)
