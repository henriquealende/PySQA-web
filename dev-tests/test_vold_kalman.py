"""Vold-Kalman order tracking (#45, stage 3): the filter's bandwidth, the envelope of steady and run-up orders, a fixed tone
crossed by an order, removing orders, and the routes (levels, new file).

Run from the backend folder:  python ../dev-tests/test_vold_kalman.py      (no server: TestClient, temporary session folder)

Every expected value is a definition of the synthetic signal (RMS amplitude of each order) or of the filter (-3 dB at half
the bandwidth). It must end with `FAILS: []`.
"""
import io
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_vk_")
sys.path.insert(0, os.getcwd())

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import main
from processing import order_analysis as oa
from processing import vold_kalman as vk
from services.session_store import get_entry
from utils import limits
from utils.lang import set_lang
set_lang("en")

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail)[:200] if detail != "" else ""), flush=True)
    if not ok:
        fails.append(name)


FS = 48000
db = lambda a: 20 * np.log10(a)

# ── Bandwidth: a steady tone B/2 away from the order reads -3.01 dB (half power), for 1 and 2 poles
n = FS * 6
t = np.arange(n) / FS
rev = 30.0 * t                                          # 1800 rpm: order 3 at 90 Hz
mid = slice(n // 4, 3 * n // 4)
for poles in (1, 2):
    for bw in (2.0, 5.0, 20.0):
        z = vk.envelope(np.cos(2 * np.pi * (90 + bw / 2) * t), FS, rev, 3.0, bw, poles)
        g = db(2 * np.sqrt(np.mean(np.abs(z[mid]) ** 2)))
        check(f"{poles} pole(s), B = {bw:g} Hz: -3.01 dB at B/2", abs(g + 3.01) < 0.05, round(g, 3))

# a steady order is read exactly, and its signal rebuilt
x = 0.5 * np.cos(2 * np.pi * 3 * rev + 0.3) + 0.3 * np.cos(2 * np.pi * 3.5 * rev)
z = vk.envelope(x, FS, rev, 3.0, 2.0, 2)
a = 2 * np.abs(z[mid])
check("steady order 3 (amplitude 0.5) with order 3.5 at 15 Hz: within 0.01 dB", np.max(np.abs(db(a / 0.5))) < 0.01, db(a.min() / 0.5))
rec = vk.order_signal(z, rev, 3.0)
err = np.sqrt(np.mean((rec[mid] - 0.5 * np.cos(2 * np.pi * 3 * rev[mid] + 0.3)) ** 2))
check("the rebuilt order signal: error below 0.1 % of its amplitude", err < 5e-4, err)
check("the weight r grows as the bandwidth narrows", vk.weight(1, FS) > vk.weight(10, FS) > 0)

# ── A run-up 1000 -> 6000 rpm in 10 s: order 2 with a rising amplitude, order 4, a fixed 150 Hz tone order 2 crosses at 4500 rpm
T = 10.0
n = int(FS * T)
t = np.arange(n) / FS
rpm = 1000 + 500 * t
rev = oa.shaft_revolutions(n, FS, t[::480], rpm[::480])
amp2 = 0.2 + 0.03 * t
x = amp2 * np.cos(2 * np.pi * 2 * rev) + 0.3 * np.cos(2 * np.pi * 4 * rev) + 0.4 * np.cos(2 * np.pi * 150 * t)
x = x + 0.05 * np.random.default_rng(1).standard_normal(n)
z = vk.envelope(x, FS, rev, 2.0, 4.0, 2)
e = db(2 * np.abs(z) / amp2)
far = (np.abs(rpm - 4500) > 600) & (t > 0.5) & (t < T - 0.5)
check("run-up, order 2 at B = 4 Hz: within 0.1 dB away from the crossing", np.max(np.abs(e[far])) < 0.1, np.max(np.abs(e[far])))
z4 = vk.envelope(x, FS, rev, 4.0, 4.0, 2)
far4 = (np.abs(1000 + 500 * t - 2250) > 300) & (t > 0.5) & (t < T - 0.5)      # order 4 crosses the tone at 2250 rpm
e4 = db(2 * np.abs(z4[far4]) / 0.3)
check("run-up, order 4: within 0.1 dB away from its crossing", np.max(np.abs(e4)) < 0.1, np.max(np.abs(e4)))

# ── Joint extraction: orders 4 and 4.5 from 300 rpm (2.5 Hz apart, inside a 5 Hz band) to 3300 rpm
rpmj = 300 + 300 * t
revj = np.cumsum(rpmj / 60) / FS
ampsj = {4.0: 0.5, 4.5: 0.3}
xj = sum(a * np.cos(2 * np.pi * o * revj + 0.7 * o) for o, a in ampsj.items()) + 0.01 * np.random.default_rng(3).standard_normal(n)
okj = (t > 1) & (t < T - 1)
single = max(np.max(np.abs(db(2 * np.abs(vk.envelope(xj, FS, revj, o, 5.0)[okj]) / a))) for o, a in ampsj.items())
envs = {}
fit, sigs, sweeps, change = vk.joint(xj, FS, revj, list(ampsj), 5.0, 2, on_envelope=lambda k, z: envs.__setitem__(k, z))
jointe = max(np.max(np.abs(db(2 * np.abs(envs[k][okj]) / a))) for k, a in enumerate(ampsj.values()))
check(f"close orders, one at a time: they leak into each other ({single:.2f} dB)", single > 1.0)
check(f"close orders, joint: within 0.05 dB ({jointe:.3f} dB, {sweeps} sweeps)", jointe < 0.05 and sweeps <= 12 and change <= 5e-3, (jointe, sweeps, change))
check("joint: the sum of the order signals is returned", np.allclose(fit, sigs.astype(float).sum(axis=0), atol=1e-5))
fit1, _, sw1, _ = vk.joint(xj, FS, revj, [4.0], 5.0, 2)
check("joint with one order: one pass, the single-order result", sw1 == 1 and np.allclose(fit1, vk.order_signal(vk.envelope(xj, FS, revj, 4.0, 5.0), revj, 4.0)))

# ── Routes: upload signal + tachometer (orders 1, 2 and 4.5 of RMS 1, 0.5, 0.25, written at 1/4)
AMPS = {1.0: 1.0, 2.0: 0.5, 4.5: 0.25}
rpm = 600 + 540 * t
revx = 10.0 * t + 4.5 * t ** 2                         # exact integral of rpm/60
sig = sum(a * np.sqrt(2) * np.sin(2 * np.pi * o * revx) for o, a in AMPS.items()) + 0.01 * np.random.default_rng(0).standard_normal(n)
tacho = np.where(np.mod(revx, 1.0) < 0.5, 1.0, -1.0)
buf = io.BytesIO()
sf.write(buf, np.stack([sig / 4, tacho / 2], axis=1).astype(np.float32), FS, format="WAV", subtype="FLOAT")
client = TestClient(main.app, raise_server_exceptions=False)
sess = "vk" + "0" * 30
aid = client.post("/api/audio/upload", data={"session_id": sess}, files={"files": ("runup.wav", buf.getvalue(), "audio/wav")}).json()[0]["audio_id"]

res = client.get(f"/api/audio/{sess}/{aid}/orders/vk", params={"tacho_channel": 1, "vk_orders": "2,4.5", "vk_bandwidth": 5})
check("GET /orders/vk", res.status_code == 200, res.text[:300])
d = res.json()
want = {o: db(a / 4 * np.sqrt(2)) for o, a in AMPS.items()}          # dBFS: 0 dBFS = a full-scale sine
for o in d.get("orders", []):
    w = want[o["order"]]
    lv = np.array([v for v in o["rpm_level_db"] if v is not None])
    check(f"order {o['order']:g}: overall {o['overall_db']} dBFS (expected {w:.2f})", abs(o["overall_db"] - w) < 0.05)
    check(f"order {o['order']:g}: every RPM step within 0.1 dB", lv.size > 20 and np.max(np.abs(lv - w)) < 0.1, np.max(np.abs(lv - w)))
check("levels every 10 ms, one RPM per point", len(d["t"]) == len(d["rpm"]) == len(d["orders"][0]["level_db"]) == int(T * 100), len(d["t"]))
check("unit dBFS and the bandwidth echoed", d["unit"] == "dBFS" and d["bandwidth"] == 5 and d["poles"] == 2)
check("joint by default, with its sweeps", d["joint"] is True and 1 < d["sweeps"] <= 12 and d["converged"] is True, (d.get("joint"), d.get("sweeps")))
d1 = client.get(f"/api/audio/{sess}/{aid}/orders/vk", params={"tacho_channel": 1, "vk_orders": "2,4.5", "vk_joint": "false"}).json()
check("vk_joint=false: one at a time, one pass", d1["joint"] is False and d1["sweeps"] == 1)
d2 = client.get(f"/api/audio/{sess}/{aid}/orders/vk", params={"tacho_channel": 1, "vk_orders": "2"}).json()
check("one order: never joint", d2["joint"] is False)

sec = client.get(f"/api/audio/{sess}/{aid}/orders/vk", params={"tacho_channel": 1, "vk_orders": "2", "t0": 4, "t1": 8}).json()
check("a section: time starts at its beginning", abs(sec["t"][0] - 4.005) < 1e-3 and abs(sec["orders"][0]["overall_db"] - want[2.0]) < 0.05, sec["t"][:1])

from services.order_service import _above_nyquist
check("order 45 at 6000 rpm is above half of 8 kHz, not of 48 kHz",
      _above_nyquist([2.0, 45.0], np.array([600.0, 6000.0]), 5.0, 8000) == [45.0] and _above_nyquist([45.0], np.array([6000.0]), 5.0, FS) == [])
for params, what in [({"tacho_channel": 1, "vk_orders": "x"}, "an order that is not a number"),
                     ({"vk_orders": "2"}, "no tachometer channel")]:
    r = client.get(f"/api/audio/{sess}/{aid}/orders/vk", params=params)
    check(f"{what}: 400", r.status_code == 400, r.text[:200])
r = client.get(f"/api/audio/{sess}/{aid}/orders/vk", params={"tacho_channel": 1, "vk_bandwidth": 0})
check("bandwidth 0: 422", r.status_code == 422)
r = client.get(f"/api/audio/{sess}/{aid}/orders/vk", params={"tacho_channel": 1, "vk_bandwidth": 0.1, "t0": 0, "t1": 5})
check("a section shorter than the filter needs: 400", r.status_code == 400, r.text[:200])

# ── A new file: only orders 1, 2 and 4.5 / without them
inner = slice(FS, n - FS)
for mode in ("extract", "remove"):
    r = client.post("/api/processing/order-filter", json={"session_id": sess, "audio_id": aid, "mode": mode,
                                                           "vk_orders": "1,2,4.5", "tacho_channel": 1, "vk_bandwidth": 5})
    check(f"POST order-filter {mode}", r.status_code == 200, r.text[:300])
    if r.status_code != 200:
        continue
    j = r.json()
    ent = get_entry(sess, j["audio_id"])
    ch0, ch1 = ent.data[:, 0].astype(float), ent.data[:, 1].astype(float)
    check(f"{mode}: the tachometer channel is kept as it is", np.allclose(ch1, tacho / 2, atol=1e-6))
    clean = (sig - 0.01 * np.random.default_rng(0).standard_normal(n)) / 4
    if mode == "extract":
        e = np.sqrt(np.mean((ch0[inner] - clean[inner]) ** 2))
        check(f"extract: the orders without the noise (error {e:.4f}, noise RMS 0.0025)", e < 0.0015, e)
        check("extract: the name says which orders", "[order_1+2+4.5]" in j["name"], j["name"])
    else:
        rms = np.sqrt(np.mean(ch0[inner] ** 2))
        check(f"remove: what is left is the noise (RMS {rms:.4f}, noise 0.0025)", rms < 0.003, rms)
        check("remove: the name says which orders", "[minus_order_1+2+4.5]" in j["name"], j["name"])
# ── Metrics of the orders (stage 5): one file per order and the rest, from one extraction
base = {"session_id": sess, "audio_id": aid, "vk_orders": "1,2,4.5", "tacho_channel": 1, "vk_bandwidth": 5}
r = client.post("/api/processing/order-split", json={**base, "new_audio_ids": ["vkpart001", "vkpart002", "vkpart045", "vkrest000"]})
check("POST order-split", r.status_code == 200, r.text[:300])
if r.status_code == 200:
    fl = r.json()["files"]
    check("order-split: one file per order and the rest, with the ids asked for",
          [f["order"] for f in fl] == [1.0, 2.0, 4.5, None] and [f["audio_id"] for f in fl] == ["vkpart001", "vkpart002", "vkpart045", "vkrest000"], fl)
    check("order-split: the names say which order", fl[2]["name"].endswith("[order_4.5].wav") and "[minus_order_1+2+4.5]" in fl[3]["name"],
          [f["name"] for f in fl])
    data = [get_entry(sess, f["audio_id"]).data for f in fl]
    total = sum(d[:, 0].astype(float) for d in data)
    orig = get_entry(sess, aid).data[:, 0].astype(float)
    check("order-split: the parts add up to the file", np.max(np.abs(total - orig)) < 1e-5, np.max(np.abs(total - orig)))
    check("order-split: every part keeps the tachometer channel", all(np.allclose(d[:, 1], tacho / 2, atol=1e-6) for d in data))
    for o, d in zip((1.0, 2.0, 4.5), data):
        rms = float(np.sqrt(np.mean(d[inner, 0].astype(float) ** 2)))
        check(f"order-split: order {o:g} at its amplitude ({20 * np.log10(rms * 4 / AMPS[o]):+.3f} dB)",
              abs(20 * np.log10(rms * 4 / AMPS[o])) < 0.1)
    # the step a restored part is remade with: order-filter, only that order (vk_keep), or without the orders
    r = client.post("/api/processing/order-filter", json={**base, "mode": "extract", "vk_keep": "4.5", "new_audio_id": "vkagain45"})
    check("order-filter vk_keep remakes the part exactly", r.status_code == 200 and
          np.array_equal(get_entry(sess, "vkagain45").data, data[2]), r.text[:200])
    r = client.post("/api/processing/order-filter", json={**base, "mode": "remove", "new_audio_id": "vkagainrest"})
    check("order-filter remove remakes the rest exactly", r.status_code == 200 and
          np.array_equal(get_entry(sess, "vkagainrest").data, data[3]), r.text[:200])
r = client.post("/api/processing/order-filter", json={**base, "mode": "extract", "vk_keep": "3"})
check("vk_keep outside the orders: 400", r.status_code == 400, r.text[:200])
r = client.post("/api/processing/order-filter", json={"session_id": sess, "audio_id": aid, "mode": "boost", "tacho_channel": 1})
check("an unknown mode: 400", r.status_code == 400, r.text[:200])
check("limits: vold_kalman has a cost and a label", "vold_kalman" in limits.COST and "vold_kalman" in limits.LABELS)

print("\nFAILS:", fails)
sys.exit(1 if fails else 0)
