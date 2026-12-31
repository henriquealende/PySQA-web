"""The saved items of an account (#384): Batch models, processing flows, preferences, sensors and target sets (accounts/contract.py).

The server treats a payload as data: it limits its size and depth and refuses what the database or the JSON answer could
not give back; the browser validates the content with its own parsers (sensors and target sets are also checked here). Every statement filters by the user id of the
session. Every function takes a connection of `accounts.db` (one transaction).
"""
from __future__ import annotations

import json
import math
from datetime import timezone
from uuid import UUID

from . import sensors, targets
from .contract import MAX_ITEMS, MAX_PAYLOAD_BYTES, PREFERENCES_NAME, Item, ItemSummary
from .users import clean_text
from .web import AccountError

MAX_DEPTH = 32    # a flow or a model needs about 6
# the whole request: the payload as the browser writes it, the other fields, and room for spaces and \u escapes
MAX_BODY_BYTES = 2 * MAX_PAYLOAD_BYTES + 4096

_SUMMARY = "id, kind, name, revision, created_at, updated_at"


class BadItem(ValueError):
    """A name or a payload that cannot be kept (422)."""


def clean_name(kind: str | None, name: str) -> str:
    name = clean_text(name).replace("\n", " ").replace("\t", " ")
    if not name:
        raise BadItem("name is empty")
    if kind in ("preferences", "sensors") and name != PREFERENCES_NAME:
        raise BadItem(f'the {kind} are one item, named "{PREFERENCES_NAME}"')
    return name


def payload_text(payload: dict) -> str:
    """The payload as the compact JSON that is measured and stored."""
    pending: list[tuple[object, int]] = [(payload, 1)]
    while pending:
        value, depth = pending.pop()
        if isinstance(value, (dict, list)):
            if depth > MAX_DEPTH:
                raise BadItem("payload is nested too deeply")
            parts = [*value.keys(), *value.values()] if isinstance(value, dict) else value
            pending.extend((v, depth + 1) for v in parts)
        elif isinstance(value, str):
            if "\0" in value:
                raise BadItem("payload has a NUL character")
        elif isinstance(value, float) and not math.isfinite(value):
            raise BadItem("payload has a number that is not finite")
    text = json.dumps(payload, separators=(",", ":"), ensure_ascii=False, allow_nan=False)
    try:
        size = len(text.encode("utf-8"))
    except UnicodeEncodeError:
        raise BadItem("payload has an invalid character") from None
    if size > MAX_PAYLOAD_BYTES:
        raise AccountError("item_too_large")
    return text


def check_payload(kind: str, payload: dict) -> str:
    """`payload_text` and, for a kind the server knows the fields of, its content."""
    text = payload_text(payload)
    checker = {"sensors": sensors.problem, "targets": targets.problem}.get(kind)
    if checker and (why := checker(payload)):
        raise BadItem(why)
    return text


def _summary(row) -> dict:
    return {"id": row[0], "kind": row[1], "name": row[2], "revision": row[3],
            "created_at": row[4].astimezone(timezone.utc), "updated_at": row[5].astimezone(timezone.utc)}


def _write(conn, sql: str, params: tuple):
    """One insert or update, in a savepoint, with the database's refusals as account errors."""
    from psycopg import errors

    try:
        with conn.transaction():
            return conn.execute(sql, params).fetchone()
    except errors.UniqueViolation:
        raise AccountError("item_exists") from None
    except errors.CheckViolation:    # jsonb writes long numbers out: the backstop of the schema
        raise AccountError("item_too_large") from None
    except errors.DataError as e:
        raise BadItem("payload cannot be stored") from e


def listing(conn, user_id: UUID, kind: str | None) -> list[ItemSummary]:
    rows = conn.execute(f"SELECT {_SUMMARY} FROM saved_items WHERE user_id = %s AND (%s::text IS NULL OR kind = %s)"
                        " ORDER BY kind, lower(name), name", (user_id, kind, kind)).fetchall()
    return [ItemSummary(**_summary(r)) for r in rows]


def read(conn, user_id: UUID, item_id: UUID) -> Item:
    row = conn.execute(f"SELECT {_SUMMARY}, payload FROM saved_items WHERE id = %s AND user_id = %s",
                       (item_id, user_id)).fetchone()
    if row is None:
        raise AccountError("item_not_found")
    return Item(**_summary(row), payload=row[6])


def create(conn, user_id: UUID, kind: str, name: str, payload: dict) -> Item:
    name, text = clean_name(kind, name), check_payload(kind, payload)
    # the user's row is locked until the transaction ends: two creations cannot both pass the limit
    conn.execute("SELECT 1 FROM users WHERE id = %s FOR UPDATE", (user_id,))
    if conn.execute("SELECT 1 FROM saved_items WHERE user_id = %s AND kind = %s AND name = %s",
                    (user_id, kind, name)).fetchone():
        raise AccountError("item_exists")
    if conn.execute("SELECT count(*) FROM saved_items WHERE user_id = %s", (user_id,)).fetchone()[0] >= MAX_ITEMS:
        raise AccountError("item_limit")
    row = _write(conn, "INSERT INTO saved_items (user_id, kind, name, payload) VALUES (%s, %s, %s, %s::jsonb)"
                 f" RETURNING {_SUMMARY}, payload", (user_id, kind, name, text))
    return Item(**_summary(row), payload=row[6])


def update(conn, user_id: UUID, item_id: UUID, revision: int, name: str | None, payload: dict | None) -> Item:
    row = conn.execute("SELECT kind, revision FROM saved_items WHERE id = %s AND user_id = %s FOR UPDATE",
                       (item_id, user_id)).fetchone()
    if row is None:
        raise AccountError("item_not_found")
    if row[1] != revision:
        raise AccountError("item_conflict")
    columns, values = [], []
    if name is not None:
        columns.append("name = %s")
        values.append(clean_name(row[0], name))
    if payload is not None:
        columns.append("payload = %s::jsonb")
        values.append(check_payload(row[0], payload))
    if not columns:
        return read(conn, user_id, item_id)
    got = _write(conn, f"UPDATE saved_items SET {', '.join(columns)}, revision = revision + 1, updated_at = now()"
                 f" WHERE id = %s AND user_id = %s RETURNING {_SUMMARY}, payload", (*values, item_id, user_id))
    return Item(**_summary(got), payload=got[6])


def delete(conn, user_id: UUID, item_id: UUID) -> None:
    if conn.execute("DELETE FROM saved_items WHERE id = %s AND user_id = %s RETURNING id",
                    (item_id, user_id)).fetchone() is None:
        raise AccountError("item_not_found")
