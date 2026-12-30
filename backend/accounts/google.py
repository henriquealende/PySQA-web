"""Sign-in with Google: OpenID Connect, authorization code flow with PKCE (#380).

Registered at start-up only when PYSQA_GOOGLE_CLIENT_ID and PYSQA_GOOGLE_CLIENT_SECRET are both set. The account is keyed
by the `sub` of the ID token, which Google documents as unique among all Google Accounts and never reused, so it does not
depend on this app registration.

**Microsoft, when it is built** (not registered today; `contract.Provider` keeps its place): its `sub` is pairwise, different
in every app registration, so the key of the account (`VerifiedIdentity.subject`) must be `tid` + `oid` of the ID token
(scope `profile`). Check the current documentation before writing it, including how the issuer is validated per tenant.

Where it may be used: Google accepts only the callback addresses registered for the client, so sign-in is offered only on
the canonical host (PYSQA_CANONICAL_HOST, default pysqa.com) and on this machine; on any other address of the same server
(pysqa-web.onrender.com) there is no sign-in and the tools stay open.

The endpoints are pinned to the values of Google's discovery document
(https://accounts.google.com/.well-known/openid-configuration); nothing outside the code can change them. No token is kept:
the ID token is read once and dropped, the access token is never read. Only fixed words and the names of error classes are
logged, never a code, a token, an address or a secret.
"""
from __future__ import annotations

import http.client
import json
import os
import threading
import time
import urllib.error
import urllib.request
from dataclasses import dataclass
from urllib.parse import urlencode

from . import providers, web
from .providers import LoginError, VerifiedIdentity


@dataclass(frozen=True)
class Endpoints:
    authorization: str
    token: str
    jwks: str


GOOGLE = Endpoints(authorization="https://accounts.google.com/o/oauth2/v2/auth",
                   token="https://oauth2.googleapis.com/token",
                   jwks="https://www.googleapis.com/oauth2/v3/certs")
ISSUERS = ("https://accounts.google.com", "accounts.google.com")    # Google documents both forms
ALGORITHM = "RS256"                  # the only one of the discovery document
SCOPES = "openid email profile"      # no offline access
CANONICAL_HOST = "pysqa.com"

LEEWAY_S = 60                        # clock difference accepted on exp and iat
TIMEOUT_S = 5                        # each network operation
DEADLINE_S = 10                      # a whole request
MAX_BODY = 200_000
KEYS_TTL_S = 3600                    # the signing keys are read again after this
KEYS_STALE_S = 24 * 3600             # and, while that fails, the old ones serve this long
REFETCH_MIN_S = 60                   # at most one extra reading a minute, for an unknown key id
OUTAGE_S = 300                       # after Google did not answer a sign-in, the tools are open for this long
PROBE_S = 300                        # how often the tools' check looks whether Google answers (60 s after a failure)


class Unreachable(Exception):
    """Google did not answer, or said it cannot (timeout, network, 429, 5xx)."""


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):    # the secret is only ever sent to the pinned address
        return None


_OPENER = urllib.request.build_opener(_NoRedirect)


def _fetch(url: str, data: bytes | None = None) -> tuple[int, bytes]:
    """(status, body) of one GET, or of a form POST when `data` is given. TLS certificates are checked as usual."""
    request = urllib.request.Request(url, data=data, headers={"Accept": "application/json"})
    end = time.monotonic() + DEADLINE_S
    try:
        try:
            response = _OPENER.open(request, timeout=TIMEOUT_S)
        except urllib.error.HTTPError as e:
            response = e    # an answer with an error status
        with response:
            status, body = response.status, b""
            while chunk := response.read1(65536):
                body += chunk
                if len(body) > MAX_BODY or time.monotonic() > end:
                    raise Unreachable("answer too large or too slow")
    except (OSError, http.client.HTTPException) as e:    # URLError and timeouts are OSError
        raise Unreachable(type(e).__name__) from None
    if status == 429 or status >= 500:
        raise Unreachable(f"status {status}")
    return status, body


class KeyCache:
    """Google's signing keys by `kid`."""

    def __init__(self, url: str):
        self.url = url
        self.failed = False                  # the last reading did not work
        self._keys: dict = {}
        self._read_at = self._tried_at = float("-inf")
        self._lock = threading.Lock()

    def refresh(self) -> None:
        with self._lock:
            self._refresh()

    def _refresh(self) -> None:
        import jwt    # here, not at the top: a server without sign-in does not pay its memory (~5 MB with cryptography)
        self._tried_at = time.monotonic()
        try:
            status, body = _fetch(self.url)
            if status != 200:
                raise Unreachable(f"status {status}")
            keys = {}
            for k in json.loads(body)["keys"]:
                if k.get("kty") == "RSA" and k.get("use", "sig") == "sig" and k.get("alg", ALGORITHM) == ALGORITHM:
                    keys[str(k["kid"])] = jwt.PyJWK(k, algorithm=ALGORITHM).key
            if not keys:
                raise Unreachable("no signing key")
        except Exception as e:    # noqa: BLE001  (also an answer that is not what was expected)
            self.failed = True
            raise e if isinstance(e, Unreachable) else Unreachable(type(e).__name__) from None
        self._keys, self._read_at, self.failed = keys, time.monotonic(), False

    def get(self, kid: str):
        """The key of this id. Unknown or old: read them again, but not more than once a minute."""
        with self._lock:
            now = time.monotonic()
            if kid not in self._keys or now - self._read_at > KEYS_TTL_S:
                if not self._keys or now - self._tried_at >= REFETCH_MIN_S:
                    try:
                        self._refresh()
                    except Unreachable:
                        if kid not in self._keys:
                            raise
            if kid not in self._keys or time.monotonic() - self._read_at > KEYS_STALE_S:
                raise LoginError("unknown signing key")
            return self._keys[kid]


