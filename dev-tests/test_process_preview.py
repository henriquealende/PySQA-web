"""The before/after preview of the Process tab (#337) is computed in the browser (frontend/src/utils/processPreview.ts): it must be what the
server's processing does. Also the processing history the file list shows. No server (TestClient); needs Node. Run from backend/."""
import json
import os
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "backend"))
from processing.filtering import apply_filter, apply_weighting, filter_sos      # noqa: E402
from processing.windowing import fade_window, get_window                                     # noqa: E402

FS = 48000
fails = []


def check(name, ok, extra=""):
    print(("PASS  " if ok else "FAIL  ") + name + ("" if ok else f"  {extra}"))
    if not ok:
        fails.append(name)


FREQS = [31.5, 60, 100, 180, 400, 500, 707, 1000, 1120, 2000, 4100, 9000, 15000]
GAINS = [float((i * 7) % 31 - 15) for i in range(31)]
FILTERS = [("Low-pass", 500.0, "Butterworth", None), ("High-pass", 100.0, "Linkwitz", None), ("Band-pass", (400.0, 4000.0), "Butterworth", None),
           ("Band-reject", (400.0, 4000.0), "Butterworth", None), ("Harmonic Notch", None, "Butterworth", 60.0)]
designs = []
for kind, cut, method, f0 in FILTERS[:-1]:                # the notch bank is computed in the browser (the server sends no sections for it)
    sos, passes = filter_sos(FS, kind, list(cut) if isinstance(cut, tuple) else cut, 4, method, f0, 30.0)
    designs.append({"sos": sos.tolist(), "passes": passes})
WINDOWS = ["Hanning", "Hamming", "Blackman", "Bartlett", "Kaiser"]

JS = """
const { loadTs } = require(process.argv[1]); const P = loadTs('utils/processPreview.ts')
const i = JSON.parse(require('fs').readFileSync(0, 'utf8'))
console.log(JSON.stringify({ filters: [...i.designs.map((d) => P.sosGainDb(d.sos, d.passes, i.fs, i.freqs)), P.notchGainDb(60, 30, i.fs, i.freqs)], eq: P.eqGainDb(i.gains, i.freqs),
  A: P.weightingDb('A', i.freqs), C: P.weightingDb('C', i.freqs), win: i.windows.map((w) => P.computeWindow(w, 257)),
  fade: P.fadeGain(Array.from({ length: 4800 }, (_, k) => 0.5 + (k + 0.5) / i.fs), [0.5, 0.6], 0.01, 0.025),
  fadeN: [P.fadeSamples(10, 25, i.fs, 4800), P.fadeSamples(60, 60, i.fs, 4800), P.fadeSamples(0, 0, i.fs, 4800), P.fadeSamples(NaN, 1, i.fs, 4800), P.fadeSamples(0, 100, i.fs, 4800)],
  samples: [P.toSamples([0.5, 1.25], i.fs, 2), P.toSamples([-1, 99], i.fs, 2), P.toSamples([1, 1], i.fs, 2), P.toSamples([NaN, 1], i.fs, 2)] }))
"""
run = subprocess.run(["node", "-e", JS, os.path.join(HERE, "ts_load.js")], capture_output=True, text=True, encoding="utf-8",
                     input=json.dumps({"designs": designs, "fs": FS, "freqs": FREQS, "gains": GAINS, "windows": WINDOWS}))
if run.returncode:
    sys.exit(run.stderr)
js = json.loads(run.stdout)

# what the server does to a tone at each frequency, read in the middle of the file
t = np.arange(4 * FS) / FS
mid = slice(FS, 3 * FS)


def measured(fn):
    out = []
    for f in FREQS:
        x = np.sin(2 * np.pi * f * t)
        out.append(20 * np.log10(np.std(fn(x)[mid]) / np.std(x[mid]) + 1e-15))
    return np.array(out)


def close(a, b, tol=0.05):
    """Within tol dB where the gain is above -60 dB; below that both must say 'gone'."""
    a, b = np.array(a), np.array(b)
    heard = b > -60
    return bool(np.all(np.abs(a - b)[heard] < tol) and np.all(a[~heard] < -55)), np.round(a - b, 3).tolist()


for (kind, cut, method, f0), g in zip(FILTERS, js["filters"]):
    ok, d = close(g, measured(lambda x: apply_filter(x, FS, kind, cut, 4, method, None, f0, 30.0)))
    check(f"{kind} {method}: predicted gain = the filtered tone", ok, d)
