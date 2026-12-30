"""What the account routes share: the cookie, the same-origin check, errors, `Cache-Control: no-store` and logs without
personal data. Every account router is built with `APIRouter(route_class=AccountRoute)`.
"""
from __future__ import annotations

import logging
import traceback
import uuid
from urllib.parse import urlsplit

from fastapi import Request, Response
from fastapi.exception_handlers import http_exception_handler, request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from starlette.exceptions import HTTPException

from utils.lang import msg

from . import db
from .contract import LOCAL_SESSION_COOKIE, SESSION_COOKIE, ErrorCode, error_body, error_status
from .sessions import SESSION_LIFETIME

LOOPBACK = ("localhost", "127.0.0.1", "::1")
# The Vite servers of a development machine, which reach the backend through their proxy (main.py's DEV_ORIGINS). They
# count only when the request is addressed to this same machine, which no request to the published site is.
DEV_ORIGINS = ("http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:4173", "http://127.0.0.1:4173")


class AccountError(Exception):
    def __init__(self, code: ErrorCode):
        super().__init__(code)
        self.code = code


def error_response(code: ErrorCode) -> JSONResponse:
    return JSONResponse(status_code=error_status(code), content=error_body(code))


# ── cookies ───────────────────────────────────────────────────────────────
def is_https(request: Request) -> bool:
    """Whether the browser is on an https address (anything but this machine over plain http)."""
    origin = site_origin(request)
    return origin is None or origin.startswith("https://")


def _session_cookie(request: Request) -> str:
    # over https only the prefixed name is read: a cookie without it could have been planted by a subdomain
    return SESSION_COOKIE if is_https(request) else LOCAL_SESSION_COOKIE


def session_token(request: Request) -> str | None:
    return request.cookies.get(_session_cookie(request))


def set_session_cookie(request: Request, response: Response, token: str) -> None:
    # Secure also in local development: Chrome and Firefox accept Secure cookies from http://localhost
    response.set_cookie(_session_cookie(request), token, max_age=int(SESSION_LIFETIME.total_seconds()), path="/",
                        secure=True, httponly=True, samesite="lax")


def clear_session_cookie(request: Request, response: Response) -> None:
    response.delete_cookie(_session_cookie(request), path="/", secure=True, httponly=True, samesite="lax")


# ── where the request is addressed, and where it came from ─────────────────
def _address(url: str) -> tuple[str, str, int] | None:
    """(scheme, host, port) of "scheme://host[:port]" and nothing more; None for anything else (also "null")."""
    try:
        parts = urlsplit(url)
        port = parts.port
    except ValueError:
        return None
    if parts.scheme not in ("http", "https") or not parts.hostname or parts.username is not None or parts.password is not None:
        return None
    if parts.path or parts.query or parts.fragment or any(c <= " " or c in "\\?#" for c in url):
        return None
    return parts.scheme, parts.hostname, port or (443 if parts.scheme == "https" else 80)


def host_of(request: Request) -> str:
    """The address the browser asked for, as the Host header says it."""
    return request.headers.get("host", "").lower()


def site_origin(request: Request) -> str | None:
    """The origin the browser addressed, from the Host header (Render's proxy passes it on). https, except on this
    machine. The scheme of the ASGI scope is not used: behind the proxy it is http."""
    host = request.headers.get("host", "")
    address = _address(f"https://{host}")
    if address is None or "/" in host or "@" in host:
        return None
    scheme = "http" if address[1] in LOOPBACK and request.url.scheme == "http" else "https"
    return f"{scheme}://{host.lower()}"


def same_origin(request: Request) -> bool:
    """Whether the Origin header is the site's own: the page that sends the request was served by the host it addresses."""
    origin = request.headers.get("origin", "")
    got, here = _address(origin), _address(f"https://{request.headers.get('host', '')}")
    if got is None or here is None:
        return False
    scheme, host, port = got
    if here[1] in LOOPBACK:
        if origin.lower() in DEV_ORIGINS:
            return True
    elif scheme != "https":
        return False
    # a Host without a port means the default one of the scheme the browser used
    host_header = request.headers.get("host", "")
    here = _address(f"{scheme}://{host_header}")
    return here is not None and (host, port) == (here[1], here[2])


def require_same_origin(request: Request) -> None:
    """Dependency of every POST, PUT, PATCH and DELETE of an account."""
    if not same_origin(request):
        raise AccountError("bad_origin")


def require_database() -> None:
    if not db.available():
        raise AccountError("accounts_unavailable")


# ── one handler around every account route ────────────────────────────────
def _log_crash(request: Request, error: Exception) -> str:
    """The kind of error and where it happened, never its message or values: a database error quotes the row."""
    error_id = uuid.uuid4().hex[:8]
    where = " <- ".join(f"{f.filename.rsplit('/', 1)[-1]}:{f.lineno} {f.name}"
                        for f in reversed(traceback.extract_tb(error.__traceback__)[-6:]))
    state = getattr(error, "sqlstate", None)
    print(f"[accounts] error {error_id} {request.method} {request.url.path}: {type(error).__name__}"
          f"{f' (SQLSTATE {state})' if state else ''} at {where}", flush=True)
    return error_id


class AccountRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def account_handler(request: Request) -> Response:
            try:
                response = await handler(request)
            except AccountError as e:
                response = error_response(e.code)
            except db.DatabaseUnavailable:
                response = error_response("accounts_unavailable")
            except RequestValidationError as e:
                response = await request_validation_exception_handler(request, e)
            except HTTPException as e:
                response = await http_exception_handler(request, e)
            except Exception as e:    # noqa: BLE001  (the app's handler would print the message of the exception)
                error_id = _log_crash(request, e)
                response = JSONResponse(status_code=500, content={"detail": msg(f"Erro interno do servidor (id {error_id}).",
                                                                               f"Internal server error (id {error_id})."),
                                                                  "error_id": error_id})
            response.headers["Cache-Control"] = "no-store"
            return response

        return account_handler


# ── access log ────────────────────────────────────────────────────────────
class _NoSignInQuery(logging.Filter):
    """The query of the sign-in addresses carries the provider's code and the state: kept out of the access log."""

    def filter(self, record: logging.LogRecord) -> bool:
        args = record.args
        if isinstance(args, tuple) and len(args) == 5 and isinstance(args[2], str):
            path, mark, _ = args[2].partition("?")
            if mark and path.startswith("/api/auth/"):
                record.args = (args[0], args[1], f"{path}?...", args[3], args[4])
        return True


def quiet_access_log() -> None:
    log = logging.getLogger("uvicorn.access")
    if not any(isinstance(f, _NoSignInQuery) for f in log.filters):
        log.addFilter(_NoSignInQuery())
