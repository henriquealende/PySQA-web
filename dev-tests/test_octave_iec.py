"""1/3-octave analysis against IEC 61260-1 (class 1) and against independent physical references.

Run from the backend folder:  python ../dev-tests/test_octave_iec.py      (no server)

The references are not the code under test:
  1. the class 1 acceptance limits of the standard (table below), measured with pure tones through the
     whole chain (decimation, band filter, level), at every band, at 48, 44.1 and 96 kHz;
  2. a tone at the exact mid-band frequency (known level);
  3. white noise of known variance (the sum of the bands must equal the broadband level over the same span);
  4. a tone at a band edge (the energy of the two neighbouring bands must add up to the true level).
"""
import os
import sys
import warnings
from pathlib import Path

import numpy as np

warnings.filterwarnings("ignore")
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, os.getcwd())

import processing.octave_bank as ob                 # noqa: E402
import services.audio_service as svc                # noqa: E402
from services.session_store import AudioEntry       # noqa: E402
from utils.lang import set_lang                     # noqa: E402
set_lang("en")

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


# ── Acceptance limits ─────────────────────────────────────────────────────────
# IEC 61260-1:2014, Table 1, class 1: limits on the relative attenuation (dB, positive = attenuation relative to
# the attenuation at the mid-band frequency). Keys are the octave-band frequency ratios G^x (G = 10^0.3)
# of the table; the breakpoint of a fractional-octave filter is found through the normalised frequency
#   Omega = (f/fm - fm/f) / (G^(1/2b) - G^(-1/2b)),   b = 3 for 1/3 octave,
# so the table of the octave filter applies to every bandwidth designator (IEC 61260-1, 5.10).
# Values transcribed from the standard (2014 and 1995 editions agree to within 0.5 dB; where they differ the
# stricter one is used). The text of the standard is the authority: check against it before quoting.
#   x      min   max
CLASS1 = [
    (0.0,   -0.3, 0.3),
    (1 / 8, -0.3, 0.4),
    (1 / 4, -0.3, 0.6),
    (3 / 8, -0.4, 1.3),
    (1 / 2, 2.0, 5.0),            # band edges
    (1.0, 16.6, np.inf),
    (2.0, 40.5, np.inf),
    (3.0, 60.5, np.inf),
    (4.0, 70.0, np.inf),
]
G = 10.0 ** 0.3


def omega_ratio(x, b=3):
    """Frequency ratios f/fm (below, above) that carry the normalised frequency of the octave breakpoint G^x."""
    om = (G ** x - G ** -x) / (G ** 0.5 - G ** -0.5)
    d = om * (G ** (1 / (2 * b)) - G ** (-1 / (2 * b)))
    up = (d + np.sqrt(d * d + 4)) / 2
    return 1 / up, up


def tone(f, fs, secs, amp=1.0, fade_s=0.0):
    """Sine of RMS *amp*; with fade_s the burst starts and ends with a raised-cosine fade (the stop-band checks need it:
    a tone that starts abruptly is itself a broadband event and would be read through the skirts of the filter)."""
    n = int(fs * secs)
    t = np.arange(n) / fs
    x = amp * np.sqrt(2) * np.sin(2 * np.pi * f * t + 0.3)
    m = int(fade_s * fs)
    if m > 1:
        ramp = np.sin(0.5 * np.pi * np.arange(m) / m) ** 2
        x[:m] *= ramp
        x[-m:] *= ramp[::-1]
    return x


def fade_for(fm):
    f1, f2 = ob.band_edges_hz(fm)
    return 12.0 / (f2 - f1)                      # the filter has settled well before the full-amplitude part


def burst(f, fm, fs):
    """Faded tone long enough for the band at fm."""
    fd = fade_for(fm)
    return tone(f, fs, 2 * fd + 1.0, fade_s=fd)


def level_db(x, fs, label):
    r = ob.band_rms(x, fs, nominal=[label])[label]
    return 20 * np.log10(r + 1e-30)


# ── (1) class 1 limits ────────────────────────────────────────────────────────
for fs in (48000, 44100, 96000):
    worst = {}
    bad = []
    n_pts = 0
    for label, fm in zip(ob.NOMINAL_CENTRES_HZ, ob.exact_centres_hz()):
        if ob.band_edges_hz(fm)[1] >= fs / 2 * 0.98:
            continue
        ref = level_db(burst(fm, fm, fs), fs, label)
        for x, lo, hi in CLASS1:
            for ratio in ((1.0,) if x == 0 else omega_ratio(x)):
                f = fm * ratio
                if f >= fs / 2 * 0.99 or f < 1.0:
                    continue
                att = ref - level_db(burst(f, fm, fs), fs, label)
                n_pts += 1
                margin = min(att - lo, hi - att)
                worst[x] = min(worst.get(x, 1e9), margin)
                if not (lo <= att <= hi):
                    bad.append((label, round(f, 1), round(att, 2), lo, hi))
    check(f"class 1 limits met by every band at fs={fs} ({n_pts} points)", not bad,
          f"{len(bad)} outside, first: {bad[:3]}" if bad else "worst margins " + ", ".join(f"x={k:.3g}:{v:.2f}" for k, v in sorted(worst.items())))

