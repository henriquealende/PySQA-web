"""Bank of example sounds (issue #116): the catalogue and each sound as a calibrated float WAV (`utils/example_sounds.py`).

Same calibration as the reference sounds: full scale = `FULL_SCALE_PA` pascals, opened with `SENSITIVITY_MV_PA` and a 1 V full scale.
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Path
from fastapi.responses import Response

from utils import example_sounds as ex
from utils.lang import lang, msg

router = APIRouter()


@router.get("")
def catalogue():
    return ex.catalog(lang() == "pt")


@router.get("/{sound_id}.wav")
def sound(sound_id: str = Path(..., max_length=32, pattern=r"^[a-z0-9_]+$")):
    if sound_id not in ex.ids():
        raise HTTPException(status_code=404, detail=msg(f"Som de exemplo desconhecido: {sound_id}", f"Unknown example sound: {sound_id}"))
    return Response(ex.wav_bytes(sound_id), media_type="audio/wav",
                    headers={"Content-Disposition": f'attachment; filename="pysqa_ex_{sound_id}.wav"', "Cache-Control": "public, max-age=86400"})