ok, d = close(js["eq"], measured(lambda x: apply_filter(x, FS, "1/3-Octave band", octave_gains_db=GAINS)))
check("equaliser: predicted gain = the equalised tone", ok, d)
for c in "AC":
    ok, d = close(js[c], measured(lambda x: apply_weighting(x, FS, c)))
    check(f"{c} weighting: predicted gain = the weighted tone", ok, d)
for w, v in zip(WINDOWS, js["win"]):
    check(f"{w} window: the same shape as the server's", np.allclose(v, get_window(w, 257), atol=1e-9))
check("ramps: the same shape as the server's", np.allclose(js["fade"], fade_window(4800, 480, 1200), atol=1e-9))
check("ramps: samples; too long, none or not a number refused", js["fadeN"] == [[480, 1200], None, None, None, [0, 4800]], js["fadeN"])
check("a stretch in seconds: samples, clipped to the file; empty or not a number refused",
      js["samples"] == [[24000, 60000], [0, 96000], None, None], js["samples"])

# the history of a processed file, in the processing answer and in the list after a reload
import io                                       # noqa: E402
import soundfile as sf                          # noqa: E402
from fastapi.testclient import TestClient       # noqa: E402
from main import app                            # noqa: E402

c = TestClient(app)
buf = io.BytesIO()
sf.write(buf, 0.1 * np.random.default_rng(0).standard_normal(FS), FS, format="WAV", subtype="FLOAT")
H = {"Accept-Language": "pt-BR"}
S = "processpreview"
up = c.post("/api/audio/upload", data={"session_id": S}, files=[("files", ("a.wav", buf.getvalue(), "audio/wav"))], headers=H)
if up.status_code != 200:
    sys.exit(f"upload: {up.status_code} {up.text[:300]}")
a = c.get(f"/api/audio/list/{S}").json()[0]
check("an uploaded file has no history", a["history"] == [])
b = c.post("/api/processing/filter", json={"session_id": S, "audio_id": a["audio_id"], "filter_type": "High-pass", "cutoff": 100}, headers=H).json()
d = c.post("/api/processing/window", json={"session_id": S, "audio_id": b["audio_id"], "start_sample": 0, "end_sample": 24000, "window_type": "Hanning"}, headers=H).json()
check("a file made in two steps names both, in order", len(d["history"]) == 2 and "100 Hz" in d["history"][0] and "Hanning" in d["history"][1], d.get("history"))
lst = {f["audio_id"]: f["history"] for f in c.get(f"/api/audio/list/{S}").json()}
check("the list after a reload says the same", lst[d["audio_id"]] == d["history"] and lst[b["audio_id"]] == b["history"])
# ramps (#372): the middle untouched, the ends at zero, both channels alike, errors with the next step
two = 0.5 * np.cos(2 * np.pi * 997 * np.arange(FS) / FS)
buf = io.BytesIO()
sf.write(buf, np.stack([two, -0.5 * two], 1), FS, format="WAV", subtype="FLOAT")
c.post("/api/audio/upload", data={"session_id": S}, files=[("files", ("s.wav", buf.getvalue(), "audio/wav"))], headers=H)
src = [f for f in c.get(f"/api/audio/list/{S}").json() if f["name"] == "s.wav"][0]["audio_id"]
fade = lambda **k: c.post("/api/processing/fade", json={"session_id": S, "audio_id": src, "start_sample": 4800, "end_sample": 28800, "fade_in_ms": 10, "fade_out_ms": 20, **k}, headers=H)
f = fade().json()
y, _ = sf.read(io.BytesIO(c.get(f"/api/audio/{S}/{f['audio_id']}/stream").content))
x = np.stack([two, -0.5 * two], 1)[4800:28800]
check("ramps: only the ends change, by the same gain on both channels",
      y.shape == x.shape and np.allclose(y[480:-960], x[480:-960], atol=1e-6) and np.allclose(y, x * fade_window(24000, 480, 960)[:, None], atol=1e-6)
      and np.max(np.abs(y[[0, -1]])) < 1e-5, y.shape)
check("ramps: the history says both and the stretch", "entrada 10 ms" in f["history"][-1] and "saída 20 ms" in f["history"][-1] and "0,1-0,6 s" in f["history"][-1], f["history"])
bad = [fade(fade_in_ms=300, fade_out_ms=300), fade(fade_in_ms=0, fade_out_ms=0), fade(fade_in_ms=-1), fade(end_sample=99 * FS)]
check("ramps that do not fit, none, negative or a stretch outside the file: 400 that says what to do", all(r.status_code == 400 for r in bad) and "Reduza" in bad[0].json()["detail"], [r.text[:120] for r in bad])
print("\nFAILS:", len(fails), fails)
sys.exit(1 if fails else 0)
