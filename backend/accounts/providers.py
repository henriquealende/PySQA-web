"""The sign-in providers (#380): their interface and the registry. Google is in `google.py`; it is registered at start-up
only when both of its keys are set, so without them `configured()` is empty, `GET /api/auth/providers` says
`enabled: false` and the site shows no sign-in. Microsoft has its place in the contract but is not built (see `google.py`).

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

    def serves(self, host: str) -> bool:
        """Whether sign-in works for a person at this address (the Host header)."""
        ...

    def reachable(self) -> bool:
        """False while the provider is known not to answer. Must not wait for the network."""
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


def offered(host: str) -> list[IdentityProvider]:
    """The providers a person at this address can sign in with."""
    return [p for p in configured() if p.serves(host)]
