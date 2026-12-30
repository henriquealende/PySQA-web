"""Accounts database: optional Postgres and its migrations (#378).

Run from the backend folder:  python ../dev-tests/test_accounts_db.py      (no server of its own: TestClient)

Without a database the script checks that the app is unchanged without DATABASE_URL and with a database that refuses
connections or never answers. The migrations, the schema, and a database that goes away and comes back need a real
Postgres:

    PYSQA_TEST_DATABASE_URL=postgresql://user:password@localhost:5432/postgres

The user must be allowed to CREATE DATABASE: the test works only in databases it creates (pysqa_test_...) and drops.
Without the variable that part is SKIPPED, except under GitHub Actions, where it fails: CI must really run it.
"""
import io
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import warnings
import wave
from pathlib import Path

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_acc_")
os.environ.pop("DATABASE_URL", None)
sys.path.insert(0, os.getcwd())

import numpy as np                          # noqa: E402
from fastapi.testclient import TestClient   # noqa: E402

import main                                 # noqa: E402
from accounts import contract, db           # noqa: E402
from accounts.migrate import MIGRATIONS_DIR, migrate, migration_files   # noqa: E402
from utils.lang import set_lang             # noqa: E402

FAILS = []
SECRET = "s3cret-pw-4711"


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if not ok and detail != "" else ""), flush=True)
    if not ok:
        FAILS.append(name)


def wait_for(cond, seconds=20.0):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if cond():
            return True
        time.sleep(0.05)
    return cond()


def timed(f):
    t = time.monotonic()
    r = f()
    return r, time.monotonic() - t


def unavailable(d):
    """(raised DatabaseUnavailable, seconds) of one attempt to use the database."""
    t = time.monotonic()
    try:
        with d.connection() as conn:
            conn.execute("SELECT 1")
    except db.DatabaseUnavailable:
        return True, time.monotonic() - t
    return False, time.monotonic() - t


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def tone_wav():
    x = (0.3 * 32767 * np.sin(2 * np.pi * 1000 * np.arange(48000) / 48000)).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(48000)
        w.writeframes(x.tobytes())
    return buf.getvalue()


def analysis_works(client):
    session, audio = "acc-session-01", "acc-audio-" + uuid.uuid4().hex[:8]
    r = client.post("/api/audio/upload", data={"session_id": session, "audio_ids": [audio]},
                    files=[("files", ("tone.wav", tone_wav(), "audio/wav"))])
    if r.status_code != 200:
        return False
    r = client.post(f"/api/audio/{session}/{audio}/metrics", json={"metric_key": "sharpness_din"})
    return r.status_code == 200 and "global" in r.text


def app_with_database_url(url):
    """Start the real app with this DATABASE_URL and check that nothing but the accounts notices."""
    os.environ["DATABASE_URL"] = url
    t = time.monotonic()
    try:
        with TestClient(main.app) as c:
            started = time.monotonic() - t
            r, dt = timed(lambda: c.get("/api/health"))
            state = r.json().get("accounts")
            ok = analysis_works(c)
        return started, r.status_code, r.json().get("status"), dt, state, ok
    finally:
        os.environ.pop("DATABASE_URL", None)


# ── files and contract (nothing needed) ──────────────────────────────────────
versions = [v for v, _ in migration_files()]
check("migrations are numbered 1, 2, 3 ...", versions == list(range(1, len(versions) + 1)), versions)
check("no migration opens its own transaction",
      not any(line.strip().upper().startswith(("BEGIN", "COMMIT", "ROLLBACK"))
              for _, p in migration_files() for line in p.read_text(encoding="utf-8").splitlines()))
set_lang("en")
body = contract.error_body("account_required")
check("error body: code and English text", body["code"] == "account_required" and "Sign in" in body["detail"], body)
set_lang("pt")
check("error body: Portuguese by default", "Entre" in contract.error_body("account_required")["detail"])
check("error status", contract.error_status("account_required") == 401 and contract.error_status("item_too_large") == 413)
try:
    contract.ProfileUpdate(display_name="a", email="x@example.org")
    check("a body with an unknown field is refused", False)
