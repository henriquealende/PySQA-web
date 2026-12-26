"""Audio Preparation with known answers: the findings of the independent review of December 2026 (#349-#354).

Run from the backend folder:  python ../dev-tests/test_aural_truth.py     (no server)

Every case is built from impulses and noise whose right answer follows from the definition. A review finding becomes a case here.
"""
import os
import sys

sys.path.insert(0, os.getcwd())

import numpy as np
from scipy.signal import firwin

from auralization import chain as C
from auralization import hrtf as H
from auralization import level as L
from auralization import rir as R
from auralization import rir_synth
from auralization.sofa_io import HrtfSet
from utils.lang import set_lang

set_lang("en")
FS = 48000
FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


def db(x):
    return 10 * np.log10(x)


def sofa(scale=1.0, fs=FS, lead=0, step=15, elevations=(-30.0, 0.0, 30.0)):
    """The head model written as a measured set, so the right answer is the one of the model."""
    az = np.arange(-180, 180, step, dtype=float)
    el = np.repeat(elevations, len(az))
    az = np.tile(az, len(elevations))
    ir = np.stack([H.spherical_head_hrir(a, e, fs) for a, e in zip(az, el)])
    ir = np.concatenate([np.zeros((*ir.shape[:2], lead)), ir], axis=2) * scale
    return HrtfSet(name="s", fs=float(fs), ir=ir.astype(np.float32), azimuth=az, elevation=el, radius_m=1.0)


