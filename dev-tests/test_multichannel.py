"""Files with more than two channels: the channel the metrics use, the channels the charts show.

Run from the backend folder:  python ../dev-tests/test_multichannel.py      (no server: TestClient, temporary session folder)

A 4-channel file with a different tone in each channel (200, 500, 3000, 6000 Hz). It checks that
  * the spectrum, the spectrogram, the 1/3-octave bands, the envelope and the waveform of channel k show tone k, that a pair of channels
    can be chosen, and that no choice gives the first two (what a stereo file always did);
  * a metric on channel k sees tone k (TNR finds the tone of that channel), results are cached per channel and say which channel they used;
  * a channel that does not exist is a 400 with a message in the language of the request (every endpoint that takes one), and a metric
    in a Batch row says it was skipped;
  * the memory budget counts every channel, and a 4-channel file stays 4-channel after a restart;
  * filter, window, weighting and loudness adjustment keep all four channels, each on its own;
  * playback of a file with more than two channels is the chosen channels as a WAV, and the export metadata names the channel used.
It must end with `FAILS: []`.
"""
import io
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_mch_")
sys.path.insert(0, os.getcwd())

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import main
from services import session_store
from utils import limits
from utils.lang import set_lang
set_lang("en")

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {str(detail)[:220]}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


client = TestClient(main.app, headers={"X-Lang": "en"})
client_pt = TestClient(main.app, headers={"X-Lang": "pt"})
SESSION = "sess-multichannel-1"
FS = 48000
TONES = [200.0, 500.0, 3000.0, 6000.0]
t = np.arange(int(2.0 * FS)) / FS
rng = np.random.default_rng(3)
data4 = np.stack([0.2 * np.sin(2 * np.pi * f * t) for f in TONES], axis=1) + rng.normal(0, 0.001, (len(t), 4))


def wav_bytes(x, subtype="FLOAT"):
    b = io.BytesIO()
    sf.write(b, x, FS, format="WAV", subtype=subtype)
    return b.getvalue()


def upload(name, x, aid):
    return client.post("/api/audio/upload", data={"session_id": SESSION, "audio_ids": aid},
                       files=[("files", (name, wav_bytes(x), "audio/wav"))])


def peak_hz(freqs, db):
    return freqs[int(np.argmax(db))]


def url(aid, what):
    return f"/api/audio/{SESSION}/{aid}/{what}"


STEREO_BYTES = wav_bytes(data4[:, :2])          # libsndfile stamps its PEAK chunk: keep the exact bytes that are uploaded
r = upload("four.wav", data4, "four-audio")
check("upload of a 4-channel file", r.status_code == 200 and r.json()[0]["channels"] == 4, r.text[:150])
mono = upload("mono.wav", data4[:, 0], "mono-audio")
stereo = client.post("/api/audio/upload", data={"session_id": SESSION, "audio_ids": "stereo-audio"}, files=[("files", ("stereo.wav", STEREO_BYTES, "audio/wav"))])

# ── Views ──────────────────────────────────────────────────────────────────────────────────
for k, f in enumerate(TONES):
    sp = client.get(url("four-audio", f"spectrum?channel={k}")).json()
    check(f"spectrum of channel {k} shows {f:.0f} Hz", abs(peak_hz(sp["freqs"], sp["magnitude_db"]) - f) < 12 and "channels" not in sp and sp["channel"] == k and sp["channel_name"] == str(k + 1),
          (peak_hz(sp["freqs"], sp["magnitude_db"]), sp.get("channel_name")))
sp = client.get(url("four-audio", "spectrum")).json()
check("no choice: the first two channels, as for a stereo file", [c["name"] for c in sp["channels"]] == ["1", "2"] and [c["index"] for c in sp["channels"]] == [0, 1])
sp = client.get(url("four-audio", "spectrum?channel=2&channel2=3")).json()
fr = sp["freqs"]
check("a pair (3 and 4) is shown: names, order, and each curve has its own tone",
      [c["name"] for c in sp["channels"]] == ["3", "4"]
      and abs(peak_hz(fr, sp["channels"][0]["magnitude_db"]) - 3000) < 12 and abs(peak_hz(fr, sp["channels"][1]["magnitude_db"]) - 6000) < 20
      and sp["magnitude_db"] == sp["channels"][0]["magnitude_db"])
