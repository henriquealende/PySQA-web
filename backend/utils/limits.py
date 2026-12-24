"""Resource limits for small hosted instances (for example a 512 MiB Render instance).

The server keeps every uploaded file in RAM (float32 since issue #41) and a few metrics need hundreds of
MB, so on a 512 MiB container one heavy request used to kill the process (OOM) and take
every other user's session with it. This module decides what fits and what has to wait.

Everything is tunable with environment variables and switches itself off when no memory
limit is detected, so local development stays unrestricted:

    PYSQA_MEMORY_MB             memory budget of the process (default: cgroup limit, or 512 on Render)
    PYSQA_MAX_UPLOAD_MB         largest accepted upload
    PYSQA_MAX_AUDIO_SECONDS     longest accepted file
    PYSQA_MAX_FILES_PER_SESSION files one session may hold (uploads and processed copies)
    PYSQA_MAX_AUDIO_RAM_MB      audio (float32) kept in RAM across all sessions
    PYSQA_SESSION_IDLE_MIN      minutes without activity before a session is dropped
    PYSQA_HEAVY_WAIT_S          seconds a heavy job may wait for the single compute slot
    PYSQA_MAX_COMPUTE_S         longest a single calculation may be expected to take (see TIME)
    PYSQA_MAX_EXPORT_CELLS      largest Excel table the server builds (CSV is made in the browser)

Set one of them to 0 to disable that limit alone.

On Linux the module also tunes the memory allocator (see _tune_allocator); setting
MALLOC_ARENA_MAX or MALLOC_MMAP_THRESHOLD_ yourself turns that off.
"""
from __future__ import annotations

import contextlib
import ctypes
import os
import sys
import threading
import time
import uuid
from typing import Callable, Dict, Iterator, List, Optional, Tuple

from utils.lang import msg


class ResourceLimitError(Exception):
    """The request is valid but does not fit this server's limits (HTTP 413)."""


class ServerBusyError(Exception):
    """The single heavy-compute slot stayed busy for too long (HTTP 503)."""


class RequestCancelled(Exception):
    """The browser gave up on the request before its turn came, so it was not calculated."""


# ── Detection ─────────────────────────────────────────────────────────────────

def _read_number(path: str) -> Optional[float]:
    try:
        with open(path, "r", encoding="ascii") as fh:
            raw = fh.read().strip()
        return float(raw) if raw and raw != "max" else None
    except (OSError, ValueError):
        return None


def _detect_memory_limit_mb() -> Optional[float]:
    env = os.environ.get("PYSQA_MEMORY_MB")
    if env:
        try:
            return float(env) or None
        except ValueError:
            pass
    for path in ("/sys/fs/cgroup/memory.max", "/sys/fs/cgroup/memory/memory.limit_in_bytes"):
        value = _read_number(path)
        if value and value < (1 << 40):          # unlimited cgroups report "max" or a huge number
            return value / 1048576
    if os.environ.get("RENDER"):                  # Render sets RENDER=true; if the cgroup limit cannot be read, assume 512 MiB (its smallest size)
        return 512.0
    return None


MEMORY_LIMIT_MB: Optional[float] = _detect_memory_limit_mb()
ENABLED: bool = MEMORY_LIMIT_MB is not None
_SCALE = max(1.0, (MEMORY_LIMIT_MB or 512.0) / 512.0)    # bigger machines get proportionally bigger caps


def _tune_allocator() -> bool:
    """Keep memory freed by a calculation from piling up inside the process (Linux, glibc).

    The server answers each request in its own worker thread and glibc gives every thread a memory
    arena of its own. What a thread frees stays in its arena, so after a few heavy calculations the
    resident size sat at 350 MB on a 512 MB container (175 -> 292 MB on Render after a single
    loudness) and the next calculation was refused for lack of memory. One shared arena, and big
    blocks always taken from the system and given back when freed, keep it near 180 MB.

    Returns True if both settings were applied. A value set through the environment
    (MALLOC_ARENA_MAX, MALLOC_MMAP_THRESHOLD_) wins and leaves this alone.
    """
    if not sys.platform.startswith("linux"):
        return False
    if "MALLOC_ARENA_MAX" in os.environ or "MALLOC_MMAP_THRESHOLD_" in os.environ:
        return False
    try:
        libc = ctypes.CDLL("libc.so.6")
        arenas = libc.mallopt(-8, 1)                  # M_ARENA_MAX: a single arena for all threads
        mmap = libc.mallopt(-3, 256 * 1024)           # M_MMAP_THRESHOLD: blocks of 256 KB or more go back to the system
        return bool(arenas and mmap)
    except (OSError, AttributeError):                 # not glibc (musl, macOS...): nothing to tune
        return False


