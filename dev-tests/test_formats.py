"""Audio formats of the upload: WAV (every sample type), FLAC and AIFF, read by one reader (utils/audio_io.py, libsndfile).

Run from the backend folder:  python ../dev-tests/test_formats.py      (no server: TestClient, temporary session folder)

It checks that
  * the new reader gives exactly (bit for bit) the numbers of the previous one (scipy.io.wavfile + normalise_samples) for 8/16/24/32-bit
    integer and 32/64-bit float WAV files, including the extreme sample values;
  * FLAC of 16 and 24 bits decodes to the same samples as the WAV of the same samples, is stored as it came (and streamed as audio/flac);
  * AIFF is accepted and rewritten as float WAV (a browser may not play AIFF); MP3 and Ogg are refused, also when renamed to .wav;
  * the limits are checked from the header (a file that is too long is refused before decoding), whatever the format;
  * a session with a FLAC survives a restart (load_all_sessions) and the browser's re-upload of the stored original is accepted;
  * a WAV that libsndfile refuses but scipy reads (64-bit integer PCM) still loads;
  * processing a FLAC (filter) gives a WAV.
It must end with `FAILS: []`.
"""
import io
import os
import struct
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_fmt_")
sys.path.insert(0, os.getcwd())

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient
from scipy.io import wavfile

import main
from services import session_store
from utils import audio_io
from utils.lang import set_lang
from utils.samples import normalise_samples
set_lang("en")

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {str(detail)[:200]}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


client = TestClient(main.app, headers={"X-Lang": "en"})
SESSION = "sess-formats-0001"
FS = 48000
rng = np.random.default_rng(7)


def encode(samples, fmt, subtype):
    b = io.BytesIO()
    sf.write(b, samples, FS, format=fmt, subtype=subtype)
    return b.getvalue()


def upload(name, data, aid=None):
    form = {"session_id": SESSION}
    if aid:
        form["audio_ids"] = aid
    return client.post("/api/audio/upload", data=form, files=[("files", (name, data, "application/octet-stream"))])


# ── 1. Bit-exact against the previous reader ─────────────────────────────────────────────
INT_RANGE = {"PCM_16": (np.int16, 16), "PCM_32": (np.int32, 32)}
exact_all = True
for subtype in ("PCM_U8", "PCM_16", "PCM_24", "PCM_32", "FLOAT", "DOUBLE"):
    base = np.clip(rng.normal(0, 0.4, (4000, 2)), -1, 1)
    if subtype in ("PCM_16", "PCM_32"):                                   # the extreme integers, written as integers
        dt, bits = INT_RANGE[subtype]
        lo, hi = np.iinfo(dt).min, np.iinfo(dt).max
        ints = (base * hi).astype(dt)
        ints[0, 0], ints[1, 0], ints[2, 0], ints[3, 0] = lo, hi, 0, -1
        raw = io.BytesIO()
        sf.write(raw, ints, FS, format="WAV", subtype=subtype)
        raw = raw.getvalue()
    else:
        base[0, 0], base[1, 0] = -1.0, 0.999
        raw = encode(base, "WAV", subtype)
    sr_old, old_raw = wavfile.read(io.BytesIO(raw))
    old = normalise_samples(old_raw)
    new, sr_new = audio_io.read_audio(io.BytesIO(raw))
    same = sr_old == sr_new and old.shape == new.shape and old.dtype == new.dtype == np.float64 and np.array_equal(old, new)
    exact_all &= same
    check(f"WAV {subtype}: identical to the previous reader (bit for bit)", same, np.abs(old - new).max())
mono, _ = audio_io.read_audio(io.BytesIO(encode(base[:, 0], "WAV", "PCM_16")))
check("mono WAV: 1-D array", mono.ndim == 1)

