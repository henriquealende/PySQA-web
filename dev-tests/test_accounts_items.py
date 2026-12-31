"""The saved items of an account, /api/me/items (#384): isolation between users, limits, conflicts, export and deletion.

Run from the backend folder:  python ../dev-tests/test_accounts_items.py

Needs a real Postgres for almost everything (PYSQA_TEST_DATABASE_URL, a user that may CREATE DATABASE; only throw-away
pysqa_test_... databases are used). Without the variable only the checks without a database run, except under GitHub
Actions, where it fails. The provider is dev-tests/fake_provider.py.
"""
import json
import os
import sys
import tempfile
import threading
import time
import uuid
import warnings
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

warnings.filterwarnings("ignore")
HERE = Path(__file__).resolve().parent
TMP = Path(tempfile.mkdtemp(prefix="pysqa_accitems_"))
os.environ["PYSQA_TMP_DIR"] = str(TMP / "sessions")
os.environ.pop("DATABASE_URL", None)
sys.path[:0] = [os.getcwd(), str(HERE)]

from fastapi.testclient import TestClient   # noqa: E402

import main                                          # noqa: E402
from accounts import contract, db, items, providers  # noqa: E402
from accounts import sensors as sensor_rules      # noqa: E402
from accounts import targets as target_rules      # noqa: E402
from accounts.policy import PRIVACY_VERSION          # noqa: E402
from fake_provider import FakeProvider               # noqa: E402
from routers import auth                             # noqa: E402

FAILS = []
SITE = "https://pysqa.com"
SAME = {"Origin": SITE, "X-Lang": "en"}
EVIL = {"Origin": "https://evil.example"}
NOBODY = "00000000-0000-0000-0000-000000000000"


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {str(detail)[:400]}" if not ok and detail != "" else ""), flush=True)
    if not ok:
        FAILS.append(name)


def client():
    return TestClient(main.app, base_url=SITE, follow_redirects=False)


def code_of(r):
    try:
        return r.json().get("code")
    except ValueError:
        return r.text[:100]


def flow(n=1):
    return {"format": "pysqa-batch-flow", "version": 1, "flow": {"tacho": None, "trunk": [], "branches": [{"id": "r1", "n": n}]}}


def body(name="f", payload=None, kind="batch_flow"):
    return {"kind": kind, "name": name, "payload": flow() if payload is None else payload}


def sized(n):
    """A payload whose compact JSON has exactly n bytes."""
    return {"x": "a" * (n - len('{"x":""}'))}


# ── target sets (#402): checked by the server too ──
MASK = {"analysis": {"type": "octave", "params": {"weighting": "A"}},
        "limit": {"limit_mode": "mask", "mask": "1000; 60\n2000; 58\t40", "unit": "dB(A)", "x_unit": "Hz", "need_cal": True, "x_min": 0}}


def target(**changes):
    return {"format": "pysqa-targets", "version": 1, "name": "Ventilador V1", "description": "d", "savedAt": "2026-12-31T12:00:00.000Z",
            "limits": [{"metric": "loudness_zwk", "stat": "n5", "min": None, "max": 4.5, "unit": "sone"}], "flow": [MASK], **changes}


def lim(**c):
    return target(limits=[{**target()["limits"][0], **c}])


def mask(**c):
    return target(flow=[{**MASK, "limit": {**MASK["limit"], **c}}])


check("targets: a good set", target_rules.problem(target()) is None and target_rules.problem(target(limits=[])) is None
      and target_rules.problem(target(flow=[], savedAt="", description="")) is None)
BAD_SETS = {
    "another format": target(format="x"), "a newer version": target(version=2), "an extra field": {**target(), "x": 1},
    "no name": target(name="  "), "long name": target(name="a" * 81), "control character": target(name="a\u202e"),
    "long description": target(description="d" * 501), "bad date": target(savedAt="yesterday"), "nothing": target(limits=[], flow=[]),
    "too many": target(limits=[{**target()["limits"][0], "metric": f"m{i}x"} for i in range(61)]),
    "repeated metric": target(limits=target()["limits"] * 2), "bad metric": lim(metric="__proto__"), "bad stat": lim(stat="n99"),
    "no bound": lim(max=None), "text bound": lim(max="4"), "infinite": lim(max=float("inf")), "boolean": lim(max=True),
    "long unit": lim(unit="u" * 21), "extra limit field": lim(x=1), "unknown setting": mask(golden="file.wav"),
    "relative to the batch": mask(limit_mode="mean"), "relative value": mask(limit_mode="value", v_ref="median"),
    "no unit": mask(unit=""), "long mask": mask(mask="1;2\n" * 6000), "NUL in mask": mask(mask="1;2\x00"),
    "nested setting": mask(on_curve={"a": 1}), "bad analysis": target(flow=[{**MASK, "analysis": {"type": "octave"}}]),
    "too many flow": target(flow=[MASK] * 13),
}
passed = [k for k, p in BAD_SETS.items() if target_rules.problem(p) is None]
check("targets: every bad field is refused", not passed, passed)