# Done while the process is still single-threaded, before the first request creates a worker arena.
ALLOCATOR_TUNED: bool = _tune_allocator() if ENABLED else False


def _setting(name: str, hosted_default: float) -> Optional[float]:
    raw = os.environ.get(name)
    if raw not in (None, ""):
        try:
            value = float(raw)
        except ValueError:
            value = hosted_default
        return value if value > 0 else None     # 0 disables this limit
    return hosted_default if ENABLED else None


MAX_UPLOAD_MB         = _setting("PYSQA_MAX_UPLOAD_MB",         30 * _SCALE)
MAX_AUDIO_SECONDS     = _setting("PYSQA_MAX_AUDIO_SECONDS",     60 * _SCALE)
MAX_FILES_PER_SESSION = _setting("PYSQA_MAX_FILES_PER_SESSION", 20 * _SCALE)
MAX_AUDIO_RAM_MB      = _setting("PYSQA_MAX_AUDIO_RAM_MB",      120 * _SCALE)
SESSION_IDLE_MIN      = _setting("PYSQA_SESSION_IDLE_MIN",      30)
HEAVY_WAIT_S          = _setting("PYSQA_HEAVY_WAIT_S",          120) or 120.0
MAX_COMPUTE_S         = _setting("PYSQA_MAX_COMPUTE_S",         75)     # one calculation holds the only compute slot: bound how long
MAX_EXPORT_CELLS      = _setting("PYSQA_MAX_EXPORT_CELLS",      100_000 * _SCALE)   # ~0.65 MB of RAM per 1000 cells

BASELINE_MB = 160.0   # idle footprint of this app (FastAPI + numpy/scipy/mosqito), measured on Render
RESERVE_MB  = 40.0    # head-room kept free for the interpreter, request buffers and JSON encoding
SAFETY      = 1.25    # margin applied to the measured cost of each computation


def rss_mb() -> Optional[float]:
    """Resident memory of this process in MB (Linux only)."""
    try:
        with open("/proc/self/statm", "r", encoding="ascii") as fh:
            pages = int(fh.read().split()[1])
        return pages * os.sysconf("SC_PAGE_SIZE") / 1048576
    except (OSError, ValueError, AttributeError, IndexError):
        return None


def peak_rss_mb() -> Optional[float]:
    """Highest resident memory of this process since it started, in MB (Linux only)."""
    try:
        with open("/proc/self/status", "r", encoding="ascii") as fh:
            for line in fh:
                if line.startswith("VmHWM:"):
                    return int(line.split()[1]) / 1024
    except (OSError, ValueError, IndexError):
        pass
    return None


def used_mb(audio_ram_mb: float = 0.0) -> float:
    measured = rss_mb()
    return measured if measured is not None else BASELINE_MB + audio_ram_mb


# ── Cost of each computation ──────────────────────────────────────────────────
# (base MB, MB per second of 48 kHz audio): the transient memory a computation needs on top
# of what the process already uses. Measured as peak working-set growth on a synthetic clip.

