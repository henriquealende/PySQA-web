"""System Analysis: loading measured channels, frequency response functions (FRF) and modal estimates.

Everything here is plain numpy/scipy so it can be tested without a server. Conventions:

* Cross spectrum Sxy = E[conj(X) Y], with X the excitation (input) and Y the response (output).
* H1 = Sxy / Sxx   (noise on the response)
  H2 = Syy / Syx   (noise on the excitation; Syx = conj(Sxy))
  Hv = total least squares, from the larger eigenvector of [[Sxx, Syx], [Sxy, Syy]], with the output scaled
       by the square root of the ratio of the mean powers so that the units of the two channels do not matter
* Coherence = |Sxy|^2 / (Sxx Syy).
* The DC bin is dropped from every result (it cannot be drawn on a log axis, and converting between
  acceleration, velocity and displacement divides by jw).
"""
from __future__ import annotations

import contextvars
import io
import os
import re
import tempfile
import threading
import time
from collections import OrderedDict
from contextlib import contextmanager
import dataclasses
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional, Tuple

import numpy as np
from scipy import signal as sps
from scipy.optimize import least_squares

from utils import limits
from utils.lang import msg


class FrfError(ValueError):
    """Something the user can fix (bad file, missing channel, impossible setting). HTTP 400."""


# ── Channels ──────────────────────────────────────────────────────────────────

@dataclass
class Channel:
    id: str
    name: str
    file: str
    kind: str                                   # "time" | "frf"
    data: np.ndarray                            # time: real samples; frf: complex values
    fs: float = 0.0                             # time: sample rate (Hz)
    freqs: Optional[np.ndarray] = None          # frf: frequency axis (Hz)
    unit: str = ""
    node: str = ""                              # UFF: the response point "node:dir" (dataset 58), for the modal export
    ref: str = ""                               # UFF FRF: the reference (excitation) point "node:dir"
    quantity: str = ""                          # UFF: displacement / velocity / acceleration (ordinate data type, #241)
    source: str = ""                            # fingerprint of the loaded file (utils/example_content.py, #382)

    @property
    def n(self) -> int:
        return int(len(self.data))

    @property
    def nbytes(self) -> int:
        return int(self.data.nbytes + (self.freqs.nbytes if self.freqs is not None else 0))

    def meta(self) -> Dict[str, Any]:
        out: Dict[str, Any] = {"id": self.id, "name": self.name, "file": self.file, "kind": self.kind,
                               "n": self.n, "unit": self.unit}
        if self.kind == "time":
            out.update(fs=self.fs, duration_s=round(self.n / self.fs, 4))
        else:
            out.update(f_min=float(self.freqs[0]), f_max=float(self.freqs[-1]))
        if self.node:
            out["node"] = self.node
        if self.ref:
            out["ref"] = self.ref
        if self.quantity:
            out["quantity"] = self.quantity
        return out


# ── Per-session store (in memory, small, forgotten when idle) ─────────────────

_LOCK = threading.Lock()
_STORE: Dict[str, Dict[str, Channel]] = {}
_TOUCHED: Dict[str, float] = {}
_MAX_SESSIONS = 40


def _max_bytes() -> float:
    hosted = limits.MEMORY_LIMIT_MB is not None
    return (50.0 * limits._SCALE if hosted else 600.0) * 1024 * 1024


def _purge_idle(now: float) -> None:
    idle = (limits.SESSION_IDLE_MIN or 30) * 60.0
    for sid in [s for s, t in _TOUCHED.items() if now - t > idle]:
        _STORE.pop(sid, None)
        _TOUCHED.pop(sid, None)
    while len(_STORE) > _MAX_SESSIONS:
        oldest = min(_TOUCHED, key=_TOUCHED.get)
        _STORE.pop(oldest, None)
        _TOUCHED.pop(oldest, None)


def store_channels(session_id: str, channels: List[Channel]) -> None:
    with _LOCK:
        now = time.time()
        _purge_idle(now)
        bucket = _STORE.setdefault(session_id, {})
        total = sum(c.nbytes for c in bucket.values()) + sum(c.nbytes for c in channels)
        if total > _max_bytes():
            raise limits.ResourceLimitError(
                f"These measurements need about {total / 1e6:.0f} MB and this server keeps at most "
                f"{_max_bytes() / 1e6:.0f} MB per session. Remove some files or use shorter records.")
        for c in channels:
            bucket[c.id] = c
        _TOUCHED[session_id] = now


# A check made on every channel as a calculation reads it (#382): what is checked is exactly what is computed, also when a
# file is loaded again under the same id while the request waits for the compute slot
_read_check: contextvars.ContextVar[Optional[Callable[[Channel], None]]] = contextvars.ContextVar("frf_read_check", default=None)


@contextmanager
def reading(check: Callable[[Channel], None]):
    token = _read_check.set(check)
    try:
        yield
    finally:
        _read_check.reset(token)


def stored_channels(session_id: str, channel_ids: List[str]) -> List[Channel]:
    """The channels of these ids that the session holds."""
    with _LOCK:
        bucket = _STORE.get(session_id, {})
        return [bucket[c] for c in channel_ids if c in bucket]


def get_channel(session_id: str, channel_id: str) -> Channel:
    with _LOCK:
        ch = _STORE.get(session_id, {}).get(channel_id)
        if ch is not None:
            _TOUCHED[session_id] = time.time()
    if ch is None:
        raise KeyError(channel_id)
    check = _read_check.get()
    if check is not None:
        check(ch)
    return ch


def remove_file(session_id: str, file_id: str) -> None:
    with _LOCK:
        bucket = _STORE.get(session_id, {})
        for cid in [c for c in bucket if c.startswith(file_id + "_")]:
            del bucket[cid]


# ── Reading files ─────────────────────────────────────────────────────────────

def _clean_name(name: str) -> str:
    return os.path.basename(name or "file")


def read_wav(file_id: str, filename: str, raw: bytes) -> List[Channel]:
    import soundfile as sf
    try:
        data, fs = sf.read(io.BytesIO(raw), dtype="float64", always_2d=True)
    except Exception as exc:
        raise FrfError(msg(f"{filename}: não é um arquivo WAV legível ({exc}).", f"{filename}: not a readable WAV file ({exc})."))
    base = os.path.splitext(_clean_name(filename))[0]
    out = []
    for k in range(data.shape[1]):
        label = base if data.shape[1] == 1 else f"{base} · ch{k + 1}"
        out.append(Channel(f"{file_id}_{k}", label, _clean_name(filename), "time", np.ascontiguousarray(data[:, k]), fs=float(fs)))
    return out


# Rates of the usual acquisition hardware: a rate read from rounded times goes to the one within its uncertainty
_STANDARD_RATES = (1000, 1024, 2000, 2048, 2560, 4000, 4096, 5000, 5120, 6400, 8000, 8192, 10000, 10240, 11025, 12800, 16000, 16384, 20000, 20480,
                   22050, 24000, 25600, 32000, 32768, 40000, 40960, 44100, 48000, 50000, 51200, 64000, 65536, 96000, 100000, 102400, 192000, 204800)


def _rounded_even_rate(t: np.ndarray) -> Optional[float]:
    """Sample rate of evenly spaced times written with few digits, or None when the times are really uneven (#143).

    Acquisition software exports the time rounded (5120 Hz with 6 decimals: steps of 195 and 196 us). Reading the rate from one
    step and interpolating on that grid filtered the signal (-1.1 dB at 1 kHz, -4.6 dB at 2 kHz). The rate is the slope of the line through
    all the times; every time must sit within the rounding of the file (decimals, or significant digits) from that line.
    """
    n = t.size
    if n < 4 or not np.all(np.isfinite(t)) or t[-1] <= t[0]:
        return None
    k = np.arange(n) - (n - 1) / 2.0
    slope = float(np.dot(k, t - t.mean()) / np.dot(k, k))
    if slope <= 0:
        return None
    dev = np.abs(t - t.mean() - slope * k)
    eps = 8 * np.spacing(np.max(np.abs(t)))
    worst = float(dev.max())
    if worst > eps + 1e-6 * slope:                                   # not exact: is it the rounding of the file?
        quantum = None
        for d in range(1, 13):
            if np.all(np.abs(t - np.round(t, d)) <= eps):
                quantum = np.full(n, 10.0 ** -d)
                break
        mag = np.floor(np.log10(np.maximum(np.abs(t), 1e-12)))
        for s in range(4, 13):                                       # "%.6g": the step of the last digit grows with the time
            if quantum is not None and s > 9:
                break
            q = 10.0 ** (mag - s + 1)
            if np.all(np.abs(t - np.round(t / q) * q) <= eps):
                quantum = q if quantum is None else np.maximum(q, quantum)
                break
        if quantum is None or t[-1] - t[0] < 10 * quantum.max():
            return None
        if np.any(dev > 0.6 * quantum + 0.15 * quantum.max() + eps):
            return None
    fs = 1.0 / slope
    tol = fs * (2 * worst / (t[-1] - t[0]) + 1e-9)
    near = min(_STANDARD_RATES, key=lambda r: abs(r - fs))
    if abs(near - fs) <= tol:
        return float(near)
    return float(round(fs)) if tol < 0.25 and abs(fs - round(fs)) <= tol and round(fs) > 0 else fs


def read_csv(file_id: str, filename: str, raw: bytes, fs_hint: Optional[float]) -> List[Channel]:
    text = raw.decode("utf-8-sig", errors="replace")
    lines = [ln for ln in text.splitlines() if ln.strip() and not ln.lstrip().startswith("#")]
    if len(lines) < 4:
        raise FrfError(msg(f"{filename}: a tabela é curta demais. Exporte o registro inteiro, uma amostra por linha.",
                           f"{filename}: the table is too short. Export the whole record, one sample per line."))
    sep = ";" if lines[0].count(";") >= lines[0].count(",") and ";" in lines[0] else ("\t" if "\t" in lines[0] else ",")
    rows = [[c.strip() for c in ln.split(sep)] for ln in lines]

    def numeric(r: List[str]) -> bool:
        try:
            [float(c.replace(",", ".") if sep != "," else c) for c in r if c != ""]
            return True
        except ValueError:
            return False

    header: Optional[List[str]] = None
    if not numeric(rows[0]):
        header, rows = rows[0], rows[1:]
    try:
        arr = np.array([[float(c.replace(",", ".") if sep != "," else c) if c != "" else np.nan for c in r] for r in rows], dtype=float)
    except ValueError:
        raise FrfError(msg(f"{filename}: a tabela tem texto onde deveria haver números. Deixe nomes só na primeira linha e use ponto ou vírgula decimal de forma igual em todo o arquivo.",
                           f"{filename}: the table has text where numbers are expected. Keep names on the first line only and use the same decimal mark in the whole file."))
    if arr.ndim != 2 or arr.shape[1] < 1:
        raise FrfError(msg(f"{filename}: nenhuma coluna numérica encontrada. Separe as colunas com vírgula, ponto e vírgula ou tabulação.",
                           f"{filename}: no numeric columns found. Separate the columns with commas, semicolons or tabs."))
    names = header if header and len(header) == arr.shape[1] else [f"col{k + 1}" for k in range(arr.shape[1])]
    col0 = arr[:, 0]
    dt = np.diff(col0)
    monotonic = arr.shape[1] >= 2 and np.all(np.isfinite(col0)) and np.all(dt >= 0)
    even = _rounded_even_rate(col0) if monotonic else None           # equal neighbours too: a rounding coarser than the step
    if monotonic and (even or np.all(dt > 0)):
        step = float(np.median(dt))
        if even:
            fs = even
        elif np.max(np.abs(dt - step)) <= 1e-3 * step:
            fs = 1.0 / step
        else:                                                        # uneven times: put them on an even grid
            grid = np.arange(col0[0], col0[-1], step)
            arr = np.column_stack([grid] + [np.interp(grid, col0, arr[:, k]) for k in range(1, arr.shape[1])])
            fs = 1.0 / step
        cols = range(1, arr.shape[1])
    else:
        if not fs_hint:
            raise FrfError(msg(f"{filename}: não há coluna de tempo, então a taxa de amostragem é necessária. Digite-a em 'Taxa de amostragem do CSV'.",
                               f"{filename}: no time column found, so the sample rate is needed. Type it in 'CSV sample rate'."))
        fs = float(fs_hint)
        cols = range(arr.shape[1])
    out = []
    for k in cols:
        v = arr[:, k]
        if not np.all(np.isfinite(v)):
            v = np.nan_to_num(v)
        out.append(Channel(f"{file_id}_{len(out)}", f"{os.path.splitext(_clean_name(filename))[0]} · {names[k]}",
                           _clean_name(filename), "time", np.ascontiguousarray(v), fs=float(fs)))
    return out


# UFF 58 function types (the names the left-out ones are reported with)
_UFF_FUNC_NAMES = {2: ("autoespectro", "auto spectrum"), 3: ("espectro cruzado", "cross spectrum"), 5: ("transmissibilidade", "transmissibility"),
                   6: ("coerência", "coherence"), 9: ("densidade espectral de potência (PSD)", "power spectral density (PSD)"),
                   12: ("espectro", "spectrum")}


def _uff_label(label: str, raw: bytes) -> str:
    """A header label with the non-ASCII characters pyuff could not decode (U+FFFD) read again from the file's own bytes: UFF writers
    put units like m/s² in Windows-1252 / Latin-1 (#172)."""
    if "\ufffd" not in label:
        return label
    parts = [re.escape(s.encode("ascii", "ignore")) for s in label.split("\ufffd")]
    m = re.search(b"([\x80-\xff])".join(parts), raw)
    if not m:
        return label.replace("\ufffd", "?")
    out = label.split("\ufffd")[0]
    for k, s in enumerate(label.split("\ufffd")[1:]):
        out += m.group(k + 1).decode("cp1252", errors="replace") + s
    return out


_UFF_QUANTITY = {8: "displacement", 11: "velocity", 12: "acceleration"}     # ordinate_spec_data_type of dataset 58
_UNIT_NUM = {"g": (9.80665, "m/s²"), "m/s2": (1.0, "m/s²"), "m/s^2": (1.0, "m/s²"), "m/s²": (1.0, "m/s²"), "m/s**2": (1.0, "m/s²"),
             "mm/s2": (1e-3, "m/s²"), "mm/s^2": (1e-3, "m/s²"), "mm/s²": (1e-3, "m/s²"), "in/s2": (0.0254, "m/s²"),
             "in/s^2": (0.0254, "m/s²"), "m/s": (1.0, "m/s"), "mm/s": (1e-3, "m/s"), "in/s": (0.0254, "m/s"),
             "m": (1.0, "m"), "mm": (1e-3, "m"), "um": (1e-6, "m"), "µm": (1e-6, "m"), "in": (0.0254, "m")}
_UNIT_DEN = {"n": (1.0, "N"), "kn": (1e3, "N"), "lbf": (4.4482216, "N"), "lb": (4.4482216, "N")}


def si_unit(label: str) -> Tuple[float, str]:
    """Scale to SI and the SI label of a response unit, alone or over a force ('g', 'g/N', 'in/s/lbf', 'm/s^2/N'); (1, label)
    when unknown. A UFF accelerance in g/N was exported as m/s²/N with the same numbers (#241)."""
    s = label.strip().replace(" ", "")
    if not s:
        return 1.0, label
    low = s.lower()
    for den, (dk, dl) in _UNIT_DEN.items():
        if low.endswith("/" + den):
            num = s[: -len(den) - 1]
            if num.lower() in _UNIT_NUM:
                nk, nl = _UNIT_NUM[num.lower()]
                return nk / dk, f"{nl}/{dl}"
    if low in _UNIT_NUM:
        nk, nl = _UNIT_NUM[low]
        return nk, nl
    return 1.0, label