except ValueError:
    check("a body with an unknown field is refused", True)
check("the contract registers no route", not any(getattr(r, "path", "").startswith(("/api/auth", "/api/me")) for r in main.app.routes))

# ── without DATABASE_URL ─────────────────────────────────────────────────────
code = """
import json, sys, warnings; warnings.filterwarnings('ignore'); sys.path.insert(0, '.')
from fastapi.testclient import TestClient
import main
from accounts import db
with TestClient(main.app) as c:
    h = c.get('/api/health').json()
    try:
        with db.connection(): refused = False
    except db.DatabaseUnavailable: refused = True
print(json.dumps([h['status'], h['accounts'], refused, 'psycopg' in sys.modules, 'psycopg_pool' in sys.modules]))
"""
out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=dict(os.environ), timeout=300)
try:
    got = json.loads(out.stdout.strip().splitlines()[-1])
except (IndexError, ValueError):
    got = out.stderr[-2000:]
check("no DATABASE_URL: health ok, accounts off, psycopg not even imported",
      got == ["ok", {"configured": False, "state": "off"}, True, False, False], got)
with TestClient(main.app) as c:
    check("no DATABASE_URL: upload and a metric work", analysis_works(c))

# ── database down, hung or badly written ─────────────────────────────────────
down = f"postgresql://pysqa:{SECRET}@127.0.0.1:{free_port()}/pysqa"
started, status, health, dt, state, ok = app_with_database_url(down)
check("database down: the app starts without waiting", started < 3, started)
check("database down: /api/health answers ok at once", status == 200 and health == "ok" and dt < 1, (status, health, dt))
check("database down: accounts not ready", state["configured"] and state["state"] in ("starting", "unavailable"), state)
check("database down: upload and a metric work", ok)

hung = socket.socket()
hung.bind(("127.0.0.1", 0))
hung.listen(32)    # accepts the TCP connection, never says a word
started, status, health, dt, state, ok = app_with_database_url(f"postgresql://pysqa:{SECRET}@127.0.0.1:{hung.getsockname()[1]}/pysqa")
check("database that never answers: the app starts without waiting", started < 3, started)
check("database that never answers: health ok at once, analyses work", status == 200 and health == "ok" and dt < 1 and ok, (dt, ok))
d = db.Database(f"postgresql://pysqa@127.0.0.1:{hung.getsockname()[1]}/pysqa?sslmode=disable")
d.start()
check("database that never answers: the attempt times out by itself", wait_for(lambda: d.state == "unavailable", 10), d.state)
refused, dt = unavailable(d)
check("database that never answers: a request is refused at once", refused and dt < 0.5, dt)
_, dt = timed(d.stop)
check("stop() returns in a few seconds", dt < 6, dt)
hung.close()

code = """
import sys, time; sys.path.insert(0, '.')
from accounts import db
for url in (sys.argv[1], 'this is not a url ' + sys.argv[2]):
    d = db.Database(url); d.start(); time.sleep(1.5); print('STATE', d.state); d.stop()
"""
out = subprocess.run([sys.executable, "-c", code, down, SECRET], capture_output=True, text=True, timeout=120)
log = out.stdout + out.stderr
check("an invalid DATABASE_URL turns the accounts off without failing",
      out.returncode == 0 and log.count("STATE unavailable") == 2 and "not a valid connection string" in log, log[-800:])
check("the password never reaches the log", SECRET not in log, log[-800:])

# ── with a real Postgres ─────────────────────────────────────────────────────
ADMIN = os.environ.get("PYSQA_TEST_DATABASE_URL", "").strip()


