"""The signed-in account: `/api/me` of accounts/contract.py (#380). The saved items (`/api/me/items`) are #384.

Plain `def` routes (worker threads). Each one runs in one transaction that starts by reading the session, and everything
it reads or changes is filtered by that user.
"""
from __future__ import annotations

from contextlib import contextmanager

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import JSONResponse

from accounts import db, sessions, users, web
from accounts.contract import AccountExport, ConsentRequest, Me, ProfileUpdate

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
