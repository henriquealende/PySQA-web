"""Batch flow against a known truth (#230): a synthetic production batch whose right verdict is known file by file.

Run from the backend folder:  python ../dev-tests/test_flow_truth.py      (no server: TestClient, temporary session folder)

The batch is generated with fixed seeds: run-ups 1000 -> 5000 rpm in 6 s with a 1-pulse tachometer, orders 2/4/6, calibrated
50 mV/Pa at 1 V (20 Pa at full scale). Variant A and variant B (order 4 3.5 dB higher) in one batch; parts with a defect
(order 13, a 2.5 kHz whine, +6 dB, a 25 Hz AM); invalid tests (dead microphone, clipping, a tachometer with 2 pulses per
revolution, a run-up stopped at 3000 rpm, an uncalibrated file); a good part recorded at 44.1 kHz. One fixed flow (order cuts,
LAeq, A-weighted 1/3 octave, envelope) with limits per variant runs through POST /api/flow/run; the verdicts come from the
browser's own code (utils/flowBatch.ts, through dev-tests/flow_truth_verdicts.js under Node). Every file must get its expected
verdict: passed, failed or not evaluated (repeat the test). A finding of a review becomes a case here. Ends with `FAILS: []`.
"""
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_truth_")
sys.path.insert(0, os.getcwd())

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import main
from utils.lang import set_lang
set_lang("en")

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  -> {detail}"))
    if not ok:
        fails.append(name)


client = TestClient(main.app, raise_server_exceptions=False)
SESS = "7a" + "0" * 30
T, R0, R1 = 6.0, 1000.0, 5000.0


def runup(fs=48000, seed=0, orders=None, gain=1.0, extra=(), am=None, abort_at=None, tacho_ppr=1, dead=False, r0=R0, r1=R1, phi0=0.0):
    """Microphone + tachometer channels of one run-up; amplitudes in full scale (0.05 FS = 1 Pa peak once calibrated)."""
    rng = np.random.default_rng(seed)
    orders = orders or {2: 0.05, 4: 0.02, 6: 0.01}
    t = np.arange(int(T * fs)) / fs
    rpm = r0 + (r1 - r0) * t / T
    if abort_at is not None:                                   # up to abort_at, then coasting down to R0
        ta = (abort_at - R0) / (R1 - R0) * T
        rpm = np.where(t < ta, rpm, abort_at - (abort_at - R0) * (t - ta) / (T - ta))
    phi = 2 * np.pi * np.cumsum(rpm / 60) / fs + phi0
    x = sum(a * np.sin(o * phi) for o, a in orders.items())
    for kind, val, a in extra:
        x = x + a * np.sin((val * phi) if kind == "order" else (2 * np.pi * val * t))
    if am:
        x = x * (1 + am[1] * np.cos(2 * np.pi * am[0] * t))
    x = (x + 0.002 * rng.standard_normal(t.size)) * gain
    if dead:
        x = 1e-5 * rng.standard_normal(t.size)
    x = np.clip(x, -1, 1)
    tach = np.where(np.mod(phi * tacho_ppr / (2 * np.pi), 1.0) < 0.3, 0.8, 0.0)
    return np.stack([x, tach], axis=1), fs


# name: (signal, expected verdict: True passed / False failed / None not evaluated, calibrated)
spread = [0.2, -0.3, 0.1, 0.25, -0.15, 0.0, -0.2]               # part-to-part level spread of good parts (dB)
CASES = {}
for i, d in enumerate(spread[:6]):
    CASES[f"A_good_{i + 1:02d}"] = (runup(seed=i, gain=10 ** (d / 20)), True, True)
CASES["A_good_44k"] = (runup(fs=44100, seed=6, gain=10 ** (spread[6] / 20)), True, True)
for i, d in enumerate([0.1, -0.2, 0.3, -0.1, 0.0]):
    CASES[f"B_good_{i + 1:02d}"] = (runup(seed=30 + i, orders={2: 0.05, 4: 0.03, 6: 0.01}, gain=10 ** (d / 20)), True, True)