def read_uff(file_id: str, filename: str, raw: bytes, notes: Optional[List[str]] = None) -> List[Channel]:
    """Time records (function types 0 and 1) and FRFs (type 4) of the dataset-58 sets of a UFF file. Other function types (spectra,
    PSD, coherence...) are left out and named in *notes*."""
    try:
        import pyuff
    except ImportError:
        raise FrfError(msg("Para ler arquivos UFF é preciso o pacote 'pyuff', que não está instalado neste servidor.",
                           "Reading UFF files needs the 'pyuff' package, which is not installed on this server."))
    fd, path = tempfile.mkstemp(suffix=".uff")
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(raw)
        try:
            sets = pyuff.UFF(path).read_sets()
        except Exception as exc:
            raise FrfError(msg(f"{filename}: não é um arquivo UFF legível ({exc}).", f"{filename}: not a readable UFF file ({exc})."))
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
    if isinstance(sets, dict):
        sets = [sets]
    base = os.path.splitext(_clean_name(filename))[0]
    out: List[Channel] = []
    left_out: Dict[str, int] = {}
    converted: Dict[str, float] = {}
    for s in sets or []:
        if not isinstance(s, dict) or s.get("type") != 58:
            continue
        ftype = int(s.get("func_type", 0))
        if ftype not in (0, 1, 4):
            # A spectrum, PSD or coherence is not a time record nor an FRF: reading it as an FRF would feed the modal analysis
            # with the wrong quantity (#172)
            nm = _UFF_FUNC_NAMES.get(ftype, (f"função tipo {ftype}", f"function type {ftype}"))
            key = msg(f"{nm[0]} (tipo {ftype})", f"{nm[1]} (type {ftype})")
            left_out[key] = left_out.get(key, 0) + 1
            continue
        y = np.asarray(s.get("data"))
        if y.size < 4:
            continue
        if s.get("abscissa_spacing", 1) == 0 and s.get("x") is not None:
            x = np.asarray(s["x"], dtype=float)
        else:
            x = float(s.get("abscissa_min", 0.0)) + float(s["abscissa_inc"]) * np.arange(len(y))
        if x.size != y.size:
            continue
        label = _uff_label((str(s.get("id1") or "").strip() or f"{s.get('rsp_node', '')}:{s.get('rsp_dir', '')}").strip(": "), raw)
        ref = f" ← {s.get('ref_node')}:{s.get('ref_dir')}" if ftype == 4 and s.get("ref_node") else ""
        name = f"{base} · {label or len(out) + 1}{ref}"
        unit = _uff_label(str(s.get("ordinate_axis_units_lab") or s.get("ord_axis_units_lab") or "").strip(), raw)
        unit = "" if unit.upper() == "NONE" else unit
        k_si, si = si_unit(unit)
        if k_si != 1.0:
            y = y * k_si
            converted[f"{unit} → {si}"] = k_si
            unit = si                                                # an SI label stays as the file wrote it
        quantity = _UFF_QUANTITY.get(int(s.get("ordinate_spec_data_type") or 0), "")
        node = f"{s.get('rsp_node')}:{s.get('rsp_dir')}" if s.get("rsp_node") is not None else ""
        refpt = f"{s.get('ref_node')}:{s.get('ref_dir')}" if ftype == 4 and s.get("ref_node") is not None else ""
        if ftype == 4:
            if not np.all(np.diff(x) > 0):
                # Lines out of order: sort them with their values and keep one value per frequency (#172: the frequencies
                # used to be sorted alone, pairing each value with another line)
                order = np.argsort(x, kind="stable")
                x, y = x[order], y[order]
                keep = np.concatenate([[True], np.diff(x) > 0])
                x, y = x[keep], y[keep]
                if x.size < 4:
                    continue
            out.append(Channel(f"{file_id}_{len(out)}", name, _clean_name(filename), "frf",
                               np.ascontiguousarray(y.astype(complex)), freqs=x.astype(float), unit=unit, node=node, ref=refpt,
                               quantity=quantity))
        else:
            step = float(np.median(np.diff(x))) if len(x) > 1 else 0.0
            if step <= 0:
                continue
            even = _rounded_even_rate(np.asarray(x, dtype=float))
            if not even and np.max(np.abs(np.diff(x) - step)) > 1e-3 * step:
                grid = np.arange(x[0], x[-1], step)
                y = np.interp(grid, x, y.real)
            fs_uff = even or 1.0 / step
            # The UFF header keeps the time step with 6 significant digits (E13.5), so 1/1024 s reads as 1024.0005 Hz and 65536 Hz as
            # 65535.7 Hz: a rate within that precision of a whole number is that number (#170)
            if abs(fs_uff - round(fs_uff)) <= 5e-6 * fs_uff:
                fs_uff = float(round(fs_uff))
            out.append(Channel(f"{file_id}_{len(out)}", name, _clean_name(filename), "time",
                               np.ascontiguousarray(np.asarray(y.real if np.iscomplexobj(y) else y, dtype=float)), fs=fs_uff, unit=unit,
                               node=node, quantity=quantity))
    skipped = ", ".join(f"{n}× {k}" if n > 1 else k for k, n in left_out.items())
    if not out:
        extra = msg(f" Ele tem: {skipped}.", f" It has: {skipped}.") if skipped else ""
        raise FrfError(msg(f"{filename}: este arquivo UFF não tem registros no tempo (dataset 58, tipo 1) nem FRFs (tipo 4).{extra} "
                           "Exporte do software de medição os registros no tempo ou as FRFs.",
                           f"{filename}: no time records (dataset 58, type 1) or FRFs (type 4) were found in this UFF file.{extra} "
                           "Export the time records or the FRFs from the measurement software."))
    if skipped and notes is not None:
        notes.append(msg(f"Ficaram de fora {skipped}: a Análise de Sistemas lê registros no tempo e FRFs.",
                         f"Left out {skipped}: System Analysis reads time records and FRFs."))
    if converted and notes is not None:
        conv = ", ".join(f"{k} (× {v:g})" for k, v in converted.items())
        notes.append(msg(f"Unidades convertidas para o SI: {conv}.", f"Units converted to SI: {conv}."))
    return out


def read_any(file_id: str, filename: str, raw: bytes, fs_hint: Optional[float] = None, notes: Optional[List[str]] = None) -> List[Channel]:
    low = filename.lower()
    if low.endswith(".wav"):
        return read_wav(file_id, filename, raw)
    if low.endswith((".uff", ".unv", ".uf")):
        return read_uff(file_id, filename, raw, notes)
    if low.endswith((".csv", ".txt", ".dat", ".tsv")):
        return read_csv(file_id, filename, raw, fs_hint)
    raise FrfError(msg(f"{filename}: tipo de arquivo não suportado. Use .uff/.unv, .wav ou .csv.", f"{filename}: unsupported file type. Use .uff/.unv, .wav or .csv."))


# ── Spectra and estimators ────────────────────────────────────────────────────

_WINDOWS = {"hann": "hann", "hanning": "hann", "hamming": "hamming", "blackman": "blackman", "flattop": "flattop",
            "rectangular": "boxcar", "boxcar": "boxcar", "bartlett": "bartlett"}


