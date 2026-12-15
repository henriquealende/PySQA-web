"""Example measurements for System Analysis (issue #137): the catalogue, with the exact modes, and each record as a CSV
(`utils/example_frf.py`)."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Path
from fastapi.responses import Response

from utils import example_frf as ex
from utils.lang import lang, msg

router = APIRouter()


@router.get("")
def catalogue():
    return ex.catalog(lang() == "pt")


@router.get("/{example_id}.csv")
def record(example_id: str = Path(..., max_length=32, pattern=r"^[a-z0-9_]+$")):
    if example_id not in ex.ids():
        raise HTTPException(status_code=404, detail=msg(f"Medição de exemplo desconhecida: {example_id}. Escolha uma da lista de exemplos.",
                                                        f"Unknown example measurement: {example_id}. Pick one from the list of examples."))
    pt = lang() == "pt"
    return Response(ex.csv_bytes(example_id, pt), media_type="text/csv; charset=utf-8",
                    headers={"Content-Disposition": f'attachment; filename="{ex.file_name(example_id)}"', "Cache-Control": "public, max-age=86400",
                             "Vary": "Accept-Language, X-Lang"})
