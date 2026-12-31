"""Audio router — upload, info, visualisation endpoints."""
from __future__ import annotations

import io
import re
from pathlib import Path
from typing import Dict, List, Optional

import anyio
import numpy as np
import soundfile as sf
from fastapi import APIRouter, BackgroundTasks, File, Form, HTTPException, Request, UploadFile, Query
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field

import services.audio_service as svc
from accounts import gating
from services import calibrator_service
from services.session_store import (
    add_entry, check_session_id, ensure_room, get_entry, list_entries, new_audio_id, remove_entry, persist_session
)
from utils import audio_io, limits, single_flight
from utils.example_content import is_example_audio
from utils.lang import msg
from utils.series_stats import default_batch_statistic, pick_statistic
from psychoacoustics.binaural import BINAURAL_METRICS

router = APIRouter()


def _view(request: Request, kind: str, session_id: str, audio_id: str, fn, account_tool: Optional[str] = None):
    """A chart calculation: one identical request computes at a time, and it holds the compute slot.

    Views used to run outside the slot, so several of them (and repeated identical requests) allocated at
    once and the service was killed for memory (Render, 2026-12-15). Now they queue behind each other and
    behind metrics; a request whose browser left leaves the queue, and duplicates share one result.
    """
    entry = _get(session_id, audio_id)
    if account_tool:        # checked on the very entry that is computed, before the queue (#382)
        gating.require(account_tool, request, lambda: is_example_audio(entry.sources))
    gone = lambda: anyio.from_thread.run(request.is_disconnected)
    key = (kind, session_id, audio_id, entry.calibration_pa, tuple(sorted(request.query_params.multi_items())))

    def compute():
        with limits.heavy_slot(gone, "", kind):
            return fn(entry)
    return single_flight.run(key, compute, cancelled=gone)


# ── Schemas ───────────────────────────────────────────────────────────────────

class AudioMeta(BaseModel):
    audio_id: str
    name: str
    sample_rate: int
    channels: int
    duration_s: float
    sensitivity_mv_pa: Optional[float] = None    # the calibration the server holds (the list after a reload shows it, #31)
    fs_voltage: Optional[float] = None
    history: List[str] = []                      # processing steps applied, first to last (#337)


class MetricRequest(BaseModel):
    metric_key: str
    field_type: str = "free"   # "free" | "diffuse"
    precision: str = "exact"   # "exact" | "fast": only Tonality ECMA-418-2 has a faster, approximate mode
    t0: Optional[float] = None  # analyse only [t0, t1] seconds of the file
    t1: Optional[float] = None
    job: Optional[str] = None   # the browser's name for this request: lets /api/health say where it is in the queue
    channel: int = 0            # the channel of the file the metric is computed on (from 0); 400 when the file has no such channel
    binaural: bool = False      # ECMA-418-2 loudness / roughness: channels 0 and 1 as the left and right ear, combined (400 for another metric or a mono file)
    batch: bool = False         # the request comes from the Batch page, which needs a free account on own files (#403); the result is the same


class BatchAccessRequest(BaseModel):
    audio_ids: List[str] = Field(max_length=2000)


class BatchRequest(BaseModel):
    audio_ids: List[str]
    metric_keys: List[str]
    field_type: str = "free"
    precision: str = "exact"
    sections: Optional[Dict[str, List[float]]] = None   # audio_id → [t0, t1]: files that use only a section
    statistics: Optional[Dict[str, str]] = None         # metric key → "global" | "n5" | "n10" | "max" (default: global; N5 for loudness_zwk)
    channels: Optional[Dict[str, int]] = None           # audio_id → the channel its metrics use (default 0)
    binaural: bool = False                              # ECMA-418-2 loudness / roughness of files with 2+ channels: the two ears combined


class CalibrateRequest(BaseModel):
    sensitivity_mv_pa: float   # microphone sensitivity in mV/Pa
    fs_voltage: float = 1.0    # full-scale voltage of recording chain (V)


class CalibratorRequest(BaseModel):
    level_db: float = 94.0     # sound pressure level the calibrator produces (dB SPL re 20 uPa): 94 or 114 for the usual ones
    freq_hz: float = 1000.0    # its frequency (Hz)
    fs_voltage: float = 1.0    # full-scale voltage of the recording chain (V)
    channel: int = 0           # channel of the recording that holds the calibrator tone (from 0)


# ── Upload ────────────────────────────────────────────────────────────────────

