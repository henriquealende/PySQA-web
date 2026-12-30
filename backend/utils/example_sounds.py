"""
Bank of example sounds (issue #116, epic #109): files to try the platform without a recording of one's own.

Two kinds, generated in code like the reference sounds (``utils/reference_sounds.py``, same calibration: 32-bit float WAV, full scale =
``FULL_SCALE_PA``, opened with ``SENSITIVITY_MV_PA`` and a 1 V full scale):

* **Scales**: three versions of one sound in which a single physical quantity grows (level, centre frequency, modulation depth, tone
  level), so a student hears low, medium and high and opens the three together, compared, with the metric chosen.
  The order low < medium < high of each metric is checked by ``dev-tests/test_example_sounds.py`` with the app's own metrics. The values
  themselves are not published here: the app computes them when the files are opened.
* **Scenes**: synthetic everyday-like signals (a fan with a blade tone, a motor run-up with a tachometer channel) to try the views.
"""

from __future__ import annotations

import io
from functools import lru_cache
from typing import Dict, List

import numpy as np

from utils.reference_sounds import FS, FULL_SCALE_PA, SENSITIVITY_MV_PA, _fade, _rms_to, _t, band_noise, pink_noise, tone

LEVELS = ("low", "mid", "high")


def am_depth(fc: float, fm: float, m: float, spl: float, dur: float) -> np.ndarray:
    """Tone ``fc`` amplitude-modulated at ``fm`` with depth ``m`` (0..1); RMS of the whole signal = ``spl``."""
    t = _t(dur)
    return _rms_to((1 + m * np.sin(2 * np.pi * fm * t - np.pi / 2)) * np.sin(2 * np.pi * fc * t), spl)


def fan(dur: float, seed: int) -> np.ndarray:
    """A fan: low-passed broadband noise plus the blade-pass tone (7 blades at 1500 RPM = 175 Hz) and two harmonics, with a slow 2 % swing."""
    from scipy.signal import butter, sosfilt
    rng = np.random.default_rng(seed)
    t = _t(dur)
    noise = sosfilt(butter(2, 1500, fs=FS, output="sos"), rng.standard_normal(t.size + FS))[FS:]
    bpf = 175.0
    tones = sum(a * np.sin(2 * np.pi * h * bpf * t + p) for h, a, p in ((1, 1.0, 0.0), (2, 0.4, 1.0), (3, 0.2, 2.0)))
    swing = 1 + 0.02 * np.sin(2 * np.pi * 0.5 * t)
    sig = _rms_to(noise, 60) + _rms_to(tones, 58) * swing
    return sig


def run_up(dur: float, seed: int) -> np.ndarray:
    """A motor run-up from 1200 to 4200 RPM: orders 1, 2 (strongest) and 4 plus noise on channel 0; one tachometer pulse per revolution on channel 1."""
    rng = np.random.default_rng(seed)
    t = _t(dur)
    rpm = 1200 + (4200 - 1200) * t / dur
    phase = 2 * np.pi * np.cumsum(rpm / 60) / FS                   # shaft angle (rad)
    orders = 0.5 * np.sin(phase) + 1.0 * np.sin(2 * phase) + 0.35 * np.sin(4 * phase + 0.5)
    sound = _rms_to(orders, 70) + _rms_to(rng.standard_normal(t.size), 55)
    rev = np.floor(phase / (2 * np.pi))
    tacho = np.zeros_like(t)
    edges = np.flatnonzero(np.diff(rev) > 0) + 1
    w = int(0.0005 * FS)
    for e in edges:
        tacho[e:e + w] = 1.0
    tacho_pa = tacho * 0.5 * FULL_SCALE_PA                        # pulses at half full scale (it is a voltage, not a pressure)
    return np.stack([_fade(sound), tacho_pa], axis=1)


