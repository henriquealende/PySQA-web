"""A simulated sign-in provider, **for tests and local development only** (#380).

It confirms whoever it is told to, so it must never reach a published server: nothing under backend/ imports this file and
no environment variable loads it. Only a process that imports it from here and registers it gets it (test_accounts_api.py,
dev_accounts_server.py).
"""
import base64
import hashlib
import secrets
from urllib.parse import urlencode, urlsplit

from accounts.providers import LoginError, VerifiedIdentity


class FakeProvider:
    """The "provider" sends the browser straight back to the callback: a relative address, so that it also works through
    the Vite proxy. `person` is who signs in next; `wrong_nonce` and `broken` make the exchange misbehave."""

    def __init__(self, provider_id="google", label="Google", person=None):
        self.id, self.label = provider_id, label
        self.person = person or {"subject": "fake-1", "email": "person@example.org", "name": "Test Person"}
        self.wrong_nonce = False
        self.broken = None
        self.codes = {}

    def serves(self, host):
        return True

    def reachable(self):
        return True

    def authorization_url(self, *, redirect_uri, state, nonce, code_challenge):
        code = secrets.token_urlsafe(16)
        self.codes[code] = (redirect_uri, nonce, code_challenge, dict(self.person))
        return f"{urlsplit(redirect_uri).path}?{urlencode({'code': code, 'state': state})}"

    def exchange(self, *, code, redirect_uri, code_verifier):
        if self.broken:
            raise self.broken
        entry = self.codes.pop(code, None)    # a code works once
        if entry is None:
            raise LoginError("unknown or used code")
        expected_uri, nonce, challenge, person = entry
        digest = base64.urlsafe_b64encode(hashlib.sha256(code_verifier.encode()).digest()).rstrip(b"=").decode()
        if redirect_uri != expected_uri or digest != challenge:
            raise LoginError("PKCE or redirect_uri mismatch")
        return VerifiedIdentity(subject=person["subject"], nonce="another" if self.wrong_nonce else nonce,
                                email=person.get("email"), name=person.get("name", ""))