async def _read_upload(f: UploadFile) -> bytes:
    """Read an upload in chunks so an oversized file is refused before it fills the memory."""
    size = getattr(f, "size", None)
    if size:
        limits.check_upload_size(f.filename, size)
    buf = bytearray()
    while True:
        chunk = await f.read(1024 * 1024)
        if not chunk:
            break
        buf += chunk
        limits.check_upload_size(f.filename, len(buf))
    return bytes(buf)


@router.post("/upload", response_model=List[AudioMeta])
async def upload_audio(
    session_id: str = Form(...),
    files: List[UploadFile] = File(...),
    audio_ids: List[str] = Form(default=[]),     # optional, one per file, in the same order
):
    check_session_id(session_id)
    results = []
    for index, f in enumerate(files):
        if not audio_io.is_supported_name(f.filename):
            raise HTTPException(400, msg(f"{f.filename}: formato não aceito. Use WAV, FLAC ou AIFF (sem perdas).",
                                         f"{f.filename}: format not accepted. Use WAV, FLAC or AIFF (lossless)."))
        data = await _read_upload(f)
        info = audio_io.describe(data)         # header only: no decoding before the limits are checked
        if info is not None:
            if info.format not in audio_io.ACCEPTED_FORMATS:       # the content decides, not the name (an MP3 renamed to .wav)
                raise HTTPException(400, msg(f"{f.filename}: o conteúdo do arquivo não é WAV, FLAC nem AIFF (sem perdas).",
                                             f"{f.filename}: the content of the file is not WAV, FLAC or AIFF (lossless)."))
            limits.check_upload_audio(f.filename, info.frames / info.samplerate)
            ensure_room(session_id, info.frames * info.channels * 4 / 1048576)     # stored as float32 (issue #41), every channel
        try:
            entry = svc.load_audio(data, f.filename, audio_ids[index] if index < len(audio_ids) else None)
        except Exception:
            raise HTTPException(400, msg(f"{f.filename}: não foi possível ler o áudio (arquivo corrompido ou formato incomum).",
                                         f"{f.filename}: the audio could not be read (damaged file or unusual format)."))
        # a file every view and metric can read (#292): with NaN/Inf samples, or shorter than the shortest section, it was
        # accepted and then gave 500s ("index 0 is out of bounds", "padlen") in the waveform, spectrum and metrics
        bad = None
        if entry.duration_s < svc.MIN_SECTION_S:
            bad = msg(f"{f.filename}: o arquivo tem {entry.duration_s * 1000:.1f} ms, menos que os {svc.MIN_SECTION_S * 1000:.0f} ms que as análises precisam. "
                      "Envie uma gravação mais longa.",
                      f"{f.filename}: the file lasts {entry.duration_s * 1000:.1f} ms, less than the {svc.MIN_SECTION_S * 1000:.0f} ms the analyses need. "
                      "Upload a longer recording.")
        elif not np.all(np.isfinite(entry.data)):
            nbad = int(np.size(entry.data) - np.count_nonzero(np.isfinite(entry.data)))
            bad = msg(f"{f.filename}: o arquivo tem {nbad} amostras inválidas (NaN ou infinito), que nenhuma análise sabe tratar. "
                      "Exporte de novo do programa de origem, ou troque essas amostras por 0 antes de enviar.",
                      f"{f.filename}: the file has {nbad} invalid samples (NaN or infinite), which no analysis can handle. "
                      "Export it again from the source program, or set those samples to 0 before uploading.")
        if bad:
            entry.raw_path.unlink(missing_ok=True)
            raise HTTPException(400, bad)
        if info is None or not info.frames:    # no usable header (or a FLAC that does not state its length): the real length is known only now
            try:
                limits.check_upload_audio(f.filename, entry.duration_s)
            except limits.ResourceLimitError:
                entry.raw_path.unlink(missing_ok=True)
                raise
        add_entry(session_id, entry)
        results.append(AudioMeta(
            audio_id=entry.audio_id,
            name=entry.name,
            sample_rate=entry.sample_rate,
            channels=entry.channels,
            duration_s=entry.duration_s,
        ))
    return results


@router.delete("/{session_id}/{audio_id}")
def delete_audio(session_id: str, audio_id: str):
    remove_entry(session_id, audio_id)
    return {"deleted": audio_id}


@router.get("/list/{session_id}", response_model=List[AudioMeta])
def list_audio(session_id: str):
    return [
        AudioMeta(audio_id=e.audio_id, name=e.name,
                  sample_rate=e.sample_rate, channels=e.channels,
                  duration_s=e.duration_s,
                  sensitivity_mv_pa=e.sensitivity_mv_pa if e.calibration_pa else None,
                  fs_voltage=e.fs_voltage if e.calibration_pa else None,
                  history=list(getattr(e, "history", None) or []))
        for e in list_entries(session_id)
    ]