def _sets() -> List[Dict]:
    return [
        {
            "id": "loudness", "metric": "loudness_zwk", "glossary": "loudness",
            "title": ("Loudness: o mesmo ruído mais forte", "Loudness: the same noise, louder"),
            "about": ("Ruído rosa a 50, 60 e 70 dB SPL. A cada 10 dB a loudness quase dobra; compare N nos três.",
                      "Pink noise at 50, 60 and 70 dB SPL. Every 10 dB the loudness nearly doubles; compare N across the three."),
            "items": [("50 dB", lambda: _fade(pink_noise(20, 20000, 50, 5.0, 21))),
                      ("60 dB", lambda: _fade(pink_noise(20, 20000, 60, 5.0, 21))),
                      ("70 dB", lambda: _fade(pink_noise(20, 20000, 70, 5.0, 21)))],
        },
        {
            "id": "sharpness", "metric": "sharpness_din", "glossary": "agudeza",
            "title": ("Agudeza: ruído em frequências cada vez mais altas", "Sharpness: noise at higher and higher frequencies"),
            "about": ("Ruído de uma banda crítica, 60 dB SPL, centrado em 350 Hz, 1 kHz e 4 kHz. Quanto mais alta a banda, maior a agudeza.",
                      "Noise of one critical band, 60 dB SPL, centred at 350 Hz, 1 kHz and 4 kHz. The higher the band, the higher the sharpness."),
            "items": [("350 Hz", lambda: _fade(band_noise(300, 400, 60, 5.0, 31))),
                      ("1 kHz", lambda: _fade(band_noise(920, 1080, 60, 5.0, 31))),
                      ("4 kHz", lambda: _fade(band_noise(3700, 4400, 60, 5.0, 31)))],
        },
        {
            "id": "roughness", "metric": "roughness_dw", "glossary": "flutuacao-rapida",
            "title": ("Flutuação rápida: modulação a 70 Hz cada vez mais funda", "Roughness: deeper and deeper 70 Hz modulation"),
            "about": ("Tom de 1 kHz a 60 dB modulado em amplitude a 70 Hz, com profundidade de 30 %, 60 % e 100 %. O som fica mais “áspero ao ouvido”.",
                      "A 1 kHz tone at 60 dB amplitude-modulated at 70 Hz, 30 %, 60 % and 100 % deep. The sound gets rougher."),
            "items": [("m = 30 %", lambda: _fade(am_depth(1000, 70, 0.3, 60, 5.0))),
                      ("m = 60 %", lambda: _fade(am_depth(1000, 70, 0.6, 60, 5.0))),
                      ("m = 100 %", lambda: _fade(am_depth(1000, 70, 1.0, 60, 5.0)))],
        },
        {
            "id": "fluctuation", "metric": "fluctuation_ecma", "glossary": "flutuacao-lenta",
            "title": ("Flutuação lenta: modulação a 4 Hz cada vez mais funda", "Fluctuation strength: deeper and deeper 4 Hz modulation"),
            "about": ("Tom de 1 kHz a 60 dB modulado em amplitude a 4 Hz, com profundidade de 30 %, 60 % e 100 %. Dá para contar as batidas.",
                      "A 1 kHz tone at 60 dB amplitude-modulated at 4 Hz, 30 %, 60 % and 100 % deep. The beats can be counted."),
            "items": [("m = 30 %", lambda: _fade(am_depth(1000, 4, 0.3, 60, 5.0))),
                      ("m = 60 %", lambda: _fade(am_depth(1000, 4, 0.6, 60, 5.0))),
                      ("m = 100 %", lambda: _fade(am_depth(1000, 4, 1.0, 60, 5.0)))],
        },
        {
            "id": "tonality", "metric": "tonality_aures", "glossary": "tonalidade",
            "title": ("Tonalidade: um apito cada vez mais forte no ruído", "Tonality: a louder and louder whistle in noise"),
            "about": ("Ruído rosa de 45 dB SPL com um tom de 1 kHz a 35, 45 e 55 dB. O ruído é o mesmo; só o tom cresce.",
                      "Pink noise of 45 dB SPL with a 1 kHz tone at 35, 45 and 55 dB. The noise is the same; only the tone grows."),
            "items": [(f"{lv} dB", (lambda lv=lv: _fade(pink_noise(20, 20000, 45, 5.0, 41) + tone(1000, lv, 5.0)))) for lv in (35, 45, 55)],
        },
    ]


