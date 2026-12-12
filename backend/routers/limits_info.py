"""What fits on this server, said ahead of time (the browser asks before the user clicks Compute).

The decisions are the ones of `utils.limits.check_time` / `check_budget`: the same cost model, the same memory still free, so "fits" here means
the calculation is not refused there. Nothing is calculated and nothing is stored.
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from services.session_store import audio_ram_mb
from utils import limits

router = APIRouter()


@router.get("/table")
def table():
    """The cost and time model per metric and the longest audio that fits now (see `limits.fit_table`); the browser applies it to every file and section."""
    return limits.fit_table(audio_ram_mb())


@router.get("/estimate")
def estimate(metric: str = Query(..., max_length=40), duration: float = Query(..., ge=0, le=100_000), fs: int = Query(48_000, ge=1_000, le=1_000_000),
             precision: str = Query("exact", max_length=8)):
    """Would `metric` be accepted for `duration` seconds of audio sampled at `fs` Hz? (`precision=fast` only matters for Tonality ECMA-418-2.)"""
    if metric not in limits.COST and metric not in limits.TIME:
        raise HTTPException(status_code=404, detail=f"Unknown metric: {metric}")
    fast = metric == "tonality_ecma" and precision.lower() == "fast"
    return limits.fit_report(metric, duration, fs, audio_ram_mb(), time_kind="tonality_ecma_fast" if fast else None)
