"""Batch processing flow (#174): one file, a chain of processing blocks and one analysis (services/flow_service.py)."""
from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

import anyio
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

import services.audio_service as svc
from accounts import gating
from services import flow_service
from services.session_store import check_session_id, get_entry
from utils import limits
from utils.example_content import is_example_audio
from utils.lang import msg

router = APIRouter()
_JOB_ID = re.compile(r"^[A-Za-z0-9_-]{1,40}$")


class FlowBlock(BaseModel):
    type: str = Field(max_length=40)
    params: Dict[str, Any] = Field(default_factory=dict)


class FlowRunRequest(BaseModel):
    session_id: str
    audio_id: str
    steps: List[FlowBlock] = Field(default_factory=list, max_length=flow_service.MAX_STEPS)
    analysis: FlowBlock
    channel: int = Field(0, ge=0)
    tacho_channel: Optional[int] = Field(None, ge=0)
    t0: Optional[float] = Field(None, ge=0)
    t1: Optional[float] = Field(None, ge=0)
    field_type: str = "free"
    precision: str = "exact"
    job: Optional[str] = None


@router.get("/blocks")
def blocks():
    """What the server accepts: processing blocks, analyses and metrics (the browser builds its palette from its own list)."""
    return {"steps": list(flow_service.STEP_TYPES), "analyses": list(flow_service.ANALYSIS_TYPES),
            "metrics": list(flow_service.METRIC_KEYS), "max_steps": flow_service.MAX_STEPS}


@router.post("/run")
def run(body: FlowRunRequest, request: Request):
    check_session_id(body.session_id)
    entry = get_entry(body.session_id, body.audio_id)
    if not entry:
        raise HTTPException(404, msg("Áudio não encontrado. Recarregue a página para restaurar os arquivos.",
                                     "Audio not found. Reload the page to restore the files."))
    gating.require("flow", request, lambda: is_example_audio(entry.sources))
    gone = lambda: anyio.from_thread.run(request.is_disconnected)
    job = body.job if body.job and _JOB_ID.match(body.job) else ""
    try:
        return flow_service.run(entry, [s.model_dump() for s in body.steps], body.analysis.model_dump(),
                                channel=body.channel, tacho_channel=body.tacho_channel, t0=body.t0, t1=body.t1,
                                field_type=body.field_type, precision=body.precision, cancelled=gone, job=job)
    except limits.ResourceLimitError as e:
        raise limits.ResourceLimitError(flow_service.flow_limit_text(str(e))) from None
    except (limits.ServerBusyError, limits.RequestCancelled, svc.SectionError, svc.ChannelError):
        raise
    except svc.MetricRemovedError as e:
        raise HTTPException(410, str(e))
    except flow_service.FlowError as e:
        raise HTTPException(400, str(e))
