"""Validation suite: reference signals of the standards, computed through the same functions the app uses, against the
reference value and a stated tolerance. Writes frontend/src/pages/Docs/validation.json (the Documentation page "Validation"
renders it) and exits non-zero when a case fails.

Run from the backend folder (no server):

    python ../dev-tests/validation.py

Rules of this file
- Every reference value is a definition (1 sone, 1 acum, 1 asper, 1 vacil, 94 dB for 1 Pa, IEC 61672-1 table values ...), never a number
  copied from the output of the code under test. A reference that could not be checked against its source is left out, not guessed.
- The tolerance is stated for each case: what the implementation is expected to achieve, not what the standard allows, unless the case says so.
- `source_checked: false` marks a case whose reference table was typed from memory and is waiting to be checked against the standard.
"""
import json
import os
import sys
import time
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, os.getcwd())

import numpy as np                                    # noqa: E402
from scipy import signal as sps                       # noqa: E402

import processing.octave_bank as ob                   # noqa: E402
import services.audio_service as svc                  # noqa: E402
from processing.filtering import apply_weighting, weighting_gain_db   # noqa: E402
from services.session_store import AudioEntry         # noqa: E402
from utils import provenance                          # noqa: E402
from utils.lang import set_lang                       # noqa: E402
from version import __version__                       # noqa: E402

set_lang("en")

OUT = Path(__file__).resolve().parent.parent / "frontend" / "src" / "pages" / "Docs" / "validation.json"
FS = 48000
P0 = 20e-6
CASES = []


def amp_pk(spl):
    """Peak amplitude (Pa) of a sine whose RMS is *spl* dB re 20 uPa."""
    return P0 * 10 ** (spl / 20) * np.sqrt(2)


def tone(f, spl, dur, fs=FS):
    t = np.arange(int(dur * fs)) / fs
    return amp_pk(spl) * np.sin(2 * np.pi * f * t)


def am_ref(fc, fm, spl, dur, fs=FS):
    """100 % AM tone with the convention of the ECMA-418-2 reference signals (sottek_hearing_model.shm_reference_signals): the modulator
    is sin(2 pi fm t - pi/2), so it starts at zero, and the RMS of the whole modulated signal is *spl* dB SPL."""
    t = np.arange(int(dur * fs)) / fs
    x = (1 + np.sin(2 * np.pi * fm * t - np.pi / 2)) * np.sin(2 * np.pi * fc * t)
    return x / np.sqrt(np.mean(x ** 2)) * P0 * 10 ** (spl / 20)


def entry(x, fs=FS, cal=None):
    x = np.asarray(x, dtype=np.float64)
    return AudioEntry(audio_id="v", name="validation", sample_rate=fs, channels=1, duration_s=len(x) / fs,
                      data=x.reshape(-1, 1), raw_path=Path("v"), calibration_pa=cal)


def case(group, name, source, signal, expected, obtained, tol, unit, tol_text=None, note=None, source_checked=True, mode="abs", known=None):
    """name, signal and note are (pt, en) pairs. *tol* is absolute, in *unit*. mode "min": passes when obtained >= expected (a margin).
    *known* = (pt, en, limit): a documented limitation of the model itself (not of the implementation). A case outside *tol* but within
    *limit* is reported as a known limitation and does not fail the run; beyond *limit* it fails like any other case."""
    if mode == "min":
        ok = bool(obtained is not None and obtained >= expected)
    else:
        ok = bool(obtained is not None and abs(obtained - expected) <= tol + 1e-12)
    rec = {
        "group": group, "case": {"pt": name[0], "en": name[1]}, "source": source,
        "signal": {"pt": signal[0], "en": signal[1]},
        "expected": float(expected), "obtained": None if obtained is None else float(obtained), "mode": mode,
        "tolerance": float(tol), "tolerance_text": tol_text or f"±{tol:g} {unit}".strip(), "unit": unit,
        "pass": ok, "source_checked": bool(source_checked),
    }
    if note:
        rec["note"] = {"pt": note[0], "en": note[1]}
    if known and not ok and obtained is not None and abs(obtained - expected) <= known[2] + 1e-12:
        rec["known"] = {"pt": known[0], "en": known[1], "limit": float(known[2])}
    CASES.append(rec)
    print(("PASS " if ok else "KNOWN " if "known" in rec else "FAIL ") + f"[{group}] {name[1]}: expected {expected:g}, obtained {obtained if obtained is None else round(obtained, 4)} {unit} (tol {rec['tolerance_text']})")
    return ok


def rel(tol_rel, expected):
    return tol_rel * expected, f"±{tol_rel * 100:g} %"


def metric(key, x, fs=FS, **kw):
    t0 = time.time()
    r = svc._dispatch_metric(np.asarray(x, dtype=np.float64), fs, key, **kw)
    print(f"     ({key}: {time.time() - t0:.1f} s)")
    if r.get("error"):
        print("     error:", r["error"])
        return None
    return r["global"]


# ── Loudness ISO 532-1 ────────────────────────────────────────────────────────
G = "Loudness ISO 532-1"
SRC_N = "ISO 532-1:2017: 1 sone is the loudness of a 1 kHz sine of 40 dB SPL in a free sound field; MoSQITo 1.2.1 (stationary loudness, free field)"
for spl, expect in ((40, 1.0), (50, 2.0), (60, 4.0)):
    tol, tt = rel(0.05, expect)
    case(G, (f"Tom de 1 kHz, {spl} dB SPL", f"1 kHz tone, {spl} dB SPL"),
         SRC_N if spl == 40 else "Zwicker & Fastl, Psychoacoustics (2007), ch. 8: above 40 phon the loudness doubles for each +10 dB at 1 kHz; ISO 532-1:2017",
         (f"Senoide de 1 kHz, {spl} dB SPL (RMS), 2 s, campo livre", f"1 kHz sine, {spl} dB SPL (RMS), 2 s, free field"),
         expect, metric("loudness_zwk", tone(1000, spl, 2.0)), tol, "sone", tt)

# ── Sharpness DIN 45692 ───────────────────────────────────────────────────────
G = "Sharpness DIN 45692"
rng = np.random.default_rng(11)
for lo, hi, label in ((950, 1050, "100"), (920, 1080, "160")):
    sos = sps.butter(8, [lo, hi], btype="band", fs=FS, output="sos")
    nb = sps.sosfilt(sos, rng.standard_normal(FS * 3))
    nb = nb / np.sqrt(np.mean(nb ** 2)) * P0 * 10 ** (60 / 20)
    tol, tt = rel(0.05, 1.0)
    case(G, (f"Ruído de banda estreita, {label} Hz de largura", f"Narrow-band noise, {label} Hz wide"),
         "DIN 45692:2009 and Fastl & Zwicker (2007), ch. 9: 1 acum = narrow-band noise centred at 1 kHz, 60 dB SPL, bandwidth below one critical band",
         (f"Ruído gaussiano filtrado ({lo}-{hi} Hz, Butterworth de 16ª ordem), 60 dB SPL, 3 s, campo livre",
          f"Gaussian noise band-passed ({lo}-{hi} Hz, 16th-order Butterworth), 60 dB SPL, 3 s, free field"),
         1.0, metric("sharpness_din", nb), tol, "acum", tt,
         note=("A largura de banda crítica em 1 kHz é de cerca de 160 Hz.", "The critical bandwidth at 1 kHz is about 160 Hz.") if label == "160" else None)

# ── Roughness ─────────────────────────────────────────────────────────────────
G = "Roughness"
tol, tt = rel(0.10, 1.0)
am70 = am_ref(1000, 70, 60, 3.0)
SRC_R = "Fastl & Zwicker (2007), ch. 11: 1 asper = 1 kHz tone, 60 dB, 100 % amplitude modulation at 70 Hz"
SIG_R = ("Tom de 1 kHz com modulação em amplitude de 100 % a 70 Hz, 60 dB SPL (RMS do sinal modulado), 3 s",
         "1 kHz tone, 100 % amplitude modulation at 70 Hz, 60 dB SPL (RMS of the modulated signal), 3 s")
case(G, ("Daniel e Weber", "Daniel and Weber"), SRC_R + "; Daniel & Weber (1997), MoSQITo 1.2.1", SIG_R, 1.0, metric("roughness_dw", am70), tol, "asper", tt,
     note=("O valor global é o percentil 90 da curva no tempo.", "The global value is the 90th percentile of the time curve."))
case(G, ("ECMA-418-2", "ECMA-418-2"), "ECMA-418-2, roughness; reference signal of the Sottek Hearing Model (shm_reference_signals): 1 asper_HMS",
     SIG_R, 1.0, metric("roughness_ecma", am70), tol, "asper_HMS", tt)

# ── Fluctuation strength ──────────────────────────────────────────────────────
G = "Fluctuation strength"
am4 = am_ref(1000, 4, 60, 6.0)
SRC_F = "Fastl & Zwicker (2007), ch. 10: 1 vacil = 1 kHz tone, 60 dB, 100 % amplitude modulation at 4 Hz"
SIG_F = ("Tom de 1 kHz com modulação em amplitude de 100 % a 4 Hz, 60 dB SPL (RMS do sinal modulado), 6 s",
         "1 kHz tone, 100 % amplitude modulation at 4 Hz, 60 dB SPL (RMS of the modulated signal), 6 s")
tol, tt = rel(0.05, 1.0)
case(G, ("ECMA-418-2", "ECMA-418-2"), SRC_F + "; ECMA-418-2 clause 9, reference signal of the Sottek Hearing Model (shm_reference_signals): 1 vacil_HMS",
     SIG_F, 1.0, metric("fluctuation_ecma", am4), tol, "vacil_HMS", tt)

# ── ECMA-418-2 loudness and tonality ──────────────────────────────────────────
G = "ECMA-418-2"
ref40 = tone(1000, 40, 2.0)
SIG_E = ("Senoide de 1 kHz, 40 dB SPL (RMS), 2 s, campo livre", "1 kHz sine, 40 dB SPL (RMS), 2 s, free field")
tol, tt = rel(0.02, 1.0)
case(G, ("Loudness", "Loudness"), "ECMA-418-2: 1 sone_HMS = 1 kHz sine, 40 dB SPL, free field; Sottek Hearing Model 0.1.13 reference signal", SIG_E, 1.0,
     metric("loudness_ecma", ref40), tol, "sone_HMS", tt)
case(G, ("Tonalidade", "Tonality"), "ECMA-418-2: 1 tu_HMS = 1 kHz sine, 40 dB SPL (reference sinusoid for loudness and tonality, shm_reference_signals)", SIG_E, 1.0,
     metric("tonality_ecma", ref40), tol, "tu_HMS", tt)

