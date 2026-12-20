"""Example measurements for System Analysis (issue #137): the catalogue, with the exact modes, and each record as a CSV or a
UFF file (#170; `utils/example_frf.py`)."""
from __future__ import annotations

from fastapi import APIRouter, HTTPException, Path
from fastapi.responses import Response

from utils import example_frf as ex
from utils.lang import lang, msg

router = APIRouter()


@router.get("")
def catalogue():
    return ex.catalog(lang() == "pt")


def _check(example_id: str, fmt: str) -> None:
    if example_id not in ex.ids():
        raise HTTPException(status_code=404, detail=msg(f"Medição de exemplo desconhecida: {example_id}. Escolha uma da lista de exemplos.",
                                                        f"Unknown example measurement: {example_id}. Pick one from the list of examples."))
    if fmt not in ex.formats(example_id):
        raise HTTPException(status_code=404, detail=msg(
            f"A medição de exemplo {example_id} não existe em {fmt.upper()}. Baixe-a em {', '.join(f.upper() for f in ex.formats(example_id))}.",
            f"The example measurement {example_id} is not available as {fmt.upper()}. Download it as {', '.join(f.upper() for f in ex.formats(example_id))}."))


def _headers(example_id: str, fmt: str) -> dict:
    return {"Content-Disposition": f'attachment; filename="{ex.file_name(example_id, fmt)}"', "Cache-Control": "public, max-age=86400",
            "Vary": "Accept-Language, X-Lang"}


@router.get("/{example_id}.csv")
def record(example_id: str = Path(..., max_length=32, pattern=r"^[a-z0-9_]+$")):
    _check(example_id, "csv")
    return Response(ex.csv_bytes(example_id, lang() == "pt"), media_type="text/csv; charset=utf-8", headers=_headers(example_id, "csv"))


@router.get("/{example_id}.uff")
def record_uff(example_id: str = Path(..., max_length=32, pattern=r"^[a-z0-9_]+$")):
    _check(example_id, "uff")
    return Response(ex.uff_bytes(example_id, lang() == "pt"), media_type="application/octet-stream", headers=_headers(example_id, "uff"))