class Proxy:
    """A TCP forwarder in front of Postgres that can be cut and restored: a database that goes away and comes back."""

    def __init__(self, host, port):
        self.target, self.port = (host, port), free_port()
        self.listener, self.socks = None, []

    def up(self):
        s = socket.socket()
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind(("127.0.0.1", self.port))
        s.listen(32)
        self.listener = s
        threading.Thread(target=self._accept, args=(s,), daemon=True).start()

    def _accept(self, listener):
        while True:
            try:
                a, _ = listener.accept()
                b = socket.create_connection(self.target, timeout=5)
                b.settimeout(None)
            except OSError:
                return
            self.socks += [a, b]
            for src, dst in ((a, b), (b, a)):
                threading.Thread(target=self._pipe, args=(src, dst), daemon=True).start()

    @staticmethod
    def _pipe(src, dst):
        try:
            while data := src.recv(65536):
                dst.sendall(data)
        except OSError:
            pass
        for s in (src, dst):
            try:
                s.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def down(self):
        for s in [self.listener] + self.socks:
            if s is not None:
                try:
                    s.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass
                s.close()
        self.listener, self.socks = None, []


def postgres_checks():
    import psycopg
    from psycopg.conninfo import conninfo_to_dict, make_conninfo

    made = []
    admin = psycopg.connect(ADMIN, autocommit=True, connect_timeout=10)

    def new_database():
        name = "pysqa_test_" + uuid.uuid4().hex[:12]
        admin.execute(f'CREATE DATABASE "{name}"')
        made.append(name)
        return make_conninfo(ADMIN, dbname=name)

    def connect(url):
        return psycopg.connect(url, autocommit=True, connect_timeout=10)

    def tables(conn):
        return {r[0] for r in conn.execute("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")}

    def refused(conn, sql, params, error):
        try:
            with conn.transaction():
                conn.execute(sql, params)
        except error:
            return True
        return False

    try:
        # empty database, then an already migrated one
        url = new_database()
        with connect(url) as conn:
            check("empty database: every migration applied", migrate(conn) == versions)
            expected = {"users", "identities", "auth_sessions", "consents", "saved_items", "schema_migrations"}
            check("empty database: the tables exist", tables(conn) == expected, tables(conn))
            columns = {r[0] for r in conn.execute("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public'")}
            check("no column for passwords, IP addresses, audio or results",
                  not [c for c in columns if any(w in c for w in ("password", "ip_", "address", "audio", "result", "agent"))], columns)
            uid = conn.execute("INSERT INTO users (display_name) VALUES ('Ana') RETURNING id").fetchone()[0]
        with connect(url) as conn:
            check("migrated database: nothing to apply", migrate(conn) == [])
            check("migrated database: the data is still there",
                  conn.execute("SELECT count(*) FROM users").fetchone()[0] == 1
                  and [r[0] for r in conn.execute("SELECT version FROM schema_migrations ORDER BY 1")] == versions)

            # schema
            other = conn.execute("INSERT INTO users DEFAULT VALUES RETURNING id").fetchone()[0]
            add = "INSERT INTO identities (provider, subject, user_id, email) VALUES (%s, %s, %s, %s)"
            conn.execute(add, ("google", "sub-1", uid, "same@example.org"))
            conn.execute(add, ("microsoft", "sub-1", other, "same@example.org"))
            check("the same e-mail on two accounts is allowed (never a key)",
                  conn.execute("SELECT count(DISTINCT user_id) FROM identities WHERE email = 'same@example.org'").fetchone()[0] == 2)
            check("(provider, subject) is unique", refused(conn, add, ("google", "sub-1", other, None), psycopg.errors.UniqueViolation))
            session = "INSERT INTO auth_sessions (token_hash, user_id, expires_at) VALUES (%s, %s, now() + %s * interval '1 day')"
            check("a session stores a 32-byte hash only",
                  refused(conn, session, (b"a plain token", uid, 1), psycopg.errors.CheckViolation))
            check("a session must expire in the future", refused(conn, session, (b"x" * 32, uid, -1), psycopg.errors.CheckViolation))
            conn.execute(session, (b"x" * 32, uid, 30))
            conn.execute("INSERT INTO consents (user_id, policy_version) VALUES (%s, '1')", (uid,))
            item = "INSERT INTO saved_items (user_id, kind, name, payload) VALUES (%s, %s, %s, %s::jsonb)"
            conn.execute(item, (uid, "batch_flow", "f", json.dumps({"a": 1})))
            check("item: same kind and name once per user",
                  refused(conn, item, (uid, "batch_flow", "f", "{}"), psycopg.errors.UniqueViolation))
            check("item: unknown kind refused", refused(conn, item, (uid, "audio", "a", "{}"), psycopg.errors.CheckViolation))
            check("item: payload must be an object", refused(conn, item, (uid, "batch_model", "l", "[1]"), psycopg.errors.CheckViolation))
            check("item: oversized payload refused", refused(conn, item, (uid, "batch_model", "big", json.dumps({"a": "x" * 600_000})),
                                                             psycopg.errors.CheckViolation))
            worst = json.dumps({"a": [1] * ((contract.MAX_PAYLOAD_BYTES - 8) // 2)}, separators=(",", ":"))
            conn.execute(item, (uid, "batch_model", "n" * contract.MAX_NAME, worst))
            check("item: the largest payload and name of the contract fit", len(worst) <= contract.MAX_PAYLOAD_BYTES)
            conn.execute("UPDATE users SET display_name = %s, company = %s, sector = %s, intended_use = %s WHERE id = %s",
                         ("n" * contract.MAX_NAME, "c" * contract.MAX_NAME, "s" * contract.MAX_NAME, "u" * contract.MAX_USE, uid))
            conn.execute("DELETE FROM users WHERE id = %s", (uid,))
            left = [conn.execute(f"SELECT count(*) FROM {t} WHERE user_id = %s", (uid,)).fetchone()[0]
                    for t in ("identities", "auth_sessions", "consents", "saved_items")]
            check("deleting a user deletes everything of theirs", left == [0, 0, 0, 0], left)
            check("... and nothing of anyone else", conn.execute("SELECT count(*) FROM identities").fetchone()[0] == 1)

        # several processes starting at once on an empty database
        slow = Path(tempfile.mkdtemp(prefix="pysqa_mig_"))
        (slow / "0001_a.sql").write_text("CREATE TABLE a (n int); SELECT pg_sleep(0.4); INSERT INTO a VALUES (1);", encoding="utf-8")
        (slow / "0002_b.sql").write_text("CREATE TABLE b (n int); SELECT pg_sleep(0.4);", encoding="utf-8")
        for label, directory, expected in (("test migrations", slow, [1, 2]), ("real migrations", MIGRATIONS_DIR, versions)):
            url, results, errors = new_database(), [], []
            barrier = threading.Barrier(6)

            def run():
                try:
                    with connect(url) as conn:
                        barrier.wait(timeout=20)
                        results.extend(migrate(conn, directory))
                except Exception as e:    # noqa: BLE001
                    errors.append(repr(e))

            threads = [threading.Thread(target=run) for _ in range(6)]
            for t in threads:
                t.start()
            for t in threads:
                t.join(timeout=60)
            check(f"six at once, {label}: no error, each applied exactly once",
                  not errors and sorted(results) == expected, (errors, results))

        # a failing file is rolled back whole and can be applied once fixed
        url = new_database()
        bad = Path(tempfile.mkdtemp(prefix="pysqa_mig_"))
        (bad / "0001_a.sql").write_text("CREATE TABLE a (n int);", encoding="utf-8")
        (bad / "0002_b.sql").write_text("CREATE TABLE b (n int); SELECT 1/0;", encoding="utf-8")
        with connect(url) as conn:
            try:
                migrate(conn, bad)
                failed = False
            except psycopg.Error:
                failed = True
            check("a failing migration raises; the earlier one stays, it leaves nothing",
                  failed and tables(conn) == {"a", "schema_migrations"}, tables(conn))
            (bad / "0002_b.sql").write_text("CREATE TABLE b (n int);", encoding="utf-8")
            check("... and is applied once fixed", migrate(conn, bad) == [2])

        # the pool, limits
        url = new_database()
        d = db.Database(url)
        d.start()
        check("Database: ready after the background migration", wait_for(d.available), d.state)
        with d.connection() as conn:
            conn.execute("INSERT INTO users (display_name) VALUES ('kept')")
        try:
            with d.connection() as conn:
                conn.execute("INSERT INTO users (display_name) VALUES ('rolled back')")
                raise KeyError("x")
        except KeyError:
            pass
        with d.connection() as conn:
            names = [r[0] for r in conn.execute("SELECT display_name FROM users")]
        check("connection(): one transaction, committed or rolled back", names == ["kept"], names)
        t = time.monotonic()
        try:
            with d.connection(statement_timeout_ms=200) as conn:
                conn.execute("SELECT pg_sleep(10)")
            slow_refused = False
        except db.DatabaseUnavailable:
            slow_refused = True
        check("a slow statement is cut off", slow_refused and time.monotonic() - t < 3, time.monotonic() - t)
        check("... and the database stays available", d.available() and not unavailable(d)[0], d.state)
        d.stop()

        # down at start, comes back, goes away, comes back
        url = new_database()
        real = conninfo_to_dict(url)
        proxy = Proxy(real.get("host") or "localhost", int(real.get("port") or 5432))
        via = make_conninfo(url, host="127.0.0.1", hostaddr="127.0.0.1", port=proxy.port, sslmode="disable")
        d = db.Database(via, retry_s=(0.2, 0.5))
        d.start()
        check("down at start: unavailable", wait_for(lambda: d.state == "unavailable"), d.state)
        refused_now, dt = unavailable(d)
        check("down at start: a request is refused at once", refused_now and dt < 0.5, dt)
        proxy.up()
        check("comes back: ready by itself", wait_for(d.available), d.state)
        with connect(url) as conn:
            check("comes back: the migrations were applied then",
                  [r[0] for r in conn.execute("SELECT version FROM schema_migrations ORDER BY 1")] == versions)
        check("comes back: usable", not unavailable(d)[0])
        proxy.down()
        refused_now, dt = unavailable(d)
        check("goes away while running: DatabaseUnavailable within a few seconds", refused_now and dt < 8, dt)
        check("... then known to be unavailable", wait_for(lambda: d.state == "unavailable"), d.state)
        refused_now, dt = unavailable(d)
        check("... and refused at once", refused_now and dt < 0.5, dt)
        proxy.up()
        check("comes back again: ready", wait_for(d.available), d.state)
        check("comes back again: usable", not unavailable(d)[0])
        d.stop()
        check("stopped: off and refused", d.state == "off" and unavailable(d)[0], d.state)
        proxy.down()

        # the app itself with a working database
        url = new_database()
        os.environ["DATABASE_URL"] = url
        try:
            with TestClient(main.app) as c:
                check("app with a database: health says ready",
                      wait_for(lambda: c.get("/api/health").json()["accounts"] == {"configured": True, "state": "ready"}),
                      c.get("/api/health").json().get("accounts"))
                check("app with a database: upload and a metric work", analysis_works(c))
        finally:
            os.environ.pop("DATABASE_URL", None)
    finally:
        for name in made:
            admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        admin.close()


if ADMIN:
    postgres_checks()
elif os.environ.get("GITHUB_ACTIONS"):
    check("CI gives a test database (PYSQA_TEST_DATABASE_URL, see .github/workflows/ci.yml)", False)
else:
    print("SKIPPED: migrations, schema and database-comes-back checks need a Postgres. Set PYSQA_TEST_DATABASE_URL "
          "(a user that may CREATE DATABASE) to run them; CI does.")

print(f"\nFAILS: {len(FAILS)} {FAILS}")
sys.exit(1 if FAILS else 0)
