"""Numbered SQL migrations: `migrations/NNNN_name.sql`, applied in order, once, each in its own transaction.

Every step runs under a transaction-level advisory lock and reads the table again inside it, so two processes starting at
the same time (a deploy overlapping the old one, several workers) apply each file exactly once. The lock is released by
the commit, so it also works through a connection pooler in transaction mode. A file that fails is rolled back whole.
Versions in the table that this code does not know (after a roll back to an older release) are left alone.
"""
from __future__ import annotations

import re
from pathlib import Path

MIGRATIONS_DIR = Path(__file__).parent / "migrations"
LOCK_KEY = 0x5059535141        # "PYSQA": the advisory lock of the migrations
_NAME = re.compile(r"^(\d{4})_[a-z0-9_]+\.sql$")


def migration_files(directory: Path = MIGRATIONS_DIR) -> list[tuple[int, Path]]:
    """(version, file) in order. A badly named or repeated number is a programming error."""
    found: dict[int, Path] = {}
    for path in sorted(Path(directory).glob("*.sql")):
        m = _NAME.match(path.name)
        if not m or int(m.group(1)) in found:
            raise RuntimeError(f"bad or repeated migration number: {path.name}")
        found[int(m.group(1))] = path
    return sorted(found.items())


def _locked(conn) -> None:
    """First statements of a migration transaction: generous but finite time limits, then the lock."""
    conn.execute("SET LOCAL lock_timeout = '30s'")
    conn.execute("SET LOCAL statement_timeout = '60s'")
    conn.execute("SELECT pg_advisory_xact_lock(%s)", (LOCK_KEY,))


def migrate(conn, directory: Path = MIGRATIONS_DIR) -> list[int]:
    """Apply what is pending on `conn` (a psycopg connection in autocommit) and return the versions applied by this call."""
    files = migration_files(directory)
    with conn.transaction():
        _locked(conn)
        conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations ("
                     " version integer PRIMARY KEY, name text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())")
        done = {row[0] for row in conn.execute("SELECT version FROM schema_migrations")}
    applied = []
    for version, path in files:
        if version in done:
            continue
        with conn.transaction():
            _locked(conn)
            if conn.execute("SELECT 1 FROM schema_migrations WHERE version = %s", (version,)).fetchone():
                continue    # another process did it while we waited for the lock
            conn.execute(path.read_text(encoding="utf-8"))
            conn.execute("INSERT INTO schema_migrations (version, name) VALUES (%s, %s)", (version, path.name))
        applied.append(version)
    return applied