# ── without a database ───────────────────────────────────────────────────
providers.register(FakeProvider())
with client() as c:
    got = [(r.status_code, code_of(r), r.headers.get("cache-control")) for r in (
        c.get("/api/me/items"), c.post("/api/me/items", json=body(), headers=SAME),
        c.get(f"/api/me/items/{NOBODY}"), c.patch(f"/api/me/items/{NOBODY}", json={"revision": 1}, headers=SAME),
        c.delete(f"/api/me/items/{NOBODY}", headers=SAME))]
    check("no database: every item call is 503, not stored", got == [(503, "accounts_unavailable", "no-store")] * 5, got)
    got = [(r.status_code, code_of(r)) for r in (
        c.post("/api/me/items", json=body(), headers=EVIL), c.post("/api/me/items", json=body()),
        c.patch(f"/api/me/items/{NOBODY}", json={"revision": 1}, headers=EVIL),
        c.delete(f"/api/me/items/{NOBODY}", headers=EVIL))]
    check("another origin, or none, is refused first", got == [(403, "bad_origin")] * 4, got)
    r = c.post("/api/me/items", content=b"x" * (items.MAX_BODY_BYTES + 1), headers=SAME)
    check("a body over the limit is refused by its declared length", r.status_code == 413 and code_of(r) == "item_too_large", r.text)

# ── the sensor library (#401): the one kind whose content the server checks ──
SENSOR = {"id": "s1234", "name": "Mic A", "kind": "microphone", "maker": "M", "model": "X", "serial": "0042", "sensitivity": 47.9,
          "unit": "mV/Pa", "fsVoltage": 1, "calibratedOn": "2026-02-28", "validityMonths": 12}


def library(*changes):
    return {"format": "pysqa-sensors", "version": 1, "sensors": [{**SENSOR, "id": f"s{1000 + k}", **c} for k, c in enumerate(changes)]}


check("sensors: a good list", sensor_rules.problem(library({}, {"kind": "hammer", "unit": "mV/N", "calibratedOn": "", "validityMonths": None}))
      is None and sensor_rules.problem({"format": "pysqa-sensors", "version": 1, "sensors": []}) is None)
BAD = {
    "empty name": {"name": " "}, "long name": {"name": "x" * 81}, "control character": {"serial": "a\nb"},
    "unknown kind": {"kind": "laser"}, "kind not hashable": {"kind": []}, "unit of another kind": {"unit": "mV/N"},
    "unknown unit": {"unit": "mV/g"}, "zero": {"sensitivity": 0}, "negative": {"sensitivity": -1}, "text number": {"sensitivity": "50"},
    "boolean number": {"sensitivity": True}, "huge": {"sensitivity": 1e9}, "full scale": {"fsVoltage": 0},
    "no such day": {"calibratedOn": "2026-02-29"}, "date with time": {"calibratedOn": "2026-02-01T00:00:00Z"},
    "validity zero": {"validityMonths": 0}, "validity fraction": {"validityMonths": 1.5}, "extra field": {"audio": "x"},
}
passed = [k for k, v in BAD.items() if sensor_rules.problem(library(v)) is None]
check("sensors: every bad field is refused", not passed, passed)
check("sensors: repeated id, another format, too many",
      all(sensor_rules.problem(p) for p in ({**library(), "sensors": [SENSOR, SENSOR]}, {**library({}), "format": "x"},
                                           {**library({}), "more": 1}, library(*[{}] * 201))))

# a body without a declared length is given up as soon as it passes the limit, not read to the end
import asyncio                                        # noqa: E402

PIECE = 64 * 1024