CASES["A_def_order13"] = (runup(seed=11, extra=[("order", 13, 0.01)]), False, True)
CASES["A_def_whine2k5"] = (runup(seed=12, extra=[("tone", 2500, 0.01)]), False, True)
CASES["A_def_level6dB"] = (runup(seed=13, gain=2.0), False, True)
CASES["A_def_am25"] = (runup(seed=14, am=(25, 0.4)), False, True)
CASES["B_def_order13"] = (runup(seed=35, orders={2: 0.05, 4: 0.03, 6: 0.01}, extra=[("order", 13, 0.01)]), False, True)
CASES["A_inv_dead"] = (runup(seed=15, dead=True), None, True)
CASES["A_inv_clip"] = (runup(seed=16, gain=25.0), None, True)
CASES["A_inv_ppr2"] = (runup(seed=17, tacho_ppr=2), None, True)
CASES["A_inv_aborted"] = (runup(seed=18, abort_at=3000), None, True)
CASES["A_inv_uncal"] = (runup(seed=19), None, False)
# flow review 6: variant C, a compressor at constant speed (2935-2965 rpm), each part starting at another phase. The order cuts
# have empty ends at constant speed (coverage was measured against them: no part could pass), and a start phase other than 0
# made the A-weighted 1/3 octave read tens of dB too high in the low bands (edges of the weighting and the band filters)
for i, d in enumerate([0.1, -0.2, 0.2, -0.1, 0.0, 0.15]):
    CASES[f"C_good_{i + 1:02d}"] = (runup(seed=50 + i, gain=10 ** (d / 20), r0=2935, r1=2965, phi0=0.4 + 0.9 * i), True, True)
CASES["C_def_order4"] = (runup(seed=57, orders={2: 0.05, 4: 0.04, 6: 0.01}, r0=2935, r1=2965, phi0=1.1), False, True)
# the limit each defect must fail (a defect failed only by another limit is a verdict right by chance)
CAUSE = {"A_def_order13": "oA13", "A_def_whine2k5": "bA", "A_def_level6dB": "vA", "A_def_am25": "eAll", "B_def_order13": "oB13", "C_def_order4": "oC4"}

ids = {}
for name, ((data, fs), _, cal) in CASES.items():
    buf = io.BytesIO()
    sf.write(buf, data.astype(np.float32), fs, subtype="FLOAT", format="WAV")
    r = client.post("/api/audio/upload", data={"session_id": SESS}, files={"files": (name + ".wav", buf.getvalue(), "audio/wav")})
    assert r.status_code == 200, r.text
    ids[name] = r.json()[0]["audio_id"]
    if cal:
        assert client.post(f"/api/audio/{SESS}/{ids[name]}/calibrate", json={"sensitivity_mv_pa": 50.0, "fs_voltage": 1.0}).status_code == 200

# ── The flow: a 10 Hz high-pass in the trunk, four analyses, and limits per variant (group = the start of the name)
HP = {"id": "hp", "type": "filter", "params": {"kind": "highpass", "f1": 10, "order": 4}}
ORD = {"id": "ord", "type": "orders", "params": {"cuts": "2, 4, 13", "rpm_source": "tacho", "ppr": 1, "rpm_min": 800, "rpm_max": 6000,
                                                 "max_order": 20, "order_resolution": 0.25, "rpm_step": 0}}
LAF = {"id": "laf", "type": "metric", "params": {"key": "level_laf", "x_rpm": False}}
OCT = {"id": "oct", "type": "octave", "params": {"weighting": "A"}}
ENV = {"id": "env", "type": "envelope", "params": {"mod_max_hz": 100}}


def lim(bid, **p):
    base = {"on_curve": "", "limit_mode": "mean", "ref_stat": "median", "ref_reject": True, "min_ref": 5, "tol_kind": "fixed",
            "tol_up": 3, "two_sided": False, "tol_down": 3, "x_min": 0, "x_max": 0, "min_cover": 95, "need_cal": True,
            "outside_fail": False, "on_warning": "open", "fail_points": 1, "smooth_pts": 1}
    base.update(p)
    return {"id": bid, "type": "limit", "params": base}


blocks = {
    "ord": [ORD] + [lim(f"o{v}4", on_curve="order_4", ref_group=f"{v}_", two_sided=True, tol_up=2, tol_down=2) for v in "ABC"]
    + [lim(f"o{v}13", on_curve="order_13", ref_group=f"{v}_", tol_up=10, fail_points=3, smooth_pts=3) for v in "AB"],
    "laf": [LAF] + [lim(f"v{v}", limit_mode="value", on_value="global", v_ref="median", ref_group=f"{v}_", v_up="1.5", v_lo="-1.5") for v in "AB"],
    "oct": [OCT] + [lim(f"b{v}", on_curve="octave", ref_group=f"{v}_", tol_up=4, x_min=50, x_max=10000) for v in "ABC"],
    # the run-ups only: at constant speed orders 2, 4 and 6 beat at 2 x the shaft rate, a real modulation of 40 % (variant C)
    "env": [ENV, lim("eAll", limit_mode="value", on_value="mod_depth", v_ref="abs", v_up="25", need_cal=False, apply_group="A_, B_")],
}
flow = {"tacho": 1, "groups": "A_, B_, C_", "trunk": [HP], "branches": [{"id": "r_" + k, "name": k, "blocks": v} for k, v in blocks.items()]}
analyses = {"ord": ORD, "laf": LAF, "oct": OCT, "env": ENV}

