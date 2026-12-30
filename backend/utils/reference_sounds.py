"""
Library of reference sounds: the signals that define the units of psychoacoustics and of sound level measurement, generated in code.

Each sound is made in pascals and written as a 32-bit float WAV whose full scale stands for ``FULL_SCALE_PA`` pascals, so a file opened
with the sensitivity ``SENSITIVITY_MV_PA`` (and a 1 V full scale) is calibrated. The student hears the sound, opens it in Post-Processing
and checks that the app gives the value that defines the unit (1 sone, 1 acum, 1 asper, 1 vacil, 94 dB ...). The same signals are run by
``dev-tests/validation.py`` (group "Reference sounds"), so the expected values shown in the library are checked on every push.

Every expected value is a definition from a standard or from Fastl & Zwicker, never an output of this code.
"""

from __future__ import annotations

import io
from functools import lru_cache
from typing import Dict, List

import numpy as np

FS = 48000
P0 = 20e-6
FULL_SCALE_PA = 10.0                       # Pa at full scale (1.0) in the WAV files: 114 dB SPL for a full-scale sine
SENSITIVITY_MV_PA = 1000.0 / FULL_SCALE_PA  # = 100 mV/Pa with a 1 V full scale (calibration_pa = 1 V * 1000 / sensitivity)
_FADE_S = 0.01                             # raised-cosine fade in and out, so a click does not add to the sound


def _rms_to(x: np.ndarray, spl: float) -> np.ndarray:
    return x / np.sqrt(np.mean(x ** 2)) * P0 * 10 ** (spl / 20)


def _fade(x: np.ndarray) -> np.ndarray:
    n = int(_FADE_S * FS)
    w = 0.5 - 0.5 * np.cos(np.pi * np.arange(n) / n)
    x = x.copy()
    x[:n] *= w
    x[-n:] *= w[::-1]
    return x


def _t(dur: float) -> np.ndarray:
    return np.arange(int(round(dur * FS))) / FS


def tone(f: float, spl: float, dur: float) -> np.ndarray:
    """Sine of ``spl`` dB SPL (RMS)."""
    return P0 * 10 ** (spl / 20) * np.sqrt(2) * np.sin(2 * np.pi * f * _t(dur))


def am_tone(fc: float, fm: float, spl: float, dur: float) -> np.ndarray:
    """100 % AM tone, the convention of the ECMA-418-2 reference signals: modulator sin(2 pi fm t - pi/2), RMS of the whole signal = spl."""
    t = _t(dur)
    return _rms_to((1 + np.sin(2 * np.pi * fm * t - np.pi / 2)) * np.sin(2 * np.pi * fc * t), spl)


def band_noise(lo: float, hi: float, spl: float, dur: float, seed: int) -> np.ndarray:
    """Gaussian noise band-passed between ``lo`` and ``hi`` (16th-order Butterworth), ``spl`` dB SPL."""
    from scipy.signal import butter, sosfilt
    rng = np.random.default_rng(seed)
    sos = butter(8, [lo, hi], btype="band", fs=FS, output="sos")
    return _rms_to(sosfilt(sos, rng.standard_normal(int(round(dur * FS)) + FS))[FS:], spl)     # the first second (filter settling) is dropped


def pink_noise(f_lo: float, f_hi: float, spl: float, dur: float, seed: int) -> np.ndarray:
    """Pink noise (power density 1/f, so equal power per fraction of an octave) between ``f_lo`` and ``f_hi``: a flat-magnitude random-phase
    spectrum shaped by 1/sqrt(f), periodic over the file length (so a band level does not depend on where the file is cut)."""
    n = int(round(dur * FS))
    f = np.fft.rfftfreq(n, 1.0 / FS)
    rng = np.random.default_rng(seed)
    mag = np.zeros_like(f)
    band = (f >= f_lo) & (f <= f_hi)
    mag[band] = 1.0 / np.sqrt(f[band])
    spec = mag * np.exp(2j * np.pi * rng.random(f.size))
    return _rms_to(np.fft.irfft(spec, n), spl)