sp = client.get(url("four-audio", "spectrum?channel=3&channel2=1")).json()
check("a pair in any order (4 and 2)", [c["name"] for c in sp["channels"]] == ["4", "2"] and abs(peak_hz(sp["freqs"], sp["magnitude_db"]) - 6000) < 20)
sp = client.get(url("stereo-audio", "spectrum")).json()
check("a stereo file keeps the names L and R", [c["name"] for c in sp["channels"]] == ["L", "R"])
sp = client.get(url("stereo-audio", "spectrum?channel=1")).json()
check("one channel of a stereo file: only R", "channels" not in sp and sp["channel_name"] == "R" and abs(peak_hz(sp["freqs"], sp["magnitude_db"]) - 500) < 12)
sp = client.get(url("mono-audio", "spectrum")).json()
check("a mono file has no channel names", "channels" not in sp and "channel" not in sp)

wf = client.get(url("four-audio", "waveform?channel=1&channel2=2")).json()
from services import audio_service as svc
e = session_store.get_entry(SESSION, "four-audio")
expected = {k: np.round(svc._minmax_envelope(e.data[:, k], FS, 8000)[1], 6).tolist() for k in (1, 2)}      # what the plot reduction gives for each channel
check("waveform: the pair is channels 2 and 3, each with its own samples",
      [c["name"] for c in wf["channels"]] == ["2", "3"] and wf["channels"][0]["amplitude"] == expected[1] and wf["channels"][1]["amplitude"] == expected[2]
      and wf["amplitude"] == expected[1] and wf["channel_name"] == "2")
oc = client.get(url("four-audio", "octave?channel=3")).json()
bands = np.array(oc["centres_hz"]); lv = np.array([x if x is not None else -999 for x in oc["levels_db"]])
check("1/3 octave of channel 4 peaks at 6 kHz", abs(bands[int(np.argmax(lv))] - 6300) < 1000 and "channels" not in oc, bands[int(np.argmax(lv))])
ev = client.get(url("four-audio", "envelope?channel=2&channel2=3")).json()
check("envelope of channels 3 and 4", [c["name"] for c in ev["channels"]] == ["3", "4"])
sg = client.get(url("four-audio", "spectrogram?channel=3")).json()
f_sg = np.array(sg["f"]); mean_row = np.array(sg["power_db"]).mean(axis=1)
check("spectrogram of channel 4 peaks at 6 kHz", abs(f_sg[int(np.argmax(mean_row))] - 6000) < 150 and sg["channel_name"] == "4", f_sg[int(np.argmax(mean_row))])

# ── Metrics on a chosen channel ─────────────────────────────────────────────────────────────
res = {}
for k in range(4):
    m = client.post(url("four-audio", "metrics"), json={"metric_key": "tnr_ecma", "channel": k}).json()
    res[k] = m
    tone_hz = min(m["x_axis"], key=lambda x: abs(x - TONES[k])) if m.get("x_axis") else None
    check(f"TNR on channel {k} finds the tone of that channel", "error" not in m and tone_hz is not None and abs(tone_hz - TONES[k]) < 0.1 * TONES[k] and m["channel"] == k and m["channel_name"] == str(k + 1),
          (m.get("error"), tone_hz, m.get("channel")))
check("results of different channels are different", len({tuple(res[k]["x_axis"]) for k in range(4)}) > 1)
e = session_store.get_entry(SESSION, "four-audio")
keys = sorted(x for x in e._cache if x.startswith("metric_tnr_ecma"))
check("the cache keeps one result per channel (keys differ by channel)", len(keys) == 4 and len(set(keys)) == 4 and any(x.endswith("_ch3") for x in keys), keys)
check("channel 0 keeps the key of older sessions (no suffix)", any(x.endswith("_raw") for x in keys), keys)
m0 = client.post(url("four-audio", "metrics"), json={"metric_key": "tnr_ecma"}).json()
check("default channel is 0", m0["channel"] == 0 and m0["x_axis"] == res[0]["x_axis"])
ml = [client.post(url("four-audio", "metrics"), json={"metric_key": "loudness_zwk", "channel": k}).json().get("global") for k in (0, 1)]
check("loudness differs between channels of different content", ml[0] is not None and ml[1] is not None and ml[0] != ml[1], ml)
m1 = client.post(url("mono-audio", "metrics"), json={"metric_key": "tnr_ecma"}).json()
check("a mono result carries no channel", "channel" not in m1)

