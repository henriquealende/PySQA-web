"""The accounts: creation from a verified identity, profile, consent, export and deletion.

An account is found by (provider, subject) and by nothing else: an e-mail is stored to be shown, never to find or merge.
Every query of personal data filters by the user id, which the caller got from the session. Every function takes a
connection of `accounts.db` (one transaction).
"""
from __future__ import annotations

from datetime import datetime, timezone
from uuid import UUID

from .contract import MAX_NAME, AccountExport, Consent, Identity, Item, Me, Profile
from .policy import PRIVACY_VERSION
from .providers import LoginError, VerifiedIdentity

MAX_SUBJECT = 255
MAX_EMAIL = 320
_PROFILE_FIELDS = ("display_name", "language", "company", "sector", "intended_use")


class PolicyRequired(Exception):
    """The current privacy policy was not accepted."""


def clean_text(value: str) -> str:
    """Text a person or a provider typed, without what the database refuses (NUL, lone surrogates) or nobody sees
    (control characters other than line break and tab)."""
    value = value.encode("utf-8", "ignore").decode("utf-8")
    return "".join(c for c in value if c in "\n\t" or (ord(c) >= 32 and not 127 <= ord(c) < 160)).strip()


def _utc(t: datetime) -> datetime:
    return t.astimezone(timezone.utc)


# ── sign-in ───────────────────────────────────────────────────────────────
def sign_in(conn, provider: str, identity: VerifiedIdentity, policy_version: str | None, language: str) -> UUID:
    """The user of this verified identity, created if it is new.

    A new account needs the current policy (`PolicyRequired` otherwise). An existing one signs in either way, and the
    current version is recorded when it is the one accepted."""
    subject = identity.subject
    if not isinstance(subject, str) or not 1 <= len(subject) <= MAX_SUBJECT or clean_text(subject) != subject:
        raise LoginError("bad subject")
    email = clean_text(identity.email or "")
    email = email if 0 < len(email) <= MAX_EMAIL else None
    accepted = policy_version == PRIVACY_VERSION

    find = "SELECT user_id FROM identities WHERE provider = %s AND subject = %s"
    row = conn.execute(find, (provider, subject)).fetchone()
    if row is None:
        if not accepted:
            raise PolicyRequired()
        name = clean_text(identity.name).replace("\n", " ")[:MAX_NAME]
        from psycopg import Rollback

        with conn.transaction():    # a savepoint: two sign-ins of a new person at once leave one user, not two
            user_id = conn.execute("INSERT INTO users (display_name, language) VALUES (%s, %s) RETURNING id",
                                   (name, "en" if language == "en" else "pt")).fetchone()[0]
            added = conn.execute("INSERT INTO identities (provider, subject, user_id, email) VALUES (%s, %s, %s, %s)"
                                 " ON CONFLICT (provider, subject) DO NOTHING RETURNING user_id",
                                 (provider, subject, user_id, email)).fetchone()
            if added is None:
                raise Rollback()    # leaves the savepoint only
            row = added
        if row is None:
            row = conn.execute(find, (provider, subject)).fetchone()
            if row is None:    # the other sign-in's account was deleted in between
                raise LoginError("identity gone")
    else:
        conn.execute("UPDATE identities SET email = %s WHERE provider = %s AND subject = %s", (email, provider, subject))
    if accepted:
        accept_policy(conn, row[0], policy_version)
    return row[0]


def accept_policy(conn, user_id: UUID, policy_version: str) -> None:
    if policy_version != PRIVACY_VERSION:
        raise PolicyRequired()
    conn.execute("INSERT INTO consents (user_id, policy_version) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                 (user_id, policy_version))


# ── the account ───────────────────────────────────────────────────────────
def _profile(conn, user_id: UUID) -> Profile:
    row = conn.execute("SELECT display_name, language, company, sector, intended_use, created_at FROM users"
                       " WHERE id = %s", (user_id,)).fetchone()
    return Profile(display_name=row[0], language=row[1], company=row[2], sector=row[3], intended_use=row[4],
                   created_at=_utc(row[5]))


def _identities(conn, user_id: UUID) -> list[Identity]:
    rows = conn.execute("SELECT provider, email, created_at FROM identities WHERE user_id = %s"
                        " ORDER BY created_at, provider", (user_id,)).fetchall()
    return [Identity(provider=r[0], email=r[1], created_at=_utc(r[2])) for r in rows]


def _consents(conn, user_id: UUID) -> list[Consent]:
    rows = conn.execute("SELECT policy_version, accepted_at FROM consents WHERE user_id = %s"
                        " ORDER BY accepted_at, policy_version", (user_id,)).fetchall()
    return [Consent(policy_version=r[0], accepted_at=_utc(r[1])) for r in rows]


def me(conn, user_id: UUID) -> Me:
    consents = _consents(conn, user_id)
    return Me(**_profile(conn, user_id).model_dump(), identities=_identities(conn, user_id),
              consent=consents[-1] if consents else None, policy_version=PRIVACY_VERSION)


def update_profile(conn, user_id: UUID, changes: dict[str, str | None]) -> None:
    """Change the fields given (None = not given)."""
    values = {}
    for field in _PROFILE_FIELDS:
        value = changes.get(field)
        if value is not None:
            values[field] = clean_text(value)
    if values:    # the column names come from _PROFILE_FIELDS only
        columns = ", ".join(f"{field} = %s" for field in values)
        conn.execute(f"UPDATE users SET {columns}, updated_at = now() WHERE id = %s", (*values.values(), user_id))


def export(conn, user_id: UUID) -> AccountExport:
    """Everything the account holds; the saved items (#384) are read here already."""
    rows = conn.execute("SELECT id, kind, name, revision, created_at, updated_at, payload FROM saved_items"
                        " WHERE user_id = %s ORDER BY kind, name", (user_id,)).fetchall()
    items = [Item(id=r[0], kind=r[1], name=r[2], revision=r[3], created_at=_utc(r[4]), updated_at=_utc(r[5]), payload=r[6])
             for r in rows]
    return AccountExport(exported_at=datetime.now(timezone.utc), profile=_profile(conn, user_id),
                         identities=_identities(conn, user_id), consents=_consents(conn, user_id), items=items)


def delete(conn, user_id: UUID) -> None:
    """The user and, by ON DELETE CASCADE, identities, sessions, consents and items."""
    conn.execute("DELETE FROM users WHERE id = %s", (user_id,))
