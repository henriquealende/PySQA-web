"""Post-Processing with known answers: the findings of the independent Post-Processing review (December 2026, #276-#284).

Run from the backend folder:  python ../dev-tests/test_postprocessing_truth.py     (no server: TestClient, temporary session folder)

Every case is a signal whose right answer follows from a definition (a tone at a known level, a filter's design response, a
calibrator, a section), and each one failed before the fix it names. A review finding becomes a case here.
"""
import io
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_pp_")
sys.path.insert(0, os.getcwd())

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import main
from utils.lang import set_lang

set_lang("en")
client = TestClient(main.app, headers={"X-Lang": "en"})
FS = 48000
P_REF = 20e-6
FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


def pa(db):
    return P_REF * 10 ** (db / 20)


def tone(f, dur, rms, fs=FS):
    return np.sqrt(2) * rms * np.sin(2 * np.pi * f * np.arange(int(dur * fs)) / fs)


_N = [0]


def session():
    _N[0] += 1
    return f"{_N[0]:02d}" + "c" * 30


def upload(s, x, name="a.wav", fs=FS):
    b = io.BytesIO()
    sf.write(b, np.asarray(x, np.float32), fs, subtype="FLOAT", format="WAV")
    r = client.post("/api/audio/upload", data={"session_id": s}, files={"files": (name, b.getvalue(), "audio/wav")})
    assert r.status_code == 200, r.text
    return r.json()[0]["audio_id"]


def calibrate(s, a, mv, fsv=1.0):
    r = client.post(f"/api/audio/{s}/{a}/calibrate", json={"sensitivity_mv_pa": mv, "fs_voltage": fsv})
    assert r.status_code == 200, r.text


def metric(s, a, key, **kw):
    r = client.post(f"/api/audio/{s}/{a}/metrics", json={"metric_key": key, **kw})
    return r.status_code, (r.json() if r.headers.get("content-type", "").startswith("application/json") else r.text)


def proc(path, body):
    return client.post(f"/api/processing/{path}", json=body)


def flat_level(s, a, f):
    w = client.get(f"/api/audio/{s}/{a}/spectrum", params={"window": "flattop"}).json()
    fr, m = np.array(w["freqs"]), np.array(w["magnitude_db"])
    return float(m[np.argmin(abs(fr - f))])


# ── #276: the loudness adjustment works on pascals, each file with its own calibration ──
s = session()
ref = upload(s, tone(1000, 3, pa(60)) / 1.0, "ref60.wav")          # 1000 mV/Pa at 1 V: full scale = 1 Pa
calibrate(s, ref, 1000.0)
src = upload(s, tone(1000, 3, pa(70)) / 100.0, "src70.wav")        # 10 mV/Pa: full scale = 100 Pa
calibrate(s, src, 10.0)
n_ref = metric(s, ref, "loudness_zwk")[1]["global"]
adj = proc("loudness_adj", {"session_id": s, "audio_id": src, "reference_audio_id": ref}).json()["audio_id"]
n_adj = metric(s, adj, "loudness_zwk")[1]["global"]
check("loudness_adj: different calibrations reach the reference within 2 % (#276; was 66.9 for 4.06 sone)",
      abs(n_adj / n_ref - 1) < 0.02, (n_ref, n_adj))
rng = np.random.default_rng(3)
noise = np.fft.irfft(np.fft.rfft(rng.standard_normal(3 * FS)) / np.sqrt(np.maximum(np.fft.rfftfreq(3 * FS, 1 / FS), 20)))
noise = noise / np.sqrt(np.mean(noise ** 2)) * pa(65)
ref2 = upload(s, noise / 10, "pink65.wav")
calibrate(s, ref2, 100.0)
src2 = upload(s, tone(1000, 3, pa(50)) / 10, "tone50.wav")
calibrate(s, src2, 100.0)
n1 = metric(s, ref2, "loudness_zwk")[1]["global"]
adj2 = proc("loudness_adj", {"session_id": s, "audio_id": src2, "reference_audio_id": ref2}).json()["audio_id"]
n2 = metric(s, adj2, "loudness_zwk")[1]["global"]
check("loudness_adj: one calibration, noise against a tone, within 2 % (#276; was -8 %)", abs(n2 / n1 - 1) < 0.02, (n1, n2))
meta = client.post("/api/export/metadata", json={"session_id": s, "audio_ids": [adj2]}).json()["rows"]
check("loudness_adj: the export metadata names the processing and its gain (#280)",
      any(r[0].startswith("Processing") and "Loudness matched" in r[1] and " dB" in r[1] for r in meta), [r for r in meta if r[0].startswith("Proc")])

