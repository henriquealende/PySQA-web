"""Order and RPM analysis (#45): RPM from a tachometer and from the sound, the angle resampling, the order cuts and the route.

Run from the backend folder:  python ../dev-tests/test_orders.py      (no server: TestClient, temporary session folder)

The signal is a synthetic linear run-up (600 -> 6000 rpm in 10 s) with orders 1, 2 and 4.5 of known RMS amplitude, plus a
tachometer square wave on a second channel; every expected value is a definition of that signal. `--measure` also prints the
memory growth for 10 and 30 s (for the COST entry of utils/limits.py). It must end with `FAILS: []`.
"""
import io
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_orders_")
sys.path.insert(0, os.getcwd())

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import main
from processing import order_analysis as oa
from utils import limits
from utils.lang import set_lang
set_lang("en")

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail)[:200] if detail != "" else ""), flush=True)
    if not ok:
        fails.append(name)


FS = 48000
T = 10.0
AMPS = {1.0: 1.0, 2.0: 0.5, 4.5: 0.25}       # order: RMS amplitude


def run_up(duration=T, fs=FS, rpm0=600.0, rpm1=6000.0, ppr=1, noise=0.01, seed=0):
    t = np.arange(int(fs * duration)) / fs
    rpm = rpm0 + (rpm1 - rpm0) * t / duration
    rev = rpm0 / 60.0 * t + (rpm1 - rpm0) / 60.0 * t ** 2 / (2 * duration)     # exact integral of rpm/60
    x = sum(a * np.sqrt(2) * np.sin(2 * np.pi * o * rev) for o, a in AMPS.items())
    x = x + noise * np.random.default_rng(seed).standard_normal(t.size)
    tacho = np.where(np.mod(rev * ppr, 1.0) < 0.5, 1.0, -1.0) + 0.02 * np.random.default_rng(seed + 1).standard_normal(t.size)
    return t, rpm, x, tacho


def true_rpm(t, duration=T):
    return 600.0 + 5400.0 * np.asarray(t) / duration


t, rpm, x, tacho1 = run_up()

# ── RPM from the tachometer: 1 and 60 pulses per revolution, a missed pulse, a noisy signal
for ppr in (1, 60):
    _, _, _, tach = run_up(ppr=ppr)
    r = oa.rpm_from_tacho(tach, FS, ppr)
    err = np.max(np.abs(r["rpm"] / true_rpm(r["t"]) - 1))
    check(f"tacho {ppr} ppr: RPM within 0.5 %", err < 0.005, f"{err * 100:.3f} %")
    check(f"tacho {ppr} ppr: one value per revolution", abs(r["rpm"].size - 550) <= 2, r["rpm"].size)
edges = oa.tacho_edges(tacho1, FS)
gap = tacho1.copy()
i0, i1 = int(edges[200] * FS) - 2, int(edges[201] * FS) - 2
gap[i0:i1] = -1.0                                                # one pulse missing: an interval twice as long
r = oa.rpm_from_tacho(gap, FS, 1)
check("tacho: a missed pulse is dropped, not read as half the speed", r["n_dropped"] >= 1 and np.min(r["rpm"] / true_rpm(r["t"])) > 0.99,
      (r["n_dropped"], np.min(r["rpm"] / true_rpm(r["t"]))))
try:
    oa.rpm_from_tacho(np.zeros(FS), FS, 1)
    check("tacho: no pulses raises", False)
except ValueError:
    check("tacho: no pulses raises", True)

# ── RPM from the sound (ridge of order 1)
s = oa.rpm_from_sound(x, FS, 1.0, 300, 7000)
err = np.max(np.abs(s["rpm"] / true_rpm(s["t"]) - 1))
check("sound: RPM from the order-1 ridge within 1 %", err < 0.01, f"{err * 100:.3f} %")
# A four-stroke four-cylinder engine: order 2 is the strongest; its ridge gives the RPM
rev = 600.0 / 60.0 * t + 5400.0 / 60.0 * t ** 2 / (2 * T)
x2 = 1.0 * np.sin(2 * np.pi * 2 * rev) + 0.3 * np.sin(2 * np.pi * 4 * rev) + 0.1 * np.sin(2 * np.pi * rev)
s2 = oa.rpm_from_sound(x2, FS, 2.0, 300, 7000)
err2 = np.max(np.abs(s2["rpm"] / true_rpm(s2["t"]) - 1))
check("sound: RPM from the order-2 ridge of an engine-like signal within 1 %", err2 < 0.01, f"{err2 * 100:.3f} %")

