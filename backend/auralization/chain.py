"""Runs the auralization chain on a mono signal.

Blocks: Environment (room response, optional), HRTF (binaural positioning), background noise (optional, at a given
signal-to-noise ratio), Headphone (compensation or simulation of a measured response) and Level (a target in dB SPL,
applied last, so it counts everything that is played). Each ear ends up with one filter that
holds everything, so the signal is convolved once per ear. The structure is a list of steps so the next blocks
(headphone, level) are added without touching the callers.

How the room and the head are combined:
- BRIR (binaural response, one channel per ear): it already holds the head, so the HRTF block is ignored.
- RIR (one channel) with HRTF: the direct sound goes through the HRIR of the chosen direction; what comes after the
  first few milliseconds is the reverberation, made different for each ear (random-phase all-pass) so the two ears
  are not identical. It is a simplification: the early reflections are not placed in space.
- RIR without HRTF: the same response on both ears.
The room does not change the loudness: the total energy of the filters is kept equal to that of the head alone.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from math import gcd
from typing import Callable, List, Optional, Tuple

import numpy as np
from scipy.signal import oaconvolve, resample_poly

from utils.lang import msg

from . import headphone as headphone_mod
from . import level as level_mod
from . import hrtf as hrtf_mod
from .headphone import HeadphoneSet
from .noise import COLORS, mix_snr
from .rir import RirSet, decorrelate
from .sofa_io import HrtfSet

HrtfResolver = Callable[[str], Optional[HrtfSet]]
RirResolver = Callable[[str], Optional[RirSet]]
HeadphoneResolver = Callable[[str], Optional[HeadphoneSet]]

DIRECT_MS = 2.5          # what counts as the direct sound after its arrival
ONSET_REL = 0.1          # the sound arrives at the first sample within 20 dB of the peak (ISO 3382-1), even if a reflection is stronger
MAX_FILTER_S = 30.0


class ChainError(ValueError):
    """The chain asks for something that cannot be done (HTTP 400)."""


@dataclass
class HrtfStep:
    enabled: bool = True
    asset: str = hrtf_mod.SPHERE_ID
    azimuth: float = 0.0
    elevation: float = 0.0
    distance_m: float = 1.0


@dataclass
class EnvironmentStep:
    type: str = "none"                  # none | rir | brir
    asset: Optional[str] = None
    reverb_gain_db: float = 0.0         # level of everything after the direct sound, in dB


@dataclass
class NoiseStep:
    type: str = "none"                  # none | white | pink | brown
    snr_db: float = 15.0


@dataclass
class HeadphoneStep:
    mode: str = "off"                   # off | compensate | simulate
    asset: Optional[str] = None
    max_boost_db: float = 12.0


@dataclass
class LevelStep:
    mode: str = "off"                   # off | spl (a target in dB SPL) | source (keep the SPL of a calibrated recording)
    target_db_spl: float = 60.0
    fs_db_spl: float = 100.0            # SPL at the ear of a full-scale sine on the user's equipment
    weighting: str = "A"                # A | Z


@dataclass
class Chain:
    hrtf: HrtfStep = field(default_factory=HrtfStep)
    environment: EnvironmentStep = field(default_factory=EnvironmentStep)
    noise: NoiseStep = field(default_factory=NoiseStep)
    headphone: HeadphoneStep = field(default_factory=HeadphoneStep)
    level: LevelStep = field(default_factory=LevelStep)


@dataclass
class RenderResult:
    data: np.ndarray                # (n, 2) float64, may exceed full scale
    fs: int
    azimuth: float                  # direction really used (the nearest measured one)
    elevation: float
    peak_dbfs: float
    notes: List[str] = field(default_factory=list)
    gain_db: Optional[float] = None        # gain applied by the level step
    level_db_spl: Optional[float] = None   # level the result should have at the user's equipment
    ear_levels: Optional[Tuple[Optional[float], Optional[float]]] = None   # left and right, dB SPL; their energy mean is level_db_spl (#364)


def downmix(x: np.ndarray) -> np.ndarray:
    """One channel: the mean of the channels of a multichannel recording, or its strongest channel when they cancel (`cancels`)."""
    if x.ndim == 1:
        return np.asarray(x, dtype=np.float64)
    if cancels(x):
        return np.asarray(x[:, int(np.argmax(np.einsum("ij,ij->j", x, x, dtype=np.float64)))], dtype=np.float64)
    return x.mean(axis=1, dtype=np.float64)


def cancels(x: np.ndarray) -> bool:
    """Whether the channels cancel in the mean (one with its polarity reversed, #367): it holds 10 dB less than the mean of as many
    unrelated channels would."""
    if x.ndim == 1 or x.shape[1] < 2:
        return False
    each = float(np.mean(np.einsum("ij,ij->j", x, x, dtype=np.float64)))
    return each > 0 and float(np.sum(x.mean(axis=1, dtype=np.float64) ** 2)) < 0.1 * each / x.shape[1]


def distance_gain(distance_m: float) -> float:
    """Free-field spreading: 1/r relative to 1 m."""
    return 1.0 / max(float(distance_m), 0.1)


def _resample(x: np.ndarray, fs_from: float, fs_to: float) -> np.ndarray:
    if abs(fs_from - fs_to) <= 0.5:
        return x
    g = gcd(int(round(fs_to)), int(round(fs_from)))
    return resample_poly(x, int(round(fs_to)) // g, int(round(fs_from)) // g, axis=0)


def _pad(x: np.ndarray, n: int) -> np.ndarray:
    out = np.zeros(n)
    out[: len(x)] = x[:n]
    return out


def _onset(x: np.ndarray) -> int:
    a = np.abs(x)
    return int(np.argmax(a >= ONSET_REL * a.max()))


def _environment_filters(env: EnvironmentStep, fs: int, rir: RirSet, hrir: Optional[np.ndarray], dgain: float,
                         notes: List[str], reverb_gain_db: float, hrir_scale: float = 1.0,
                         diffuse: Optional[np.ndarray] = None) -> Tuple[np.ndarray, np.ndarray]:
    """One filter per ear that holds the room (and the head, when it is not already inside the response)."""
    r = _resample(rir.ir.astype(np.float64), rir.fs, fs)
    peak = float(np.max(np.abs(r)))
    if peak <= 0:
        raise ChainError(msg("A resposta ao impulso do ambiente está em silêncio.", "The room impulse response is silent."))
    r = r / peak
    gain = 10 ** (reverb_gain_db / 20.0)
    direct_n = int(round(DIRECT_MS * fs / 1000.0))
    starts = [_onset(r[:, c]) for c in range(r.shape[1])]
    p = min(starts)                                 # drop the lead-in, keep the delay between the ears
    r = r[p:]
    cut = direct_n + (max(starts) - p)              # everything after this is reverberation

    if env.type == "brir":
        if r.shape[1] != 2:
            raise ChainError(msg("Uma BRIR precisa de 2 canais (esquerda e direita).", "A BRIR needs 2 channels (left and right)."))
        if hrir is not None:
            notes.append(msg("A BRIR já inclui a cabeça: o bloco HRTF foi ignorado.", "The BRIR already includes the head: the HRTF block was ignored."))
        h = r.copy()
        h[cut:] *= gain
        return h[:, 0], h[:, 1]

    mono = r.mean(axis=1) if r.shape[1] > 1 else r[:, 0]
    tail = mono[cut:] * gain
    if hrir is None:
        h = np.concatenate([mono[:cut], tail])
        return h, h.copy()
    # The direct sound of the response goes through the head; the rest gets the scale of the set and waits for the direct
    # sound to reach the first ear. So the ratio between the two is the one of the room, whatever the set (#349). A measured
    # head also colours it, as sound from everywhere (`diffuse`, which holds the scale of the set; #367).
    lead = min(_onset(hrir[ear]) for ear in range(2))
    if diffuse is not None and len(tail):
        tails = [oaconvolve(tail, d) for d in diffuse]
    else:
        tails = [tail * hrir_scale] * 2
    n = max(hrir.shape[1] + cut, lead + cut + len(tails[0]))
    out = []
    for ear in range(2):
        direct = _pad(oaconvolve(mono[:cut], hrir[ear]) * dgain, n)
        late = np.zeros(n)
        late[lead + cut:lead + cut + len(tails[ear])] = decorrelate(tails[ear], ear, fs) if len(tail) else tail
        out.append(direct + late)
    return out[0], out[1]


def render(mono: np.ndarray, fs: int, chain: Chain, resolve_hrtf: HrtfResolver,
           resolve_rir: Optional[RirResolver] = None, resolve_headphone: Optional[HeadphoneResolver] = None,
           source_spl: Optional[float] = None, silent_ok: bool = False) -> RenderResult:
    """`silent_ok`: a silent result keeps its silence when a level is asked for (the preview of a file that begins with silence, #367)."""
    notes: List[str] = []
    x = np.asarray(mono, dtype=np.float32)
    step, env = chain.hrtf, chain.environment
    az, el = step.azimuth, step.elevation

    hrir: Optional[np.ndarray] = None
    hrir_scale, diffuse = 1.0, None
    dgain = distance_gain(step.distance_m)
    if step.enabled:
        hset = resolve_hrtf(step.asset)
        if hset is None:
            raise ChainError(msg("O conjunto de HRTF não está mais no servidor. Envie o arquivo SOFA de novo.",
                                 "The HRTF set is no longer on the server. Upload the SOFA file again."))
        hrir, az, el = hrtf_mod.hrir_for(hset, step.azimuth, step.elevation, fs)
        if env.type == "rir":
            if not np.any(hrir):
                raise ChainError(msg("A HRTF desta direção está em silêncio. Escolha outra direção ou outro arquivo SOFA.",
                                     "The HRTF of this direction is silent. Choose another direction or another SOFA file."))
            hrir_scale, diffuse = hrtf_mod.free_field_gain(hset), hrtf_mod.diffuse_filters(hset, fs)
        if not hset.builtin and (abs(az - hrtf_mod.wrap_deg(step.azimuth)) > 10 or abs(el - step.elevation) > 15):
            notes.append(msg(f"A direção medida mais próxima é azimute {az:.0f}°, elevação {el:.0f}°.",
                             f"The nearest measured direction is azimuth {az:.0f}°, elevation {el:.0f}°."))

    if env.type != "none":
        rir = resolve_rir(env.asset) if (resolve_rir and env.asset) else None
        if rir is None:
            raise ChainError(msg("A resposta ao impulso do ambiente não está mais no servidor. Envie o arquivo de novo.",
                                 "The room impulse response is no longer on the server. Upload the file again."))
        if rir.fs < 0.9 * fs:
            notes.append(msg(f"A resposta da sala tem {rir.fs / 1000:g} kHz e o áudio {fs / 1000:g} kHz: acima de {rir.fs / 2000:g} kHz o resultado fica sem som. Use uma resposta com a taxa do áudio.",
                             f"The room response is at {rir.fs / 1000:g} kHz and the audio at {fs / 1000:g} kHz: above {rir.fs / 2000:g} kHz the result has no sound. Use a response at the rate of the audio."))
        if env.type == "brir":
            az, el = 0.0, 0.0
        # The room does not make the sound louder: the filters are scaled so that, with no reverberation change (0 dB),
        # the total energy equals that of the head alone (or of a unit impulse), and the same scale is kept when the
        # reverberation level is changed.
        base = _environment_filters(env, fs, rir, hrir, dgain, [], 0.0, hrir_scale, diffuse)
        e_base = float(np.mean([np.sum(f ** 2) for f in base]))
        e_ref = float(np.mean(np.sum(hrir ** 2, axis=1))) * dgain ** 2 if (hrir is not None and env.type != "brir") else 1.0
        scale = float(np.sqrt(e_ref / e_base)) if e_base > 0 else 1.0
        hl, hr_ = _environment_filters(env, fs, rir, hrir, dgain, notes, env.reverb_gain_db, hrir_scale, diffuse)
        hl, hr_ = hl * scale, hr_ * scale
        if len(hl) > MAX_FILTER_S * fs:
            raise ChainError(msg("A resposta ao impulso é longa demais depois da reamostragem.", "The impulse response is too long after resampling."))
        filters = (hl, hr_)
    elif hrir is not None:
        filters = (hrir[0] * dgain, hrir[1] * dgain)
    else:
        filters = None

    if filters is None:
        out = np.stack([x, x], axis=1)
    else:
        out = np.stack([oaconvolve(x, f.astype(np.float32)) for f in filters], axis=1)

    out = out.astype(np.float64)
    if chain.noise.type != "none":
        if chain.noise.type not in COLORS:
            raise ChainError(msg("Tipo de ruído desconhecido.", "Unknown noise type."))
        out = mix_snr(out, fs, chain.noise.type, chain.noise.snr_db)
    hp, lv = chain.headphone, chain.level
    if lv.mode != "off" and lv.weighting not in level_mod.WEIGHTINGS:
        raise ChainError(msg("Ponderação desconhecida (use A ou Z).", "Unknown weighting (use A or Z)."))
    # The target is the level at the ear. A compensated headphone gives back the signal from before its inverse filter, so the
    # level is measured there; a simulated one is what the ear gets, so it is measured after (#363).
    powers = level_mod.channel_powers(out, fs, lv.weighting) if lv.mode != "off" and hp.mode == "compensate" else None
    if hp.mode != "off":
        hset = resolve_headphone(hp.asset) if (resolve_headphone and hp.asset) else None
        if hset is None:
            raise ChainError(msg("A resposta do fone não foi encontrada. Envie o arquivo de novo ou escolha um da biblioteca.",
                                 "The headphone response was not found. Upload the file again or pick one from the library."))
        try:
            fir = headphone_mod.design(hset, fs, hp.mode, hp.max_boost_db)
        except headphone_mod.HeadphoneError as exc:
            raise ChainError(str(exc))
        out = np.stack([oaconvolve(out[:, c], fir) for c in range(out.shape[1])], axis=1)
    gain_applied: Optional[float] = None
    spl_set: Optional[float] = None
    ears: Optional[Tuple[Optional[float], Optional[float]]] = None
    if lv.mode != "off" and not (silent_ok and not np.any(out)):
        if lv.mode == "source":
            if source_spl is None:
                raise ChainError(msg("Este áudio não tem calibração. Calibre o microfone no Pós-processamento ou escolha um nível-alvo.",
                                     "This audio has no calibration. Calibrate the microphone in Post-Processing or choose a target level."))
            spl_set = float(source_spl)
        else:
            spl_set = float(lv.target_db_spl)
        try:
            if powers is None:
                powers = level_mod.channel_powers(out, fs, lv.weighting)
            current = level_mod.power_db(float(np.mean(powers)))
        except level_mod.LevelError as exc:
            raise ChainError(str(exc))
        gain_applied = level_mod.gain_db(current, spl_set, lv.fs_db_spl)
        out = out * 10 ** (gain_applied / 20.0)
        ears = tuple(float(lv.fs_db_spl + gain_applied + level_mod.power_db(p)) if p > 0 else None for p in powers)
        if hp.mode == "compensate":
            notes.append(msg("O nível vale na orelha, com o fone. O arquivo leva o filtro inverso do fone, e o Pós-processamento mede o arquivo: para calcular métricas do que chega à orelha, gere outro sem a compensação.",
                             "The level is the one at the ear, with the headphone on. The file carries the inverse filter of the headphone, and Post-Processing measures the file: for metrics of what reaches the ear, create another one without the compensation."))
    peak = float(np.max(np.abs(out))) if out.size else 0.0
    peak_db = 20 * np.log10(peak) if peak > 0 else -200.0
    if peak > 1.0:
        notes.append(msg(f"O pico passa de 0 dBFS ({peak_db:+.1f} dBFS): o arquivo guarda o valor exato, mas a reprodução satura. Reduza o nível da fonte.",
                         f"The peak exceeds 0 dBFS ({peak_db:+.1f} dBFS): the file keeps the exact value, but playback will clip. Lower the source level."))
    return RenderResult(data=out, fs=fs, azimuth=az, elevation=el, peak_dbfs=peak_db, notes=notes,
                        gain_db=gain_applied, level_db_spl=spl_set, ear_levels=ears)
