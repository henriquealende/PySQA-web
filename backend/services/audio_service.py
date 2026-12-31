"""High-level audio analysis helpers called by the routers."""
from __future__ import annotations

import copy
import io
import math
import os
import tempfile
import time
import uuid
from pathlib import Path
from typing import Any, Dict, List, NamedTuple, Optional, Tuple

import numpy as np
from scipy.signal import spectrogram as scipy_spectrogram, hilbert, oaconvolve

from services.session_store import AudioEntry, audio_ram_mb, new_audio_id, persist_session, usable_audio_id
from utils.example_content import audio_fingerprint
from utils import limits
from utils.lang import msg
from utils import audio_io
from utils.series_stats import series_statistics

# ── Pre-warmed metric singletons ──────────────────────────────────────────────
_LOUD = _SHARP = _ROUGH = _TON = _MPI = None

def _init_singletons():
    global _LOUD, _SHARP, _ROUGH, _TON, _MPI
    try:
        from psychoacoustics.loudness import Loudness
        _LOUD = Loudness()
    except Exception:
        pass
    try:
        from psychoacoustics.sharpness_din import Sharpnes_DIN
        _SHARP = Sharpnes_DIN()
    except Exception:
        pass
    try:
        from psychoacoustics.roughness import Roughness
        _ROUGH = Roughness()
    except Exception:
        pass
    try:
        from psychoacoustics.tonality import TonalityECMA
        _TON = TonalityECMA()
    except Exception:
        pass
    try:
        from psychoacoustics.mpi import IPM
        _MPI = IPM()
    except Exception:
        pass

_init_singletons()

# ── shared tmp dir ─────────────────────────────────────────────────────────
TMP_DIR = Path(os.environ.get("PYSQA_TMP_DIR") or Path(__file__).parent.parent / "tmp_sessions")
TMP_DIR.mkdir(parents=True, exist_ok=True)

# Max samples returned for waveform (down-sampled for rendering speed)
_WAVEFORM_MAX_POINTS = 8_000

# ── I/O ───────────────────────────────────────────────────────────────────────

def load_audio(file_bytes: bytes, filename: str, audio_id: Optional[str] = None) -> AudioEntry:
    """Decode a WAV, FLAC or AIFF file (utils/audio_io.py), normalise to float64 (full scale = 1.0) and keep a copy on disk."""
    header = audio_io.describe(file_bytes)
    norm, sr = audio_io.read_audio(io.BytesIO(file_bytes))

    channels = 1 if norm.ndim == 1 else norm.shape[1]
    n_samples = norm.shape[0]
    duration_s = n_samples / sr

    # The copy on disk is what is played, downloaded and reloaded after a restart, so it must not lose
    # quality: keep the upload exactly as it came whenever a browser can play it (a WAV of 8, 16, 24 or 32-bit
    # samples, or a FLAC); otherwise (AIFF, double precision, A-law ...) write 32-bit float WAV, which holds every sample of a file of up to 24 bits.
    audio_id = usable_audio_id(audio_id) or new_audio_id()
    keep = audio_io.browser_can_play(header)
    tmp_path = TMP_DIR / f"{uuid.uuid4().hex}{audio_io.suffix_for(header) if keep else '.wav'}"      # the file name never comes from client input
    if keep:
        tmp_path.write_bytes(file_bytes)
    else:
        import soundfile as sf
        sf.write(str(tmp_path), norm, sr, subtype="FLOAT", format="WAV")

    return AudioEntry(
        audio_id=audio_id,
        name=filename,
        sample_rate=sr,
        channels=channels,
        duration_s=duration_s,
        data=norm,
        raw_path=tmp_path,
        sources=[audio_fingerprint(norm, sr)],
    )


def _mono(data: np.ndarray, channel: int = 0) -> np.ndarray:
    """One channel of the signal (channel 0 by default) as float64: audio is stored in float32, calculations run in float64."""
    if data.ndim == 1:
        return np.asarray(data, dtype=np.float64)
    return np.asarray(data[:, channel], dtype=np.float64)


def _as64(data: np.ndarray) -> np.ndarray:
    """The whole signal (all channels) as float64, for the processing steps that change every channel."""
    return np.asarray(data, dtype=np.float64)


# ── Sections ──────────────────────────────────────────────────────────────────
# The user may analyse only a part of a file. The computations below take an optional
# [t0, t1] (seconds) and run on that slice of the signal. A numpy slice is a view, so a
# section costs no extra memory, and the memory budget is judged on its own duration:
# that is what lets a long file be analysed in pieces on a small server.

MIN_SECTION_S = 0.05
_MAX_SECTION_RESULTS = 8        # section results kept per file (the oldest are dropped)


class SectionError(ValueError):
    """The requested section cannot be analysed (HTTP 400)."""


# Metrics that no longer exist, with the one that replaces them. A request for one (an old browser tab, a saved
# configuration, an API client) is refused with a readable message instead of being computed with another model.
REMOVED_METRICS = {"fluctuation_strength": "fluctuation_ecma"}


class MetricRemovedError(ValueError):
    """The requested metric was removed from PySQA Web (HTTP 410)."""


def check_metric_not_removed(metric_key: str) -> None:
    new = REMOVED_METRICS.get(metric_key)
    if new:
        raise MetricRemovedError(msg(
            f"A métrica «{metric_key}» (fluctuation strength própria) foi removida na versão 0.3.0; use «{new}» (ECMA-418-2, cláusula 9).",
            f"The metric '{metric_key}' (in-house fluctuation strength) was removed in version 0.3.0; use '{new}' (ECMA-418-2, clause 9) instead."))


class _Slice(NamedTuple):
    entry: AudioEntry           # what to compute on: the entry itself, or a view of one section of it
    offset_s: float             # time of its first sample inside the whole file
    start: int                  # first sample (inclusive) and last sample (exclusive) in the whole file
    end: int
    whole: bool

    @property
    def span(self) -> Optional[List[float]]:
        """[t0, t1] in seconds, or None when the whole file is analysed."""
        if self.whole:
            return None
        return [round(self.offset_s, 6), round(self.end / self.entry.sample_rate, 6)]


def _float64_mono(entry: AudioEntry) -> AudioEntry:
    """A one-channel entry (a mono file or a channel view) whose samples are float64, for the calculations that read entry.data.
    The audio is stored in float32 (issue #41); only the one channel being analysed is converted. The copy shares the cache dict
    of *entry*, so results are still cached on the file. A multichannel entry is returned as it is: its readers take one channel
    with _mono, which converts it."""
    if entry.data.ndim != 1 or entry.data.dtype == np.float64:
        return entry
    view = copy.copy(entry)
    view.data = np.asarray(entry.data, dtype=np.float64)
    return view


def _section(entry: AudioEntry, t0: Optional[float] = None, t1: Optional[float] = None, as_float64: bool = True) -> _Slice:
    n = entry.data.shape[0]
    sr = entry.sample_rate
    if t0 is None and t1 is None:
        return _Slice(_float64_mono(entry) if as_float64 else entry, 0.0, 0, n, True)
    lo = 0.0 if t0 is None else float(t0)
    hi = n / sr if t1 is None else float(t1)
    if not (math.isfinite(lo) and math.isfinite(hi)):
        raise SectionError(msg("Os limites do trecho precisam ser números.", "The section limits must be numbers."))
    if hi <= lo:
        # #283: an inverted section was told it "must last at least 0.05 s"
        raise SectionError(msg(f"O trecho termina ({hi:.2f} s) antes de começar ({lo:.2f} s): troque o início e o fim.",
                               f"The section ends ({hi:.2f} s) before it starts ({lo:.2f} s): swap the start and the end."))
    start = int(round(max(lo, 0.0) * sr))
    end = min(int(round(hi * sr)), n)
    if start >= n:
        raise SectionError(msg(f"O trecho começa em {lo:.2f} s, mas este arquivo dura só {n / sr:.2f} s.",
                               f"The section starts at {lo:.2f} s but this file lasts only {n / sr:.2f} s."))
    if end - start < max(1, int(MIN_SECTION_S * sr)):
        raise SectionError(msg(f"O trecho precisa durar pelo menos {MIN_SECTION_S:g} s.",
                               f"The section must last at least {MIN_SECTION_S:g} s."))
    if start == 0 and end == n:
        return _Slice(_float64_mono(entry) if as_float64 else entry, 0.0, 0, n, True)
    view = copy.copy(entry)
    view.data = entry.data[start:end]
    if as_float64 and view.data.ndim == 1:
        view.data = np.asarray(view.data, dtype=np.float64)
    view.duration_s = (end - start) / sr
    view._cache = {}                # results of a section are cached on the real entry, under a key of their own
    return _Slice(view, start / sr, start, end, False)


def section_span(entry: AudioEntry, t0: Optional[float], t1: Optional[float]) -> Optional[List[float]]:
    """The [t0, t1] that will really be analysed (clamped to the file), or None for the whole file."""
    return _section(entry, t0, t1, as_float64=False).span


def _shift_time(result: Dict[str, Any], offset_s: float) -> Dict[str, Any]:
    """Time axes of a section start at 0; put them back on the timeline of the whole file."""
    td = result.get("time_data")
    if td and "t" in td:
        td["t"] = [round(x + offset_s, 6) for x in td["t"]]
    if result.get("sound_span"):
        result["sound_span"] = [round(x + offset_s, 6) for x in result["sound_span"]]
    return result


#: A sample counts as digital silence below this fraction of the peak (-100 dB): exact zeros, or a dither of a few LSB in a padded file.
SILENCE_REL = 1e-5
#: The silence is left out only around a sound at least this long. For a short event (a click, a tone pulse) N5 keeps the whole
#: file: the ISO 532-1 workbooks do the same for their tone pulses of 10 to 500 ms, and N5 of a few samples would be the peak.
MIN_SOUND_S = 1.0


def sound_span(x: np.ndarray, sr: int):
    """(start, end) in s of the part of *x* between its leading and trailing digital silence, or None when there is
    none to leave out (or the signal is all silence). ISO 532-1 Annex B computes N5 without these silent intervals."""
    a = np.abs(np.asarray(x, dtype=np.float64).ravel())
    if a.size == 0:
        return None
    peak = float(a.max())
    if peak <= 0:
        return None
    loud = np.flatnonzero(a > peak * SILENCE_REL)
    first, last = int(loud[0]), int(loud[-1])
    if first == 0 and last == a.size - 1:
        return None
    if (last + 1 - first) / sr < MIN_SOUND_S:
        return None
    return [round(first / sr, 6), round((last + 1) / sr, 6)]


# ── Channels ──────────────────────────────────────────────────────────────────
# A file can have any number of channels (a binaural recording, a 16-channel measurement). The user chooses
#   * the channel the metrics use (`channel`, default 0), and
#   * the channels the charts show: one or two (`channel` and `channel2`; none given: the first two, as for any stereo file).
# Each calculation below is written for one channel; `_both_channels` runs it on the chosen ones and lists the per-channel
# arrays in `channels` (the top-level arrays are the first chosen channel, which is what a mono file returns).
# Channels are numbered from 0 here and in the API; the names shown are "L"/"R" for a stereo file and "1".."N" otherwise.
# Psychoacoustic metrics are not doubled: they use one channel (see compute_metric).

