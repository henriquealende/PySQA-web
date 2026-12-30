"""Processing router — filter, window, weighting, loudness adjustment."""
from __future__ import annotations

from typing import List, Optional, Tuple, Union
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel

import services.audio_service as svc
from accounts import gating
from services.session_store import add_entry, get_entry, remove_entry
from utils.example_content import is_example_audio
from utils.lang import msg

router = APIRouter()


class FilterRequest(BaseModel):
    session_id: str
    audio_id: str
    filter_type: str
    # scalar for LP/HP; [low, high] for BP/BR; None for Octave/Notch
    cutoff: Optional[Union[float, List[float]]] = None
    method: str = "Butterworth"
    # Harmonic Notch
    fundamental: Optional[float] = None
    q_factor: float = 30.0
    # 1/3-Octave EQ
    octave_gains_db: Optional[List[float]] = None
    new_audio_id: Optional[str] = None   # lets the browser re-create this file under the same id


class FilterSosRequest(BaseModel):
    session_id: str
    audio_id: str
    filter_type: str
    cutoff: Optional[Union[float, List[float]]] = None
    method: str = "Butterworth"
    fundamental: Optional[float] = None
    q_factor: float = 30.0


class WindowRequest(BaseModel):
    session_id: str
    audio_id: str
    start_sample: int
    end_sample: int
    window_type: str
    new_audio_id: Optional[str] = None


class FadeRequest(BaseModel):
    session_id: str
    audio_id: str
    start_sample: int
    end_sample: int
    fade_in_ms: float
    fade_out_ms: float
    new_audio_id: Optional[str] = None


class WeightingRequest(BaseModel):
    session_id: str
    audio_id: str
    curve: str   # "A" | "C"
    new_audio_id: Optional[str] = None


class LoudnessAdjRequest(BaseModel):
    session_id: str
    audio_id: str
    reference_audio_id: str
    new_audio_id: Optional[str] = None


class OrderFilterRequest(BaseModel):
    """Vold-Kalman (#45, stage 3): a new file with only the named orders (extract) or without them (remove)."""
    session_id: str
    audio_id: str
    mode: str = "extract"
    vk_orders: str = "1,2"
    vk_bandwidth: float = 5.0
    vk_poles: int = 2
    vk_joint: bool = True                # extract the orders together (else one at a time)
    vk_keep: Optional[str] = None        # extract: only these of vk_orders (the others are still extracted with them)
    channel: int = 0                     # the channel whose sound gives the RPM (rpm_source "sound")
    rpm_source: str = "tacho"
    tacho_channel: Optional[int] = None
    ppr: int = 1
    tacho_level: Optional[float] = None
    ref_order: float = 1.0
    rpm_min: float = 500.0
    rpm_max: float = 6000.0
    new_audio_id: Optional[str] = None


def _entry(session_id, audio_id):
    e = get_entry(session_id, audio_id)
    if not e:
        raise HTTPException(404, msg("Áudio não encontrado", "Audio not found"))
    return e


def _file(e) -> dict:
    """A new file for the browser's list; `history` = the processing steps applied so far, first to last (#337)."""
    return {"audio_id": e.audio_id, "name": e.name, "sample_rate": e.sample_rate, "channels": e.channels,
            "duration_s": e.duration_s, "history": list(getattr(e, "history", None) or [])}


@router.post("/filter")
def apply_filter(body: FilterRequest):
    entry = _entry(body.session_id, body.audio_id)
    try:            # invalid parameters (cutoff past Nyquist, no fundamental...) are the user's to fix: 400 with the message (#283)
        new_entry = svc.apply_filter_to_entry(
            entry,
            filter_type=body.filter_type,
            cutoff=body.cutoff,
            method=body.method,
            fundamental=body.fundamental,
            q_factor=body.q_factor,
            octave_gains_db=body.octave_gains_db,
            audio_id=body.new_audio_id,
        )
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    add_entry(body.session_id, new_entry)
    return _file(new_entry)


def _order_step(mode: str, orders: str, bandwidth: float) -> str:
    """The history line of a Vold-Kalman file: the same for a part of a split and for the order filter that remakes it."""
    return (msg("Só as ordens ", "Only orders ") if mode == "extract" else msg("Sem as ordens ", "Without orders ")) \
        + f"{orders} (Vold-Kalman, {bandwidth:g} Hz)"


