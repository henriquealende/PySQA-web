"""Library of reference sounds (Documentation > Validation): the catalogue and each sound as a calibrated float WAV.

The sounds are generated in code (`utils/reference_sounds.py`); nothing is stored. A WAV's full scale stands for
`FULL_SCALE_PA` pascals, so it is opened in Post-Processing with the sensitivity `SENSITIVITY_MV_PA` and a 1 V full scale.
"""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Path
from fastapi.responses import Response

from utils import reference_sounds as rs
from utils.lang import lang, msg

router = APIRouter()


@router.get("")
def catalogue():
    return {"full_scale_pa": rs.FULL_SCALE_PA, "sensitivity_mv_pa": rs.SENSITIVITY_MV_PA, "fs_voltage": 1.0,
            "sounds": rs.catalog(lang() == "pt")}


@router.get("/{sound_id}.wav")
def sound(sound_id: str = Path(..., max_length=32, pattern=r"^[a-z0-9_]+$")):
    if sound_id not in rs.ids():
        raise HTTPException(status_code=404, detail=msg(f"Som de referência desconhecido: {sound_id}", f"Unknown reference sound: {sound_id}"))
    return Response(rs.wav_bytes(sound_id), media_type="audio/wav",
                    headers={"Content-Disposition": f'attachment; filename="pysqa_ref_{sound_id}.wav"', "Cache-Control": "public, max-age=86400"})