class ChannelError(ValueError):
    """The requested channel does not exist in the file (HTTP 400)."""


def n_channels(entry: AudioEntry) -> int:
    return 1 if entry.data.ndim == 1 else int(entry.data.shape[1])


def channel_name(index: int, n: int) -> str:
    """Name of channel *index* (from 0) of a file with *n* channels: "L"/"R" for stereo, the 1-based number otherwise."""
    return ("L", "R")[index] if n == 2 else str(index + 1)


def check_channel(entry: AudioEntry, ch) -> int:
    """*ch* as an int, or ChannelError (translated) when the file has no such channel."""
    n = n_channels(entry)
    try:
        c = int(ch)
    except (TypeError, ValueError):
        c = -1
    if not 0 <= c < n:
        raise ChannelError(msg(
            f"O canal {ch} não existe: este arquivo tem {n} canal(is), numerados de 0 a {n - 1}.",
            f"Channel {ch} does not exist: this file has {n} channel(s), numbered 0 to {n - 1}."))
    return c


def _channel_view(entry: AudioEntry, ch: int) -> AudioEntry:
    """The entry seen as a mono file made of channel *ch* (the entry itself when it is mono and ch is 0)."""
    ch = check_channel(entry, ch)
    if entry.data.ndim == 1:
        return entry
    view = copy.copy(entry)
    view.data = entry.data[:, ch]           # a float32 view; _section turns the part that is analysed into float64
    view._cache = {}
    return view


def chosen_channels(entry: AudioEntry, channel: Optional[int] = None, channel2: Optional[int] = None) -> List[int]:
    """The channels a chart shows: the two given (or one), validated; with none given, the first two (the only one of a mono file)."""
    n = n_channels(entry)
    if channel is None and channel2 is None:
        return list(range(min(n, 2)))
    picks = [check_channel(entry, 0 if channel is None else channel)]
    if channel2 is not None and int(channel2) != picks[0]:
        picks.append(check_channel(entry, channel2))
    return picks


def _label_channel(out: Dict[str, Any], entry: AudioEntry, ch: int) -> None:
    n = n_channels(entry)
    if n > 1:
        out["channel"] = ch
        out["channel_name"] = channel_name(ch, n)


def _both_channels(entry: AudioEntry, fn, keys: Tuple[str, ...], *args, channel: Optional[int] = None,
                   channel2: Optional[int] = None, **kwargs) -> Dict[str, Any]:
    picks = chosen_channels(entry, channel, channel2)
    n = n_channels(entry)
    results = [fn(_channel_view(entry, c), *args, **kwargs) for c in picks]
    first = results[0]
    _label_channel(first, entry, picks[0])
    if len(picks) > 1:
        first["channels"] = [{"name": channel_name(c, n), "index": c, **{k: r[k] for k in keys}} for c, r in zip(picks, results)]
    return first


# ── Waveform ──────────────────────────────────────────────────────────────────

_SPECTRUM_MAX_POINTS = 2_400
_SPECTRUM_EXPORT_POINTS = 262_144      # an export asks for up to this many lines at full resolution (#290)
_SPECTROGRAM_MAX_COLUMNS = 400   # time columns sent to the plot

# Peak-preserving reduction for plotting. Plain decimation (x[::step]) drops whatever
# falls between the kept samples: a clipped burst or a narrow tone can vanish from the
# plot. These helpers keep the extremes of every bucket instead.

def _bucket_edges(n: int, buckets: int) -> np.ndarray:
    """Start index of each of *buckets* contiguous, near-equal slices of an n-sample signal."""
    return np.linspace(0, n, buckets + 1, dtype=np.int64)[:-1]


