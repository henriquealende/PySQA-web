"""The sign-in providers (#380). **This is the interface only**: no provider is built into the server yet, so
`configured()` is empty, `GET /api/auth/providers` says `enabled: false` and the site shows no sign-in.

The OpenID Connect providers will be registered at start-up from their keys (PYSQA_GOOGLE_CLIENT_ID and
PYSQA_GOOGLE_CLIENT_SECRET, PYSQA_MICROSOFT_CLIENT_ID and PYSQA_MICROSOFT_CLIENT_SECRET), and only when both are set.

The tests register a simulated provider of their own (`dev-tests/fake_provider.py`) from the outside. Nothing in the server
loads it, and no environment variable turns one on.

The routes (`routers/auth.py`) do everything that does not depend on the provider: `state`, `nonce` and PKCE, the return
address, the policy, the session. A provider only builds its authorization address and exchanges the code.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Protocol, get_args

from .contract import Provider as ProviderId


class LoginError(Exception):
    """The provider did not confirm who the person is. Its text is never shown or logged."""


@dataclass(frozen=True, repr=False)     # no repr: personal data stays out of logs and tracebacks
class VerifiedIdentity:
    """What a provider vouches for, after verifying the ID token (signature, issuer, audience, expiry)."""

    subject: str                 # the `sub` of the ID token: with the provider, the only key of the account
    nonce: str                   # the `nonce` of the ID token; the route compares it with the one it sent
    email: str | None = None     # as told, possibly unverified: for display only
    name: str = ""


class IdentityProvider(Protocol):
    id: ProviderId
    label: str                   # "Google", "Microsoft"

    def authorization_url(self, *, redirect_uri: str, state: str, nonce: str, code_challenge: str) -> str:
        """Where to send the browser (authorization code flow, PKCE S256)."""
        ...

    def exchange(self, *, code: str, redirect_uri: str, code_verifier: str) -> VerifiedIdentity:
        """Exchange the code for tokens and verify the ID token. Raises LoginError. Called in a worker thread: it must have
        its own short network timeouts."""
        ...


_REGISTRY: dict[str, IdentityProvider] = {}


def register(provider: IdentityProvider) -> None:
    if provider.id not in get_args(ProviderId):
        raise ValueError(f"unknown provider id: {provider.id}")
    _REGISTRY[provider.id] = provider


def clear() -> None:
    _REGISTRY.clear()


def get(provider_id: str) -> IdentityProvider | None:
    return _REGISTRY.get(provider_id)


def configured() -> list[IdentityProvider]:
    return [_REGISTRY[i] for i in get_args(ProviderId) if i in _REGISTRY]