# ── Stream (playback) ─────────────────────────────────────────────────────────

@router.get("/{session_id}/{audio_id}/stream")
def stream_audio(session_id: str, audio_id: str,
                 channel: Optional[int] = Query(None, ge=0), channel2: Optional[int] = Query(None, ge=0)):
    """The audio as stored. A file with more than two channels is played as the one or two channels chosen (a float WAV made on the
    fly: browsers play two channels reliably, not sixteen); without a choice, the first two."""
    entry = get_entry(session_id, audio_id)
    if not entry:
        raise HTTPException(404, msg("Áudio não encontrado", "Audio not found"))
    if entry.channels > 2:
        picks = svc.chosen_channels(entry, channel, channel2)
        buf = io.BytesIO()
        sf.write(buf, entry.data[:, picks], entry.sample_rate, format="WAV", subtype="FLOAT")
        return Response(buf.getvalue(), media_type="audio/wav")
    return FileResponse(
        path=str(entry.raw_path),
        media_type=audio_io.media_type(entry.raw_path),
        filename=entry.name,
    )


# ── Visualisation endpoints ───────────────────────────────────────────────────

def _get(session_id, audio_id):
    entry = get_entry(session_id, audio_id)
    if not entry:
        raise HTTPException(404, msg("Áudio não encontrado", "Audio not found"))
    return entry


@router.get("/{session_id}/{audio_id}/waveform")
def waveform(session_id: str, audio_id: str, channel: Optional[int] = Query(None, ge=0), channel2: Optional[int] = Query(None, ge=0),
             t0: Optional[float] = Query(None, ge=0), t1: Optional[float] = Query(None, ge=0)):
    # t0 / t1: the section the signal statistics are of (#282); the curve stays whole
    return svc.compute_waveform(_get(session_id, audio_id), channel=channel, channel2=channel2, t0=t0, t1=t1)


@router.get("/{session_id}/{audio_id}/spectrum")
def spectrum(
    session_id: str, audio_id: str,
    t0: Optional[float] = Query(None, ge=0),    # analyse only [t0, t1] seconds (the waveform stays whole)
    t1: Optional[float] = Query(None, ge=0),
    scaling: str = Query("spectrum"),                       # "spectrum" (RMS per line) | "psd" (per hertz)
    nperseg: Optional[int] = Query(None, ge=0, le=1 << 22),   # block size; 0 = the whole file; absent = default (8192 at 48 kHz)
    df: Optional[float] = Query(None, gt=0),                # frequency resolution in Hz (sets nperseg = fs / df)
    overlap: float = Query(50.0, ge=0, le=95),              # percent
    window: str = Query("hann"),                            # hann | hamming | blackman | flattop | rect
    channel: Optional[int] = Query(None, ge=0),             # the channels shown (from 0): one or two; none: the first two
    channel2: Optional[int] = Query(None, ge=0),
    export: bool = Query(False),                             # an export: full resolution up to 262 144 lines (#290)
):
    params = dict(scaling=scaling, nperseg=nperseg, df=df, overlap=overlap, window=window, export=export)
    return svc.compute_spectrum(_get(session_id, audio_id), t0=t0, t1=t1, params=params, channel=channel, channel2=channel2)


@router.get("/{session_id}/{audio_id}/spectrogram")
def spectrogram(
    request: Request,
    session_id: str, audio_id: str,
    nfft:       int   = Query(2048, ge=64, le=16384),
    overlap:    float = Query(75.0, ge=0,  le=95),
    window:     str   = Query("hann"),
    kaiser_beta: float = Query(14.0),
    cmap:       str   = Query("magma"),
    freq_scale: str   = Query("log"),
    fmax:       Optional[float] = Query(None),
    dyn_range:  float = Query(90.0, ge=20, le=160),
    channel:    int   = Query(0, ge=0),                  # the channel of the file (from 0)
    t0:         Optional[float] = Query(None, ge=0),
    t1:         Optional[float] = Query(None, ge=0),
):
    params = dict(nfft=nfft, overlap=overlap, window=window, kaiser_beta=kaiser_beta,
                  cmap=cmap, freq_scale=freq_scale, fmax=fmax, dyn_range=dyn_range, channel=channel)
    return _view(request, "spectrogram", session_id, audio_id, lambda e: svc.compute_spectrogram(e, params=params, t0=t0, t1=t1))