def _minmax_envelope(x: np.ndarray, sr: int, max_points: int) -> Tuple[np.ndarray, np.ndarray]:
    """Reduce *x* to at most *max_points* samples without losing peaks.

    Every bucket contributes its minimum and its maximum, both placed at the bucket
    centre, so plotting the result as a line draws the true min/max envelope.
    """
    n = len(x)
    idx = _bucket_edges(n, max(1, max_points // 2))
    ends = np.append(idx[1:], n)
    y = np.empty(2 * len(idx))
    y[0::2] = np.minimum.reduceat(x, idx)
    y[1::2] = np.maximum.reduceat(x, idx)
    return np.repeat((idx + ends) / 2.0 / sr, 2), y


def _log_reduce(freqs: np.ndarray, mag: np.ndarray, max_points: int):
    """Reduce a linear-magnitude spectrum to ~max_points log-spaced buckets.

    Returns (centre_freqs, peak, rms, peak_freqs) per bucket. The peak keeps narrow tones at their
    true level, and peak_freqs is the line it came from (#344: at the bucket's centre a 3000 Hz tone read 2997 Hz); the rms (power mean) keeps the noise floor honest. Buckets are laid out
    in bin indices, so low frequencies (fewer bins than buckets) keep full resolution.
    """
    n = len(freqs)
    edges = np.geomspace(freqs[1], freqs[-1], max_points + 1)
    idx = np.unique(np.searchsorted(freqs, edges[:-1]))
    idx = idx[idx >= 1]
    ends = np.append(idx[1:], n)
    peak = np.maximum.reduceat(mag, idx)
    rms = np.sqrt(np.add.reduceat(mag ** 2, idx) / (ends - idx))
    centre = (freqs[idx] + freqs[ends - 1]) / 2.0
    at = np.array([a + int(np.argmax(mag[a:b])) for a, b in zip(idx, ends)], dtype=np.int64)
    return centre, peak, rms, freqs[at]


_P_REF_PA = 20e-6
_FAST_TAU_S = 0.125         # "Fast" time weighting of a sound level meter


def _db(power: float) -> Optional[float]:
    """10 log10 of a mean square in Pa^2 re (20 uPa)^2; None for silence."""
    return float(10.0 * np.log10(power / _P_REF_PA ** 2)) if power > 0 else None


def _signal_stats(x: np.ndarray, fs: int, cal_pa: Optional[float]) -> Dict[str, Any]:
    """Mean, standard deviation, minimum and maximum of the samples (Pa when calibrated, full scale otherwise)
    and, when calibrated, the levels LZeq, LAeq, LZmax, LAmax (Fast, 125 ms) and Lpeak in dB re 20 uPa."""
    from scipy.signal import lfilter
    from processing.filtering import apply_weighting
    x = np.asarray(x, dtype=np.float64)
    scale = cal_pa if cal_pa else 1.0
    p = x * scale
    out: Dict[str, Any] = {
        "mean": float(np.mean(p)), "std": float(np.std(p)),
        "min": float(np.min(p)), "max": float(np.max(p)),
        "levels": None,
    }
    if not cal_pa:
        return out

    def fast_max(sig: np.ndarray) -> Optional[float]:
        # the same meter as the level_laf metric: Fast from zero (IEC 61672-1). Starting from p²(0), the instantaneous
        # square of the first sample, read 3 dB high for a tone starting at its peak and 17 dB for a click at sample 0 (#287)
        from psychoacoustics.levels import exponential_mean_square
        return _db(float(np.max(exponential_mean_square(sig * sig, int(fs), _FAST_TAU_S))))

    pa = apply_weighting(p, int(fs), "A")
    peak = float(np.max(np.abs(p)))
    out["levels"] = {
        "lzeq": _db(float(np.mean(p * p))), "laeq": _db(float(np.mean(pa * pa))),
        "lzmax": fast_max(p), "lamax": fast_max(pa),
        "lpeak": _db(peak * peak),
    }
    return out


def _compute_waveform(entry: AudioEntry, t0: Optional[float] = None, t1: Optional[float] = None) -> Dict[str, Any]:
    mono = _mono(entry.data)
    n = len(mono)
    if n > _WAVEFORM_MAX_POINTS:
        t_ds, mono_ds = _minmax_envelope(mono, entry.sample_rate, _WAVEFORM_MAX_POINTS)
    else:
        mono_ds = mono
        t_ds = np.arange(n) / entry.sample_rate

    calibrated = entry.calibration_pa is not None
    scale = entry.calibration_pa if calibrated else 1.0     # Pa when calibrated (the axis says so), full scale otherwise
    # the curve is always the whole file; the statistics follow the section, like the spectrum and the metrics beside them (#282)
    sec = _section(entry, t0, t1, as_float64=False)
    part, span = (mono, None) if sec.whole else (mono[sec.start:sec.end], sec.span)
    return {
        "t": np.round(t_ds, 6).tolist(),
        "amplitude": np.round(mono_ds * scale, 6).tolist(),
        "peak": float(np.max(np.abs(mono))) if n else 0.0,  # always in full scale: it is compared with clipping
        "reduced": n > _WAVEFORM_MAX_POINTS,                # True: min and max of each bucket, interleaved
        "calibrated": calibrated,
        "duration_s": entry.duration_s,
        "sample_rate": entry.sample_rate,
        "stats": _signal_stats(part, entry.sample_rate, entry.calibration_pa) if len(part) else None,   # at full resolution
        "stats_section": span,              # the section the statistics are of (#282), None = the whole file
    }


def compute_waveform(entry: AudioEntry, channel: Optional[int] = None, channel2: Optional[int] = None,
                     t0: Optional[float] = None, t1: Optional[float] = None) -> Dict[str, Any]:
    out = _both_channels(entry, _compute_waveform, ("amplitude", "peak", "stats"), t0, t1, channel=channel, channel2=channel2)
    if "channels" in out:
        out["peak"] = max(c["peak"] for c in out["channels"])      # the clipping warning looks at both
    return out


# ── Spectrum (FFT, Welch average) ────────────────────────────────────────────

SPECTRUM_WINDOWS = {"hann": "hann", "hanning": "hann", "hamming": "hamming", "blackman": "blackman",
                    "flattop": "flattop", "rect": "boxcar", "rectangular": "boxcar", "boxcar": "boxcar"}
_WELCH_BATCH = 256          # segments transformed at once (bounds the memory of a long file)
SPECTRUM_DEFAULT_NPERSEG_48K = 8192     # block size at 48 kHz (df = 5.86 Hz); scaled with the sample rate


def default_spectrum_nperseg(fs: int) -> int:
    """The default block size: 8192 samples at 48 kHz, the power of two that keeps the same resolution at other rates."""
    return int(2 ** np.round(np.log2(SPECTRUM_DEFAULT_NPERSEG_48K * fs / 48000.0)))


def _welch_power(x: np.ndarray, fs: int, nperseg: int, overlap_pct: float, window: str) -> Tuple[np.ndarray, int, float, float]:
    """Average of the periodograms of overlapping, windowed blocks of *x* (Welch).

    Returns (mean |X|^2 per line, number of averages, sum(w), sum(w^2)); the callers scale it. No detrending: the mean of
    the signal stays in the DC line. With nperseg >= len(x) it is one periodogram of the whole signal.
    """
    from scipy.signal import get_window
    n = len(x)
    nperseg = int(min(max(nperseg, 8), n))
    w = np.hanning(nperseg) if window == "hann" and nperseg == n else get_window(window, nperseg)
    hop = max(1, int(round(nperseg * (1.0 - overlap_pct / 100.0)))) if nperseg < n else nperseg
    starts = np.arange(0, n - nperseg + 1, hop)
    acc = np.zeros(nperseg // 2 + 1)
    for i in range(0, len(starts), _WELCH_BATCH):
        idx = starts[i:i + _WELCH_BATCH]
        seg = np.lib.stride_tricks.sliding_window_view(x, nperseg)[idx] * w
        acc += np.sum(np.abs(np.fft.rfft(seg, axis=1)) ** 2, axis=0)
    return acc / len(starts), len(starts), float(np.sum(w)), float(np.sum(w * w))


def compute_spectrum(entry: AudioEntry, t0: Optional[float] = None, t1: Optional[float] = None,
                     params: Optional[dict] = None, channel: Optional[int] = None, channel2: Optional[int] = None) -> Dict[str, Any]:
    """Averaged spectrum of the file, one curve per chosen channel (at most two; the first two when none is chosen).

    The signal is cut into overlapping blocks of `nperseg` samples (frequency resolution df = fs / nperseg), each block is
    windowed, and the power of the blocks is averaged (Welch). `params`:
      nperseg  block size in samples; 0 = the whole file in one block (a single FFT); absent = default (8192 at 48 kHz,
               the whole file when it is shorter). `df` (Hz) sets it from the resolution instead.
      overlap  percent, default 50 (ignored for a single block)
      window   hann (default), hamming, blackman, flattop, rect
      scaling  "spectrum": level of the RMS value of each line, dB SPL re 20 uPa when calibrated, dBFS otherwise (a
               full-scale sine reads 0 dBFS, as before); a stationary sine reads its own level wherever it falls between lines
               to within the scalloping loss of the window.
               "psd": power spectral density, dB re (20 uPa)^2/Hz when calibrated, dBFS/Hz (re 1 FS^2/Hz) otherwise;
               its integral over frequency is the mean square of the signal (Parseval).
    `magnitude_db` is the first channel; a stereo file also lists both curves in `channels`. When the curve is reduced for
    plotting each point is the peak of its bucket, so a tone never disappears. The parameters actually used are returned
    in `params` (fs, nperseg, df_hz, n_averages, overlap_pct, window, scaling, enbw_hz) with the `unit` of the level.
    """
    p = params or {}
    picks = chosen_channels(entry, channel, channel2)
    n_total = n_channels(entry)
    sec = _section(entry, t0, t1)
    entry = sec.entry
    limits.check_budget("spectrum", entry.duration_s, entry.sample_rate, audio_ram_mb())
    calibrated = entry.calibration_pa is not None
    fs = int(entry.sample_rate)
    n = entry.data.shape[0]

    scaling = str(p.get("scaling") or "spectrum").lower()
    if scaling not in ("spectrum", "psd"):
        raise SectionError(msg("Escala do espectro desconhecida: use 'spectrum' ou 'psd'", "Unknown spectrum scaling: use 'spectrum' or 'psd'"))
    win_name = SPECTRUM_WINDOWS.get(str(p.get("window") or "hann").lower())
    if win_name is None:
        raise SectionError(msg("Janela desconhecida: " + str(p.get("window")), "Unknown window: " + str(p.get("window"))))
    overlap = float(p.get("overlap", 50.0) if p.get("overlap") is not None else 50.0)
    if not 0.0 <= overlap < 100.0:
        raise SectionError(msg("A sobreposição precisa estar entre 0 e 100 %", "The overlap must be between 0 and 100 %"))
    if p.get("df"):
        nperseg = int(round(fs / float(p["df"])))
    elif p.get("nperseg") is None:
        nperseg = default_spectrum_nperseg(fs)
    else:
        nperseg = int(p["nperseg"])
    if nperseg <= 0 or nperseg >= n:
        nperseg = n                                        # the whole file in one block
    nperseg = max(nperseg, min(8, n))

    ref = 20e-6 if calibrated else 1.0
    curves: List[np.ndarray] = []
    out_freqs = np.fft.rfftfreq(nperseg, d=1.0 / fs)
    n_avg, sw, sw2 = 1, 1.0, 1.0
    for ch in picks:
        x = entry.data if entry.data.ndim == 1 else entry.data[:, ch]
        x = np.asarray(x, dtype=np.float64)
        if calibrated:
            x = x * entry.calibration_pa                   # Pa
        pw, n_avg, sw, sw2 = _welch_power(x, fs, nperseg, overlap, win_name)
        if scaling == "spectrum":
            line = 2.0 * pw / (sw * sw)                    # mean square of the sine in each line (one-sided)
            line[0] /= 2.0
            if nperseg % 2 == 0:
                line[-1] /= 2.0
            if not calibrated:
                line = 2.0 * line                          # dBFS by peak amplitude: a full-scale sine is 0 dBFS
        else:
            line = 2.0 * pw / (fs * sw2)                   # Pa^2/Hz (or FS^2/Hz), one-sided
            line[0] /= 2.0
            if nperseg % 2 == 0:
                line[-1] /= 2.0
        curves.append(line / (ref * ref))

    freqs = out_freqs
    max_points = _SPECTRUM_EXPORT_POINTS if p.get("export") else _SPECTRUM_MAX_POINTS
    reduced = len(freqs) > max_points and not p.get("full_resolution")   # the Batch flow reduces it itself (#204)
    reduction = None
    peak_freqs: List[List[float]] = []                     # per curve: the line each point's maximum came from
    if reduced:
        # each point stands for a bucket of lines (#290): a density (PSD) is their power mean, so broadband noise reads its
        # true level (the bucket's maximum read white noise up to 9 dB high); the line spectrum keeps the maximum, so a tone
        # keeps its level, and says so
        kind = "mean" if scaling == "psd" else "peak"
        red = []
        for c in curves:
            freqs_r, peak, rms, at = _log_reduce(out_freqs, np.sqrt(c), max_points)
            red.append((rms if kind == "mean" else peak) ** 2)
            if kind == "peak":
                peak_freqs.append(np.round(at, 3).tolist())
        reduction = {"kind": kind, "lines": int(len(out_freqs)), "points": int(len(freqs_r))}
        freqs, curves = freqs_r, red
    curves_db = [np.round(10.0 * np.log10(np.maximum(c, 1e-24)), 2) for c in curves]

    unit = {("spectrum", True): "dB SPL", ("spectrum", False): "dBFS",
            ("psd", True): "dB re (20 µPa)²/Hz", ("psd", False): "dBFS/Hz"}[(scaling, calibrated)]
    out: Dict[str, Any] = {"calibrated": calibrated, "section": sec.span,
                           "freqs": np.round(freqs, 3).tolist(),
                           "magnitude_db": curves_db[0].tolist(),
                           "scaling": scaling, "unit": unit, "reduction": reduction,
                           "params": {"fs": fs, "nperseg": int(nperseg), "single_block": nperseg >= n,
                                      "df_hz": fs / nperseg, "n_averages": int(n_avg),
                                      "overlap_pct": 0.0 if nperseg >= n else overlap,
                                      "window": win_name, "scaling": scaling,
                                      "enbw_hz": fs * sw2 / (sw * sw)}}
    if peak_freqs:
        out["peak_freqs"] = peak_freqs[0]
    _label_channel(out, entry, picks[0])
    if len(picks) > 1:
        out["channels"] = [{"name": channel_name(c, n_total), "index": c, "magnitude_db": cd.tolist(),
                            **({"peak_freqs": peak_freqs[i]} if peak_freqs else {})} for i, (c, cd) in enumerate(zip(picks, curves_db))]
    return out


# ── Spectrogram ───────────────────────────────────────────────────────────────

def compute_spectrogram(entry: AudioEntry, params: dict | None = None,
                        t0: Optional[float] = None, t1: Optional[float] = None) -> Dict[str, Any]:
    """Spectrogram of one channel: params["channel"] is the channel number, from 0 (the default)."""
    ch = check_channel(entry, (params or {}).get("channel", 0))
    n_orig = n_channels(entry)
    entry = _channel_view(entry, ch)
    sec = _section(entry, t0, t1)
    entry = sec.entry
    limits.check_budget("spectrogram", entry.duration_s, entry.sample_rate, audio_ram_mb())
    p         = params or {}
    nfft      = int(p.get("nfft", 2048))
    overlap   = float(p.get("overlap", 75.0))
    win_name    = str(p.get("window", "hann")).lower()
    kaiser_beta = float(p.get("kaiser_beta", 14.0))
    dyn_range   = float(p.get("dyn_range", 90.0))
    fmax_req    = p.get("fmax", None)

    _WIN_MAP = {"hanning": "hann", "hamming": "hamming", "blackman": "blackman",
                "rectangular": "boxcar", "bartlett": "bartlett", "hann": "hann",
                "kaiser": "kaiser", "flattop": "flattop", "boxcar": "boxcar"}
    win_scipy = _WIN_MAP.get(win_name, "hann")

    mono = np.asarray(_mono(entry.data), dtype=np.float64)
    sr   = entry.sample_rate
    n    = len(mono)
    calibrated = entry.calibration_pa is not None
    if calibrated:
        mono = mono * entry.calibration_pa          # Pa: the levels below are dB SPL re 20 uPa

    nperseg  = min(nfft, n // 2) if n > nfft else max(64, n // 4)
    noverlap = int(nperseg * overlap / 100.0)

    import scipy.signal as _sp
    if win_scipy == "kaiser":
        win_array = _sp.get_window(("kaiser", kaiser_beta), nperseg)
    else:
        win_array = _sp.get_window(win_scipy, nperseg)
    # scaling="spectrum": mean square of a stationary sine in each line (2|X|^2 / sum(w)^2), as in the spectrum view, so the
    # level of a tone does not depend on NFFT or on the window: 1 Pa RMS reads 94 dB SPL. Uncalibrated, 0 dBFS is a full-scale sine.
    f, t, Sxx = scipy_spectrogram(mono, fs=sr, window=win_array,
                                   nperseg=nperseg, noverlap=noverlap,
                                   scaling="spectrum", mode="psd")
    ref = 20e-6 if calibrated else 1.0
    if not calibrated:
        Sxx = 2.0 * Sxx
    Sxx_db = 10.0 * np.log10(np.maximum(Sxx / (ref * ref), 1e-24))
    vmax   = float(np.max(Sxx_db))
    vmin   = vmax - dyn_range

    nyq       = sr / 2.0
    fmax_clip = min(float(fmax_req), nyq) if fmax_req else min(20000.0, nyq)
    f_idx     = np.searchsorted(f, fmax_clip)
    f         = f[:f_idx]
    Sxx_db    = Sxx_db[:f_idx, :]

    # Too many columns for the plot: each group of columns keeps, per frequency, its loudest frame (max pooling), so a short
    # click survives. Plain decimation (the old [::step]) dropped the frames between the kept ones.
    max_cols = _SPECTROGRAM_MAX_COLUMNS
    reduced = Sxx_db.shape[1] > max_cols
    if reduced:
        idx  = _bucket_edges(Sxx_db.shape[1], max_cols)
        ends = np.append(idx[1:], Sxx_db.shape[1])
        Sxx_db = np.maximum.reduceat(Sxx_db, idx, axis=1)
        t = (t[idx] + t[ends - 1]) / 2.0

    return {
        "t": np.round(t + sec.offset_s, 6).tolist(),
        "f": np.round(f, 2).tolist(),
        # 0.1 dB steps are finer than any colour scale shows; levels below the floor are drawn as the floor
        "power_db": np.round(np.maximum(Sxx_db, vmin), 1).tolist(),
        "z_min": vmin,
        "z_max": vmax,
        "calibrated": calibrated,
        "unit": "dB SPL" if calibrated else "dBFS",
        "scaling": "spectrum",          # RMS level of each line (as the spectrum view)
        "reduced": reduced,             # True: each column is the per-frequency maximum of a group of frames
        "cmap": str(p.get("cmap", "magma")),
        "freq_scale": str(p.get("freq_scale", "log")),
        "section": sec.span,
        **({"channel": ch, "channel_name": channel_name(ch, n_orig)} if n_orig > 1 else {}),
    }


# ── 1/3-Octave bands ─────────────────────────────────────────────────────────

def _compute_octave_bands(entry: AudioEntry, weighting: str = "Z",
                          t0: Optional[float] = None, t1: Optional[float] = None) -> Dict[str, Any]:
    sec = _section(entry, t0, t1)
    entry = sec.entry
    limits.check_budget("octave", entry.duration_s, entry.sample_rate, audio_ram_mb())
    from processing.filtering import apply_weighting
    from processing import octave_bank

    mono = _mono(entry.data)
    sr   = entry.sample_rate
    calibrated = entry.calibration_pa is not None

    if calibrated:
        mono = mono * entry.calibration_pa  # scale to Pa

    # Apply A/C-weighting before band analysis when requested
    if weighting.upper() in ("A", "C"):
        try:
            mono = apply_weighting(mono, sr, weighting.upper())
        except Exception:
            pass

    # IEC 61260-1 class 1 filter bank (base 10, 6th-order Butterworth, forward only, multirate): see processing/octave_bank.py
    levels_db = octave_bank.band_levels_db(mono, sr, calibrated)
    if not calibrated:
        # dBFS as in the spectrum, the spectrogram and the order analysis (#213): a full-scale sine reads 0 dBFS, so the RMS level
        # re full scale gains 20·lg √2 = 3.01 dB and one tone reads the same dBFS in every view
        levels_db = [None if v is None else round(v + DBFS_SINE_DB, 2) for v in levels_db]

    return {
        "centres_hz": octave_bank.NOMINAL_CENTRES_HZ,              # nominal labels (ISO 266)
        "exact_centres_hz": [round(f, 3) for f in octave_bank.exact_centres_hz()],
        "levels_db": levels_db,
        "weighting": weighting.upper(),
        "calibrated": calibrated,
        "method": "IEC 61260-1:2014, class 1, base 10",
        "dbfs": "sine",                                            # uncalibrated: 0 dBFS = a full-scale sine (#213)
        "section": sec.span,
    }


def compute_octave_bands(entry: AudioEntry, weighting: str = "Z",
                        t0: Optional[float] = None, t1: Optional[float] = None,
                        channel: Optional[int] = None, channel2: Optional[int] = None) -> Dict[str, Any]:
    return _both_channels(entry, _compute_octave_bands, ("levels_db",), weighting, t0, t1, channel=channel, channel2=channel2)


# ── Envelope ──────────────────────────────────────────────────────────────────

DBFS_SINE_DB = 20.0 * float(np.log10(np.sqrt(2.0)))       # 3.0103 dB: RMS re full scale → dBFS of a full-scale sine


def _compute_envelope(
    entry: AudioEntry,
    smoothing_ms: float = 0.0,
    lpf_hz: float | None = None,
    t0: Optional[float] = None,
    t1: Optional[float] = None,
) -> Dict[str, Any]:
    from scipy.signal import butter, filtfilt
    sec = _section(entry, t0, t1)
    entry = sec.entry
    mono = _mono(entry.data)
    # in pascals when the file is calibrated, like the waveform beside it (#291: always full scale, so two files of the
    # same pressure and different sensitivities showed different envelopes)
    calibrated = entry.calibration_pa is not None
    if calibrated:
        mono = mono * entry.calibration_pa
    sr   = entry.sample_rate
    n    = len(mono)

    limits.check_budget("envelope", entry.duration_s, sr, audio_ram_mb())
    env_raw  = np.abs(hilbert(mono))   # compute once
    envelope = env_raw.copy()

    # Optional smoothing (moving-average RMS in time domain)
    if smoothing_ms > 0:
        win_samples = max(1, int(smoothing_ms * 1e-3 * sr))
        kernel = np.ones(win_samples) / win_samples
        envelope = oaconvolve(envelope, kernel, mode="same")   # FFT-based, same result as np.convolve

    # Optional low-pass filter on the envelope
    if lpf_hz is not None and 0 < lpf_hz < sr / 2 * 0.98:
        try:
            b, a = butter(4, lpf_hz / (sr / 2), btype="low")
            envelope = filtfilt(b, a, envelope)
        except Exception:
            pass

    # Downsample for rendering — keep the true min/max of the signal and the max of the envelope
    if n > _WAVEFORM_MAX_POINTS:
        t, sig_ds = _minmax_envelope(mono, sr, _WAVEFORM_MAX_POINTS)
        idx    = _bucket_edges(n, max(1, _WAVEFORM_MAX_POINTS // 2))
        env_ds = np.repeat(np.maximum.reduceat(envelope, idx), 2)
    else:
        t      = np.arange(n) / sr
        sig_ds = mono
        env_ds = envelope

    # Envelope spectrum — reuse unsmoothed result (no second hilbert call)
    win     = np.hanning(n)
    fft_env = np.fft.rfft(env_raw * win)
    f_env   = np.fft.rfftfreq(n, d=1.0 / sr)
    # amplitude of each modulation component (Pa, or full scale): 2|X| / Σw corrects the coherent gain of the Hann window
    # (0.5: the components read 6.02 dB low, #309); the 0 Hz line is the mean of the envelope, |X0| / Σw, not a sine
    amp = 2.0 * np.abs(fft_env) / max(float(np.sum(win)), 1e-30)
    if amp.size:
        amp[0] *= 0.5
    # calibrated: dB SPL of the component's RMS (the mean itself at 0 Hz); otherwise dBFS by peak amplitude, as the spectrum
    # (a full-scale sine = 0 dBFS)
    if calibrated:
        amp = amp / np.sqrt(2)
        if amp.size:
            amp[0] *= np.sqrt(2)
        amp = amp / 20e-6
    if len(f_env) > 2048:
        _, amp, _, f_env = _log_reduce(f_env, amp, 2048)       # each point at the frequency of its maximum (#344)
    env_spec_db = 20 * np.log10(amp + 1e-12)

    return {
        "calibrated": calibrated,
        "unit": "Pa" if calibrated else "FS",
        "spec_unit": "dB SPL" if calibrated else "dBFS",
        "reduced": n > _WAVEFORM_MAX_POINTS,
        "section": sec.span,
        "t": np.round(t + sec.offset_s, 6).tolist(),
        "signal": np.round(sig_ds, 6).tolist(),
        "envelope": np.round(env_ds, 6).tolist(),
        "f_env": np.round(f_env, 3).tolist(),
        "env_spec_db": np.round(env_spec_db, 2).tolist(),
    }


def compute_envelope(entry: AudioEntry, smoothing_ms: float = 0.0, lpf_hz: float | None = None,
                     t0: Optional[float] = None, t1: Optional[float] = None,
                     channel: Optional[int] = None, channel2: Optional[int] = None) -> Dict[str, Any]:
    return _both_channels(entry, _compute_envelope, ("signal", "envelope", "f_env", "env_spec_db"),
                          smoothing_ms, lpf_hz, t0, t1, channel=channel, channel2=channel2)


# ── Psychoacoustic metrics ────────────────────────────────────────────────────

def _calibrated_mono(entry: AudioEntry, channel: int = 0) -> np.ndarray:
    """One channel of the signal (the first by default), scaled to Pa if calibration is set, else normalised float."""
    mono = _mono(entry.data, channel)
    if entry.calibration_pa is not None:
        mono = mono * entry.calibration_pa
    return mono


def compute_metric(entry: AudioEntry, metric_key: str, field_type: str = "free",
                   t0: Optional[float] = None, t1: Optional[float] = None,
                   cancelled: Optional[Any] = None, job: str = "", precision: str = "exact", channel: int = 0,
                   binaural: bool = False) -> Dict[str, Any]:
    """Dispatch to the correct psychoacoustic computation (on the whole file, or on one section of it), on one channel (default: the first).

    precision="fast" only matters for Tonality ECMA-418-2 (an approximate, faster calculation); every other
    metric ignores it, so it never splits their cache.
    """
    check_metric_not_removed(metric_key)        # before the cache: a result restored from an old session is never served
    channel = check_channel(entry, channel)
    if binaural:
        # ECMA-418-2 combines the two ears (loudness 8.1.5, roughness 7.1.11): channels 0 and 1 are the left and the right ear
        from psychoacoustics.binaural import BINAURAL_METRICS
        if metric_key not in BINAURAL_METRICS:
            raise ChannelError(msg("A combinação binaural só existe para loudness e roughness da ECMA-418-2.",
                                   "The binaural combination exists only for ECMA-418-2 loudness and roughness."))
        if n_channels(entry) < 2:
            raise ChannelError(msg("A combinação binaural precisa de um arquivo com dois canais (ouvido esquerdo e direito).",
                                   "The binaural combination needs a file with two channels (left and right ear)."))
        channel = 0
    sec = _section(entry, t0, t1)
    cal_tag = f"cal{entry.calibration_pa:.6f}" if entry.calibration_pa else "raw"
    fast = metric_key == "tonality_ecma" and str(precision).lower() == "fast"
    cache_key = f"metric_{metric_key}_{field_type}_{cal_tag}" + ("_fast" if fast else "") + (f"_ch{channel}" if channel else "")   # channel 0 keeps the keys of older sessions
    if binaural:
        cache_key += "_bin"
    if metric_key in LEVEL_METRICS and not entry.calibration_pa:
        cache_key += "_dbfs"                  # not the "dB" of a session saved before #345
    ears = 2 if binaural else 1                # two ears cost twice the time and the memory of one
    if not sec.whole:
        cache_key += f"|s{sec.start}-{sec.end}"            # sample indices: the same section always hits the same entry
    # Without a calibration full scale is taken as 1 Pa (about 94 dB SPL): the result says so, the UI shows a warning.
    # The cache key already carries the calibration, so the flag is always the one of the cached result
    # (setdefault: results restored from a session saved before this field existed).
    calibrated = bool(entry.calibration_pa)
    if metric_key in NEEDS_CALIBRATION and not calibrated:
        # the SII compares the noise level with the standard speech level (ANSI S3.5): on the assumed full scale of an
        # uncalibrated file it is a number with no meaning (#279), so it is refused with the next step
        return {"error": msg("O SII compara o nível do ruído com o da fala padrão (ANSI S3.5) e precisa de um arquivo calibrado. "
                             "Calibre o arquivo (mV/Pa ou gravação do calibrador) e calcule de novo.",
                             "The SII compares the noise level with the standard speech level (ANSI S3.5) and needs a calibrated file. "
                             "Calibrate the file (mV/Pa or a calibrator recording) and compute again."),
                "calibrated": False}
    if cache_key in entry._cache:
        entry._cache[cache_key].setdefault("calibrated", calibrated)
        if metric_key in _T_LABELS:
            entry._cache[cache_key].setdefault("t_label", _T_LABELS[metric_key])
        return entry._cache[cache_key]

    short = _too_short(metric_key, sec.entry.duration_s, sec.whole)
    if short:
        return short
    # A calculation expected to take too long is refused at once, before it waits for the slot.
    limits.check_time(metric_key, sec.entry.duration_s * ears, sec.entry.sample_rate,
                      time_kind="tonality_ecma_fast" if fast else None)
    # One memory-hungry computation at a time; the others wait for the slot.
    with limits.heavy_slot(cancelled, job, metric_key):
        if cache_key in entry._cache:          # finished by a request that was ahead in the queue
            entry._cache[cache_key].setdefault("calibrated", calibrated)
            if metric_key in _T_LABELS:
                entry._cache[cache_key].setdefault("t_label", _T_LABELS[metric_key])
            return entry._cache[cache_key]
        part = sec.entry
        limits.check_budget(metric_key, part.duration_s * ears, part.sample_rate, audio_ram_mb(),
                            time_kind="tonality_ecma_fast" if fast else None)
        sr   = part.sample_rate
        started = time.monotonic()
        if binaural:
            result = _metric_binaural(np.stack([_calibrated_mono(part, 0), _calibrated_mono(part, 1)], axis=1), sr, metric_key, field_type)
        else:
            mono = _calibrated_mono(part, channel)
            result = _dispatch_metric(mono, sr, metric_key, field_type=field_type, fast=fast)
        result = _finite(result)
        if metric_key in LEVEL_METRICS and not calibrated and "error" not in result:
            result = level_to_dbfs(result)
        if "error" not in result:
            warn = signal_warnings(_mono(part.data, 0 if binaural else channel), sr, entry, metric_key)
            if warn:
                result["signal_warnings"] = warn
        # Exact and Fast have different speeds: each keeps its own average (it feeds the progress bar)
        limits.record_timing(metric_key + ("_fast" if fast else ""), part.duration_s * ears, time.monotonic() - started)
        if not sec.whole:
            result = _shift_time(result, sec.offset_s)
            result["section"] = sec.span
            _remember_section(entry, cache_key)
        _add_statistics(result)
        result["calibrated"] = calibrated
        if binaural:
            result["channel_name"] = "L+R"
        else:
            _label_channel(result, entry, channel)
        if metric_key in _T_LABELS:
            result.setdefault("t_label", _T_LABELS[metric_key])
        entry._cache[cache_key] = result
        return result


# The sound level meter reads samples as pascals; uncalibrated, full scale = 1 Pa, so a full-scale sine reads 90.97 dB. Such a level is
# dBFS and must read 0 for that sine, as the spectrum and the order map do (#219 in the flow, #345 everywhere): L − 93.98 + 3.01.
# A peak level is re full scale itself: 0 dBFS at the largest sample.
LEVEL_METRICS = ("level_laf", "level_las")
_DB_OF_1_PA = 20.0 * float(np.log10(1.0 / 20e-6))
DBFS_LEVEL_SHIFT = _DB_OF_1_PA - DBFS_SINE_DB
_PEAK_LEVELS = ("lcpeak", "lzpeak")


def level_to_dbfs(res: Dict[str, Any]) -> Dict[str, Any]:
    """The result of a level meter with every level moved from dB re 20 µPa (full scale = 1 Pa) to dBFS."""
    def sh(v, by=DBFS_LEVEL_SHIFT):
        return None if v is None else round(float(v) - by, 2)
    out = dict(res)
    out["unit"] = "dBFS"
    out["global"] = sh(res.get("global"))
    out["y_axis"] = [sh(v) for v in res.get("y_axis") or []]
    out["y_label"] = str(res.get("y_label") or "").replace("(dB)", "(dBFS)")
    for k in ("time_data", "interval"):
        if res.get(k):
            out[k] = {**res[k], "values": [sh(v) for v in res[k]["values"]]}
    out["levels"] = {k: sh(v, _DB_OF_1_PA if k in _PEAK_LEVELS else DBFS_LEVEL_SHIFT) for k, v in (res.get("levels") or {}).items()}
    return out


# Name of the quantity as a function of time (the y axis of the time plot). The axis label of the metric ("Specific Loudness
# (sone/Bark)") describes the plot against frequency, so the time plot cannot reuse it. Translated by the client
# (i18n/serverLabels.ts), like the other labels.
_T_LABELS = {
    "loudness_zwk": "Loudness N(t)", "loudness_ecma": "Loudness N(t)",
    "sharpness_din": "Sharpness S(t)", "sharpness_aures": "Sharpness S(t)", "sharpness_bismarck": "Sharpness S(t)", "sharpness_fastl": "Sharpness S(t)",
    "roughness_dw": "Roughness R(t)", "roughness_ecma": "Roughness R(t)",
    "fluctuation_ecma": "Fluctuation strength F(t)",
    "tonality_ecma": "Tonality T(t)", "tonality_aures": "Tonality K(t)", "tonal_audibility": "Tonal audibility ΔL(t)",
    "ipm": "IPM(t)",
    "level_laf": "Sound level LAF(t)", "level_las": "Sound level LAS(t)",
}


def _add_statistics(result: Dict[str, Any]) -> None:
    """Statistics of the time series of the metric (mean, extremes, Nx), when it has one."""
    td = result.get("time_data")
    if not td:
        return
    t, v = td.get("t", []), td.get("values", [])
    settle = result.get("settle_s")
    if settle:   # 0 since #308: nothing to leave out
        # LAF/LAS (#141): the same stretch as the level table, without the rise of the time weighting from silence, so the
        # statistics card and the "Levels" table give the same minimum and LN (it was 45.5 against 56.3 dB for one file)
        keep = [i for i, ti in enumerate(t) if ti is not None and ti >= settle + 1e-9]
        t, v = [t[i] for i in keep], [v[i] for i in keep]
    span = result.get("sound_span")
    if span:
        # ISO 532-1 loudness (#162): N5 is computed without the digital silence at the start and the end of the file, as the
        # standard's Annex B does (otherwise the silent ends pull N5 down: -3.9 % on the machine-gun test signal)
        keep = [i for i, ti in enumerate(t) if ti is not None and span[0] - 1e-9 <= ti <= span[1] + 1e-9]
        if len(keep) >= 3:
            t, v = [t[i] for i in keep], [v[i] for i in keep]
        else:
            span = None
    stats = series_statistics(t, v)
    if stats is not None and span:
        stats["sound_span"] = span
    if stats is not None:
        lv = result.get("levels") or {}
        if "settle_s" in result and lv:
            # one source for the values both tables print: every sample for Lmax / Lmin, the unrounded curve for LN
            if lv.get("lmin") is not None:
                stats["min"] = lv["lmin"]
            if lv.get("lmax") is not None:
                stats["max"] = lv["lmax"]
            for q in list(stats.get("exceeded", {})):
                if lv.get(f"l{q}") is not None:
                    stats["exceeded"][q] = lv[f"l{q}"]
            stats["settle_s"] = settle
        result["stats"] = stats


NEEDS_CALIBRATION = ("sii_ansi",)     # metrics that mean nothing on the assumed scale of an uncalibrated file
# shortest audio each metric works on (#283): below it the library crashed (D&W: "Invalid number of FFT data points (0)"), or
# said something misleading (the ECMA tonality blamed a missing package); now the user is told the length and what to do
MIN_METRIC_S = {"roughness_dw": 0.2, "tonality_ecma": 0.35, "fluctuation_ecma": 1.0}


def _too_short(metric_key: str, duration_s: float, whole: bool) -> Optional[Dict[str, Any]]:
    need = MIN_METRIC_S.get(metric_key)
    if need is None or duration_s >= need:
        return None
    pt_what, en_what = ("o arquivo", "the file") if whole else ("o trecho", "the section")
    pt_name, en_name = limits.LABELS.get(metric_key, (metric_key, metric_key))
    return {"error": msg(f"{pt_name} precisa de pelo menos {need:g} s de áudio e {pt_what} tem {duration_s:.2f} s. "
                         "Escolha um trecho mais longo (ou o arquivo inteiro).",
                         f"{en_name} needs at least {need:g} s of audio and {en_what} lasts {duration_s:.2f} s. "
                         "Choose a longer section (or the whole file).")}


DC_WARN_RATIO = 3.0       # a block mean this many times the AC RMS is a DC offset worth a warning (#284)
CLIP_MIN_RUN = 3          # samples stuck at the same full-scale value: clipping (a float file above 1.0 is not)
WEIGHTED_TAGS = ("[A-weight]", "[C-weight]")


def signal_warnings(x: np.ndarray, sr: int, entry: AudioEntry, metric_key: str) -> List[str]:
    """What in the analysed signal makes a metric doubtful (#284): DC (a step of 3 Pa alone read 17.7 sone, -34 dBFS of DC in
    noise +11 % on a section, the ECMA roughness x5), clipping, and a file already frequency-weighted, where the metric (a
    model of the ear, or an A-weighted level) weights it again. *x* is the analysed channel in full-scale units."""
    out: List[str] = []
    x = np.asarray(x, dtype=np.float64)
    n = len(x)
    if n == 0:
        return out
    blk = max(1, int(0.5 * sr))
    means = np.array([np.mean(x[i:i + blk]) for i in range(0, n, blk)])
    ac = float(np.sqrt(np.mean((x - np.mean(x)) ** 2)))
    dc = float(np.max(np.abs(means)))
    if dc > 1e-6 and dc > DC_WARN_RATIO * ac:
        db = 20 * np.log10(dc)
        out.append(msg(f"O sinal tem componente DC (até {db:.0f} dBFS, {dc / max(ac, 1e-12):.0f} vezes o RMS do resto): ela altera as métricas "
                       "(a loudness e a flutuação rápida crescem). Aplique um passa-alta de 10 Hz (Processamento > Filtro) e calcule de novo.",
                       f"The signal has a DC component (up to {db:.0f} dBFS, {dc / max(ac, 1e-12):.0f} times the RMS of the rest): it changes the "
                       "metrics (loudness and roughness grow). Apply a 10 Hz high-pass (Processing > Filter) and compute again."))
    peak = float(np.max(np.abs(x)))
    if peak >= 0.999:
        stuck = (np.abs(np.abs(x) - peak) < 1e-7).astype(np.int8)
        # flat tops: CLIP_MIN_RUN samples in a row at the peak. A sine that only touches its peak once per period (a float
        # file above 1.0, or a tone on a whole number of samples) is not clipped
        edges = np.diff(np.concatenate([[0], stuck, [0]]))
        lengths = np.flatnonzero(edges == -1) - np.flatnonzero(edges == 1)
        flat = lengths[lengths >= CLIP_MIN_RUN]
        runs = int(np.sum(flat))
        if runs:
            out.append(msg(f"O sinal está saturado (clipping: {runs} amostras presas no fundo de escala): a distorção muda as métricas. "
                           "Grave de novo com menos ganho.",
                           f"The signal is clipped ({runs} samples stuck at full scale): the distortion changes the metrics. "
                           "Record again with less gain."))
    if any(tag in entry.name for tag in WEIGHTED_TAGS):
        out.append(msg("Este arquivo já foi ponderado em frequência (A ou C). A métrica pondera de novo (os níveis em A, as métricas "
                       "psicoacústicas pelo modelo do ouvido): use o arquivo sem a ponderação.",
                       "This file has already been frequency-weighted (A or C). The metric weights it again (A-weighted levels, and the "
                       "psychoacoustic metrics through their model of the ear): use the file without the weighting."))
    return out


def _finite(v):
    """NaN and infinities become None, at any depth (#283): silence gave a NaN sharpness and the JSON encoder answered 500."""
    if isinstance(v, float):
        return v if math.isfinite(v) else None
    if isinstance(v, dict):
        return {k: _finite(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_finite(x) for x in v]
    if isinstance(v, np.generic):
        return _finite(v.item())
    return v


def _remember_section(entry: AudioEntry, new_key: str) -> None:
    """Keep only the latest few section results: every selection the user drags would add one."""
    keys = [k for k in entry._cache if "|s" in k and k != new_key]
    for old in keys[: max(0, len(keys) + 1 - _MAX_SECTION_RESULTS)]:
        entry._cache.pop(old, None)


def _dispatch_metric(mono: np.ndarray, sr: int, key: str, field_type: str = "free", fast: bool = False) -> Dict[str, Any]:
    is_diffuse = field_type.lower() == "diffuse"
    if key == "loudness_zwk":
        return _metric_loudness_zwk(mono, sr, diffuse=is_diffuse)
    if key == "loudness_ecma":
        return _metric_loudness_ecma(mono, sr, diffuse=is_diffuse)
    if key == "sharpness_din":
        return _metric_sharpness(mono, sr, diffuse=is_diffuse)
    if key == "roughness_dw":
        return _metric_roughness_dw(mono, sr)
    if key == "roughness_ecma":
        return _metric_roughness_ecma(mono, sr, diffuse=is_diffuse)
    if key == "tonality_ecma":
        return _metric_tonality(mono, sr, diffuse=is_diffuse, fast=fast)
    if key == "ipm":
        return _metric_ipm(mono, sr)
    if key in ("sharpness_aures", "sharpness_bismarck", "sharpness_fastl"):
        return _metric_sharpness_variant(mono, sr, key, diffuse=is_diffuse)
    if key == "tnr_ecma":
        return _metric_tonal_ratio(mono, sr, "tnr")
    if key == "pr_ecma":
        return _metric_tonal_ratio(mono, sr, "pr")
    if key == "sii_ansi":
        return _metric_sii(mono, sr)
    if key == "fluctuation_ecma":
        return _metric_fluctuation_ecma(mono, sr, diffuse=is_diffuse)
    if key in ("level_laf", "level_las"):
        return _metric_levels(mono, sr, "F" if key == "level_laf" else "S")
    if key == "modulation_spectrum":
        return _metric_modulation(mono, sr)
    if key == "tonality_aures":
        return _metric_tonality_aures(mono, sr, diffuse=is_diffuse)
    if key == "tonal_audibility":
        return _metric_tonal_audibility(mono, sr)
    raise ValueError(msg(f"Métrica desconhecida: {key}", f"Unknown metric: {key}"))


def _metric_loudness_zwk(mono, sr, diffuse=False, compute_time_varying=True):
    loud = _LOUD or __import__('psychoacoustics.loudness', fromlist=['Loudness']).Loudness()
    try:
        bark, global_val, specific, time_data = loud.loudnessZWK(
            mono, sr,
            field_type="diffuse" if diffuse else "free",
            compute_time_varying=compute_time_varying,
        )
    except TypeError:
        bark, global_val, specific, time_data = loud.loudnessZWK(mono, sr)
    out = {
        "global": round(float(global_val), 3),
        "unit": "sone",
        "x_axis": bark.tolist(),
        "x_label": "Bark",
        "y_axis": specific.tolist(),
        "y_label": "Specific Loudness (sone/Bark)",
        "plot_type": "bar_or_line",
    }
    if time_data:
        out["time_data"] = {
            "t": time_data["t"].tolist(),
            "values": time_data["values"].tolist(),
        }
        span = sound_span(mono, sr)
        if span:
            out["sound_span"] = span   # N5 and the other statistics leave out the silence at the ends (ISO 532-1 Annex B)
    return out


def _metric_loudness_ecma(mono, sr, diffuse=False):
    from psychoacoustics.loudness import Loudness
    loud = Loudness()
    # Try Sottek Hearing Model (ECMA-418-2 production); fall back to MoSQITo if unavailable.
    try:
        bark, global_val, specific, time_data = loud.loudnessECMA_Shm(
            mono, sr, field_type="diffuse" if diffuse else "free")
    except Exception:
        # MoSQITo fallback (loudness_ecma)
        try:
            bark, global_val, specific = loud.loudnessECMA_Mqt(mono, sr)
            time_data = None
        except Exception as e2:
            return {"error": str(e2)}
    # Ensure 1-D arrays (SHM may return 2-D depending on version)
    bark_arr     = np.asarray(bark).ravel()
    specific_arr = np.asarray(specific).ravel()
    # Trim to matching length (safety)
    n = min(len(bark_arr), len(specific_arr))
    out = {
        "global": round(float(global_val), 3),
        "unit": "sone",
        "x_axis": bark_arr[:n].tolist(),
        "x_label": "Bark HMS",
        "y_axis": specific_arr[:n].tolist(),
        "y_label": "Specific Loudness ECMA (sone/Bark HMS)",
        "plot_type": "bar_or_line",
    }
    if time_data:
        out["time_data"] = {
            "t": np.asarray(time_data["t"]).ravel().tolist(),
            "values": np.asarray(time_data["values"]).ravel().tolist(),
        }
    return out


def _metric_sharpness(mono, sr, diffuse=False):
    sharp = _SHARP or __import__('psychoacoustics.sharpness_din', fromlist=['Sharpnes_DIN']).Sharpnes_DIN()
    bark, global_val, specific = sharp.sharpnessCalculation(mono, sr, field_type="diffuse" if diffuse else "free")
    return {
        "global": round(float(global_val), 3),
        "unit": "acum",
        "x_axis": bark.tolist(),
        "x_label": "Bark",
        "y_axis": specific.tolist(),
        "y_label": "Specific Sharpness (acum/Bark)",
        "plot_type": "bar_or_line",
    }


def _metric_roughness_dw(mono, sr):
    rough = _ROUGH or __import__('psychoacoustics.roughness', fromlist=['Roughness']).Roughness()
    # roughnessDW returns (Bark, global, specific, time_data)
    bark, global_val, specific, time_data = rough.roughnessDW(mono, sr)
    out = {
        "global": round(float(global_val), 4),
        "unit": "asper",
        "x_axis": bark.tolist(),
        "x_label": "Bark",
        "y_axis": specific.tolist() if hasattr(specific, "tolist") else list(specific),
        "y_label": "Specific Roughness (asper/Bark)",
        "plot_type": "bar_or_line",
    }
    if time_data:
        out["time_data"] = {
            "t": time_data["t"].tolist(),
            "values": time_data["values"].tolist(),
        }
    return out


def _metric_roughness_ecma(mono, sr, diffuse=False):
    rough = _ROUGH or __import__('psychoacoustics.roughness', fromlist=['Roughness']).Roughness()
    # Try Sottek HM first; fall back to MoSQITo (roughnessECMA_Mqt).
    try:
        bark, global_val, specific, time_data = rough.roughnessECMA_Shm(
            mono, sr, field_type="diffuse" if diffuse else "free")
        has_time = True
    except Exception:
        try:
            bark, global_val, specific = rough.roughnessECMA_Mqt(mono, sr)
            time_data = None
            has_time = False
        except Exception as e2:
            return {"error": str(e2)}
    # Ensure 1-D arrays
    bark_arr     = np.asarray(bark).ravel()
    specific_arr = np.asarray(specific).ravel()
    n = min(len(bark_arr), len(specific_arr))
    out = {
        "global": round(float(global_val), 4),
        "unit": "asper",
        "x_axis": bark_arr[:n].tolist(),
        "x_label": "Bark HMS",
        "y_axis": specific_arr[:n].tolist(),
        "y_label": "Specific Roughness ECMA (asper/Bark HMS)",
        "plot_type": "bar_or_line",
    }
    if time_data:
        out["time_data"] = {
            "t": np.asarray(time_data["t"]).ravel().tolist(),
            "values": np.asarray(time_data["values"]).ravel().tolist(),
        }
    return out


def _metric_tonality(mono, sr, diffuse=False, fast=False):
    ton = _TON or __import__('psychoacoustics.tonality', fromlist=['TonalityECMA']).TonalityECMA()

    # ── Path 1: Sottek Hearing Model (ECMA-418-2 production) ─────────────────
    try:
        bark, global_val, specific, time_data = ton.tonalityECMA_Shm(
            mono, sr, field_type="diffuse" if diffuse else "free", fast=fast)
        out = {
            "global": round(float(global_val), 4),
            "unit": "tu",
            "precision": "fast" if fast else "exact",
            "x_axis": bark.tolist() if hasattr(bark, "tolist") else list(bark),
            "x_label": "Bark HMS",
            "y_axis": specific.tolist() if hasattr(specific, "tolist") else list(specific),
            "y_label": "Specific Tonality ECMA (tu/Bark)",
            "plot_type": "bar_or_line",
        }
        if time_data:
            out["time_data"] = {
                "t": time_data["t"].tolist(),
                "values": time_data["values"].tolist(),
            }
        return out
    except Exception as exc:
        # The older hand-made port of the standard used to answer here. It returned values off by orders of
        # magnitude (billions of tu for a 60 dB tone), so it is no longer used: an honest message is better.
        return {"error": msg("A Tonality (ECMA-418-2) precisa do pacote 'sottek-hearing-model'",
                             "Tonality (ECMA-418-2) needs the 'sottek-hearing-model' package")
                         + (f" ({exc})" if str(exc) else "") + "."}


def _metric_sharpness_variant(mono, sr, key, diffuse=False):
    """Sharpness with the weighting of Aures, von Bismarck or Fastl (MoSQITo; the same stationary loudness as the DIN one)."""
    from psychoacoustics import extra_metrics
    try:
        return extra_metrics.sharpness_weighted(mono, sr, key, diffuse=diffuse)
    except Exception as e:
        return {"error": str(e)}


def _metric_tonal_ratio(mono, sr, kind):
    """Tone-to-noise ratio or prominence ratio of ECMA-74 (MoSQITo method, corrected in psychoacoustics/ecma74_tonal.py). It does not depend on the field type."""
    from psychoacoustics import extra_metrics
    try:
        return extra_metrics.tonal_ratio(mono, sr, kind)
    except Exception as e:
        return {"error": str(e)}


def _metric_sii(mono, sr):
    """Speech Intelligibility Index (ANSI S3.5): the recording is the noise, the speech is the standard "normal" spectrum."""
    from psychoacoustics import extra_metrics
    if sr < 16000:
        return {"error": msg(f"O SII precisa de taxa de amostragem de pelo menos 16 kHz (as bandas vão até 8 kHz); este arquivo tem {sr} Hz.",
                             f"The SII needs a sample rate of at least 16 kHz (its bands reach 8 kHz); this file is {sr} Hz.")}
    try:
        return extra_metrics.speech_intelligibility(mono, sr)
    except Exception as e:
        return {"error": str(e)}


def _metric_fluctuation_ecma(mono, sr, diffuse=False):
    """Fluctuation strength of ECMA-418-2 (clause 9), a NumPy port of ecma418-torch; the only fluctuation strength of PySQA Web."""
    from psychoacoustics import fluctuation_ecma as fe
    try:
        r = fe.fluctuation_strength(mono, sr, soundfield="diffuse" if diffuse else "free")
    except fe.FluctuationInputError as e:
        # the library's reason is English: say it in the reader's language (#283)
        return {"error": msg("A flutuação lenta (ECMA-418-2) não pode ser calculada: precisa de pelo menos 1 s de áudio, sem silêncio digital. "
                             "Escolha um trecho mais longo.",
                             f"The fluctuation strength (ECMA-418-2) cannot be computed: {e}. Choose a longer section.")}
    except Exception as e:
        return {"error": str(e)}
    skip = fe.SKIP
    return {
        "global": round(float(r["single"]), 4),
        "unit": "vacil",
        "x_axis": (fe.Z).tolist(),
        "x_label": "Bark HMS",
        "y_axis": np.asarray(r["specific_avg"]).tolist(),
        "y_label": "Specific Fluctuation Strength ECMA (vacil/Bark HMS)",
        "plot_type": "bar_or_line",
        "time_data": {"t": np.asarray(r["time"])[skip:].tolist(),
                      "values": np.asarray(r["time_dependent"])[skip:].tolist()},
    }


def _metric_levels(mono, sr, time_weighting):
    """Sound level meter of IEC 61672-1: LAF(t) or LAS(t), LAeq, LAmax/min, LN, LCpeak, SEL (dB re 20 uPa when the file is calibrated)."""
    from psychoacoustics import levels
    try:
        return levels.time_weighted_levels(mono, sr, time_weighting)
    except ValueError as e:
        if str(e).startswith("too_short:"):
            need = str(e).split(":")[1]
            return {"error": msg(f"O trecho é curto demais para a ponderação temporal {time_weighting}: são precisos pelo menos {need} s.",
                                 f"The segment is too short for time weighting {time_weighting}: it needs at least {need} s.")}
        return {"error": str(e)}
    except Exception as e:
        return {"error": str(e)}


def _metric_modulation(mono, sr):
    """Modulation spectrum per critical band (an analysis behind roughness and fluctuation strength, not a standardized metric)."""
    from psychoacoustics import modulation
    try:
        return modulation.modulation_spectrum(mono, sr)
    except modulation.ModulationInputError as e:
        reason = str(e)
        if reason.startswith("too_short:"):
            return {"error": msg(f"O espectro de modulação precisa de pelo menos {modulation.MIN_S:g} s de áudio.",
                                 f"The modulation spectrum needs at least {modulation.MIN_S:g} s of audio.")}
        if reason == "silent":
            return {"error": msg("O sinal é silêncio: não há envelope para analisar. Confira o canal e o trecho escolhidos.", "The signal is silent: there is no envelope to analyse. Check the chosen channel and section.")}
        return {"error": msg("O sinal tem valores inválidos (NaN ou infinito). Exporte o arquivo de novo do programa de origem, em WAV.", "The signal has invalid values (NaN or infinity). Export the file again from its source program, as WAV.")}
    except Exception as e:
        return {"error": str(e)}


def _metric_binaural(stereo, sr, key, field_type):
    """Binaural loudness / roughness of ECMA-418-2 (the two ears combined band by band)."""
    from psychoacoustics.binaural import binaural_metric
    try:
        return binaural_metric(stereo, sr, key, field_type=field_type)
    except Exception as e:
        return {"error": str(e)}


def _metric_tonality_aures(mono, sr, diffuse=False):
    """Tonality of Aures (1985), port of SQAT's Tonality_Aures1985 (GPL-3.0); global = mean of K(t)."""
    from psychoacoustics import tonality_aures as ta
    try:
        return ta.tonality_aures(mono, sr, field_type="diffuse" if diffuse else "free")
    except ta.AuresInputError as e:
        if str(e).startswith("too_short:"):
            return {"error": msg(f"A tonalidade de Aures precisa de pelo menos {ta.MIN_S:g} s de áudio (dois quadros de 250 ms).",
                                 f"Aures tonality needs at least {ta.MIN_S:g} s of audio (two 250 ms frames).")}
        return {"error": msg("O sinal tem valores inválidos (NaN ou infinito). Exporte o arquivo de novo do programa de origem, em WAV.", "The signal has invalid values (NaN or infinity). Export the file again from its source program, as WAV.")}
    except Exception as e:
        return {"error": str(e)}


def _metric_tonal_audibility(mono, sr):
    """Audibility of tones in noise, ISO/TS 20065 (written from the standard); global = mean audibility over the 3 s spectra (dB)."""
    from psychoacoustics import tonal_audibility as tam
    try:
        return tam.tonal_audibility(mono, sr)
    except tam.AudibilityInputError as e:
        if str(e).startswith("too_short:"):
            return {"error": msg(f"A audibilidade tonal precisa de pelo menos {tam.MIN_S:g} s de áudio (a norma pede espectros de cerca de 3 s).",
                                 f"Tonal audibility needs at least {tam.MIN_S:g} s of audio (the standard asks for spectra of about 3 s).")}
        return {"error": msg("O sinal tem valores inválidos (NaN ou infinito). Exporte o arquivo de novo do programa de origem, em WAV.", "The signal has invalid values (NaN or infinity). Export the file again from its source program, as WAV.")}
    except Exception as e:
        return {"error": str(e)}


def _ipm_input_error(exc) -> str:
    """Translated text of an IPMInputError (the module itself only knows English)."""
    i = exc.info
    if exc.reason == "too_short":
        return msg(f"O trecho é curto demais para a IPM: ela precisa de pelo menos {i['min_s']:.1f} s (este tem {i['seconds']:.2f} s).",
                   f"The segment is too short for the IPM: it needs at least {i['min_s']:.1f} s (this one has {i['seconds']:.2f} s).")
    if exc.reason == "sample_rate":
        return msg(f"A IPM precisa de taxa de amostragem de pelo menos {i['min_hz']} Hz; este arquivo tem {i['fs']} Hz. Use um arquivo de 44,1 ou 48 kHz.",
                   f"The IPM needs a sample rate of at least {i['min_hz']} Hz; this file is {i['fs']} Hz. Use a 44.1 or 48 kHz file.")
    return msg(f"O sinal tem {i['count']} valores inválidos (NaN ou infinito); a IPM não pode ser calculada.",
               f"The signal has {i['count']} invalid values (NaN or infinity); the IPM cannot be computed.")


def _metric_ipm(mono, sr):
    mpi_module = __import__('psychoacoustics.mpi', fromlist=['IPM', 'IPMInputError'])
    mpi_calc = _MPI or mpi_module.IPM()
    try:
        r = mpi_calc.analyze(mono, sr)
        top = int(np.argmax(r.mpi))
        return {
            "global": round(r.global_db, 3),          # amplitude sum of the bands with an event (0 when none); the thesis gives no formula for its global value
            "unit": "dB",
            "x_axis": r.z.tolist(),
            "x_label": "Bark HMS",
            "y_axis": r.mpi.tolist(),
            "y_label": "IPM [dB/Bark HMS]",
            "plot_type": "line",
            "threshold": mpi_module.THRESHOLD_DB,
            "threshold_label": "Impulsive Threshold (5 dB)",
            "impulsive": r.impulsive,
            "bands_over_threshold": r.bands_over_threshold,
            "reliable_bands": r.reliable_bands,
            "max_band_bark": float(r.z[top]),
            "max_band_hz": round(float(r.freqs[top]), 1),
            "max_mpi": round(float(r.mpi[top]), 3),
            "event_time_s": None if not r.detected.any() else round(r.strongest_event_time, 3),
        }
    except mpi_module.IPMInputError as e:
        return {"error": _ipm_input_error(e)}
    except Exception as e:
        return {"error": str(e)}



# ── Processing helpers ────────────────────────────────────────────────────────

def _derive(entry: AudioEntry, new_data: np.ndarray, tag: str, audio_id: Optional[str] = None,
            step: Optional[str] = None, mixed_with: tuple = ()) -> AudioEntry:
    """Create a new AudioEntry derived from *entry* with *new_data* and a name tag. *step* describes the processing with
    its parameters; it joins the parent's history, which the export metadata writes (#280). *mixed_with* = the `sources` of
    anything else the data was made with (another file, an uploaded response): the new file is an example only if all are (#382)."""
    import copy, uuid
    import soundfile as sf
    new_entry = copy.copy(entry)
    new_entry.sources = list(dict.fromkeys([*(entry.sources or [""]), *mixed_with]))   # unknown origin is not an example
    new_entry.history = list(getattr(entry, "history", []) or []) + [step or tag.strip("[]")]
    new_entry.audio_id = usable_audio_id(audio_id) or uuid.uuid4().hex[:12]
    base = entry.name.rsplit('.', 1)[0]
    new_entry.name = f"{base}{tag}.wav"
    if new_data.ndim == 1 and entry.data.ndim == 2:
        new_data = np.stack([new_data] * entry.data.shape[1], axis=1)
    # the same floor as the upload (#310): a window of a few samples made a file every view and metric failed on with a 500
    min_n = int(np.ceil(MIN_SECTION_S * entry.sample_rate))
    if new_data.shape[0] < min_n:
        raise ValueError(msg(
            f"O resultado teria {new_data.shape[0]} amostras ({new_data.shape[0] / entry.sample_rate * 1000:.1f} ms), menos que os "
            f"{MIN_SECTION_S * 1000:.0f} ms que as análises precisam. Escolha um intervalo de pelo menos {min_n} amostras.",
            f"The result would have {new_data.shape[0]} samples ({new_data.shape[0] / entry.sample_rate * 1000:.1f} ms), less than the "
            f"{MIN_SECTION_S * 1000:.0f} ms the analyses need. Choose a range of at least {min_n} samples."))
    new_data = np.ascontiguousarray(new_data, dtype=np.float32)
    new_entry.data = new_data
    new_entry.duration_s = new_data.shape[0] / entry.sample_rate
    new_entry._cache = {}
    new_entry.content_uid = uuid.uuid4().hex
    tmp = TMP_DIR / f"{uuid.uuid4().hex}.wav"
    # 32-bit float: processing (EQ, loudness adjustment...) can push samples past full scale, and
    # 16-bit PCM would clip them. Browsers play it and clip only at the loudspeaker.
    sf.write(str(tmp), new_entry.data, entry.sample_rate, subtype="FLOAT")
    new_entry.raw_path = tmp
    return new_entry


def apply_filter_to_entry(
    entry: AudioEntry,
    filter_type: str,
    cutoff=None,
    method: str = "Butterworth",
    fundamental: float | None = None,
    q_factor: float = 30.0,
    octave_gains_db=None,
    audio_id: Optional[str] = None,
) -> AudioEntry:
    from processing.filtering import apply_filter, FilterType, THIRD_OCTAVE_CENTRES_HZ
    ft = FilterType.from_label(filter_type)
    data = _as64(entry.data)      # every channel is filtered (apply_filter takes (N,) or (N, channels), time on axis 0)

    if isinstance(cutoff, list) and len(cutoff) == 2:
        cutoff = (float(cutoff[0]), float(cutoff[1]))
    elif isinstance(cutoff, (int, float)):
        cutoff = float(cutoff)

    # a filter holds the compute slot like a metric, and one expected to run past MAX_COMPUTE_S is refused at once (#288:
    # a notch at a low fundamental held a worker for minutes, at 0 Hz for ever)
    kind = "harmonic_notch" if ft == FilterType.HARMONIC_NOTCH else "filter"
    if ft == FilterType.HARMONIC_NOTCH:
        from processing.filtering import check_notch
        check_notch(entry.sample_rate, fundamental, q_factor)
    limits.check_time(kind, entry.duration_s * entry.channels, entry.sample_rate, can_select=False)
    with limits.heavy_slot(kind=kind):
        filtered = apply_filter(
            data, entry.sample_rate,
            filter_type=ft,
            cutoff=cutoff,
            order=4,
            design=method,
            octave_gains_db=octave_gains_db,
            fundamental=fundamental,
            q_factor=q_factor,
        )
    tag = f"[{filter_type.replace(' ', '_').lower()}]"
    if ft == FilterType.HARMONIC_NOTCH:
        step = msg(f"Notch harmônico, fundamental {fundamental:g} Hz, Q {q_factor:g}, fase zero",
                   f"Harmonic notch, fundamental {fundamental:g} Hz, Q {q_factor:g}, zero phase")
    elif ft == FilterType.OCTAVE:
        g = [f"{c:g} Hz {v:+g} dB" for c, v in zip(THIRD_OCTAVE_CENTRES_HZ, octave_gains_db or []) if abs(v) > 1e-9]
        step = msg("Equalizador de 1/3 de oitava: ", "1/3-octave equaliser: ") + (", ".join(g) or "0 dB")
    else:
        cut = f"{cutoff[0]:g}-{cutoff[1]:g}" if isinstance(cutoff, tuple) else f"{cutoff:g}"
        pt = {"Low-pass": "Passa-baixa", "High-pass": "Passa-alta", "Band-pass": "Passa-banda", "Band-reject": "Rejeita-banda"}.get(filter_type, filter_type)
        step = msg(f"{pt} {cut} Hz ({method}, ordem 4, fase zero)",
                   f"{filter_type} {cut} Hz ({method}, order 4, zero phase)")
    return _derive(entry, filtered, tag, audio_id, step)


def apply_fade_to_entry(entry: AudioEntry, start_sample: int, end_sample: int, fade_in_ms: float, fade_out_ms: float,
                        audio_id: Optional[str] = None) -> AudioEntry:
    """A stretch with a ramp at its start and end, so it does not click (#372)."""
    from processing.windowing import apply_fade
    out = apply_fade(_as64(entry.data), entry.sample_rate, start_sample, end_sample, fade_in_ms, fade_out_ms)
    span = f"{start_sample / entry.sample_rate:.4g}-{end_sample / entry.sample_rate:.4g} s"
    pt = f"Rampas, entrada {fade_in_ms:g} ms e saída {fade_out_ms:g} ms, {span}".replace(".", ",")
    step = msg(f"{pt} (amostras {start_sample}-{end_sample})",
               f"Ramps, fade-in {fade_in_ms:g} ms and fade-out {fade_out_ms:g} ms, {span} (samples {start_sample}-{end_sample})")
    return _derive(entry, out, "[fade]", audio_id, step)


def apply_window_to_entry(
    entry: AudioEntry,
    start_sample: int,
    end_sample: int,
    window_type: str,
    audio_id: Optional[str] = None,
) -> AudioEntry:
    from processing.windowing import apply_window
    windowed, _ = apply_window(_as64(entry.data), entry.sample_rate,      # all channels get the same window
                               start_sample=start_sample,
                               end_sample=end_sample,
                               window_type=window_type)
    tag = f"[win_{window_type.lower()}]"
    sr = entry.sample_rate
    trim = window_type == "Rectangular"
    span = f"{start_sample / sr:.4g}-{end_sample / sr:.4g} s"
    step = msg(f"{'Recorte' if trim else f'Janela {window_type}'}, {span.replace('.', ',')} (amostras {start_sample}-{end_sample})",
               f"{'Trim' if trim else f'Window {window_type}'}, {span} (samples {start_sample}-{end_sample})")
    return _derive(entry, windowed, tag, audio_id, step)


def apply_weighting_to_entry(entry: AudioEntry, curve: str, audio_id: Optional[str] = None) -> AudioEntry:
    from processing.filtering import apply_weighting
    weighted = apply_weighting(_as64(entry.data), entry.sample_rate, curve)      # all channels
    tag = f"[{curve.upper()}-weight]"
    return _derive(entry, weighted, tag, audio_id, msg(f"Ponderação {curve.upper()} (IEC 61672-1)", f"{curve.upper()} weighting (IEC 61672-1)"))


def apply_loudness_adj_to_entry(entry: AudioEntry, ref: AudioEntry, audio_id: Optional[str] = None) -> AudioEntry:
    loud = _LOUD or __import__('psychoacoustics.loudness', fromlist=['Loudness']).Loudness()
    # The gain is computed once, on the louder channel of each file, and applied to every channel of *entry*,
    # so the interaural level difference of a stereo / binaural recording is kept.
    # Two full ISO 532-1 runs: the same memory cost as the metric itself, so it takes the
    # same compute slot and passes the same budget check.
    def stationary_loudness(x, sr_):
        return float(loud.loudnessZWK(x, sr_, field_type="free", compute_time_varying=False)[1])

    def loudest_channel(data, sr_):
        """(1-D signal, stationary loudness) of the louder channel."""
        if data.ndim == 1:
            return data, stationary_loudness(data, sr_)
        best = None
        for ch in range(data.shape[1]):
            x = data[:, ch]
            n = stationary_loudness(x, sr_)
            if best is None or n > best[1]:
                best = (x, n)
        return best

    with limits.heavy_slot():
        for e in (entry, ref):
            limits.check_budget("loudness_zwk", e.duration_s, e.sample_rate, audio_ram_mb(), can_select=False,
                                time_kind="")      # the stationary loudness of the match is quick: only memory limits it
        # both loudnesses in Pa (#276): each file with its own calibration (full scale = 1 Pa when there is none, as in
        # the metrics). Read in full-scale units, two files with different sensitivities were matched by their
        # numbers, not their sound (a 4.06 sone target gave 66.9 sone), and loudness, which does not grow in
        # proportion to the level, was matched at the wrong level even with one calibration (-8 %)
        cal_ref = ref.calibration_pa or 1.0
        cal_src = entry.calibration_pa or 1.0
        _, ref_global = loudest_channel(_as64(ref.data) * cal_ref, ref.sample_rate)
        mono, src_global = loudest_channel(_as64(entry.data) * cal_src, entry.sample_rate)
        for e, n in ((ref, ref_global), (entry, src_global)):
            if not n >= 1e-6:                                        # said, not a copy without a gain (#296)
                raise ValueError(msg(f"{e.name} tem loudness de 0 sone (silêncio ou abaixo do limiar de audição), então não há como igualar a loudness. "
                                     "Escolha outro arquivo ou confira a calibração.",
                                     f"{e.name} has a loudness of 0 sone (silence, or below the hearing threshold), so the loudness cannot be matched. "
                                     "Choose another file or check the calibration."))
        # Loudness grows with amplitude to the power of about 0.6, not linearly, so multiplying by the ratio of the two
        # loudnesses would land well short. Start from that power law, then correct on the measured loudness
        # (a few passes of a secant search on log N against log gain).
        exponent = 0.6
        scale = (ref_global / src_global) ** (1.0 / exponent)
        last = None
        for _ in range(8):
            got = stationary_loudness(mono * scale, entry.sample_rate)
            if got < 1e-9 or abs(got / ref_global - 1.0) < 0.005:
                break
            if last is not None and abs(np.log(scale / last[0])) > 1e-9:
                slope = (np.log(got) - np.log(last[1])) / (np.log(scale) - np.log(last[0]))
                if 0.2 < slope < 1.5:
                    exponent = slope
            last = (scale, got)
            scale *= (ref_global / got) ** (1.0 / exponent)
    step = msg(f"Ajuste de loudness para {ref.name} ({ref_global:.3g} sone ISO 532-1 estacionária), ganho {20 * np.log10(scale):+.2f} dB",
               f"Loudness matched to {ref.name} ({ref_global:.3g} sone ISO 532-1 stationary), gain {20 * np.log10(scale):+.2f} dB")
    return _derive(entry, _as64(entry.data) * scale, "[loudness_adj]", audio_id, step, mixed_with=tuple(ref.sources) or ("",))