# ── Order cuts: the RMS of each order, flat along the run-up
r = oa.rpm_from_tacho(tacho1, FS, 1)
y, spr, ry, fc = oa.angular_resample(x, FS, r["t"], r["rpm"], 20.0)
b = oa.order_blocks(y, spr, ry, 0.25, 20.0, 0.5, fc)
inside = (b["rpm"] > 900) & (b["rpm"] < 5700)
for o, a in AMPS.items():
    c = oa.level_db(oa.order_cut(b, o), 1.0)[inside]
    dev = np.nanmax(np.abs(c - 20 * np.log10(a)))
    check(f"order {o:g}: cut within 0.1 dB of {20 * np.log10(a):.2f} dB all along the run-up", dev < 0.1 and not np.isnan(c).any(), f"{dev:.3f} dB")
c3 = oa.level_db(oa.order_cut(b, 3.0), 1.0)[inside]
check("order 3 (absent): below -40 dB", np.nanmax(c3) < -40, np.nanmax(c3))
pk = b["power"][inside][:, (b["order"] > 4.0) & (b["order"] < 5.0)]
o_axis = b["order"][(b["order"] > 4.0) & (b["order"] < 5.0)]
check("order 4.5 stays on its line (no smearing)", np.all(o_axis[np.argmax(pk, axis=1)] == 4.5))

# ── RPM x frequency map: order 1 at rpm/60 Hz
fm = oa.rpm_frequency_map(x, FS, r["t"], r["rpm"], 8192, 0.75, 100.0, 500.0)
row = np.argmin(np.abs(fm["rpm"] - 3000))
fpk = fm["f"][np.nanargmax(fm["power"][row])]
check("frequency map: at 3000 rpm the peak is order 1 at 50 Hz", abs(fpk - 50) <= fm["df"], fpk)

# ── The route, with an upload of signal + tachometer
client = TestClient(main.app, raise_server_exceptions=False)
buf = io.BytesIO()
sf.write(buf, np.stack([x / 4, tacho1 / 2], axis=1).astype(np.float32), FS, format="WAV", subtype="FLOAT")
sess = "or" + "0" * 30
up = client.post("/api/audio/upload", data={"session_id": sess}, files={"files": ("runup.wav", buf.getvalue(), "audio/wav")})
check("upload of a 2-channel run-up", up.status_code == 200, up.text[:200])
aid = up.json()[0]["audio_id"]
res = client.get(f"/api/audio/{sess}/{aid}/orders", params={"channel": 0, "tacho_channel": 1, "ppr": 1, "cuts": "1,2,4.5"})
check("GET /orders with a tachometer", res.status_code == 200, res.text[:300])
if res.status_code == 200:
    d = res.json()
    check("result keys", all(k in d for k in ("rpm_curve", "rpm_axis", "freq_map", "order_map", "cuts", "overall_db", "z_min", "z_max", "unit")))
    ax = np.array(d["rpm_axis"])
    c1 = np.array([np.nan if v is None else v for v in d["cuts"][0]["level_db"]])
    m = (ax > 1000) & (ax < 5500)
    exp = 20 * np.log10(np.sqrt(2) / 4)              # RMS 1/4 = a sine of peak sqrt(2)/4 of full scale
    check("route: order-1 cut = 20 lg(sqrt(2)/4) dBFS within 0.1 dB", np.nanmax(np.abs(c1[m] - exp)) < 0.1, np.nanmax(np.abs(c1[m] - exp)))
    check("route: map rows = RPM steps", len(d["order_map"]["level_db"]) == ax.size == len(d["freq_map"]["level_db"]))
    check("route: unit dBFS (uncalibrated)", d["unit"] == "dBFS")
snd = client.get(f"/api/audio/{sess}/{aid}/orders", params={"channel": 0, "rpm_source": "sound", "ref_order": 1, "rpm_min": 300, "rpm_max": 7000})
check("GET /orders from the sound", snd.status_code == 200, snd.text[:300])
# #144: the tachometer channel is suggested when the RPM comes from the sound; a cut above the highest order raises it
check("sound with a pulse-train channel: tachometer suggested (channel 1)", snd.json()["rpm_info"].get("tacho_suggest") == 1, snd.json()["rpm_info"])
rng = np.random.default_rng(7)
tt_ = np.arange(FS * 2) / FS
check("looks_like_tacho: a sine and noise are not pulse trains",
      not oa.looks_like_tacho(np.sin(2 * np.pi * 50 * tt_), FS) and not oa.looks_like_tacho(rng.standard_normal(tt_.size), FS))
check("looks_like_tacho: narrow pulses (2 % duty) are", oa.looks_like_tacho(((tt_ * 30) % 1 < 0.02).astype(float), FS))
hi = client.get(f"/api/audio/{sess}/{aid}/orders", params={"channel": 0, "tacho_channel": 1, "cuts": "1,24", "max_order": 20})
hj = hi.json()
check("cut 24 with max order 20: 200, max order raised to 24 and said",
      hi.status_code == 200 and hj.get("max_order_raised") == [20.0, 24.0] and max(hj["order_map"]["order"]) >= 24, hi.text[:200])