@router.get("/{session_id}/{audio_id}/orders")
def orders(
    request: Request,
    session_id: str, audio_id: str,
    channel:          int   = Query(0, ge=0),                 # the analysed channel
    rpm_source:       str   = Query("tacho"),                 # "tacho" | "sound"
    tacho_channel:    Optional[int] = Query(None, ge=0),
    ppr:              int   = Query(1, ge=1, le=10000),       # tachometer pulses per revolution
    tacho_level:      Optional[float] = Query(None),          # trigger level (signal units); default: halfway low-high
    ref_order:        float = Query(1.0, gt=0, le=200),       # order whose ridge gives the RPM (rpm_source=sound)
    rpm_min:          float = Query(500.0, gt=0, le=200000),
    rpm_max:          float = Query(6000.0, gt=0, le=200000),
    max_order:        float = Query(20.0, ge=1, le=200),
    order_resolution: float = Query(0.125),
    nfft:             int   = Query(4096, ge=256, le=32768),
    fmax:             Optional[float] = Query(None, gt=0),
    rpm_step:         Optional[float] = Query(None, gt=0),
    dyn_range:        float = Query(80.0, ge=20, le=160),
    cuts:             str   = Query("1,2", max_length=200),
    t0:               Optional[float] = Query(None, ge=0),
    t1:               Optional[float] = Query(None, ge=0),
):
    from services.order_service import OrderError, compute_orders
    params = dict(channel=channel, rpm_source=rpm_source, tacho_channel=tacho_channel, ppr=ppr, tacho_level=tacho_level,
                  ref_order=ref_order, rpm_min=rpm_min, rpm_max=rpm_max, max_order=max_order,
                  order_resolution=order_resolution, nfft=nfft, fmax=fmax, rpm_step=rpm_step, dyn_range=dyn_range, cuts=cuts)
    try:
        return _view(request, "orders", session_id, audio_id, lambda e: compute_orders(e, params, t0=t0, t1=t1))
    except OrderError as exc:
        raise HTTPException(400, str(exc)) from None


@router.get("/{session_id}/{audio_id}/orders/vk")
def orders_vold_kalman(
    request: Request,
    session_id: str, audio_id: str,
    channel:          int   = Query(0, ge=0),
    rpm_source:       str   = Query("tacho"),
    tacho_channel:    Optional[int] = Query(None, ge=0),
    ppr:              int   = Query(1, ge=1, le=10000),
    tacho_level:      Optional[float] = Query(None),
    ref_order:        float = Query(1.0, gt=0, le=200),
    rpm_min:          float = Query(500.0, gt=0, le=200000),
    rpm_max:          float = Query(6000.0, gt=0, le=200000),
    rpm_step:         Optional[float] = Query(None, gt=0),
    vk_orders:        str   = Query("1,2", max_length=200),   # the orders to track
    vk_bandwidth:     float = Query(5.0, ge=0.1, le=200),     # -3 dB bandwidth (full width), Hz
    vk_poles:         int   = Query(2, ge=1, le=2),
    vk_joint:         bool  = Query(True),                    # extract the orders together (else one at a time)
    t0:               Optional[float] = Query(None, ge=0),
    t1:               Optional[float] = Query(None, ge=0),
):
    """Vold-Kalman order tracking (#45, stage 3): each order's RMS level against time and RPM."""
    from services.order_service import OrderError, compute_vold_kalman
    params = dict(channel=channel, rpm_source=rpm_source, tacho_channel=tacho_channel, ppr=ppr, tacho_level=tacho_level,
                  ref_order=ref_order, rpm_min=rpm_min, rpm_max=rpm_max, rpm_step=rpm_step, vk_orders=vk_orders,
                  vk_bandwidth=vk_bandwidth, vk_poles=vk_poles, vk_joint=vk_joint)
    try:
        return _view(request, "vold_kalman", session_id, audio_id, lambda e: compute_vold_kalman(e, params, t0=t0, t1=t1),
                     account_tool="vold_kalman")
    except OrderError as exc:
        raise HTTPException(400, str(exc)) from None


@router.get("/{session_id}/{audio_id}/octave")
def octave(
    request: Request,
    session_id: str, audio_id: str,
    weighting: str = Query("Z"),   # "Z" | "A" | "C"
    t0: Optional[float] = Query(None, ge=0),
    t1: Optional[float] = Query(None, ge=0),
    channel: Optional[int] = Query(None, ge=0),
    channel2: Optional[int] = Query(None, ge=0),
):
    return _view(request, "octave", session_id, audio_id,
                 lambda e: svc.compute_octave_bands(e, weighting=weighting, t0=t0, t1=t1, channel=channel, channel2=channel2))