# ── Invalid channel: 400, translated ─────────────────────────────────────────────────────────
bad = [
    ("metrics", "post", {"metric_key": "tnr_ecma", "channel": 4}),
    ("spectrum?channel=4", "get", None), ("spectrum?channel=0&channel2=9", "get", None), ("waveform?channel=5", "get", None),
    ("octave?channel=4", "get", None), ("envelope?channel=4", "get", None), ("spectrogram?channel=4", "get", None),
    ("calibrator", "post", {"channel": 9}), ("stream?channel=7", "get", None),
]
for what, verb, body in bad:
    for cl, lang in ((client, "en"), (client_pt, "pt")):
        r = cl.post(url("four-audio", what), json=body) if verb == "post" else cl.get(url("four-audio", what))
        d = r.json().get("detail", "") if r.headers.get("content-type", "").startswith("application/json") else ""
        ok = r.status_code == 400 and (("does not exist" in d) if lang == "en" else ("não existe" in d))
        check(f"invalid channel on {what.split('?')[0]} -> 400 in {lang}", ok, (r.status_code, d))
r = client.post(url("mono-audio", "metrics"), json={"metric_key": "tnr_ecma", "channel": 1})
check("a mono file has only channel 0", r.status_code == 400)
r = client.get(url("four-audio", "spectrum?channel=-1"))
check("a negative channel is refused", r.status_code in (400, 422))
b = client.post(f"/api/audio/{SESSION}/batch", json={"audio_ids": ["four-audio", "mono-audio"], "metric_keys": ["tnr_ecma"], "channels": {"four-audio": 9}}).json()
row = {x["audio_id"]: x for x in b["rows"]}
check("batch: a bad channel skips that file with the reason, the others run", row["four-audio"]["tnr_ecma"] is None and any(s["metric"] == "channel" and "does not exist" in s["reason"] for s in b["skipped"]) and row["mono-audio"]["tnr_ecma"] is not None, b["skipped"])
b = client.post(f"/api/audio/{SESSION}/batch", json={"audio_ids": ["four-audio"], "metric_keys": ["tnr_ecma"], "channels": {"four-audio": 2}}).json()
check("batch: the channel of each file is used and reported", b["rows"][0]["channel"] == 2 and b["rows"][0]["channel_name"] == "3" and b["rows"][0]["tnr_ecma"] is not None)

# ── Memory counts every channel ─────────────────────────────────────────────────────────────
mb = e.data.nbytes / 1048576
check("an entry's memory is that of all four channels (float32, issue #41)", abs(mb - len(t) * 4 * 4 / 1048576) < 1e-9, mb)
old = limits.MAX_AUDIO_RAM_MB
limits.MAX_AUDIO_RAM_MB = session_store.audio_ram_mb() + 0.5     # 0.5 MB free: 2 s of mono at 48 kHz is 0.37 MB (float32), 4 channels 1.5 MB
try:
    r4 = client.post("/api/audio/upload", data={"session_id": "sess-multichannel-2", "audio_ids": "big4-audio"},
                     files=[("files", ("big4.wav", wav_bytes(data4), "audio/wav"))])
    r1 = client.post("/api/audio/upload", data={"session_id": "sess-multichannel-3", "audio_ids": "big1-audio"},
                     files=[("files", ("big1.wav", wav_bytes(data4[:, 0]), "audio/wav"))])
    check("the budget refuses the 4-channel file (1.5 MB) and takes the mono one (0.37 MB)", r4.status_code == 413 and r1.status_code == 200, (r4.status_code, r1.status_code))
finally:
    limits.MAX_AUDIO_RAM_MB = old