def tone_bursts(f: float, spl: float, burst_s: float, period_s: float, dur: float) -> np.ndarray:
    """Bursts of a sine of ``spl`` dB SPL (the level of the steady sine), ``burst_s`` long, one every ``period_s``, starting at a zero crossing."""
    x = np.zeros(int(round(dur * FS)))
    nb = int(round(burst_s * FS))
    b = P0 * 10 ** (spl / 20) * np.sqrt(2) * np.sin(2 * np.pi * f * np.arange(nb) / FS)
    for start in np.arange(period_s / 2, dur - burst_s, period_s):
        i = int(round(start * FS))
        x[i:i + nb] = b
    return x


def _burst_lafmax() -> float:
    """LAFmax of the 4 kHz bursts: steady level + A weighting at 4 kHz + 10 log10(1 - exp(-Tb/tau)) (IEC 61672-1, tone-burst response)."""
    from processing.filtering import weighting_gain_db
    a4k = float(np.asarray(weighting_gain_db(np.array([4000.0]), "A")).ravel()[0])
    return 94.0 + a4k + 10 * np.log10(1 - np.exp(-0.1 / 0.125))


# 1/3-octave bands from 20 Hz to 20 kHz (base 10): 31 bands, edges 10^(-1/20) and 10^(1/20) around the exact mid-band frequencies
_THIRD_LO = 1000.0 * 10 ** (-17 / 10) * 10 ** (-1 / 20)
_THIRD_HI = 1000.0 * 10 ** (13 / 10) * 10 ** (1 / 20)
_PINK_BAND_DB = 70.0 - 10 * np.log10(31)