# ── #277: filters give the magnitude their name promises, with zero phase ──
s = session()
x = sum(tone(f, 4, 1.0) for f in (500, 1000, 2000)) / 10
a = upload(s, x, "tones.wav")
calibrate(s, a, 100.0)
base = {f: flat_level(s, a, f) for f in (500, 1000, 2000)}
for ftype, method, want in (("High-pass", "Butterworth", {500: -24.1, 1000: -3.01, 2000: -0.02}),
                            ("Low-pass", "Butterworth", {500: -0.02, 1000: -3.01, 2000: -24.1}),
                            ("High-pass", "Linkwitz", {500: -24.6, 1000: -6.02, 2000: -0.5})):
    r = proc("filter", {"session_id": s, "audio_id": a, "filter_type": ftype, "cutoff": 1000, "method": method})
    b = r.json()["audio_id"]
    got = {f: round(flat_level(s, b, f) - base[f], 2) for f in want}
    check(f"filter {ftype} {method} order 4 at 1 kHz: {want[1000]} dB at the cutoff, 6N dB/octave (#277; was -6.02 / -12.04)",
          all(abs(got[f] - want[f]) < 0.3 for f in want), got)
r = client.post("/api/processing/filter-sos", json={"session_id": s, "audio_id": a, "filter_type": "Low-pass", "cutoff": 1000, "method": "Butterworth"})
check("filter preview: the Butterworth sections are run once (#277)", r.status_code == 200 and r.json()["passes"] == 1, r.text[:120])
from processing.filtering import apply_filter, THIRD_OCTAVE_CENTRES_HZ as C


def lvl(y, f):
    Y = np.abs(np.fft.rfft(y * np.hanning(len(y))))
    fr = np.fft.rfftfreq(len(y), 1 / FS)
    return 20 * np.log10(Y[np.argmin(abs(fr - f))] / (len(y) / 4))


t = np.arange(8 * FS) / FS
q, f0 = 30.0, 100.0
edge = f0 + f0 / (2 * q)
notch = {f: lvl(apply_filter(np.sin(2 * np.pi * f * t), FS, "Harmonic Notch", fundamental=f0, q_factor=q), f) for f in (f0, edge, 150.0)}
check("harmonic notch: deep at f0, about -3 dB at f0 + f0/(2Q), flat between harmonics (#277: the Q now means what it says)",
      notch[f0] < -30 and -4.0 < notch[edge] < -2.3 and abs(notch[150.0]) < 0.1, {k: round(v, 2) for k, v in notch.items()})
g = [0.0] * len(C)
g[C.index(1000)] = 6.0
eq = {f: lvl(apply_filter(np.sin(2 * np.pi * f * t), FS, "1/3-Octave band", octave_gains_db=g), f) for f in (890.0, 900.0, 1120.0, 1125.0)}
check("1/3-octave EQ: the 1 kHz band is 891-1122 Hz (IEC 61260-1 base 10), no overlap with its neighbours (was: 1120 Hz got 0 dB)",
      abs(eq[890.0]) < 0.1 and abs(eq[900.0] - 6) < 0.1 and abs(eq[1120.0] - 6) < 0.1 and abs(eq[1125.0]) < 0.1, {k: round(v, 2) for k, v in eq.items()})
y = apply_filter(np.sin(2 * np.pi * 1000 * t[:4 * FS]) + 0.5, FS, "High-pass", 20.0, 4)
check("high-pass 20 Hz removes a DC offset without an edge transient over 15 %", float(np.max(np.abs(y))) < 1.15, float(np.max(np.abs(y))))

# ── #278: a calibrator recording with no tone at the given frequency is refused, and says where the tone is ──
s = session()
c = upload(s, tone(250, 6, pa(124)) / 100.0, "pistonphone.wav")
r = client.post(f"/api/audio/{s}/{c}/calibrator", json={"level_db": 94.0, "freq_hz": 1000.0, "fs_voltage": 1.0})
check("calibrator: a 250 Hz pistonphone read as 1 kHz is refused (400) and names 250 Hz (#278; was 1.7e-8 mV/Pa)",
      r.status_code == 400 and "250 Hz" in r.json().get("detail", ""), (r.status_code, r.text[:200]))