def filters(room, hset=None, az=0.0, fs=FS, kind="rir", dist=1.0, gain=0.0):
    """The two ear filters of a chain: its answer to a unit impulse."""
    x = np.zeros(fs // 2)
    x[0] = 1
    ch = C.Chain(hrtf=C.HrtfStep(enabled=kind != "brir", azimuth=az, distance_m=dist), environment=C.EnvironmentStep(type=kind, asset="r", reverb_gain_db=gain))
    return C.render(x, fs, ch, lambda a: hset or H.sphere_set(fs), lambda a: room).data


def drr(y, split):
    return db(np.sum(y[:split] ** 2) / np.sum(y[split:] ** 2))


rng = np.random.default_rng(4)
n = np.arange(FS // 2)
tail = rng.standard_normal(len(n)) * np.exp(-6.9 * n / (0.4 * FS))
tail[: int(0.02 * FS)] = 0                         # a gap, so that the direct sound and the rest are told apart without doubt
tail /= np.sqrt(np.sum(tail ** 2))
imp = np.zeros(len(n))
imp[0] = 1
SPLIT = int(0.0025 * FS) + 900                     # inside the gap for every lead used here

# ── #349: the reverberation of a room does not depend on the scale of the SOFA file ──
room = R.from_array("r", imp + tail, FS)
model = drr(filters(room), SPLIT)
got = {s: drr(filters(room, sofa(s)), SPLIT) for s in (0.03, 0.1, 0.3, 1.0, 3.0)}
check("direct-to-reverberant ratio: the same for a SOFA scaled by 0.03 to 3 (#349; went from -43 to -3 dB)", max(got.values()) - min(got.values()) < 0.01, {k: round(v, 2) for k, v in got.items()})
whole = drr(filters(room, sofa(elevations=(-75.0, -45.0, -15.0, 15.0, 45.0, 75.0))), SPLIT)
check("and equal to the head model it was made from, for a set all around the head (the model's own reverberation is flat within 0.25 dB)", abs(whole - model) < 0.3, (round(float(whole), 2), round(float(model), 2)))
check("a set with only +-30 degrees of elevation: within 0.7 dB", abs(got[1.0] - model) < 0.7, (round(got[1.0], 2), round(model, 2)))
check("a source in front: the ratio of the room itself (0 dB), within the head's own effect", abs(model) < 2.5, round(model, 2))
check("scale of a set against the model", abs(H.free_field_gain(sofa(0.1)) - 0.1) < 1e-4 and H.free_field_gain(H.sphere_set(FS)) == 1.0, H.free_field_gain(sofa(0.1)))
one = HrtfSet("one", FS, (H.spherical_head_hrir(90, 0, FS)[None] * 2).astype(np.float32), np.array([90.0]), np.zeros(1), 1.0)
check("a set of one direction is compared with the model at that direction", abs(H.free_field_gain(one) - 2.0) < 1e-4, H.free_field_gain(one))
base, loud = filters(room, sofa(0.1)), filters(room, sofa(0.1), gain=10.0)
check("the reverberation control still moves it by its dB", abs(drr(base, SPLIT) - drr(loud, SPLIT) - 10) < 0.05, round(drr(base, SPLIT) - drr(loud, SPLIT), 2))

# ── a measured response: the loudspeaker has a band, some silence before the sound, or a strong reflection ──
def inband(y, split, fs=FS):
    """The ratio at 500-1500 Hz, where every response below has its full level."""
    f = np.fft.rfftfreq(1 << 16, 1 / fs)
    b = (f > 500) & (f < 1500)
    return db(np.sum(np.abs(np.fft.rfft(y[:split], 1 << 16, axis=0)[b]) ** 2) / np.sum(np.abs(np.fft.rfft(y[split:], 1 << 16, axis=0)[b]) ** 2))


full = inband(filters(room), SPLIT)
for cut in (10000, 5000, 2500):
    h = firwin(129, cut, fs=FS)
    limited = R.from_array("l", np.convolve(imp + tail, h)[: len(n)], FS)
    g = inband(filters(limited), SPLIT)
    check(f"room measured up to {cut} Hz: the ratio in its band does not change (lost 6 to 12 dB of direct sound)", abs(g - full) < 0.5, (round(g, 2), round(full, 2)))
for lead in (0, 300):
    y = filters(room, sofa(lead=lead))
    first = C._onset(y[:, 0])
    after = int(np.argmax(np.abs(y[first + 600:, 0]) > 1e-4)) + 600
    check(f"SOFA with {lead} samples of silence: the reverberation starts {int(0.02 * FS)} samples after the direct sound, as in the room", abs(after - 0.02 * FS) < 520, (first, after))
refl = imp.copy()
refl[960] = 1.5
y = filters(R.from_array("s", refl, FS))
want = model - 20 * np.log10(1.5)
check("a reflection 1.5 times the direct sound: the direct sound stays, 3.5 dB below it (it was deleted)", abs(drr(y, 900) - want) < 0.2, (round(drr(y, 900), 2), round(want, 2)))
ild = 6.0
h = firwin(65, 3000, fs=FS)
brir = np.zeros((4800, 2))
brir[100:165, 0], brir[130:195, 1] = h, h * 10 ** (-ild / 20)
y = filters(R.from_array("b", brir, FS), kind="brir")
check("a band-limited BRIR keeps its 6 dB between the ears (was 2 to 5)", abs(db(np.sum(y[:, 0] ** 2) / np.sum(y[:, 1] ** 2)) - ild) < 0.1, round(db(np.sum(y[:, 0] ** 2) / np.sum(y[:, 1] ** 2)), 2))

# the synthetic room without a head: still exactly what was asked
sy = rir_synth.synth_rirset("s", FS, {500: 0.5, 1000: 0.5}, 30.0, 2.0)
raw = sy.ir[:, 0].astype(float)
raw = raw[int(np.argmax(np.abs(raw))):]
x = np.zeros(FS // 2)
x[0] = 1
y = C.render(x, FS, C.Chain(hrtf=C.HrtfStep(enabled=False), environment=C.EnvironmentStep(type="rir", asset="r")), lambda a: None, lambda a: sy).data[:, 0]
k = min(len(raw), len(y))
check("a synthetic room without the head comes out as it was made", np.max(np.abs(y[:k] / y[0] - raw[:k] / raw[0])) < 1e-5)

# ── #352: a SOFA at another rate keeps its gain ──
f = 1000.0
for fs in (16000, 44100, 96000, 48000):
    h, _, _ = H.hrir_for(sofa(), 0, 0, fs)
    t = np.arange(h.shape[1]) / fs
    lev = 20 * np.log10(abs(np.sum(h[0] * np.exp(-2j * np.pi * f * t))))
    ref = H.spherical_head_hrir(0, 0, fs)
    lref = 20 * np.log10(abs(np.sum(ref[0] * np.exp(-2j * np.pi * f * np.arange(ref.shape[1]) / fs))))
    check(f"48 kHz SOFA on {fs} Hz audio: the gain at 1 kHz is the one of the head (#352; was off by up to 9.5 dB)", abs(lev - lref) < 0.05, round(lev - lref, 3))

# ── #353: "keep the level of the recording" is the energy mean of its channels ──
from routers import auralization as A
noise = rng.standard_normal((5 * FS, 2)) * 0.05
entry_pa = 2.0
want = L.calibrated_spl_db(noise[:, 0], FS, entry_pa, "A")
blocks = A.Blocks(level={"mode": "source", "fs_db_spl": 110.0, "weighting": "A"})
res = A._run("x" * 12, noise, FS, blocks, "auralization", entry_pa)
at_ear = 110.0 + L.digital_level_db(res.data, FS, "A")
check("uncorrelated stereo: the level at the ear is the one of the recording (#353; was 3 dB low)", abs(at_ear - want) < 0.1, (round(at_ear, 2), round(want, 2)))
mono = np.repeat(noise[:, :1], 2, axis=1)
res = A._run("x" * 12, mono, FS, blocks, "auralization", entry_pa)
check("two equal channels: unchanged", abs(110.0 + L.digital_level_db(res.data, FS, "A") - want) < 0.05)

# ── #356: two stimuli that differ have different names; #357: the HRTF off is the room alone in both ears ──
from fastapi.testclient import TestClient
from main import app
SID = "trutheval001"
src = noise[:FS, 0].astype(np.float32)
import soundfile as sf
from services.audio_service import TMP_DIR
path = TMP_DIR / "aural_truth_src.wav"
sf.write(str(path), src, FS, subtype="FLOAT")
client = TestClient(app)
up = client.post("/api/audio/upload", data={"session_id": SID}, files={"files": ("motor.wav", path.read_bytes(), "audio/wav")})
path.unlink()
aid = up.json()[0]["audio_id"] if isinstance(up.json(), list) else up.json()["files"][0]["audio_id"]
kitchen = client.post("/api/auralization/rir/synth", json={"session_id": SID, "name": "Kitchen (synthetic)", "fs": FS, "volume_m3": 30, "distance_m": 2, "rt60": {"500": 0.4, "1000": 0.4}}).json()["asset_id"]


def made(name=None, **b):
    r = client.post("/api/auralization/render", json={"session_id": SID, "audio_id": aid, "blocks": b, "name": name}, headers={"Accept-Language": "en"})
    return r.json() if r.status_code == 200 else {"name": r.text}


env = {"type": "rir", "asset": kitchen}
variants = [
    {}, {"hrtf": {"azimuth": 45}}, {"hrtf": {"elevation": 30}}, {"hrtf": {"distance_m": 2}}, {"hrtf": {"enabled": False}},
    {"environment": env}, {"environment": {**env, "reverb_gain_db": -6}}, {"noise": {"type": "pink", "snr_db": 10}}, {"noise": {"type": "white", "snr_db": 10}},
    {"noise": {"type": "pink", "snr_db": 20}}, {"level": {"mode": "spl", "target_db_spl": 60}}, {"level": {"mode": "spl", "target_db_spl": 65}},
    {"level": {"mode": "spl", "target_db_spl": 65, "weighting": "Z"}},
]
names = [made(**v)["name"] for v in variants]
check("what differs is in the name, without a counter (#356)", len(set(names)) == len(names) and not any("(2)" in n for n in names) and all(n.startswith("motor[prep") for n in names), names)
again = made()["name"]
check("the same settings twice: the second is numbered", again == names[0].replace(".wav", " (2).wav"), again)
kept = made(name="motor[prep] a/b (7).wav")["name"]
check("a file made again keeps the name it had, without path characters", kept == "motor[prep] a b (7).wav", kept)
off = C.render(np.r_[1.0, np.zeros(FS // 2)], FS, C.Chain(hrtf=C.HrtfStep(enabled=False, distance_m=4), environment=C.EnvironmentStep(type="rir", asset="r")), lambda a: None, lambda a: room).data
check("HRTF off with a room: the same in both ears, and the distance plays no part (#357)", np.array_equal(off[:, 0], off[:, 1]) and abs(db(np.sum(off[:, 0] ** 2))) < 0.01, round(db(np.sum(off[:, 0] ** 2)), 3))
# ── #358: what the page says about the distance with a room: the same dB in the level and in the ratio ──
one, two = filters(room), filters(room, dist=2.0)
want = -20 * np.log10(2)
check("room and 2 m: level and direct-to-reverberant ratio both fall by 6.0 dB (#358)", abs(db(np.sum(two ** 2) / np.sum(one ** 2)) - want) < 0.6 and abs(drr(two, SPLIT) - drr(one, SPLIT) - want) < 0.05, (round(db(np.sum(two ** 2) / np.sum(one ** 2)), 2), round(drr(two, SPLIT) - drr(one, SPLIT), 2)))

# ── #361: the reverberation has the same energy at every frequency in both ears ──
from scipy.signal import butter, sosfiltfilt
OCT = (63, 125, 250, 500, 1000, 2000, 4000, 8000)


def octave(y, fc, fs=FS):
    return sosfiltfilt(butter(4, [fc / 2 ** 0.5, fc * 2 ** 0.5], btype="band", fs=fs, output="sos"), y, axis=0)


burst = rng.standard_normal(FS)
imp2 = np.zeros(2 * FS)
imp2[0] = 1
ears = [R.decorrelate(imp2, e, FS) for e in (0, 1)]
mag = [np.abs(np.fft.rfft(e)) for e in ears]
check("the filters of the two ears have a gain of 1 at every frequency", max(np.max(np.abs(m - 1)) for m in mag) < 1e-6, max(np.max(np.abs(m - 1)) for m in mag))
cross = np.real(np.fft.rfft(ears[0]) * np.conj(np.fft.rfft(ears[1])))
fr = np.fft.rfftfreq(len(imp2), 1 / FS)
coh = {fc: float(np.mean(cross[(fr > fc / 2 ** 0.5) & (fr < fc * 2 ** 0.5)])) for fc in OCT}
theory = {fc: float(np.mean(np.sinc(2 * fr[(fr > fc / 2 ** 0.5) & (fr < fc * 2 ** 0.5)] * 0.2 / 343))) for fc in OCT}
check("coherence between the ears close to a diffuse field at 0.2 m", all(abs(coh[k] - theory[k]) < 0.15 for k in OCT), {k: (round(coh[k], 2), round(theory[k], 2)) for k in OCT})
check("the filter is short: 40 dB down after 15 ms", all(np.sum(e[int(0.015 * FS):] ** 2) < 1e-4 for e in ears))
import json
scenes = json.load(open("auralization/catalog.json", encoding="utf8"))["scenes"]
for sc in scenes:
    r = sc["room"]
    rs = rir_synth.synth_rirset("s", FS, {int(b): v for b, v in r["rt60"].items()}, r["volume_m3"], r["distance_m"])
    y = filters(rs)
    ild = {fc: round(db(np.sum(octave(y, fc)[:, 0] ** 2) / np.sum(octave(y, fc)[:, 1] ** 2)), 2) for fc in OCT}
    check(f"scene {sc['id']}, source in front: no ear favoured in any octave (#361; was up to 7.7 dB)", max(abs(v) for v in ild.values()) < 1.0, ild)

# ── #362, #365: the synthetic room follows the rate of each audio, and travels by its numbers ──
par = {"volume_m3": 30, "distance_m": 2, "rt60": {"500": 0.4, "1000": 0.4}, "name": "Kitchen (synthetic)"}
hiss = (rng.standard_normal(FS) * 0.05).astype(np.float32)
buf = __import__("io").BytesIO()
sf.write(buf, hiss, FS, format="WAV", subtype="FLOAT")
hid = client.post("/api/audio/upload", data={"session_id": SID}, files={"files": ("hiss.wav", buf.getvalue(), "audio/wav")}).json()
hid = (hid if isinstance(hid, list) else hid["files"])[0]["audio_id"]


def preview(env):
    r = client.post("/api/auralization/render", json={"session_id": SID, "audio_id": hid, "blocks": {"environment": env, "hrtf": {"enabled": False}}}, headers={"Accept-Language": "en"}).json()
    from services.session_store import get_entry
    return np.asarray(get_entry(SID, r["audio_id"]).data), r


low = client.post("/api/auralization/rir/synth", json={"session_id": SID, "fs": 16000, **par}).json()["asset_id"]
y_low, r_low = preview({"type": "rir", "asset": low})
y_par, r_par = preview({"type": "rir", "asset": None, "synth": par})
def tilt(y):
    """Energy of 10-20 kHz against 1-4 kHz: a room with one decay time leaves it as it is in the sound."""
    p = np.abs(np.fft.rfft(y, 1 << 17)) ** 2
    f = np.fft.rfftfreq(1 << 17, 1 / FS)
    return db(p[(f > 10000) & (f < 20000)].mean() / p[(f > 1000) & (f < 4000)].mean())


check("the room in use keeps the treble of a 48 kHz audio (#362; a 16 kHz room lost 30 dB)", abs(tilt(y_par[:, 0]) - tilt(hiss)) < 1.5 and tilt(y_low[:, 0]) < -25 and "Kitchen" in r_par["name"], (round(tilt(y_par[:, 0]) - tilt(hiss), 2), round(tilt(y_low[:, 0]), 1), r_par["name"]))
check("a room response at a lower rate than the audio is reported", any("16 kHz" in t for t in r_low["notes"]) and not any("kHz" in t for t in r_par["notes"]), r_low["notes"])
client.delete(f"/api/auralization/{SID}/assets/{low}")
y_again, _ = preview({"type": "rir", "asset": None, "synth": par})
check("made again without the room on the server: the same samples (#365)", np.array_equal(y_par, y_again))

# ── #363, #364: the target is the level at the ear, with the headphone on; each ear is told ──
from auralization import library as LB
f0 = np.fft.rfftfreq(4 * FS, 1 / FS)
sp = np.fft.rfft(rng.standard_normal(4 * FS))
sp[1:] /= np.sqrt(f0[1:])
sp[f0 < 20] = 0
pink = np.fft.irfft(sp)
pink *= 0.02 / pink.std()
phones = ["sbaf:cEAR32:Focal-Elegia", "sbaf:cFPC21:Focal-Elegia", "sbaf:cFPC21:Monoprice-M1060", "sbaf:cFPC21:Grado-RS2e", "sbaf:cEAR32:Sennheiser-HD600"]
errs = {}
for ph in phones:
    hp = LB.load(ph)
    lev = C.LevelStep(mode="spl", target_db_spl=70, fs_db_spl=110, weighting="A")
    made_ = C.render(pink, FS, C.Chain(hrtf=C.HrtfStep(enabled=False), headphone=C.HeadphoneStep(mode="compensate", asset="h", max_boost_db=12), level=lev), lambda a: None, None, lambda a: hp)
    heard = C.render(made_.data[:, 0], FS, C.Chain(hrtf=C.HrtfStep(enabled=False), headphone=C.HeadphoneStep(mode="simulate", asset="h", max_boost_db=12)), lambda a: None, None, lambda a: hp).data
    errs[ph.split(":", 1)[1]] = round(110 + L.digital_level_db(heard, FS, "A") - 70, 2)
check("70 dB(A) with a compensated headphone: 70 at the ear (#363; was -4.4 to +0.8 dB)", max(abs(v) for v in errs.values()) < 0.5, errs)
side = C.render(burst * 0.02, FS, C.Chain(hrtf=C.HrtfStep(azimuth=90), level=C.LevelStep(mode="spl", target_db_spl=70, fs_db_spl=110, weighting="A")), lambda a: H.sphere_set(FS))
direct = tuple(110 + L.digital_level_db(side.data[:, c], FS, "A") for c in (0, 1))
mean = db(np.mean([10 ** (v / 10) for v in side.ear_levels]))
check("level of each ear as Post-Processing reads it, energy mean = the target (#364)", max(abs(a - b) for a, b in zip(side.ear_levels, direct)) < 0.01 and abs(mean - 70) < 0.01, [round(v, 1) for v in side.ear_levels])

# ── #366: decay times of a response that starts at the direct sound, clarity from the arrival ──
n15 = np.arange(int(1.5 * FS))
for T in (0.3, 0.6):
    diff = []
    for seed in range(12):
        t = np.random.default_rng(seed).standard_normal(len(n15)) * np.exp(-6.9078 * n15 / (T * FS))
        a_, b_ = R.from_array("r", t, FS).bands, R.from_array("r", np.r_[np.zeros(9600), t], FS).bands
        diff += [abs(a_[k] / b_[k] - 1) for k in ("125", "250")]
    check(f"T20 at 125 and 250 Hz, T = {T} s: the same with and without silence before (#366)", max(diff) < 0.02, round(max(diff), 3))
two = np.zeros(FS // 2)
two[0], two[int(0.06 * FS)] = 1.0, 1.5
c50 = R.from_array("t", two, FS).metrics["c50"]
check("C50 counts from the arrival, not from a later stronger reflection", c50 is not None and abs(c50 - db(1 / 1.5 ** 2)) < 0.1, c50)

# ── #367: with a measured head the reverberation is coloured as sound from everywhere ──
def eared(fs=FS, gain=1.0):
    """A set of 15° steps whose directions all share an ear resonance: +12 dB around 3 kHz over the head model."""
    base = sofa(gain, fs)
    f = np.fft.rfftfreq(4096, 1 / fs)
    peak = 1 + (10 ** (12 / 20) - 1) * np.exp(-0.5 * (np.log2(np.maximum(f, 1) / 3000) / 0.35) ** 2)
    ir = np.fft.irfft(np.fft.rfft(base.ir, 4096, axis=2) * peak * np.exp(-2j * np.pi * f * 300 / fs), 4096, axis=2)
    return HrtfSet("e", float(fs), ir.astype(np.float32), base.azimuth, base.elevation, 1.0)


def late(hset, fs=FS):
    """The reverberation alone at each ear: the filters with it minus the filters with it 200 dB down."""
    env = C.EnvironmentStep(type="rir", asset="r")
    hrir = H.hrir_for(hset, 0, 0, fs)[0]
    run = lambda g: np.stack(C._environment_filters(env, fs, room, hrir, 1.0, [], g, H.free_field_gain(hset), H.diffuse_filters(hset, fs)))
    return run(0.0) - run(-200.0)


def band_db(y, fc, fs=FS):
    f = np.fft.rfftfreq(1 << 16, 1 / fs)
    b = (f > fc / 2 ** (1 / 6)) & (f < fc * 2 ** (1 / 6))
    return db(np.sum(np.abs(np.fft.rfft(y, 1 << 16, axis=1)[:, b]) ** 2, axis=1))


for fs in (FS, 44100):
    y, plain = late(eared(), fs), late(sofa(), fs)
    rise = band_db(y, 3000, fs) - band_db(plain, 3000, fs) - (band_db(y, 400, fs) - band_db(plain, 400, fs))
    check(f"measured head with a +12 dB resonance at 3 kHz, audio at {fs} Hz: the reverberation has it in both ears (#367; it had 0 dB)", np.all(np.abs(rise - 11.6) < 0.4), np.round(rise, 2).tolist())
check("and it follows the scale of the set, as the direct sound does", np.max(np.abs(late(eared(gain=0.1)) * 10 - late(eared()))) < 1e-3 * np.max(np.abs(late(eared()))))
check("a set of a few directions is not taken for sound from everywhere", H.diffuse_filters(HrtfSet("f", FS, sofa().ir[:8], sofa().azimuth[:8], sofa().elevation[:8], 1.0), FS) is None and H.diffuse_filters(H.sphere_set(FS), FS) is None)

# ── #367: channels that cancel, a preview that begins with silence, the 20 Hz band ──
st = np.random.default_rng(5).standard_normal((FS, 2)) * 0.1
anti = np.stack([st[:, 0], -0.98 * st[:, 0]], axis=1)
check("stereo with one polarity reversed: the strongest channel, not silence", C.cancels(anti) and np.array_equal(C.downmix(anti), anti[:, 0]))
check("independent, equal and one-sided channels are still averaged", not C.cancels(st) and not C.cancels(st[:, [0, 0]]) and not C.cancels(st * [1, 0])
      and not C.cancels(np.random.default_rng(1).standard_normal((FS, 8))) and np.allclose(C.downmix(st), st.mean(axis=1)))
from auralization import noise as NZ
for sec in (0.5, 2, 12):
    w = np.random.default_rng(3).standard_normal(int(sec * FS)) * 0.1
    cen, lev = NZ.third_octave_levels(w, FS)
    want = db(0.01 * 2 * 20 * (10 ** 0.05 - 10 ** -0.05) / FS / 0.5)
    check(f"white noise of {sec} s: the 20 Hz band has its level (it read -197 dB)", abs(lev[0] - want) < (6 if sec < 1 else 3), (round(lev[0], 1), round(want, 1)))
    check(f"white noise of {sec} s: the bands add up to the signal", abs(db(np.sum(10 ** (lev / 10))) - db(0.01 * 17783 / 24000 / 0.5)) < 0.3, round(db(np.sum(10 ** (lev / 10))), 2))

def upload(name, x):
    b = __import__("io").BytesIO()
    sf.write(b, x.astype(np.float32), FS, format="WAV", subtype="FLOAT")
    j = client.post("/api/audio/upload", data={"session_id": SID}, files={"files": (name, b.getvalue(), "audio/wav")}).json()
    return (j if isinstance(j, list) else j["files"])[0]["audio_id"]


late_start = upload("late.wav", np.concatenate([np.zeros(13 * FS), st[:, 0]]))
mute = upload("mute.wav", np.zeros(FS))
reversed_ch = upload("anti.wav", anti)
target = {"level": {"mode": "spl", "target_db_spl": 60, "fs_db_spl": 100, "weighting": "A"}}
ask = lambda path, aid, b=target: client.post(f"/api/auralization/{path}", json={"session_id": SID, "audio_id": aid, "blocks": b}, headers={"Accept-Language": "en"})
r = ask("preview", late_start)
check("a target level on a file whose first 12 s are silent: the preview plays (it failed) and says it is silent", r.status_code == 200 and r.headers.get("X-Silent") == "1" and "X-Gain-Db" not in r.headers, (r.status_code, r.text[:80] if r.status_code != 200 else ""))
check("and the file made has its level", (r := ask("render", late_start)).status_code == 200 and r.json()["level_db_spl"] == 60, r.text[:120])
check("a file that is all silence is refused with a reason", (r := ask("render", mute)).status_code == 400 and "silent" in r.text, r.text[:120])
check("channels that cancel: the result is not silence and says which was used", (r := ask("render", reversed_ch)).status_code == 200 and r.json()["peak_dbfs"] > -60 and any("polarity" in n for n in r.json()["notes"]), r.text[:200])

# ── #367: invalid values are refused when the file is read (a room with one NaN made a silent file, without a warning) ──
import h5py


def sofa_bytes(ir, az):
    b = __import__("io").BytesIO()
    with h5py.File(b, "w") as f:
        f.attrs["SOFAConventions"] = "SimpleFreeFieldHRIR"
        f["Data.IR"], f["Data.SamplingRate"] = ir, np.array([48000.0])
        f["SourcePosition"] = np.array([[a, 0, 1.2] for a in az], float).reshape(-1, 3)
    return b.getvalue()


def send(name, raw, kind):
    return client.post("/api/auralization/assets", data={"session_id": SID, "kind": kind}, files={"file": (name, raw)}, headers={"Accept-Language": "en"})


good = np.zeros((4, 2, 64))
good[:, :, 5] = 1
holed = good.copy()
holed[1, 0, 3] = np.nan
check("SOFA with a NaN is refused", (r := send("n.sofa", sofa_bytes(holed, [0, 90, 180, 270]), "hrtf")).status_code == 400 and "NaN" in r.text, r.text[:120])
check("SOFA with a NaN position is refused", send("p.sofa", sofa_bytes(good, [0, np.nan, 180, 270]), "hrtf").status_code == 400)
check("SOFA without measurements: 400, not a crash", (r := send("z.sofa", sofa_bytes(np.zeros((0, 2, 64)), []), "hrtf")).status_code == 400 and "no measurements" in r.text, r.text[:120])
check("a valid SOFA is still read", send("g.sofa", sofa_bytes(good, [0, 90, 180, 270]), "hrtf").status_code == 200)
for bad in (np.nan, np.inf):
    q = np.zeros(4800, np.float32)
    q[0], q[100] = 1, bad
    buf = __import__("io").BytesIO()
    sf.write(buf, q, FS, format="WAV", subtype="FLOAT")
    check(f"room response with {bad} is refused", (r := send("r.wav", buf.getvalue(), "rir")).status_code == 400 and "invalid samples" in r.text, r.text[:120])

print(f"\nFAILS: {FAILS}")
sys.exit(1 if FAILS else 0)