def endless():
    read = {"n": 0}

    async def receive():
        read["n"] += 1
        return {"type": "http.request", "body": b"x" * PIECE, "more_body": read["n"] < 10_000}

    sent = []

    async def send(message):
        sent.append(message)

    scope = {"type": "http", "http_version": "1.1", "method": "POST", "scheme": "https", "path": "/api/me/items",
             "raw_path": b"/api/me/items", "query_string": b"", "root_path": "", "server": ("pysqa.com", 443),
             "client": ("127.0.0.1", 1), "headers": [(b"host", b"pysqa.com"), (b"origin", SITE.encode())]}
    asyncio.run(main.app(scope, receive, send))
    return sent[0]["status"], read["n"]


status, pieces = endless()
check("an endless body is refused after the limit", status == 413 and pieces <= items.MAX_BODY_BYTES // PIECE + 2,
      (status, pieces))

# ── with a real Postgres ─────────────────────────────────────────────────
ADMIN = os.environ.get("PYSQA_TEST_DATABASE_URL", "").strip()


def postgres_checks():
    import psycopg
    from psycopg.conninfo import make_conninfo

    name = "pysqa_test_" + uuid.uuid4().hex[:12]
    admin = psycopg.connect(ADMIN, autocommit=True, connect_timeout=10)
    admin.execute(f'CREATE DATABASE "{name}"')
    url = make_conninfo(ADMIN, dbname=name)
    os.environ["DATABASE_URL"] = url
    try:
        with psycopg.connect(url, autocommit=True) as sql, client() as first:
            end = time.monotonic() + 20
            while not db.available() and time.monotonic() < end:
                time.sleep(0.05)
            check("database ready", db.available())
            item_checks(first, sql)
    finally:
        os.environ.pop("DATABASE_URL", None)
        admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        admin.close()