def _welch_spectra(x: np.ndarray, y: np.ndarray, fs: float, nperseg: int, overlap_pct: float,
                   window: str, detrend: str) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, int]:
    win = _WINDOWS.get(window.lower(), "hann")
    noverlap = int(nperseg * min(max(overlap_pct, 0.0), 95.0) / 100.0)
    det = detrend if detrend in ("constant", "linear") else False
    kw = dict(fs=fs, window=win, nperseg=nperseg, noverlap=noverlap, detrend=det, scaling="spectrum")
    f, Sxx = sps.welch(x, **kw)
    _, Syy = sps.welch(y, **kw)
    _, Sxy = sps.csd(x, y, **kw)          # conj(X) Y
    step = nperseg - noverlap
    navg = 1 + max(0, (len(x) - nperseg) // step)
    return f, Sxx, Syy, Sxy, navg


CLIP_RUN = 5   # this many samples at exactly the channel's extreme value: a flat top, the sensor or the input clipped (#240)


def clipping_note(name: str, x: np.ndarray) -> Optional[str]:
    """Warning when a time channel looks clipped: at least CLIP_RUN samples sit at exactly its largest magnitude (a random
    or decaying signal reaches it once). An overloaded accelerometer or input stage lost a mode in the ground-truth suite
    without a word."""
    if len(x) < 64:
        return None
    a = np.abs(np.asarray(x, dtype=float) - float(np.median(x)))
    top = float(a.max())
    if top <= 0:
        return None
    n = int(np.count_nonzero(a >= top * (1 - 1e-6)))
    if n < CLIP_RUN:
        return None
    return msg(f"'{name}' parece saturado (clipping): {n} amostras no valor máximo. As FRFs com este canal não valem; "
               "diminua o ganho ou use um sensor de faixa maior e repita a medição.",
               f"'{name}' looks clipped (overload): {n} samples at the maximum value. FRFs with this channel are not valid; "
               "lower the gain or use a sensor with a larger range and measure again.")


def find_hits(x: np.ndarray, nperseg: int, thresh_pct: float) -> List[int]:
    """Sample numbers where the excitation first crosses the threshold, at least one block apart."""
    xa = np.abs(x - np.median(x))
    peak = float(xa.max()) if len(xa) else 0.0
    if peak <= 0:
        return []
    above = xa >= peak * thresh_pct / 100.0
    idx = np.flatnonzero(above & ~np.concatenate(([False], above[:-1])))
    hits: List[int] = []
    last = -10 ** 12
    for i in idx:
        if i - last >= nperseg:
            hits.append(int(i))
            last = int(i)
    return hits


SECOND_PULSE = 0.10   # a second force excursion above this share of the hit's peak, inside its block, spoils the hit (#240)
BOUNCE_S = 0.05       # a second pulse this soon after the first is the hammer bouncing; a later one crossing the trigger, another hit


def screen_hits(x: np.ndarray, hits: List[int], pre: int, nperseg: int, fs: float, thresh_pct: float,
                force_s: Optional[float] = None, inside: Optional[List[int]] = None) -> Tuple[List[int], List[int], List[int]]:
    """Splits the hits into good ones, double hits (a second pulse above 10 % of the first within 50 ms, or a smaller one under
    the trigger: the hammer bounced) and blocks holding another impact (a later pulse that crosses the trigger: find_hits
    skipped it, and the block was averaged with two excitations in it). The main pulse ends where the force first falls under
    10 % of its peak after the peak. A second pulse that ends inside the force window (force_s after the trigger), with
    nothing after it, is part of the excitation the window keeps: the hit is good (#257: a bounce 4 ms after the first
    pulse gave exact FRFs while every hit was called spoiled); such hits are listed in `inside`."""
    xa = np.abs(x - np.median(x))
    trig = float(xa.max()) * thresh_pct / 100.0
    good, double, other = [], [], []
    for h in hits:
        seg = xa[h - pre:h - pre + nperseg]
        k0 = pre
        span = seg[k0:k0 + max(4, int(0.02 * fs))]                  # the peak of this hit: within 20 ms of the trigger
        kp = k0 + int(np.argmax(span))
        peak = float(seg[kp])
        below = np.flatnonzero(seg[kp:] < SECOND_PULSE * peak)
        end = kp + (int(below[0]) if len(below) else len(seg) - kp)
        rest = seg[end:]
        if not len(rest) or float(rest.max()) < SECOND_PULSE * peak:
            good.append(h)
            continue
        if force_s is not None:
            wend = k0 + int(round(force_s * fs))
            second = end + int(np.argmax(rest))
            if second + (end - kp) <= wend and (wend >= len(seg) or float(seg[wend:].max()) < SECOND_PULSE * peak):
                good.append(h)
                if inside is not None:
                    inside.append(h)
                continue
        if (end + int(np.argmax(rest)) - kp) / fs < BOUNCE_S or float(rest.max()) < trig:
            double.append(h)
        else:
            other.append(h)
    return good, double, other


def _impact_spectra(x: np.ndarray, y: np.ndarray, fs: float, nperseg: int, thresh_pct: float, pre_pct: float,
                    force_ms: float, exp_end_pct: float, info: Optional[Dict[str, Any]] = None
                    ) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, int, float]:
    pre = max(1, int(round(nperseg * pre_pct / 100.0)))
    hits = [h for h in find_hits(x, nperseg, thresh_pct) if h - pre >= 0 and h - pre + nperseg <= len(x)]
    if hits:
        inside: List[int] = []
        good, double, other = screen_hits(x, hits, pre, nperseg, fs, thresh_pct, force_ms * 1e-3, inside)
        if info is not None:
            info.update(double=len(double), other=len(other), all_bad=not good, inside=len(inside))
        hits = good or hits                                       # every hit spoiled: averaged anyway, and said loudly
    if not hits:
        raise FrfError(msg("Nenhum impacto foi encontrado. Diminua o 'Nível de disparo', confira o canal de excitação ou use "
                           "a média 'Aleatório / contínuo'.",
                           "No impact was found. Lower 'Trigger level', check the excitation channel, or use "
                           "'Random / continuous' averaging."))
    t = np.arange(nperseg) / fs
    t_hit = pre / fs
    wf = (t <= t_hit + force_ms * 1e-3).astype(float)                          # force window: the pulse only
    after = max(nperseg / fs - t_hit, 1e-9)
    k = -np.log(max(exp_end_pct, 1e-3) / 100.0) / after                       # decay of the exponential window (1/s)
    wr = np.where(t <= t_hit, 1.0, np.exp(-k * (t - t_hit)))
    Sxx = Syy = 0.0
    Sxy = 0.0
    ends = []
    ring = []
    for h in hits:
        xb = x[h - pre:h - pre + nperseg]
        yb = y[h - pre:h - pre + nperseg]
        x0 = xb - np.mean(xb[: max(2, pre // 2)])
        ends.append(pulse_end(x0, pre))
        if pre >= 8:
            # the response before the trigger, against its peak after it: still ringing from the hit before (#257)
            y0 = yb - np.median(yb)
            ring.append(float(np.sqrt(np.mean(y0[:pre] ** 2))) / max(float(np.max(np.abs(y0[pre:]))), 1e-300))
        xb = x0 * wf
        yb = (yb - np.mean(yb[: max(2, pre // 2)])) * wr
        X, Y = np.fft.rfft(xb), np.fft.rfft(yb)
        Sxx = Sxx + np.abs(X) ** 2
        Syy = Syy + np.abs(Y) ** 2
        Sxy = Sxy + np.conj(X) * Y
    f = np.fft.rfftfreq(nperseg, 1.0 / fs)
    n = len(hits)
    if info is not None and ring:
        info["ring"] = max(info.get("ring", 0.0), float(np.median(ring)))
    if info is not None and n:
        # where the force spectrum falls 10 and 20 dB under its level at the lowest lines (#257): above that the hammer
        # hardly excites the structure (a 12 ms tip: -32 dB at 230 Hz, and the whole band lost even the modes at 40 and 110 Hz)
        Fx = Sxx / n
        m = max(3, len(Fx) // 50)
        ref = float(np.median(Fx[1:1 + m]))
        if ref > 0:
            lv = 10 * np.log10(np.maximum(Fx, 1e-300) / ref)
            for key, db in (("force_10", -10.0), ("force_20", -20.0)):
                under = np.flatnonzero(lv[1:] < db)
                if len(under):
                    fq = float(np.fft.rfftfreq(nperseg, 1.0 / fs)[1 + under[0]])
                    info[key] = min(info.get(key, fq), fq)
    if info is not None and ends:
        # the pulse, from the trigger: a window that ends before it cuts the force and spoils the FRF (#249)
        info["pulse_ms"] = max(info.get("pulse_ms", 0.0), float(np.median(ends)) / fs * 1000.0 - t_hit * 1000.0)
    return f, Sxx / n, Syy / n, Sxy / n, n, float(k)


RING_SHARE = 0.03      # a response whose RMS before the trigger is this share of its peak still rings from the hit before
PULSE_END_PCT = 5.0   # the force pulse ends where it falls under this share of its peak (#249)


def pulse_end(xb: np.ndarray, pre: int) -> int:
    """Sample where the force pulse of a block ends: the first sample after its peak (sought from the trigger on, within
    the block's first quarter) under PULSE_END_PCT % of the peak."""
    a = np.abs(xb)
    seg = a[pre: max(pre + 2, pre + len(a) // 4)]
    if not len(seg):
        return pre
    p = pre + int(np.argmax(seg))
    below = np.flatnonzero(a[p:] < a[p] * PULSE_END_PCT / 100.0)
    return int(p + (below[0] if len(below) else len(a) - p))


def estimate(Sxx: np.ndarray, Syy: np.ndarray, Sxy: np.ndarray, estimator: str) -> np.ndarray:
    tiny = 1e-300
    est = estimator.upper()
    if est == "H1":
        return Sxy / np.maximum(Sxx, tiny)
    if est == "H2":
        return Syy / np.where(np.abs(Sxy) < tiny, tiny, np.conj(Sxy))
    if est == "HV":
        # Total least squares. The two channels have different units (N and m/s2), so they are first brought to the
        # same scale: the output is divided by the square root of the ratio of the mean powers. Without this, the
        # larger of the two simply wins and Hv collapses onto H2.
        kappa = float(np.sum(Syy) / max(float(np.sum(Sxx)), tiny))
        if kappa <= 0:
            return Sxy / np.maximum(Sxx, tiny)
        s = np.sqrt(kappa)
        syy, sxy = Syy / kappa, Sxy / s
        lam = 0.5 * (Sxx + syy) + np.sqrt((0.5 * (Sxx - syy)) ** 2 + np.abs(sxy) ** 2)
        return s * (lam - Sxx) / np.where(np.abs(sxy) < tiny, tiny, np.conj(sxy))
    raise FrfError(msg(f"Estimador desconhecido '{estimator}'.", f"Unknown estimator '{estimator}'."))


def coherence(Sxx: np.ndarray, Syy: np.ndarray, Sxy: np.ndarray) -> np.ndarray:
    return np.clip(np.abs(Sxy) ** 2 / np.maximum(Sxx * Syy, 1e-300), 0.0, 1.0)


_ORDER = {"displacement": 0, "velocity": 1, "acceleration": 2, "none": 0}


def _convert(H: np.ndarray, f: np.ndarray, from_type: str, to_type: str) -> np.ndarray:
    """Acceleration <-> velocity <-> displacement response: multiply by (jw)^(order_to - order_from)."""
    d = _ORDER.get(to_type, 0) - _ORDER.get(from_type, 0)
    if d == 0 or from_type == "none" or to_type == "none":
        return H
    with np.errstate(divide="ignore", invalid="ignore"):
        return H * (1j * 2 * np.pi * f) ** d


# ── Modes ─────────────────────────────────────────────────────────────────────

def _cross(f: np.ndarray, level: np.ndarray, p: int, target: float) -> Tuple[Optional[float], Optional[float]]:
    """Frequencies left and right of peak p where level falls to target (linear interpolation), if it does
    before rising again (overlapping neighbour)."""
    lo = hi = None
    i = p
    while i > 0:
        if level[i - 1] <= target:
            a, b = level[i - 1], level[i]
            lo = f[i - 1] + (target - a) / (b - a) * (f[i] - f[i - 1]) if b != a else f[i]
            break
        if level[i - 1] > level[i] + 1e-12 * level[p] and level[i] < 0.98 * level[p]:
            break                                           # climbing again: another mode is in the way
        i -= 1
    i = p
    while i < len(f) - 1:
        if level[i + 1] <= target:
            a, b = level[i + 1], level[i]
            hi = f[i + 1] - (target - a) / (b - a) * (f[i + 1] - f[i]) if b != a else f[i]
            break
        if level[i + 1] > level[i] + 1e-12 * level[p] and level[i] < 0.98 * level[p]:
            break
        i += 1
    return lo, hi


def _sdof_fit(f: np.ndarray, Hr: np.ndarray, fn0: float, z0: float, lo: float, hi: float
              ) -> Optional[Dict[str, Any]]:
    """Fit H = R / (wn^2 - w^2 + 2 j z wn w) + C to receptances (rows: responses) inside [lo, hi] Hz.
    wn and z are shared; the complex R and C of each response follow by linear least squares."""
    m = (f >= lo) & (f <= hi)
    if m.sum() < 8:
        return None
    w = 2 * np.pi * f[m]
    Hs = Hr[:, m]
    nresp = Hs.shape[0]

    def solve(params):
        fn, z = params
        wn = 2 * np.pi * fn
        den = wn ** 2 - w ** 2 + 2j * z * wn * w
        res = []
        coefs = []
        for i in range(nresp):
            A = np.column_stack([1.0 / den, np.ones_like(den)])
            sol, *_ = np.linalg.lstsq(A, Hs[i], rcond=None)
            res.append(Hs[i] - A @ sol)
            coefs.append(sol)
        return np.concatenate(res), coefs

    def resid(params):
        r, _ = solve(params)
        return np.concatenate([r.real, r.imag])

    try:
        scale = float(np.max(np.abs(Hs))) or 1.0
        out = least_squares(lambda p: resid(p) / scale, x0=[fn0, z0], bounds=([lo, 1e-5], [hi, 0.5]),
                            x_scale=[max(hi - lo, 1e-6) * 0.1, max(z0, 1e-4)], method="trf", max_nfev=200)
    except Exception:
        return None
    r, coefs = solve(out.x)
    err = float(np.linalg.norm(r) / max(np.linalg.norm(Hs), 1e-300))
    return {"fn": float(out.x[0]), "zeta": float(out.x[1]), "error": err,
            "residues": [[float(c[0].real), float(c[0].imag)] for c in coefs]}


# A peak is marked doubtful (#142) when the single-mode fit put the damping at its bound (0.5) or the half-power width says more than
# 30 %, the coherence there is under 0.5, or it lies more than 40 dB under the strongest peak; a fit error over 20 % is named beside them.
DOUBT_ZETA_BOUND = 0.49
DOUBT_ZETA_HP = 0.30
DOUBT_FIT_ERROR = 0.20
DOUBT_COHERENCE = 0.5
DOUBT_LEVEL_DB = 40.0
MODAL_OVERLAP = 0.25


def find_modes(f: np.ndarray, H_disp: np.ndarray, H_show: np.ndarray, coh: Optional[np.ndarray], *,
               prominence_db: float, min_sep_hz: float, max_modes: int, fmin: float, fmax: float,
               exp_decay: float, method: str, force_hz: Optional[float] = None) -> Dict[str, Any]:
    """Peak-pick the mode indicator function and estimate damping. force_hz: with impact averaging, where the force
    spectrum fell 20 dB; peaks above it are doubtful and take the slots left (#267).

    H_disp: receptance-like FRFs (rows = responses) used for damping.  H_show: the FRFs as displayed (peak picking).
    """
    df = float(f[1] - f[0]) if len(f) > 1 else 1.0
    mif_show = np.sqrt(np.sum(np.abs(H_show) ** 2, axis=0))
    mif_db = 20 * np.log10(np.maximum(mif_show, 1e-300))
    sel = (f >= fmin) & (f <= fmax)
    idx_range = np.flatnonzero(sel)
    modes: List[Dict[str, Any]] = []
    if len(idx_range) >= 5:
        seg = mif_db[idx_range]
        dist = max(1, int(round(min_sep_hz / df)))
        peaks, props = sps.find_peaks(seg, prominence=prominence_db, distance=dist)
        prom = list(props["prominences"])
        peaks = list(peaks)
        # a peak of one FRF that the indicator (the sum of the FRFs) smooths over: two close modes seen apart by one
        # response only (modal ground-truth suite, close modes 2 % apart: the sum had one peak)
        fr = f[idx_range]
        mif_peaks = list(peaks)
        if H_show.shape[0] > 1 and mif_peaks:
            for row in np.abs(H_show[:, idx_range]):
                rdb = 20 * np.log10(np.maximum(row, 1e-300))
                pr, pp = sps.find_peaks(rdb, prominence=prominence_db, distance=dist)
                for q, qp in zip(pr, pp["prominences"]):
                    # only beside a peak of the indicator (within 5 %): a close mode it merged, not a noise peak of one FRF
                    if all(abs(q - x) > max(dist, 2) for x in peaks) and \
                            any(abs(fr[q] - fr[x]) < 0.05 * fr[x] for x in mif_peaks):
                        peaks.append(int(q))
                        prom.append(float(qp))
        peaks, prom = np.array(peaks, int), np.array(prom)
        # the most prominent max_modes; with a hammer, peaks above its -20 dB force frequency come last (#267: 12 slots
        # taken by the noise above a soft tip, 800-2000 Hz with the force down 20 dB at 215 Hz, left out the mode at 40 Hz)
        above = np.array([force_hz is not None and fr[q] > force_hz for q in peaks], bool) if len(peaks) else np.zeros(0, bool)
        order = np.lexsort((-prom, above))[:max_modes]
        peaks = np.sort(peaks[order])
        mif_disp = np.sqrt(np.sum(np.abs(H_disp) ** 2, axis=0))
        for pk in peaks:
            p = int(idx_range[pk])
            # parabolic refinement of the peak on the dB curve
            fn = float(f[p])
            if 0 < p < len(f) - 1:
                a, b, c = mif_db[p - 1], mif_db[p], mif_db[p + 1]
                den = a - 2 * b + c
                if den < 0:
                    fn = float(f[p] + 0.5 * (a - c) / den * df)
            lo, hi = _cross(f, mif_disp, p, mif_disp[p] / np.sqrt(2.0))
            zeta_hp = None
            bw = None
            warn: List[str] = []
            if lo is not None and hi is not None and fn > 0:
                bw = hi - lo
                zeta_hp = bw / (2 * fn)
                if bw < 3 * df:
                    warn.append(msg("O pico tem só algumas linhas de frequência de largura: o amortecimento não é confiável (use um registro mais longo).",
                                    "Peak is only a few frequency lines wide: damping is not reliable (use a longer record)."))
            else:
                warn.append(msg("Modos vizinhos se sobrepõem a este pico, então a largura de -3 dB não pôde ser medida.",
                                "Neighbouring modes overlap this peak, so the -3 dB width could not be measured."))
            zeta_fit = fn_fit = fit_err = None
            residues = None
            if method in ("fit", "both") or zeta_hp is None:
                span = bw if bw else 8 * df
                z0 = zeta_hp if zeta_hp else 0.01
                fit = _sdof_fit(f, H_disp, fn, z0, max(fn - 2.0 * span, f[1]), min(fn + 2.0 * span, f[-1]))
                if fit and fit["error"] < 0.35:
                    zeta_fit, fn_fit, fit_err, residues = fit["zeta"], fit["fn"], fit["error"], fit["residues"]
                elif method == "fit":
                    warn.append(msg("O ajuste de um único modo não convergiu neste pico.", "The single-mode fit did not converge on this peak."))
            c_peak = None
            if coh is not None:
                band = (f >= (lo if lo else fn - 2 * df)) & (f <= (hi if hi else fn + 2 * df))
                c_peak = float(np.mean(coh[:, band])) if band.any() else None
                if c_peak is not None and c_peak < 0.8:
                    warn.append(msg(f"A coerência perto deste pico é {c_peak:.2f}: a estimativa está ruidosa.",
                                    f"Coherence near this peak is {c_peak:.2f}: the estimate is noisy."))
            corr = (exp_decay / (2 * np.pi * fn)) if (exp_decay and fn > 0) else 0.0
            use_fit = method in ("fit", "both") and zeta_fit is not None
            z_main = zeta_fit if use_fit else zeta_hp
            # #142: a peak of the noise floor is fitted too, often with the damping at the fit's bound (0.5); such peaks are kept
            # in the table but marked doubtful, with the reason, so they are not copied into a modal summary as modes
            doubt: List[str] = []
            if (zeta_fit is not None and zeta_fit >= DOUBT_ZETA_BOUND) or (zeta_hp is not None and zeta_hp >= DOUBT_ZETA_HP):
                doubt.append(msg("amortecimento no limite do ajuste", "damping at the bound of the fit"))
            if c_peak is not None and c_peak < DOUBT_COHERENCE:
                doubt.append(msg(f"coerência {c_peak:.2f}", f"coherence {c_peak:.2f}"))
            if force_hz is not None and fn > force_hz:
                doubt.append(msg(f"acima de onde a força do martelo caiu 20 dB ({force_hz:.0f} Hz)",
                                 f"above where the hammer's force fell 20 dB ({force_hz:.0f} Hz)"))
            if doubt and fit_err is not None and fit_err > DOUBT_FIT_ERROR:
                # a poor fit alone is no proof (a real mode in a noisy FRF fits at 30 %); it is named beside a stronger reason
                doubt.append(msg(f"erro do ajuste de {fit_err:.0%}", f"fit error of {fit_err:.0%}"))
            modes.append({
                "fn_hz": round(fn_fit if use_fit and fn_fit else fn, 4),
                "level_db": round(float(mif_db[p]), 2),
                "zeta_hp": None if zeta_hp is None else round(max(zeta_hp - corr, 0.0), 6),
                "zeta_fit": None if zeta_fit is None else round(max(zeta_fit - corr, 0.0), 6),
                "zeta": None if z_main is None else round(max(z_main - corr, 0.0), 6),
                "bandwidth_hz": None if bw is None else round(bw, 4),
                "q": None if not z_main else round(1.0 / (2 * max(z_main - corr, 1e-9)), 1),
                "fit_error": None if fit_err is None else round(fit_err, 4),
                "coherence": None if c_peak is None else round(c_peak, 3),
                "residues": residues,
                "warnings": warn,
                "doubt": doubt,
                "_f_peak": float(f[p]),
            })
        modes = _merge_same_mode(modes, df)
        # modal overlap with the nearest real neighbour (#240 review): (ζ1·f1 + ζ2·f2) / |f2 - f1| above MODAL_OVERLAP means the
        # neighbour's skirt bends this peak, and a one-mode method reads the damping wrong (+33 % at 5 % damping in the suite)
        real = [m for m in modes if m["zeta"]]
        for m in real:
            ov = max(((m["zeta"] * m["fn_hz"] + q["zeta"] * q["fn_hz"]) / abs(q["fn_hz"] - m["fn_hz"])
                      for q in real if q is not m and q["fn_hz"] != m["fn_hz"]), default=0.0)
            if ov > MODAL_OVERLAP:
                m["warnings"].append(msg(f"Um modo vizinho se sobrepõe a este (sobreposição modal {ov:.2f}): o amortecimento da escolha "
                                         "de picos tem viés. Use a análise modal MDOF.",
                                         f"A neighbouring mode overlaps this one (modal overlap {ov:.2f}): the peak-picking damping is "
                                         "biased. Use the MDOF modal analysis."))
        # a peak far below the strongest one is in the noise floor more often than not
        top = max((m["level_db"] for m in modes), default=None)
        for m in modes:
            if top is not None and m["level_db"] < top - DOUBT_LEVEL_DB:
                m["doubt"].append(msg(f"{top - m['level_db']:.0f} dB abaixo do pico mais forte", f"{top - m['level_db']:.0f} dB below the strongest peak"))
            m["doubtful"] = bool(m["doubt"])
            if m["doubt"]:
                m["warnings"].append(msg("Provavelmente não é um modo: " + ", ".join(m["doubt"]) + ". Confira antes de usar.",
                                         "Probably not a mode: " + ", ".join(m["doubt"]) + ". Check it before using it."))

    return {"modes": modes, "mif_db": np.round(mif_db, 2).tolist()}


def _merge_same_mode(modes: List[Dict[str, Any]], df: float) -> List[Dict[str, Any]]:
    """One entry per mode (#255): peaks of single FRFs a few lines off the indicator's peak are fitted onto the same pole
    (160.000 and 160.010 Hz; four entries at 99.9 Hz for one mode at 8 % damping). Two entries whose frequencies are within
    half a half-power band (ζ·fn / 2, at least a line) are one mode: the stronger peak stays. When the dropped peak stood
    more than a half-power band away, the fit pulled a close mode onto its neighbour, and the kept entry says so."""
    keep: List[Dict[str, Any]] = []
    for m in sorted(modes, key=lambda q: -q["level_db"]):
        z = m["zeta"] or 0.0
        same = next((q for q in keep if abs(q["fn_hz"] - m["fn_hz"]) <= max(0.5 * max(z, q["zeta"] or 0.0) * q["fn_hz"], df)), None)
        if same is None:
            keep.append(m)
            continue
        hb = max(z, same["zeta"] or 0.0) * same["fn_hz"]
        if abs(m["_f_peak"] - same["_f_peak"]) > max(hb, 2 * df):
            same["warnings"].append(msg(f"O pico de {m['_f_peak']:.2f} Hz caiu sobre este modo no ajuste: há um modo próximo que a "
                                        "escolha de picos não separa. Use a análise modal MDOF.",
                                        f"The peak at {m['_f_peak']:.2f} Hz fitted onto this mode: there is a close mode that peak "
                                        "picking does not separate. Use the MDOF modal analysis."))
    for m in keep:
        m.pop("_f_peak", None)
    return sorted(keep, key=lambda q: q["fn_hz"])


# ── The whole analysis ────────────────────────────────────────────────────────

def _res_label(response_type: str) -> str:
    return {"acceleration": msg("Acelerância", "Accelerance"), "velocity": msg("Mobilidade", "Mobility"),
            "displacement": msg("Receptância", "Receptance")}.get(response_type, "FRF")


def _mimo_spectra(xs: List[np.ndarray], ys: List[np.ndarray], fs: float, nperseg: int, overlap_pct: float,
                  window: str, detrend: str) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, int]:
    """Welch auto and cross spectra of several inputs and outputs: Sxx (Ni, Ni, Nf), Sxy (Ni, No, Nf), Syy (No, Nf)."""
    win = _WINDOWS.get(window.lower(), "hann")
    noverlap = int(nperseg * min(max(overlap_pct, 0.0), 95.0) / 100.0)
    det = detrend if detrend in ("constant", "linear") else False
    kw = dict(fs=fs, window=win, nperseg=nperseg, noverlap=noverlap, detrend=det, scaling="spectrum")
    Ni, No = len(xs), len(ys)
    f = None
    Sxx = Sxy = Syy = None
    for i in range(Ni):
        for j in range(i, Ni):
            f, v = sps.csd(xs[i], xs[j], **kw)
            if Sxx is None:
                Sxx = np.zeros((Ni, Ni, len(f)), complex)
            Sxx[i, j] = v
            Sxx[j, i] = np.conj(v)
        for o in range(No):
            f, v = sps.csd(xs[i], ys[o], **kw)
            if Sxy is None:
                Sxy = np.zeros((Ni, No, len(f)), complex)
            Sxy[i, o] = v
    Syy = np.stack([sps.welch(y, **kw)[1] for y in ys])
    step = nperseg - noverlap
    navg = 1 + max(0, (len(xs[0]) - nperseg) // step)
    return f, Sxx, Sxy, Syy, navg


def _file_key(c: "Channel") -> str:
    """The upload a channel came from (channel ids are '<file id>_<k>')."""
    return c.id.rsplit("_", 1)[0]


# mV per unit -> (unit of the record once divided by it, what a channel of that unit measures)
_SENSOR_UNITS = {"mV/Pa": ("Pa", "pressure"), "mV/(m/s2)": ("m/s²", "acceleration"), "mV/N": ("N", "force")}


# Units a channel name may carry ("Força (N)") that say the record is already physical (same list as utils/sensors.ts)
_PHYSICAL_UNITS = frozenset((
    "N", "mN", "kN", "MN", "lbf", "kgf", "g", "mg", "gn", "m/s²", "m/s2", "m/s^2", "mm/s²", "mm/s2", "ft/s²", "ft/s2", "in/s²", "in/s2",
    "m/s", "mm/s", "in/s", "m", "mm", "cm", "µm", "um", "Pa", "mPa", "µPa", "uPa", "hPa", "kPa", "MPa",
))
_NAME_UNIT = re.compile(r"(?:\(([^()\[\]]*)\)|\[([^()\[\]]*)\])\s*$")


def _name_has_physical_unit(name: str) -> bool:
    m = _NAME_UNIT.search(name)
    return bool(m) and (m.group(1) if m.group(1) is not None else m.group(2)).strip() in _PHYSICAL_UNITS


def _calibrated(c: Channel, cals: Dict[str, Any], role: str, response_type: str) -> Channel:
    """The channel in physical units when the request gives the sensor behind it (#401); the channel itself otherwise.

    Only a time record with no unit, or in volts: a record already in physical units is not scaled twice. The unit must fit
    the channel: a force for an input; for a response, what "The response is" says (not said: acceleration or pressure).
    """
    cal = cals.get(c.id)
    if not cal:
        return c
    if c.kind != "time" or c.unit.strip() not in ("", "V"):
        raise FrfError(msg(f"'{c.name}' já está em unidades físicas ({c.unit or 'FRF'}): tire a calibração deste canal.",
                           f"'{c.name}' is already in physical units ({c.unit or 'FRF'}): remove the calibration of this channel."))
    if _name_has_physical_unit(c.name):
        raise FrfError(msg(f"'{c.name}': o nome diz que o registro já está em unidades físicas. Tire a calibração deste canal; "
                           "se ele está em volts, tire a unidade do nome da coluna e carregue de novo.",
                           f"'{c.name}': the name says the record is already in physical units. Remove the calibration of this channel; "
                           "if it is in volts, take the unit out of the column name and load it again."))
    sens, fsv, unit = float(cal["sensitivity"]), float(cal.get("fs_voltage", 1.0)), str(cal["unit"])
    if not (unit in _SENSOR_UNITS and np.isfinite(sens) and 1e-4 <= sens <= 1e5 and np.isfinite(fsv) and 1e-3 <= fsv <= 1e3):
        raise FrfError(msg(f"'{c.name}': calibração inválida. Confira a sensibilidade (de 0,0001 a 100 000) e o fundo de escala (de 0,001 a 1000 V).",
                           f"'{c.name}': invalid calibration. Check the sensitivity (0.0001 to 100 000) and the full-scale voltage (0.001 to 1000 V)."))
    label, quantity = _SENSOR_UNITS[unit]
    fits = ("force",) if role == "input" else {"acceleration": ("acceleration",), "none": ("acceleration", "pressure")}.get(response_type, ())
    if quantity not in fits:
        raise FrfError(msg(f"'{c.name}': a calibração em {unit} não serve para este canal. A entrada é uma força (mV/N); a saída segue "
                           "'A resposta é'. Troque o sensor ou a grandeza da resposta.",
                           f"'{c.name}': a calibration in {unit} does not fit this channel. The input is a force (mV/N); the output follows "
                           "'The response is'. Change the sensor or the response quantity."))
    return dataclasses.replace(c, data=c.data * (fsv * 1000.0 / sens), unit=label)


def _curves(session_id: str, p: Dict[str, Any]) -> Dict[str, Any]:
    """Every FRF of the request on one frequency grid (before the band and the quantity are applied): the curves, their
    coherence, and for each curve its response (row) and reference (column) for the modal matrix."""
    warnings: List[str] = []
    exc_ids = [e for e in (p.get("excitations") or []) if e] or ([p["excitation"]] if p.get("excitation") else [])
    resp_chs = [get_channel(session_id, cid) for cid in p["responses"]]
    excs = [get_channel(session_id, e) for e in exc_ids]
    cals = p.get("calibration") or {}
    if cals:
        kind = str(p.get("response_type", "none"))
        excs = [_calibrated(c, cals, "input", kind) for c in excs]
        resp_chs = [c if c.id in exc_ids else _calibrated(c, cals, "output", kind) for c in resp_chs]
    if not resp_chs:
        raise FrfError(msg("Escolha ao menos um canal de resposta.", "Choose at least one response channel."))

    estimator = str(p.get("estimator", "H1")).upper()
    mode = str(p.get("averaging", "welch"))
    time_resp = [c for c in resp_chs if c.kind == "time" and c.id not in exc_ids]
    frf_resp = [c for c in resp_chs if c.kind == "frf"]
    df = None
    hit_info: Dict[str, Any] = {}
    n_avg = 0
    hits = None
    exp_decay = 0.0
    coh_valid = True
    grid_f: Optional[np.ndarray] = None
    H_list: List[np.ndarray] = []
    C_list: List[Optional[np.ndarray]] = []
    names: List[Tuple[str, str]] = []
    pairs: List[Tuple[str, str, str, str]] = []          # (row key, row name, ref key, ref name)

    if time_resp:
        if not excs or any(e.kind != "time" for e in excs):
            raise FrfError(msg("Escolha um canal de excitação (um registro no tempo) para os canais de resposta.",
                               "Choose an excitation channel (a time record) for the response channels."))
        fs = excs[0].fs
        for c in time_resp + excs:
            if abs(c.fs - fs) > 1e-6 * fs:
                raise FrfError(msg(f"'{c.name}' tem taxa de amostragem de {c.fs:g} Hz, mas a excitação tem {fs:g} Hz. "
                                   "Use registros com a mesma taxa de amostragem.",
                                   f"'{c.name}' has sample rate {c.fs:g} Hz but the excitation has {fs:g} Hz. "
                                   "Use records with the same sample rate."))
        n = min([e.n for e in excs] + [c.n for c in time_resp])
        if n < 64:
            raise FrfError(msg("Os registros são curtos demais. Use registros mais longos ou um bloco menor.",
                               "The records are too short. Use longer records or a shorter block."))
        nperseg = int(p.get("nperseg", 4096))
        nperseg = min(max(nperseg, 64), 1 << 17)
        if nperseg > n:
            warnings.append(msg(f"O tamanho do bloco foi reduzido de {nperseg} para {n} amostras (o tamanho do registro).",
                                f"The block length was reduced from {nperseg} to {n} samples (the record length)."))
            nperseg = n
        for c in excs + time_resp:
            w = clipping_note(c.name, c.data[:n])
            if w:
                warnings.append(w)
        # one excitation per file, several files (roving hammer or roving accelerometer, #245): each response goes with the
        # excitation of its own file, and every file is a point of the same reference (one column of the matrix)
        exc_files = [_file_key(e) for e in excs]
        by_file = len(excs) > 1 and len(set(exc_files)) == len(excs)
        if by_file:
            groups = []
            for e in excs:
                mine = [c for c in time_resp if _file_key(c) == _file_key(e)]
                if mine:
                    groups.append((e, mine))
            lost = [c.name for c in time_resp if _file_key(c) not in exc_files]
            if lost:
                raise FrfError(msg(f"{', '.join(lost)}: o arquivo não tem excitação marcada. Com uma força por arquivo, cada "
                                   "resposta usa a força do seu arquivo: marque a força de cada arquivo.",
                                   f"{', '.join(lost)}: its file has no excitation marked. With one force per file, each "
                                   "response uses the force of its own file: mark the force of every file."))
            warnings.append(msg(f"Uma força por arquivo ({len(groups)} arquivos): cada resposta usa a força do seu arquivo, e cada "
                                "arquivo é um ponto (martelo ou acelerômetro itinerante) da mesma referência.",
                                f"One force per file ({len(groups)} files): each response uses the force of its own file, and "
                                "every file is a point (roving hammer or roving accelerometer) of the same reference."))
        elif len(excs) == 1:
            groups = [(excs[0], time_resp)]
            other = [c.name for c in time_resp if _file_key(c) != exc_files[0]]
            if other:
                warnings.append(msg(f"{', '.join(other)} é de outro arquivo que a excitação: só vale se os arquivos foram gravados "
                                    "juntos (mesmo início). Num ensaio com martelo ou acelerômetro itinerante, marque a força de cada arquivo.",
                                    f"{', '.join(other)} comes from another file than the excitation: valid only if the files were "
                                    "recorded together (same start). In a roving hammer or roving accelerometer test, mark the force of every file."))
        file_hits: Dict[str, int] = {}
        if by_file or len(excs) == 1:
            for exc, group in groups:
                ne = min([exc.n] + [c.n for c in group]) if by_file else n
                x = exc.data[:ne]
                for c in group:
                    y = c.data[:ne]
                    if mode == "impact":
                        imp = p.get("impact") or {}
                        f, Sxx, Syy, Sxy, navg, exp_decay = _impact_spectra(
                            x, y, fs, nperseg, float(imp.get("trigger_pct", 20)), float(imp.get("pretrigger_pct", 5)),
                            float(imp.get("force_ms", 8)), float(imp.get("exp_end_pct", 1)), hit_info)
                        hits = navg
                        file_hits[exc.id] = navg
                    else:
                        f, Sxx, Syy, Sxy, navg = _welch_spectra(x, y, fs, nperseg, float(p.get("overlap", 50)),
                                                                 str(p.get("window", "hann")), str(p.get("detrend", "constant")))
                    n_avg = navg
                    if navg < 2:
                        coh_valid = False
                    H_list.append(estimate(Sxx, Syy, Sxy, estimator))
                    C_list.append(coherence(Sxx, Syy, Sxy) if navg >= 2 else None)
                    grid_f = f
                    names.append((c.id, c.name))
                    if by_file:
                        pairs.append((c.id, c.name, "by-file", msg("força de cada arquivo", "force of each file")))
                    else:
                        pairs.append((c.id, c.name, exc.id, exc.name))
            if by_file and file_hits:
                hits = int(sum(file_hits.values()))
        else:
            # Several inputs (multi-reference): H1 = Syx Sxx^-1 at every frequency, multiple coherence per output
            if mode == "impact":
                raise FrfError(msg("A média de impactos usa uma entrada só. Com mais de uma entrada use 'Aleatório / contínuo'.",
                                   "Impact averaging takes one input. With more than one input use 'Random / continuous'."))
            if estimator != "H1":
                warnings.append(msg("Com mais de uma entrada o estimador é H1 (H2 e Hv valem para uma entrada).",
                                    "With more than one input the estimator is H1 (H2 and Hv are for one input)."))
                estimator = "H1"
            f, Sxx, Sxy, Syy, navg = _mimo_spectra([e.data[:n] for e in excs], [c.data[:n] for c in time_resp], fs, nperseg,
                                                   float(p.get("overlap", 50)), str(p.get("window", "hann")), str(p.get("detrend", "constant")))
            n_avg = navg
            Ni = len(excs)
            if navg < Ni + 1:
                raise FrfError(msg(f"Com {Ni} entradas são precisas ao menos {Ni + 1} médias. Use um registro mais longo ou um bloco menor.",
                                   f"With {Ni} inputs at least {Ni + 1} averages are needed. Use a longer record or a shorter block."))
            A = np.moveaxis(Sxx, 2, 0)                                   # (Nf, Ni, Ni)
            B = np.moveaxis(Sxy, 2, 0)                                   # (Nf, Ni, No)
            band = f > 0
            cond = np.linalg.cond(A[band]) if band.any() else np.array([1.0])
            if np.nanmax(cond) > 1e3:
                warnings.append(msg("As entradas estão muito correlacionadas em parte da faixa: as FRFs ali são pouco confiáveis. "
                                    "Use excitações independentes (ruídos diferentes em cada excitador).",
                                    "The inputs are strongly correlated in part of the range: the FRFs there are unreliable. "
                                    "Use independent excitations (different noise in each shaker)."))
            Hm = np.linalg.solve(A + 1e-300 * np.eye(Ni)[None], B)      # (Nf, Ni, No)
            for o, c in enumerate(time_resp):
                gam = np.real(np.sum(np.conj(B[:, :, o]) * Hm[:, :, o], axis=1)) / np.maximum(Syy[o], 1e-300)
                gam = np.clip(gam, 0.0, 1.0)
                for i, e in enumerate(excs):
                    H_list.append(Hm[:, i, o])
                    C_list.append(gam)
                    names.append((f"{c.id}|{e.id}", f"{c.name} ← {e.name}"))
                    pairs.append((c.id, c.name, e.id, e.name))
            grid_f = f
        df = float(grid_f[1] - grid_f[0])
        if not coh_valid:
            warnings.append(msg("Só uma média: a coerência não pode ser estimada. Use um registro mais longo, um bloco mais curto "
                                "ou mais impactos.",
                                "Only one average: coherence cannot be estimated. Use a longer record, a shorter block "
                                "length, or more impacts."))
        force_ms = float((p.get("impact") or {}).get("force_ms", 8))
        if mode == "impact" and hit_info.get("pulse_ms", 0.0) > force_ms:
            need = int(np.ceil(hit_info["pulse_ms"] * 1.5))
            warnings.append(msg(f"O pulso de força dura cerca de {hit_info['pulse_ms']:.1f} ms depois do disparo e a janela de força "
                                f"acaba em {force_ms:g} ms: a força é cortada e as FRFs saem erradas. Aumente a 'Janela de força' "
                                f"para {need} ms ou mais.",
                                f"The force pulse lasts about {hit_info['pulse_ms']:.1f} ms after the trigger and the force window "
                                f"ends at {force_ms:g} ms: the force is cut and the FRFs come out wrong. Raise 'Force window' "
                                f"to {need} ms or more."))
        if mode == "impact" and hit_info.get("inside"):
            warnings.append(msg(f"{hit_info['inside']} impacto(s) com um segundo pulso dentro da janela de força: foram usados, "
                                "porque a janela pega os dois pulsos. Um rebote deixa vales no espectro da força; confira a coerência.",
                                f"{hit_info['inside']} impact(s) with a second pulse inside the force window: they were used, as "
                                "the window holds both pulses. A bounce leaves dips in the force spectrum; check the coherence."))
        if mode == "impact" and hit_info.get("ring", 0.0) > RING_SHARE:
            r = hit_info["ring"] * 100
            warnings.append(msg(f"A resposta ainda vibra do golpe anterior: antes do disparo ela tem {r:.0f} % do seu pico. A FRF e "
                                "sobretudo o amortecimento saem errados. Espere a vibração acabar entre os golpes (menos de 1 % do "
                                "pico) ou aumente o pré-disparo para ver isso melhor.",
                                f"The response still rings from the previous hit: before the trigger it holds {r:.0f} % of its peak. "
                                "The FRF and above all the damping come out wrong. Let the vibration die out between hits (under 1 % "
                                "of the peak) or raise the pretrigger to see it better."))
        f20 = hit_info.get("force_20")
        fmax_req = float(p.get("fmax") or grid_f[-1])
        if mode == "impact" and f20 is not None and fmax_req > f20:
            f10 = hit_info.get("force_10", f20)
            warnings.append(msg(f"O espectro da força cai 20 dB até {f20:.0f} Hz (10 dB em {f10:.0f} Hz): acima disso o martelo "
                                "quase não excita a estrutura e as FRFs são ruído. Limite a 'Faixa de frequência' a cerca de "
                                f"{f10:.0f} Hz ou use uma ponta mais dura.",
                                f"The force spectrum falls 20 dB by {f20:.0f} Hz (10 dB at {f10:.0f} Hz): above that the hammer "
                                "hardly excites the structure and the FRFs are noise. Limit the 'Frequency range' to about "
                                f"{f10:.0f} Hz or use a harder tip."))
        if mode == "impact" and (hit_info.get("double") or hit_info.get("other")):
            nd, no = hit_info.get("double", 0), hit_info.get("other", 0)
            if hit_info.get("all_bad"):
                warnings.append(msg(f"Todos os impactos estão com defeito ({nd} batida(s) dupla(s), {no} bloco(s) com outro impacto): "
                                    "as FRFs e o amortecimento não valem. Repita o ensaio com golpes limpos, espaçados de mais de um bloco.",
                                    f"Every impact is faulty ({nd} double hit(s), {no} block(s) holding another impact): the FRFs and "
                                    "the damping are not valid. Repeat the test with clean hits, spaced more than one block apart."))
            else:
                if nd:
                    warnings.append(msg(f"{nd} batida(s) dupla(s) (o martelo quicou: um segundo pulso no mesmo bloco) ficaram fora da média.",
                                        f"{nd} double hit(s) (the hammer bounced: a second pulse in the same block) were left out of the average."))
                if no:
                    warnings.append(msg(f"{no} bloco(s) com outro impacto dentro (golpes a menos de um bloco) ficaram fora da média. "
                                        "Espace os golpes ou use um bloco menor.",
                                        f"{no} block(s) holding another impact (hits less than a block apart) were left out of the average. "
                                        "Space the hits further apart or use a shorter block."))
        if mode == "impact":
            warnings.append(msg(
                f"Média de impactos: {hits} impacto{'s' if hits != 1 else ''} usado{'s' if hits != 1 else ''}. A janela exponencial soma "
                f"{exp_decay:.1f} 1/s de amortecimento artificial; ele é descontado das estimativas de amortecimento.",
                f"Impact averaging: {hits} impact{'s' if hits != 1 else ''} used. The exponential window adds "
                f"{exp_decay:.1f} 1/s of artificial damping; it is subtracted from the damping estimates."))

    f_all = grid_f
    # Measured FRFs from files: bring them onto the computed grid, or use their own if there is no time data
    resp_type = str(p.get("response_type", "none"))
    other_q: Dict[str, int] = {}
    for c in frf_resp:
        if f_all is None:
            f_all = c.freqs
        H = np.interp(f_all, c.freqs, c.data.real) + 1j * np.interp(f_all, c.freqs, c.data.imag)
        if c.quantity and resp_type != "none" and c.quantity != resp_type:
            # a mobility read as an accelerance would put every shape and residue off by jω (#241): converted to the chosen type
            H = _convert(H, f_all, c.quantity, resp_type)
            H[~np.isfinite(H)] = 0                                   # the line at 0 Hz of a division by jω
            other_q[c.quantity] = other_q.get(c.quantity, 0) + 1
        H_list.append(H)
        C_list.append(None)
        names.append((c.id, c.name))
        row = c.node or c.id
        pairs.append((row, c.name.split(" ← ")[0], c.ref or "ref", c.ref or "ref"))
    for q, nq in other_q.items():
        names_q = {"displacement": ("deslocamento (receptância)", "displacement (receptance)"), "velocity": ("velocidade (mobilidade)", "velocity (mobility)"),
                   "acceleration": ("aceleração (acelerância)", "acceleration (accelerance)")}
        a, b = names_q.get(q, (q, q)), names_q.get(resp_type, (resp_type, resp_type))
        warnings.append(msg(f"{nq} FRF(s) do arquivo são de {a[0]}; foram convertidas para {b[0]}, o tipo de resposta escolhido. "
                            "Se o arquivo estiver certo, escolha esse tipo de resposta.",
                            f"{nq} FRF(s) of the file are {a[1]}; they were converted to {b[1]}, the response type chosen. "
                            "If the file is right, choose that response type."))
    if f_all is None:
        raise FrfError(msg("Não há nada para analisar. Carregue um arquivo e marque a entrada e ao menos uma saída.",
                           "Nothing to analyse. Load a file and mark the input and at least one output."))
    if df is None:
        df = float(f_all[1] - f_all[0]) if len(f_all) > 1 else 1.0
    return {"f_all": f_all, "H": H_list, "C": C_list, "names": names, "pairs": pairs, "df": df, "n_avg": n_avg,
            "coh_valid": coh_valid, "exp_decay": exp_decay, "warnings": warnings, "estimator": estimator, "mode": mode,
            "force_hz": hit_info.get("force_20") if mode == "impact" else None,
            "channels": {c.id: c for c in resp_chs + excs}}


def _band(cv: Dict[str, Any], p: Dict[str, Any]) -> Tuple[np.ndarray, float, float]:
    f_all = cv["f_all"]
    fmax_nyq = float(f_all[-1])
    fmin = max(float(p.get("fmin", 0) or 0), 0.0)
    fmax = min(float(p.get("fmax") or fmax_nyq), fmax_nyq)
    keep = (f_all > 0) & (f_all >= fmin) & (f_all <= fmax)
    if keep.sum() < 8:
        raise FrfError(msg("A faixa de frequência é estreita demais para esta resolução em frequência. Amplie a faixa ou aumente o bloco.",
                           "The frequency range is too narrow for this frequency resolution. Widen the range or use a longer block."))
    return keep, fmin, fmax


def analyse(session_id: str, p: Dict[str, Any]) -> Dict[str, Any]:
    """Compute FRFs (and optionally modes) from stored channels. `p` is the request body (see the router)."""
    cv = _curves(session_id, p)
    warnings: List[str] = cv["warnings"]
    resp_type = str(p.get("response_type", "none"))
    show_as = str(p.get("show_as", resp_type))
    if resp_type == "none":
        show_as = "none"
    f_all, H_list, C_list, names = cv["f_all"], cv["H"], cv["C"], cv["names"]
    coh_valid, exp_decay, df = cv["coh_valid"], cv["exp_decay"], cv["df"]
    keep, fmin, fmax = _band(cv, p)
    f = f_all[keep]

    unwrap = bool(p.get("unwrap", False))
    H_show = np.array([_convert(H, f_all, resp_type, show_as)[keep] for H in H_list])
    H_disp = np.array([_convert(H, f_all, resp_type, "displacement")[keep] for H in H_list]) \
        if resp_type != "none" else H_show
    coh_arr = np.array([c[keep] for c in C_list if c is not None]) if all(c is not None for c in C_list) and C_list else None

    results: List[Dict[str, Any]] = []
    for i, (cid, name) in enumerate(names):
        h = H_show[i]
        mag = 20 * np.log10(np.maximum(np.abs(h), 1e-300))
        ph = np.angle(h)
        if unwrap:
            ph = np.unwrap(ph)
        results.append({
            "id": cid, "name": name,
            "mag_db": np.round(mag, 3).tolist(),
            "phase_deg": np.round(np.degrees(ph), 2).tolist(),
            "real": [float(f"{v:.6g}") for v in h.real],
            "imag": [float(f"{v:.6g}") for v in h.imag],
            "coherence": None if C_list[i] is None else np.round(C_list[i][keep], 4).tolist(),
        })

    out: Dict[str, Any] = {
        "freqs": np.round(f, 4).tolist(),
        "responses": results,
        "estimator": cv["estimator"],
        "averaging": cv["mode"],
        "n_averages": int(cv["n_avg"]),
        "df_hz": round(df, 6),
        "coherence_valid": coh_valid,
        "quantity": _res_label(show_as),
        "show_as": show_as,
        "exp_decay_rate": round(exp_decay, 4),
        "warnings": warnings,
    }
    if coh_arr is not None and coh_valid and len(f):
        note = h2_note(f, np.median(coh_arr, axis=0), cv["estimator"])
        if note:
            warnings.append(note)

    mp = p.get("modes")
    if mp and mp.get("enabled", True):
        md = find_modes(
            f, H_disp, H_show, coh_arr if coh_valid else None,
            prominence_db=float(mp.get("prominence_db", 6)), min_sep_hz=float(mp.get("min_sep_hz") or 3 * df),
            max_modes=int(mp.get("max_modes", 12)), fmin=max(fmin, f[0]), fmax=fmax, exp_decay=exp_decay,
            method=str(mp.get("method", "both")), force_hz=cv.get("force_hz"))
        out["modes"] = md["modes"]
        out["mif_db"] = md["mif_db"]
        if resp_type == "none":
            out["warnings"].append(msg(
                "O tipo de resposta é 'Não especificado', então o amortecimento usa a FRF como ela está. "
                "Escolha aceleração, velocidade ou deslocamento para estimar melhor o amortecimento.",
                "Response type is 'Not specified', so damping uses the FRF as it is. "
                "Pick acceleration, velocity or displacement for best damping estimates."))
    return out


# ── MDOF modal analysis (issue #50): processing/modal.py on the FRF matrix ────────────────────────────────────────────

MAX_MODAL_ORDER = 80          # pLSCF model order
H2_LOW_COHERENCE_SHARE = 0.2  # H2 is called into doubt when the coherence is under 0.5 over this share of the band
MAX_MODAL_LINES = 4000        # spectral lines used by the fit (a finer FRF is thinned evenly)
MAX_MODAL_ROWS = 64
MAX_MODAL_REFS = 8


MODAL_SKIP_MIN = 2     # ... at least this many (0 Hz and the next)
MODAL_SKIP_LINES = 8   # lines from 0 Hz left out of a modal analysis on a converted FRF (#243)


def h2_note(f: np.ndarray, coh: np.ndarray, estimator: str) -> Optional[str]:
    """Warning for H2 where the coherence is poor (#257): H2 = H1 / γ², so under γ² = 0.5 the output noise lifts H2 more
    than 3 dB over H1 (with 10 % noise on force and response the modal analysis lost two of three modes in silence)."""
    if estimator not in ("H1", "H2") or not len(coh):
        return None
    low = coh < 0.5
    if float(np.mean(low)) <= H2_LOW_COHERENCE_SHARE:
        return None
    good = np.flatnonzero(~low)
    band_pt = band_en = ""
    if len(good):
        band_pt = f" A coerência passa de 0,5 entre {f[good[0]]:.0f} e {f[good[-1]]:.0f} Hz."
        band_en = f" The coherence is above 0.5 from {f[good[0]]:.0f} to {f[good[-1]]:.0f} Hz."
    if estimator == "H1":
        # H1 too (#265): ruído na força puxa H1 para baixo (H1 = H·Gff/(Gff+Gnn)); ruído na resposta só espalha a estimativa
        return msg(f"Coerência baixa: em {np.mean(low) * 100:.0f} % da faixa a coerência é menor que 0,5. Se o ruído está na "
                   "força, H1 sai baixo nos picos e o amortecimento alto; se está na resposta, H1 fica certo em média mas "
                   "espalhado: use mais médias, mais nível de excitação, compare com H2 e limite a faixa onde a coerência é "
                   f"boa.{band_pt}",
                   f"Low coherence: over {np.mean(low) * 100:.0f} % of the range the coherence is under 0.5. With noise on "
                   "the force, H1 reads low at the peaks and the damping high; with noise on the response, H1 is right on "
                   "average but scattered: use more averages, more excitation level, compare with H2 and limit the range to "
                   f"where the coherence is good.{band_en}")
    return msg(f"H2 com coerência baixa: em {np.mean(low) * 100:.0f} % da faixa a coerência é menor que 0,5, e ali H2 fica mais "
               "de 3 dB acima de H1 (H2 = H1/γ²: o ruído da resposta entra na FRF). Compare com H1 ou use Hv, e limite a faixa "
               f"onde a coerência é boa.{band_pt}",
               f"H2 with low coherence: over {np.mean(low) * 100:.0f} % of the range the coherence is under 0.5, and there H2 "
               "stands more than 3 dB above H1 (H2 = H1/γ²: the response noise enters the FRF). Compare with H1 or use Hv, and "
               f"limit the range to where the coherence is good.{band_en}")


def _roving_fixed_sensors(cv: Dict[str, Any]):
    """(rows, refs, pairs) of a roving hammer test with several fixed sensors (#266), else None: one force per file
    with impact averaging, and every file with the same M >= 2 response columns (same column positions). Rows are the
    files (hit points), references the sensors (named after the first file's channel)."""
    if cv.get("mode") != "impact" or not cv["pairs"] or any(ck != "by-file" for _, _, ck, _ in cv["pairs"]):
        return None
    files: Dict[str, List[Tuple[str, str]]] = {}
    for rk, rn, _, _ in cv["pairs"]:
        files.setdefault(rk.rsplit("_", 1)[0], []).append((rk, rn))
    cols = [tuple(sorted(rk.rsplit("_", 1)[1] for rk, _ in v)) for v in files.values()]
    if len(files) < 2 or len(set(cols)) != 1 or len(cols[0]) < 2:
        return None
    first = next(iter(files.values()))
    sensor_name = {rk.rsplit("_", 1)[1]: (rn.rsplit(" · ", 1)[-1] if " · " in rn else rn) for rk, rn in first}
    rows = []
    pairs = []
    for fk, v in files.items():
        fname = v[0][1].rsplit(" · ", 1)[0] if " · " in v[0][1] else fk
        rows.append((fk, fname))
        for rk, rn in v:
            col = rk.rsplit("_", 1)[1]
            pairs.append((fk, fname, f"sensor:{col}", sensor_name[col]))
    refs = [(f"sensor:{col}", sensor_name[col]) for col in sorted(sensor_name, key=lambda c: int(c) if c.isdigit() else c)]
    return rows, refs, pairs


def _matrix(session_id: str, p: Dict[str, Any]) -> Dict[str, Any]:
    """The FRF matrix (No, Ni, Nf) in the chosen band as receptance (when the response quantity is known), with its row
    and reference labels."""
    cv = _curves(session_id, p)
    keep, fmin, fmax = _band(cv, p)
    resp_type = str(p.get("response_type", "none"))
    skip_note = None
    if resp_type != "none" and keep.sum() > 64:
        # the first lines of a velocity or acceleration turned into receptance are noise divided by ω²: a band from
        # 0 Hz lets them dominate the fit and its error (#243). They are left out of the modal analysis: the lines from
        # 0 Hz where the coherence is under 0.5, at least MODAL_SKIP_MIN and at most MODAL_SKIP_LINES (#262: 8 lines at
        # Δf = 6.25 Hz started the analysis at 50 Hz and a mode at 45 Hz was gone in silence)
        nskip = MODAL_SKIP_LINES
        coh = [c for c in cv["C"] if c is not None]
        if coh:
            cm = np.median(np.array(coh), axis=0)
            good = np.flatnonzero(cm[1:] >= 0.5)
            nskip = int(min(MODAL_SKIP_LINES, max(MODAL_SKIP_MIN, (good[0] + 1) if len(good) else MODAL_SKIP_LINES)))
        low = nskip * cv["df"]
        before = keep.copy()
        keep = keep & (cv["f_all"] >= low)
        fmin_req = fmin
        fmin = max(fmin, float(cv["f_all"][keep][0]))
        gone = before & ~keep
        if fmin > fmin_req + 0.5 * cv["df"] and gone.sum() >= 3:
            # a peak of the FRFs in the lines left out: say so, with the block that would keep it
            mag = np.sum([np.abs(_convert(Hc, cv["f_all"], resp_type, "velocity")) ** 2 for Hc in cv["H"]], axis=0)
            seg = np.flatnonzero(gone)
            cm0 = np.median(np.array(coh), axis=0) if coh else None
            # a real peak: 3 dB over both ends of the stretch left out, where the coherence (when known) is 0.5 or more
            pk_i = [i for i in seg[1:-1] if i + 1 < len(mag) and mag[i] > mag[i - 1] and mag[i] >= mag[i + 1]
                    and mag[i] > 2 * max(mag[seg[0]], mag[seg[-1] + 1 if seg[-1] + 1 < len(mag) else seg[-1]])
                    and (cm0 is None or cm0[i] >= 0.5)]
            if pk_i:
                fp = float(cv["f_all"][max(pk_i, key=lambda i: mag[i])])
                need = int(np.ceil(nskip * cv["df"] / max(fp / 2, 1e-9)))
                skip_note = msg(f"A análise modal começa em {fmin:.1f} Hz: as primeiras {nskip} linhas (Δf = {cv['df']:.3g} Hz) de uma "
                                f"receptância convertida são ruído e ficam de fora, e com elas o pico em {fp:.1f} Hz. Use um bloco "
                                f"{need}× maior (Δf menor) para analisá-lo.",
                                f"The modal analysis starts at {fmin:.1f} Hz: the first {nskip} lines (Δf = {cv['df']:.3g} Hz) of a "
                                f"converted receptance are noise and are left out, and with them the peak at {fp:.1f} Hz. Use a block "
                                f"{need}× longer (smaller Δf) to analyse it.")
    f = cv["f_all"][keep]
    rows: List[Tuple[str, str]] = []
    refs: List[Tuple[str, str]] = []
    for rk, rn, ck, cn in cv["pairs"]:
        if rk not in [r[0] for r in rows]:
            rows.append((rk, rn))
        if ck not in [c[0] for c in refs]:
            refs.append((ck, cn))
    roving = len(rows) == 1 and len(refs) > 1
    fixed_many = _roving_fixed_sensors(cv) if not roving else None
    if fixed_many:
        # roving hammer with several fixed sensors (#266): the hammer moved over N points (one file each) and the same M
        # sensors recorded every hit. By reciprocity the N hit points are the shape's points and the M sensors the
        # references: an N x M matrix, so the M sensors are M references of one consistent model (the N·M x 1 column
        # mixed sensor and hit point in its rows)
        rows, refs, pairs_in = fixed_many
    elif roving:
        # roving hammer (#239): one fixed response, the hammer moved over N points. By reciprocity (H_pq = H_qp) the N
        # hit points are the shape's points and the fixed response is the one reference, so the shape has N points and
        # the limit of 8 references does not apply.
        pairs_in = [(ck, cn, rk, rn) for rk, rn, ck, cn in cv["pairs"]]
        rows, refs = refs, rows
    else:
        pairs_in = list(cv["pairs"])
    if len(rows) > MAX_MODAL_ROWS or len(refs) > MAX_MODAL_REFS:
        raise FrfError(msg(f"A análise modal aceita até {MAX_MODAL_ROWS} respostas e {MAX_MODAL_REFS} referências. Escolha menos canais.",
                           f"Modal analysis takes up to {MAX_MODAL_ROWS} responses and {MAX_MODAL_REFS} references. Choose fewer channels."))
    H = np.full((len(rows), len(refs), len(f)), np.nan + 0j)
    rindex = {r[0]: k for k, r in enumerate(rows)}
    cindex = {c[0]: k for k, c in enumerate(refs)}
    for (rk, _, ck, _), Hc in zip(pairs_in, cv["H"]):
        H[rindex[rk], cindex[ck]] = _convert(Hc, cv["f_all"], resp_type, "displacement")[keep] if resp_type != "none" else Hc[keep]
    if np.isnan(H.real).any():
        raise FrfError(msg("A matriz de FRFs está incompleta: cada resposta precisa de uma FRF para cada referência. "
                           "Marque as mesmas respostas para todas as referências.",
                           "The FRF matrix is incomplete: every response needs an FRF for every reference. "
                           "Mark the same responses for every reference."))
    nodes = []
    for k, (rk, rn) in enumerate(rows):
        ch = cv["channels"].get(rk)
        nodes.append(ch.node if ch is not None and ch.node else (rk if ":" in rk else ""))
    ref_nodes = [""] * len(refs)
    # roving hammer with one force per file (#270): the point of the shape is where the hammer hit, the node of the
    # file's force, and the fixed sensor is the reference. Without this a UFF export put every FRF and every mode shape
    # on the accelerometer's one node
    force_node = {e.rsplit("_", 1)[0]: cv["channels"][e].node for e in (p.get("excitations") or [])
                  if e in cv["channels"] and cv["channels"][e].node}
    by_file = bool(cv["pairs"]) and all(ck == "by-file" for _, _, ck, _ in cv["pairs"])
    if fixed_many:
        nodes = [force_node.get(fk, "") for fk, _ in rows]
        # each sensor's node, read from the first file's channel in that column
        col_key = {rk.rsplit("_", 1)[1]: rk for rk, _, _, _ in cv["pairs"] if rk.rsplit("_", 1)[0] == rows[0][0]}
        for j, (ck, _) in enumerate(refs):
            ch = cv["channels"].get(col_key.get(ck.split(":", 1)[1], ""))
            ref_nodes[j] = ch.node if ch is not None and ch.node else ""
    elif by_file and len(set(nodes)) == 1 and nodes[0] and len(force_node) == len(rows):
        fixed = nodes[0]
        nodes = [force_node.get(rk.rsplit("_", 1)[0], "") for rk, _ in rows]
        if len(set(nodes)) == len(nodes):
            ref_nodes = [fixed]
        else:
            nodes = [fixed] * len(rows)
    warnings = list(cv["warnings"]) + ([skip_note] if skip_note else [])
    if fixed_many:
        warnings.append(msg(f"Martelo itinerante com {len(refs)} sensores fixos: {len(rows)} pontos de impacto (um arquivo cada). "
                            "Pela reciprocidade os pontos de impacto são os pontos da forma modal e cada sensor fixo é uma referência "
                            f"({', '.join(c[1] for c in refs)}). Num ensaio com acelerômetros itinerantes (força fixa), use 'Aleatório / contínuo' "
                            "ou marque uma só força.",
                            f"Roving hammer with {len(refs)} fixed sensors: {len(rows)} hit points (one file each). By reciprocity "
                            "the hit points are the points of the mode shape and each fixed sensor is a reference "
                            f"({', '.join(c[1] for c in refs)}). In a roving accelerometer test (fixed force), use 'Random / "
                            "continuous' or mark a single force."))
    if roving:
        warnings.append(msg(f"Martelo itinerante: uma resposta fixa e {len(rows)} pontos de impacto. Pela reciprocidade (H_pq = H_qp) "
                            "os pontos de impacto são os pontos da forma modal e a resposta fixa é a referência.",
                            f"Roving hammer: one fixed response and {len(rows)} hit points. By reciprocity (H_pq = H_qp) the hit "
                            "points are the points of the mode shape and the fixed response is the reference."))
    from processing import modal as md
    W = md.frf_weights(f, H)
    coh = [c for c in cv["C"] if c is not None]
    cw = None
    if coh:
        # lines where the coherence is low (sensor noise near 0 Hz, antiresonances) count less in the fits and in their
        # error (#243): weight x median coherence of the FRFs, smoothed over 5 lines
        cm = np.convolve(np.median(np.array(coh), axis=0), np.ones(5) / 5, mode="same")[keep]
        cw = np.clip(cm, 0.01, 1.0)
        W = W * cw[None, :]
        note = h2_note(f, cm, cv["estimator"])
        if note:
            warnings.append(note)
    return {"force_hz": cv.get("force_hz"), "f_nyq": float(cv["f_all"][-1]), "f": f, "H": H, "W": W, "coh_w": cw, "rows": rows, "refs": refs, "nodes": nodes, "ref_nodes": ref_nodes, "exp_decay": cv["exp_decay"],
            "warnings": warnings, "roving": roving, "resp_type": resp_type, "fmin": fmin, "fmax": fmax}


def _thin(f: np.ndarray, H: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    step = int(np.ceil(len(f) / MAX_MODAL_LINES))
    return (f[::step], H[:, :, ::step]) if step > 1 else (f, H)


RESOLUTION_MIN_LINES = 4.0      # spectral lines a mode's half-power band needs for its damping to hold (#237), Welch + Hann
RESOLUTION_MIN_LINES_EXP = 2.0  # with an exponential window (impact) the response has died out inside the block: no leakage,
                                # only enough lines across the windowed peak are needed


def min_lines(k: float) -> float:
    return RESOLUTION_MIN_LINES_EXP if k > 0 else RESOLUTION_MIN_LINES


def resolution_lines(fn: float, zeta: float, df: float, k: float = 0.0) -> float:
    """Spectral lines inside a mode's half-power band as the FRF shows it: 2·ζ·fn wide, plus k/π with an exponential window
    of decay rate k (1/s)."""
    return (2.0 * zeta * fn + max(k, 0.0) / np.pi) / max(df, 1e-12)


def resolution_note(fn: float, zeta: float, df: float, k: float = 0.0) -> Optional[str]:
    """Warning for a mode whose half-power band holds under min_lines(k) lines: leakage and the window widen the peak, so the
    fitted damping comes out too high (+30 % to +600 % in the modal ground-truth suite), whatever the method."""
    n = resolution_lines(fn, zeta, df, k)
    need = min_lines(k)
    if n >= need:
        return None
    df_need = (2.0 * zeta * fn + max(k, 0.0) / np.pi) / need
    t_need = 1.0 / max(df_need, 1e-12)
    return msg(f"{fn:.2f} Hz: a banda de meia potência tem só {n:.1f} linhas (Δf = {df:.3g} Hz); o amortecimento sai alto e a forma modal perde precisão. "
               f"Use Δf ≤ {df_need:.2g} Hz, um bloco de pelo menos {t_need:.3g} s.",
               f"{fn:.2f} Hz: the half-power band holds only {n:.1f} lines (Δf = {df:.3g} Hz); the damping comes out high and the mode shape loses precision. "
               f"Use Δf ≤ {df_need:.2g} Hz, a block of at least {t_need:.3g} s.")


SUGGEST_CONTRIBUTION = (0.2, 1.5)
WEAK_MODE_ORDERS = 8     # a pole under the contribution floor is still suggested from this many stable orders up ...
WEAK_MODE_SHARE = 0.7    # ... when its term explains this share of what the other terms leave around it (#244)   # share of the FRFs a suggested pole must explain around its own frequency (#238)


WEAK_MODE_MPC = 0.5      # ... and its shape is not a scatter of phases (MPC 0.04 for a noise pole in a 64 x 4 test)
LOW_MPC = 0.5            # under this, a lightly damped mode's shape is called doubtful even with no close neighbour
CLOSE_MODE_MPC = 0.8     # a shape this complex beside a mode inside the half-power bands is called mixed (#254)


SCREEN_MAX_LINES = 1200   # the screening of the suggestion fits on at most about this many lines (#256)
SCREEN_MAX_S = 20.0       # ... and stops trying candidates after this long, saying so


def screen_lines(f: np.ndarray, sug: List[Dict[str, Any]], max_lines: int = SCREEN_MAX_LINES) -> np.ndarray:
    """Lines the screening fits on: every line within 4 half-power bands (at least 4 lines) of a candidate pole, where the
    contributions are read, and an even share of the others, for the residual terms and the rest of the band (#256: the
    screening of 40 candidates on 4000 lines x 40 x 3 FRFs took minutes)."""
    n = len(f)
    if n <= max_lines:
        return np.arange(n)
    df = float(f[1] - f[0])
    near = np.zeros(n, bool)
    for s in sug:
        bw = max(4 * s["zeta"] * s["fn_hz"], 4 * df)
        near |= np.abs(f - s["fn_hz"]) <= bw
    rest = np.flatnonzero(~near)
    k = max(0, max_lines - int(near.sum()))
    if len(rest) > k > 0:
        rest = rest[np.linspace(0, len(rest) - 1, k).round().astype(int)]
    elif k == 0:
        rest = rest[np.linspace(0, len(rest) - 1, min(len(rest), max_lines // 4)).round().astype(int)]
    return np.union1d(np.flatnonzero(near), rest)


def _screen_suggested(mx: Dict[str, Any], sug: List[Dict[str, Any]], k: float) -> List[Dict[str, Any]]:
    """Drops computational poles from the suggestion (#238), keeping the reason of each pole that stays. The chains are taken
    from the longest (the most orders) down; a pole joins when, fitted together with the poles already kept, its term
    explains 20-150 % of the measured FRFs around its frequency and no kept pole leaves that range. A pole that adds nothing
    (a few per cent) is computational; a pole whose term goes far past the FRF cancels against a neighbour (two poles for one
    mode); so does a pole inside a kept pole's half-power band with the same participation vector. A pole whose response (fn ± 3·ζ·fn) reaches past the analysis band with more than 10 % damping or under half of
    the FRFs explained only bends the band's edge. Every pole stays in the diagram; the user can still pick it."""
    from processing import modal as md
    lo, hi = SUGGEST_CONTRIBUTION
    keep = screen_lines(mx["f"], sug)
    # one weight for every output (their RMS): the screening only decides which poles join, and a shared weight solves
    # every output at once (#256); the fit itself keeps each output's weights
    f, H, Wl = mx["f"][keep], mx["H"][:, :, keep], np.sqrt(np.mean(mx["W"][:, keep] ** 2, axis=0))
    kept: List[Dict[str, Any]] = []
    share: List[float] = []

    def attempt(new: List[Dict[str, Any]]) -> Tuple[Optional[List[Dict[str, Any]]], Optional[np.ndarray]]:
        """The kept list with the poles `new` added, or None, and the contributions of the trial."""
        trial = kept + new
        lam = np.array([complex(q["lambda_re"] - k, q["lambda_im"]) for q in trial])
        Rres, synth = md.lsfd(f, H, lam, W=Wl, L=_participation(trial, H.shape[1]))
        c = md.contribution(f, H, lam, Rres)
        nk = len(kept)
        # inside the half-power band of a kept pole with the same participation: a second pole for the same mode. With one
        # reference the participation tells nothing, and the shapes decide (#264: 80.0 and 80.4 Hz, 0.5 % apart, two stable
        # columns, the second left out): a second pole of one mode has its shape (MAC over DUP_SHAPE_MAC)
        Ps, Lp = md.shapes(Rres)
        for t in range(nk, len(trial)):
            s = trial[t]
            # ... or with the same shape (#264: four references gave 98.231 + 98.243 Hz different participations)
            if any(abs(s["fn_hz"] - q["fn_hz"]) < max(s["zeta"] * s["fn_hz"], q["zeta"] * q["fn_hz"])
                   and (((Lp.shape[0] == 1 or md.mac(Lp[:, t], Lp[:, j])[0, 0] > 0.9)
                         and (Ps.shape[0] < 3 or md.mac(Ps[:, t], Ps[:, j])[0, 0] > DUP_SHAPE_MAC))
                        or (Ps.shape[0] >= 3 and md.mac(Ps[:, t], Ps[:, j])[0, 0] > DUP_SAME_MAC))
                   for j, q in enumerate(trial[:t])):
                return None, c
        out = list(kept)
        own = None
        for t in range(nk, len(trial)):
            s = trial[t]
            weak = False
            inside = any(abs(s["fn_hz"] - q["fn_hz"]) < max(s["zeta"] * s["fn_hz"], q["zeta"] * q["fn_hz"])
                         for j, q in enumerate(trial) if j != t)
            if c[t] < lo and s["orders_stable"] >= WEAK_MODE_ORDERS and not inside:
                # a weak mode beside a strong one (#244): little of the FRF, but most of what the other terms leave, in a
                # long stable column. Kept, and flagged as weak. Not inside another pole's half-power band: there a second
                # pole of the same mode fits what the first leaves just as well (#247, beam: 19.95 beside 20 Hz)
                own = md.own_share(f, H, lam, Rres, synth) if own is None else own
                # and a shape, not a scatter of phases (#254: noise poles of a 64 x 4 test read MPC 0.04, MAC 0.007)
                weak = bool(own[t] >= WEAK_MODE_SHARE and md.mpc(Ps[:, t]) >= WEAK_MODE_MPC)
            if not (lo <= c[t] <= hi or weak):
                return None, c
            reach = 3 * s["zeta"] * s["fn_hz"]
            edge = s["fn_hz"] - reach < mx["fmin"] or s["fn_hz"] + reach > mx["fmax"]
            if edge and (s["zeta"] > 0.1 or c[t] < 0.5):
                return None, c
            out.append({**s, "weak": weak})
        strong = np.array([not q.get("weak") for q in kept], bool)
        if nk and (np.any(c[:nk][strong] < lo) or np.any(c[:nk] > hi)):
            return None, c
        return out, c

    order = sorted(sug, key=lambda d: -d["orders_stable"])
    used: set = set()
    todo = list(range(len(order)))
    t_end = time.monotonic() + SCREEN_MAX_S
    tried: set = set()
    while todo and time.monotonic() < t_end:
        # a pole tried before the modes around it are in the model can read too little (alone, a weighted fit over a wide
        # band gives its term to the other modes: 11 % for a real mode of the impact test, #246); the poles turned down are
        # tried again while the previous pass kept any
        left: List[int] = []
        for i in todo:
            if i in used:
                continue
            if time.monotonic() > t_end:
                left.append(i)
                continue
            tried.add(i)
            s = order[i]
            res, c = attempt([s])
            if res is None and c is not None and c[-1] > hi:
                # one pole standing for two close modes overshoots the FRF (#243: with the weighted fit two modes 2 % apart
                # read 160 %): try it with its nearest neighbour among the candidates
                near = [j for j, q in enumerate(order) if j != i and j not in used
                        and abs(q["fn_hz"] - s["fn_hz"]) < max(3 * q["zeta"] * q["fn_hz"], 3 * s["zeta"] * s["fn_hz"], 0.05 * s["fn_hz"])]
                for j in sorted(near, key=lambda j: abs(order[j]["fn_hz"] - s["fn_hz"])):
                    res, c = attempt([s, order[j]])
                    if res is not None:
                        used.add(j)
                        break
            if res is not None:
                kept, share = res, [float(v) for v in c]
                used.add(i)
            else:
                left.append(i)
        todo = left if len(left) < len(todo) and len(kept) > 0 else []
    if time.monotonic() >= t_end:
        mx["screen_untried"] = sorted(order[i]["fn_hz"] for i in range(len(order)) if i not in tried and i not in used)
    out = [{**q, "contribution": round(v, 3)} for q, v in zip(kept, share)]
    return sorted(out, key=lambda d: d["fn_hz"])


def _participation(poles: List[Dict[str, Any]], Ni: int) -> Optional[np.ndarray]:
    """The participation factors (Ni x Nm) the poles carry from the diagram, when every pole has one of the right size
    (several references only); else None, and the residues are fitted free."""
    if Ni < 2:
        return None
    cols = []
    for q in poles:
        v = q.get("participation")
        try:
            a = np.array([complex(float(x[0]), float(x[1])) for x in v]) if v else None
        except (TypeError, ValueError, IndexError):
            a = None
        if a is None or a.shape != (Ni,) or not np.all(np.isfinite(a)) or np.linalg.norm(a) == 0:
            return None
        cols.append(a)
    return np.array(cols).T


AUTO_PEAK_PROMINENCE_DB = 6.0   # a peak of the indicator this prominent ...
AUTO_PEAK_RANGE_DB = 40.0       # ... and within this of the highest one counts as a mode for the automatic band (#252)
AUTO_PEAK_CLEAR_DB = 10.0       # a peak this prominent counts at any level (a 5 kHz mode 50 dB under a 250 Hz one)
AUTO_BAND_MARGIN = 2.0          # the automatic band ends this far above the last such peak (a heavily damped mode
                                # can hide in the skirt of the one below it: 140 Hz at 5.5 % beside 98.7 Hz) ...
AUTO_BAND_CUT_FROM = 2.5        # ... and is cut only when the band reaches past this many times that peak
AUTO_BAND_MARGIN_THIN = 1.5     # a band with more lines than MAX_MODAL_LINES ends this far above it
AUTO_CUT_WARN_DB = 30.0        # a cut is said when the indicator above it comes within this of the top
AUTO_WEAK_PEAK_DB = 1.0        # ... or above a bump this small where the coherence is 0.8 or more (a heavily damped mode)
AUTO_ORDER_PER_MODE = 4         # and the order is at least this many per mode and reference, plus AUTO_ORDER_EXTRA
AUTO_ORDER_EXTRA = 8
AUTO_ORDER_PER_DECADE = 12      # and this many more per decade the peaks span (a 50 Hz - 5 kHz band needed 48 for 4 modes)


def peak_width_lines(f: np.ndarray, H: np.ndarray, W: Optional[np.ndarray], fp: float, receptance: bool) -> int:
    """Lines of the indicator peak at fp within 3 dB of its top (the line itself counts)."""
    lv = indicator_level(f, H, W, receptance)
    i = int(np.argmin(np.abs(f - fp)))
    lo = hi = i
    while lo > 0 and lv[lo - 1] >= lv[i] - 3.0:
        lo -= 1
    while hi + 1 < len(lv) and lv[hi + 1] >= lv[i] - 3.0:
        hi += 1
    return hi - lo + 1


def cmif_db(f: np.ndarray, H: np.ndarray, W: Optional[np.ndarray], receptance: bool) -> np.ndarray:
    """Complex mode indicator function (#263): the singular values of the FRF matrix (rows x references) at each line,
    squared, in dB, as mobility and times the coherence weight like the indicator. (min(No, Ni), Nf), largest first.
    Two modes at one frequency give a peak in the first and in the second curve; the sum of |H|^2 shows one."""
    HW = H if W is None else H * W[None, None, :]
    if receptance:
        HW = HW * (2 * np.pi * f)[None, None, :]
    s = np.linalg.svd(np.moveaxis(HW, 2, 0), compute_uv=False)          # (Nf, min(No, Ni))
    return 10 * np.log10(np.maximum(s.T ** 2, 1e-300))


def cmif_missed(f: np.ndarray, cm: np.ndarray, W: Optional[np.ndarray], suggested: List[Dict[str, Any]]) -> List[Tuple[float, int, int]]:
    """Frequencies where the CMIF shows more modes than the suggestion has (#263): a peak of the k-th singular value
    (k >= 2) at least CMIF_PROMINENCE_DB prominent, within CMIF_RANGE_DB of the first curve there, where the coherence
    is 0.5 or more, with fewer than k suggested poles within max(2 %, 3 lines). (frequency, modes seen, poles there)."""
    if cm.shape[0] < 2 or len(f) < 8:
        return []
    df = float(f[1] - f[0])
    out: List[Tuple[float, int, int]] = []
    for k in range(1, cm.shape[0]):
        pk, pp = sps.find_peaks(cm[k], prominence=CMIF_PROMINENCE_DB, distance=3)
        for q, pr in zip(pk, pp["prominences"]):
            if not 2 <= q <= len(f) - 3 or cm[k][q] < cm[0][q] - CMIF_RANGE_DB or cm[k][q] < float(np.max(cm[0])) - CMIF_TOP_DB:
                continue
            if W is not None and W[q] < 0.5:
                continue
            fq = float(f[q])
            tol = max(0.02 * fq, 3 * df)
            have = sum(abs(s["fn_hz"] - fq) < tol for s in suggested)
            if have < k + 1 and not any(abs(fq - o[0]) < tol for o in out):
                out.append((fq, k + 1, have))
    return sorted(out)


CMIF_PROMINENCE_DB = 12.0   # a peak of a lower singular value this prominent ...
CMIF_RANGE_DB = 25.0        # ... within this of the first one at its line ...
CMIF_TOP_DB = 30.0          # ... and of the highest peak of the first one is one more mode there


def indicator_level(f: np.ndarray, H: np.ndarray, W: Optional[np.ndarray], receptance: bool) -> np.ndarray:
    """The mode indicator in dB: sum of |H W|^2 as mobility (a receptance times omega^2)."""
    HW = H if W is None else H * W[None, None, :]
    p2 = np.sum(np.abs(HW) ** 2, axis=(0, 1)) * ((2 * np.pi * f) ** 2 if receptance else 1.0)
    return 10 * np.log10(np.maximum(p2, 1e-300))


def indicator_peaks(f: np.ndarray, H: np.ndarray, W: Optional[np.ndarray], receptance: bool,
                    prominence_db: float, range_db: float, clear_db: Optional[float] = None) -> List[Tuple[float, float]]:
    """Peaks of the mode indicator: the sum of |H|^2 as mobility (a receptance times omega^2, so the modes of a wide band
    stand at like heights and the noise near 0 Hz does not), times W, the median coherence (a peak of noise where the
    coherence is poor counts little). (frequency, prominence dB) of each peak at least `prominence_db` prominent and
    within `range_db` of the highest one, or at least `clear_db` prominent at any level where the coherence is 0.5 or
    more (the noise floor above the last mode of a 12-mode chain had peaks of 10 dB at coherence 0.05-0.1)."""
    if len(f) < 8:
        return []
    mif = indicator_level(f, H, W, receptance)
    pk, pp = sps.find_peaks(mif, prominence=prominence_db, distance=3)
    if not len(pk):
        return []
    top = float(np.max(mif[pk]))
    return [(float(f[q]), float(pr)) for q, pr in zip(pk, pp["prominences"])
            if (mif[q] >= top - range_db or (clear_db is not None and pr >= clear_db and (W is None or W[q] >= 0.5)))
            and 2 <= q <= len(f) - 3]


def _modal_band(mx: Dict[str, Any], p: Dict[str, Any]) -> Dict[str, Any]:
    """The matrix the modal analysis works on. With the automatic band (the default, #252) the band ends AUTO_BAND_MARGIN
    above the last clear peak of the indicator, and `auto` says what was chosen: a band up to the Nyquist frequency with
    the modes in its lowest part makes the pLSCF spend its order on lines with no mode and lose them (a 12-mode chain
    read 0 of 12 at order 32 and at 64 with the band to 1024 Hz; 12 of 12 to 250 Hz). The same band is used by the
    diagram, the fit and the export, so the poles and the residues agree."""
    m = p.get("modal") or {}
    out = dict(mx)
    out["auto"] = None
    if not m.get("auto", True) or len(mx["f"]) < 16:
        return out
    pk = indicator_peaks(mx["f"], mx["H"], mx.get("coh_w"), mx["resp_type"] != "none", AUTO_PEAK_PROMINENCE_DB, AUTO_PEAK_RANGE_DB,
                         AUTO_PEAK_CLEAR_DB)
    if not pk:
        return out
    df = float(mx["f"][1] - mx["f"][0])
    fhi = float(mx["f"][-1])
    # a range the user typed is kept; one typed at the Nyquist frequency (or above) is no limit
    user_fmax = p.get("fmax") is not None and float(p["fmax"]) < 0.99 * float(mx.get("f_nyq", fhi))
    if user_fmax:
        pass    # a range the user typed is kept (#260): only the order is raised
    elif fhi > AUTO_BAND_CUT_FROM * pk[-1][0]:
        fhi = max(AUTO_BAND_MARGIN * pk[-1][0], pk[-1][0] + 20 * df)
    elif len(mx["f"]) > MAX_MODAL_LINES and fhi > AUTO_BAND_MARGIN_THIN * pk[-1][0]:
        # a band thinned for the diagram: every line above the modes widens the step at the modes (10 and 50 Hz of a
        # 10 Hz - 5 kHz chain were lost with the band to 7.8 kHz, found with it to 7.5 kHz)
        fhi = max(AUTO_BAND_MARGIN_THIN * pk[-1][0], pk[-1][0] + 20 * df)
    reason = "peaks"
    anchor = float(pk[-1][0])
    if not user_fmax and mx.get("force_hz") and pk[-1][0] < mx["force_hz"] < fhi:
        fhi, reason = float(mx["force_hz"]), "force"      # the hammer hardly excites above its -20 dB frequency
    if not user_fmax and fhi < float(mx["f"][-1]) - df and reason == "peaks":
        # heavily damped modes stand out little in the indicator: with 10-15 % damping the band was cut at 60 Hz and 4
        # of 5 modes were lost (#260). A bump of AUTO_WEAK_PEAK_DB where the coherence is good also counts for the band
        coh = mx.get("coh_w")
        weak = [q for q in indicator_peaks(mx["f"], mx["H"], coh, mx["resp_type"] != "none", AUTO_WEAK_PEAK_DB, 1e9)
                if q[0] > pk[-1][0] and (coh is None or coh[min(int(np.searchsorted(mx["f"], q[0])), len(coh) - 1)] >= 0.8)]
        if weak:
            last = weak[-1][0]
            anchor = last
            fhi = min(float(mx["f"][-1]), max(AUTO_BAND_MARGIN * last, last + 20 * df))
            reason = "weak"
    n_peaks = len(pk)
    decades = float(np.log10(pk[-1][0] / pk[0][0])) if pk[0][0] > 0 else 0.0
    order = AUTO_ORDER_PER_MODE * int(np.ceil(n_peaks / max(mx["H"].shape[1], 1))) + AUTO_ORDER_EXTRA \
        + int(np.ceil(AUTO_ORDER_PER_DECADE * decades))
    cut = fhi < float(mx["f"][-1]) - df
    if cut:
        sel = mx["f"] <= fhi
        out.update(f=mx["f"][sel], H=mx["H"][:, :, sel], W=mx["W"][:, sel],
                   coh_w=None if mx.get("coh_w") is None else mx["coh_w"][sel], fmax=float(mx["f"][sel][-1]))
    near_top = False
    if cut:
        # the response left out still matters when the indicator above the cut comes within AUTO_CUT_WARN_DB of the
        # strongest peak: then a heavily damped mode may hide there and the cut is said (#260)
        lv = indicator_level(mx["f"], mx["H"], mx.get("coh_w"), mx["resp_type"] != "none")
        hi_part = lv[mx["f"] > fhi]
        near_top = bool(len(hi_part) and float(np.max(hi_part)) >= float(np.max(lv)) - AUTO_CUT_WARN_DB)
    out["auto"] = {"fmax_hz": float(out["f"][-1]), "cut": bool(cut), "peaks": n_peaks, "order": int(order), "reason": reason,
                   "last_peak_hz": float(anchor), "near_top": near_top}
    return out


UNSUGGESTED_PROMINENCE_DB = 10.0   # an indicator peak this prominent ...
UNSUGGESTED_RANGE_DB = 30.0        # ... and within this of the highest one, with no suggested pole, is named (#246)
UNSUGGESTED_LEAK_DB = 15.0     # a peak this prominent, with poles there, is a mode even where the coherence is poor (leakage)
UNSUGGESTED_ALONE_DB = 15.0        # a peak this prominent is named even with no pole of the diagram near it


def unsuggested_peaks(f: np.ndarray, H: np.ndarray, W: Optional[np.ndarray], suggested: List[Dict[str, Any]],
                      orders: List[Dict[str, Any]], receptance: bool) -> List[float]:
    """Clear peaks of the mode indicator with no suggested pole near them (2 % or 3 lines) but with poles of the diagram
    there in at least 3 of the 5 highest orders: modes the suggestion missed, most often because their poles still drift
    at the highest order (#246). The indicator is the sum of |H|^2 as mobility (a receptance times omega^2, so the modes
    of a wide band stand at like heights and the noise near 0 Hz does not), times W, the median coherence. A peak of
    UNSUGGESTED_ALONE_DB or more is named even with no pole there: the order is too low to hold it."""
    if len(f) < 8:
        return []
    df = float(f[1] - f[0])
    last = orders[-5:]
    out = []
    for fq, prom in indicator_peaks(f, H, W, receptance, UNSUGGESTED_PROMINENCE_DB, UNSUGGESTED_RANGE_DB):
        tol = max(0.02 * fq, 3 * df)
        seen = sum(any(abs(v - fq) < tol for v in o["fn_hz"]) for o in last)
        # a peak where the coherence is poor is noise in the FRF, not a mode the order missed (#257); unless it stands far out and the
        # highest orders have a pole there: lines too coarse for the damping leak, and the coherence falls at the mode itself
        if (W is not None and W[min(int(np.searchsorted(f, fq)), len(f) - 1)] < 0.5
                and not (prom >= UNSUGGESTED_LEAK_DB and seen >= min(3, len(last)))):
            continue
        if (seen >= min(3, len(last)) or prom >= UNSUGGESTED_ALONE_DB) and not any(abs(s["fn_hz"] - fq) < tol for s in suggested):
            out.append(fq)
    return out


def modal_stabilization(session_id: str, p: Dict[str, Any]) -> Dict[str, Any]:
    from processing import modal as md
    mx = _modal_band(_matrix(session_id, p), p)
    m = p.get("modal") or {}
    max_order = int(min(max(int(m.get("max_order", 32)), 2), MAX_MODAL_ORDER))
    asked_order = max_order
    if mx["auto"]:
        # enough order for the peaks the band holds (#252: one reference needs 2 orders per mode, and noise more)
        max_order = int(min(max(max_order, mx["auto"]["order"]), MAX_MODAL_ORDER))
    f, H = _thin(mx["f"], mx["H"])
    # the poles come from unit weights: frf_weights made the pLSCF lose the lowest modes of a wide band (they hold few
    # lines); the residues, shapes and the screening of the suggestion use the weights (#243)
    st = md.stabilization(f, H, max_order)
    k = mx["exp_decay"]
    if k > 0:                      # undo the damping the exponential window added: lambda_re + k
        for o in st["orders"]:
            lam = np.array(o["lambda_re"]) + k + 1j * np.array(o["lambda_im"])
            fn, z = md.fn_zeta(lam)
            o["zeta"] = [float(v) for v in z]
            o["fn_hz"] = [float(v) for v in fn]
            o["lambda_re"] = [float(v) for v in lam.real]
    mif = np.sum(np.abs(mx["H"]) ** 2, axis=(0, 1))
    warnings = list(mx["warnings"])
    sug = _screen_suggested(mx, md.suggest(st["orders"], st["participation"], twins=True), k)
    df = float(mx["f"][1] - mx["f"][0]) if len(mx["f"]) > 1 else 0.0
    if mx.get("screen_untried"):
        warnings.append(msg(f"A triagem da sugestão parou depois de {SCREEN_MAX_S:g} s: {len(mx['screen_untried'])} coluna(s) "
                            "estável(is) não foram testadas e ficaram fora da sugestão. Estreite a banda ou escolha os polos no diagrama.",
                            f"The screening of the suggestion stopped after {SCREEN_MAX_S:g} s: {len(mx['screen_untried'])} stable "
                            "column(s) were not tested and were left out of the suggestion. Narrow the band or pick the poles in the diagram."))
    missed = unsuggested_peaks(mx["f"], mx["H"], mx.get("coh_w"), sug, st["orders"], mx["resp_type"] != "none")
    if missed:
        hz = ", ".join(f"{v:.1f}" for v in missed[:8]) + (" …" if len(missed) > 8 else "")
        more = max_order < MAX_MODAL_ORDER
        nxt = min(MAX_MODAL_ORDER, 2 * max_order)
        head_pt = "Nenhum polo sugerido" if not sug else f"{len(missed)} pico(s) do indicador sem polo sugerido"
        head_en = "No pole suggested" if not sug else f"{len(missed)} peak(s) of the indicator with no suggested pole"
        # a band around the peaks left out: the advice that works (#252: raising the order alone did not, for a 12-mode
        # chain in a band four times too wide)
        blo, bhi = max(float(mx["f"][0]), 0.7 * min(missed)), min(float(mx["f"][-1]), 1.5 * max(missed))
        do_pt = (f"estreite a 'Faixa de frequência' para cerca de {blo:.0f}–{bhi:.0f} Hz" + (f" ou suba a ordem máxima (por exemplo para {nxt})" if more else ""))
        do_en = (f"narrow the 'Frequency range' to about {blo:.0f}-{bhi:.0f} Hz" + (f" or raise the maximum order (to {nxt}, say)" if more else ""))
        # a peak one or two lines wide is a mode the block cannot resolve: then the advice is a longer block (#265: with
        # Δf = 6.25 Hz and ζ = 1 % the advice to narrow the band did nothing)
        sharp = [v for v in missed if peak_width_lines(mx["f"], mx["H"], mx.get("coh_w"), v, mx["resp_type"] != "none") <= 2]
        if sharp:
            hzs = ", ".join(f"{v:.1f}" for v in sharp[:8])
            do_pt = f"use um bloco pelo menos 4× maior (Δf = {df:.3g} Hz agora: os picos em {hzs} Hz ocupam 1 ou 2 linhas); ou {do_pt}"
            do_en = f"use a block at least 4× longer (Δf = {df:.3g} Hz now: the peaks at {hzs} Hz take 1 or 2 lines); or {do_en}"
        warnings.append(msg(f"{head_pt} ({hz} Hz): os polos desses modos ainda mudam de uma ordem para a outra, ou aparecem "
                            f"em poucas ordens. Para vê-los estáveis, {do_pt}; ou escolha os polos no diagrama.",
                            f"{head_en} ({hz} Hz): the poles of these modes still move from one order to the next, or appear "
                            f"in few orders. To see them stable, {do_en}; or pick the poles in the diagram."))
    cm = cmif_db(mx["f"], mx["H"], mx.get("coh_w"), mx["resp_type"] != "none") if mx["H"].shape[1] >= 2 else None
    extra = cmif_missed(mx["f"], cm, mx.get("coh_w"), sug) if cm is not None else []
    if extra:
        # with several references the CMIF counts the modes at a frequency (#263): two modes 0.06 % apart made one peak of
        # the indicator and one suggested pole, and the second curve of the CMIF peaked there by 44 dB
        hz = ", ".join(f"{fq:.1f} Hz ({n} modos, {h} polo(s))" for fq, n, h in extra[:6])
        hz_en = ", ".join(f"{fq:.1f} Hz ({n} modes, {h} pole(s))" for fq, n, h in extra[:6])
        warnings.append(msg(f"O CMIF mostra mais modos do que a sugestão tem em {hz}: um valor singular abaixo do primeiro faz pico ali, o "
                            "sinal de dois modos quase na mesma frequência (repetidos ou muito próximos). Escolha no diagrama os dois "
                            "polos dessa coluna (Shift+clique) ou estreite a faixa em torno deles e suba a ordem.",
                            f"The CMIF shows more modes than the suggestion has at {hz_en}: a singular value below the first peaks there, "
                            "the sign of two modes at almost one frequency (repeated or very close). Pick both poles of that column in "
                            "the diagram (Shift+click) or narrow the range around them and raise the order."))
    if len(f) < len(mx["f"]):
        # the diagram ran on every n-th line (#258): a mode whose half-power band is narrower than that step is seen by
        # chance (10 Hz of a 10 Hz - 5 kHz chain came and went with the band edge); say so, with the band that keeps it
        step = int(round((f[1] - f[0]) / df)) if df > 0 else 1
        dft = float(f[1] - f[0])
        thin = sorted({round(s["fn_hz"], 1) for s in sug if resolution_lines(s["fn_hz"], s["zeta"], dft, k) < 1.0}
                      | {round(v, 1) for v in (missed or []) if v < 50 * dft})
        if thin:
            hz = ", ".join(f"{v:.1f}" for v in thin[:8]) + (" …" if len(thin) > 8 else "")
            width = MAX_MODAL_LINES * df
            warnings.append(msg(f"O diagrama usou 1 de cada {step} linhas (Δf = {dft:.3g} Hz) para caber em {MAX_MODAL_LINES} linhas; "
                                f"os modos em {hz} Hz têm banda de meia potência menor que esse passo e podem sumir ou mudar com a "
                                f"faixa. Para vê-los com todas as linhas, use uma faixa de até {width:.0f} Hz de largura em torno deles "
                                "(o ajuste usa todas as linhas).",
                                f"The diagram used 1 line in {step} (Δf = {dft:.3g} Hz) to fit in {MAX_MODAL_LINES} lines; the modes "
                                f"at {hz} Hz have a half-power band narrower than that step and may vanish or change with the range. "
                                f"To see them on every line, use a range at most {width:.0f} Hz wide around them (the fit uses every line)."))
    coarse = [s for s in sug if df > 0 and resolution_lines(s["fn_hz"], s["zeta"], df, k) < min_lines(k)]
    if coarse:
        hz = ", ".join(f"{s['fn_hz']:.1f}" for s in coarse)
        # how much longer (#265): the worst mode to min_lines lines, as a power of two
        need = max(min_lines(k) / max(resolution_lines(s["fn_hz"], s["zeta"], df, k), 1e-6) for s in coarse)
        times = int(2 ** np.ceil(np.log2(max(need, 1.0001))))
        warnings.append(msg(f"Resolução grossa para {len(coarse)} modo(s) ({hz} Hz): poucas linhas na banda de meia potência, "
                            f"o amortecimento sai alto e um modo pode aparecer partido em dois polos. Use um bloco {times}× maior "
                            f"(Δf = {df:.3g} Hz agora, {df / times:.3g} Hz com ele).",
                            f"Coarse resolution for {len(coarse)} mode(s) ({hz} Hz): few lines in the half-power band, the damping "
                            f"comes out high and a mode can show as two poles. Use a block {times}× longer (Δf = {df:.3g} Hz "
                            f"now, {df / times:.3g} Hz with it)."))
    a = mx["auto"]
    if a and a["cut"] and a.get("near_top"):
        # the automatic band is said, with how to undo it (#260)
        why_pt = (f"até onde o espectro da força caiu 20 dB" if a["reason"] == "force"
                  else f"a {a['fmax_hz'] / a['last_peak_hz']:.1f}× o último pico do indicador ({a['last_peak_hz']:.1f} Hz)")
        why_en = (f"up to where the force spectrum fell 20 dB" if a["reason"] == "force"
                  else f"at {a['fmax_hz'] / a['last_peak_hz']:.1f}× the indicator's last peak ({a['last_peak_hz']:.1f} Hz)")
        warnings.append(msg(f"A banda automática terminou a análise modal em {a['fmax_hz']:.0f} Hz, {why_pt}. Modos muito amortecidos "
                            "quase não fazem pico: se há modos acima, digite o fim da 'Faixa de frequência' ou desligue 'Banda e ordem auto.'.",
                            f"The automatic band ended the modal analysis at {a['fmax_hz']:.0f} Hz, {why_en}. Heavily damped modes "
                            "hardly make a peak: if there are modes above, type the end of the 'Frequency range' or turn off 'Auto band and order'."))
    if mx["resp_type"] == "none":
        warnings.append(msg("O tipo de resposta é 'Não especificado': as formas modais usam a FRF como ela está. Escolha "
                            "aceleração, velocidade ou deslocamento para ajustar sobre a receptância.",
                            "Response type is 'Not specified': the mode shapes use the FRF as it is. Pick acceleration, "
                            "velocity or displacement to fit on the receptance."))
    return {
        "orders": st["orders"], "suggested": sug, "max_order": max_order,
        "n_inputs": st["n_inputs"], "n_outputs": st["n_outputs"],
        "freqs": np.round(mx["f"], 4).tolist(), "indicator_db": np.round(10 * np.log10(np.maximum(mif, 1e-300)), 3).tolist(),
        "rows": [r[1] for r in mx["rows"]], "refs": [c[1] for c in mx["refs"]],
        "exp_decay_rate": round(k, 4), "lines_used": int(len(f)), "warnings": warnings,
        "cmif_db": [] if cm is None else np.round(cm[:min(cm.shape[0], 4)], 2).tolist(),
        "cmif_extra_hz": [round(fq, 3) for fq, _, _ in extra],
        "auto": None if not mx["auto"] else {**mx["auto"], "order_used": max_order, "order_asked": asked_order},
    }


def modes_mask(f: np.ndarray, fn: np.ndarray, zeta: np.ndarray, coh: Optional[np.ndarray]) -> np.ndarray:
    """Lines where the fit error tells about the model (#258): within 3 half-power bands (at least 3 lines) of a fitted
    mode, where the coherence is 0.5 or more. Elsewhere the difference is mostly the noise of the measured FRF (an
    antiresonance, the first lines of a receptance), which the model is not meant to follow."""
    df = float(np.min(np.diff(f))) if len(f) > 1 else 1.0
    near = np.zeros(len(f), bool)
    for a, b in zip(np.atleast_1d(fn), np.atleast_1d(zeta)):
        near |= np.abs(f - a) <= max(3.0 * b * a, 3.0 * df)
    if coh is not None:
        near &= coh >= 0.5
    return near


def duplicate_poles(fn: np.ndarray, zeta: np.ndarray, share: np.ndarray, df: float,
                    automac: Optional[np.ndarray] = None, n_points: int = 1) -> Dict[int, int]:
    """Pairs of poles that are one mode fitted twice (#247): inside a half-power band of the pair (or a line apart), with
    like shapes (MAC over DUP_SHAPE_MAC with 3 points or more: two close modes with different shapes are two modes,
    #261), and either one explains little (under the suggestion's floor: the other has taken the mode), or one term
    overshoots the FRF while the other explains under half, or both overshoot (they cancel), or, with 3 points or
    more, their shapes are the same (MAC over DUP_SAME_MAC) however they share the FRF (#264: 31.929 + 31.936 Hz
    explaining 0.4-0.6 each). A pole that explains almost nothing (under DUP_NIL_SHARE) has a shape made of what the other one
    leaves, noise included, so it need not be as like (MAC over DUP_NIL_MAC: 0.84-0.88 in 3 of 10 noise draws). Maps the weaker pole to the other."""
    out: Dict[int, int] = {}
    lo, hi = SUGGEST_CONTRIBUTION
    shapes_tell = automac is not None and n_points >= 3
    for m in range(len(fn)):
        for n in range(len(fn)):
            if m == n or abs(fn[m] - fn[n]) >= max(zeta[m] * fn[m], zeta[n] * fn[n], df):
                continue
            like = float(automac[m, n]) if shapes_tell else 1.0
            if like < (DUP_NIL_MAC if share[m] < DUP_NIL_SHARE else DUP_SHAPE_MAC):
                continue
            if share[m] < share[n] and (share[m] < lo or (share[n] > 1.2 and share[m] < 0.5) or share[m] > hi
                                        or (shapes_tell and like > DUP_SAME_MAC)):
                out.setdefault(m, n)
    return out


DUP_SHAPE_MAC = 0.9    # two poles of one mode have like shapes ...
DUP_NIL_SHARE = 0.05   # a pole explaining less than this inside the other's band ...
DUP_NIL_MAC = 0.7      # ... is its second pole from this likeness up
DUP_SAME_MAC = 0.95    # ... and with shapes this alike they are one mode however they share the FRF


def modal_fit(session_id: str, p: Dict[str, Any]) -> Dict[str, Any]:
    from processing import modal as md
    mx = _modal_band(_matrix(session_id, p), p)
    poles = (p.get("modal") or {}).get("poles") or []
    if not poles:
        raise FrfError(msg("Escolha ao menos um polo no diagrama de estabilização.", "Choose at least one pole in the stabilization diagram."))
    k = mx["exp_decay"]
    # the fit runs on the windowed FRFs, so it uses the poles as they are there (lambda_re - k)
    lam = np.array([complex(float(q["lambda_re"]) - k, float(q["lambda_im"])) for q in poles])
    mm = _modal_model_cached(mx["f"], mx["H"], lam, mx["W"], _participation(poles, mx["H"].shape[1]))
    lam_true = mm["lambda"] + k
    fn, z = md.fn_zeta(lam_true)
    No, Ni = mx["H"].shape[:2]
    db = lambda a: np.round(20 * np.log10(np.maximum(np.abs(a), 1e-300)), 3).tolist()
    near = modes_mask(mx["f"], fn, z, mx.get("coh_w"))
    err_near = md.fit_error(mx["H"], mm["synth"], mx["W"], near)
    curves = [{"row": mx["rows"][o][1], "ref": mx["refs"][i][1], "measured_db": db(mx["H"][o, i]), "synth_db": db(mm["synth"][o, i]),
               "error_pct": round(float(mm["fit_error"][o, i]) * 100, 2),
               "error_modes_pct": None if err_near is None else round(float(err_near[o, i]) * 100, 2)}
              for o in range(No) for i in range(Ni)]
    modes = []
    df = float(mx["f"][1] - mx["f"][0]) if len(mx["f"]) > 1 else 0.0
    share = md.contribution(mx["f"], mx["H"], mm["lambda"], mm["residues"])
    own = md.own_share(mx["f"], mx["H"], mm["lambda"], mm["residues"], mm["synth"])
    dup = duplicate_poles(fn, z, share, df, np.asarray(mm["automac"]), mx["H"].shape[0])
    for m in range(len(lam_true)):
        psi = mm["psi"][:, m]
        mw = [w for w in [resolution_note(float(fn[m]), float(z[m]), df, k) if df > 0 else None] if w]
        if m in dup:
            n = dup[m]
            mw.append(msg(f"{fn[m]:.2f} Hz e {fn[n]:.2f} Hz parecem dois polos do mesmo modo: estão a menos de uma banda "
                          f"de meia potência um do outro e explicam {share[m] * 100:.0f} % e {share[n] * 100:.0f} % das FRFs perto "
                          f"dali. Retire o de {fn[m]:.2f} Hz e ajuste de novo.",
                          f"{fn[m]:.2f} Hz and {fn[n]:.2f} Hz look like two poles of one mode: they are less than a "
                          f"half-power band apart and explain {share[m] * 100:.0f} % and {share[n] * 100:.0f} % of the FRFs there. "
                          f"Remove the one at {fn[m]:.2f} Hz and fit again."))
        elif share[m] < SUGGEST_CONTRIBUTION[0] and own[m] >= WEAK_MODE_SHARE and mm["mpc"][m] >= WEAK_MODE_MPC:
            # a weak mode beside a strong one: not a reason to doubt it (#244), only to read its damping with care
            mw.append(msg(f"{fn[m]:.2f} Hz: modo fraco ao lado de um forte (explica {share[m] * 100:.0f} % das FRFs perto da sua "
                          "frequência); a frequência e a forma valem, o amortecimento é menos preciso.",
                          f"{fn[m]:.2f} Hz: a weak mode beside a strong one (it explains {share[m] * 100:.0f} % of the FRFs near "
                          "its frequency); its frequency and shape hold, its damping is less precise."))
        elif share[m] < SUGGEST_CONTRIBUTION[0]:
            mw.append(msg(f"{fn[m]:.2f} Hz: este polo explica só {share[m] * 100:.0f} % das FRFs perto da sua frequência; "
                          "pode ser um polo numérico, não um modo.",
                          f"{fn[m]:.2f} Hz: this pole explains only {share[m] * 100:.0f} % of the FRFs near its frequency; "
                          "it may be a numerical pole, not a mode."))
        modes.append({
            "warnings": mw, "contribution": round(float(share[m]), 3),
            "fn_hz": float(fn[m]), "zeta": float(z[m]), "lambda_re": float(lam_true[m].real), "lambda_im": float(lam_true[m].imag),
            "mpc": round(float(mm["mpc"][m]), 4),
            "shape_mag": [round(float(v), 5) for v in np.abs(psi)],
            "shape_phase_deg": [round(float(v), 2) for v in np.degrees(np.angle(psi))],
            "shape_re": [float(f"{v:.6g}") for v in psi.real], "shape_im": [float(f"{v:.6g}") for v in psi.imag],
            "participation": [[float(f"{v.real:.6g}"), float(f"{v.imag:.6g}")] for v in mm["participation"][:, m]],
        })
    warnings = list(mx["warnings"])
    for m in range(len(modes)):
        # #254: a complex shape beside a mode inside the half-power bands of the two: the pair's shapes may be mixed
        nb = [n for n in range(len(modes)) if n != m and abs(fn[m] - fn[n]) < z[m] * fn[m] + z[n] * fn[n]]
        n = min(nb, key=lambda q: abs(fn[q] - fn[m])) if nb else None
        if n is not None and min(mm["mpc"][m], mm["mpc"][n]) < CLOSE_MODE_MPC:
            # either shape complex: the pair is mixed, and both are named
            modes[m]["warnings"].append(msg(
                f"{fn[m]:.2f} Hz: formas complexas (MPC {mm['mpc'][m]:.2f} e {mm['mpc'][n]:.2f}) com o modo de {fn[n]:.2f} Hz dentro "
                "da banda de meia potência: as formas dos dois podem estar misturadas. Use mais referências (ou outra referência) e confira o MAC.",
                f"{fn[m]:.2f} Hz: complex shapes (MPC {mm['mpc'][m]:.2f} and {mm['mpc'][n]:.2f}) with the mode at {fn[n]:.2f} Hz "
                "inside the half-power band: the shapes of the two may be mixed. Use more references (or another one) and check the MAC."))
        elif mm["mpc"][m] < LOW_MPC and z[m] < 0.05:
            # lightly damped modes have nearly real shapes even with non-proportional damping; a scatter of phases is a
            # mode mixed with one the model lacks, or a numerical pole (#254: 206 Hz of a 64 x 4 test, MPC 0.32, MAC 0.45)
            modes[m]["warnings"].append(msg(
                f"{fn[m]:.2f} Hz: forma muito complexa (MPC {mm['mpc'][m]:.2f}) para um modo pouco amortecido: pode estar "
                "misturada com um modo que falta no modelo, ou ser um polo numérico. Confira o diagrama perto daqui.",
                f"{fn[m]:.2f} Hz: a very complex shape (MPC {mm['mpc'][m]:.2f}) for a lightly damped mode: it may be mixed "
                "with a mode the model lacks, or be a numerical pole. Check the diagram near it."))
    # #254: a clear peak of the indicator with no pole in the model: the residues of the modes beside it take part of it
    tol = lambda fq: max(0.02 * fq, 3 * df)
    out = [fq for fq, _ in indicator_peaks(mx["f"], mx["H"], mx.get("coh_w"), mx["resp_type"] != "none",
                                           UNSUGGESTED_PROMINENCE_DB, UNSUGGESTED_RANGE_DB)
           if (mx.get("coh_w") is None or mx["coh_w"][min(int(np.searchsorted(mx["f"], fq)), len(mx["f"]) - 1)] >= 0.5)
           and not any(abs(fq - v) < tol(fq) for v in fn)]
    for fq in out:
        side = [n for n in (max((q for q in range(len(fn)) if fn[q] < fq), key=lambda q: fn[q], default=None),
                            min((q for q in range(len(fn)) if fn[q] > fq), key=lambda q: fn[q], default=None)) if n is not None]
        for n in side:
            modes[n]["warnings"].append(msg(
                f"{fn[n]:.2f} Hz: o pico de {fq:.1f} Hz do indicador não tem polo no modelo; a forma deste modo pode levar parte "
                f"dele. Escolha um polo perto de {fq:.1f} Hz e ajuste de novo.",
                f"{fn[n]:.2f} Hz: the indicator's peak at {fq:.1f} Hz has no pole in the model; this mode's shape may take part "
                f"of it. Pick a pole near {fq:.1f} Hz and fit again."))
    if out:
        hz = ", ".join(f"{v:.1f}" for v in out[:8])
        warnings.append(msg(f"Pico(s) do indicador sem polo no modelo ({hz} Hz): as formas dos modos vizinhos não são confiáveis "
                            "enquanto eles não entrarem no ajuste.",
                            f"Peak(s) of the indicator with no pole in the model ({hz} Hz): the shapes of the modes beside them "
                            "are not reliable until they are in the fit."))
    return {"modes": modes, "automac": np.round(mm["automac"], 4).tolist(), "rows": [r[1] for r in mx["rows"]],
            "refs": [c[1] for c in mx["refs"]], "nodes": mx["nodes"], "freqs": np.round(mx["f"], 4).tolist(), "curves": curves,
            "warnings": warnings}


def _node_dir(label: str, k: int, base: int = 1) -> Tuple[int, int]:
    """'12:3' or '12:-3' -> (12, 3); anything else -> (base + k, 3)."""
    try:
        n, d = label.split(":")
        return int(float(n)), int(float(d))
    except (ValueError, AttributeError):
        return base + k, 3


_MM_CACHE: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
_MM_LOCK = threading.Lock()
_MM_CACHE_N = 2           # entries hold the synthesized FRFs too (64 x 8 x 4000 lines = 33 MB)


def _modal_model_cached(f, H, lam, W, L) -> Dict[str, Any]:
    """md.modal_model, remembered for the last few inputs (#267): the export after a fit reuses its residues instead of
    solving the LSFD again. The key is a hash of every input, so a change of band, poles or data misses it."""
    from processing import modal as md
    import hashlib
    h = hashlib.blake2b(digest_size=16)
    for a in (f, H, lam, W, L):
        h.update(b"|" if a is None else np.ascontiguousarray(a).tobytes())
    key = h.hexdigest()
    with _MM_LOCK:
        if key in _MM_CACHE:
            _MM_CACHE.move_to_end(key)
            return _MM_CACHE[key]
    mm = md.modal_model(f, H, lam, W=W, L=L)
    with _MM_LOCK:
        _MM_CACHE[key] = mm
        while len(_MM_CACHE) > _MM_CACHE_N:
            _MM_CACHE.popitem(last=False)
    return mm


def export_uff(session_id: str, p: Dict[str, Any]) -> bytes:
    """UFF file: dataset 58 for every FRF of the matrix (as shown: accelerance, mobility or receptance) and, when poles are
    given, dataset 55 with the complex mode shapes. Points without a UFF node (WAV and CSV channels) are numbered 1, 2,
    ... in +Z; references without one 1001, 1002, ... in +Z."""
    import pyuff
    from processing import modal as md
    mx = _matrix(session_id, p)
    resp_type = str(p.get("response_type", "none"))
    show_as = str(p.get("show_as", resp_type)) if resp_type != "none" else "none"
    f = mx["f"]
    rows = [_node_dir(mx["nodes"][k] or r[0], k) for k, r in enumerate(mx["rows"])]
    refs = [_node_dir(mx.get("ref_nodes", [""] * len(mx["refs"]))[k] or c[0], k, 1001) for k, c in enumerate(mx["refs"])]
    sets: List[Dict[str, Any]] = []
    # text by default (every reader takes it); `uff_binary` in the request writes binary 58b
    binary = int(bool(p.get("uff_binary", False)))
    unit = {"acceleration": "m/s2/N", "velocity": "m/s/N", "displacement": "m/N"}.get(show_as, "")
    _UFF58 = dict(abscissa_spec_data_type=18, ordinate_spec_data_type={"acceleration": 12, "velocity": 11, "displacement": 8}.get(show_as, 0),
                  orddenom_spec_data_type=13, z_axis_spec_data_type=0, orddenom_axis_units_lab="N", z_axis_axis_units_lab="",
                  spec_data_type=1)
    for pre in ("abscissa", "ordinate", "orddenom", "z_axis"):
        for u in ("len", "force", "temp"):
            _UFF58[f"{pre}_{u}_unit_exp"] = 0
    for o, (rn, rd) in enumerate(rows):
        for i, (cn, cd) in enumerate(refs):
            H = mx["H"][o, i]
            if resp_type != "none":
                H = _convert(H, f, "displacement", show_as)
            ds = pyuff.prepare_58(
                binary=binary, func_type=4, rsp_node=rn, rsp_dir=rd, ref_node=cn, ref_dir=cd, data=np.asarray(H, dtype=complex),
                x=np.asarray(f, dtype=float), id1=f"{mx['rows'][o][1]} / {mx['refs'][i][1]}"[:80], id2="PySQA Web",
                ord_data_type=6, ordinate_axis_units_lab=unit, abscissa_axis_units_lab="Hz", **_UFF58)
            sets.append(ds)
    poles = (p.get("modal") or {}).get("poles") or []
    if poles:
        k = mx["exp_decay"]
        lam = np.array([complex(float(q["lambda_re"]) - k, float(q["lambda_im"])) for q in poles])
        mb = _modal_band(mx, p)            # the band the diagram and the fit used (#252)
        mm = _modal_model_cached(mb["f"], mb["H"], lam, mb["W"], _participation(poles, mx["H"].shape[1]))
        nodes = sorted({n for n, _ in rows})
        for m in range(len(mm["lambda"])):
            r = {n: [0j, 0j, 0j] for n in nodes}
            for o, (rn, rd) in enumerate(rows):
                if 1 <= abs(rd) <= 3:
                    r[rn][abs(rd) - 1] = mm["psi"][o, m] * (1 if rd > 0 else -1)
            lt = mm["lambda"][m] + k
            sets.append(pyuff.prepare_55(
                id1=f"Mode {m + 1}", id2="PySQA Web pLSCF + LSFD", model_type=1, analysis_type=3, data_ch=2,
                spec_data_type=8, data_type=5, n_data_per_node=3, node_nums=np.array(nodes),
                r1=np.array([r[n][0] for n in nodes]), r2=np.array([r[n][1] for n in nodes]), r3=np.array([r[n][2] for n in nodes]),
                load_case=1, mode_n=m + 1, eig=complex(lt), modal_a=0j, modal_b=0j))
    fd, path = tempfile.mkstemp(suffix=".uff")
    os.close(fd)
    try:
        os.remove(path)
        uf = pyuff.UFF(path)
        # pyuff reads the whole file again after every dataset it writes (refresh): 512 FRFs took 17 s, nearly all of it
        # there (#267). The index is not needed while writing, so each set is written without it
        uf.refresh = lambda: None
        for ds in sets:
            uf._write_set(ds, "add")
        with open(path, "rb") as fh:
            return fh.read()
    finally:
        try:
            os.remove(path)
        except OSError:
            pass