# far stop-band (aliasing of the multirate chain): at least 70 dB for every tone beyond Omega(G^4)
fs = 48000
worst_far = 1e9
where = None
for label, fm in zip(ob.NOMINAL_CENTRES_HZ, ob.exact_centres_hz()):
    if ob.band_edges_hz(fm)[1] >= fs / 2 * 0.98:
        continue
    ref = level_db(burst(fm, fm, fs), fs, label)
    lo_r, hi_r = omega_ratio(4.0)
    for f in np.geomspace(10, fs / 2 * 0.99, 36):
        if lo_r * fm < f < hi_r * fm:
            continue
        att = ref - level_db(burst(f, fm, fs), fs, label)
        if att < worst_far:
            worst_far, where = att, (label, round(float(f), 1))
check("every tone beyond 4 octave-equivalents is attenuated by 70 dB or more (no aliasing from the decimation)",
      worst_far >= 70.0, f"worst {worst_far:.1f} dB at {where}")

# ── (2) tone at mid-band ──────────────────────────────────────────────────────
fs = 48000
sig = tone(1000.0, fs, 3.0, amp=0.5)                      # 0.5 RMS -> -6.02 dBFS
expect = 20 * np.log10(0.5)
r = ob.band_rms(sig, fs)
got = 20 * np.log10(r[1000])
check("a mid-band 1 kHz tone reads its level within 0.1 dB", abs(got - expect) < 0.1, f"{got:.3f} vs {expect:.3f} dB")
worst = 0.0
for label, fm in zip(ob.NOMINAL_CENTRES_HZ, ob.exact_centres_hz()):
    if ob.band_edges_hz(fm)[1] >= fs / 2 * 0.98:
        continue
    secs = max(4.0, 12.0 / (ob.band_edges_hz(fm)[1] - ob.band_edges_hz(fm)[0]))
    worst = max(worst, abs(level_db(tone(fm, fs, secs, 0.5), fs, label) - expect))
check("a tone at the exact mid-band frequency reads within 0.1 dB in every band", worst < 0.1, f"worst {worst:.3f} dB")

# calibrated: 94 dB SPL at 1 kHz through the service
sr = 48000
pa = 1.0                                                   # 1 Pa RMS -> 93.98 dB
x = (tone(1000.0, sr, 3.0, amp=0.5 * 1.0) )
entry = AudioEntry(audio_id="x", name="x", sample_rate=sr, channels=1, duration_s=3.0,
                   data=x.astype("float64").reshape(-1, 1), raw_path=Path("x"), calibration_pa=2.0)   # 0.5 RMS * 2 = 1 Pa
res = svc.compute_octave_bands(entry, "Z")
v = res["levels_db"][res["centres_hz"].index(1000)]
check("calibrated service output: 1 Pa tone reads 93.98 dB SPL in the 1 kHz band", abs(v - 93.98) < 0.1, f"{v} dB")

# flow review 6: the same tone starting at another phase, A and Z. A file starts abruptly: the edges of the zero-phase weighting
# and the band filters' lead-in read 41-65 dB(A) in the 20-63 Hz bands. Those bands are 4 octaves away (class 1: 70 dB or more of
# attenuation) and A weighting lowers them further, so all must stay under 24 dB.
worst = {}
for ph in (0.3, 1.2, 2.5):
    t_ = np.arange(int(2.0 * sr)) / sr
    xx = 0.5 * np.sqrt(2) * np.sin(2 * np.pi * 1000.0 * t_ + ph)
    e2 = AudioEntry(audio_id="y", name="y", sample_rate=sr, channels=1, duration_s=2.0, data=xx.reshape(-1, 1), raw_path=Path("y"), calibration_pa=2.0)
    for wt in ("Z", "A", "C"):
        r2 = svc.compute_octave_bands(e2, wt)
        low = [lv for c, lv in zip(r2["centres_hz"], r2["levels_db"]) if c <= 63 and lv is not None]
        worst[(ph, wt)] = round(max(low), 1)
        k1 = r2["levels_db"][r2["centres_hz"].index(1000)]
        assert abs(k1 - 93.98) < 0.1, (ph, wt, k1)