r = client.post(f"/api/audio/{s}/{c}/calibrator", json={"level_db": 124.0, "freq_hz": 250.0, "fs_voltage": 1.0})
check("calibrator: the same recording at 250 Hz / 124 dB gives 10 mV/Pa", r.status_code == 200 and abs(r.json()["sensitivity_mv_pa"] - 10) < 0.05, r.text[:160])

# ── #279: the SII needs a calibrated file ──
s = session()
spch = upload(s, noise / 10, "noise.wav")
code, j = metric(s, spch, "sii_ansi")
check("SII of an uncalibrated file is refused with the next step (#279; was 0.295)", code == 200 and "error" in j and "Calibrate" in j["error"], str(j)[:160])
calibrate(s, spch, 100.0)
code, j = metric(s, spch, "sii_ansi")
check("SII of the same file calibrated gives a value in [0, 1]", code == 200 and j.get("global") is not None and 0 <= j["global"] <= 1, str(j)[:120])

# ── #282 / #283: signal statistics of the section; sections and windows that do not fit say so ──
s = session()
step = upload(s, np.concatenate([tone(1000, 2, pa(60)), tone(1000, 2, pa(80))]) / 10, "step.wav")
calibrate(s, step, 100.0)
w = client.get(f"/api/audio/{s}/{step}/waveform", params={"t0": 2.2, "t1": 3.8}).json()
check("signal statistics follow the section: LZeq 80.0 dB in 2.2-3.8 s (#282; was 77.0, the whole file)",
      abs(w["stats"]["levels"]["lzeq"] - 80.0) < 0.05 and w["stats_section"] == [2.2, 3.8], (w["stats"]["levels"]["lzeq"], w.get("stats_section")))
w = client.get(f"/api/audio/{s}/{step}/waveform").json()
check("signal statistics without a section are the whole file's (77.0 dB)", abs(w["stats"]["levels"]["lzeq"] - 77.03) < 0.05 and w["stats_section"] is None)
r = client.get(f"/api/audio/{s}/{step}/spectrum", params={"t0": 3.0, "t1": 1.0})
check("an inverted section is told it ends before it starts (#283)", r.status_code == 400 and "before it starts" in r.text, r.text[:160])
r = proc("window", {"session_id": s, "audio_id": step, "start_sample": FS, "end_sample": 99 * FS, "window_type": "Hanning"})
check("a window past the end of the file is a 400 with the file's length (#283; was 500)", r.status_code == 400 and "4.000 s" in r.text, r.text[:200])
r = proc("filter", {"session_id": s, "audio_id": step, "filter_type": "Low-pass", "cutoff": 30000, "method": "Butterworth"})
check("a cutoff past Nyquist is a 400, not a 500 (#283)", r.status_code == 400, (r.status_code, r.text[:160]))

# ── #283: silence and very short files give an answer, not a 500 ──
s = session()
sil = upload(s, np.zeros(2 * FS), "silence.wav")
code, j = metric(s, sil, "sharpness_din")
check("DIN sharpness of digital silence answers 200 (#283; was 500, NaN in the JSON)", code == 200, (code, str(j)[:120]))
short = upload(s, tone(1000, 0.1, 0.05), "short.wav")
for key, want in (("roughness_dw", "0.2 s"), ("tonality_ecma", "0.35 s"), ("fluctuation_ecma", "1 s")):
    code, j = metric(s, short, key)
    check(f"{key} on 0.1 s names the minimum length ({want}) (#283)", code == 200 and want in str(j.get("error", "")), (code, str(j)[:160]))
code, j = metric(s, short, "roughness_ecma")
check("ECMA roughness on 0.1 s answers 200 (#283; was 500)", code == 200, (code, str(j)[:120]))

# ── #284: DC, clipping and a file already weighted are flagged on the result ──
s = session()
tt = np.arange(2 * FS) / FS
sig = {"clean": 0.05 * np.sin(2 * np.pi * 1000 * tt), "dc": 0.0005 * np.sin(2 * np.pi * 1000 * tt) + 0.3,
       "clip": np.clip(1.5 * np.sin(2 * np.pi * 100 * tt), -1, 1), "float_over": 1.3 * np.sin(2 * np.pi * 1000 * tt + 0.1)}
