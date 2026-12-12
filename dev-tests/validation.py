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


def case(group, name, source, signal, expected, obtained, tol, unit, tol_text=None, note=None, source_checked=True, mode="abs"):
    """name, signal and note are (pt, en) pairs. *tol* is absolute, in *unit*. mode "min": passes when obtained >= expected (a margin)."""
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
    CASES.append(rec)
    print(("PASS " if ok else "FAIL ") + f"[{group}] {name[1]}: expected {expected:g}, obtained {obtained if obtained is None else round(obtained, 4)} {unit} (tol {rec['tolerance_text']})")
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
case(G, ("Modelo próprio", "In-house model"), SRC_F, SIG_F, 1.0, metric("fluctuation_strength", am4), tol, "vacil", tt,
     note=("Modelo não normalizado, calibrado neste ponto: o caso verifica a calibração, não a validade do modelo.",
           "Not a standardized model, calibrated at this point: the case checks the calibration, not the validity of the model."))
case(G, ("ECMA-418-2", "ECMA-418-2"), "ECMA-418-2 clause 9; reference signal of the Sottek Hearing Model (shm_reference_signals): 1 vacil_HMS",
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

# ── Output ────────────────────────────────────────────────────────────────────
n_pass = sum(c["pass"] for c in CASES)
doc = {
    "generated": provenance.utc_now(),
    "app_version": __version__,
    "libraries": provenance.library_versions(),
    "n_cases": len(CASES),
    "n_pass": n_pass,
    "n_pending_source": sum(1 for c in CASES if not c["source_checked"]),
    "command": "python dev-tests/validation.py",
    "cases": CASES,
}
OUT.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(f"\nwrote {OUT} ({len(CASES)} cases, {n_pass} pass, {doc['n_pending_source']} pending verification of the source)")
fails = [c["case"]["en"] for c in CASES if not c["pass"]]
print("FAILS:", len(fails), fails)
sys.exit(1 if fails else 0)