check("a 1 kHz tone at any start phase: the 20-63 Hz bands stay under 24 dB (Z, A, C)", max(worst.values()) < 24, worst)
check("service keeps the nominal labels and the calibration flag", res["calibrated"] and res["centres_hz"][2] == 31.5
      and len(res["levels_db"]) == 31)

# ── (3) white noise ───────────────────────────────────────────────────────────
rng = np.random.default_rng(1)
sigma = 0.1
noise = sigma * rng.standard_normal(48000 * 60)
r = ob.band_rms(noise, 48000)
total = 10 * np.log10(sum(v * v for v in r.values() if v is not None))
f_lo = ob.band_edges_hz(ob.exact_centres_hz()[0])[0]
f_hi = ob.band_edges_hz(ob.exact_centres_hz()[-1])[1]
broad = 10 * np.log10(sigma ** 2 * (f_hi - f_lo) / 24000.0)     # variance times the fraction of the spectrum inside the span
check("white noise: sum of the bands equals the broadband level over the same span (0.2 dB)",
      abs(total - broad) < 0.2, f"sum {total:.3f} dB vs expected {broad:.3f} dB (difference {total - broad:+.3f})")
# per band, against the brick-wall power of the same realisation (FFT, Parseval): independent of the filter and free of the
# statistical error of comparing a short noise with the expected variance
X = np.fft.rfft(noise)
fr = np.fft.rfftfreq(len(noise), 1 / 48000)
dev = 0.0
dev_low = 0.0
for c, fm in zip(ob.NOMINAL_CENTRES_HZ, ob.exact_centres_hz()):
    if r[c] is None:
        continue
    if c < 31.5:           # 4.6 Hz wide: the skirts and the brick-wall differ by chance in a 60 s noise
        f1, f2 = ob.band_edges_hz(fm)
        Xb = np.abs(X[(fr >= f1) & (fr < f2)]) ** 2 * 2 / len(noise) ** 2
        dev_low = max(dev_low, abs(20 * np.log10(r[c]) - 10 * np.log10(float(np.sum(Xb)))))
        continue
    f1, f2 = ob.band_edges_hz(fm)
    ref_p = float(np.sum(np.abs(X[(fr >= f1) & (fr < f2)]) ** 2) * 2 / len(noise) ** 2)
    d_ = abs(20 * np.log10(r[c]) - 10 * np.log10(ref_p))
    dev = max(dev, d_)
check("white noise: every band from 31.5 Hz up is within 0.3 dB of the brick-wall (FFT) power of the same noise", dev < 0.3, f"worst {dev:.2f} dB")
check("white noise: the 20 and 25 Hz bands are within 0.6 dB of it (few degrees of freedom)", dev_low < 0.6, f"worst {dev_low:.2f} dB")

# ── (4) tone at a band edge ──────────────────────────────────────────────────
worst = 0.0
for k, (label, fm) in enumerate(zip(ob.NOMINAL_CENTRES_HZ, ob.exact_centres_hz())):
    if k == len(ob.NOMINAL_CENTRES_HZ) - 1:
        break
    edge = ob.band_edges_hz(fm)[1]
    if ob.band_edges_hz(fm * G ** (1 / 3))[1] >= 48000 / 2 * 0.98:
        continue
    secs = max(4.0, 12.0 / (ob.band_edges_hz(fm)[1] - ob.band_edges_hz(fm)[0]))
    s = tone(edge, 48000, secs, 1.0)
    r2 = ob.band_rms(s, 48000, nominal=[label, ob.NOMINAL_CENTRES_HZ[k + 1]])
    tot = 10 * np.log10(sum(v * v for v in r2.values()))
    worst = max(worst, abs(tot - 0.0))
check("a tone at a band edge: the two neighbouring bands add up to the true level within 0.5 dB", worst < 0.5, f"worst {worst:.2f} dB")
s = tone(1122.0, 48000, 4.0)
r2 = ob.band_rms(s, 48000, nominal=[1000, 1250])
print(f"     1122 Hz tone: 1000 Hz band {20 * np.log10(r2[1000]):.2f} dB, 1250 Hz band {20 * np.log10(r2[1250]):.2f} dB, "
      f"sum {10 * np.log10(r2[1000] ** 2 + r2[1250] ** 2):.2f} dB (true 0 dB; the old filtfilt analysis gave -14.9 and -13.0)")

# ── short files and weighting ────────────────────────────────────────────────
short = tone(1000.0, 48000, 0.3)
rs = ob.band_rms(short, 48000, nominal=[1000])[1000]
check("a 0.3 s file still gives a stable level in the 1 kHz band (0.2 dB)", abs(20 * np.log10(rs)) < 0.2, f"{20 * np.log10(rs):.3f} dB")
tiny = ob.band_rms(np.zeros(5), 48000)
check("a few samples do not crash", all(v is None for v in tiny.values()))

print()
print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