got = {}
for k, xx in sig.items():
    aid = upload(s, xx, f"{k}.wav")
    got[k] = metric(s, aid, "loudness_zwk")[1].get("signal_warnings") or []
check("no warning on a clean tone", got["clean"] == [], got["clean"])
check("a DC offset is flagged with the 10 Hz high-pass advice (#284)", any("DC" in w and "10 Hz" in w for w in got["dc"]), got["dc"])
check("clipped (flat tops) is flagged (#284)", any("clipped" in w for w in got["clip"]), got["clip"])
check("a float file above 1.0 that is not flat-topped is not called clipped", got["float_over"] == [], got["float_over"])
aw = proc("weighting", {"session_id": s, "audio_id": upload(s, sig["clean"], "w.wav"), "curve": "A"}).json()["audio_id"]
w2 = metric(s, aw, "level_laf")[1].get("signal_warnings") or []
check("LAF of a file already A-weighted warns of the double weighting (#284)", any("already been frequency-weighted" in w for w in w2), w2)

# ══ second review (wave 2, #287-#292) ══

# ── #287: LZmax / LAmax of the signal statistics start the Fast meter from zero, as level_laf ──
import time
s = session()
cos = np.sqrt(2) * 0.5 * np.cos(2 * np.pi * 1000 * np.arange(2 * FS) / FS)       # 0.5 Pa RMS, starting at its peak: 87.96 dB
a = upload(s, cos, "cos.wav")
calibrate(s, a, 1000.0)
lv = client.get(f"/api/audio/{s}/{a}/waveform").json()["stats"]["levels"]
check("LZmax of a tone starting at its peak = 87.96 dB (#287; was 90.97)", abs(lv["lzmax"] - 87.96) < 0.1, lv["lzmax"])
rng = np.random.default_rng(7)
nz = rng.standard_normal(3 * FS) * pa(68)
nz[0] = 0.4 * 10
b = upload(s, nz / 10, "click0.wav")
calibrate(s, b, 100.0)
lv = client.get(f"/api/audio/{s}/{b}/waveform").json()["stats"]["levels"]
laf = metric(s, b, "level_laf")[1]["levels"]["lmax"]
check("a click at sample 0: LAmax of the table = LAFmax of the level_laf metric (#287; was 82.7 vs 65.5 dB)", abs(lv["lamax"] - laf) < 0.2, (lv["lamax"], laf))

# ── #288 / #289: processing parameters are checked on the server; the notch is fast and keeps its bandwidth ──
s = session()
a = upload(s, rng.standard_normal(10 * FS) * 0.05, "n10.wav")
nb = {"session_id": s, "audio_id": a, "filter_type": "Harmonic Notch"}
for name, extra, want in (("fundamental 0 Hz", {"fundamental": 0}, "above 0 Hz"), ("Q = 0", {"fundamental": 50, "q_factor": 0}, "Q factor"),
                          ("fundamental 20 Hz (1199 harmonics)", {"fundamental": 20}, "at least")):
    t0 = time.monotonic()
    r = proc("filter", {**nb, **extra})
    check(f"notch with {name}: 400 at once with the next step (#288; 0 Hz hung a worker, Q 0 was a 500, 20 Hz took minutes)",
          r.status_code == 400 and want in r.text and time.monotonic() - t0 < 2, (r.status_code, r.text[:140]))
t0 = time.monotonic()
r = proc("filter", {**nb, "fundamental": 50, "q_factor": 30})
dt = time.monotonic() - t0
check("notch at 50 Hz on 10 s takes under 4 s (#289; was 7.2 s after #277)", r.status_code == 200 and dt < 4, round(dt, 2))
r = proc("filter", {"session_id": s, "audio_id": a, "filter_type": "1/3-Octave band", "octave_gains_db": [200.0] + [0.0] * (len(C) - 1)})
check("EQ gain of +200 dB is refused with the range (#288)", r.status_code == 400 and "24 dB" in r.text, (r.status_code, r.text[:140]))
r = proc("filter", {"session_id": s, "audio_id": a, "filter_type": "Band-pass", "cutoff": [2000, 500]})
check("a band with low > high is told to swap them (#288)", r.status_code == 400 and "swap" in r.text, (r.status_code, r.text[:140]))
r = client.post(f"/api/audio/{s}/{a}/calibrate", json={"sensitivity_mv_pa": 50, "fs_voltage": 0})
check("a full-scale voltage of 0 V is refused (#288; every level read -240 dB)", r.status_code == 400 and "full-scale" in r.text, (r.status_code, r.text[:140]))