COST: Dict[str, Tuple[float, float]] = {
    "spectrum":             (2.0,   2.0),
    "spectrogram":          (4.0,   3.1),
    "octave":               (3.0,   1.8),
    "orders":               (10.0,  6.0),      # order/RPM maps (#45), measured away from Render, not on it: +44 MB at 10 s, +209 at 60 s (tacho); RPM from the sound +425 at 72 s
    "vold_kalman":          (10.0,  3.0),      # Vold-Kalman (#45 stage 3), away from Render: levels +27 MB at 10 s, +164 at 60 s;
                                               # a new file is checked per channel-second (+254 MB for 60 s x 2 channels)
                                               # (3.3 MB/s, with a margin; 0.75 s for 60 s)
    "envelope":             (3.0,   3.5),
    "flow_steps":           (5.0,   2.0),      # Batch flow chain (#175): float64 channel + one working copy per block, away from Render 1.5 MB/s for 3 blocks at 10-60 s (dev-tests/test_flow.py --measure), with a margin
    "ipm":                  (5.0,   0.4),      # on Render: +5 MB flat from 5 to 120 s; 0.4 MB/s is the 48 kHz copy made for a 44.1 kHz file (computed, not measured)
    "sharpness_din":        (5.0,   1.2),      # stationary loudness only; on Render 100 s raised the peak by ~105 MB (it was 51, the time-varying cost)
    "roughness_dw":         (5.0,   0.8),      # on Render: +11 MB at 30 s, +44 at 60 s, +88 at 120 s, +175 at 240 s
    "sharpness_aures":      (5.0,   1.2),      # on Render (Dec 2026, dev-tests/measure_cost.py, #37): +10 MB at 10 s, +32 at 30 s (1.13 MB/s); the same for the other two
    "sharpness_bismarck":   (5.0,   1.2),
    "sharpness_fastl":      (5.0,   1.2),
    "tnr_ecma":             (5.0,   3.8),      # on Render (Dec 2026, dev-tests/measure_cost.py, #37): +36 MB at 10 s, +109 at 30 s (3.67 MB/s); 3.1 s for 30 s
    "pr_ecma":              (5.0,   3.8),      # on Render (Dec 2026, dev-tests/measure_cost.py, #37): +36 MB at 10 s, +109 at 30 s (3.65 MB/s; it was 0.7, too low); 4.2 s for 30 s
    "sii_ansi":             (5.0,   2.0),      # on Render (Dec 2026, dev-tests/measure_cost.py, #37): +18 MB at 10 s, +54 at 30 s (1.83 MB/s; 230 MB at 30 s away from Render)
    "fluctuation_ecma":     (75.0,  12.0),     # on Render (Dec 2026, dev-tests/measure_cost.py, #37): +173 MB at 10 s, +377 at 30 s (71 + 10.2 MB/s); away from Render +771 at 60 s,
                                               # so the slope keeps a margin above the Render fit
    "loudness_zwk":         (3.0,   50.0),
    "loudness_ecma":        (30.0,  62.0),     # on Render (lean tonality, 1 thread): +69 MB at 1 s, +116 at 2 s, +179 at 3 s (plus ~10 %); the package version used +1.75 GB at 2 s
    "roughness_ecma":       (20.0,  8.0),      # lean copy (ecma_fast/roughness_exact.py, #46), measured away from Render, 1 thread: +16 MB at 2 s, +61 at 10 s,
                                               # +124 at 20 s, +246 at 40 s (6.1 MB/s, with a margin); the package used +137 MB at 1 s on Render
    "tonality_ecma":        (30.0,  60.0),     # on Render (1 CPU, 1 thread): +291 MB at 5 s, +562 MB at 10 s, plus ~10 %
    "level_laf":            (5.0,   2.6),      # on Render (Dec 2026, dev-tests/measure_cost.py, #37): +22 MB at 10 s, +73 at 30 s (2.56 MB/s)
    "level_las":            (5.0,   2.5),      # the same calculation with another time constant
    "modulation_spectrum":  (6.0,   0.8),      # on Render (Dec 2026, dev-tests/measure_cost.py, #37): +10 MB at 10 s, +20 at 30 s (0.5 MB/s); away from Render +49 at 60 s (0.8 MB/s)
    "tonal_audibility":     (7.0,   0.5),      # on Render (Dec 2026, dev-tests/measure_cost.py, #37): +6 MB at 10 and 30 s (Welch spectra of 3 s blocks); 0.14 s for 30 s
    "tonality_aures":       (35.0,  0.5),      # on Render (Dec 2026, dev-tests/measure_cost.py, #37): +31 MB at 10 and 30 s (frames in batches of 32); 0.4 MB/s is the 48 kHz copy of a 44.1 kHz file
}