def item_checks(anonymous, sql):
    def count(where="true", params=()):
        return sql.execute(f"SELECT count(*) FROM saved_items WHERE {where}", params).fetchone()[0]

    providers.clear()

    def person(subject):
        providers.register(FakeProvider("google", "Google", {"subject": subject, "email": f"{subject}@example.org", "name": subject}))
        auth.LIMITER.hits.clear()
        cl = client()
        start = cl.get("/api/auth/google/login", params={"policy_version": PRIVACY_VERSION, "return_to": "/batch"})
        cl.get(start.headers["location"])
        return cl

    ana, rui = person("ana"), person("rui")
    check("two people are signed in", ana.get("/api/me").json()["display_name"] == "ana"
          and rui.get("/api/me").json()["display_name"] == "rui")
    got = [(r.status_code, code_of(r)) for r in (anonymous.get("/api/me/items"), anonymous.get(f"/api/me/items/{NOBODY}"),
                                                 anonymous.post("/api/me/items", json=body(), headers=SAME),
                                                 anonymous.delete(f"/api/me/items/{NOBODY}", headers=SAME))]
    check("signed out: auth_required", got == [(401, "auth_required")] * 4, got)

    # ── create, list, read ──
    r = ana.post("/api/me/items", json=body("  Line 1  "), headers=SAME)
    made = r.json()
    check("create: 201, the name trimmed, revision 1, the payload back, not stored by caches", r.status_code == 201
          and made["name"] == "Line 1" and made["revision"] == 1 and made["payload"] == flow()
          and r.headers["cache-control"] == "no-store", r.text)
    listed = ana.get("/api/me/items").json()
    check("list: without payloads, with the limits", [i["name"] for i in listed["items"]] == ["Line 1"]
          and "payload" not in listed["items"][0] and listed["max_items"] == contract.MAX_ITEMS
          and listed["max_payload_bytes"] == contract.MAX_PAYLOAD_BYTES, listed)
    check("read", ana.get(f"/api/me/items/{made['id']}").json() == made)
    r = ana.post("/api/me/items", json=body("Line 1"), headers=SAME)
    check("same kind and name: item_exists, nothing replaced", r.status_code == 409 and code_of(r) == "item_exists"
          and count() == 1, r.text)
    r = ana.post("/api/me/items", json=body("Line 1", {"a": 1}, "batch_model"), headers=SAME)
    model = r.json()
    check("the same name in another kind is fine", r.status_code == 201, r.text)
    check("list by kind", [i["kind"] for i in ana.get("/api/me/items", params={"kind": "batch_model"}).json()["items"]] == ["batch_model"])
    check("list of an unknown kind is refused", ana.get("/api/me/items", params={"kind": "audio"}).status_code == 422)

    # ── isolation ──
    url = f"/api/me/items/{made['id']}"
    check("another user's list is empty", rui.get("/api/me/items").json()["items"] == [])
    got = [(r.status_code, code_of(r)) for r in (
        rui.get(url), rui.patch(url, json={"revision": 1, "name": "mine now"}, headers=SAME),
        rui.patch(url, json={"revision": 7, "payload": {}}, headers=SAME), rui.delete(url, headers=SAME))]
    check("another user's item is item_not_found to read, change and delete (never 403, never a conflict)",
          got == [(404, "item_not_found")] * 4, got)
    check("... and it is untouched", ana.get(url).json() == made)
    r = rui.post("/api/me/items", json=body("Line 1", {"rui": True}), headers=SAME)
    check("the same kind and name of another user do not clash", r.status_code == 201 and ana.get(url).json() == made, r.text)

    # ── change and conflicts ──
    r = ana.patch(url, json={"revision": 1, "payload": flow(2)}, headers=SAME)
    check("change: revision 2, name kept", r.status_code == 200 and r.json()["revision"] == 2 and r.json()["name"] == "Line 1"
          and r.json()["payload"] == flow(2) and r.json()["updated_at"] > made["updated_at"], r.text)
    r = ana.patch(url, json={"revision": 1, "payload": flow(3), "name": "other"}, headers=SAME)
    check("an old revision: item_conflict and nothing lost", r.status_code == 409 and code_of(r) == "item_conflict"
          and ana.get(url).json()["payload"] == flow(2) and ana.get(url).json()["name"] == "Line 1", r.text)
    r = ana.post("/api/me/items", json=body("Line 2"), headers=SAME)
    second = r.json()
    r = ana.patch(url, json={"revision": 2, "name": "Line 2"}, headers=SAME)
    check("renaming onto another item: item_exists, both kept", r.status_code == 409 and code_of(r) == "item_exists"
          and ana.get(url).json()["revision"] == 2 and count("id = %s", (second["id"],)) == 1, r.text)
    r = ana.patch(url, json={"revision": 2, "name": "Line 9"}, headers=SAME)
    check("rename", r.status_code == 200 and r.json()["name"] == "Line 9" and r.json()["revision"] == 3
          and r.json()["payload"] == flow(2), r.text)
    r = ana.patch(url, json={"revision": 3}, headers=SAME)
    check("a change of nothing keeps the revision", r.status_code == 200 and r.json()["revision"] == 3, r.text)
    got = []
    barrier = threading.Barrier(4)

    def change(i):
        barrier.wait(timeout=20)
        got.append(ana.patch(url, json={"revision": 3, "payload": flow(10 + i)}, headers=SAME).status_code)

    threads = [threading.Thread(target=change, args=(i,)) for i in range(4)]
    [t.start() for t in threads]
    [t.join(timeout=60) for t in threads]
    check("four changes of one revision at once: one wins, three conflicts", sorted(got) == [200, 409, 409, 409]
          and ana.get(url).json()["revision"] == 4, got)

    # ── what is refused ──
    bad = {
        "unknown kind": body(kind="audio"), "empty name": body("   "), "name of control characters": body("\u0001"),
        "name too long": body("n" * 121), "payload not an object": body(payload=[1]), "unknown field": {**body("x"), "user_id": NOBODY},
        "preferences under another name": body("mine", {}, "preferences"), "NUL in a value": body("x", {"a": "b\u0000"}),
        "NUL in a key": body("x", {"a\u0000": 1}), "too deep": body("x", json.loads('{"a":' * 40 + "1" + "}" * 40)),
    }
    for label, value in bad.items():
        r = ana.post("/api/me/items", json=value, headers=SAME)
        check(f"refused (422): {label}", r.status_code == 422, (r.status_code, r.text[:200]))
    for label, raw in {"not JSON": b"{", "NaN": b'{"kind":"batch_flow","name":"x","payload":{"a":NaN}}',
                       "Infinity": b'{"kind":"batch_flow","name":"x","payload":{"a":1e999}}',
                       "lone surrogate": b'{"kind":"batch_flow","name":"x","payload":{"a":"\\ud800"}}',
                       "very deep": b'{"kind":"batch_flow","name":"x","payload":' + b'[' * 100_000 + b']' * 100_000 + b'}'}.items():
        r = ana.post("/api/me/items", content=raw, headers={**SAME, "Content-Type": "application/json"})
        check(f"refused (422): {label}", r.status_code == 422, (r.status_code, r.text[:200]))
    r = ana.patch(f"/api/me/items/{second['id']}", json={"revision": 1, "payload": {"a": "\u0000"}}, headers=SAME)
    check("a refused change (422) keeps the item", r.status_code == 422 and ana.get(f"/api/me/items/{second['id']}").json() == second, r.text)

    # ── size ──
    r = ana.post("/api/me/items", json=body("at the limit", sized(contract.MAX_PAYLOAD_BYTES)), headers=SAME)
    big = r.json()
    check("a payload of exactly the limit is kept", r.status_code == 201, r.text[:200])
    r = ana.post("/api/me/items", json=body("over", sized(contract.MAX_PAYLOAD_BYTES + 1)), headers=SAME)
    check("one byte more: item_too_large", r.status_code == 413 and code_of(r) == "item_too_large", r.text[:200])
    r = ana.patch(f"/api/me/items/{big['id']}", json={"revision": 1, "payload": sized(contract.MAX_PAYLOAD_BYTES + 1)}, headers=SAME)
    check("... also in a change, which keeps the item", r.status_code == 413 and count("id = %s AND revision = 1", (big["id"],)) == 1, r.text[:200])
    r = ana.post("/api/me/items", json=body("long numbers", {"a": [1e300] * 3000}), headers=SAME)
    check("numbers the database writes out past its limit: item_too_large, not a crash", r.status_code == 413
          and code_of(r) == "item_too_large", r.text[:200])

    # ── preferences ──
    r = ana.post("/api/me/items", json=body("default", {"theme": "light"}, "preferences"), headers=SAME)
    check("preferences: one item named default", r.status_code == 201, r.text)
    r = ana.post("/api/me/items", json=body("default", {"theme": "dark"}, "preferences"), headers=SAME)
    check("... and only one", r.status_code == 409 and code_of(r) == "item_exists", r.text)

    # ── delete ──
    r = ana.delete(f"/api/me/items/{model['id']}", headers=SAME)
    check("delete: 204, then item_not_found", r.status_code == 204 and ana.get(f"/api/me/items/{model['id']}").status_code == 404
          and ana.delete(f"/api/me/items/{model['id']}", headers=SAME).status_code == 404, r.text)

    # ── quantity ──
    max_id = sql.execute("SELECT user_id FROM identities WHERE subject = 'ana'").fetchone()[0]
    have = count("user_id = %s", (max_id,))
    sql.execute("INSERT INTO saved_items (user_id, kind, name, payload) SELECT %s, 'batch_model', 'n' || g, '{}'"
                " FROM generate_series(1, %s) g", (max_id, contract.MAX_ITEMS - have - 2))
    got = []
    barrier = threading.Barrier(4)

    def create(i):
        barrier.wait(timeout=20)
        r = ana.post("/api/me/items", json=body(f"race {i}"), headers=SAME)
        got.append((r.status_code, code_of(r) if r.status_code != 201 else None))

    threads = [threading.Thread(target=create, args=(i,)) for i in range(4)]
    [t.start() for t in threads]
    [t.join(timeout=60) for t in threads]
    check("four creations at once with room for two: two pass, two item_limit",
          sorted(got, key=str) == [(201, None)] * 2 + [(409, "item_limit")] * 2
          and count("user_id = %s", (max_id,)) == contract.MAX_ITEMS, (got, count("user_id = %s", (max_id,))))
    r = ana.post("/api/me/items", json=body("Line 2"), headers=SAME)
    check("at the limit an existing name still answers item_exists (it can be replaced)", code_of(r) == "item_exists", r.text)
    r = ana.patch(f"/api/me/items/{second['id']}", json={"revision": 1, "payload": flow(5)}, headers=SAME)
    check("... and changing an item still works", r.status_code == 200, r.text[:200])
    check("another user is not affected by the limit", rui.post("/api/me/items", json=body("r2"), headers=SAME).status_code == 201)

    # ── sensors (#401) ──
    r = rui.post("/api/me/items", json=body("default", library({}), "sensors"), headers=SAME)
    lib = r.json()
    check("sensors: created (migration 0002 lets the database keep the kind)", r.status_code == 201 and lib["payload"] == library({}), r.text)
    got = [(x.status_code, code_of(x)) for x in (
        rui.post("/api/me/items", json=body("mine", library(), "sensors"), headers=SAME),
        rui.patch(f"/api/me/items/{lib['id']}", json={"revision": 1, "payload": library({"sensitivity": -1})}, headers=SAME),
        rui.patch(f"/api/me/items/{lib['id']}", json={"revision": 1, "name": "other"}, headers=SAME))]
    check("sensors: one item named default; a bad value is 422 on change too", [s for s, _ in got] == [422, 422, 422], got)
    check("sensors: nothing of the refused changes was kept", rui.get(f"/api/me/items/{lib['id']}").json() == lib)
    mine = rui.get("/api/me/export").json()["items"]
    check("sensors are in the data export, serial number included",
          [i["payload"]["sensors"][0]["serial"] for i in mine if i["kind"] == "sensors"] == ["0042"], mine)
    spare = person("eva")
    spare.post("/api/me/items", json=body("default", library({}), "sensors"), headers=SAME)
    before = count("kind = 'sensors'")
    check("sensors go with the account", spare.delete("/api/me", headers=SAME).status_code == 204
          and (before, count("kind = 'sensors'")) == (2, 1))
    check("... and another person's stay", rui.get(f"/api/me/items/{lib['id']}").status_code == 200)
    rui.delete(f"/api/me/items/{lib['id']}", headers=SAME)

    # ── target sets (#402) ──
    r = rui.post("/api/me/items", json=body("Ventilador V1", target(), "targets"), headers=SAME)
    made = r.json()
    check("targets: created (migration 0003 lets the database keep the kind)", r.status_code == 201 and made["payload"] == target(), r.text)
    two = rui.post("/api/me/items", json=body("Ventilador V2", target(name="Ventilador V2"), "targets"), headers=SAME)
    check("targets: one item per set", two.status_code == 201, two.text)
    got = [rui.post("/api/me/items", json=body("bad", lim(stat="n99"), "targets"), headers=SAME).status_code,
           rui.patch(f"/api/me/items/{made['id']}", json={"revision": 1, "payload": mask(unit="")}, headers=SAME).status_code]
    check("targets: a bad set is 422 on creation and on change", got == [422, 422], got)
    check("targets: nothing of the refused changes was kept", rui.get(f"/api/me/items/{made['id']}").json() == made)
    listed = [i["name"] for i in rui.get("/api/me/items?kind=targets").json()["items"]]
    check("targets: listed by kind", listed == ["Ventilador V1", "Ventilador V2"], listed)
    other = person("bia")
    check("targets: another person cannot read them", other.get(f"/api/me/items/{made['id']}").status_code == 404)
    mine = rui.get("/api/me/export").json()["items"]
    check("target sets are in the data export, limits included",
          [i["payload"]["limits"][0]["max"] for i in mine if i["kind"] == "targets"] == [4.5, 4.5], mine)
    other.post("/api/me/items", json=body("x", target(name="x"), "targets"), headers=SAME)
    before = count("kind = 'targets'")
    check("target sets go with the account", other.delete("/api/me", headers=SAME).status_code == 204
          and (before, count("kind = 'targets'")) == (3, 2))
    for x in (made, two.json()):
        rui.delete(f"/api/me/items/{x['id']}", headers=SAME)

    # ── export and deletion of the account ──
    data = rui.get("/api/me/export").json()
    check("export: my items with their payloads, nothing of others", sorted(i["name"] for i in data["items"]) == ["Line 1", "r2"]
          and {"rui": True} in [i["payload"] for i in data["items"]], [i["name"] for i in data["items"]])
    check("export of the account at the limit", len(ana.get("/api/me/export").json()["items"]) == contract.MAX_ITEMS)
    r = ana.delete("/api/me", headers=SAME)
    check("deleting the account removes its items and nothing else", r.status_code == 204
          and count("user_id = %s", (max_id,)) == 0 and count() == 2, (r.status_code, count()))
    check("... and the session no longer reaches anything", ana.get("/api/me/items").status_code in (401,))


if ADMIN:
    postgres_checks()
elif os.environ.get("GITHUB_ACTIONS"):
    check("CI gives a test database (PYSQA_TEST_DATABASE_URL, see .github/workflows/ci.yml)", False)
else:
    print("SKIPPED: saved items need a Postgres. Set PYSQA_TEST_DATABASE_URL (a user that may CREATE DATABASE) to run "
          "these checks; CI does.")

providers.clear()
print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