# ── Processing keeps every channel ───────────────────────────────────────────────────────────
def rms(x):
    x = x[FS // 2: -FS // 2]
    return float(np.sqrt(np.mean(x ** 2)))


def process(path, body):
    r = client.post("/api/processing/" + path, json={"session_id": SESSION, "audio_id": "four-audio", **body})
    assert r.status_code == 200, r.text
    out = session_store.get_entry(SESSION, r.json()["audio_id"])
    return r.json(), out


meta, out = process("filter", {"filter_type": "Low-pass", "cutoff": 1000.0})
check("low-pass on 4 channels: 4 channels out", meta["channels"] == 4 and out.data.shape == e.data.shape)
check("low-pass: 200 and 500 Hz kept, 3000 and 6000 Hz removed, each on its own channel",
      all(rms(out.data[:, k]) > 0.9 * rms(e.data[:, k]) for k in (0, 1)) and all(rms(out.data[:, k]) < 0.02 * rms(e.data[:, k]) for k in (2, 3)),
      [round(rms(out.data[:, k]) / rms(e.data[:, k]), 3) for k in range(4)])
meta, out = process("filter", {"filter_type": "Band-pass", "cutoff": [2000.0, 8000.0]})
check("band-pass: the high channels kept, the low ones removed", all(rms(out.data[:, k]) < 0.02 * rms(e.data[:, k]) for k in (0, 1)) and all(rms(out.data[:, k]) > 0.9 * rms(e.data[:, k]) for k in (2, 3)))
meta, out = process("window", {"start_sample": 0, "end_sample": len(t), "window_type": "Hanning"})
check("window: all channels, same window", meta["channels"] == 4 and out.data.shape[1] == 4 and all(abs(rms(out.data[:, k]) / rms(e.data[:, k]) - rms(out.data[:, 0]) / rms(e.data[:, 0])) < 0.02 for k in range(4)))
meta, out = process("weighting", {"curve": "A"})
check("A-weighting: 4 channels, 200 Hz weakened, 3000 Hz not", meta["channels"] == 4 and rms(out.data[:, 0]) < 0.5 * rms(e.data[:, 0]) and rms(out.data[:, 2]) > 0.8 * rms(e.data[:, 2]))
meta, out = process("loudness_adj", {"reference_audio_id": "stereo-audio"})
check("loudness adjustment: 4 channels, one gain for all (the level differences between channels stay)",
      meta["channels"] == 4 and abs((rms(out.data[:, 2]) / rms(out.data[:, 0])) - (rms(e.data[:, 2]) / rms(e.data[:, 0]))) < 0.02)
check("a processed 4-channel file can be viewed channel by channel", abs(peak_hz(*(lambda s: (s["freqs"], s["magnitude_db"]))(client.get(url(meta["audio_id"], "spectrum?channel=3")).json())) - 6000) < 20)

# ── Playback and export ───────────────────────────────────────────────────────────────────────
s = client.get(url("four-audio", "stream"))
a, sr = sf.read(io.BytesIO(s.content), dtype="float64", always_2d=True)
check("stream of a 4-channel file: the first two channels as WAV", s.headers["content-type"] == "audio/wav" and a.shape[1] == 2 and np.allclose(a, e.data[:, :2]))
s = client.get(url("four-audio", "stream?channel=3"))
a, _ = sf.read(io.BytesIO(s.content), dtype="float64", always_2d=True)
check("stream with channel=3: that channel alone", a.shape[1] == 1 and np.allclose(a[:, 0], e.data[:, 3]))
s = client.get(url("four-audio", "stream?channel=1&channel2=2"))
a, _ = sf.read(io.BytesIO(s.content), dtype="float64", always_2d=True)
check("stream with a pair: channels 2 and 3", a.shape[1] == 2 and np.allclose(a, e.data[:, 1:3]))
s = client.get(url("stereo-audio", "stream"))
check("a stereo file is streamed as stored", s.content == STEREO_BYTES)

r = client.post("/api/export/metadata", json={"session_id": SESSION, "audio_ids": ["four-audio"], "metric_key": "tnr_ecma", "channels": {"four-audio": [2]}})
rows = dict((a, b) for a, b in r.json()["rows"])
check("export metadata names the channel used", rows.get("Channel used") == "3 (of 4)" and rows.get("Channels") == "4", rows)
r = client.post("/api/export/metadata", json={"session_id": SESSION, "audio_ids": ["four-audio"], "channels": {"four-audio": [0, 3]}})
check("export metadata: a pair", dict((a, b) for a, b in r.json()["rows"]).get("Channel used") == "1, 4 (of 4)")
r = client.post("/api/export/metadata", json={"session_id": SESSION, "audio_ids": ["stereo-audio"], "channels": {"stereo-audio": [1]}})
check("export metadata: stereo says R", dict((a, b) for a, b in r.json()["rows"]).get("Channel used") == "R (of 2)")
r = client.post("/api/export/metadata", json={"session_id": SESSION, "audio_ids": ["mono-audio"], "channels": {"mono-audio": [0]}})
check("export metadata: a mono file has no channel row", "Channel used" not in dict((a, b) for a, b in r.json()["rows"]))

# ── Restart ───────────────────────────────────────────────────────────────────────────────────
session_store.persist_session(SESSION)
session_store._sessions.clear()
session_store.load_all_sessions()
after = session_store.get_entry(SESSION, "four-audio")
check("after a restart the file still has four channels and its cached channel results", after is not None and after.data.shape[1] == 4 and after.channels == 4 and any(k.endswith("_ch3") for k in after._cache))
sp = client.get(url("four-audio", "spectrum?channel=2")).json()
check("after a restart channel 3 still shows 3000 Hz", abs(peak_hz(sp["freqs"], sp["magnitude_db"]) - 3000) < 12)

print("FAILS:", FAILS)
sys.exit(1 if FAILS else 0)