def _sounds() -> List[Dict]:
    return [
        {
            "id": "sone", "seconds": 4.0, "make": lambda: _fade(tone(1000, 40, 4.0)),
            "title": ("Tom de 1 kHz a 40 dB: 1 sone", "1 kHz tone at 40 dB: 1 sone"),
            "about": ("A definição do sone: um tom de 1 kHz de 40 dB SPL ouvido de frente em campo livre tem loudness 1 sone (40 phon).",
                      "The definition of the sone: a 1 kHz tone of 40 dB SPL heard from the front in a free field has a loudness of 1 sone (40 phon)."),
            "source": "ISO 532-1:2017; Fastl & Zwicker (2007), ch. 8",
            "expect": [{"metric": "loudness_zwk", "value": 1.0, "unit": "sone", "tol": 0.05, "rel": True, "what": ("N estacionário", "stationary N")},
                       {"metric": "level_laf", "value": 40.0, "unit": "dB", "tol": 0.1, "what": ("LAeq", "LAeq")}],
        },
        {
            "id": "acum", "seconds": 5.0, "make": lambda: _fade(band_noise(920, 1080, 60, 5.0, seed=11)),
            "title": ("Ruído de banda crítica em 1 kHz, 60 dB: 1 acum", "Critical-band noise at 1 kHz, 60 dB: 1 acum"),
            "about": ("A definição do acum: ruído de banda estreita (uma banda crítica, 920 a 1080 Hz) centrado em 1 kHz, a 60 dB SPL.",
                      "The definition of the acum: narrow-band noise (one critical band, 920 to 1080 Hz) centred at 1 kHz, at 60 dB SPL."),
            "source": "DIN 45692:2009; Fastl & Zwicker (2007), ch. 9",
            "expect": [{"metric": "sharpness_din", "value": 1.0, "unit": "acum", "tol": 0.05, "rel": True, "what": ("valor global", "global value")}],
        },
        {
            "id": "asper", "seconds": 5.0, "make": lambda: _fade(am_tone(1000, 70, 60, 5.0)),
            "title": ("Tom de 1 kHz modulado a 70 Hz: 1 asper", "1 kHz tone modulated at 70 Hz: 1 asper"),
            "about": ("A definição do asper: tom de 1 kHz a 60 dB, modulado 100 % em amplitude a 70 Hz. No espectro de modulação, o pico fica em 70 Hz "
                      "na banda de 1 kHz; m lê um pouco menos que 1 porque as bandas laterais (930 e 1070 Hz) ficam perto da borda da banda crítica.",
                      "The definition of the asper: a 1 kHz tone at 60 dB, 100 % amplitude-modulated at 70 Hz. In the modulation spectrum the peak is at "
                      "70 Hz in the 1 kHz band; m reads a little below 1 because the side bands (930 and 1070 Hz) sit near the edge of the critical band."),
            "source": "Fastl & Zwicker (2007), ch. 11",
            "expect": [{"metric": "roughness_dw", "value": 1.0, "unit": "asper", "tol": 0.10, "rel": True, "what": ("valor global", "global value")}],
        },
        {
            "id": "vacil", "seconds": 10.0, "make": lambda: _fade(am_tone(1000, 4, 60, 10.0)),
            "title": ("Tom de 1 kHz modulado a 4 Hz: 1 vacil", "1 kHz tone modulated at 4 Hz: 1 vacil"),
            "about": ("A definição do vacil: tom de 1 kHz a 60 dB, modulado 100 % em amplitude a 4 Hz. No espectro de modulação: m = 1 em 4 Hz.",
                      "The definition of the vacil: a 1 kHz tone at 60 dB, 100 % amplitude-modulated at 4 Hz. In the modulation spectrum: m = 1 at 4 Hz."),
            "source": "Fastl & Zwicker (2007), ch. 10; ECMA-418-2:2025 clause 9",
            "expect": [{"metric": "fluctuation_ecma", "value": 1.0, "unit": "vacil", "tol": 0.10, "rel": True, "what": ("valor global", "global value")},
                       {"metric": "modulation_spectrum", "value": 1.0, "unit": "", "tol": 0.05, "what": ("profundidade de modulação m", "modulation depth m")}],
        },
        {
            "id": "tu", "seconds": 4.0, "make": lambda: _fade(tone(1000, 60, 4.0)),
            "title": ("Tom de 1 kHz a 60 dB: 1 t.u. (Aures)", "1 kHz tone at 60 dB: 1 t.u. (Aures)"),
            "about": ("A referência da tonalidade de Aures: um tom puro de 1 kHz a 60 dB SPL tem tonalidade 1 t.u. Um ruído de banda larga fica perto de 0. "
                      "(A tonalidade da ECMA-418-2 usa outra referência: 1 kHz a 40 dB.)",
                      "The reference of Aures tonality: a pure 1 kHz tone at 60 dB SPL has a tonality of 1 t.u. Broadband noise stays near 0. "
                      "(ECMA-418-2 tonality uses another reference: 1 kHz at 40 dB.)"),
            "source": "Aures (1985), Acustica 59, 130-141",
            "expect": [{"metric": "tonality_aures", "value": 1.0, "unit": "tu", "tol": 0.02, "rel": True, "what": ("valor global (média de K(t))", "global value (mean of K(t))")}],
        },
        {
            "id": "calibrator", "seconds": 10.0, "make": lambda: _fade(tone(1000, 20 * np.log10(1 / P0), 10.0)),
            "title": ("Calibrador: 1 kHz a 94 dB (1 Pa)", "Calibrator: 1 kHz at 94 dB (1 Pa)"),
            "about": ("O sinal de um calibrador acústico: 1 Pa RMS (93,98 dB SPL) a 1 kHz. A ponderação A vale 0 dB em 1 kHz, então LAeq = LZeq = 94,0 dB "
                      "e LCpeak = 97,0 dB (pico = √2 × RMS).",
                      "The signal of an acoustic calibrator: 1 Pa RMS (93.98 dB SPL) at 1 kHz. The A weighting is 0 dB at 1 kHz, so LAeq = LZeq = 94.0 dB "
                      "and LCpeak = 97.0 dB (peak = √2 × RMS)."),
            "source": "IEC 60942 (sound calibrators); IEC 61672-1:2013",
            "expect": [{"metric": "level_laf", "value": 20 * np.log10(1 / P0), "unit": "dB", "tol": 0.05, "what": ("LAeq", "LAeq")},
                       {"metric": "level_laf", "field": "lcpeak", "value": 20 * np.log10(np.sqrt(2) / P0), "unit": "dB", "tol": 0.1, "what": ("LCpeak", "LCpeak")}],
        },
        {
            "id": "bursts", "seconds": 10.0,
            "make": lambda: tone_bursts(4000, 94, 0.1, 2.0, 10.0) + _fade(pink_noise(_THIRD_LO, _THIRD_HI, 40, 10.0, seed=3)),
            "title": ("Rajadas de 4 kHz de 100 ms: ponderação temporal", "100 ms bursts of 4 kHz: time weighting"),
            "about": ("Cinco rajadas de 100 ms de um tom de 4 kHz que, contínuo, teria 94 dB, sobre um ruído rosa de fundo de 40 dB. A ponderação F (125 ms) não chega ao nível do tom: "
                      "LAFmax = 94 + A(4 kHz) + 10·log10(1 − e^(−0,1/0,125)) ≈ 92,3 dB; com a S (1 s) o máximo cai cerca de 10 dB.",
                      "Five 100 ms bursts of a 4 kHz tone that, steady, would be 94 dB, over a 40 dB pink background noise. Time weighting F (125 ms) does not reach the level of the tone: "
                      "LAFmax = 94 + A(4 kHz) + 10·log10(1 − e^(−0.1/0.125)) ≈ 92.3 dB; with S (1 s) the maximum drops by about 10 dB."),
            "source": "IEC 61672-1:2013, 5.9 (tone-burst response)",
            "expect": [{"metric": "level_laf", "field": "lmax", "value": _burst_lafmax(), "unit": "dB", "tol": 0.1, "what": ("LAFmax", "LAFmax")}],
        },
        {
            "id": "pink", "seconds": 10.0, "make": lambda: _fade(pink_noise(_THIRD_LO, _THIRD_HI, 70, 10.0, seed=7)),
            "title": ("Ruído rosa, 70 dB: bandas de 1/3 de oitava iguais", "Pink noise, 70 dB: equal 1/3-octave bands"),
            "about": ("Ruído rosa de 20 Hz a 20 kHz com 70 dB SPL no total. A potência por banda de 1/3 de oitava é a mesma nas 31 bandas: "
                      "70 − 10·log10(31) = 55,1 dB em cada (vista de 1/3 de oitava, ponderação Z). No espectro de banda estreita, cai 3 dB por oitava.",
                      "Pink noise from 20 Hz to 20 kHz, 70 dB SPL in total. The power per 1/3-octave band is the same in all 31 bands: "
                      "70 − 10·log10(31) = 55.1 dB in each (1/3-octave view, Z weighting). In the narrow-band spectrum it falls by 3 dB per octave."),
            "source": "IEC 61260-1:2014 (1/3-octave bands); definition of pink noise (power ∝ 1/f)",
            "expect": [{"metric": "level_laf", "field": "lzeq", "value": 70.0, "unit": "dB", "tol": 0.05, "what": ("LZeq", "LZeq")},
                       {"analysis": "octave", "value": float(_PINK_BAND_DB), "unit": "dB", "tol": 0.5, "what": ("cada banda de 25 Hz a 16 kHz", "every band from 25 Hz to 16 kHz")}],
        },
    ]