# ── 2. FLAC equals the WAV of the same samples ───────────────────────────────────────────
t = np.arange(FS) / FS
for bits, subtype, div in ((16, "PCM_16", 32768.0), (24, "PCM_24", 8388608.0)):
    sig = np.stack([0.5 * np.sin(2 * np.pi * 440 * t), 0.25 * np.sin(2 * np.pi * 1500 * t)], axis=1) + rng.normal(0, 0.02, (FS, 2))
    ints = np.round(sig * (div - 1)).astype(np.int32)                  # integers of `bits` bits
    stored = ints.astype(np.int16) if bits == 16 else (ints << 8)      # soundfile reads int16 as 16-bit and int32 as 32-bit, left-justified
    wav = encode(stored, "WAV", subtype)
    flac = encode(stored, "FLAC", subtype)
    w, _ = audio_io.read_audio(io.BytesIO(wav))
    f, _ = audio_io.read_audio(io.BytesIO(flac))
    check(f"FLAC {bits}-bit decodes to the samples of the WAV", np.array_equal(w, f))
    check(f"FLAC {bits}-bit full scale is 1.0 (integer / {int(div)})", np.array_equal(f, ints / div), np.abs(f - ints / div).max())

    r = upload(f"tone{bits}.flac", flac, f"flac{bits}-audio")
    check(f"upload FLAC {bits}-bit: 200 and metadata", r.status_code == 200 and r.json()[0]["channels"] == 2 and abs(r.json()[0]["duration_s"] - 1.0) < 1e-9, r.text[:150])
    e = session_store.get_entry(SESSION, f"flac{bits}-audio")
    check(f"FLAC {bits}-bit: the entry holds the same float samples as the WAV", e is not None and np.array_equal(e.data, w))
    check(f"FLAC {bits}-bit: the original bytes are kept on disk", e is not None and e.raw_path.suffix == ".flac" and e.raw_path.read_bytes() == flac)
    s = client.get(f"/api/audio/{SESSION}/flac{bits}-audio/stream")
    check(f"FLAC {bits}-bit: streamed as audio/flac, same bytes", s.status_code == 200 and s.headers["content-type"].startswith("audio/flac") and s.content == flac, s.headers.get("content-type"))
    ra = upload(f"tone{bits}.wav", wav, f"wav{bits}-audio")
    wa = client.get(f"/api/audio/{SESSION}/flac{bits}-audio/waveform").json()
    wb = client.get(f"/api/audio/{SESSION}/wav{bits}-audio/waveform").json()
    check(f"FLAC {bits}-bit and WAV give the same waveform and statistics", wa["amplitude"] == wb["amplitude"] and wa["stats"] == wb["stats"] and wa["peak"] == wb["peak"])
    sa = client.get(f"/api/audio/{SESSION}/flac{bits}-audio/spectrum").json()
    sb = client.get(f"/api/audio/{SESSION}/wav{bits}-audio/spectrum").json()
    check(f"FLAC {bits}-bit and WAV give the same spectrum", sa["magnitude_db"] == sb["magnitude_db"])
    ma = client.post(f"/api/audio/{SESSION}/flac{bits}-audio/metrics", json={"metric_key": "sharpness_din"}).json()
    mb = client.post(f"/api/audio/{SESSION}/wav{bits}-audio/metrics", json={"metric_key": "sharpness_din"}).json()
    check(f"FLAC {bits}-bit and WAV give the same metric", ma.get("global") == mb.get("global") and ma.get("global") is not None, (ma.get("global"), mb.get("global")))

# ── 3. AIFF accepted (rewritten as float WAV); lossy and unknown content refused ─────────────────
aiff_ints = np.round(sig * 32767).astype(np.int16)
aiff = encode(aiff_ints, "AIFF", "PCM_16")
r = upload("tone.aiff", aiff, "aiff-audio")
e = session_store.get_entry(SESSION, "aiff-audio")
check("AIFF accepted", r.status_code == 200, r.text[:150])
dl = client.get(f"/api/export/wav/{SESSION}/aiff-audio")
check("AIFF: the download is named .wav (it is a WAV)", dl.status_code == 200 and 'filename="tone.wav"' in dl.headers.get("content-disposition", ""), dl.headers.get("content-disposition"))
dl = client.get(f"/api/export/wav/{SESSION}/flac16-audio")
check("FLAC: the download keeps the name and the bytes", dl.status_code == 200 and 'filename="tone16.flac"' in dl.headers.get("content-disposition", "") and dl.headers["content-type"].startswith("audio/flac"), dl.headers.get("content-disposition"))
check("AIFF: kept as float WAV (browsers may not play AIFF)", e is not None and e.raw_path.suffix == ".wav" and sf.info(str(e.raw_path)).subtype == "FLOAT")
ref, _ = audio_io.read_audio(io.BytesIO(aiff))
check("AIFF: float WAV copy holds every sample", e is not None and np.array_equal(sf.read(str(e.raw_path), dtype="float64")[0], ref))
check("AIFF 16-bit: samples are the integers / 32768", np.array_equal(e.data, aiff_ints / 32768.0))

mp3_like = encode(0.1 * rng.normal(size=(FS, 1)), "MP3", "MPEG_LAYER_III") if "MP3" in sf.available_formats() else None
if mp3_like:
    r = upload("renamed_mp3.wav", mp3_like)
    check("MP3 renamed to .wav is refused (the content decides)", r.status_code == 400 and "lossless" in r.json()["detail"], r.text[:150])
