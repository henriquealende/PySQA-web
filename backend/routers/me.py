"""The signed-in account: `/api/me` of accounts/contract.py (#380) and its saved items, `/api/me/items` (#384).

Plain `def` routes (worker threads). Each one runs in one transaction that starts by reading the session, and everything
it reads or changes is filtered by that user. The routes with a body read it themselves, with a limit (`body_of`).
"""
from __future__ import annotations

import json
from contextlib import contextmanager
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ValidationError

from accounts import db, items, sessions, users, web
from accounts.contract import (AccountExport, ConsentRequest, Item, ItemCreate, ItemKind, ItemList, ItemUpdate, Me,
                               ProfileUpdate)

router = APIRouter(route_class=web.AccountRoute)
_changes = [Depends(web.require_same_origin)]    # every route that changes something


@contextmanager
def signed_in(request: Request):
    """(connection, user id) of the request's session; `accounts_unavailable` or `auth_required` otherwise."""
    web.require_database()
    with db.connection() as conn:
        user_id = sessions.user_of(conn, web.session_token(request))
        if user_id is None:
            raise web.AccountError("auth_required")
        yield conn, user_id


@router.get("", response_model=Me)
def read_me(request: Request):
    with signed_in(request) as (conn, user_id):
        return users.me(conn, user_id)


@router.patch("", response_model=Me, dependencies=_changes)
def update_me(body: ProfileUpdate, request: Request):
    with signed_in(request) as (conn, user_id):
        users.update_profile(conn, user_id, body.model_dump(exclude_unset=True))
        return users.me(conn, user_id)


@router.put("/consent", response_model=Me, dependencies=_changes)
def accept_policy(body: ConsentRequest, request: Request):
    with signed_in(request) as (conn, user_id):
        try:
            users.accept_policy(conn, user_id, body.policy_version)
        except users.PolicyRequired:
            raise web.AccountError("policy_required") from None
        return users.me(conn, user_id)


@router.get("/export", response_model=AccountExport)
def export_me(request: Request):
    with signed_in(request) as (conn, user_id):
        data = users.export(conn, user_id)
    return JSONResponse(data.model_dump(mode="json"),
                        headers={"Content-Disposition": 'attachment; filename="pysqa-account.json"'})


@router.delete("", status_code=204, dependencies=_changes)
def delete_me(request: Request):
    with signed_in(request) as (conn, user_id):
        users.delete(conn, user_id)
    response = Response(status_code=204)    # only after the transaction was committed
    web.clear_session_cookie(request, response)
    return response


# ── saved items (#384) ────────────────────────────────────────────────────
def _invalid(text: str) -> RequestValidationError:
    return RequestValidationError([{"type": "value_error", "loc": ("body",), "msg": text}])


def body_of(model: type[BaseModel]):
    """The request body as `model`, read piece by piece and given up as soon as it is too large."""
    async def read(request: Request) -> BaseModel:
        declared = request.headers.get("content-length", "")
        if declared.isdigit() and int(declared) > items.MAX_BODY_BYTES:
            raise web.AccountError("item_too_large")
        raw = bytearray()
        async for chunk in request.stream():
            raw.extend(chunk)
            if len(raw) > items.MAX_BODY_BYTES:
                raise web.AccountError("item_too_large")
        try:
            return model.model_validate(json.loads(bytes(raw)))
        except ValidationError as e:    # without the values: they can be as large as the request
            raise RequestValidationError([{k: err[k] for k in ("type", "loc", "msg")} for err in e.errors()]) from None
        except (ValueError, RecursionError):
            raise _invalid("the body is not JSON") from None
    return read


@contextmanager
def _item(request: Request):
    """`signed_in`, with a refused name or payload as a 422."""
    try:
        with signed_in(request) as found:
            yield found
    except items.BadItem as e:
        raise _invalid(str(e)) from None


@router.get("/items", response_model=ItemList)
def list_items(request: Request, kind: ItemKind | None = None):
    with signed_in(request) as (conn, user_id):
        return ItemList(items=items.listing(conn, user_id, kind))


@router.post("/items", status_code=201, response_model=Item, dependencies=_changes)
def create_item(request: Request, body: ItemCreate = Depends(body_of(ItemCreate))):
    with _item(request) as (conn, user_id):
        return items.create(conn, user_id, body.kind, body.name, body.payload)


@router.get("/items/{item_id}", response_model=Item)
def read_item(item_id: UUID, request: Request):
    with signed_in(request) as (conn, user_id):
        return items.read(conn, user_id, item_id)


@router.patch("/items/{item_id}", response_model=Item, dependencies=_changes)
def update_item(item_id: UUID, request: Request, body: ItemUpdate = Depends(body_of(ItemUpdate))):
    with _item(request) as (conn, user_id):
        return items.update(conn, user_id, item_id, body.revision, body.name, body.payload)


@router.delete("/items/{item_id}", status_code=204, dependencies=_changes)
def delete_item(item_id: UUID, request: Request):
    with signed_in(request) as (conn, user_id):
        items.delete(conn, user_id, item_id)
    return Response(status_code=204)
