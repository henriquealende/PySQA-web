"""Signed-in browsers. The cookie carries a random token of 32 bytes; the database keeps only its SHA-256, and every
lookup is by that hash. A token is only ever made here, at sign-in: one sent by a client is never adopted.

Every function takes a connection of `accounts.db` (one transaction).
"""
from __future__ import annotations

import hashlib
import re
import secrets
from datetime import timedelta
from uuid import UUID

SESSION_LIFETIME = timedelta(days=30)    # from the sign-in, not extended by use
MAX_SESSIONS_PER_USER = 20               # the oldest ones end when a new one passes this
_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")


def _hash(token: str | None) -> bytes | None:
    """The stored key of a token; None for anything that cannot be one of ours."""
    if not token or not _TOKEN.fullmatch(token):
        return None
    return hashlib.sha256(token.encode("ascii")).digest()


def create(conn, user_id: UUID, previous_token: str | None = None) -> str:
    """A new session of the user; the one the browser had before ends (rotation). Returns the token for the cookie.
    Expired sessions of everyone are removed on the way."""
    revoke(conn, previous_token)
    conn.execute("DELETE FROM auth_sessions WHERE expires_at <= now()")
    token = secrets.token_urlsafe(32)
    conn.execute("INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (%s, %s, now() + %s)",
                 (_hash(token), user_id, SESSION_LIFETIME))
    conn.execute("DELETE FROM auth_sessions WHERE token_hash IN (SELECT token_hash FROM auth_sessions WHERE user_id = %s"
                 " ORDER BY created_at DESC, token_hash OFFSET %s)", (user_id, MAX_SESSIONS_PER_USER))
    return token


def user_of(conn, token: str | None) -> UUID | None:
    """The user of a live session, or None (unknown, expired, revoked or malformed token)."""
    key = _hash(token)
    if key is None:
        return None
    row = conn.execute("SELECT user_id FROM auth_sessions WHERE token_hash = %s AND expires_at > now()", (key,)).fetchone()
    return row[0] if row else None


def revoke(conn, token: str | None) -> None:
    key = _hash(token)
    if key is not None:
        conn.execute("DELETE FROM auth_sessions WHERE token_hash = %s", (key,))