# Expected time of the slow calculations on Render (1 CPU): (fixed seconds, seconds per second of 48 kHz audio), measured on the
# server with a margin. A calculation holds the only compute slot, so the ones expected to take longer than MAX_COMPUTE_S are
# refused, with the length that does fit. Quick analyses are not listed: the memory limit decides them.
TIME: Dict[str, Tuple[float, float]] = {
    # processing (#288), away from Render, per second of one channel: the harmonic notch at its 500-harmonic limit
    # (50 Hz at 48 kHz: 1.3 s for 10 s, 6.1 s for 60 s); the other filters (1/3-octave EQ, LP/HP/BP/BR) 0.03-0.3 s for 60 s
    "harmonic_notch":       (0.2,   0.12),
    "filter":               (0.2,   0.01),
    "loudness_zwk":         (0.5, 2.5),        # 5.0 s for 2 s, 20.3 s for 8 s, 68.4 s for 28 s
    "loudness_ecma":        (4.0, 2.2),        # 16.4 s for 6 s, 30.3 s for 12 s, 50.4 s for 22 s
    "roughness_ecma":       (1.5, 1.2),        # lean copy (#46): away from Render 3.4 s for 10 s, 17 s for 40 s (1 thread), 2.4x faster than the
                                               # package there; the package took 15 to 22 s for 10 s on Render, so ~1 s/s is expected there
    "tonality_ecma":        (1.7, 2.3),        # 6.1 s for 2 s, 24.5 s for 10 s (Exact)
    "tonality_ecma_fast":   (1.4, 1.5),        # 4.1 s for 2 s, 15.6 s for 10 s (Fast)
    "roughness_dw":         (1.0, 2.5),        # 23 s for 10 s, 144 s for 60 s; far slower beyond that (120 s took over 15 minutes)
    "fluctuation_ecma":     (4.0,   2.2),      # on Render (Dec 2026, dev-tests/measure_cost.py, #37): 23 s for 10 s, 62 s for 30 s (3.4 + 1.96 s/s; it was 1.5, so ~45 s files ran past the limit)
    "ipm":                  (0.5,   0.16),     # on Render: 0.9 s for 5 s, 9.0 s for 60 s, 17.8 s for 120 s (0.148 s per second)
    "modulation_spectrum":  (0.5,   0.25),     # on Render (Dec 2026, dev-tests/measure_cost.py, #37): 2.6 s for 10 s, 7.2 s for 30 s (0.23 s/s)
    "vold_kalman":          (0.5,   0.012),    # per single-order solve, away from Render: 0.08 s for 10 s (0.008 s/s); the joint extraction
                                               # is checked as orders x 12 sweeps solves (services/order_service.py, _vk_check_time)
    "tonality_aures":       (1.0,   0.35),     # on Render (Dec 2026, dev-tests/measure_cost.py, #37): 2.3 s for 10 s, 6.5 s for 30 s (0.21 s/s)
}

# (Portuguese, English) names shown inside the refusal messages; use label(kind) to pick one.
LABELS: Dict[str, Tuple[str, str]] = {
    "spectrum": ("O espectro", "The spectrum"), "spectrogram": ("O espectrograma", "The spectrogram"),
    "octave": ("A análise em 1/3 de oitava", "The 1/3-octave analysis"),
    "orders": ("A análise de ordens", "The order analysis"),
    "flow_steps": ("A cadeia de processamento do lote", "The batch processing chain"),
    "vold_kalman": ("O filtro Vold-Kalman", "The Vold-Kalman filter"),
    "harmonic_notch": ("O notch harmônico", "The harmonic notch"), "filter": ("O filtro", "The filter"),
    "envelope": ("O envelope", "The envelope"), "ipm": ("IPM", "IPM"),
    "sharpness_din": ("Sharpness DIN 45692", "Sharpness DIN 45692"),
    "roughness_dw": ("Roughness (Daniel e Weber)", "Roughness (Daniel and Weber)"),
    "sharpness_aures": ("Sharpness (Aures)", "Sharpness (Aures)"),
    "sharpness_bismarck": ("Sharpness (von Bismarck)", "Sharpness (von Bismarck)"),
    "sharpness_fastl": ("Sharpness (Fastl)", "Sharpness (Fastl)"),
    "tnr_ecma": ("TNR (ECMA-74)", "TNR (ECMA-74)"), "pr_ecma": ("PR (ECMA-74)", "PR (ECMA-74)"),
    "sii_ansi": ("SII (ANSI S3.5)", "SII (ANSI S3.5)"),
    "fluctuation_ecma": ("Fluctuation Strength ECMA-418-2", "Fluctuation strength ECMA-418-2"),
    "loudness_zwk": ("Loudness ISO 532-1", "Loudness ISO 532-1"),
    "loudness_ecma": ("Loudness ECMA-418-2", "Loudness ECMA-418-2"),
    "roughness_ecma": ("Roughness ECMA-418-2", "Roughness ECMA-418-2"),
    "tonality_ecma": ("Tonality ECMA-418-2", "Tonality ECMA-418-2"),
    "level_laf": ("O nível LAF (IEC 61672-1)", "The level LAF (IEC 61672-1)"),
    "level_las": ("O nível LAS (IEC 61672-1)", "The level LAS (IEC 61672-1)"),
    "modulation_spectrum": ("O espectro de modulação", "The modulation spectrum"),
    "tonality_aures": ("A tonalidade de Aures", "Aures tonality"),
    "tonal_audibility": ("A audibilidade tonal (ISO/TS 20065)", "Tonal audibility (ISO/TS 20065)"),
}