# ── #290: the PSD of a long block is the power mean of each bucket; an export gets the full resolution ──
s = session()
wn = rng.standard_normal(20 * FS) * 0.2
a = upload(s, wn / 10, "white20.wav")
calibrate(s, a, 100.0)
expect = 10 * np.log10(2 * np.mean(wn ** 2) / FS / P_REF ** 2)
for q, what in (({"scaling": "psd", "nperseg": 0}, "screen"), ({"scaling": "psd", "nperseg": 0, "export": "true"}, "export")):
    sp = client.get(f"/api/audio/{s}/{a}/spectrum", params=q).json()
    fr, m = np.array(sp["freqs"]), np.array(sp["magnitude_db"])
    band = (fr > 10000) & (fr < 20000)
    bias = 10 * np.log10(np.mean(10 ** (m[band] / 10))) - expect
    check(f"PSD of white noise, one 20 s block ({what}): within 0.3 dB in 10-20 kHz (#290; was +9 dB)", abs(bias) < 0.3, (round(bias, 2), sp.get("reduction")))
check("the export asks for many more lines than the screen (#290)", len(sp["freqs"]) > 50000 and sp["reduction"]["kind"] == "mean", (len(sp["freqs"]), sp.get("reduction")))

# ── #291: the envelope is in pascals when the file is calibrated ──
s = session()
am = (1 + 0.5 * np.sin(2 * np.pi * 4 * np.arange(2 * FS) / FS)) * np.sin(2 * np.pi * 1000 * np.arange(2 * FS) / FS) * 0.2     # Pa
e1 = upload(s, am / 10, "am_100mV.wav")
calibrate(s, e1, 100.0)
e2 = upload(s, am / 100, "am_10mV.wav")
calibrate(s, e2, 10.0)
v1 = client.get(f"/api/audio/{s}/{e1}/envelope").json()
v2 = client.get(f"/api/audio/{s}/{e2}/envelope").json()
check("the same pressure through two sensitivities gives the same envelope, in Pa (#291; was 10x apart)",
      v1.get("calibrated") and np.allclose(v1["envelope"], v2["envelope"], atol=1e-3) and abs(max(v1["envelope"]) - 0.3) < 0.02,
      (v1.get("unit"), round(max(v1["envelope"]), 3), round(max(v2["envelope"]), 3)))

# ── #292: the upload refuses files no analysis can read ──
s = session()
bad = np.ones(FS, np.float32) * 0.1
bad[100] = np.nan
for name, x, want in (("NaN samples", bad, "NaN"), ("10 samples", np.ones(10) * 0.1, "ms")):
    buf = io.BytesIO()
    sf.write(buf, np.asarray(x, np.float32), FS, subtype="FLOAT", format="WAV")
    r = client.post("/api/audio/upload", data={"session_id": s}, files={"files": ("bad.wav", buf.getvalue(), "audio/wav")})
    check(f"upload of a WAV with {name} is refused with the reason (#292; was accepted, then 500s)", r.status_code == 400 and want in r.text, (r.status_code, r.text[:140]))

# ══ third review (wave 3, #308-#310) ══
# ── #308: LAS/LAF of a short stationary sound read its level (the meter starts settled) ──
s = session()
for tw, dur in (("las", 5.0), ("las", 9.9), ("laf", 1.0)):
    a = upload(s, tone(1000, dur, pa(60)), f"t{tw}{dur}.wav")
    calibrate(s, a, 1000.0)
    code, r = metric(s, a, f"level_{tw}")
    lv = r.get("levels", {}) if code == 200 else {}
    got = [lv.get(k) for k in ("lmin", "l90", "l95", "l50", "lmax")]
    check(f"L{tw[1:].upper()} of a 60 dB tone of {dur:g} s: min, L90, L95, L50, max all 60.0 (#308; min was 58.01)",
          code == 200 and all(v is not None and abs(v - 60.0) < 0.05 for v in got), got)
    st = r.get("stats", {}) if code == 200 else {}
    check(f"L{tw[1:].upper()} {dur:g} s: the statistics card gives the same minimum as the level table (#308)",
          code == 200 and st.get("min") is not None and abs(st["min"] - lv.get("lmin", 0)) < 1e-6, (st.get("min"), lv.get("lmin")))