@router.get("/{session_id}/{audio_id}/envelope")
def envelope(
    request: Request,
    session_id: str, audio_id: str,
    smoothing_ms: float = Query(0.0, ge=0),
    lpf_hz:       Optional[float] = Query(None),
    t0:           Optional[float] = Query(None, ge=0),
    t1:           Optional[float] = Query(None, ge=0),
    channel:      Optional[int] = Query(None, ge=0),
    channel2:     Optional[int] = Query(None, ge=0),
):
    return _view(request, "envelope", session_id, audio_id, lambda e: svc.compute_envelope(
        e,
        smoothing_ms=smoothing_ms,
        lpf_hz=lpf_hz,
        t0=t0, t1=t1,
        channel=channel, channel2=channel2,
    ))


# ── Metrics ───────────────────────────────────────────────────────────────────

_JOB_ID = re.compile(r"^[A-Za-z0-9_-]{1,40}$")


@router.post("/{session_id}/{audio_id}/metrics")
def compute_metric(session_id: str, audio_id: str, body: MetricRequest, background_tasks: BackgroundTasks, request: Request):
    entry = _get(session_id, audio_id)
    if body.batch:          # before the queue and before the result cache of the file (#403)
        gating.require("batch", request, lambda: is_example_audio(entry.sources))
    job = body.job if body.job and _JOB_ID.match(body.job) else ""
    # This runs in a worker thread: ask the event loop whether the browser is still there
    gone = lambda: anyio.from_thread.run(request.is_disconnected)
    try:
        result = svc.compute_metric(entry, body.metric_key, field_type=body.field_type, t0=body.t0, t1=body.t1,
                                    cancelled=gone, job=job, precision=body.precision, channel=body.channel,
                                    binaural=body.binaural)
        background_tasks.add_task(persist_session, session_id)
        return result
    except (limits.ResourceLimitError, limits.ServerBusyError, limits.RequestCancelled, svc.SectionError, svc.ChannelError):
        raise                                  # answered as 413 / 503 / 499 / 400 with a readable message
    except svc.MetricRemovedError as e:
        raise HTTPException(410, str(e))       # Gone: the metric was removed, the message names its replacement
    except Exception as e:
        raise HTTPException(500, str(e))


@router.post("/{session_id}/{audio_id}/calibrate")
def calibrate(session_id: str, audio_id: str, body: CalibrateRequest, background_tasks: BackgroundTasks):
    """Store microphone calibration. calibration_pa = (fs_voltage * 1000) / sensitivity_mv_pa."""
    entry = _get(session_id, audio_id)
    import math
    # the browser checks these; the API took a full scale of 0 V (every level at -240 dB, loudness 0 sone) and 1e-12 mV/Pa (#288)
    if not (math.isfinite(body.sensitivity_mv_pa) and 1e-3 <= body.sensitivity_mv_pa <= 1e5):
        raise HTTPException(400, msg("A sensibilidade do microfone vai de 0,001 a 100 000 mV/Pa (um microfone de medição tem de 1 a 100): confira o valor.",
                                     "The microphone sensitivity goes from 0.001 to 100 000 mV/Pa (a measurement microphone has 1 to 100): check the value."))
    if not (math.isfinite(body.fs_voltage) and 1e-3 <= body.fs_voltage <= 1e3):
        raise HTTPException(400, msg("A tensão de fundo de escala vai de 0,001 a 1000 V (o usual é 1 V): confira o valor.",
                                     "The full-scale voltage goes from 0.001 to 1000 V (usually 1 V): check the value."))
    entry.calibration_pa = (body.fs_voltage * 1000.0) / body.sensitivity_mv_pa
    entry.sensitivity_mv_pa = body.sensitivity_mv_pa
    entry.fs_voltage = body.fs_voltage
    entry.invalidate_cache()
    background_tasks.add_task(persist_session, session_id)
    return {"audio_id": audio_id, "calibration_pa": entry.calibration_pa}


@router.delete("/{session_id}/{audio_id}/calibrate")
def clear_calibration(session_id: str, audio_id: str, background_tasks: BackgroundTasks):
    """Remove calibration (revert to normalised float signal)."""
    entry = _get(session_id, audio_id)
    entry.calibration_pa = None
    entry.sensitivity_mv_pa = None
    entry.fs_voltage = None
    entry.invalidate_cache()
    background_tasks.add_task(persist_session, session_id)
    return {"audio_id": audio_id, "calibration_pa": None}


