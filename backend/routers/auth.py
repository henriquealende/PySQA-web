"""Sign-in and sign-out: `/api/auth/*` of accounts/contract.py (#380). The providers are in accounts/providers.py.

The login keeps `state`, `nonce`, the PKCE verifier, the return address and the accepted policy for ten minutes in an
HttpOnly cookie; the callback only goes on when the `state` of the address is the cookie's.

The routes that touch the database are plain `def`: FastAPI runs them in worker threads, off the event loop.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from fastapi import APIRouter, Depends, Request, Response
from fastapi.responses import RedirectResponse

from accounts import db, providers, sessions, users, web
from accounts.contract import ErrorCode, ProviderInfo, ProvidersResponse
from accounts.policy import PRIVACY_VERSION
from utils import rate_limit
from utils.lang import lang

router = APIRouter(route_class=web.AccountRoute)
web.quiet_access_log()

FLOW_COOKIE = "__Host-pysqa_login"            # __Host- asks for Path=/: a subdomain cannot plant a sign-in of its own
LOCAL_FLOW_COOKIE, LOCAL_FLOW_PATH = "pysqa_login", "/api/auth"      # this machine over plain http
FLOW_S = 600                      # time to come back from the provider
MAX_RETURN_TO = 512
LIMITER = rate_limit.SlidingWindow(30, 600)     # login and callback together: 30 per address in ten minutes


def _allowed(request: Request) -> bool:
    return LIMITER.allow(rate_limit.client_address(request, rate_limit.TRUSTED_PROXY_HOPS))


def safe_return_to(path: str | None) -> bool:
    """A path of this site: one leading "/", printable ASCII, nothing a browser could read as another host."""
    return (bool(path) and len(path) <= MAX_RETURN_TO and path.startswith("/") and not path.startswith("//")
            and "\\" not in path and all("!" <= c <= "~" for c in path))


def _with_error(path: str, code: ErrorCode) -> str:
    parts = urlsplit(path)
    query = [(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True) if k != "login_error"]
    return urlunsplit(("", "", parts.path, urlencode(query + [("login_error", code)]), parts.fragment))


def _redirect(url: str) -> RedirectResponse:
    return RedirectResponse(url, status_code=302, headers={"Referrer-Policy": "no-referrer"})


def _flow_cookie(request: Request) -> tuple[str, str]:
    """(name, path) of the cookie of a sign-in under way."""
    return (FLOW_COOKIE, "/") if web.is_https(request) else (LOCAL_FLOW_COOKIE, LOCAL_FLOW_PATH)


def _provider(request: Request, provider_id: str):
    """The provider, when it is configured and works at the address of the request."""
    chosen = providers.get(provider_id)
    return chosen if chosen is not None and chosen.serves(web.host_of(request)) else None


def _redirect_uri(request: Request, provider_id: str) -> str | None:
    origin = web.site_origin(request)
    return origin and f"{origin}/api/auth/{provider_id}/callback"


@router.get("/providers", response_model=ProvidersResponse)
async def list_providers(request: Request) -> ProvidersResponse:
    configured = providers.offered(web.host_of(request)) if db.available() else []
    return ProvidersResponse(enabled=bool(configured),
                             providers=[ProviderInfo(id=p.id, label=p.label) for p in configured],
                             policy_version=PRIVACY_VERSION if configured else None)


@router.get("/{provider}/login")
def login(provider: str, request: Request, return_to: str = "/", policy_version: str = "", language: str = ""):
    if not safe_return_to(return_to):
        return _redirect(_with_error("/", "bad_return_to"))

    def fail(code: ErrorCode):
        return _redirect(_with_error(return_to, code))

    if not _allowed(request):
        return fail("rate_limited")
    # another site must not send a person through the sign-in (and the acceptance in the address) on its own
    if request.headers.get("sec-fetch-site") in ("cross-site", "same-site"):
        return fail("login_failed")
    if not db.available():
        return fail("accounts_unavailable")
    chosen = _provider(request, provider)
    redirect_uri = chosen and _redirect_uri(request, chosen.id)
    if chosen is None or redirect_uri is None:
        return fail("provider_unknown")
    if policy_version != PRIVACY_VERSION:
        return fail("policy_required")

    state, nonce, verifier = secrets.token_urlsafe(32), secrets.token_urlsafe(32), secrets.token_urlsafe(48)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    flow = {"provider": chosen.id, "state": state, "nonce": nonce, "verifier": verifier, "return_to": return_to,
            "policy": policy_version, "language": language if language in ("pt", "en") else lang(),
            "expires": int(time.time()) + FLOW_S}
    response = _redirect(chosen.authorization_url(redirect_uri=redirect_uri, state=state, nonce=nonce,
                                                  code_challenge=challenge))
    name, path = _flow_cookie(request)
    response.set_cookie(name, base64.urlsafe_b64encode(json.dumps(flow).encode()).decode(), max_age=FLOW_S,
                        path=path, secure=True, httponly=True, samesite="lax")
    return response


def _read_flow(request: Request, provider_id: str) -> dict | None:
    """The flow cookie, everything in it checked again (a cookie is input like any other)."""
    try:
        flow = json.loads(base64.urlsafe_b64decode(request.cookies.get(_flow_cookie(request)[0], "")))
        texts = ("provider", "state", "nonce", "verifier", "return_to", "policy", "language")
        if not all(isinstance(flow[k], str) and flow[k].isascii() and flow[k] for k in texts):
            return None
        if flow["provider"] != provider_id or not isinstance(flow["expires"], int) or flow["expires"] < time.time():
            return None
        return flow if safe_return_to(flow["return_to"]) else None
    except (ValueError, KeyError, TypeError, RecursionError):
        return None


@router.get("/{provider}/callback")
def callback(provider: str, request: Request, code: str = "", state: str = "", error: str = ""):
    flow = _read_flow(request, provider)
    if flow is not None and not hmac.compare_digest(state.encode(), flow["state"].encode()):
        flow = None
    return_to = flow["return_to"] if flow else "/"

    def done(response: Response) -> Response:
        name, path = _flow_cookie(request)
        response.delete_cookie(name, path=path, secure=True, httponly=True, samesite="lax")
        return response

    def fail(failure: ErrorCode):
        return done(_redirect(_with_error(return_to, failure)))

    if not _allowed(request):
        return fail("rate_limited")
    if not db.available():
        return fail("accounts_unavailable")
    chosen = _provider(request, provider)
    if chosen is None:
        return fail("provider_unknown")
    redirect_uri = _redirect_uri(request, chosen.id)
    if flow is None or redirect_uri is None:
        return fail("login_failed")
    if error:
        return fail("login_cancelled" if error == "access_denied" else "login_failed")
    if not code:
        return fail("login_failed")
    try:
        identity = chosen.exchange(code=code, redirect_uri=redirect_uri, code_verifier=flow["verifier"])
        if not hmac.compare_digest(str(identity.nonce).encode(), flow["nonce"].encode()):
            raise providers.LoginError("nonce")
        with db.connection() as conn:
            user_id = users.sign_in(conn, chosen.id, identity, flow["policy"], flow["language"])
            token = sessions.create(conn, user_id, previous_token=web.session_token(request))
    except users.PolicyRequired:
        return fail("policy_required")
    except db.DatabaseUnavailable:
        return fail("accounts_unavailable")
    except Exception as e:    # noqa: BLE001  the kind only: the message can quote tokens or personal data
        print(f"[accounts] sign-in with {chosen.id} failed: {type(e).__name__}", flush=True)
        return fail("login_failed")
    response = _redirect(return_to)
    web.set_session_cookie(request, response, token)
    return done(response)


@router.post("/logout", status_code=204, dependencies=[Depends(web.require_same_origin)])
def logout(request: Request):
    """Ends the session on the server and in the browser; also 204 when already out. With the database away the browser
    still forgets the cookie, but the answer says the server could not end the session."""
    try:
        if not db.available():
            raise db.DatabaseUnavailable()
        with db.connection() as conn:
            sessions.revoke(conn, web.session_token(request))
        response = Response(status_code=204)
    except db.DatabaseUnavailable:
        response = web.error_response("accounts_unavailable")
    web.clear_session_cookie(request, response)
    return response