# ── A and C weighting, IEC 61672-1 ────────────────────────────────────────────
# Nominal values of the frequency weightings (IEC 61672-1:2013, table 3), dB
A_TABLE = {31.5: -39.4, 63: -26.2, 125: -16.1, 250: -8.6, 500: -3.2, 1000: 0.0, 2000: 1.2, 4000: 1.0, 8000: -1.1, 16000: -6.6}
C_TABLE = {31.5: -3.0, 63: -0.8, 125: -0.2, 250: 0.0, 500: 0.0, 1000: 0.0, 2000: -0.2, 4000: -0.8, 8000: -3.0, 16000: -8.5}
SRC_W = "IEC 61672-1:2013, table 3 (nominal values); the analytic form of annex E"
for curve, table in (("A", A_TABLE), ("C", C_TABLE)):
    G = f"{curve} weighting"
    f = np.array(list(table))
    g = weighting_gain_db(f, curve)
    for fi, gi in zip(f, g):
        case(G, (f"Ponderação {curve} em {fi:g} Hz", f"{curve} weighting at {fi:g} Hz"), SRC_W + " (weighting_gain_db)",
             (f"Resposta analítica em {fi:g} Hz", f"Analytic response at {fi:g} Hz"), table[fi], float(gi), 0.15, "dB",
             "±0.15 dB (the table is rounded; the analytic formula differs from it by up to 0.13 dB)")
    for fs_ in (44100, 48000, 96000):
        t = np.arange(fs_ * 3) / fs_
        worst, where = 0.0, None
        for fi, expect in table.items():
            if fi >= 0.4 * fs_:
                continue
            x = np.sin(2 * np.pi * fi * t)
            y = apply_weighting(x, fs_, curve)
            sl = slice(fs_ // 2, -fs_ // 2)
            gain = 20 * np.log10(np.sqrt(np.mean(y[sl] ** 2)) / np.sqrt(np.mean(x[sl] ** 2)))
            if abs(gain - expect) >= worst:
                worst, where = abs(gain - expect), (fi, gain, expect)
        case(G, (f"Filtro aplicado a {fs_} Hz: maior desvio", f"Applied filter at {fs_} Hz: worst deviation"),
             SRC_W + " (apply_weighting, the filter used on the signal)",
             (f"Senoides das frequências da tabela até 0,4 fs, 3 s; maior desvio em {where[0]:g} Hz", f"Sines at the table frequencies up to 0.4 fs, 3 s; worst deviation at {where[0]:g} Hz"),
             0.0, worst, 0.2, "dB", "±0.2 dB (inside every class 1 tolerance)")

# ── 1/3-octave bands, IEC 61260-1 ─────────────────────────────────────────────
G = "1/3-octave IEC 61260-1"
SRC_O = "IEC 61260-1:2014, class 1 filters, base 10"


def level_db(x, fs, label):
    return 20 * np.log10(ob.band_rms(x, fs, nominal=[label])[label] + 1e-30)


def sine(f, fs, secs, amp_rms=1.0, fade_s=0.0):
    n = int(fs * secs)
    t = np.arange(n) / fs
    x = amp_rms * np.sqrt(2) * np.sin(2 * np.pi * f * t + 0.3)
    m = int(fade_s * fs)
    if m > 1:
        ramp = np.sin(0.5 * np.pi * np.arange(m) / m) ** 2
        x[:m] *= ramp
        x[-m:] *= ramp[::-1]
    return x


def burst(f, fm, fs):
    f1, f2 = ob.band_edges_hz(fm)
    fd = 12.0 / (f2 - f1)
    return sine(f, fs, 2 * fd + 1.0, fade_s=fd)


sig = sine(1000.0, FS, 3.0, 0.5)
case(G, ("Tom em 1 kHz (meia banda)", "Mid-band 1 kHz tone"), SRC_O + ": a tone at the mid-band frequency reads its own level",
     ("Senoide de 1 kHz, 0,5 RMS (−6,02 dBFS), 3 s", "1 kHz sine, 0.5 RMS (-6.02 dBFS), 3 s"), 20 * np.log10(0.5),
     20 * np.log10(ob.band_rms(sig, FS)[1000]), 0.1, "dBFS")
worst = 0.0
for label, fm in zip(ob.NOMINAL_CENTRES_HZ, ob.exact_centres_hz()):
    if ob.band_edges_hz(fm)[1] >= FS / 2 * 0.98:
        continue
    secs = max(4.0, 12.0 / (ob.band_edges_hz(fm)[1] - ob.band_edges_hz(fm)[0]))
    worst = max(worst, abs(level_db(sine(fm, FS, secs, 0.5), FS, label) - 20 * np.log10(0.5)))
case(G, ("Tom na frequência exata de cada banda", "Tone at the exact mid-band frequency of every band"), SRC_O,
     ("Senoide em cada frequência central exata (base 10), 0,5 RMS; maior desvio entre as bandas", "Sine at each exact mid-band frequency (base 10), 0.5 RMS; worst deviation over the bands"),
     0.0, worst, 0.1, "dB")
sr = 48000
x = sine(1000.0, sr, 3.0, 0.5)
res = svc.compute_octave_bands(entry(x, sr, cal=2.0), "Z")
v = res["levels_db"][res["centres_hz"].index(1000)]
case(G, ("Calibrado: 1 Pa em 1 kHz", "Calibrated: 1 Pa at 1 kHz"), "Definition of dB SPL: 1 Pa RMS = 93.98 dB re 20 µPa (compute_octave_bands, the function of the app)",
     ("Senoide de 1 kHz, 0,5 RMS com calibração de 2 Pa por fundo de escala (1 Pa RMS)", "1 kHz sine, 0.5 RMS with calibration 2 Pa per full scale (1 Pa RMS)"),
     20 * np.log10(1.0 / P0), v, 0.1, "dB SPL")
sigma = 0.1
noise = sigma * np.random.default_rng(1).standard_normal(48000 * 60)
r = ob.band_rms(noise, 48000)
total = 10 * np.log10(sum(v_ * v_ for v_ in r.values() if v_ is not None))
f_lo = ob.band_edges_hz(ob.exact_centres_hz()[0])[0]
f_hi = ob.band_edges_hz(ob.exact_centres_hz()[-1])[1]
broad = 10 * np.log10(sigma ** 2 * (f_hi - f_lo) / 24000.0)
case(G, ("Ruído branco: soma das bandas", "White noise: sum of the bands"), SRC_O + ": the bands add up to the broadband level over the same span (Parseval)",
     ("Ruído branco gaussiano, σ = 0,1, 60 s; nível da soma das bandas contra a variância na faixa 17,8 Hz a 22,4 kHz", "Gaussian white noise, sigma = 0.1, 60 s; level of the sum of the bands against the variance over the span of the bands"),
     broad, total, 0.2, "dB")
worst = 0.0
for k, (label, fm) in enumerate(zip(ob.NOMINAL_CENTRES_HZ, ob.exact_centres_hz())):
    if k == len(ob.NOMINAL_CENTRES_HZ) - 1:
        break
    edge = ob.band_edges_hz(fm)[1]
    if ob.band_edges_hz(fm * ob.G10 ** (1 / 3))[1] >= 48000 / 2 * 0.98:
        continue
    secs = max(4.0, 12.0 / (ob.band_edges_hz(fm)[1] - ob.band_edges_hz(fm)[0]))
    r2 = ob.band_rms(sine(edge, 48000, secs, 1.0), 48000, nominal=[label, ob.NOMINAL_CENTRES_HZ[k + 1]])
    worst = max(worst, abs(10 * np.log10(sum(v_ * v_ for v_ in r2.values()))))
case(G, ("Tom na fronteira entre duas bandas", "Tone at the edge between two bands"), SRC_O + ": the energy of the two neighbouring bands adds up to the true level",
     ("Senoide na frequência limite superior de cada banda, 1 RMS; maior desvio da soma das duas bandas vizinhas", "Sine at the upper edge of each band, 1 RMS; worst deviation of the sum of the two neighbouring bands from 0 dB"),
     0.0, worst, 0.5, "dB")

# Class 1 limits on the relative attenuation (dB), at fs = 48 kHz, tones through the whole chain. The limits were typed from memory
# (see test_octave_iec.py): rows from G^1 up are listed as pending verification by the author.
G_ = 10.0 ** 0.3
CLASS1 = [(0.0, -0.3, 0.3, True), (1 / 8, -0.3, 0.4, True), (1 / 4, -0.3, 0.6, True), (3 / 8, -0.4, 1.3, True), (1 / 2, 2.0, 5.0, True),
          (1.0, 16.6, np.inf, False), (2.0, 40.5, np.inf, False), (3.0, 60.5, np.inf, False), (4.0, 70.0, np.inf, False)]


def omega_ratio(x, b=3):
    om = (G_ ** x - G_ ** -x) / (G_ ** 0.5 - G_ ** -0.5)
    d = om * (G_ ** (1 / (2 * b)) - G_ ** (-1 / (2 * b)))
    up = (d + np.sqrt(d * d + 4)) / 2
    return 1 / up, up


fs = 48000
margins = {x: 1e9 for x, *_ in CLASS1}
for label, fm in zip(ob.NOMINAL_CENTRES_HZ, ob.exact_centres_hz()):
    if ob.band_edges_hz(fm)[1] >= fs / 2 * 0.98:
        continue
    ref = level_db(burst(fm, fm, fs), fs, label)
    for x, lo, hi, _ in CLASS1:
        for ratio in ((1.0,) if x == 0 else omega_ratio(x)):
            f = fm * ratio
            if f >= fs / 2 * 0.99 or f < 1.0:
                continue
            att = ref - level_db(burst(f, fm, fs), fs, label)
            margins[x] = min(margins[x], att - lo, hi - att)
for x, lo, hi, checked in CLASS1:
    mg = margins[x]
    lim = f"{lo:g} to {hi:g} dB" if np.isfinite(hi) else f"at least {lo:g} dB"
    where = {0.0: "mid-band", 0.5: "band edge"}.get(x, f"Ω = G^{x:g}")
    # the case passes when the smallest margin over all bands and both sides is not negative
    case(G, (f"Máscara classe 1, {where}: menor folga", f"Class 1 mask, {where}: smallest margin"),
         "IEC 61260-1:2014, table of the class 1 limits on the relative attenuation of the octave filter (limits: " + lim + ")",
         (f"Tons através da cadeia completa a 48 kHz em todas as bandas; limite: {lim}; mostra-se a menor folga entre a atenuação medida e o limite",
          f"Tones through the whole chain at 48 kHz in every band; limit: {lim}; the smallest margin between the measured attenuation and the limit is shown"),
         0.0, mg, 0.0, "dB",
         "margin ≥ 0 dB", mode="min", note=None if checked else
         ("Limite digitado de memória: aguardando conferência com a norma pelo autor.", "Limit typed from memory: pending verification against the standard by the author."),
         source_checked=checked)

# ── Spectrum ──────────────────────────────────────────────────────────────────
G = "Spectrum"
t = np.arange(FS * 6) / FS
cal = 2.0 * np.sqrt(2.0)
x94 = 0.5 * np.sin(2 * np.pi * 1000.0 * t)               # 0.5 FS x 2 sqrt(2) Pa/FS = sqrt(2) Pa peak = 1 Pa RMS = 93.98 dB
SIG_S = ("Senoide de 1 kHz de 1 Pa RMS (94 dB SPL), calibrada, 6 s", "1 kHz sine of 1 Pa RMS (94 dB SPL), calibrated, 6 s")
r = svc.compute_spectrum(entry(x94, FS, cal), params={"nperseg": 4096, "window": "flattop"})
case(G, ("Seno de 94 dB SPL, janela flat-top", "94 dB SPL sine, flat-top window"), "Definition of dB SPL (1 Pa RMS = 93.98 dB re 20 µPa); spectrum scaling = RMS level of each line",
     SIG_S, 20 * np.log10(1.0 / P0), max(r["magnitude_db"]), 0.2, "dB SPL")
f_on = 22 * FS / 1024
r = svc.compute_spectrum(entry(0.5 * np.sin(2 * np.pi * f_on * t), FS, cal), params={"nperseg": 1024})
case(G, ("Seno de 94 dB SPL sobre uma linha, janela Hann", "94 dB SPL sine on a line, Hann window"), "Definition of dB SPL; spectrum scaling = RMS level of each line",
     ("Senoide de 1031,25 Hz (linha 22 de 1024 pontos) de 1 Pa RMS", "1031.25 Hz sine (line 22 of 1024 points) of 1 Pa RMS"), 20 * np.log10(1.0 / P0), max(r["magnitude_db"]), 0.2, "dB SPL")
r = svc.compute_spectrum(entry(np.sin(2 * np.pi * f_on * t), FS, None), params={"nperseg": 1024})
case(G, ("Seno de fundo de escala sem calibração", "Full-scale sine, uncalibrated"), "Convention of the app: a full-scale sine reads 0 dBFS",
     ("Senoide de amplitude 1 (fundo de escala), sem calibração", "Sine of amplitude 1 (full scale), no calibration"), 0.0, max(r["magnitude_db"]), 0.2, "dBFS")
sigma = 0.1
noise = sigma * np.random.default_rng(3).standard_normal(FS * 30)
r = svc.compute_spectrum(entry(noise, FS, 3.0), params={"scaling": "psd"})
f_ = np.array(r["freqs"])
y = np.array(r["magnitude_db"])
band = (f_ > 200) & (f_ < 20000)
case(G, ("Ruído branco: nível da DEP", "White noise: PSD level"), "Parseval: the PSD of white noise of variance σ² is σ²/(fs/2) per hertz (one-sided)",
     ("Ruído branco gaussiano, σ = 0,1 de fundo de escala × 3 Pa, 30 s, escala DEP", "Gaussian white noise, sigma = 0.1 full scale x 3 Pa, 30 s, PSD scaling"),
     10 * np.log10((sigma * 3.0) ** 2 / (FS / 2) / P0 ** 2), float(np.mean(y[band])), 0.5, "dB re (20 µPa)²/Hz")
rng = np.random.default_rng(4)
x2 = 0.2 * rng.standard_normal(FS * 10) + 0.3 * np.sin(2 * np.pi * 440.3 * np.arange(FS * 10) / FS)
ms = float(np.mean((x2 * 5.0) ** 2))
r = svc.compute_spectrum(entry(x2, FS, 5.0), params={"scaling": "psd", "nperseg": 2048})
f_ = np.array(r["freqs"])
psd = P0 ** 2 * 10 ** (np.array(r["magnitude_db"]) / 10)
case(G, ("Parseval: integral da DEP", "Parseval: integral of the PSD"), "Parseval's theorem: the integral of the one-sided PSD equals the mean square (variance) of the signal",
     ("Ruído mais tom de 440,3 Hz, calibrado, 10 s; integral da DEP dividida pelo valor quadrático médio", "Noise plus a 440.3 Hz tone, calibrated, 10 s; integral of the PSD divided by the mean square"),
     1.0, float(np.sum(psd) * (f_[1] - f_[0]) / ms), 0.01, "ratio", "±1 %")
r = svc.compute_spectrum(entry(x2, FS, 5.0), params={"scaling": "spectrum", "nperseg": 2048})
lines = P0 ** 2 * 10 ** (np.array(r["magnitude_db"]) / 10)
case(G, ("Parseval: soma das linhas", "Parseval: sum of the lines"), "Parseval's theorem: the sum of the line powers equals the mean square times the noise bandwidth of the window in bins",
     ("O mesmo sinal, escala de espectro (nível RMS por linha); soma das linhas dividida por valor quadrático médio × ENBW em bins", "The same signal, spectrum scaling (RMS level per line); sum of the lines divided by mean square x ENBW in bins"),
     1.0, float(np.sum(lines) / (ms * r["params"]["enbw_hz"] / r["params"]["df_hz"])), 0.01, "ratio", "±1 %")

# ── Sound pressure levels ─────────────────────────────────────────────────────
G = "Sound pressure levels"
SRC_L = "IEC 61672-1:2013; dB SPL: 1 Pa RMS = 93.98 dB re 20 µPa"
L94 = 20 * np.log10(1.0 / P0)


def levels(x, cal_pa=1.0):
    return svc._signal_stats(x, FS, cal_pa)["levels"]


x = np.sqrt(2) * np.sin(2 * np.pi * 1000 * np.arange(FS * 3) / FS)        # 1 Pa RMS in Pa (calibration 1)
lv = levels(x)
SIG_P = ("Senoide de 1 kHz de 1 Pa RMS, 3 s", "1 kHz sine of 1 Pa RMS, 3 s")
case(G, ("LZeq de um tom de 94 dB", "LZeq of a 94 dB tone"), SRC_L, SIG_P, L94, lv["lzeq"], 0.05, "dB")
case(G, ("LAeq de um tom de 1 kHz", "LAeq of a 1 kHz tone"), SRC_L + "; A weighting is 0 dB at 1 kHz", SIG_P, L94, lv["laeq"], 0.1, "dB")
x100 = np.sqrt(2) * np.sin(2 * np.pi * 100 * np.arange(FS * 3) / FS)
case(G, ("LAeq de um tom de 100 Hz", "LAeq of a 100 Hz tone"), SRC_L + "; A weighting at 100 Hz = -19.1 dB (table 3)",
     ("Senoide de 100 Hz de 1 Pa RMS, 3 s", "100 Hz sine of 1 Pa RMS, 3 s"), L94 - 19.1, levels(x100)["laeq"], 0.2, "dB")
case(G, ("Lpeak de um tom de 94 dB", "Lpeak of a 94 dB tone"), "Peak level of a sine = RMS level + 3.01 dB (peak = √2 × RMS)", SIG_P, L94 + 20 * np.log10(np.sqrt(2)), lv["lpeak"], 0.05, "dB")
tau = 0.125
n_b = int(tau * FS)
burst_x = np.concatenate([np.zeros(FS // 2), np.sqrt(2) * np.sin(2 * np.pi * 1000 * np.arange(n_b) / FS), np.zeros(FS // 2)])
case(G, ("Resposta Fast a um degrau de 125 ms", "Fast response to a 125 ms step"),
     "IEC 61672-1:2013, exponential time weighting F (τ = 125 ms): the mean square after a step of duration τ is 1 − e^(−1) of its final value",
     ("Rajada de 1 kHz de 1 Pa RMS e 125 ms, precedida e seguida de silêncio; LZmax", "125 ms burst of a 1 kHz tone of 1 Pa RMS, silence before and after; LZmax"),
     L94 + 10 * np.log10(1 - np.exp(-1)), levels(burst_x)["lzmax"], 0.15, "dB")
case(G, ("Resposta Fast a um tom contínuo", "Fast response to a continuous tone"),
     "IEC 61672-1:2013, time weighting F: after many time constants the level equals the steady level (1 − e^(−24) at 3 s)", SIG_P, L94, lv["lzmax"], 0.05, "dB")

# ── Time-weighted levels (sound level meter, IEC 61672-1) ─────────────────────
G = "Time-weighted levels"
from psychoacoustics import levels as lvmod                               # noqa: E402
SRC_T = "IEC 61672-1:2013, 5.8-5.9: exponential time weighting, tone-burst response δref = 10·log10(1 − e^(−Tb/τ)) relative to the steady level"


def lv_metric(key, x):
    r = svc._dispatch_metric(np.asarray(x, dtype=np.float64), FS, key)
    if r.get("error"):
        print("     error:", r["error"])
        return None
    return r


steady4k = lv_metric("level_laf", tone(4000, 94, 3.0))["levels"]["lmax"]
steady4k_s = lv_metric("level_las", tone(4000, 94, 6.0))["levels"]["lmax"]
for tw, key, tb, ref_steady in (("F", "level_laf", 0.2, steady4k), ("F", "level_laf", 0.01, steady4k), ("S", "level_las", 0.5, steady4k_s), ("S", "level_las", 0.02, steady4k_s)):
    x = np.zeros(FS * 4)
    b = tone(4000, 94, tb)
    x[FS:FS + b.size] = b
    r = lv_metric(key, x)
    expect = 10 * np.log10(1 - np.exp(-tb / lvmod.TAU[tw]))
    case(G, (f"Rajada de {tb * 1000:g} ms, ponderação {tw}", f"{tb * 1000:g} ms tone burst, time weighting {tw}"), SRC_T,
         (f"Rajada de 4 kHz de {tb * 1000:g} ms em silêncio; LA{tw}max menos o LA{tw}max do tom contínuo", f"4 kHz burst of {tb * 1000:g} ms in silence; LA{tw}max minus LA{tw}max of the steady tone"),
         expect, None if r is None else r["levels"]["lmax"] - ref_steady, 0.1, "dB")

for tw, key in (("F", "level_laf"), ("S", "level_las")):
    x = np.concatenate([tone(1000, 94, 6.0), np.zeros(FS * 3)])
    r = lv_metric(key, x)
    t = np.asarray(r["time_data"]["t"])
    v = np.asarray(r["time_data"]["values"], dtype=float)
    span = (t > 6.0 + 0.05) & (t < 6.0 + (0.5 if tw == "F" else 2.0))           # a stretch of the decay well above the floor
    slope = -np.polyfit(t[span], v[span], 1)[0]
    case(G, (f"Taxa de decaimento, ponderação {tw}", f"Decay rate, time weighting {tw}"),
         "IEC 61672-1:2013, 5.8.2: the exponential decay of a time-weighted level is 10·log10(e)/τ dB/s (34.7 dB/s for F, 4.3 dB/s for S)",
         ("Tom de 1 kHz de 94 dB por 6 s, depois silêncio; inclinação de LA(t) no decaimento", "1 kHz tone of 94 dB for 6 s, then silence; slope of LA(t) during the decay"),
         10 * np.log10(np.e) / lvmod.TAU[tw], slope, 0.1 if tw == "F" else 0.02, "dB/s")

x = np.concatenate([tone(1000, 80, 4.0), tone(1000, 60, 16.0)])
r = lv_metric("level_laf", x)
SIG_LN = ("Tom de 1 kHz: 4 s a 80 dB e 16 s a 60 dB (20 % e 80 % do tempo)", "1 kHz tone: 4 s at 80 dB and 16 s at 60 dB (20 % and 80 % of the time)")
case(G, ("L10 de um sinal em dois níveis", "L10 of a two-level signal"), "Definition of LN: the level exceeded in N % of the time (80 dB is exceeded 20 % of the time)", SIG_LN, 80.0, r["levels"]["l10"], 0.1, "dB")
case(G, ("L90 de um sinal em dois níveis", "L90 of a two-level signal"), "Definition of LN: the level exceeded in N % of the time", SIG_LN, 60.0, r["levels"]["l90"], 0.1, "dB")
case(G, ("LAeq de um sinal em dois níveis", "LAeq of a two-level signal"), "IEC 61672-1:2013, 3.9: time-averaged level = 10·log10 of the mean square; 10·log10(0.2·10^8 + 0.8·10^6) = 73.18 dB",
     SIG_LN, 10 * np.log10(0.2 * 1e8 + 0.8 * 1e6), r["levels"]["laeq"], 0.02, "dB")
case(G, ("SEL de 1 s a 94 dB", "SEL of 1 s at 94 dB"), "IEC 61672-1:2013, 3.13: sound exposure level LAE = LAeq,T + 10·log10(T / 1 s)",
     ("Tom de 1 kHz de 1 Pa RMS, 4 s (LAE = 94 + 6,02 dB)", "1 kHz tone of 1 Pa RMS, 4 s (LAE = 94 + 6.02 dB)"),
     20 * np.log10(1 / P0) + 10 * np.log10(4.0), lv_metric("level_laf", tone(1000, 20 * np.log10(1 / P0), 4.0))["levels"]["sel"], 0.03, "dB")

# ── Modulation spectrum ───────────────────────────────────────────────────────
G = "Modulation spectrum"
SRC_M = "Definition of amplitude modulation: (1 + m·cos 2πfm t)·sin 2πfc t has modulation depth m at fm"


def am_m(fc, fm, m, spl, dur):
    t = np.arange(int(dur * FS)) / FS
    x = (1 + m * np.cos(2 * np.pi * fm * t)) * np.sin(2 * np.pi * fc * t)
    return x / np.sqrt(np.mean(x ** 2)) * P0 * 10 ** (spl / 20)


for fc, fm, m in ((1000, 4, 1.0), (1000, 4, 0.5), (4000, 70, 0.5), (4000, 70, 1.0)):
    r = lv_metric("modulation_spectrum", am_m(fc, fm, m, 60, 6.0))
    sig = (f"Tom de {fc / 1000:g} kHz, 60 dB, modulado em amplitude a {fm} Hz com m = {m:g}, 6 s", f"{fc / 1000:g} kHz tone, 60 dB, amplitude-modulated at {fm} Hz with m = {m:g}, 6 s")
    case(G, (f"Profundidade, fc = {fc} Hz, fm = {fm} Hz, m = {m:g}", f"Depth, fc = {fc} Hz, fm = {fm} Hz, m = {m:g}"), SRC_M, sig, m, r["global"], 0.03, "")
    if m == 1.0:
        case(G, (f"Frequência do pico, fc = {fc} Hz, fm = {fm} Hz", f"Peak frequency, fc = {fc} Hz, fm = {fm} Hz"), SRC_M, sig, fm, r["peak_fm_hz"], 0.25, "Hz",
             tol_text="±0.25 Hz (one bin of the 4 s blocks)")
r = lv_metric("modulation_spectrum", tone(1000, 60, 6.0))
case(G, ("Tom sem modulação", "Unmodulated tone"), "An unmodulated tone has a constant envelope: m = 0",
     ("Senoide de 1 kHz, 60 dB, 6 s", "1 kHz sine, 60 dB, 6 s"), 0.0, r["global"], 0.01, "")

# ── Aures tonality ────────────────────────────────────────────────────────────
G = "Aures tonality"
SRC_A = "Aures (1985), Acustica 59, 130-141: a 1 kHz tone of 60 dB SPL has a tonality of 1 t.u."
for f_, spl_ in ((1000, 60), (1002, 60)):
    tol_, tt_ = rel(0.02, 1.0)
    case(G, (f"Tom de {f_} Hz, {spl_} dB", f"{f_} Hz tone, {spl_} dB"), SRC_A,
         (f"Senoide de {f_} Hz, {spl_} dB SPL, 3 s", f"{f_} Hz sine, {spl_} dB SPL, 3 s"), 1.0, metric("tonality_aures", tone(f_, spl_, 3.0)), tol_, "tu", tol_text=tt_,
         note=None if f_ == 1000 else ("Fora de uma raia do espectro (resolução de 4 Hz): o valor não deve depender de onde o tom cai entre duas raias.",
                                       "Off a spectral line (4 Hz resolution): the value must not depend on where the tone falls between two lines."))
_wn = np.random.default_rng(21).standard_normal(3 * FS)
case(G, ("Ruído branco, 60 dB", "White noise, 60 dB"), "Aures (1985): with no tonal component the loudness weighting w_Gr = 1 − N_noise/N is 0, so K = 0",
     ("Ruído branco gaussiano, 60 dB SPL, 3 s", "Gaussian white noise, 60 dB SPL, 3 s"), 0.0, metric("tonality_aures", _wn / np.sqrt(np.mean(_wn ** 2)) * P0 * 1e3), 0.05, "tu")

# ── Tonal audibility (ISO/TS 20065) ──────────────────────────────────────────
G = "Tonal audibility"
from psychoacoustics import tonal_audibility as tamod                     # noqa: E402
SRC_TA = ("ISO/TS 20065:2022, 5.2-5.3: delta_L = L_T - L_G - a_v, with L_G the level of the masking noise in the critical band "
          "delta_fc = 25 + 75 (1 + 1.4 (fT/1 kHz)^2)^0.69 and a_v = -2 - lg(1 + (fT/502 Hz)^2.5)")
_rng_ta = np.random.default_rng(31)
for f_, lt_ in ((250, 50), (1000, 50), (1000, 40), (4000, 45)):
    _t = np.arange(12 * FS) / FS
    _w = _rng_ta.standard_normal(_t.size)
    _x = _w / np.sqrt(np.mean(_w ** 2)) * P0 * 1e3 + np.sqrt(2) * P0 * 10 ** (lt_ / 20) * np.sin(2 * np.pi * f_ * _t)
    _dfc = float(tamod.critical_band(f_)[0])
    _exp = lt_ - (60 - 10 * np.log10((FS / 2) / _dfc)) - float(tamod.masking_index(f_))
    case(G, (f"Tom de {f_} Hz, {lt_} dB, em ruído branco de 60 dB", f"{f_} Hz tone, {lt_} dB, in 60 dB white noise"), SRC_TA,
         (f"Senoide de {f_} Hz ({lt_} dB SPL) + ruído branco gaussiano (60 dB SPL até 24 kHz), 12 s: quatro espectros de 3 s",
          f"{f_} Hz sine ({lt_} dB SPL) + Gaussian white noise (60 dB SPL up to 24 kHz), 12 s: four 3 s spectra"),
         _exp, metric("tonal_audibility", _x), 1.0, "dB", source_checked=False,
         note=("O esperado sai da definição: L_G = 60 − 10·lg(24 000 Hz / Δfc). A iteração de 5.3.2 tira as raias do ruído mais de 6 dB acima da média, "
               "o que baixa L_S alguns décimos de dB: daí a tolerância de 1 dB. A fórmula de a_v é a da DIN 45681 e da ISO 1996-2 anexo C; ela não foi "
               "lida no texto completo da ISO/TS 20065 (só num extrato), por isso a fonte está marcada como não verificada.",
               "The expectation follows from the definition: L_G = 60 − 10·lg(24 000 Hz / Δfc). The iteration of 5.3.2 drops the noise lines more than 6 dB "
               "above the mean, which lowers L_S by a few tenths of a dB: hence the 1 dB tolerance. The formula of a_v is the one of DIN 45681 and "
               "ISO 1996-2 annex C; it was not read in the full text of ISO/TS 20065 (only an extract), so the source is marked as not checked."))

# ── Binaural combination (ECMA-418-2) ───────────────────────────────────────
G = "Binaural ECMA-418-2"
from psychoacoustics.binaural import binaural_metric as _binm             # noqa: E402
SRC_B = ("ECMA-418-2:2025, 8.1.5 Formula (118) and 7.1.11 Formula (112): X'_B(l, z) = sqrt((X'_L(l, z)^2 + X'_R(l, z)^2) / 2), "
         "so equal ears give the value of one ear and a silent ear gives 1/sqrt(2) of the other")
_tb = np.arange(int(1.5 * FS)) / FS
_x40 = tone(1000, 40, 1.5)
_am = am_ref(1000, 70, 60, 1.5)
for key_, sig_, name_, unit_ in (("loudness_ecma", _x40, ("Tom de 1 kHz, 40 dB", "1 kHz tone, 40 dB"), "sone"),
                                 ("roughness_ecma", _am, ("Tom de 1 kHz, 60 dB, AM 70 Hz", "1 kHz tone, 60 dB, AM 70 Hz"), "asper")):
    t0_ = time.time()
    same = _binm(np.stack([sig_, sig_], 1), FS, key_)
    one = _binm(np.stack([sig_, np.zeros_like(sig_)], 1), FS, key_)
    print(f"     ({key_} binaural: {time.time() - t0_:.1f} s)")
    case(G, (f"{name_[0]} nos dois ouvidos: binaural / um ouvido", f"{name_[1]} at both ears: binaural / one ear"), SRC_B,
         (f"{name_[0]}, 1,5 s, o mesmo sinal nos canais L e R", f"{name_[1]}, 1.5 s, the same signal in channels L and R"),
         1.0, same["global"] / same["ears"]["L"], 0.01, "")
    case(G, (f"{name_[0]} só no ouvido esquerdo: binaural / esquerdo", f"{name_[1]} at the left ear only: binaural / left"), SRC_B,
         (f"{name_[0]}, 1,5 s, canal R em silêncio", f"{name_[1]}, 1.5 s, channel R silent"),
         1 / np.sqrt(2), one["global"] / one["ears"]["L"], 0.01, "")

# ── TNR and PR (ECMA-74 Annex D) ──────────────────────────────────────────────
G = "TNR and PR (ECMA-74)"
from mosqito.sq_metrics.tonality.tone_to_noise_ecma._critical_band import (   # noqa: E402
    _critical_band as _cb, _lower_critical_band as _lcb, _upper_critical_band as _ucb)
SRC_TNR = ("ECMA-74, Annex D.8: TNR = L_tone − L_noise, with L_noise the noise in the critical band delta_fc = 25 + 75 (1 + 1.4 (f/1 kHz)^2)^0.69 "
           "around the tone, so for white noise of spectrum level N: TNR = L_tone − N − 10 lg delta_fc")
SRC_PR = ("ECMA-74, Annex D.9: PR = 10 lg W_M − 10 lg((W_L + W_U)/2) over the critical band of the tone and its two neighbours "
          "(below 171.4 Hz the lower band is scaled to 100 Hz); band edges of D.10")
_rng_tn = np.random.default_rng(3)


def _tone_noise(f0, lt, ns, secs=10):
    t = np.arange(secs * FS) / FS
    w = _rng_tn.standard_normal(t.size) * np.sqrt(P0 ** 2 * 10 ** (ns / 10) * FS / 2)
    return np.sqrt(2) * P0 * 10 ** (lt / 20) * np.sin(2 * np.pi * f0 * t) + w


def _value_at(r, f0):
    if r is None or r.get("error") or not r["x_axis"]:
        return None
    fr = np.array(r["x_axis"])
    i = int(np.argmin(np.abs(fr - f0)))
    return float(r["y_axis"][i]) if abs(fr[i] - f0) < 5 else None


for f0, lt, ns in ((1000, 70, 30), (500, 70, 30), (3000, 70, 30), (125, 75, 40)):
    x_ = _tone_noise(f0, lt, ns)
    sig_ = (f"Senoide de {f0} Hz ({lt} dB SPL) + ruído branco de {ns} dB/Hz, 10 s", f"{f0} Hz sine ({lt} dB SPL) + white noise of {ns} dB/Hz, 10 s")
    a_, b_ = _cb(f0)
    w_t, w_n = 10 ** (lt / 10), 10 ** (ns / 10)
    exp_tnr = lt - ns - 10 * np.log10(25 + 75 * (1 + 1.4 * (f0 / 1000) ** 2) ** 0.69)
    case(G, (f"TNR de um tom de {f0} Hz", f"TNR of a {f0} Hz tone"), SRC_TNR, sig_, exp_tnr,
         _value_at(svc._dispatch_metric(x_, FS, "tnr_ecma"), f0), 0.5, "dB",
         note=("O MoSQITo 1.2.1 dá 2,8 dB neste caso (o tom medido por uma única raia); o PySQA corrige isso (issue #35).",
               "MoSQITo 1.2.1 gives 2.8 dB here (the tone taken from a single FFT line); PySQA corrects it (issue #35).") if f0 == 500 else None)
    l1, l2 = _lcb(f0)
    u1, u2 = _ucb(f0)
    w_l = w_n * (100 if f0 <= 171.4 else (l2 - l1))
    exp_pr = 10 * np.log10(w_t + w_n * (b_ - a_)) - 10 * np.log10((w_l + w_n * (u2 - u1)) / 2)
    case(G, (f"PR de um tom de {f0} Hz", f"PR of a {f0} Hz tone"), SRC_PR, sig_, exp_pr,
         _value_at(svc._dispatch_metric(x_, FS, "pr_ecma"), f0), 0.5, "dB", source_checked=False,
         note=("As bordas das bandas vizinhas (D.10) vêm das equações citadas pelo MoSQITo e ainda não foram lidas no texto da ECMA-74. "
               "O MoSQITo 1.2.1 dá ~3 dB a mais neste caso (a banda inferior fica abaixo de 89,1 Hz e era somada vazia).",
               "The edges of the neighbouring bands (D.10) come from the equations MoSQITo cites and were not read in the text of ECMA-74 yet. "
               "MoSQITo 1.2.1 gives ~3 dB more here (the lower band lies below 89.1 Hz and was summed empty).") if f0 == 125 else
         ("As bordas das bandas vizinhas (D.10) vêm das equações citadas pelo MoSQITo e ainda não foram lidas no texto da ECMA-74; "
          "para ruído branco elas mudam o PR em poucos décimos de dB.",
          "The edges of the neighbouring bands (D.10) come from the equations MoSQITo cites and were not read in the text of ECMA-74 yet; "
          "for white noise they move the PR by a few tenths of a dB."))



def _exp_tnr(f0, levels, ns):
    """TNR of Annex D.8 for tones of *levels* (dB, summed as one tone) in white noise of spectrum level *ns*."""
    return 10 * np.log10(sum(10 ** (lv / 10) for lv in levels)) - ns - 10 * np.log10(25 + 75 * (1 + 1.4 * (f0 / 1000) ** 2) ** 0.69)


def _exp_pr(f0, levels, ns):
    """PR of Annex D.9: the tones and the noise of the middle band against the mean of the two neighbouring bands."""
    a_, b_ = _cb(f0)
    l1, l2 = _lcb(f0)
    u1, u2 = _ucb(f0)
    w_n = 10 ** (ns / 10)
    w_l = w_n * (100 if f0 <= 171.4 else (l2 - l1))
    return 10 * np.log10(sum(10 ** (lv / 10) for lv in levels) + w_n * (b_ - a_)) - 10 * np.log10((w_l + w_n * (u2 - u1)) / 2)


def _crit(kind, f0):
    """Prominence criterion of Annex D: TNR 8 dB (+ 8.33 lg(1000/f) below 1 kHz), PR 9 dB (+ 10 lg(1000/f) up to 1 kHz)."""
    if kind == "tnr":
        return 8 + 8.33 * np.log10(1000 / f0) if f0 < 1000 else 8.0
    return 9 + 10 * np.log10(1000 / f0) if f0 <= 1000 else 9.0


def _prominent_at(r, f0):
    if r is None or r.get("error") or not r["x_axis"]:
        return None
    fr = np.array(r["x_axis"])
    i = int(np.argmin(np.abs(fr - f0)))
    return float(bool(r["prominent"][i])) if abs(fr[i] - f0) < 5 else None


SRC_CRIT = ("ECMA-74, Annex D.8 and D.9: a tone is prominent when TNR ≥ 8 dB (f ≥ 1 kHz) or 8 + 8.33 lg(1000/f) dB (f < 1 kHz), "
            "or when PR ≥ 9 dB (f > 1 kHz) or 9 + 10 lg(1000/f) dB (f ≤ 1 kHz)")
_PR_NOTE = ("As bordas das bandas vizinhas (D.10) vêm das equações citadas pelo MoSQITo e ainda não foram lidas no texto da ECMA-74.",
            "The edges of the neighbouring bands (D.10) come from the equations MoSQITo cites and were not read in the text of ECMA-74 yet.")

# The whole range of the tone search (89.1 Hz to 11.2 kHz): tones 10 dB above the TNR criterion in white noise of 30 dB/Hz.
for f0 in (100, 200, 315, 2000, 5000, 8000, 10000):
    lt = 30 + 10 * np.log10(25 + 75 * (1 + 1.4 * (f0 / 1000) ** 2) ** 0.69) + _crit("tnr", f0) + 10
    x_ = _tone_noise(f0, lt, 30)
    sig_ = (f"Senoide de {f0} Hz ({lt:.1f} dB SPL) + ruído branco de 30 dB/Hz, 10 s",
            f"{f0} Hz sine ({lt:.1f} dB SPL) + white noise of 30 dB/Hz, 10 s")
    case(G, (f"TNR de um tom de {f0} Hz", f"TNR of a {f0} Hz tone"), SRC_TNR, sig_, _exp_tnr(f0, [lt], 30),
         _value_at(svc._dispatch_metric(x_, FS, "tnr_ecma"), f0), 0.5, "dB")
    case(G, (f"PR de um tom de {f0} Hz", f"PR of a {f0} Hz tone"), SRC_PR, sig_, _exp_pr(f0, [lt], 30),
         _value_at(svc._dispatch_metric(x_, FS, "pr_ecma"), f0), 0.5, "dB", source_checked=False, note=_PR_NOTE)

# The prominence decision 2 dB above and 2 dB below the criterion (expected 1 = prominent, 0 = not prominent).
for kind, name_, exp_fn in (("tnr", "TNR", _exp_tnr), ("pr", "PR", _exp_pr)):
    for f0 in (200, 2000):
        for d_ in (2, -2):
            # tone level that gives the criterion + d_: fixed-point steps on the exact formula (it grows about 1 dB per dB of tone)
            lt = 60.0
            for _ in range(20):
                lt += (_crit(kind, f0) + d_) - exp_fn(f0, [lt], 30)
            x_ = _tone_noise(f0, lt, 30)
            up = d_ > 0
            case(G, (f"{name_} {'2 dB acima' if up else '2 dB abaixo'} do critério, {f0} Hz: "
                     f"{'proeminente' if up else 'não proeminente'}",
                     f"{name_} 2 dB {'above' if up else 'below'} the criterion, {f0} Hz: {'prominent' if up else 'not prominent'}"),
                 SRC_CRIT,
                 (f"Senoide de {f0} Hz ({lt:.1f} dB SPL) + ruído branco de 30 dB/Hz, 10 s; {name_} esperado {exp_fn(f0, [lt], 30):.1f} dB, "
                  f"critério {_crit(kind, f0):.1f} dB",
                  f"{f0} Hz sine ({lt:.1f} dB SPL) + white noise of 30 dB/Hz, 10 s; expected {name_} {exp_fn(f0, [lt], 30):.1f} dB, "
                  f"criterion {_crit(kind, f0):.1f} dB"),
                 1.0 if up else 0.0, _prominent_at(svc._dispatch_metric(x_, FS, f"{kind}_ecma"), f0), 0, "",
                 tol_text="1 = proeminente, 0 = não / 1 = prominent, 0 = not", source_checked=kind == "tnr",
                 note=None if kind == "tnr" else _PR_NOTE)

# Two tones closer than delta_f = 21 x 10^(1.2 |lg(f/212)|^1.8) Hz count as one tone (D.8); both lie in the middle band of the PR.
for f1, f2 in ((500, 520), (1000, 1030)):
    t = np.arange(10 * FS) / FS
    x_ = (_tone_noise(f1, 70, 30) + np.sqrt(2) * P0 * 10 ** (67 / 20) * np.sin(2 * np.pi * f2 * t))
    sig_ = (f"Senoides de {f1} Hz (70 dB SPL) e {f2} Hz (67 dB SPL) + ruído branco de 30 dB/Hz, 10 s",
            f"Sines of {f1} Hz (70 dB SPL) and {f2} Hz (67 dB SPL) + white noise of 30 dB/Hz, 10 s")
    case(G, (f"TNR de dois tons próximos, {f1} e {f2} Hz", f"TNR of two close tones, {f1} and {f2} Hz"),
         SRC_TNR + "; two tones closer than delta_f = 21 x 10^(1.2 |lg(f/212)|^1.8) Hz are summed as one tone", sig_,
         _exp_tnr(f1, [70, 67], 30), _value_at(svc._dispatch_metric(x_, FS, "tnr_ecma"), f1), 0.5, "dB", source_checked=False,
         note=("A fórmula de delta_f vem do código do MoSQITo e ainda não foi lida no texto da ECMA-74.",
               "The delta_f formula comes from MoSQITo's code and was not read in the text of ECMA-74 yet."))
    case(G, (f"PR de dois tons próximos, {f1} e {f2} Hz", f"PR of two close tones, {f1} and {f2} Hz"), SRC_PR, sig_,
         _exp_pr(f1, [70, 67], 30), _value_at(svc._dispatch_metric(x_, FS, "pr_ecma"), f1), 0.5, "dB", source_checked=False,
         note=_PR_NOTE)

# White noise alone: no tone for the TNR, no prominent tone for the PR (the PR lists small noise peaks, all well under 9 dB).
x_ = _tone_noise(1000, -200, 40)
sig_ = ("Ruído branco de 40 dB/Hz, 10 s, sem tom", "White noise of 40 dB/Hz, 10 s, no tone")
r_ = svc._dispatch_metric(x_, FS, "tnr_ecma")
case(G, ("Ruído sem tom: tons encontrados pelo TNR", "Noise without a tone: tones found by the TNR"), SRC_TNR, sig_,
     0, None if r_.get("error") else r_["n_tones"], 0, "", tol_text="0 tons / 0 tones")
r_ = svc._dispatch_metric(x_, FS, "pr_ecma")
case(G, ("Ruído sem tom: tons proeminentes pelo PR", "Noise without a tone: prominent tones by the PR"), SRC_CRIT, sig_,
     0, None if r_.get("error") else r_["n_prominent"], 0, "", tol_text="0 tons / 0 tones")

# The TNR/PR file of MoSQITo: no published values, so only the frequency of the strongest tone is checked.
import soundfile as _sf_tn                              # noqa: E402
from external_files import tnr_pr_442                   # noqa: E402
x_, fs_ = _sf_tn.read(str(tnr_pr_442()), dtype="float64")
sig_ = ("Arquivo white_noise_tone_at_442_Hz.wav do MoSQITo (tom de 442 Hz em ruído branco, 44,1 kHz, 4 s)",
        "MoSQITo file white_noise_tone_at_442_Hz.wav (442 Hz tone in white noise, 44.1 kHz, 4 s)")
for kind, name_ in (("tnr", "TNR"), ("pr", "PR")):
    r_ = svc._dispatch_metric(x_, fs_, f"{kind}_ecma")
    case(G, (f"Arquivo do MoSQITo: tom mais forte pelo {name_}", f"MoSQITo file: strongest tone by the {name_}"),
         "MoSQITo validation file validations/sq_metrics/tonality_tnr_pr/white_noise_tone_at_442_Hz.wav (Apache-2.0): the tone "
         "frequency is the one the file was generated with; the file has no published TNR or PR", sig_,
         442.0, None if r_.get("error") else r_["max_tone_hz"], 1.0, "Hz",
         note=("O arquivo não traz TNR nem PR publicados (os testes do MoSQITo comparam com a própria saída), então só a frequência é conferida.",
               "The file has no published TNR or PR (MoSQITo's tests compare with their own output), so only the frequency is checked."))

# ── Speech Intelligibility Index (ANSI S3.5) ─────────────────────────────────
G = "Speech Intelligibility Index (ANSI S3.5)"
from psychoacoustics import sii as _sii                                   # noqa: E402
SRC_SII = ("ANSI S3.5-1997, clause 4 and Table 3 (one-third octave procedure): test cases of the original C code, as kept in the test suite of "
           "google/speech_intelligibility_index (Apache-2.0), a translation of H. Müsch's program for the ASA working group S3-79")
_ssl = np.array([90, 5] + [40] * 12 + [-10] * 4, float)
_nsl = np.array([10, -10, -10, 75] + [-10] * 10 + [10] * 4, float)
_thr = np.array([90] + [0] * 17, float)
_sig_sii = ("Níveis espectrais dados por banda: fala 90, 5, 40 (×12), −10 (×4) dB; ruído 10, −10, −10, 75, −10 (×10), 10 (×4) dB; "
            "limiar de audição 90 dB HL na banda de 160 Hz",
            "Spectrum levels given per band: speech 90, 5, 40 (×12), −10 (×4) dB; noise 10, −10, −10, 75, −10 (×10), 10 (×4) dB; "
            "hearing threshold 90 dB HL in the 160 Hz band")
case(G, ("Caso 1 do programa de referência", "Reference program, case 1"), SRC_SII, _sig_sii, 0.445,
     _sii.sii_core(_ssl, _nsl, _thr)[0], 0.001, "")
case(G, ("Caso 2: importância das bandas própria", "Case 2: own band importance"), SRC_SII,
     (_sig_sii[0] + "; importância 0,1 nas bandas 10–16 e 0,3 na 17", _sig_sii[1] + "; importance 0.1 in bands 10–16 and 0.3 in band 17"), 0.438,
     _sii.sii_core(_ssl, _nsl, _thr, np.array([0] * 9 + [0.1] * 7 + [0.3, 0]))[0], 0.001, "")
_w = np.random.default_rng(36).standard_normal(10 * FS) * np.sqrt(P0 ** 2 * 10 ** (20 / 10) * FS / 2)
_r = svc._dispatch_metric(_w, FS, "sii_ansi")
_nsl_got = None if _r.get("error") else _r["noise_spectrum_level"]
case(G, ("Nível espectral do ruído medido a partir do áudio (pior banda)", "Noise spectrum level measured from the audio (worst band)"),
     "ANSI S3.5-1997, 3.15: the equivalent noise spectrum level is the noise power per hertz (dB re 20 µPa); white noise of 20 dB/Hz has 20 dB in every band",
     ("Ruído branco gaussiano de 20 dB/Hz (63,8 dB SPL até 24 kHz), 10 s, pelo cálculo do app", "Gaussian white noise of 20 dB/Hz (63.8 dB SPL up to 24 kHz), 10 s, through the app"),
     20.0, None if _nsl_got is None else max(_nsl_got, key=lambda v: abs(v - 20)), 0.5, "dB/Hz",
     note=("O MoSQITo 1.2.1 compara o nível do ruído na banda (aqui 36 a 50 dB) com o espectro da fala em dB/Hz: o SII deste ruído saía 0,04 em vez de 0,50 (issue #36).",
           "MoSQITo 1.2.1 compares the noise band level (36 to 50 dB here) with the speech spectrum in dB/Hz: the SII of this noise came out 0.04 instead of 0.50 (issue #36)."))

# ── Order analysis (#45) ──────────────────────────────────────────────────────
G = "Order analysis"
SRC_ORD = "Definition of the signal: an order k of a shaft turning at n rpm is a sine of frequency k·n/60 Hz; its RMS value is the stated amplitude"
from processing import order_analysis as oa          # noqa: E402
_T = 10.0
_t = np.arange(int(FS * _T)) / FS
_rev = 600.0 / 60.0 * _t + 5400.0 / 60.0 * _t ** 2 / (2 * _T)          # linear run-up 600 -> 6000 rpm, exact angle
_amps = {1.0: 1.0, 2.0: 0.5, 4.5: 0.25}
_x = sum(a * np.sqrt(2) * np.sin(2 * np.pi * o * _rev) for o, a in _amps.items()) + 0.01 * np.random.default_rng(0).standard_normal(_t.size)
_sig = ("Aceleração linear de 600 a 6000 rpm em 10 s; ordens 1, 2 e 4,5 com 1, 0,5 e 0,25 RMS; ruído branco 0,01 RMS",
        "Linear run-up from 600 to 6000 rpm in 10 s; orders 1, 2 and 4.5 of 1, 0.5 and 0.25 RMS; white noise 0.01 RMS")
for _ppr in (1, 60):
    _tach = np.where(np.mod(_rev * _ppr, 1.0) < 0.5, 1.0, -1.0)
    _r = oa.rpm_from_tacho(_tach, FS, _ppr)
    _err = float(np.max(np.abs(_r["rpm"] / (600.0 + 540.0 * _r["t"]) - 1)) * 100)
    case(G, (f"RPM do tacômetro ({_ppr} pulso(s)/rotação): maior erro", f"RPM from the tachometer ({_ppr} pulse(s)/rev): largest error"), SRC_ORD,
         (_sig[0] + f"; tacômetro: onda quadrada de {_ppr} pulso(s) por rotação", _sig[1] + f"; tachometer: square wave of {_ppr} pulse(s) per revolution"),
         0.0, _err, 0.5, "%")
_s = oa.rpm_from_sound(_x, FS, 1.0, 300, 7000)
case(G, ("RPM pelo som (crista da ordem 1): maior erro", "RPM from the sound (ridge of order 1): largest error"), SRC_ORD, _sig,
     0.0, float(np.max(np.abs(_s["rpm"] / (600.0 + 540.0 * _s["t"]) - 1)) * 100), 1.0, "%")
_r = oa.rpm_from_tacho(np.where(np.mod(_rev, 1.0) < 0.5, 1.0, -1.0), FS, 1)
_y, _spr, _ry, _fc = oa.angular_resample(_x, FS, _r["t"], _r["rpm"], 20.0)
_b = oa.order_blocks(_y, _spr, _ry, 0.25, 20.0, 0.5, _fc)
_in = (_b["rpm"] > 900) & (_b["rpm"] < 5700)
for _o, _a in _amps.items():
    _c = oa.level_db(oa.order_cut(_b, _o), 1.0)[_in]
    _exp = 20 * np.log10(_a)
    _worst = float(_c[np.nanargmax(np.abs(_c - _exp))])
    case(G, (f"Corte da ordem {_o:g} ao longo da aceleração (pior passo)", f"Cut of order {_o:g} along the run-up (worst step)"), SRC_ORD, _sig,
         _exp, _worst, 0.1, "dB re 1", note=("Mapa de ordens por reamostragem angular, janela Hann, Δordem 0,25; entre 900 e 5700 rpm.",
                                              "Order map by angle resampling, Hann window, Δorder 0.25; from 900 to 5700 rpm."))
# Vold-Kalman (#45 stage 3): the -3 dB band of the filter is its definition (half power at B/2 from the order), and the level
# of each order along the same run-up
from processing import vold_kalman as vk             # noqa: E402
_n6 = FS * 6
_t6 = np.arange(_n6) / FS
_mid6 = slice(_n6 // 4, 3 * _n6 // 4)
for _bw in (2.0, 20.0):
    _z = vk.envelope(np.sqrt(2) * np.cos(2 * np.pi * (90 + _bw / 2) * _t6), FS, 30.0 * _t6, 3.0, _bw, 2)
    case(G, (f"Vold-Kalman, banda {_bw:g} Hz: ganho de um tom a B/2 da ordem", f"Vold-Kalman, band {_bw:g} Hz: gain of a tone B/2 from the order"),
         ("Definição da largura de banda de −3 dB (meia potência na borda ±B/2)", "Definition of the −3 dB bandwidth (half power at the edge ±B/2)"),
         ("Ordem 3 a 1800 rpm (90 Hz); tom de 1 RMS em 90 + B/2 Hz; 2 polos", "Order 3 at 1800 rpm (90 Hz); tone of 1 RMS at 90 + B/2 Hz; 2 poles"),
         -3.01, float(10 * np.log10(np.mean(2 * np.abs(_z[_mid6]) ** 2))), 0.05, "dB")
_revv = oa.shaft_revolutions(_x.size, FS, _r["t"], _r["rpm"])
_inv = (_t > 0.5) & (_t < _T - 0.5)
for _o, _a in _amps.items():
    _lv = 20 * np.log10(np.sqrt(2) * np.abs(vk.envelope(_x, FS, _revv, _o, 5.0, 2)[_inv]))
    _exp = 20 * np.log10(_a)
    case(G, (f"Vold-Kalman, ordem {_o:g} ao longo da aceleração (pior instante)", f"Vold-Kalman, order {_o:g} along the run-up (worst instant)"), SRC_ORD, _sig,
         _exp, float(_lv[np.argmax(np.abs(_lv - _exp))]), 0.1, "dB re 1",
         note=("RPM do tacômetro (1 pulso/rotação), banda 5 Hz, 2 polos; de 0,5 a 9,5 s.", "RPM from the tachometer (1 pulse/rev), band 5 Hz, 2 poles; from 0.5 to 9.5 s."))
# joint extraction of two orders closer than the band at the start of the run-up
_rpmj = 300 + 300 * _t
_revj = np.cumsum(_rpmj / 60) / FS
_ampj = {4.0: 0.5, 4.5: 0.3}
_xj = sum(a * np.sqrt(2) * np.cos(2 * np.pi * o * _revj + 0.7 * o) for o, a in _ampj.items()) + 0.01 * np.random.default_rng(3).standard_normal(_t.size)
_envj = {}
vk.joint(_xj, FS, _revj, list(_ampj), 5.0, 2, on_envelope=lambda k, z: _envj.__setitem__(k, z))
_okj = (_t > 1) & (_t < _T - 1)
for _k, (_o, _a) in enumerate(_ampj.items()):
    _lv = 20 * np.log10(np.sqrt(2) * np.abs(_envj[_k][_okj]))
    _exp = 20 * np.log10(_a)
    case(G, (f"Vold-Kalman conjunto, ordem {_o:g} com a ordem vizinha a 2,5–25 Hz (pior instante)",
             f"Joint Vold-Kalman, order {_o:g} with the neighbour order 2.5–25 Hz away (worst instant)"), SRC_ORD,
         ("Aceleração linear de 300 a 3300 rpm em 10 s; ordens 4 e 4,5 com 0,5 e 0,3 RMS; ruído branco 0,01 RMS",
          "Linear run-up from 300 to 3300 rpm in 10 s; orders 4 and 4.5 of 0.5 and 0.3 RMS; white noise 0.01 RMS"),
         _exp, float(_lv[np.argmax(np.abs(_lv - _exp))]), 0.1, "dB re 1",
         note=("Banda 5 Hz, 2 polos, extração conjunta; de 1 a 9 s. Uma a uma, as duas ordens vazam uma na outra (até 1,7 dB).",
               "Band 5 Hz, 2 poles, joint extraction; from 1 to 9 s. One at a time, the two orders leak into each other (up to 1.7 dB)."))

# ── Modal analysis, pLSCF + LSFD (#50) ──────────────────────────────────────────
G = "Modal analysis (pLSCF)"
SRC_MOD = ("Definição: modos do problema de autovalores K·φ = ω²·M·φ do sistema simulado; amortecimento proporcional C = αM + βK, "
           "ζ = (α/ω + βω)/2", "Definition: modes of the eigenproblem K·φ = ω²·M·φ of the simulated system; proportional damping "
           "C = αM + βK, ζ = (α/ω + βω)/2")
from processing import modal as md                    # noqa: E402
_M, _C, _K = md.chain_system([1.0, 0.8, 1.2], [4e5, 3e5, 2e5], 2.0, 2e-5)
_fn, _z, _phi = md.exact_modes(_M, _C, _K)
_f = np.linspace(5, 300, 1500)
_rng = np.random.default_rng(1)
_H = md.receptance(_M, _C, _K, _f)[:, [0, 2], :]
_H = _H * (1 + 0.01 * (_rng.standard_normal(_H.shape) + 1j * _rng.standard_normal(_H.shape)))
_sug = sorted(md.suggest(md.stabilization(_f, _H, 30)["orders"]), key=lambda s: s["fn_hz"])
_msig = ("Cadeia massa-mola de 3 graus de liberdade (massas 1; 0,8; 1,2 kg; molas 4e5, 3e5, 2e5 N/m; α = 2 1/s, β = 2e-5 s); "
         "receptância exata de 5 a 300 Hz (1500 linhas) com 1 % de ruído complexo; referências nas massas 1 e 3; ordem até 30",
         "3-degree-of-freedom mass-spring chain (masses 1, 0.8, 1.2 kg; springs 4e5, 3e5, 2e5 N/m; α = 2 1/s, β = 2e-5 s); "
         "exact receptance from 5 to 300 Hz (1500 lines) with 1 % complex noise; references at masses 1 and 3; order up to 30")
if len(_sug) == 3:
    _mm = md.modal_model(_f, _H, [s["lambda_re"] + 1j * s["lambda_im"] for s in _sug])
    _macs = np.diag(md.mac(_mm["psi"], _phi.astype(complex)))
    for _k in range(3):
        _t, _tt = rel(0.002, _fn[_k])
        case(G, (f"Frequência natural do modo {_k + 1}", f"Natural frequency of mode {_k + 1}"), SRC_MOD, _msig, _fn[_k], _mm["fn_hz"][_k], _t, "Hz", _tt)
        case(G, (f"Amortecimento do modo {_k + 1}", f"Damping ratio of mode {_k + 1}"), SRC_MOD, _msig, _z[_k] * 100, _mm["zeta"][_k] * 100,
             0.05 * _z[_k] * 100, "%", "±5 % rel.")
        case(G, (f"MAC entre a forma estimada e a exata, modo {_k + 1}", f"MAC between the estimated and the exact shape, mode {_k + 1}"),
             SRC_MOD, _msig, 0.999, float(_macs[_k]), 0.0, "", "≥ 0.999", mode="min")
else:
    case(G, ("Três polos sugeridos", "Three poles suggested"), SRC_MOD, _msig, 3, len(_sug), 0, "")

# ── Reference sounds (the library of Documentation > Validation) ──────────────
G = "Reference sounds"
import io as _io                                     # noqa: E402
import soundfile as _sf                              # noqa: E402
from utils import reference_sounds as rs             # noqa: E402
for snd in rs.SOUNDS:
    # Through the WAV the browser downloads (float32, full scale = FULL_SCALE_PA), opened with the stated calibration
    data, fs_ = _sf.read(_io.BytesIO(rs.wav_bytes(snd["id"])), dtype="float64")
    p = data * (1.0 * 1000 / rs.SENSITIVITY_MV_PA)
    for e in snd["expect"]:
        if e.get("analysis") == "octave":
            res = svc.compute_octave_bands(entry(p, fs_, cal=1.0), "Z")
            pairs = [(c, v_) for c, v_ in zip(res["centres_hz"], res["levels_db"]) if 25 <= c <= 16000 and v_ is not None]
            obtained = max(pairs, key=lambda cv: abs(cv[1] - e["value"]))[1]
        else:
            r = svc._dispatch_metric(p, fs_, e["metric"])
            if r.get("error"):
                print("     error:", r["error"])
                obtained = None
            else:
                obtained = r["levels"][e["field"]] if e.get("field") else r["global"]
        tol, tt = (rel(e["tol"], e["value"]) if e.get("rel") else (e["tol"], None))
        label = e.get("metric") or e["analysis"]
        case(G, (f"{snd['title'][0]} · {label}: {e['what'][0]}", f"{snd['title'][1]} · {label}: {e['what'][1]}"), snd["source"],
             (f"Arquivo da biblioteca pysqa_ref_{snd['id']}.wav (WAV float de 32 bits, fundo de escala = {rs.FULL_SCALE_PA:g} Pa), aberto com {rs.SENSITIVITY_MV_PA:g} mV/Pa",
              f"Library file pysqa_ref_{snd['id']}.wav (32-bit float WAV, full scale = {rs.FULL_SCALE_PA:g} Pa), opened with {rs.SENSITIVITY_MV_PA:g} mV/Pa"),
             e["value"], obtained, tol, e["unit"], tt,
             note=("Pior banda entre 25 Hz e 16 kHz.", "Worst band from 25 Hz to 16 kHz.") if e.get("analysis") == "octave" else None)

# ── ISO 532-1 Annex B test files (time-varying loudness) ──────────────────────
# The official test signals and result workbooks of ISO 532-1:2017 Annex B.4 (synthetic) and B.5 (technical sounds),
# downloaded by external_files.py (pinned MoSQITo commit, SHA-256 checked, not kept in git). The reference values are read
# from the standard's own workbooks; the N(t) test is the one the workbooks compute.
G = "ISO 532-1 Annex B files"
import openpyxl                                       # noqa: E402
import soundfile as sf                                # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
from external_files import ISO532_1_SHA256, iso532_1   # noqa: E402

ISO_WAV_FULL_SCALE_PA = 2 * np.sqrt(2)   # Annex B files: a full-scale sine is 100 dB SPL (2 Pa RMS)
SRC_ISO = "ISO 532-1:2017, Annex {annex}: test signal {n} and its result workbook (time-varying loudness), as distributed with MoSQITo (Apache-2.0)"
BOOKS = (("B.4", "Annex B.4/Results and tests for synthetic signals (time varying loudness).xlsx"),
         ("B.5", "Annex B.5/Results and tests for technical signals (time varying loudness).xlsx"))


def iso_band(n_ref, p, a):
    """Tolerance band of the ISO 532-1 workbooks: ±p·N or ±a sone (the larger), widened to the neighbouring samples."""
    lo = np.where(p * n_ref > a, (1 - p) * n_ref, np.maximum(n_ref - a, 0.0))
    hi = np.where(p * n_ref > a, (1 + p) * n_ref, n_ref + a)
    lo = np.minimum(np.minimum(lo, np.r_[lo[:1], lo[:-1]]), np.r_[lo[1:], lo[-1:]])
    hi = np.maximum(np.maximum(hi, np.r_[hi[:1], hi[:-1]]), np.r_[hi[1:], hi[-1:]])
    return lo, hi


for annex, book_name in BOOKS:
    book = openpyxl.load_workbook(iso532_1(book_name), data_only=True, read_only=True)
    for sheet in book.sheetnames:
        rows = list(book[sheet].iter_rows(values_only=True))
        field = "diffuse" if "diffuse" in str(rows[0][0]) else "free"
        head = {str(r[0]).replace(" ", ""): r[1] for r in rows[:9] if isinstance(r[0], str) and "/sone" in r[0].replace(" ", "")}
        n_max_ref = next((v for k, v in head.items() if k.startswith("Nmax")), None)
        n5_ref = next((v for k, v in head.items() if k.startswith("N5")), None)
        table = np.array([(r[0], r[1]) for r in rows[10:] if isinstance(r[0], (int, float)) and isinstance(r[1], (int, float))])
        t_ref, n_ref = table[:, 0], table[:, 1]
        num = sheet.split()[-1]
        wav_name = next(k for k in ISO532_1_SHA256 if k.startswith(f"Annex {annex}/Test signal {num} ("))
        label = wav_name.split("/", 1)[1][:-4]
        x, fs_ = sf.read(str(iso532_1(wav_name)), dtype="float64")
        x = x * ISO_WAV_FULL_SCALE_PA
        t0 = time.time()
        r = svc._dispatch_metric(x, fs_, "loudness_zwk", field_type=field)
        print(f"     (loudness_zwk {label}: {time.time() - t0:.1f} s)")
        src = SRC_ISO.format(annex=annex, n=num)
        sig = (f"{label}: arquivo WAV da norma, fundo de escala = 100 dB SPL, campo {'difuso' if field == 'diffuse' else 'livre'}",
               f"{label}: WAV file of the standard, full scale = 100 dB SPL, {field} field")
        if r.get("error") or not r.get("time_data"):
            case(G, (f"{label}: N(t)", f"{label}: N(t)"), src, sig, 0.0, None, 1.0, "")
            continue
        t = np.asarray(r["time_data"]["t"])
        n_t = np.asarray(r["time_data"]["values"])
        ours = np.interp(t_ref, t, n_t, left=np.nan, right=np.nan)
        ok = ~np.isnan(ours)
        lo5, hi5 = iso_band(n_ref, 0.05, 0.1)
        lo10, hi10 = iso_band(n_ref, 0.10, 0.2)
        out5 = float(np.mean(((ours < lo5) | (ours > hi5))[ok]) * 100)
        out10 = int(np.sum(((ours < lo10) | (ours > hi10))[ok]))
        case(G, (f"{label}: curva N(t)", f"{label}: N(t) curve"), src, sig, 0.0, out5 + out10, 1.0, "",
             "≤ 1 (score of the workbook: % of samples outside the ±5 % band + number of samples outside the ±10 % band)",
             note=(f"{out5:.2f} % das amostras fora da faixa de ±5 % (ou ±0,1 sone); {out10} fora da faixa de ±10 % (ou ±0,2 sone); {int(ok.sum())} amostras a cada 2 ms.",
                   f"{out5:.2f} % of the samples outside the ±5 % (or ±0.1 sone) band; {out10} outside the ±10 % (or ±0.2 sone) band; {int(ok.sum())} samples every 2 ms."))
        if n_max_ref is not None:
            tol, tt = rel(0.01, n_max_ref)
            case(G, (f"{label}: Nmax", f"{label}: Nmax"), src, sig, n_max_ref, float(n_t.max()), tol, "sone", tt)
        if n5_ref is not None and (annex == "B.5" or int(num) <= 9):
            # the app's own statistics (#162: without the digital silence at the ends, as the workbooks say). The tone pulses
            # 10-13 are left out: their workbook N5 is the one of the whole second (the app keeps it too: sound < MIN_SOUND_S),
            # but for 12 and 13 it is 5 % below the N(t) the same workbook lists, so it cannot be matched with a stated tolerance
            svc._add_statistics(r)
            n5 = (r.get("stats") or {}).get("exceeded", {}).get("5")
            tol, tt = rel(0.05, n5_ref)
            case(G, (f"{label}: N5", f"{label}: N5"), src, sig, n5_ref, n5, tol, "sone", tt,
                 note=("Como na planilha da norma, o N5 não conta o silêncio do início (100 ms) e do fim (500 ms): o app detecta o silêncio digital nas pontas do arquivo.",
                       "As in the standard's workbook, N5 leaves out the silence at the start (100 ms) and at the end (500 ms): the app detects the digital silence at the ends of the file."))

# ── DIN 45692 sharpness test signals ──────────────────────────────────────────
# The narrow-band and broad-band noises of DIN 45692:2009 clause 6 (files from MoSQITo's validation folder, downloaded by
# external_files.py). The expected values are the ones MoSQITo's validation script lists for them, citing the standard's clause 6;
# they are not yet checked against the text of the standard here, so every case is marked source_checked: false.
G = "DIN 45692 test signals"
from external_files import DIN45692_SHA256, din45692   # noqa: E402

DIN_FULL_SCALE_PA = 1.0   # the files are read with a calibration of 1 Pa at full scale (MoSQITo: wav_calib=1)
DIN_EXPECTED = {           # centre frequency (Hz) -> sharpness (acum)
    "narrowband": {250: 0.38, 350: 0.49, 450: 0.60, 570: 0.71, 700: 0.82, 840: 0.93, 1000: 1.00, 1170: 1.13, 1370: 1.26, 1600: 1.35,
                   1850: 1.49, 2150: 1.64, 2500: 1.78, 2900: 2.06, 3400: 2.40, 4000: 2.82, 4800: 3.48, 5800: 4.43, 7000: 5.52,
                   8500: 6.81, 10500: 8.55},
    "broadband": {250: 2.70, 350: 2.74, 450: 2.78, 570: 2.85, 700: 2.91, 840: 2.96, 1000: 3.05, 1170: 3.12, 1370: 3.20, 1600: 3.30,
                  1850: 3.42, 2150: 3.53, 2500: 3.69, 2900: 3.89, 3400: 4.12, 4000: 4.49, 4800: 5.04, 5800: 5.69, 7000: 6.47, 8500: 7.46},
}
DIN_NAMES = {"narrowband": ("Ruído de banda estreita", "Narrow-band noise"), "broadband": ("Ruído de banda larga", "Broad-band noise")}
DIN_SIGNALS = {"narrowband": ("ruído de banda estreita (uma banda crítica) centrado em {f} Hz", "narrow-band noise (one critical band) centred at {f} Hz"),
               "broadband": ("ruído de banda larga com frequência de corte inferior de {f} Hz", "broad-band noise with a lower cut-off frequency of {f} Hz")}
for kind, table in DIN_EXPECTED.items():
    for f_hz, s_ref in table.items():
        fname = next(k for k in DIN45692_SHA256 if k.lower() == f"{kind}_{f_hz}.wav")
        x, fs_ = sf.read(str(din45692(fname)), dtype="float64")
        tol = max(0.05 * s_ref, 0.05)
        sig = (f"Arquivo {fname}: {DIN_SIGNALS[kind][0].format(f=f_hz)}, 5 s, fundo de escala = 1 Pa, campo livre",
               f"File {fname}: {DIN_SIGNALS[kind][1].format(f=f_hz)}, 5 s, full scale = 1 Pa, free field")
        case(G, (f"{DIN_NAMES[kind][0]}, {f_hz} Hz", f"{DIN_NAMES[kind][1]}, {f_hz} Hz"),
             "DIN 45692:2009, clause 6 (test signals and expected sharpness), as listed in MoSQITo's validation (Apache-2.0)",
             sig, s_ref, metric("sharpness_din", x * DIN_FULL_SCALE_PA, fs_), tol, "acum",
             "±5 % or ±0.05 acum, the larger (the tolerance of DIN 45692 clause 6 as MoSQITo applies it)", source_checked=False)

# ── Roughness of AM tones (Zwicker & Fastl, Fig. 11.2) ──────────────────────
G = "Roughness of AM tones"
from external_files import roughness_dw_ref   # noqa: E402

RDW_TOL = 0.1          # asper: the criterion of MoSQITo's validation of this curve
RDW_KNOWN_LIMIT = 0.2  # asper: how far the 2 kHz carrier may sit above the curve before the run fails
RDW_KNOWN = ("Limitação conhecida do modelo de Daniel & Weber: em 2 kHz o modelo corrigido fica acima dos dados de audição perto do "
             "máximo da curva. A implementação revisada de Dik Hermes e a do SQAT (2026) mostram o mesmo desvio (cerca de 0,10 asper RMS "
             "nessa portadora), portanto não é um erro desta implementação.",
             "Known limitation of the Daniel & Weber model: at 2 kHz the corrected model lies above the listening data around the "
             "maximum of the curve. The revised implementation of Dik Hermes and that of SQAT (2026) show the same deviation (about "
             "0.10 asper RMS at this carrier), so it is not an error of this implementation.", RDW_KNOWN_LIMIT)
for fc in (125, 250, 500, 1000, 2000, 4000, 8000):
    wb = openpyxl.load_workbook(str(roughness_dw_ref(f"Test_fc_{fc}.xlsx")), read_only=True, data_only=True)
    pts = []
    for row in wb.active.iter_rows(min_row=3, values_only=True):
        try:
            pts.append((float(row[0]), float(row[1])))
        except (TypeError, ValueError):
            continue
    pts.sort()
    fm_ref, r_ref = np.array([p[0] for p in pts]), np.array([p[1] for p in pts])
    for fm in (30, 40, 50, 60, 70, 80, 90, 100, 120, 140, 160):
        expected = float(np.interp(fm, fm_ref, r_ref))
        case(G, (f"Portadora {fc} Hz, modulação {fm} Hz", f"Carrier {fc} Hz, modulation {fm} Hz"),
             "Zwicker & Fastl, Psychoacoustics (1990), Fig. 11.2: roughness of 100 % AM tones at 60 dB against the modulation frequency, "
             "as digitized in MoSQITo's validation of Daniel & Weber (Apache-2.0), interpolated at the modulation frequency",
             (f"Tom de {fc} Hz com modulação em amplitude de 100 % a {fm} Hz, 60 dB SPL (RMS do sinal modulado), 1,5 s",
              f"{fc} Hz tone, 100 % amplitude modulation at {fm} Hz, 60 dB SPL (RMS of the modulated signal), 1.5 s"),
             round(expected, 3), metric("roughness_dw", am_ref(fc, fm, 60, 1.5)), RDW_TOL, "asper",
             "±0.1 asper (the criterion of MoSQITo's validation; about the roughness JND of 17 % near 0.6 asper)",
             source_checked=False, known=RDW_KNOWN if fc == 2000 else None)

# ── Output ────────────────────────────────────────────────────────────────────
n_pass = sum(c["pass"] for c in CASES)
doc = {
    "generated": provenance.utc_now(),
    "app_version": __version__,
    "libraries": provenance.library_versions(),
    "n_cases": len(CASES),
    "n_pass": n_pass,
    "n_pending_source": sum(1 for c in CASES if not c["source_checked"]),
    "n_known": sum(1 for c in CASES if "known" in c),
    "command": "python dev-tests/validation.py",
    "cases": CASES,
}
OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(f"\nwrote {OUT} ({len(CASES)} cases, {n_pass} pass, {doc['n_pending_source']} pending verification of the source)")
fails = [c["case"]["en"] for c in CASES if not c["pass"] and "known" not in c]
print("KNOWN LIMITATIONS:", doc["n_known"])
print("FAILS:", len(fails), fails)
sys.exit(1 if fails else 0)