def label(kind: str) -> str:
    pair = LABELS.get(kind)
    return msg(*pair) if pair else kind


def estimate_mb(kind: str, duration_s: float, sample_rate: int) -> Optional[float]:
    cost = COST.get(kind)
    if cost is None:
        return None
    seconds = duration_s * max(sample_rate, 48_000) / 48_000
    return (cost[0] + cost[1] * seconds) * SAFETY


def estimate_s(kind: str, duration_s: float, sample_rate: int) -> Optional[float]:
    """Expected seconds of a slow calculation on this kind of server (None: not modelled, it is quick)."""
    cost = TIME.get(kind)
    if cost is None:
        return None
    return cost[0] + cost[1] * duration_s * max(sample_rate, 48_000) / 48_000


def time_fits_s(time_key: Optional[str], sample_rate: int) -> Optional[float]:
    """Longest audio (seconds, at this sample rate) whose calculation is expected to stay within MAX_COMPUTE_S; None: not limited by time."""
    if not MAX_COMPUTE_S or not time_key or time_key not in TIME:
        return None
    base, per_s = TIME[time_key]
    return max(0.0, (MAX_COMPUTE_S - base) / per_s) / (max(sample_rate, 48_000) / 48_000)


def memory_fits_s(kind: str, sample_rate: int, audio_ram_mb: float = 0.0) -> Optional[float]:
    """Longest audio (seconds, at this sample rate) that fits in the memory free now; None: memory is not limited here or the metric has no cost entry."""
    if not ENABLED or MEMORY_LIMIT_MB is None or kind not in COST:
        return None
    free = MEMORY_LIMIT_MB - RESERVE_MB - used_mb(audio_ram_mb)
    base, per_s = COST[kind]
    return max(0.0, (free / SAFETY - base) / per_s) / (max(sample_rate, 48_000) / 48_000) if per_s > 0 else 0.0


def fit_report(kind: str, duration_s: float, sample_rate: int, audio_ram_mb: float = 0.0, time_kind: Optional[str] = None) -> Dict[str, object]:
    """What check_time and check_budget would decide for this calculation, without raising (so the browser can say it before the click).

    fits_s is the longest audio that fits at this sample rate (None: nothing limits it); bound says which limit sets it, "time" (MAX_COMPUTE_S) or
    "memory" (what is free now). `fits` repeats the two refusals' own tests, so it is true exactly when the calculation would be accepted.
    """
    key = kind if time_kind is None else time_kind
    est_s = estimate_s(key, duration_s, sample_rate) if key else None
    time_ok = not MAX_COMPUTE_S or est_s is None or est_s <= MAX_COMPUTE_S
    need = estimate_mb(kind, duration_s, sample_rate)
    free = None if not ENABLED or MEMORY_LIMIT_MB is None else MEMORY_LIMIT_MB - RESERVE_MB - used_mb(audio_ram_mb)
    mem_ok = free is None or need is None or need <= free
    t_fit = time_fits_s(key, sample_rate)
    m_fit = memory_fits_s(kind, sample_rate, audio_ram_mb)
    bounds = [(v, name) for v, name in ((t_fit, "time"), (m_fit, "memory")) if v is not None]
    fits_s, bound = min(bounds) if bounds else (None, None)
    return {
        "metric": kind, "time_kind": key, "duration_s": duration_s, "sample_rate": sample_rate,
        "limited": bool(bounds), "fits": bool(time_ok and mem_ok), "fits_s": fits_s, "bound": bound,
        "est_s": est_s, "est_mb": need, "free_mb": None if free is None else max(free, 0.0), "max_compute_s": MAX_COMPUTE_S,
    }


# Names that are variants of a metric with their own TIME entry: (variant key, the metric whose memory cost they share)
_TIME_VARIANTS = {"tonality_ecma_fast": "tonality_ecma"}