# ── #309: the envelope spectrum reads the RMS of each modulation component ──
s = session()
n4 = 4 * FS
tt = np.arange(n4) / FS
am = 0.5 * (1 + 0.5 * np.sin(2 * np.pi * 4 * tt)) * np.sin(2 * np.pi * 1000 * tt)     # A = 0.5 Pa, m = 0.5 at 4 Hz
a = upload(s, am, "am4.wav")
calibrate(s, a, 1000.0)
b = upload(s, am, "am4_uncal.wav")
def env_at(aid, f):
    v = client.get(f"/api/audio/{s}/{aid}/envelope").json()
    fe, de = np.array(v["f_env"]), np.array(v["env_spec_db"])
    sel = (fe > f - 1) & (fe < f + 1)
    return float(de[sel].max())
want = 20 * np.log10(0.5 * 0.5 / np.sqrt(2) / 20e-6)       # 78.93 dB SPL
got = env_at(a, 4)
check(f"envelope spectrum: the 4 Hz component of AM 0.5 Pa, m = 0.5 = {want:.2f} dB SPL (#309; read 6.02 dB low)", abs(got - want) < 0.2, round(got, 2))
got_fs = env_at(b, 4)
check("envelope spectrum, uncalibrated: the 4 Hz component = -12.04 dBFS by peak amplitude (#309)", abs(got_fs - 20 * np.log10(0.25)) < 0.2, round(got_fs, 2))

# ── #310: a window of a few samples is refused before it makes a file ──
s = session()
a = upload(s, tone(1000, 1.0, 0.1), "w.wav")
r = proc("window", {"session_id": s, "audio_id": a, "start_sample": 0, "end_sample": 10, "window_type": "Hanning"})
check("window of 10 samples: 400 with the length that works (#310; made a file that gave 500s)", r.status_code == 400 and "2400" in r.text, (r.status_code, r.text[:160]))
r = proc("window", {"session_id": s, "audio_id": a, "start_sample": 0, "end_sample": 4800, "window_type": "Hanning"})
check("window of 0.1 s still works (#310)", r.status_code == 200, (r.status_code, r.text[:160]))

# ══ usability review (#343-#347) ══

# ── #344: a reduced spectrum gives a tone at its own frequency, not at the centre of the drawn point ──
s = session()
lng = 10 * FS
for f0 in (3000.0, 7000.0):
    a = upload(s, tone(f0, 1.0, 10.0), f"t{int(f0)}.wav")
    j = client.get(f"/api/audio/{s}/{a}/spectrum", params={"nperseg": lng}).json()
    k = int(np.argmax(j["magnitude_db"]))
    check(f"spectrum reduced to {len(j['freqs'])} points: the {f0:.0f} Hz tone reads {f0:.0f} Hz (#344; 3000 read 2997)",
          "peak_freqs" in j and abs(j["peak_freqs"][k] - f0) < 0.11, (j.get("peak_freqs", j["freqs"])[k], j["freqs"][k]))
check("the frequencies of the maxima stay in ascending order (#344)", bool(np.all(np.diff(j["peak_freqs"]) > 0)))

# ── #345: a level without a calibration is in dBFS, 0 for a full-scale sine ──
s = session()
fsine = np.sin(2 * np.pi * 1000 * np.arange(3 * FS) / FS)
a = upload(s, fsine, "fs.wav")
lu = metric(s, a, "level_laf")[1]
check("full-scale 1 kHz sine, uncalibrated: LAeq = 0 dBFS (#345; was 90.97 dB)", lu["unit"] == "dBFS" and abs(lu["global"]) < 0.05, (lu["global"], lu["unit"]))
check("its curve, statistics and distribution are in the same unit (#345)",
      abs(lu["stats"]["max"]) < 0.1 and abs(lu["levels"]["lmax"]) < 0.1 and abs(lu["levels"]["lzpeak"]) < 0.05 and "dBFS" in lu["y_label"] and max(lu["y_axis"]) < 0.1, (lu["stats"]["max"], lu["levels"]))