for name in ("song.mp3", "voice.ogg", "notes.txt"):
    r = upload(name, b"\x00" * 100)
    check(f"{name} refused with 400 and a message", r.status_code == 400 and "not accepted" in r.json()["detail"], r.text[:120])
try:
    ogg = encode(0.1 * rng.normal(size=(FS, 1)), "OGG", "VORBIS")
    r = upload("renamed.wav", ogg)
    check("Ogg Vorbis renamed to .wav is refused (the content decides)", r.status_code == 400 and "lossless" in r.json()["detail"], r.text[:150])
except Exception as exc:                                                    # libsndfile without Vorbis support
    print("SKIP Ogg renamed:", exc)
r = upload("broken.flac", b"fLaC" + b"\x00" * 60)
check("a damaged FLAC gives a readable 400, not a 500", r.status_code == 400, r.text[:150])

# ── 4. Limits are checked from the header, for every format ─────────────────────────────────
from utils import limits
old_max = limits.MAX_AUDIO_SECONDS
limits.MAX_AUDIO_SECONDS = 0.5
try:
    calls = []
    real = audio_io.read_audio
    audio_io.read_audio = lambda *a, **k: calls.append(1) or real(*a, **k)
    r = upload("long.flac", flac, "long-flac")
    check("too long FLAC: 413 before any decoding", r.status_code == 413 and not calls, (r.status_code, len(calls)))
    r = upload("long.wav", wav, "long-wav")
    check("too long WAV: 413 before any decoding", r.status_code == 413 and not calls, (r.status_code, len(calls)))
finally:
    audio_io.read_audio = real
    limits.MAX_AUDIO_SECONDS = old_max

# ── 5. Restart and restore ──────────────────────────────────────────────────────────────────
before = session_store.get_entry(SESSION, "flac24-audio")
session_store.persist_session(SESSION)
session_store._sessions.clear()
session_store.load_all_sessions()                                            # what the server does when it starts
after = session_store.get_entry(SESSION, "flac24-audio")
check("restart: the FLAC entry is loaded again from disk", after is not None and np.array_equal(after.data, before.data) and after.raw_path.suffix == ".flac")
check("restart: the WAV entry is loaded again", session_store.get_entry(SESSION, "wav16-audio") is not None)
# The browser keeps the original file and re-uploads it under the same id when the server has forgotten the session
session_store._sessions.clear()
stored = before.raw_path.read_bytes()
r = upload("tone24.flac", stored, "flac24-audio")
again = session_store.get_entry(SESSION, "flac24-audio")
check("restore: the re-uploaded FLAC original is accepted under the same id", r.status_code == 200 and again is not None and np.array_equal(again.data, before.data))

# ── 6. A WAV only scipy reads still loads ─────────────────────────────────────────────────
n = 4800                     # 0.1 s at 48 kHz: the upload refuses files under 50 ms (#292)
pcm64 = (np.sin(2 * np.pi * 300 * np.arange(n) / FS) * 2 ** 62).astype("<i8")
fmt = struct.pack("<HHIIHH", 1, 1, FS, FS * 8, 8, 64)
body = b"WAVE" + b"fmt " + struct.pack("<I", len(fmt)) + fmt + b"data" + struct.pack("<I", pcm64.nbytes) + pcm64.tobytes()
wav64 = b"RIFF" + struct.pack("<I", len(body)) + body
try:
    sf.info(io.BytesIO(wav64)); lib_reads = True
except Exception:
    lib_reads = False
r = upload("int64.wav", wav64, "int64-audio")
e = session_store.get_entry(SESSION, "int64-audio")
check(f"64-bit PCM WAV (libsndfile {'reads it' if lib_reads else 'refuses it: scipy fallback'}) loads and is scaled to 1.0", r.status_code == 200 and e is not None and abs(float(np.max(np.abs(e.data))) - 0.5) < 0.01,
      (r.status_code, None if e is None else float(np.max(np.abs(e.data)))))

# ── 7. Processing a FLAC gives a WAV ──────────────────────────────────────────────────────
r = client.post("/api/processing/filter", json={"session_id": SESSION, "audio_id": "flac24-audio", "filter_type": "Low-pass", "cutoff": 1000.0})
check("filter on a FLAC: result is a float WAV", r.status_code == 200 and r.json()["name"].endswith(".wav") and r.json()["channels"] == 2, r.text[:150])
e = session_store.get_entry(SESSION, r.json()["audio_id"])
check("filter on a FLAC: the file on disk is a WAV", e.raw_path.suffix == ".wav")

print("FAILS:", FAILS)
sys.exit(1 if FAILS else 0)
