"""Batch processing flow (#174, #175): a chain of processing blocks applied to one file in memory, then one analysis.

The browser sends one request per file and analysis: the chain (weighting, filters, window, trim, gain) is applied to the
analysed channel only, a tachometer channel is carried untouched for the order analysis, and nothing is written to the
session (no derived files: the intermediates live only for the request). The analysis reuses the functions of the views
and metrics of Post-Processing on a transient AudioEntry, so the numbers are the same as there.

Every answer has the same shape, whatever the analysis: `curves` (x, y, labels; one curve or several, e.g. one per order
cut) that the browser overlays across the files, and `scalars` (single values) that become columns of the Batch table.
"""
from __future__ import annotations

import hashlib
import json
import re
import threading
import time
from collections import OrderedDict
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

import numpy as np

import services.audio_service as svc
from services.session_store import AudioEntry, audio_ram_mb
from utils import limits
from utils.lang import msg
from utils.series_stats import pick_statistic

MAX_STEPS = 12
MAX_CURVE_POINTS = 2000
# Statistics, limits and exports read a curve at the resolution asked for (#204): up to FULL_CURVE_POINTS points the
# whole curve comes with the answer; above, buckets are averaged (energy mean for levels), never their maxima.
FULL_CURVE_POINTS = 16384

STEP_TYPES = ("weighting", "filter", "window", "trim", "gain", "vk")
ANALYSIS_TYPES = ("spectrum", "octave", "orders", "metric", "envelope")
METRIC_KEYS = ("loudness_zwk", "loudness_ecma", "sharpness_din", "sharpness_aures", "sharpness_bismarck", "sharpness_fastl",
               "roughness_dw", "roughness_ecma", "fluctuation_ecma", "tonality_ecma", "tonality_aures", "tonal_audibility",
               "ipm", "tnr_ecma", "pr_ecma", "sii_ansi", "level_laf", "level_las", "modulation_spectrum")
_FILTER_LABELS = {"highpass": "High-pass", "lowpass": "Low-pass", "bandpass": "Band-pass", "bandstop": "Band-reject"}
_WINDOWS = ("tukey", "hann", "hamming", "blackman")


class FlowError(ValueError):
    """A block that cannot run as given (the message names the block and what to change): HTTP 400."""


# ── Parameters ────────────────────────────────────────────────────────────────

def _num(p: Dict[str, Any], key: str, default: float, lo: float, hi: float, what: Tuple[str, str]) -> float:
    v = p.get(key, default)
    try:
        v = float(v)
    except (TypeError, ValueError):
        raise FlowError(msg(f"{what[0]}: valor inválido em '{key}'. Digite um número.",
                            f"{what[1]}: invalid value for '{key}'. Type a number.")) from None
    if not np.isfinite(v) or v < lo or v > hi:
        raise FlowError(msg(f"{what[0]}: '{key}' precisa estar entre {lo:g} e {hi:g}.",
                            f"{what[1]}: '{key}' must be between {lo:g} and {hi:g}."))
    return v


def _opt_num(p: Dict[str, Any], key: str, lo: float, hi: float, what: Tuple[str, str]) -> Optional[float]:
    """An optional number: empty or 0 means "automatic" (None); anything else is checked like _num (#208)."""
    v = p.get(key)
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    try:
        if float(v) == 0:
            return None
    except (TypeError, ValueError):
        pass
    return _num(p, key, 0.0, lo, hi, what)


def check_steps(steps: List[Dict[str, Any]]) -> None:
    if len(steps) > MAX_STEPS:
        raise FlowError(msg(f"No máximo {MAX_STEPS} blocos de processamento por cadeia. Remova alguns.",
                            f"At most {MAX_STEPS} processing blocks per chain. Remove some."))
    for s in steps:
        if s.get("type") not in STEP_TYPES:
            raise FlowError(msg(f"Bloco desconhecido: {s.get('type')!r}. Atualize a página.",
                                f"Unknown block: {s.get('type')!r}. Reload the page."))


# ── The chain ─────────────────────────────────────────────────────────────────