@router.post("/{session_id}/{audio_id}/calibrator")
def measure_calibrator(session_id: str, audio_id: str, body: CalibratorRequest):
    """Sensitivity (mV/Pa) from a recording of an acoustic calibrator. Only measures: it stores nothing; the client then applies
    the number with /calibrate to the files it chooses. sensitivity = V_rms * 1000 / p_rms, V_rms = rms(samples) * fs_voltage."""
    entry = _get(session_id, audio_id)
    data = entry.data
    ch = svc.check_channel(entry, body.channel)         # ChannelError: 400
    x = np.asarray(data if data.ndim == 1 else data[:, ch], dtype=np.float64)
    try:
        out = calibrator_service.measure_calibrator(x, entry.sample_rate, body.level_db, body.freq_hz, body.fs_voltage)
    except calibrator_service.CalibratorError as e:
        raise HTTPException(400, str(e))
    out["audio_id"] = audio_id
    out["channel"] = ch
    return out


@router.post("/{session_id}/batch/access")
def batch_access(session_id: str, body: BatchAccessRequest, request: Request):
    """Asked by the Batch page before its first calculation (#403): may these files be calculated here? Nothing is computed.
    401 `account_required` when one of them is not an example and nobody is signed in."""
    entries = [_get(session_id, aid) for aid in body.audio_ids]      # 404: the browser puts the session back and asks again
    gating.require("batch", request, lambda: all(is_example_audio(e.sources) for e in entries))
    return {"allowed": True}


@router.post("/{session_id}/batch")
def batch_metrics(session_id: str, body: BatchRequest, background_tasks: BackgroundTasks, request: Request):
    named = [e for e in (get_entry(session_id, aid) for aid in body.audio_ids) if e]
    gating.require("batch", request, lambda: all(is_example_audio(e.sources) for e in named))
    rows = []
    skipped = []      # calculations refused to protect the server, with the reason
    for aid in body.audio_ids:
        entry = get_entry(session_id, aid)
        if not entry:
            continue
        row = {"audio_id": aid, "name": entry.name}
        try:
            ch = svc.check_channel(entry, (body.channels or {}).get(aid, 0))
        except svc.ChannelError as exc:
            for mk in body.metric_keys:
                row[mk] = None
            row["section"] = None
            skipped.append({"audio_id": aid, "name": entry.name, "metric": "channel", "reason": str(exc)})
            rows.append(row)
            continue
        if entry.channels > 1:
            row["channel"] = ch
            row["channel_name"] = svc.channel_name(ch, entry.channels)
        span = (body.sections or {}).get(aid)
        t0, t1 = (span[0], span[1]) if span and len(span) == 2 else (None, None)
        try:
            row["section"] = svc.section_span(entry, t0, t1)      # None: the whole file
        except svc.SectionError as exc:
            for mk in body.metric_keys:
                row[mk] = None
            row["section"] = None
            skipped.append({"audio_id": aid, "name": entry.name, "metric": "section", "reason": str(exc)})
            rows.append(row)
            continue
        for mk in body.metric_keys:
            try:
                bin_ = body.binaural and mk in BINAURAL_METRICS and entry.channels > 1
                res = svc.compute_metric(entry, mk, field_type=body.field_type, t0=t0, t1=t1, precision=body.precision, channel=ch, binaural=bin_)
                want = (body.statistics or {}).get(mk) or default_batch_statistic(mk)
                value, used = pick_statistic(res, want)
                row[mk] = value
                row.setdefault("statistic", {})[mk] = used            # what the number is (a metric without a time series gives "global")
                st = res.get("stats")
                row.setdefault("values", {})[mk] = {                  # every statistic, so a client can switch without asking again
                    "global": res.get("global"),
                    "n5": st["exceeded"]["5"] if st else None, "n10": st["exceeded"]["10"] if st else None,
                    "max": st["max"] if st else None}
            except (limits.ResourceLimitError, limits.ServerBusyError, svc.MetricRemovedError) as exc:
                row[mk] = None
                skipped.append({"audio_id": aid, "name": entry.name, "metric": mk, "reason": str(exc)})
            except Exception:
                row[mk] = None
        rows.append(row)
    background_tasks.add_task(persist_session, session_id)
    return {"rows": rows, "metric_keys": body.metric_keys, "skipped": skipped}
