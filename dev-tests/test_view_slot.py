"""Chart calculations hold the compute slot and identical concurrent requests share one result.

Run from the backend folder:  python ../dev-tests/test_view_slot.py      (no server: TestClient, temporary session folder)

Why: on 2026-12-15 the Render service was killed for memory (2 GB) while four identical 1/3-octave requests, an
order map and an envelope of a 72 s stereo file ran at the same time: views did not take the compute slot that
metrics take, and repeated requests each computed again. Checked here: utils/single_flight (one computation per
key, the others get its result or compute in turn when it was cancelled, a waiting request can leave), and that the
octave, envelope, spectrogram and order endpoints run inside limits.heavy_slot with their kind.
"""
import io
import os
import sys
import tempfile
import threading
import time
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_view_")
sys.path.insert(0, os.getcwd())

import contextlib

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import main
from utils import limits, single_flight
from utils.lang import set_lang
set_lang("en")

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


# ── single_flight ──────────────────────────────────────────────────────────────
calls = []
gate = threading.Event()


def slow():
    calls.append(1)
    gate.wait(5)
    return {"value": len(calls)}


out = [None] * 4
threads = [threading.Thread(target=lambda i=i: out.__setitem__(i, single_flight.run("k", slow))) for i in range(4)]
for t in threads:
    t.start()
time.sleep(0.3)
check("four identical calls: one computation in flight", single_flight.in_flight() == 1 and len(calls) == 1, (single_flight.in_flight(), len(calls)))
gate.set()
for t in threads:
    t.join(5)
check("all four get the same result", all(o is out[0] for o in out) and out[0] == {"value": 1}, out)
check("nothing left in flight", single_flight.in_flight() == 0)

calls.clear(); gate.clear()
a = threading.Thread(target=lambda: single_flight.run("a", slow)); b = threading.Thread(target=lambda: single_flight.run("b", slow))
a.start(); b.start(); time.sleep(0.2); gate.set(); a.join(5); b.join(5)
check("different keys compute separately", len(calls) == 2)

# the first caller's browser leaves: the waiting one computes in its turn
started = threading.Event()


def cancelled_leader():
    started.set()
    time.sleep(0.3)
    raise limits.RequestCancelled()


res = {}
lead = threading.Thread(target=lambda: res.setdefault("lead", _try(lambda: single_flight.run("c", cancelled_leader))))


def _try(f):
    try:
        return f()
    except Exception as exc:
        return type(exc).__name__


lead.start(); started.wait(2)
res["follow"] = single_flight.run("c", lambda: "computed")
lead.join(5)
check("cancelled first call: the waiting one computes", res == {"lead": "RequestCancelled", "follow": "computed"}, res)

# an error of the computation reaches every waiting caller
gate.clear()


def boom():
    gate.wait(5)
    raise ValueError("bad")


errs = []
ts = [threading.Thread(target=lambda: errs.append(_try(lambda: single_flight.run("e", boom)))) for _ in range(3)]
for t in ts:
    t.start()
time.sleep(0.2); gate.set()
for t in ts:
    t.join(5)
check("an error reaches every caller", errs == ["ValueError"] * 3, errs)

# a waiting request whose browser left stops waiting
gate.clear()
holder = threading.Thread(target=lambda: single_flight.run("w", slow)); holder.start(); time.sleep(0.1)
t0 = time.monotonic()
r = _try(lambda: single_flight.run("w", lambda: "x", cancelled=lambda: True))
check("a waiting request can leave", r == "RequestCancelled" and time.monotonic() - t0 < 2, r)
gate.set(); holder.join(5)

# ── endpoints take the slot ────────────────────────────────────────────────────
kinds = []
real_slot = limits.heavy_slot


@contextlib.contextmanager
def spy(cancelled=None, job="", kind=""):
    kinds.append(kind)
    with real_slot(cancelled, job, kind):
        yield


limits.heavy_slot = spy
client = TestClient(main.app)
sr = 48000
t = np.arange(int(sr * 3)) / sr
sig = np.stack([0.1 * np.sin(2 * np.pi * 1000 * t), 0.05 * np.sin(2 * np.pi * 500 * t)], axis=1).astype(np.float32)
buf = io.BytesIO(); sf.write(buf, sig, sr, format="WAV", subtype="FLOAT")
sess = "viewslot000001"
up = client.post("/api/audio/upload", data={"session_id": sess}, files=[("files", ("two.wav", buf.getvalue(), "audio/wav"))])
check("upload", up.status_code == 200, up.text[:100])
aid = up.json()[0]["audio_id"]
for path, kind in [("octave?weighting=Z&channel=0&channel2=1", "octave"), ("envelope?channel=0&channel2=1", "envelope"),
                   ("spectrogram?channel=0", "spectrogram"),
                   ("orders?rpm_source=tacho&tacho_channel=1&channel=0", "orders")]:
    kinds.clear()
    r = client.get(f"/api/audio/{sess}/{aid}/{path}")
    ok = r.status_code == 200 or (kind == "orders" and r.status_code == 400)   # a sine is not a tachometer: a readable 400 is fine
    check(f"{kind}: answered ({r.status_code}) inside the compute slot", ok and kinds == [kind], (r.status_code, kinds, r.text[:120]))
r1 = client.get(f"/api/audio/{sess}/{aid}/octave?weighting=Z&channel=0&channel2=1").json()
r2 = client.get(f"/api/audio/{sess}/{aid}/octave?weighting=A&channel=0&channel2=1").json()
check("other parameters are another calculation", r1["levels_db"] != r2["levels_db"])
limits.heavy_slot = real_slot

print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