def _fade(n: int, sr: int, fade_ms: float) -> np.ndarray:
    """A Tukey window: raised-cosine fades of fade_ms at both ends, flat in between."""
    m = int(round(fade_ms * 1e-3 * sr))
    w = np.ones(n)
    m = min(m, n // 2)
    if m > 0:
        ramp = 0.5 * (1 - np.cos(np.pi * (np.arange(m) + 0.5) / m))
        w[:m] = ramp
        w[n - m:] = ramp[::-1]
    return w


def apply_step(x: np.ndarray, sr: int, step: Dict[str, Any], tacho: Optional[np.ndarray],
               notes: Optional[List[str]] = None) -> Tuple[np.ndarray, Optional[np.ndarray], str]:
    """One block on the analysed channel x (float64). Returns (x, tacho, short description). Trimming cuts the tachometer too.
    Configuration warnings of a block (a tachometer RPM out of range, #198) are appended to notes."""
    from processing.filtering import apply_filter, apply_weighting
    kind = step.get("type")
    p = step.get("params") or {}
    if kind == "weighting":
        curve = str(p.get("curve", "A")).upper()
        if curve == "Z":
            return x, tacho, "Z"
        if curve not in ("A", "C"):
            raise FlowError(msg("Ponderação: use A, C ou Z.", "Weighting: use A, C or Z."))
        return apply_weighting(x, sr, curve), tacho, f"{curve}-weighting"
    if kind == "filter":
        ft = str(p.get("kind", "highpass"))
        if ft not in _FILTER_LABELS:
            raise FlowError(msg("Filtro: tipo desconhecido (passa-alta, passa-baixa, passa-banda ou rejeita-banda).",
                                "Filter: unknown type (high-pass, low-pass, band-pass or band-stop)."))
        nyq = sr / 2
        what = ("Filtro", "Filter")
        f1 = _num(p, "f1", 20.0, 1.0, nyq * 0.999, what)
        order = int(_num(p, "order", 4, 1, 8, what))
        cutoff: Any = f1
        if ft in ("bandpass", "bandstop"):
            f2 = _num(p, "f2", 5000.0, 1.0, nyq * 0.999, what)
            if f2 <= f1:
                raise FlowError(msg("Filtro: a frequência superior precisa ser maior que a inferior.",
                                    "Filter: the upper frequency must be above the lower one."))
            cutoff = (f1, f2)
        try:
            y = apply_filter(x, sr, filter_type=_FILTER_LABELS[ft], cutoff=cutoff, order=order, design="Butterworth")
        except ValueError as e:
            raise FlowError(msg(f"Filtro: {e}", f"Filter: {e}")) from None
        return y, tacho, f"{_FILTER_LABELS[ft]} {cutoff if not isinstance(cutoff, tuple) else '%g-%g' % cutoff} Hz"
    if kind == "window":
        wt = str(p.get("kind", "tukey")).lower()
        if wt not in _WINDOWS:
            raise FlowError(msg("Janela: use Tukey, Hann, Hamming ou Blackman.", "Window: use Tukey, Hann, Hamming or Blackman."))
        n = len(x)
        if wt == "tukey":
            fade = _num(p, "fade_ms", 50.0, 0.0, 10000.0, ("Janela", "Window"))
            return x * _fade(n, sr, fade), tacho, f"Tukey {fade:g} ms"
        w = {"hann": np.hanning, "hamming": np.hamming, "blackman": np.blackman}[wt](n)
        return x * w, tacho, wt.capitalize()
    if kind == "trim":
        what = ("Recorte", "Trim")
        dur = len(x) / sr
        a = _num(p, "start_s", 0.0, 0.0, 1e6, what)
        b = _num(p, "end_cut_s", 0.0, 0.0, 1e6, what)         # seconds cut from the end
        i0, i1 = int(round(a * sr)), len(x) - int(round(b * sr))
        if i1 - i0 < int(0.05 * sr):
            raise FlowError(msg(f"Recorte: sobra menos de 50 ms de um arquivo de {dur:.2f} s. Diminua os tempos.",
                                f"Trim: less than 50 ms is left of a {dur:.2f} s file. Shorten the times."))
        return x[i0:i1], (tacho[i0:i1] if tacho is not None else None), f"{a:g} s … −{b:g} s"
    if kind == "gain":
        g = _num(p, "db", 0.0, -60.0, 60.0, ("Ganho", "Gain"))
        return x * 10 ** (g / 20), tacho, f"{g:+g} dB"
    if kind == "vk":
        y, d = _vold_kalman_step(x, sr, p, tacho, notes)
        return y, tacho, d
    raise FlowError(msg(f"Bloco desconhecido: {kind!r}.", f"Unknown block: {kind!r}."))


def chain_weights(steps: List[Dict[str, Any]]) -> List[str]:
    """The frequency weightings (A, C) the chain applies, in order: they go into the unit of the levels (#180)."""
    out = []
    for s in steps:
        if s.get("type") == "weighting":
            c = str((s.get("params") or {}).get("curve", "A")).upper()
            if c in ("A", "C"):
                out.append(c)
    return out


def weighted_unit(unit: str, weights: List[str]) -> str:
    """A level unit with the chain's weightings in it: "dB SPL" + A = "dB(A)", "dBFS" + A = "dBFS(A)", an octave band
    level already weighted C after an A block = "dB(A+C)". Units that are not levels (Hz, rpm, sone...) are left alone."""
    if not unit or not unit.startswith("dB"):
        return unit
    m = re.match(r"^dB(?: SPL)?(FS)?(?:\(([AC+]+)\))?(FS)?$", unit)
    if not m:
        return unit
    fs = bool(m.group(1) or m.group(3))
    inner = weights + ([w for w in m.group(2).split("+")] if m.group(2) else [])
    if not inner:
        return "dBFS" if fs else ("dB SPL" if "SPL" in unit else "dB")
    tag = "+".join(inner)
    return f"dBFS({tag})" if fs else f"dB({tag})"


def analysis_needs_tacho(analysis: Dict[str, Any]) -> bool:
    """The order map with the RPM from the tachometer, or a metric drawn against RPM (#186) from the tachometer."""
    p = analysis.get("params") or {}
    if p.get("rpm_source", "tacho") != "tacho":
        return False
    return analysis.get("type") == "orders" or (analysis.get("type") == "metric" and bool(p.get("x_rpm")))


def step_needs_tacho(step: Dict[str, Any]) -> bool:
    """A Vold-Kalman block with the RPM from a tachometer needs that channel carried through the chain."""
    return step.get("type") == "vk" and (step.get("params") or {}).get("rpm_source", "tacho") == "tacho"


def _vold_kalman_step(x: np.ndarray, sr: int, p: Dict[str, Any], tacho: Optional[np.ndarray],
                      notes: Optional[List[str]] = None) -> Tuple[np.ndarray, str]:
    """Keep only the named orders of x, or take them out (#177): the extraction of Post-Processing (joint, Vold-Kalman 2nd
    generation) on the processed channel, with the RPM from the tachometer carried with it or from the sound."""
    from services.order_service import OrderError, vold_kalman_data
    what = ("Vold-Kalman", "Vold-Kalman")
    src = "tacho" if p.get("rpm_source", "tacho") == "tacho" else "sound"
    if src == "tacho" and tacho is None:
        raise FlowError(msg("Vold-Kalman: escolha o canal do tacômetro na fonte, ou tire a RPM do som.",
                            "Vold-Kalman: choose the tachometer channel in the source, or take the RPM from the sound."))
    mode = "remove" if p.get("mode") == "remove" else "extract"
    q = {"channel": 0, "rpm_source": src, "tacho_channel": 1 if src == "tacho" else None, "mode": mode,
         "ppr": int(_num(p, "ppr", 1, 1, 10000, what)), "ref_order": _num(p, "ref_order", 1.0, 0.01, 200, what),
         "rpm_min": _num(p, "rpm_min", 500, 1, 200000, what), "rpm_max": _num(p, "rpm_max", 6000, 1, 200000, what),
         "vk_orders": str(p.get("orders", "1"))[:200], "vk_bandwidth": _num(p, "bandwidth", 5.0, 0.1, 200, what),
         "vk_poles": int(_num(p, "poles", 2, 1, 2, what)), "vk_joint": True}
    data = x if src == "sound" else np.stack([x, tacho], axis=1)
    e = AudioEntry(audio_id="flow-vk", name="flow", sample_rate=sr, channels=1 if data.ndim == 1 else 2,
                   duration_s=len(x) / sr, data=data, raw_path=Path(""))
    info: Dict[str, Any] = {}
    try:
        new, tag = vold_kalman_data(e, q, info_out=info)
    except OrderError as exc:
        raise FlowError(str(exc)) from None
    if src == "sound" and notes is not None:                   # the ridge's plausibility, as in the order map (#205)
        for w in sound_rpm_warnings(info, info.get("rpm_lo"), info.get("rpm_hi")):
            notes.append("Vold-Kalman: " + w)
    y = np.asarray(new if new.ndim == 1 else new[:, 0], dtype=np.float64)
    if src == "tacho" and notes is not None:
        # The same check as the order map (#182, #198): a wrong pulses-per-revolution keeps the wrong orders
        from processing import order_analysis as oa
        try:
            r = np.asarray(oa.rpm_from_tacho(tacho, sr, q["ppr"])["rpm"], float)
        except ValueError:
            r = np.array([])
        if r.size:
            for w in rpm_warnings(float(np.min(r)), float(np.max(r)), q["rpm_min"], q["rpm_max"], q["ppr"]):
                notes.append("Vold-Kalman: " + w)
    orders = tag.strip("[]").split("_")[-1]
    return y, (f"VK −{orders}" if mode == "remove" else f"VK {orders}")


CLIP_LEVEL = 0.98           # |x| at or above this share of full scale, held for two samples or more, is clipping
CLIP_MIN = 4                # flat samples at full scale before a file is warned (one isolated equal pair can be chance)


class RecWarning(str):
    """A warning about the recording itself, not one analysis (#227): clipping, the tachometer's RPM, the tachometer analysed. The
    answer lists them again in `recording_warnings`, so the browser applies them to every analysis of the file."""


def signal_check(entry: AudioEntry, channel: int, t0: Optional[float], t1: Optional[float]) -> Tuple[Dict[str, Any], List[str]]:
    """The analysed channel as recorded (before the chain, #221): RMS and peak in dBFS (0 dBFS = full-scale sine for the RMS) and
    the samples stuck at full scale. Clipping is a configuration warning (the part reads lower than it is); the level goes to the
    browser, which compares it with the batch (a dead channel reads tens of dB under the others)."""
    sec = svc._section(entry, t0, t1, as_float64=False).entry
    x = np.asarray(svc._mono(sec.data, channel if sec.data.ndim > 1 else 0), dtype=np.float64)
    if not x.size:
        return {}, []
    a = np.abs(x)
    peak = float(np.max(a))
    rms = float(np.sqrt(np.mean(x * x)))
    flat = int(np.count_nonzero((a[1:] >= CLIP_LEVEL) & (x[1:] == x[:-1])))
    info = {"rms_dbfs": round(20 * np.log10(max(rms, 1e-12)) + svc.DBFS_SINE_DB, 2), "peak_dbfs": round(20 * np.log10(max(peak, 1e-12)), 2),
            "clipped": flat}
    warn = []
    if flat >= CLIP_MIN:
        warn.append(RecWarning(msg(f"Saturação: {flat} amostras presas no fundo de escala no canal analisado (pico {info['peak_dbfs']:.1f} dBFS). "
                        "Os níveis desta peça saem mais baixos que os reais; grave de novo com menos ganho.",
                        f"Clipping: {flat} samples stuck at full scale in the analysed channel (peak {info['peak_dbfs']:.1f} dBFS). "
                        "This part's levels read lower than they are; record it again with less gain.")))
    return info, warn


def _transient(entry: AudioEntry, x: np.ndarray, tacho: Optional[np.ndarray]) -> AudioEntry:
    """A file that is not in the session: the processed channel (and the tachometer as channel 1), same calibration."""
    data = x if tacho is None else np.stack([x, tacho.astype(np.float64)], axis=1)
    e = AudioEntry(audio_id=entry.audio_id + "-flow", name=entry.name, sample_rate=entry.sample_rate,
                   channels=1 if tacho is None else 2, duration_s=len(x) / entry.sample_rate, data=data,
                   raw_path=entry.raw_path, calibration_pa=entry.calibration_pa)
    return e


# ── Small cache of processed signals (#177): the same file, section and chain is not processed again ─────────

_CACHE_MB = 96.0
_cache: "OrderedDict[str, Tuple[np.ndarray, Optional[np.ndarray], List[str], List[str]]]" = OrderedDict()
_cache_lock = threading.Lock()


def _chain_key(entry: AudioEntry, channel: int, tacho_ch: Optional[int], t0, t1, steps) -> str:
    blob = json.dumps([entry.audio_id, entry.data.shape, channel, tacho_ch, t0, t1, steps], sort_keys=True, default=str)
    return hashlib.sha1(blob.encode()).hexdigest()


def _cache_get(key: str):
    with _cache_lock:
        v = _cache.get(key)
        if v is not None:
            _cache.move_to_end(key)
        return v


def _cache_put(key: str, value) -> None:
    x, tacho = value[0], value[1]
    with _cache_lock:
        _cache[key] = (x.astype(np.float32), None if tacho is None else tacho.astype(np.float32), value[2], value[3])
        while _cache and sum(v[0].nbytes + (v[1].nbytes if v[1] is not None else 0) for v in _cache.values()) / 1048576 > _CACHE_MB:
            _cache.popitem(last=False)


def clear_cache() -> None:
    with _cache_lock:
        _cache.clear()


def process(entry: AudioEntry, steps: List[Dict[str, Any]], channel: int = 0, tacho_channel: Optional[int] = None,
            t0: Optional[float] = None, t1: Optional[float] = None,
            notes: Optional[List[str]] = None) -> Tuple[np.ndarray, Optional[np.ndarray], List[str], bool]:
    """The chain on one channel of the file (optionally a section): (x, tacho, descriptions, came from the cache).
    The blocks' configuration warnings go to notes (kept in the cache with the signal)."""
    check_steps(steps)
    ch = svc.check_channel(entry, channel)
    tch = svc.check_channel(entry, tacho_channel) if tacho_channel is not None else None
    key = _chain_key(entry, ch, tch, t0, t1, steps)
    hit = _cache_get(key)
    if hit is not None:
        if notes is not None:
            notes.extend(hit[3])
        return hit[0].astype(np.float64), (hit[1].astype(np.float64) if hit[1] is not None else None), list(hit[2]), True
    sec = svc._section(entry, t0, t1, as_float64=False)
    data = sec.entry.data
    x = np.asarray(data if data.ndim == 1 else data[:, ch], dtype=np.float64)
    tacho = None if tch is None else np.asarray(data[:, tch], dtype=np.float64)
    done: List[str] = []
    found: List[str] = []
    for s in steps:
        x, tacho, d = apply_step(x, entry.sample_rate, s, tacho, found)
        done.append(d)
    _cache_put(key, (x, tacho, done, found))
    if notes is not None:
        notes.extend(found)
    return x, tacho, done, False


# ── Analyses: one shape for every result ──────────────────────────────────────

def _reduce(x: np.ndarray, y: np.ndarray, n: int = MAX_CURVE_POINTS, log: bool = False) -> Tuple[list, list]:
    """At most n points; each bucket keeps its largest value, so a peak is never lost."""
    x = np.asarray(x, dtype=float)
    y = np.asarray(y, dtype=float)
    if len(x) <= n:
        return _clean(x), _clean(y)
    if log:
        pos = x > 0
        x, y = x[pos], y[pos]
        edges = np.unique(np.searchsorted(x, np.geomspace(x[0], x[-1], n + 1)))
    else:
        edges = np.unique(np.linspace(0, len(x), n + 1).astype(int))
    xs, ys = [], []
    for a, b in zip(edges[:-1], edges[1:]):
        if b <= a:
            continue
        seg = y[a:b]
        k = a + (int(np.nanargmax(seg)) if np.any(np.isfinite(seg)) else 0)
        xs.append(x[k]); ys.append(y[k])
    return _clean(np.array(xs)), _clean(np.array(ys))


def _bucket_mean(x: np.ndarray, y: np.ndarray, n: int, log: bool, energy: bool) -> Tuple[np.ndarray, np.ndarray]:
    """At most n points; each bucket is the mean of its values (energy mean for levels in dB) at the bucket's mean x."""
    if log:
        pos = x > 0
        x, y = x[pos], y[pos]
        edges = np.unique(np.searchsorted(x, np.geomspace(x[0], x[-1], n + 1)))
    else:
        edges = np.unique(np.linspace(0, len(x), n + 1).astype(int))
    xs, ys = [], []
    for a, b in zip(edges[:-1], edges[1:]):
        if b <= a:
            continue
        seg = y[a:b]
        ok = np.isfinite(seg)
        xs.append(float(np.mean(x[a:b])))
        if not ok.any():
            ys.append(np.nan)
        elif energy:
            ys.append(float(10 * np.log10(np.mean(10 ** (seg[ok] / 10)))))
        else:
            ys.append(float(np.mean(seg[ok])))
    return np.array(xs), np.array(ys)


def _clean(v: np.ndarray) -> list:
    return [None if (f is None or not np.isfinite(f)) else round(float(f), 5) for f in np.asarray(v, dtype=float)]


def _curve(key, label, x, y, x_label, y_label, unit, x_scale="linear", kind="line", log_reduce=False, delta="diff"):
    """One curve. x/y are for drawing (at most MAX_CURVE_POINTS, each bucket's maximum). When that reduced the curve,
    `full` carries it at the resolution asked for (or bucket means above FULL_CURVE_POINTS) for the statistics, the
    limits and the exports (#204), and `n_points` says how many points the analysis gave."""
    xa, ya = np.asarray(x, float), np.asarray(y, float)
    xs, ys = _reduce(xa, ya, log=log_reduce)
    c = {"key": key, "label": label, "x": xs, "y": ys, "x_label": x_label, "y_label": y_label, "unit": unit,
         "x_scale": x_scale, "kind": kind, "delta": delta}
    if len(xa) > MAX_CURVE_POINTS:
        c["n_points"] = int(len(xa))
        if len(xa) > FULL_CURVE_POINTS:
            energy = str(unit).strip().lower().startswith("db")
            fx, fy = _bucket_mean(xa, ya, FULL_CURVE_POINTS, log_reduce, energy)
            c["full"] = {"x": _clean(fx), "y": _clean(fy), "averaged": "energy" if energy else "mean"}
        else:
            c["full"] = {"x": _clean(xa), "y": _clean(ya)}
    return c


def _scalar(key, label, value, unit):
    v = None if value is None or not np.isfinite(float(value)) else round(float(value), 4)
    return {"key": key, "label": label, "value": v, "unit": unit}


def _energy_db(levels) -> Optional[float]:
    v = np.array([l for l in levels if l is not None], dtype=float)
    v = v[np.isfinite(v)]
    return float(10 * np.log10(np.sum(10 ** (v / 10)))) if v.size else None


def _analyse_spectrum(e: AudioEntry, p: Dict[str, Any]):
    df = _num(p, "df", 2.0, 0.05, 1000.0, ("Espectro", "Spectrum"))
    window = str(p.get("window", "hann"))
    out = svc.compute_spectrum(e, params={"df": df, "overlap": 50.0, "window": window, "scaling": "spectrum", "full_resolution": True}, channel=0)
    f = np.asarray(out["freqs"], float)
    m = np.asarray(out["magnitude_db"], float)
    k = int(np.nanargmax(m[1:])) + 1 if len(m) > 1 else 0
    return ([_curve("spectrum", "Spectrum", f[1:], m[1:], "Frequency (Hz)", "Level", out["unit"], "log", log_reduce=True)],
            [_scalar("peak_db", "Peak level", m[k], out["unit"]), _scalar("peak_hz", "Peak frequency", f[k], "Hz")],
            {"df_hz": out["params"]["df_hz"], "n_averages": out["params"]["n_averages"]})


def _analyse_octave(e: AudioEntry, p: Dict[str, Any]):
    w = str(p.get("weighting", "Z")).upper()
    if w not in ("Z", "A", "C"):
        raise FlowError(msg("1/3 de oitava: ponderação A, C ou Z.", "1/3 octave: weighting A, C or Z."))
    out = svc.compute_octave_bands(e, weighting=w, channel=0)
    unit = weighted_unit("dB SPL" if out.get("calibrated") else "dBFS", [] if w == "Z" else [w])
    total = _energy_db(out["levels_db"])
    return ([_curve("octave", "1/3 octave", out["centres_hz"], out["levels_db"], "Frequency (Hz)", "Band level", unit, "log", kind="bands")],
            [_scalar("total_db", "Total level", total, unit)], {"weighting": w})


ENV_MAX_HZ = 500.0


def envelope_depth(x: np.ndarray, sr: int, f_max: float = ENV_MAX_HZ) -> Tuple[np.ndarray, np.ndarray, float]:
    """Modulation depth spectrum of a signal (#203): the Hilbert envelope minus its mean, flat-top window, amplitude of each
    line divided by the mean envelope, in %. An AM tone c·(1 + m·cos 2πf_m t)·cos 2πf_c t reads m·100 % at f_m, whatever
    its level. Returns (f, depth %, lowest frequency searched): the lines next to DC (below max(1 Hz, 4 lines)) carry the
    window's leakage of the mean and the record's slow drift, so they are left out."""
    from scipy.signal import hilbert
    from scipy.signal.windows import flattop
    env = np.abs(hilbert(np.asarray(x, dtype=np.float64)))
    mean = float(np.mean(env))
    n = len(env)
    w = flattop(n, sym=False)
    spec = np.abs(np.fft.rfft((env - mean) * w)) * 2 / np.sum(w)
    f = np.fft.rfftfreq(n, 1.0 / sr)
    f_lo = max(1.0, 4 * sr / n)
    keep = (f >= f_lo) & (f <= f_max)
    depth = spec[keep] / mean * 100 if mean > 0 else np.zeros(int(keep.sum()))
    return f[keep], depth, f_lo


def _analyse_envelope(e: AudioEntry, p: Dict[str, Any]):
    # #214: the old "envelope low-pass" did nothing; the field is now the highest modulation frequency searched and drawn
    top = _num(p, "mod_max_hz", ENV_MAX_HZ, 2.0, 2000.0, ("Envoltória", "Envelope"))
    limits.check_budget("envelope", e.duration_s, e.sample_rate, audio_ram_mb())
    x = np.asarray(e.data if e.data.ndim == 1 else e.data[:, 0], dtype=np.float64)
    if len(x) < int(0.5 * e.sample_rate):
        raise FlowError(msg("Espectro da envoltória: o trecho precisa de pelo menos 0,5 s.",
                            "Envelope spectrum: the stretch needs at least 0.5 s."))
    top = min(top, e.sample_rate / 2.0)
    f, d, f_lo = envelope_depth(x, e.sample_rate, top)
    if f.size == 0:
        raise FlowError(msg(f"Espectro da envoltória: nada entre {f_lo:.1f} e {top:g} Hz. Aumente \u201cModulação até\u201d ou use um trecho mais longo.",
                            f"Envelope spectrum: nothing between {f_lo:.1f} and {top:g} Hz. Raise \u201cModulation up to\u201d or use a longer stretch."))
    ok = f.size > 0 and np.any(np.isfinite(d))
    k = int(np.nanargmax(d)) if ok else 0
    return ([_curve("envelope_spectrum", "Modulation depth", f, d, "Modulation frequency (Hz)", "Modulation depth", "%", "log", log_reduce=True)],
            [_scalar("mod_peak_hz", "Strongest modulation", f[k] if ok else None, "Hz"),
             _scalar("mod_depth", "Modulation depth", d[k] if ok else None, "%")],
            {"mod_max_hz": top, "f_min_hz": round(f_lo, 3)})


def _analyse_orders(e: AudioEntry, p: Dict[str, Any], has_tacho: bool):
    from services.order_service import OrderError, compute_orders
    src = "tacho" if (p.get("rpm_source", "tacho") == "tacho") else "sound"
    if src == "tacho" and not has_tacho:
        raise FlowError(msg("Mapa de ordens: escolha o canal do tacômetro na fonte (cartão Arquivos do lote), ou tire a RPM do som.",
                            "Order map: choose the tachometer channel in the source (Batch files card), or take the RPM from the sound."))
    q = {"channel": 0, "rpm_source": src, "tacho_channel": 1 if src == "tacho" else None,
         "ppr": int(_num(p, "ppr", 1, 1, 10000, ("Ordens", "Orders"))),
         "ref_order": _num(p, "ref_order", 1.0, 0.01, 200, ("Ordens", "Orders")),
         "rpm_min": _num(p, "rpm_min", 500, 1, 200000, ("Ordens", "Orders")),
         "rpm_max": _num(p, "rpm_max", 6000, 1, 200000, ("Ordens", "Orders")),
         "max_order": _num(p, "max_order", 20, 1, 200, ("Ordens", "Orders")),
         "order_resolution": _num(p, "order_resolution", 0.125, 0.01, 2.0, ("Ordens", "Orders")),
         "nfft": 4096, "dyn_range": 80.0, "cuts": str(p.get("cuts", "1,2"))[:200],
         "rpm_step": _opt_num(p, "rpm_step", 1.0, 100000.0, ("Ordens", "Orders"))}
    try:
        out = compute_orders(e, q)
    except OrderError as exc:
        raise FlowError(str(exc)) from None
    rpm = out["rpm_axis"]
    unit = out["unit"]
    curves, scalars = [], []
    for c in out["cuts"]:
        o = c["order"]
        lv = np.array([np.nan if v is None else v for v in c["level_db"]], float)
        lv[lv <= -299] = np.nan
        curves.append(_curve(f"order_{o:g}", f"Order {o:g}", rpm, lv, "RPM", "Order level", unit))
        if np.any(np.isfinite(lv)):
            k = int(np.nanargmax(lv))
            scalars += [_scalar(f"order_{o:g}_max", f"Max order {o:g}", lv[k], unit), _scalar(f"order_{o:g}_rpm", f"RPM at max order {o:g}", rpm[k], "rpm")]
        else:
            scalars += [_scalar(f"order_{o:g}_max", f"Max order {o:g}", None, unit)]
    ov = np.array([np.nan if v is None or v <= -299 else v for v in out["overall_db"]], float)
    curves.append(_curve("overall", "Overall", rpm, ov, "RPM", "Overall level", unit))
    rc = out["rpm_curve"]
    rmin, rmax = (float(np.nanmin(rc["rpm"])), float(np.nanmax(rc["rpm"]))) if rc["rpm"] else (None, None)
    maps = [_map("order_map", "Order map", rpm, out["order_map"]["order"], out["order_map"]["level_db"], "RPM", "Order", unit),
            _map("freq_map", "RPM × frequency", rpm, out["freq_map"]["f"], out["freq_map"]["level_db"], "RPM", "Frequency (Hz)", unit)]
    scalars += [_scalar("rpm_min", "RPM min", rmin, "rpm"), _scalar("rpm_max", "RPM max", rmax, "rpm")]
    extra = {"rpm_step": out["rpm_step"], "close_cuts": out.get("close_cuts", []), "max_order_raised": out.get("max_order_raised"),
             "maps": maps, "cut_orders": [c["order"] for c in out["cuts"]]}
    if src == "tacho":
        extra["warnings"] = rpm_warnings(rmin, rmax, q["rpm_min"], q["rpm_max"], q["ppr"])
    else:
        extra["warnings"] = sound_rpm_warnings(out.get("rpm_info") or {}, rmin, rmax)
        extra["notes"] = sound_rpm_notes(out.get("rpm_info") or {}, rmin, rmax)
    # the RPM the analysis used, over time (#222): to see a wrong RPM (from the sound or a wrong pulse count) at a glance
    if rc.get("t"):
        curves.append(_curve("rpm_time", "RPM × time", rc["t"], rc["rpm"], "Time (s)", "RPM", "rpm"))
    return curves, scalars, extra


MAX_MAP_ROWS = 400


def _map(key, label, rpm, y, rows, x_label, y_label, unit) -> Dict[str, Any]:
    """A 2D map of one file (#187) as z[y][rpm], with at most MAX_MAP_ROWS rows (each keeps its loudest cell, so a line
    is never lost) and levels rounded to 0.1 dB; rows of RPM steps without data stay null."""
    z = np.array([[np.nan if v is None else v for v in r] for r in rows], dtype=float).T     # (y, rpm)
    y = np.asarray(y, dtype=float)
    if len(y) > MAX_MAP_ROWS:
        edges = np.linspace(0, len(y), MAX_MAP_ROWS + 1).astype(int)
        with np.errstate(all="ignore"):
            z = np.array([np.nanmax(z[a:b], axis=0) if b > a else np.full(z.shape[1], np.nan) for a, b in zip(edges[:-1], edges[1:])])
        y = np.array([y[(a + b - 1) // 2] for a, b in zip(edges[:-1], edges[1:])])
    zl = [[None if not np.isfinite(v) else round(float(v), 1) for v in row] for row in z]
    return {"key": key, "label": label, "x": [round(float(v), 1) for v in rpm], "y": [round(float(v), 4) for v in y], "z": zl,
            "x_label": x_label, "y_label": y_label, "unit": unit}


def _metric_by_rpm(res: Dict[str, Any], e: AudioEntry, tacho: Optional[np.ndarray], p: Dict[str, Any], key: str):
    """A metric's curve over time placed on RPM steps (#186): the RPM at each value's time (tachometer or the ridge of
    an order), grouped by steps; energy mean for a unit in dB, arithmetic mean otherwise. Returns (curve, scalars, warnings)."""
    from processing import order_analysis as oa
    td = res.get("time_data")
    if not td or not td.get("t"):
        raise FlowError(msg("Métrica × RPM: esta métrica não tem curva no tempo. Desmarque × RPM ou escolha outra métrica.",
                            "Metric × RPM: this metric has no curve over time. Untick × RPM or choose another metric."))
    what = ("Métrica × RPM", "Metric × RPM")
    sr = e.sample_rate
    src = "tacho" if p.get("rpm_source", "tacho") == "tacho" else "sound"
    lo = _num(p, "rpm_min", 500, 1, 200000, what)
    hi = _num(p, "rpm_max", 6000, 1, 200000, what)
    ppr = int(_num(p, "ppr", 1, 1, 10000, what))
    x = np.asarray(e.data if e.data.ndim == 1 else e.data[:, 0], dtype=np.float64)
    try:
        if src == "tacho":
            if tacho is None:
                raise FlowError(msg("Métrica × RPM: escolha o canal do tacômetro na fonte, ou tire a RPM do som.",
                                    "Metric × RPM: choose the tachometer channel in the source, or take the RPM from the sound."))
            r = oa.rpm_from_tacho(tacho, sr, ppr)
        else:
            r = oa.rpm_from_sound(x, sr, _num(p, "ref_order", 1.0, 0.01, 200, what), lo, hi)
    except ValueError as exc:
        raise FlowError(msg(f"Métrica × RPM: não foi possível obter a RPM ({exc}). Confira o tacômetro ou a ordem de referência.",
                            f"Metric × RPM: no RPM curve ({exc}). Check the tachometer or the reference order.")) from None
    t_rpm, rpm = np.asarray(r["t"], float), np.asarray(r["rpm"], float)
    if rpm.size < 2:
        raise FlowError(msg("Métrica × RPM: poucos pulsos para uma curva de RPM.", "Metric × RPM: too few pulses for an RPM curve."))
    t = np.asarray(td["t"], float)
    v = np.array([np.nan if a is None else a for a in td["values"]], float)
    rv = np.interp(t, t_rpm, rpm, left=np.nan, right=np.nan)
    ok = np.isfinite(rv) & np.isfinite(v)
    if not ok.any():
        raise FlowError(msg("Métrica × RPM: a curva de RPM não cobre a curva da métrica.", "Metric × RPM: the RPM curve does not cover the metric's curve."))
    centres, step = oa.rpm_bins(rv[ok], _opt_num(p, "rpm_step", 1.0, 100000.0, what))
    k = np.clip(np.round((rv[ok] - centres[0]) / step).astype(int), 0, centres.size - 1)
    unit = metric_unit(res, key, e.calibration_pa is not None)
    db = unit.strip().lower().startswith("db")
    vals = 10 ** (v[ok] / 10) if db else v[ok]
    cnt = np.bincount(k, minlength=centres.size).astype(float)
    s = np.bincount(k, weights=vals, minlength=centres.size)
    with np.errstate(invalid="ignore", divide="ignore"):
        mean = s / cnt
        if db:
            mean = 10 * np.log10(mean)
    mean[cnt == 0] = np.nan
    label = res.get("t_label") or key
    curve = _curve("rpm", f"{label} × RPM", centres, mean, "RPM", label, unit)
    scalars = []
    if np.any(np.isfinite(mean)):
        j = int(np.nanargmax(mean))
        scalars = [_scalar("rpm_of_max", "RPM at max", centres[j], "rpm")]
    if src == "tacho":
        warnings = rpm_warnings(float(np.min(rpm)), float(np.max(rpm)), lo, hi, ppr)
    else:
        info = {"ref_order": _num(p, "ref_order", 1.0, 0.01, 200, what), "rpm_min": lo, "rpm_max": hi, "at_edge": r.get("at_edge"),
                "jumps": r.get("jumps"), "sub": r.get("sub"), "strength_db": float(np.median(r["strength"]))}
        warnings = sound_rpm_warnings(info, float(np.min(rpm)), float(np.max(rpm)))
    return curve, scalars, warnings


RPM_CEILING = 20000.0


def flow_limit_text(text: str) -> str:
    """The limits' advice speaks of the Section bar of Post-Processing; in the flow the way out is a Trim block or the
    "first stretch that fits" option of the Batch (#183)."""
    return (text.replace("(a barra Trecho acima do gráfico)", "(um bloco Recorte no tronco, ou a opção \u201cprimeiro trecho que cabe\u201d do fluxo)")
            .replace("(the Section bar above the chart)", "(a Trim block in the trunk, or the flow's \u201cfirst stretch that fits\u201d option)"))


def rpm_warnings(rmin: Optional[float], rmax: Optional[float], lo: float, hi: float, ppr: int) -> List[str]:
    """A tachometer RPM outside the range the block expects, or above any engine or e-motor (#182): the pulses per
    revolution or the channel are probably wrong. The flow still runs; the answer carries the advice."""
    if rmax is None or rmin is None:
        return []
    if rmax <= max(hi * 1.2, 0) and rmin >= lo * 0.8 and rmax <= RPM_CEILING:
        return []
    k = int(np.ceil(rmax / hi)) if rmax > hi * 1.2 else 1
    hint_pt = f" Com {ppr * k} pulsos por rotação ela ficaria entre {rmin / k:.0f} e {rmax / k:.0f} rpm." if k >= 2 else ""
    hint_en = f" With {ppr * k} pulses per revolution it would be {rmin / k:.0f} to {rmax / k:.0f} rpm." if k >= 2 else ""
    return [RecWarning(msg(f"RPM do tacômetro de {rmin:.0f} a {rmax:.0f} rpm, fora da faixa esperada do bloco ({lo:.0f} a {hi:.0f} rpm). "
                f"Confira os pulsos por rotação ({ppr}) e o canal do tacômetro.{hint_pt}",
                f"Tachometer RPM from {rmin:.0f} to {rmax:.0f} rpm, outside the range the block expects ({lo:.0f} to {hi:.0f} rpm). "
                f"Check the pulses per revolution ({ppr}) and the tachometer channel.{hint_en}"))]


def sound_rpm_warnings(info: Dict[str, Any], rmin: Optional[float], rmax: Optional[float]) -> List[str]:
    """The RPM taken from the sound (the ridge of a reference order) is not to be trusted (#205): the ridge sits on an end of the
    range, is weak, switches order, or has a line at 1/2 or 1/3 of its frequency nearly as strong (the reference may be a
    multiple of the real order, so the RPM reads 2 or 3 times too high). The thresholds are those of the order view's chips.
    As every configuration warning, it leaves the verdict "not evaluated" (#198)."""
    o = float(info.get("ref_order") or 1.0)
    lo, hi = float(info.get("rpm_min") or 0), float(info.get("rpm_max") or 0)
    out: List[str] = []
    edge = float(info.get("at_edge") or 0)
    if edge > 0.1:
        out.append(msg(f"RPM tirada do som: a crista da ordem {o:g} encosta no limite da faixa ({lo:.0f} a {hi:.0f} rpm) em {edge * 100:.0f} % do tempo. "
                       "A ordem de referência ou a faixa de RPM devem estar erradas; use um tacômetro se houver.",
                       f"RPM from the sound: the ridge of order {o:g} sits on an end of the range ({lo:.0f} to {hi:.0f} rpm) {edge * 100:.0f} % of the time. "
                       "The reference order or the RPM range must be wrong; use a tachometer if there is one."))
    s = info.get("strength_db")
    if s is not None and float(s) < 6.0:
        out.append(msg(f"RPM tirada do som: a crista da ordem {o:g} está só {float(s):.1f} dB acima do fundo; a RPM não é confiável. "
                       "Escolha uma ordem mais forte como referência ou use um tacômetro.",
                       f"RPM from the sound: the ridge of order {o:g} is only {float(s):.1f} dB above the floor; the RPM cannot be trusted. "
                       "Choose a stronger order as the reference or use a tachometer."))
    j = int(info.get("jumps") or 0)
    if j > 0:
        out.append(msg(f"RPM tirada do som: a crista mudou de ordem {j} vez(es) (saltos de RPM que um eixo não faz). Estreite a faixa de RPM "
                       "ou use um tacômetro.",
                       f"RPM from the sound: the ridge switched order {j} time(s) (RPM jumps a shaft cannot make). Narrow the RPM range "
                       "or use a tachometer."))
    return out


def sound_rpm_notes(info: Dict[str, Any], rmin: Optional[float], rmax: Optional[float]) -> List[str]:
    """A line at 1/2 or 1/3 of the ridge nearly as strong as it (#205) is only a hint (#222): the same spectrum comes from a wrong
    reference (order 1 given, the ridge is order 2) and from a right one (order 2 given, order 1 present at −6 dB), so it cannot
    decide the verdict. It is shown and exported as a note; the batch check of the RPM (#221) and the coverage of a limit's range
    (#220) are what catch a wrong RPM."""
    o = float(info.get("ref_order") or 1.0)
    out: List[str] = []
    for m, share in sorted((info.get("sub") or {}).items(), key=lambda kv: int(kv[0])):
        m = int(m)
        if float(share) >= 0.5:
            hint_pt = f" Se for, a RPM real fica entre {rmin / m:.0f} e {rmax / m:.0f} rpm." if rmin and rmax else ""
            hint_en = f" If so, the real RPM is {rmin / m:.0f} to {rmax / m:.0f} rpm." if rmin and rmax else ""
            out.append(msg(f"RPM tirada do som: há uma linha forte em 1/{m} da frequência da crista em {float(share) * 100:.0f} % do tempo; "
                           f"a ordem {o:g} informada pode ser a ordem {o * m:g} de fato.{hint_pt} Se a ordem de referência estiver certa, ignore esta nota.",
                           f"RPM from the sound: there is a strong line at 1/{m} of the ridge frequency {float(share) * 100:.0f} % of the time; "
                           f"the order {o:g} given may really be order {o * m:g}.{hint_en} If the reference order is right, ignore this note."))
            break
    return out


# The symbol of each metric's percentile statistics (#181): N5 is a loudness, a level's 5 % exceedance is L5.
_STAT_SYMBOL = {"loudness_zwk": "N", "loudness_ecma": "N", "sharpness_din": "S", "sharpness_aures": "S", "sharpness_bismarck": "S",
                "sharpness_fastl": "S", "roughness_dw": "R", "roughness_ecma": "R", "fluctuation_ecma": "F", "tonality_ecma": "T",
                "tonality_aures": "K", "level_laf": "LAF", "level_las": "LAS"}
# What "global" is for metrics where the word misleads: the ISO 532-1 global is the stationary loudness of the whole record
# (use N5 for sounds that vary), the global of the level meters is LAeq.
_GLOBAL_LABEL = {"loudness_zwk": "Stationary N", "level_laf": "LAeq", "level_las": "LAeq"}


# The sound level meters give "dB": in the flow their unit says the A weighting and the scale (#207).
_A_WEIGHTED = ("level_laf", "level_las")


# The sound level meter reads samples as pascals; uncalibrated, full scale = 1 Pa, so a full-scale sine reads 90.97 dB. In the flow
# such a level is dBFS(A) and must read 0 for that sine, as the spectrum and the order map do (#219): L − 93.98 + 3.01.
DBFS_LEVEL_SHIFT = 20.0 * float(np.log10(1.0 / 20e-6)) - svc.DBFS_SINE_DB


def level_to_dbfs(res: Dict[str, Any]) -> Dict[str, Any]:
    """A copy of a level meter's result with every level moved from dB re 20 µPa (full scale = 1 Pa) to dBFS(A) (#219)."""
    import copy
    out = copy.deepcopy(res)
    sh = lambda v: None if v is None else round(float(v) - DBFS_LEVEL_SHIFT, 2)
    out["global"] = sh(out.get("global"))
    if isinstance(out.get("y_axis"), list):
        out["y_axis"] = [sh(v) for v in out["y_axis"]]
    for k in ("time_data", "interval"):
        if isinstance(out.get(k), dict) and isinstance(out[k].get("values"), list):
            out[k]["values"] = [sh(v) for v in out[k]["values"]]
    if isinstance(out.get("levels"), dict):
        out["levels"] = {k: (sh(v) if isinstance(v, (int, float)) and k not in ("sel_s",) else v) for k, v in out["levels"].items()}
    st = out.get("stats")
    if isinstance(st, dict):
        for k in ("mean", "min", "max", "median"):
            if isinstance(st.get(k), (int, float)):
                st[k] = sh(st[k])
        if isinstance(st.get("exceeded"), dict):
            st["exceeded"] = {k: sh(v) for k, v in st["exceeded"].items()}
    return out


def metric_unit(res: Dict[str, Any], key: str, calibrated: bool) -> str:
    if key in _A_WEIGHTED:
        return weighted_unit("dB SPL" if calibrated else "dBFS", ["A"])
    return res.get("unit") or ""


def _label_unit(label: str) -> str:
    """The unit a server label carries at its end: "Specific Loudness (sone/Bark)" → "sone/Bark", "IPM [dB/Bark HMS]" → "dB/Bark HMS"."""
    m = re.search(r"[(\[]([^()\[\]]+)[)\]]\s*$", label or "")
    return m.group(1).strip() if m else ""


def _metric_curves(res: Dict[str, Any], key: str, unit: str = "") -> List[Dict[str, Any]]:
    curves = []
    td = res.get("time_data")
    unit = unit or res.get("unit") or ""
    if td and td.get("t"):
        curves.append(_curve("time", res.get("t_label") or key, td["t"], td["values"], "Time (s)", res.get("t_label") or key, unit))
    pt = res.get("plot_type")
    xa, ya = res.get("x_axis"), res.get("y_axis")
    if xa and ya and len(xa) == len(ya) and pt in ("line", "bar", "bar_or_line", "stem") and not isinstance(ya[0], list):
        y_unit = unit if key in _A_WEIGHTED else (res.get("y_unit") or _label_unit(res.get("y_label") or ""))
        curves.append(_curve("specific", res.get("y_label") or key, xa, ya, res.get("x_label") or "", res.get("y_label") or "",
                             y_unit, res.get("x_scale") or "linear", kind="stem" if pt == "stem" else "line",
                             delta="none" if pt == "stem" else "diff"))
    return curves


def run(entry: AudioEntry, steps: List[Dict[str, Any]], analysis: Dict[str, Any], channel: int = 0,
        tacho_channel: Optional[int] = None, t0: Optional[float] = None, t1: Optional[float] = None,
        field_type: str = "free", precision: str = "exact", cancelled: Optional[Callable[[], bool]] = None,
        job: str = "") -> Dict[str, Any]:
    """The chain and one analysis on one file. Holds the compute slot like the views and metrics."""
    kind = analysis.get("type")
    if kind not in ANALYSIS_TYPES:
        raise FlowError(msg(f"Análise desconhecida: {kind!r}. Atualize a página.", f"Unknown analysis: {kind!r}. Reload the page."))
    p = analysis.get("params") or {}
    started = time.monotonic()
    need_tacho = analysis_needs_tacho(analysis) or any(step_needs_tacho(s) for s in steps)
    sec_dur = (svc._section(entry, t0, t1, as_float64=False).entry.duration_s)
    if kind == "metric":
        svc.check_metric_not_removed(str(p.get("key", "")))
    warnings: List[str] = []
    if need_tacho and tacho_channel is not None and tacho_channel == channel:
        warnings.append(RecWarning(msg("O canal analisado é o do tacômetro: os níveis e as métricas são do sinal de pulsos, não do som. "
                            "Escolha outro canal para este arquivo no Pós-processamento.",
                            "The analysed channel is the tachometer channel: levels and metrics are those of the pulse train, "
                            "not of the sound. Choose another channel for this file in Post-Processing.")))
    with limits.heavy_slot(cancelled, job, "flow"):
        if steps:
            limits.check_budget("flow_steps", sec_dur, entry.sample_rate, audio_ram_mb())
        sig, w_sig = signal_check(entry, channel, t0, t1)
        warnings += w_sig
        x, tacho, done, cached = process(entry, steps, channel, tacho_channel if need_tacho else None, t0, t1, warnings)
        e = _transient(entry, x, tacho)
        extra: Dict[str, Any] = {}
        if kind == "spectrum":
            curves, scalars, extra = _analyse_spectrum(e, p)
        elif kind == "octave":
            curves, scalars, extra = _analyse_octave(e, p)
        elif kind == "envelope":
            curves, scalars, extra = _analyse_envelope(e, p)
        elif kind == "orders":
            curves, scalars, extra = _analyse_orders(e, p, tacho is not None)
    if kind == "metric":
        key = str(p.get("key", ""))
        if key not in METRIC_KEYS:
            raise FlowError(msg(f"Métrica desconhecida: {key!r}.", f"Unknown metric: {key!r}."))
        res = svc.compute_metric(e, key, field_type=field_type, precision=precision, cancelled=cancelled, job=job)
        if res.get("error"):
            raise FlowError(str(res["error"]))
        if key in _A_WEIGHTED and entry.calibration_pa is None:
            res = level_to_dbfs(res)
        unit = metric_unit(res, key, entry.calibration_pa is not None)
        curves = _metric_curves(res, key, unit)
        st = res.get("stats")
        scalars = [_scalar("global", _GLOBAL_LABEL.get(key, "Global"), res.get("global"), unit)]
        if st:
            sym = _STAT_SYMBOL.get(key, "X")
            scalars += [_scalar("n5", f"{sym}5", st["exceeded"]["5"], unit), _scalar("max", f"{sym}max", st["max"], unit)]
        if p.get("x_rpm"):
            c_rpm, s_rpm, w_rpm = _metric_by_rpm(res, e, tacho, p, key)
            curves.insert(0, c_rpm)
            scalars += s_rpm
            warnings += w_rpm
        want = p.get("statistic")
        if want:
            v, used = pick_statistic(res, want)
            extra["statistic"] = used
            extra["value"] = v
        extra["metric"] = key
    weights = chain_weights(steps)
    # a sound level meter after an A block weights twice: its unit says so, dB(A+A) (#229; the browser warns before the run)
    if weights and (kind in ("spectrum", "orders", "octave") or (kind == "metric" and extra.get("metric") in _A_WEIGHTED)):
        for c in curves:
            c["unit"] = weighted_unit(c["unit"], weights)
        for s in scalars:
            s["unit"] = weighted_unit(s["unit"], weights)
        for m in extra.get("maps", []):
            m["unit"] = weighted_unit(m["unit"], weights)
    warnings += extra.pop("warnings", [])
    notes = extra.pop("notes", [])
    maps = extra.pop("maps", [])
    return {"maps": maps,"audio_id": entry.audio_id, "name": entry.name, "analysis": kind, "fs": entry.sample_rate,
            "duration_s": round(len(x) / entry.sample_rate, 4), "calibrated": entry.calibration_pa is not None,
            "steps": done, "cached_chain": cached, "curves": curves, "scalars": scalars, "info": extra, "warnings": warnings, "notes": notes, "signal": sig,
            "recording_warnings": [str(w) for w in warnings if isinstance(w, RecWarning)],
            "elapsed_s": round(time.monotonic() - started, 3)}