fl = client.post("/api/flow/run", json={"session_id": s, "audio_id": a, "steps": [], "analysis": {"type": "metric", "params": {"key": "level_laf"}}}).json()
gl = next((x for x in fl.get("scalars", []) if x["key"] == "global"), {})
check("the Batch flow gives the same level, not shifted twice (#345)", abs(gl.get("value", 99) - lu["global"]) < 0.02, gl)
calibrate(s, a, 1000.0)
lc = metric(s, a, "level_laf")[1]
check("calibrated afterwards: dB, not the dBFS kept in the cache (#345)", lc["unit"] == "dB" and abs(lc["global"] - 90.97) < 0.05, (lc["global"], lc["unit"]))

# ── #346: the usual time of a calculation is not spoiled by one slow run or by runs side by side ──
import threading
from utils import limits as L
if not L.ENABLED:
    L._RUNS.pop("t346", None); L._TIMING.pop("t346", None)
    for secs in (60.0, 10.0, 10.0):
        L.record_timing("t346", 10.0, secs)
    check("one cold start in three runs leaves the estimate at the usual time (#346)", abs(L._TIMING["t346"] - 1.0) < 1e-9, L._TIMING["t346"])
    inside, go, seen = threading.Barrier(2), threading.Event(), {}
    def other():
        with L.heavy_slot("other", 0):
            inside.wait(10); go.wait(10)
    th = threading.Thread(target=other); th.start()
    inside.wait(10)
    with L.heavy_slot("t346", 0):
        seen["n"] = L.heavy_state()["side_by_side"]
        L.record_timing("t346", 10.0, 500.0); L.record_timing("t346", 10.0, 500.0)
    go.set(); th.join(10)
    check("two at once: the browser is told, and their times are not kept (#346)", seen["n"] == 2 and abs(L._TIMING["t346"] - 1.0) < 1e-9 and L.heavy_state()["side_by_side"] == 0, (seen, L._TIMING["t346"]))

# ── #293: the phon of an ECMA-418-2 loudness is the level of the 1 kHz tone with that loudness ──
import re
src = open(os.path.join("..", "frontend", "src", "utils", "metricExplain.ts"), encoding="utf8").read()
table = [float(v) for v in re.search(r"ECMA_1KHZ_SONE = \[([^\]]+)\]", src).group(1).split(",")]
from services.audio_service import _dispatch_metric
got = {L: _dispatch_metric(tone(1000, 1.5, pa(L)), FS, "loudness_ecma", "free")["global"] for L in (40, 60, 85)}
check("ECMA-418-2 loudness of 1 kHz tones: the table of the page (#293)", all(abs(table[(L - 10) // 5] / n - 1) < 0.005 for L, n in got.items()), got)

# ── #295: a small value can be read in the XLSX ──
from routers.export import _build_xlsx, _number_format
import openpyxl
cells = openpyxl.load_workbook(_build_xlsx([{"sheet_name": "S", "columns": {"R": [12.3456, 0.0123, 0.0006, 1e-5, 0.0, -0.0042]}}]))["S"]
fm = [cells.cell(row=r, column=1).number_format for r in range(2, 8)]
check("XLSX: small values keep their digits (#295; 0.0006 showed 0.001)", fm == ["#,##0.000", "0.00000", "0.00E+00", "0.00E+00", "#,##0.000", "0.00000"], fm)
check("XLSX: the stored value is untouched", cells.cell(row=4, column=1).value == 0.0006)

# ── #296: silence cannot be matched in loudness, and it is said ──
s = session()
loudf = upload(s, tone(1000, 1, 0.05), "loud.wav")
mute = upload(s, np.zeros(FS), "mute.wav")
for src_, ref_, which in ((loudf, mute, "reference"), (mute, loudf, "source")):
    r = client.post("/api/processing/loudness_adj", json={"session_id": s, "audio_id": src_, "reference_audio_id": ref_}, headers={"Accept-Language": "en"})
    check(f"loudness_adj with a silent {which}: 400 naming the file (#296; was a copy)", r.status_code == 400 and "mute.wav" in r.text and "0 sone" in r.text, (r.status_code, r.text[:120]))
check("loudness_adj refused: no file is left behind", len(client.get(f"/api/audio/list/{s}").json()) == 2)

print(f"\nFAILS: {FAILS}")
sys.exit(1 if FAILS else 0)