# The wrong ridge order: an engine-like file whose order 2 dominates, analysed as if order 1 were the strongest
buf2 = io.BytesIO()
sf.write(buf2, (x2 / 4).astype(np.float32), FS, format="WAV", subtype="FLOAT")
u2 = client.post("/api/audio/upload", data={"session_id": sess}, files={"files": ("engine.wav", buf2.getvalue(), "audio/wav")}).json()[0]["audio_id"]
good = client.get(f"/api/audio/{sess}/{u2}/orders", params={"rpm_source": "sound", "ref_order": 2, "rpm_min": 300, "rpm_max": 7000}).json()
check("sound, the right order: no jumps, not at the edge", good["rpm_info"]["jumps"] == 0 and good["rpm_info"]["at_edge"] < 0.1, good["rpm_info"])
bad = client.get(f"/api/audio/{sess}/{u2}/orders", params={"rpm_source": "sound", "ref_order": 1, "rpm_min": 300, "rpm_max": 7000}).json()
check("sound, the wrong order: flagged (jumps or edge)", bad["rpm_info"]["jumps"] > 0 or bad["rpm_info"]["at_edge"] > 0.1, bad["rpm_info"])
bad = client.get(f"/api/audio/{sess}/{aid}/orders", params={"channel": 0, "tacho_channel": 0})
check("tacho channel = analysed channel: 400", bad.status_code == 400 and "tacômetro" in bad.text, bad.text[:200])
bad = client.get(f"/api/audio/{sess}/{aid}/orders", params={"channel": 0})
check("no tacho channel: 400", bad.status_code == 400, bad.text[:200])
bad = client.get(f"/api/audio/{sess}/{aid}/orders", params={"channel": 0, "tacho_channel": 1, "cuts": "1,250"})
check("a cut above order 200 (the ceiling): 400", bad.status_code == 400, bad.text[:200])
bad = client.get(f"/api/audio/{sess}/{aid}/orders", params={"channel": 0, "tacho_channel": 1, "cuts": "1.125", "order_resolution": 0.25})
check("an order between two lines: 400 (it would read the neighbour line)", bad.status_code == 400 and "1.125" in bad.text, bad.text[:200])
ok = client.get(f"/api/audio/{sess}/{aid}/orders", params={"channel": 0, "tacho_channel": 1, "cuts": "1.125", "order_resolution": 0.125})
check("the same order at a finer resolution: 200", ok.status_code == 200, ok.text[:200])
bad = client.get(f"/api/audio/{sess}/{aid}/orders", params={"channel": 0, "tacho_channel": 5})
d2 = client.get(f"/api/audio/{sess}/{aid}/orders", params={"channel": 0, "tacho_channel": 1, "cuts": "4,4.5", "order_resolution": 0.25}).json()
check("orders 4 and 4.5 at resolution 0.25 (2 lines apart) are flagged as close", d2.get("close_cuts") == [[4.0, 4.5]], d2.get("close_cuts"))
d3 = client.get(f"/api/audio/{sess}/{aid}/orders", params={"channel": 0, "tacho_channel": 1, "cuts": "4,4.5"}).json()
check("default resolution 0.125: no warning for orders 4 and 4.5", d3.get("close_cuts") == [] and d3["order_map"]["order_resolution"] == 0.125, d3.get("close_cuts"))
check("a tacho channel that does not exist: 400", bad.status_code == 400, bad.text[:200])
check("limits: orders has a cost and a label", "orders" in limits.COST and "orders" in limits.LABELS)

if "--measure" in sys.argv:
    import time
    from services import order_service
    from services.session_store import get_entry
    for dur in (10.0, 30.0):
        _, _, xx, tt = run_up(duration=dur)
        b2 = io.BytesIO()
        sf.write(b2, np.stack([xx / 4, tt / 2], axis=1).astype(np.float32), FS, format="WAV", subtype="FLOAT")
        u = client.post("/api/audio/upload", data={"session_id": sess}, files={"files": (f"m{dur}.wav", b2.getvalue(), "audio/wav")}).json()
        e = get_entry(sess, u[0]["audio_id"])
        before = limits.rss_mb()
        t0 = time.time()
        order_service.compute_orders(e, {"channel": 0, "tacho_channel": 1})
        print(f"measure {dur:.0f} s: {time.time() - t0:.2f} s, peak growth {limits.peak_rss_mb() - before:.0f} MB")

print("\nFAILS:", fails)
sys.exit(1 if fails else 0)