def fit_table(audio_ram_mb: float = 0.0) -> Dict[str, object]:
    """Everything the browser needs to decide, for any file, whether a calculation fits here: the cost model and the longest audio per metric now.

    `metrics[key].fits_s_48k` is the longest 48 kHz audio that fits (divide by max(fs, 48000) / 48000 for another rate; null: no limit applies);
    `time` is (fixed s, s per audio s) of the expected time and `memory` (base MB, MB per audio s), both at 48 kHz; `recorded_s_per_audio_s`
    is the average of the real runs on this server (the best guess of the time when it exists).
    """
    free = None if not ENABLED or MEMORY_LIMIT_MB is None else max(MEMORY_LIMIT_MB - RESERVE_MB - used_mb(audio_ram_mb), 0.0)
    keys = list(COST) + [k for k in TIME if k not in COST and k not in _TIME_VARIANTS]
    metrics: Dict[str, object] = {}
    for k in keys + list(_TIME_VARIANTS):
        mem_key = _TIME_VARIANTS.get(k, k)
        t_fit = time_fits_s(k if k in TIME else None, 48_000)
        m_fit = memory_fits_s(mem_key, 48_000, audio_ram_mb)
        bounds = [(v, name) for v, name in ((t_fit, "time"), (m_fit, "memory")) if v is not None]
        fits_s, bound = min(bounds) if bounds else (None, None)
        metrics[k] = {
            "label": label(mem_key), "fits_s_48k": fits_s, "bound": bound,
            "time": list(TIME[k]) if k in TIME else None,
            "memory": list(COST[mem_key]) if mem_key in COST else None,
            "recorded_s_per_audio_s": round(_TIMING[k], 3) if k in _TIMING else None,
        }
    return {"enabled": bool(ENABLED or MAX_COMPUTE_S), "memory_limit_mb": None if MEMORY_LIMIT_MB is None else round(MEMORY_LIMIT_MB),
            "free_mb": None if free is None else round(free), "max_compute_s": MAX_COMPUTE_S, "max_audio_seconds": MAX_AUDIO_SECONDS,
            "safety": SAFETY, "metrics": metrics}


def check_time(kind: str, duration_s: float, sample_rate: int, can_select: bool = True,
               time_kind: Optional[str] = None) -> None:
    """Refuse a calculation expected to hold the only compute slot for longer than MAX_COMPUTE_S.

    time_kind names another entry of TIME when the cost depends on how the metric is run (Tonality Fast);
    an empty string skips the check (a variant that is quick, such as the stationary loudness of the loudness match).
    """
    if not MAX_COMPUTE_S:
        return
    key = kind if time_kind is None else time_kind
    est = estimate_s(key, duration_s, sample_rate) if key else None
    if est is None or est <= MAX_COMPUTE_S:
        return
    fits_s = time_fits_s(key, sample_rate) or 0.0
    if fits_s >= 1.0 and can_select:
        hint = msg(
            f"Escolha um trecho de até cerca de {fits_s:.0f} s (a barra Trecho acima do gráfico) ou rode o PySQA no seu computador.",
            f"Select a section of up to about {fits_s:.0f} s (the Section bar above the chart) or run PySQA locally.")
    elif fits_s >= 1.0:
        hint = msg(
            f"Corte o arquivo para cerca de {fits_s:.0f} s (Processamento, Janela) ou rode o PySQA no seu computador.",
            f"Trim the file to about {fits_s:.0f} s (Processing, Windowing) or run PySQA locally.")
    else:
        hint = msg("Rode o PySQA no seu computador.", "Run PySQA locally.")
    raise ResourceLimitError(msg(
        f"{label(kind)} levaria cerca de {est:.0f} s para {duration_s:.1f} s de áudio, mais do que os {MAX_COMPUTE_S:.0f} s que este servidor "
        f"aceita para um único cálculo. {hint}",
        f"{label(kind)} would take about {est:.0f} s for {duration_s:.1f} s of audio, more than the {MAX_COMPUTE_S:.0f} s this server "
        f"accepts for a single calculation. {hint}"
    ))