class GoogleProvider:
    id = "google"
    label = "Google"

    def __init__(self, client_id: str, client_secret: str, host: str = CANONICAL_HOST, endpoints: Endpoints = GOOGLE):
        self.client_id = client_id
        self._secret = client_secret
        self.host = host.lower()
        self.endpoints = endpoints           # only the tests give others
        self.keys = KeyCache(endpoints.jwks)
        self._down_until = self._probed_at = float("-inf")

    def serves(self, host: str) -> bool:
        """Whether a person at this address (the Host header) can sign in: the registered one, or this machine."""
        host = host.lower()
        if host == self.host:
            return True
        address = web._address(f"https://{host}")
        return address is not None and address[1] in web.LOOPBACK

    def reachable(self) -> bool:
        """For the tools that need an account: False while Google is not answering this server. Never waits: what it says
        is what was last seen, and an old answer is checked again in the background."""
        now = time.monotonic()
        if now - self._probed_at >= (REFETCH_MIN_S if self.keys.failed else PROBE_S):
            self._probed_at = now
            threading.Thread(target=self._probe, name="google-probe", daemon=True).start()
        return now >= self._down_until and not self.keys.failed

    def _probe(self) -> None:
        try:
            self.keys.refresh()
        except Unreachable as e:
            print(f"[accounts] google: signing keys not read ({e}): tools left open.", flush=True)

    def authorization_url(self, *, redirect_uri: str, state: str, nonce: str, code_challenge: str) -> str:
        return f"{self.endpoints.authorization}?" + urlencode({
            "client_id": self.client_id, "redirect_uri": redirect_uri, "response_type": "code", "scope": SCOPES,
            "state": state, "nonce": nonce, "code_challenge": code_challenge, "code_challenge_method": "S256",
            "prompt": "select_account",    # after signing out, the person chooses again which account
        })

    def exchange(self, *, code: str, redirect_uri: str, code_verifier: str) -> VerifiedIdentity:
        try:
            status, body = _fetch(self.endpoints.token, urlencode({
                "grant_type": "authorization_code", "code": code, "redirect_uri": redirect_uri,
                "client_id": self.client_id, "client_secret": self._secret, "code_verifier": code_verifier}).encode())
            self._down_until = float("-inf")
            if status != 200:
                raise LoginError(f"token request refused: {status} {_oauth_error(body)}")
            return self._verify(json.loads(body)["id_token"])
        except Unreachable as e:
            self._down_until = time.monotonic() + OUTAGE_S
            print(f"[accounts] google: no answer ({e}).", flush=True)
            raise LoginError("unreachable") from None
        except LoginError as e:
            print(f"[accounts] google: {e}.", flush=True)    # only the fixed words of this module
            raise
        except Exception as e:    # noqa: BLE001  (a bad signature or claim, an answer of another shape)
            print(f"[accounts] google: ID token refused ({type(e).__name__}).", flush=True)
            raise LoginError("invalid answer") from None

    def _verify(self, token: str) -> VerifiedIdentity:
        import jwt
        header = jwt.get_unverified_header(token)
        if header.get("alg") != ALGORITHM or not isinstance(header.get("kid"), str):
            raise LoginError("ID token not signed as expected")
        claims = jwt.decode(token, self.keys.get(header["kid"]), algorithms=[ALGORITHM], audience=self.client_id,
                            issuer=ISSUERS, leeway=LEEWAY_S,
                            options={"require": ["iss", "aud", "exp", "iat", "sub", "nonce"]})
        if claims["aud"] not in (self.client_id, [self.client_id]) or claims.get("azp", self.client_id) != self.client_id:
            raise LoginError("ID token made for another client")
        if not all(isinstance(claims[k], str) and claims[k] for k in ("sub", "nonce")):
            raise LoginError("ID token without subject or nonce")
        email, name = claims.get("email"), claims.get("name")
        verified = claims.get("email_verified") is True and isinstance(email, str)
        return VerifiedIdentity(subject=claims["sub"], nonce=claims["nonce"], email=email if verified else None,
                                name=name if isinstance(name, str) else "")


_OAUTH_ERRORS = ("invalid_request", "invalid_client", "invalid_grant", "unauthorized_client", "unsupported_grant_type",
                 "invalid_scope", "redirect_uri_mismatch")


def _oauth_error(body: bytes) -> str:
    """The error code of a refusal, only when it is one of the known words (the answer is not trusted into the log)."""
    try:
        error = json.loads(body).get("error")
    except (ValueError, AttributeError):
        return "?"
    return error if error in _OAUTH_ERRORS else "?"


def register_from_env() -> None:
    """Register Google when its two keys are set (and no provider of that id is there already)."""
    client_id = os.environ.get("PYSQA_GOOGLE_CLIENT_ID", "").strip()
    secret = os.environ.get("PYSQA_GOOGLE_CLIENT_SECRET", "").strip()
    host = os.environ.get("PYSQA_CANONICAL_HOST", "").strip().lower() or CANONICAL_HOST
    if providers.get(GoogleProvider.id) is not None or not (client_id or secret):
        return
    if not (client_id and secret):
        print("[accounts] Google sign-in is off: set both PYSQA_GOOGLE_CLIENT_ID and PYSQA_GOOGLE_CLIENT_SECRET.", flush=True)
        return
    if "/" in host or "@" in host or web._address(f"https://{host}") is None:
        print("[accounts] Google sign-in is off: PYSQA_CANONICAL_HOST must be a host name, such as pysqa.com.", flush=True)
        return
    providers.register(GoogleProvider(client_id, secret, host))
    print(f"[accounts] Google sign-in is offered on https://{host} (and on this machine).", flush=True)
