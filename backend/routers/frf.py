"""System Analysis router: load measured records and compute FRFs and modes."""
from __future__ import annotations

from typing import Dict, List, Optional

import anyio
from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, Field

import services.frf_service as frf
from accounts import gating
from services.session_store import check_session_id, usable_audio_id
from utils import limits
from utils.example_content import is_example_record, record_fingerprint
from utils.lang import msg

router = APIRouter()


class ImpactParams(BaseModel):
    trigger_pct: float = 20.0       # a hit is where |excitation| first reaches this % of its peak
    pretrigger_pct: float = 5.0     # % of the block kept before the hit
    force_ms: float = 8.0           # the force window keeps the pulse only: this long after the trigger
    exp_end_pct: float = 1.0        # the exponential window on the response ends at this % of its start


class ModeParams(BaseModel):
    enabled: bool = True
    prominence_db: float = 6.0
    min_sep_hz: Optional[float] = None
    max_modes: int = 12
    method: str = "both"            # "half_power" | "fit" | "both"


class ModalPole(BaseModel):
    lambda_re: float
    lambda_im: float
    # participation vector from the diagram ([re, im] per reference, several references only): the fit ties the
    # residues to it (#248)
    participation: Optional[List[List[float]]] = Field(default=None, max_length=64)


class ModalParams(BaseModel):
    max_order: int = 32             # highest pLSCF model order of the stabilization diagram
    poles: List[ModalPole] = []     # the poles chosen in the diagram (for the fit and the UFF export)
    auto: bool = True               # band and order from the peaks of the indicator (#252)


class ChannelCalibration(BaseModel):
    """The sensor behind a time record in volts (or a WAV's full scale): value = sample x fs_voltage x 1000 / sensitivity."""
    sensitivity: float              # mV per unit
    unit: str                       # mV/Pa | mV/(m/s2) | mV/N
    fs_voltage: float = 1.0         # volts that a sample of 1.0 stands for


class ComputeRequest(BaseModel):
    excitation: Optional[str] = None
    excitations: List[str] = []     # several inputs (multi-reference H1); takes the place of `excitation`
    responses: List[str]
    estimator: str = "H1"           # H1 | H2 | HV
    averaging: str = "welch"        # welch (random / continuous) | impact
    nperseg: int = 4096
    overlap: float = 50.0
    window: str = "hann"
    detrend: str = "constant"
    response_type: str = "none"     # none | acceleration | velocity | displacement
    show_as: str = "none"
    fmin: float = 0.0
    fmax: Optional[float] = None
    unwrap: bool = False
    impact: ImpactParams = ImpactParams()
    modes: Optional[ModeParams] = None
    modal: ModalParams = ModalParams()
    calibration: Dict[str, ChannelCalibration] = Field(default_factory=dict, max_length=256)    # by channel id (#401)


@router.post("/{session_id}/load")
async def load_files(session_id: str, files: List[UploadFile] = File(...), file_ids: List[str] = Form(default=[]),
                     fs: Optional[float] = Form(default=None)):
    check_session_id(session_id)
    channels: List[frf.Channel] = []
    errors: List[Dict[str, str]] = []
    for k, up in enumerate(files):
        raw = await up.read()
        name = up.filename or "file"
        fid = usable_audio_id(file_ids[k] if k < len(file_ids) else None) or f"f{k}"
        try:
            limits.check_upload_size(name, len(raw))
            notes: List[str] = []
            got = await anyio.to_thread.run_sync(frf.read_any, fid, name, raw, fs, notes)
            source = await anyio.to_thread.run_sync(record_fingerprint, raw)
            for c in got:
                c.source = source
            channels.extend(got)
            errors.extend({"file": name, "error": n} for n in notes)
        except (frf.FrfError, limits.ResourceLimitError) as exc:
            errors.append({"file": name, "error": str(exc)})
    if channels:
        try:
            frf.store_channels(session_id, channels)
        except limits.ResourceLimitError as exc:
            raise HTTPException(status_code=413, detail=str(exc))
    return {"channels": [c.meta() for c in channels], "errors": errors}


@router.delete("/{session_id}/{file_id}")
def remove(session_id: str, file_id: str):
    check_session_id(session_id)
    frf.remove_file(session_id, file_id)
    return {"ok": True}


def _compute(fn, session_id: str, body: ComputeRequest, heavy: bool):
    if heavy:
        # the modal routes can take seconds on a large matrix: they hold the single compute slot like the metrics (#256)
        with limits.heavy_slot(kind="modal"):
            return fn(session_id, body.model_dump())
    return fn(session_id, body.model_dump())


def _run(fn, session_id: str, body: ComputeRequest, heavy: bool = False, gate: Optional[gating.Gate] = None):
    check_session_id(session_id)

    def check(channel: frf.Channel) -> None:
        if gate is not None:
            gate.require(lambda: is_example_record(channel.source))

    # refuse at once, before the queue; `reading` checks again the channels the calculation really reads (#382)
    for c in frf.stored_channels(session_id, [*body.excitations, *body.responses, body.excitation or ""]):
        check(c)
    try:
        with frf.reading(check):
            return _compute(fn, session_id, body, heavy)
    except KeyError:
        # The server forgot these records (restart, or idle for too long): the browser re-sends them
        raise HTTPException(status_code=404, detail=msg("O servidor não tem mais estes registros.", "The server no longer has these records."))
    except frf.FrfError as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/{session_id}/compute")
def compute(session_id: str, body: ComputeRequest):
    return _run(frf.analyse, session_id, body)


@router.post("/{session_id}/modal")
def modal(session_id: str, body: ComputeRequest, request: Request):
    """Stabilization diagram (pLSCF, orders 1..max_order) of the FRF matrix and the poles it suggests."""
    return _run(frf.modal_stabilization, session_id, body, heavy=True, gate=gating.Gate("modal", request))


@router.post("/{session_id}/modal/fit")
def modal_fit(session_id: str, body: ComputeRequest, request: Request):
    """Mode shapes (LSFD) of the chosen poles, their MPC and MAC and the synthesized FRFs."""
    return _run(frf.modal_fit, session_id, body, heavy=True, gate=gating.Gate("modal", request))


@router.post("/{session_id}/export/uff")
def export_uff(session_id: str, body: ComputeRequest, request: Request):
    # exporting the FRFs is open; with poles the file carries mode shapes, fitted here: that is the modal analysis
    gate = gating.Gate("modal", request) if body.modal.poles else None
    data = _run(frf.export_uff, session_id, body, heavy=True, gate=gate)
    return Response(content=data, media_type="application/octet-stream",
                    headers={"Content-Disposition": 'attachment; filename="pysqa_modal.uff"'})