def check_budget(kind: str, duration_s: float, sample_rate: int, audio_ram_mb: float = 0.0,
                 can_select: bool = True, time_kind: Optional[str] = None) -> None:
    """Refuse a computation that would take too long or would not fit in the memory still free.

    can_select: the request can be narrowed to a section of the file, so the hint says so
    (processing a whole file into a new one cannot, and suggests trimming it instead).
    """
    check_time(kind, duration_s, sample_rate, can_select, time_kind)
    if not ENABLED or MEMORY_LIMIT_MB is None:
        return
    need = estimate_mb(kind, duration_s, sample_rate)
    if need is None:
        return
    free = MEMORY_LIMIT_MB - RESERVE_MB - used_mb(audio_ram_mb)
    if need <= free:
        return

    fits_s = memory_fits_s(kind, sample_rate, audio_ram_mb) or 0.0
    need_one_s = estimate_mb(kind, 1.0, sample_rate)
    if fits_s >= 1.0 and can_select:
        hint = msg(
            f"Escolha um trecho de até cerca de {fits_s:.1f} s (a barra Trecho acima do gráfico) ou rode o PySQA no seu computador.",
            f"Select a section of up to about {fits_s:.1f} s (the Section bar above the chart) or run PySQA locally.")
    elif fits_s >= 1.0:
        hint = msg(
            f"Corte o arquivo para cerca de {fits_s:.1f} s (Processamento, Janela) ou rode o PySQA no seu computador.",
            f"Trim the file to about {fits_s:.1f} s (Processing, Windowing) or run PySQA locally.")
    elif need_one_s is not None and need_one_s > MEMORY_LIMIT_MB - RESERVE_MB - BASELINE_MB:
        hint = msg(
            f"Até 1 s de áudio precisa de cerca de {need_one_s:.0f} MB, mais do que este servidor consegue dar. "
            "Rode o PySQA no seu computador ou em um servidor com mais memória.",
            f"Even 1 s of audio needs about {need_one_s:.0f} MB, more than this server can spare. "
            "Run PySQA locally or on a server with more memory.")
    else:
        hint = msg("Não há memória livre suficiente agora. Tente de novo daqui a pouco ou rode o PySQA no seu computador.",
                   "There is not enough free memory for it right now. Try again in a moment, or run PySQA locally.")
    raise ResourceLimitError(msg(
        f"{label(kind)} precisa de cerca de {need:.0f} MB para {duration_s:.1f} s de áudio, "
        f"mas este servidor tem cerca de {max(free, 0):.0f} MB livres. {hint}",
        f"{label(kind)} needs about {need:.0f} MB for {duration_s:.1f} s of audio, "
        f"but this server has about {max(free, 0):.0f} MB free. {hint}"
    ))


# ── One heavy job at a time ───────────────────────────────────────────────────

_HEAVY = threading.Semaphore(1)
_STATE = threading.Lock()
_QUEUE: List[str] = []                      # jobs waiting for the slot, oldest first
_RUNNING: Optional[Dict[str, object]] = None
_SIDE_BY_SIDE: List[Dict[str, bool]] = []    # calculations running now on a server without the slot
_MINE = threading.local()                    # .token: this thread's entry in _SIDE_BY_SIDE


@contextlib.contextmanager
def heavy_slot(cancelled: Optional[Callable[[], bool]] = None, job: str = "", kind: str = "") -> Iterator[None]:
    """Only one memory-hungry computation at a time; the others queue for up to HEAVY_WAIT_S.

    cancelled: asked while waiting; when it says the browser is gone, the request leaves the queue
    without being calculated (a user who drags the section around leaves old requests behind).
    job / kind: name of the request and of what it calculates, shown in /api/health so the browser can
    tell its user whether the calculation is running or waiting, and for how long.
    """
    global _RUNNING
    if not ENABLED:
        # a local server runs them side by side: they slow each other, so the browser is told and the time is not kept (#346)
        with _STATE:
            token = {"shared": bool(_SIDE_BY_SIDE)}
            for other in _SIDE_BY_SIDE:
                other["shared"] = True
            _SIDE_BY_SIDE.append(token)
        _MINE.token = token
        try:
            yield
        finally:
            _MINE.token = None
            with _STATE:
                _SIDE_BY_SIDE[:] = [x for x in _SIDE_BY_SIDE if x is not token]
        return
    tag = job or uuid.uuid4().hex[:12]
    deadline = time.monotonic() + HEAVY_WAIT_S
    with _STATE:
        _QUEUE.append(tag)
    try:
        while not _HEAVY.acquire(timeout=0.25):
            if cancelled is not None and cancelled():
                raise RequestCancelled()
            if time.monotonic() > deadline:
                raise ServerBusyError(msg("O servidor está ocupado com outro cálculo. Tente de novo daqui a pouco.",
                                          "The server is busy with another calculation. Try again in a moment."))
    finally:
        with _STATE:
            if tag in _QUEUE:
                _QUEUE.remove(tag)
    try:
        if cancelled is not None and cancelled():       # it left while we were taking the slot
            raise RequestCancelled()
        with _STATE:
            _RUNNING = {"job": tag, "kind": kind, "since": time.monotonic()}
        yield
    finally:
        with _STATE:
            _RUNNING = None
        _HEAVY.release()


def heavy_state() -> Dict[str, object]:
    """Who holds the compute slot and who waits for it (for /api/health)."""
    with _STATE:
        running = _RUNNING
        return {
            "running_job": running["job"] if running else None,
            "running_kind": running["kind"] if running else None,
            "running_for_s": round(time.monotonic() - float(running["since"]), 1) if running else None,
            "queue": list(_QUEUE),
            "side_by_side": len(_SIDE_BY_SIDE),   # without the slot: how many run at the same time
            "tracked": ENABLED,          # False on a local server: there is no compute slot, so no queue to show
        }