cells, jobs = {}, []
for i, (k, an) in enumerate(analyses.items()):
    jobs.append({"id": an["id"], "branchIndex": i, "type": an["type"], "label": k, "steps": ["High-pass 10 Hz"]})
    cells[an["id"]] = {}
    for name, aid in ids.items():
        body = {"session_id": SESS, "audio_id": aid, "steps": [{"type": "filter", "params": HP["params"]}],
                "analysis": {"type": an["type"], "params": an["params"]}, "channel": 0, "tacho_channel": 1}
        r = client.post("/api/flow/run", json=body, headers={"Accept-Language": "en"})
        cells[an["id"]][aid] = {"ok": True, "answer": r.json()} if r.status_code == 200 else {"ok": False, "error": r.text[:300]}
        if r.status_code != 200:
            print("  run failed:", k, name, r.status_code, r.text[:200])
result = {"jobs": jobs, "files": [{"audio_id": a, "name": n + ".wav"} for n, a in ids.items()], "cells": cells, "ranAt": 0, "flow": flow}

# ── Numbers the batch is built on (definitions of the signals)
def scalar(job, name, key):
    c = cells[job][ids[name]]
    return next((s["value"] for s in c["answer"]["scalars"] if s["key"] == key), None) if c["ok"] else None


def curve_at(job, name, key, x):
    c = cells[job][ids[name]]["answer"]
    cv = next(v for v in c["curves"] if v["key"] == key)
    xs = np.array([np.nan if v is None else v for v in cv["x"]], float)
    return cv["y"][int(np.nanargmin(np.abs(xs - x)))]


check("order 2 of a calibrated part (1 Pa peak) at 3000 rpm: 90.97 dB SPL (± 0.3)", abs(curve_at("ord", "A_good_06", "order_2", 3000) - 90.97) < 0.3,
      curve_at("ord", "A_good_06", "order_2", 3000))
check("order 2 of the uncalibrated part (0.05 FS) at 3000 rpm: -26.02 dBFS (± 0.3)", abs(curve_at("ord", "A_inv_uncal", "order_2", 3000) + 26.02) < 0.3,
      curve_at("ord", "A_inv_uncal", "order_2", 3000))
check("the +6 dB part reads 6.0 dB more LAeq than its twin (± 0.3)", abs(scalar("laf", "A_def_level6dB", "global") - scalar("laf", "A_good_06", "global") - 6.0) < 0.3,
      (scalar("laf", "A_def_level6dB", "global"), scalar("laf", "A_good_06", "global")))
check("25 Hz AM with m = 40 %: envelope depth 40 % (± 4)", abs(scalar("env", "A_def_am25", "mod_depth") - 40) < 4, scalar("env", "A_def_am25", "mod_depth"))
check("the 44.1 kHz part reads the same order 2 as at 48 kHz (± 0.3 dB)",
      abs(curve_at("ord", "A_good_44k", "order_2", 3000) - curve_at("ord", "A_good_06", "order_2", 3000)) < 0.3)

# flow review 6: a calibrated 1 kHz tone of 1 Pa (94 dB) whose first sample is not at phase 0. The class 1 band filters 4 octaves
# away attenuate it by 70 dB or more, and A weighting only lowers the low bands further: every band up to 63 Hz stays under 24 dB(A).
# Before the fix the weighting's and the filters' edges read 41-63 dB(A) there, depending on the phase.
for ph in (0.3, 1.2, 2.5):
    fs_t = 48000
    tt = np.arange(2 * fs_t) / fs_t
    buf = io.BytesIO()
    sf.write(buf, (np.sqrt(2) / 20 * np.sin(2 * np.pi * 1000 * tt + ph)).astype(np.float32), fs_t, subtype="FLOAT", format="WAV")
    aid = client.post("/api/audio/upload", data={"session_id": SESS}, files={"files": (f"tone_{ph}.wav", buf.getvalue(), "audio/wav")}).json()[0]["audio_id"]
    client.post(f"/api/audio/{SESS}/{aid}/calibrate", json={"sensitivity_mv_pa": 50.0, "fs_voltage": 1.0})
    r = client.post("/api/flow/run", json={"session_id": SESS, "audio_id": aid, "steps": [], "analysis": {"type": "octave", "params": {"weighting": "A"}},
                                           "channel": 0, "tacho_channel": None}).json()
    cv = next(v for v in r["curves"] if v["key"] == "octave")
    low = {x: y for x, y in zip(cv["x"], cv["y"]) if x is not None and x <= 63 and y is not None}
    k1 = next(y for x, y in zip(cv["x"], cv["y"]) if x == 1000)
    check(f"1 kHz tone at phase {ph}: 94.0 dB(A) in the 1 kHz band, every band up to 63 Hz under 24 dB(A)",
          abs(k1 - 93.98) < 0.1 and low and max(low.values()) < 24, (k1, low))

