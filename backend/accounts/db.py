"""Access to the accounts database (Postgres, `DATABASE_URL`). Optional: without the variable nothing here runs, and
psycopg is not even imported.

Nothing in this module may delay a request that does not use the database, or the start of the server:

- `start()` returns at once. A background thread connects and applies the migrations, and retries with a growing pause
  while the database is away (also when it went away later).
- While the database is not ready, `connection()` raises `DatabaseUnavailable` immediately, without trying.
- Connections, the wait for one, statements and a silent network all have short time limits.
- The pool keeps no idle connection open longer than a minute, so a database that suspends itself can.

States (`status()["state"]`, also in `/api/health`, which never queries the database): `off` (no DATABASE_URL),
`starting` (first connection not finished), `ready`, `unavailable`. It is the last known state, not a live probe.

Use:

    from accounts import db
    if db.available():
        with db.connection() as conn:     # one transaction: committed at the end, rolled back on an exception
            conn.execute("SELECT ... WHERE id = %s", (user_id,))

Errors of the data (a unique violation ...) come through as psycopg's; a lost or slow database is `DatabaseUnavailable`.
Code that only *asks* for an account (the gating of #382) must treat both `not available()` and `DatabaseUnavailable` as
"everything open".

The log lines of this module name the kind of error only: a driver message about a badly written DATABASE_URL can repeat
parts of it, password included (so it is checked before anything else sees it). The pool's own warnings carry the message
of libpq (host, port, user), never the password.
"""
from __future__ import annotations

import os
import threading
from contextlib import contextmanager
from pathlib import Path

from .migrate import MIGRATIONS_DIR, migrate

POOL_MAX = 4                   # one uvicorn process on 1 CPU
CONNECT_TIMEOUT_S = 3          # opening a connection
POOL_TIMEOUT_S = 3.0           # waiting for a free one
STATEMENT_TIMEOUT_MS = 5000    # each statement of a request
MAX_IDLE_S = 60
RETRY_S = (1, 2, 5, 10, 30)    # pause between attempts while the database is away; the last one repeats
# libpq: fail on a network that stops answering instead of waiting for minutes
CONNECT_ARGS = {"autocommit": True, "prepare_threshold": None,    # no prepared statements: works behind PgBouncer
                "connect_timeout": CONNECT_TIMEOUT_S, "keepalives": 1, "keepalives_idle": 30,
                "keepalives_interval": 5, "keepalives_count": 3, "tcp_user_timeout": 5000}


class DatabaseUnavailable(Exception):
    """No database configured, not reachable, or too slow."""


def _log(text: str) -> None:
    print(f"[accounts] {text}", flush=True)


def _kind(e: BaseException) -> str:
    state = getattr(e, "sqlstate", None)
    return f"{type(e).__name__} (SQLSTATE {state})" if state else type(e).__name__