# ── How long calculations usually take ────────────────────────────────────────
# Seconds of calculation per second of audio, the median of the latest runs on this server, so the
# browser can say "usually about 15 s" instead of drawing a bar that only pretends to advance. A median, and no run that
# shared the processor with another: one slow run (a cold start, a busy server) doubled the estimate for a while (#346).

_RUNS: Dict[str, List[float]] = {}
_TIMING: Dict[str, float] = {}


def record_timing(kind: str, audio_s: float, secs: float) -> None:
    token = getattr(_MINE, "token", None)
    if audio_s <= 0 or secs < 0 or (token and token["shared"]):
        return
    runs = (_RUNS.get(kind, []) + [secs / audio_s])[-5:]
    _RUNS[kind] = runs
    _TIMING[kind] = sorted(runs)[(len(runs) - 1) // 2]


# ── Upload checks ─────────────────────────────────────────────────────────────

def check_upload_size(filename: str, size_bytes: int) -> None:
    if MAX_UPLOAD_MB and size_bytes > MAX_UPLOAD_MB * 1048576:
        raise ResourceLimitError(msg(
            f"{filename} é maior que {MAX_UPLOAD_MB:.0f} MB, o máximo que este servidor aceita por arquivo.",
            f"{filename} is larger than {MAX_UPLOAD_MB:.0f} MB, the most this server accepts per file."
        ))


def check_upload_audio(filename: str, duration_s: float) -> None:
    if MAX_AUDIO_SECONDS and duration_s > MAX_AUDIO_SECONDS:
        raise ResourceLimitError(msg(
            f"{filename} dura {duration_s:.0f} s; este servidor aceita até {MAX_AUDIO_SECONDS:.0f} s por arquivo. "
            "Corte-o antes (por exemplo no Audacity) ou rode o PySQA no seu computador.",
            f"{filename} lasts {duration_s:.0f} s; this server accepts up to {MAX_AUDIO_SECONDS:.0f} s per file. "
            "Trim it first (for example in Audacity) or run PySQA locally."
        ))


def check_export_size(cells: int) -> None:
    """An .xlsx is built in memory cell by cell (about 0.65 MB per 1000 cells): refuse the huge ones."""
    if MAX_EXPORT_CELLS and cells > MAX_EXPORT_CELLS:
        raise ResourceLimitError(msg(
            f"Esta tabela tem {cells:,} células; o servidor monta arquivos Excel de até {MAX_EXPORT_CELLS:,.0f}. "
            "Use CSV: ele é feito no seu navegador e não tem limite.",
            f"This table has {cells:,} cells; the server builds Excel files of up to {MAX_EXPORT_CELLS:,.0f}. "
            "Use CSV instead: it is made in your browser and has no limit."
        ))


def _ecma_threads() -> Optional[int]:
    try:
        from psychoacoustics.ecma_fast.tonality_exact import thread_count
        return thread_count()
    except Exception:
        return None


def describe(audio_ram_mb: float = 0.0) -> Dict[str, object]:
    """Snapshot for /api/health."""
    rss = rss_mb()
    return {
        "cpu_count": os.cpu_count(),
        "ecma_threads": _ecma_threads(),
        "enabled": ENABLED,
        "memory_limit_mb": None if MEMORY_LIMIT_MB is None else round(MEMORY_LIMIT_MB),
        "rss_mb": None if rss is None else round(rss),
        "peak_rss_mb": None if peak_rss_mb() is None else round(peak_rss_mb()),   # since the server started: lets a test see short peaks
        "max_compute_s": MAX_COMPUTE_S,
        "audio_ram_mb": round(audio_ram_mb, 1),
        "max_upload_mb": MAX_UPLOAD_MB,
        "max_audio_seconds": MAX_AUDIO_SECONDS,
        "max_files_per_session": MAX_FILES_PER_SESSION,
        "max_audio_ram_mb": MAX_AUDIO_RAM_MB,
        "session_idle_min": SESSION_IDLE_MIN,
        "max_export_cells": MAX_EXPORT_CELLS,
        "allocator_tuned": ALLOCATOR_TUNED,
        "heavy": heavy_state(),
        "timing_s_per_audio_s": {k: round(v, 3) for k, v in _TIMING.items()},
    }