SOUNDS = _sounds()
_BY_ID: Dict[str, Dict] = {s["id"]: s for s in SOUNDS}


def catalog(lang_pt: bool) -> List[Dict]:
    """The library as the browser shows it (no audio): texts in one language, the expected values, the calibration to use."""
    k = 0 if lang_pt else 1
    out = []
    for s in SOUNDS:
        out.append({
            "id": s["id"], "seconds": s["seconds"], "fs": FS,
            "title": s["title"][k], "about": s["about"][k], "source": s["source"],
            "expect": [{"metric": e.get("metric"), "analysis": e.get("analysis"), "field": e.get("field"), "value": round(float(e["value"]), 3),
                        "unit": e["unit"], "tolerance": e["tol"], "relative": bool(e.get("rel")), "what": e["what"][k]} for e in s["expect"]],
            "file_name": f"pysqa_ref_{s['id']}.wav",
        })
    return out


def pressure(sound_id: str) -> np.ndarray:
    """The sound in pascals (KeyError for an unknown id)."""
    return _BY_ID[sound_id]["make"]()


def samples(sound_id: str) -> np.ndarray:
    """What the WAV holds: the sound in 32-bit float, full scale = 1.0 (also how an upload of it is recognised, #382)."""
    return (pressure(sound_id) / FULL_SCALE_PA).astype(np.float32)


@lru_cache(maxsize=8)
def wav_bytes(sound_id: str) -> bytes:
    """The sound as a mono 32-bit float WAV, full scale = FULL_SCALE_PA."""
    import soundfile as sf
    x = samples(sound_id)
    buf = io.BytesIO()
    sf.write(buf, x, FS, subtype="FLOAT", format="WAV")
    return buf.getvalue()


def ids() -> List[str]:
    return list(_BY_ID)