# ── Verdicts with the browser's code
node = shutil.which("node")
esb = os.path.join(os.path.dirname(os.getcwd()), "frontend", "node_modules", "esbuild")
if not node or not os.path.isdir(esb):
    msg = "node and frontend/node_modules (npm ci in frontend/) are needed for the verdicts"
    if os.environ.get("CI"):
        check(msg, False)
    else:
        print("SKIP verdicts:", msg)
else:
    def verdicts(res, tag):
        path = os.path.join(os.environ["PYSQA_TMP_DIR"], f"truth_result_{tag}.json")
        with open(path, "w") as f:
            json.dump(res, f)
        return subprocess.run([node, os.path.join(os.path.dirname(os.getcwd()), "dev-tests", "flow_truth_verdicts.js"), path], capture_output=True, text=True)

    # flow review 6: a bound typed with its unit ("-1,5 dB") is no bound. The limit decides nothing, and a limit with a problem
    # leaves every verdict open (it judged the C parts by the other side alone: passed)
    bad = lim("vBadC", limit_mode="value", on_value="global", v_ref="median", ref_group="C_", v_up="1.5", v_lo="-1,5 dB")
    flow2 = {**flow, "branches": [{**b, "blocks": b["blocks"] + [bad]} if b["id"] == "r_laf" else b for b in flow["branches"]]}
    p2 = verdicts({**result, "flow": flow2}, "bad_bound")
    if p2.returncode == 0:
        o2 = json.loads(p2.stdout)
        lb = next(l for l in o2["limits"] if l["id"] == "vBadC")
        cv = {n: o2["verdicts"].get(n + ".wav", {}).get("pass", "missing") for n in CASES if n.startswith("C_good")}
        check("limit with \"-1,5 dB\": problem noValue, and no C part is passed by its other side alone",
              lb["problem"] == "noValue" and all(v is None for v in cv.values()), (lb["problem"], cv))
    else:
        check("the verdict helper runs (bad bound)", False, p2.stderr[-800:])

    p = verdicts(result, "main")
    if p.returncode != 0:
        check("the verdict helper runs", False, p.stderr[-800:])
    else:
        out = json.loads(p.stdout)
        for l in out["limits"]:
            check(f"limit {l['id']} decides (no problem)", l["problem"] is None, l)
        word = {True: "passed", False: "failed", None: "not evaluated"}
        tally = {"right": 0, "false NOK": 0, "false OK": 0, "wrong open": 0, "open instead of a verdict": 0}
        for name, (_, want, _) in CASES.items():
            got = out["verdicts"].get(name + ".wav", {}).get("pass", "missing")
            ok = got == want
            if ok:
                tally["right"] += 1
            elif want is True and got is False:
                tally["false NOK"] += 1
            elif want is False and got is True:
                tally["false OK"] += 1
            elif want is None:
                tally["wrong open"] += 1
            else:
                tally["open instead of a verdict"] += 1
            fl = out["flags"].get(name + ".wav", [])
            why = {k: v for l in out["limits"] for k, v in [(l["id"], l["files"].get(name + ".wav"))] if v and v["pass"] is not True}
            check(f"{name}: {word[want]}", ok, f"got {word.get(got, got)}; flags {fl}; limits {why}")
            if name in CAUSE:
                failed = out["verdicts"].get(name + ".wav", {}).get("failed", [])
                check(f"{name} fails limit {CAUSE[name]}", CAUSE[name] in failed, failed)
            if want is not None:
                # #226: a part is judged by its own variant's limits only
                own = name[0]
                wrong = [l["id"] for l in out["limits"] if l["id"] != "eAll" and own not in l["id"] and (l["files"].get(name + ".wav") or {}).get("reason") != "scope"]
                check(f"{name}: the other variant's limits leave it out", not wrong, wrong)
        print("TALLY", json.dumps(tally))
        check("no part passed or failed wrongly", tally["false NOK"] == 0 and tally["false OK"] == 0, tally)

print(f"FAILS: {fails}")
sys.exit(1 if fails else 0)