class Database:
    """One database. The app uses the module's functions; tests make their own instances."""

    def __init__(self, url: str | None, migrations_dir: Path = MIGRATIONS_DIR, retry_s: tuple[float, ...] = RETRY_S):
        self.url = (url or "").strip()
        self.migrations_dir = migrations_dir
        self.retry_s = retry_s
        self.state = "off"
        self._pool = None
        self._worker: threading.Thread | None = None
        self._lock = threading.Lock()
        self._stop = threading.Event()

    # ── life cycle ───────────────────────────────────────────────────────
    def start(self) -> None:
        """Begin connecting in the background; does nothing without a URL. Never raises, never waits for the database."""
        if not self.url or self.state != "off":
            return
        try:
            import psycopg
            import psycopg_pool  # noqa: F401
            psycopg.conninfo.conninfo_to_dict(self.url)
        except ImportError:
            self.state = "unavailable"
            _log("DATABASE_URL is set but psycopg is not installed (pip install -r requirements.txt); accounts are off.")
            return
        except Exception as e:
            self.state = "unavailable"
            _log(f"DATABASE_URL is not a valid connection string ({_kind(e)}); accounts are off.")
            return
        self._stop.clear()
        self.state = "starting"
        self._check()

    def stop(self) -> None:
        self._stop.set()
        with self._lock:
            worker = self._worker
        if worker:
            worker.join(timeout=CONNECT_TIMEOUT_S + 2)
        self._close_pool()
        self.state = "off"

    # ── background connection ────────────────────────────────────────────
    def _check(self) -> None:
        """Run the worker that (re)tests the database, unless one is already running."""
        with self._lock:
            if self._worker is None and not self._stop.is_set():
                self._worker = threading.Thread(target=self._run, name="accounts-db", daemon=True)
                self._worker.start()

    def _run(self) -> None:
        import psycopg

        pause, failures = 0.0, 0
        while not self._stop.wait(pause):
            try:
                with psycopg.connect(self.url, **CONNECT_ARGS) as conn:
                    applied = migrate(conn, self.migrations_dir)
                with self._lock:
                    if self._stop.is_set():
                        break
                    if self._pool is None:
                        self._pool = self._new_pool()
                    was, self.state = self.state, "ready"
                    self._worker = None
                if applied:
                    _log(f"applied migrations {applied}.")
                if was != "ready":
                    _log("database ready.")
                return
            except Exception as e:    # whatever it is, the server goes on without accounts and tries again
                if self.state != "unavailable":
                    _log(f"database unavailable: {_kind(e)}; analyses are not affected, retrying.")
                self.state = "unavailable"
                self._close_pool()    # a fresh pool afterwards: the old one backs off for minutes on its own
                pause = self.retry_s[min(failures, len(self.retry_s) - 1)]
                failures += 1
        with self._lock:
            self._worker = None

    def _new_pool(self):
        from psycopg_pool import ConnectionPool

        return ConnectionPool(self.url, kwargs=CONNECT_ARGS, min_size=0, max_size=POOL_MAX, timeout=POOL_TIMEOUT_S,
                              max_idle=MAX_IDLE_S, check=ConnectionPool.check_connection, open=True, name="accounts")

    def _close_pool(self) -> None:
        with self._lock:
            pool, self._pool = self._pool, None
        if pool is not None:
            pool.close(timeout=1)

    # ── use ──────────────────────────────────────────────────────────────
    def available(self) -> bool:
        return self.state == "ready"

    def status(self) -> dict:
        return {"configured": bool(self.url), "state": self.state}

    @contextmanager
    def connection(self, statement_timeout_ms: int = STATEMENT_TIMEOUT_MS):
        """A pooled connection inside one transaction. See the module's text."""
        pool = self._pool
        if self.state != "ready" or pool is None:
            raise DatabaseUnavailable(self.state)
        import psycopg
        from psycopg_pool import PoolTimeout

        try:
            with pool.connection() as conn, conn.transaction():
                # LOCAL: set per transaction, so it holds through a pooler in transaction mode too
                conn.execute("SELECT set_config('statement_timeout', %s, true)", (str(int(statement_timeout_ms)),))
                yield conn
        except psycopg.errors.QueryCanceled as e:    # the statement limit: the database itself is there
            raise DatabaseUnavailable("timeout") from e
        except (psycopg.OperationalError, PoolTimeout) as e:
            self._check()    # the worker decides whether the database is really gone
            raise DatabaseUnavailable(_kind(e)) from e


# ── the app's database ────────────────────────────────────────────────────
_db = Database(None)


def start() -> None:
    """Called once at server start (main.py): reads DATABASE_URL."""
    global _db
    _db.stop()
    _db = Database(os.environ.get("DATABASE_URL"))
    _db.start()


def stop() -> None:
    _db.stop()


def available() -> bool:
    return _db.available()


def status() -> dict:
    return _db.status()


def connection(statement_timeout_ms: int = STATEMENT_TIMEOUT_MS):
    return _db.connection(statement_timeout_ms)