@router.post("/order-filter")
def order_filter(body: OrderFilterRequest, request: Request):
    from services.audio_service import ChannelError
    from services.order_service import OrderError, vold_kalman_data
    entry = _entry(body.session_id, body.audio_id)
    gating.require("vold_kalman", request, lambda: is_example_audio(entry.sources))
    p = body.model_dump(exclude={"session_id", "audio_id", "new_audio_id"})
    try:
        data, tag = vold_kalman_data(entry, p)
    except (OrderError, ChannelError) as exc:
        raise HTTPException(400, str(exc)) from None
    step = _order_step(body.mode, body.vk_keep or body.vk_orders, body.vk_bandwidth)
    new_entry = svc._derive(entry, data, tag, body.new_audio_id, step)
    add_entry(body.session_id, new_entry)
    return _file(new_entry)


class OrderSplitRequest(OrderFilterRequest):
    """Metrics of the orders (#45, stage 5): one new file per order and one with the rest, from one extraction."""
    new_audio_ids: List[Optional[str]] = []   # one per order, then the rest


@router.post("/order-split")
def order_split(body: OrderSplitRequest, request: Request):
    from services.audio_service import ChannelError
    from services.order_service import OrderError, vold_kalman_split
    entry = _entry(body.session_id, body.audio_id)
    gating.require("vold_kalman", request, lambda: is_example_audio(entry.sources))
    p = body.model_dump(exclude={"session_id", "audio_id", "new_audio_id", "new_audio_ids", "mode", "vk_keep"})
    try:
        parts = vold_kalman_split(entry, p)
    except (OrderError, ChannelError) as exc:
        raise HTTPException(400, str(exc)) from None
    ids = list(body.new_audio_ids) + [None] * len(parts)
    out, added = [], []
    try:
        for (order, data, tag), new_id in zip(parts, ids):
            step = _order_step("remove", body.vk_orders, body.vk_bandwidth) if order is None else _order_step("extract", str(order), body.vk_bandwidth)
            new_entry = svc._derive(entry, data, tag, new_id, step)
            add_entry(body.session_id, new_entry)
            added.append(new_entry.audio_id)
            out.append({"order": order, **_file(new_entry)})
    except Exception:
        # all or nothing: the browser never learns of a part that was stored
        for a in added:
            remove_entry(body.session_id, a)
        raise
    return {"files": out}


@router.post("/filter-sos")
def filter_sos(body: FilterSosRequest):
    """Coefficients of the filter, so the browser can play the file through it while the settings are changed."""
    from processing.filtering import filter_sos as design
    entry = _entry(body.session_id, body.audio_id)
    try:
        sos, passes = design(entry.sample_rate, body.filter_type, body.cutoff, 4, body.method, body.fundamental, body.q_factor)
    except ValueError as e:
        raise HTTPException(400, str(e))
    return {"sos": sos.tolist(), "passes": passes, "sample_rate": entry.sample_rate}


@router.post("/window")
def apply_window(body: WindowRequest):
    entry = _entry(body.session_id, body.audio_id)
    try:            # a stretch outside the file was a 500 (#283)
        new_entry = svc.apply_window_to_entry(
            entry, body.start_sample, body.end_sample, body.window_type, audio_id=body.new_audio_id
        )
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    add_entry(body.session_id, new_entry)
    return _file(new_entry)


@router.post("/fade")
def apply_fade(body: FadeRequest):
    entry = _entry(body.session_id, body.audio_id)
    try:
        new_entry = svc.apply_fade_to_entry(entry, body.start_sample, body.end_sample, body.fade_in_ms, body.fade_out_ms, audio_id=body.new_audio_id)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    add_entry(body.session_id, new_entry)
    return _file(new_entry)


@router.post("/weighting")
def apply_weighting(body: WeightingRequest):
    entry = _entry(body.session_id, body.audio_id)
    try:
        new_entry = svc.apply_weighting_to_entry(entry, body.curve, audio_id=body.new_audio_id)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    add_entry(body.session_id, new_entry)
    return _file(new_entry)


@router.post("/loudness_adj")
def loudness_adjustment(body: LoudnessAdjRequest):
    entry = _entry(body.session_id, body.audio_id)
    ref = _entry(body.session_id, body.reference_audio_id)
    try:
        new_entry = svc.apply_loudness_adj_to_entry(entry, ref, audio_id=body.new_audio_id)
    except ValueError as e:
        raise HTTPException(400, str(e)) from None
    add_entry(body.session_id, new_entry)
    return _file(new_entry)