def _scenes() -> List[Dict]:
    return [
        {
            "id": "fan", "view": "normal", "metric": "tonality_aures", "channels": 1,
            "title": ("Ventilador com tom de pá", "Fan with a blade tone"),
            "about": ("Sintético: ruído de fluxo de ar com o tom de passagem das pás em 175 Hz (7 pás a 1500 RPM) e duas harmônicas. "
                      "Veja os picos no espectro e a tonalidade.",
                      "Synthetic: airflow noise with the blade-pass tone at 175 Hz (7 blades at 1500 RPM) and two harmonics. "
                      "Look at the peaks in the spectrum and at the tonality."),
            "make": lambda: _fade(fan(10.0, 61)),
        },
        {
            "id": "runup", "view": "orders", "metric": None, "channels": 2,
            "title": ("Motor acelerando, com tacômetro", "Motor run-up, with a tachometer"),
            "about": ("Sintético: rotação de 1200 a 4200 RPM em 10 s, ordens 1, 2 (a mais forte) e 4 no canal L e um pulso por volta no canal R "
                      "(tacômetro). Abre na análise de ordens, com a RPM lida do tacômetro.",
                      "Synthetic: speed from 1200 to 4200 RPM in 10 s, orders 1, 2 (the strongest) and 4 on channel L and one pulse per revolution "
                      "on channel R (tachometer). Opens in the order analysis, with the RPM read from the tachometer."),
            "make": lambda: run_up(10.0, 71),
        },
    ]


SETS = _sets()
SCENES = _scenes()
_MAKERS: Dict[str, object] = {}
for _s in SETS:
    for _lv, (_label, _mk) in zip(LEVELS, _s["items"]):
        _MAKERS[f"{_s['id']}_{_lv}"] = _mk
for _s in SCENES:
    _MAKERS[_s["id"]] = _s["make"]


def catalog(lang_pt: bool) -> Dict:
    k = 0 if lang_pt else 1
    return {
        "full_scale_pa": FULL_SCALE_PA, "sensitivity_mv_pa": SENSITIVITY_MV_PA, "fs_voltage": 1.0, "fs": FS,
        "scales": [{"id": s["id"], "metric": s["metric"], "glossary": s["glossary"], "title": s["title"][k], "about": s["about"][k],
                    "items": [{"id": f"{s['id']}_{lv}", "level": lv, "label": lab, "file_name": f"pysqa_ex_{s['id']}_{lv}.wav"}
                              for lv, (lab, _) in zip(LEVELS, s["items"])]} for s in SETS],
        "scenes": [{"id": s["id"], "view": s["view"], "metric": s["metric"], "channels": s["channels"], "title": s["title"][k],
                    "about": s["about"][k], "file_name": f"pysqa_ex_{s['id']}.wav"} for s in SCENES],
    }


def ids() -> List[str]:
    return list(_MAKERS)


def pressure(sound_id: str) -> np.ndarray:
    """The sound in pascals: 1-D for mono, (n, channels) otherwise (KeyError for an unknown id)."""
    return _MAKERS[sound_id]()


def samples(sound_id: str) -> np.ndarray:
    """What the WAV holds: the sound in 32-bit float, full scale = 1.0 (also how an upload of it is recognised, #382)."""
    return (pressure(sound_id) / FULL_SCALE_PA).astype(np.float32)


@lru_cache(maxsize=8)
def wav_bytes(sound_id: str) -> bytes:
    import soundfile as sf
    x = samples(sound_id)
    if np.max(np.abs(x)) >= 1.0:
        raise ValueError(f"example sound {sound_id} clips")
    buf = io.BytesIO()
    sf.write(buf, x, FS, subtype="FLOAT", format="WAV")
    return buf.getvalue()
