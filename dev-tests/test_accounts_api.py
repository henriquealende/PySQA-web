"""Accounts backend: sessions, sign-in with a simulated provider, /api/me (#380).

Run from the backend folder:  python ../dev-tests/test_accounts_api.py      (its own servers: TestClient, one uvicorn)

Without a database it checks what the site does with accounts off or the database down, the same-origin rule, the return
address and that no provider exists in the server. Sign-in, sessions and the account need a real Postgres:

    PYSQA_TEST_DATABASE_URL=postgresql://user:password@localhost:5432/postgres   (may CREATE DATABASE)

Only throw-away pysqa_test_... databases are used. Without the variable that part is SKIPPED, except under GitHub Actions,
where it fails. The provider is dev-tests/fake_provider.py: nothing here talks to Google or Microsoft.
"""
import base64
import hashlib
import json
import logging
import os
import re
import socket
import subprocess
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
REPO = HERE.parent
TMP = Path(tempfile.mkdtemp(prefix="pysqa_accapi_"))
os.environ["PYSQA_TMP_DIR"] = str(TMP / "sessions")
(TMP / "dist" / "assets").mkdir(parents=True)
(TMP / "dist" / "index.html").write_text("<html>INDEX_MARKER</html>")
os.environ["PYSQA_DIST_DIR"] = str(TMP / "dist")    # the SPA fallback, as on the site
os.environ.pop("DATABASE_URL", None)
sys.path[:0] = [os.getcwd(), str(HERE)]

from fastapi.testclient import TestClient   # noqa: E402

import main                                          # noqa: E402
from accounts import contract, db, providers, sessions, users, web   # noqa: E402
from accounts.policy import PRIVACY_VERSION          # noqa: E402
from fake_provider import FakeProvider               # noqa: E402
from routers import auth                             # noqa: E402

FAILS = []
SITE = "https://pysqa.com"
SAME = {"Origin": SITE}


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {str(detail)[:400]}" if not ok and detail != "" else ""), flush=True)
    if not ok:
        FAILS.append(name)


def client(base=SITE):
    return TestClient(main.app, base_url=base, follow_redirects=False)


def code_of(r):
    try:
        return r.json().get("code")
    except ValueError:
        return r.text[:100]


def login_error(r):
    return (parse_qs(urlsplit(r.headers.get("location", "")).query).get("login_error") or [None])[0]


def cookies_set(r):
    return r.headers.get_list("set-cookie")


def session_cookie(r):
    return next((c for c in cookies_set(r) if c.startswith("__Host-pysqa_session=")), None)


# ── what is in the code ──────────────────────────────────────────────────────
privacy_ts = REPO / "frontend" / "src" / "utils" / "privacy.ts"
if privacy_ts.exists():
    found = re.search(r"PRIVACY_VERSION\s*=\s*['\"]([^'\"]+)['\"]", privacy_ts.read_text(encoding="utf-8"))
    check("policy version: the backend's is the one of the frontend (utils/privacy.ts)",
          bool(found) and found.group(1) == PRIVACY_VERSION, (found and found.group(1), PRIVACY_VERSION))
else:
    check("policy version: the policy page does not exist without utils/privacy.ts",
          not (REPO / "frontend" / "src" / "pages" / "Docs" / "PrivacyDoc.tsx").exists())
    print("NOTE: frontend/src/utils/privacy.ts is not here yet (PR of #379): the versions are compared once it is.")

registered = sorted(f"{method.upper()} {path}" for path, ops in main.app.openapi()["paths"].items()
                    if path.startswith(("/api/auth", "/api/me")) for method in ops)
check("the routes are the ones of the contract (#380, #384)", registered == sorted([
    "GET /api/auth/providers", "GET /api/auth/{provider}/login", "GET /api/auth/{provider}/callback", "POST /api/auth/logout",
    "GET /api/me", "PATCH /api/me", "PUT /api/me/consent", "GET /api/me/export", "DELETE /api/me",
    "GET /api/me/items", "POST /api/me/items", "GET /api/me/items/{item_id}", "PATCH /api/me/items/{item_id}",
    "DELETE /api/me/items/{item_id}"]), registered)

# no provider in the server without its keys, and no way to turn the simulated one on from outside


def code_only(path):
    """A source file without its docstrings and comments."""
    return re.sub(r'#[^\n]*', "", re.sub(r'""".*?"""', "", path.read_text(encoding="utf-8"), flags=re.S))


shipped = [p for p in (REPO / "backend").rglob("*.py") if ".venv" not in p.parts]
loads = [p.name for p in shipped if re.search(r"fake_provider|FakeProvider|fake_google|FakeGoogle", code_only(p))]
register = [p.name for p in shipped if re.search(r"providers\.register\(", code_only(p))]
check("nothing under backend/ imports a simulated provider; only Google is registered", len(shipped) > 20 and not loads
      and register == ["google.py"], (loads, register))
code = ("import sys, warnings; warnings.filterwarnings('ignore'); sys.path.insert(0, '.'); import main; "
        "from accounts import providers; from fastapi.testclient import TestClient\n"
        "with TestClient(main.app): print(len(providers.configured()), 'fake_provider' in sys.modules)")
env = dict(os.environ, PYSQA_FAKE_SUBJECT="z", PYSQA_FAKE_PROVIDER="1")
for key in ("PYSQA_GOOGLE_CLIENT_ID", "PYSQA_GOOGLE_CLIENT_SECRET"):
    env.pop(key, None)
out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=env, timeout=300)
check("a server started without keys has no provider", out.stdout.strip().endswith("0 False"),
      out.stdout + out.stderr)
out = subprocess.run([sys.executable, str(HERE / "dev_accounts_server.py")], capture_output=True, text=True,
                     env=dict(os.environ, RENDER="true", DATABASE_URL="postgresql://x@localhost/x"), timeout=300)
check("the development server with the simulated sign-in refuses to run on Render",
      out.returncode != 0 and "does not run on Render" in out.stderr, out.stderr)

# ── pure pieces ──────────────────────────────────────────────────────────────
good = ["/", "/batch", "/docs/privacidade?x=1#y", "/a%2F%2Fb"]
bad = ["", "batch", "//evil.example", "https://evil.example", "/\\evil.example", "\\/evil", "/a\\b", "/\t/evil", "/\n/evil",
       "/ /evil", "/é", "javascript:alert(1)", "/" + "a" * 600]
check("return_to: paths of this site are accepted", all(auth.safe_return_to(p) for p in good))
check("return_to: anything that could leave the site is refused", not any(auth.safe_return_to(p) for p in bad),
      [p for p in bad if auth.safe_return_to(p)])


def same(host, origin):
    headers = {"host": host}
    if origin is not None:
        headers["origin"] = origin
    return web.same_origin(type("R", (), {"headers": headers})())


for host, origin in (("pysqa.com", SITE), ("pysqa.com:443", SITE), ("pysqa.com", "https://pysqa.com:443"),
                     ("PYSQA.com", SITE), ("pysqa-web.onrender.com", "https://pysqa-web.onrender.com"),
                     ("localhost:8000", "http://localhost:8000"), ("127.0.0.1:8000", "http://127.0.0.1:8000"),
                     ("localhost:8000", "http://localhost:5173"), ("localhost:8000", "http://127.0.0.1:4173")):
    check(f"origin accepted: {origin} -> {host}", same(host, origin))
for host, origin in (("pysqa.com", None), ("pysqa.com", "null"), ("pysqa.com", ""), ("pysqa.com", "http://pysqa.com"),
                     ("pysqa.com", "https://evil.example"), ("pysqa.com", "https://pysqa.com.evil.example"),
                     ("pysqa.com", "https://sub.pysqa.com"), ("pysqa.com", "https://pysqa.com:8443"),
                     ("pysqa.com", "https://pysqa.com@evil.example"), ("pysqa.com", "https://pysqa-web.onrender.com"),
                     ("pysqa.com", "http://localhost:5173"), ("localhost:8000", "http://localhost:6666"),
                     ("localhost:8000", "https://evil.example")):
    check(f"origin refused: {origin!r} -> {host}", not same(host, origin))

# the access log keeps the code and state of a sign-in out
seen = []


class Keep(logging.Handler):
    def emit(self, record):
        seen.append(record.getMessage())


access = logging.getLogger("uvicorn.access")
keep = Keep()
access.addHandler(keep)
access.setLevel(logging.INFO)
access.info('%s - "%s %s HTTP/%s" %d', "1.2.3.4:5", "GET", "/api/auth/google/callback?code=SECRETCODE&state=SECRETSTATE",
            "1.1", 302)
access.removeHandler(keep)
check("access log: no code or state of a sign-in", seen and "SECRET" not in seen[0] and "/api/auth/google/callback" in seen[0], seen)

# ── without DATABASE_URL ─────────────────────────────────────────────────────
CALLS = [("GET", "/api/me", None), ("PATCH", "/api/me", {}), ("PUT", "/api/me/consent", {"policy_version": PRIVACY_VERSION}),
         ("GET", "/api/me/export", None), ("DELETE", "/api/me", None), ("POST", "/api/auth/logout", None),
         ("GET", "/api/me/items", None), ("POST", "/api/me/items", {"kind": "batch_flow", "name": "a", "payload": {}}),
         ("DELETE", "/api/me/items/00000000-0000-0000-0000-000000000000", None)]


def all_unavailable(c, label):
    got = []
    for method, path, body in CALLS:
        r = c.request(method, path, json=body, headers=SAME)
        got.append((r.status_code, code_of(r), r.headers.get("cache-control")))
    check(f"{label}: every account call is 503 accounts_unavailable, not stored",
          got == [(503, "accounts_unavailable", "no-store")] * len(CALLS), got)


fake = FakeProvider()
providers.register(fake)    # even with a provider, nothing is offered without a database
with client() as c:
    r = c.get("/api/auth/providers")
    check("no database: providers says not enabled",
          r.status_code == 200 and r.json() == {"enabled": False, "providers": [], "policy_version": None}
          and r.headers["cache-control"] == "no-store", r.text)
    all_unavailable(c, "no database")
    r = c.post("/api/auth/logout", headers=SAME)
    check("no database: logout still removes the cookie", '__Host-pysqa_session=""' in (session_cookie(r) or ""), cookies_set(r))
    r = c.get("/api/auth/google/login", params={"return_to": "/batch", "policy_version": PRIVACY_VERSION})
    check("no database: login goes back with accounts_unavailable",
          r.status_code == 302 and r.headers["location"] == "/batch?login_error=accounts_unavailable", r.headers)
    r = c.patch("/api/me", json={}, headers={"Origin": "https://evil.example", "X-Lang": "en"})
    check("another origin is refused first, in the language asked",
          r.status_code == 403 and r.json() == {"detail": contract.ERRORS["bad_origin"][2], "code": "bad_origin"}, r.text)
    got = [c.request(m, p).status_code for m, p, _ in CALLS if m != "GET"]
    check("a change without Origin is refused", got == [403] * 6, got)
    check("error texts in Portuguese by default", c.get("/api/me").json()["detail"] == contract.ERRORS["accounts_unavailable"][1])
    for path in ("/api/nothing", "/api", "/api/me/nothing", "/api/auth/google"):
        r = c.get(path)
        ok = r.status_code == 404 and r.headers["content-type"].startswith("application/json") and "detail" in r.json()
        if path == "/api":
            ok = ok or "INDEX_MARKER" in r.text    # "/api" itself is not an API address
        check(f"unknown API address is a JSON 404: {path}", ok, (r.status_code, r.text[:80]))
    check("the web page is still served for its own paths", "INDEX_MARKER" in c.get("/batch").text)

# the handler for any other route that lets DatabaseUnavailable through
def _boom():
    raise db.DatabaseUnavailable("x")


main.app.router.add_api_route("/api/_test_db", _boom, methods=["GET"])
main.app.router.routes.insert(0, main.app.router.routes.pop())
r = client().get("/api/_test_db")
check("DatabaseUnavailable anywhere is a 503", r.status_code == 503 and code_of(r) == "accounts_unavailable", r.text)
main.app.router.routes.pop(0)

# ── database down ────────────────────────────────────────────────────────────
with socket.socket() as s:
    s.bind(("127.0.0.1", 0))
    closed = s.getsockname()[1]
os.environ["DATABASE_URL"] = f"postgresql://pysqa:secret@127.0.0.1:{closed}/pysqa"
try:
    with client() as c:
        time.sleep(0.5)
        r = c.get("/api/auth/providers")
        check("database down: providers says not enabled", r.json()["enabled"] is False, r.text)
        t = time.monotonic()
        all_unavailable(c, "database down")
        check("database down: answered without waiting", time.monotonic() - t < 3, time.monotonic() - t)
        c.cookies.set("__Host-pysqa_session", "a" * 43)
        check("database down, with a cookie: still 503", c.get("/api/me").status_code == 503)
finally:
    os.environ.pop("DATABASE_URL", None)

# ── with a real Postgres ─────────────────────────────────────────────────────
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
        with psycopg.connect(url, autocommit=True) as sql:
            with client() as first:
                end = time.monotonic() + 20
                while not db.available() and time.monotonic() < end:
                    time.sleep(0.05)
                check("database ready", db.available())
                signed_in_checks(first, sql)
            uvicorn_checks(url)
    finally:
        os.environ.pop("DATABASE_URL", None)
        admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        admin.close()


def signed_in_checks(c, sql):
    """`c` is a client inside the app's lifespan; other clients share the app and its database."""
    def count(table, where="true", params=()):
        return sql.execute(f"SELECT count(*) FROM {table} WHERE {where}", params).fetchone()[0]

    google = FakeProvider("google", "Google", {"subject": "g-1", "email": "same@example.org", "name": "Ana Teste"})
    microsoft = FakeProvider("microsoft", "Microsoft", {"subject": "m-1", "email": "same@example.org", "name": "Rui"})
    providers.clear()
    r = c.get("/api/auth/providers")
    check("no provider configured: not enabled", r.json() == {"enabled": False, "providers": [], "policy_version": None}, r.text)
    r = c.get("/api/auth/google/login", params={"policy_version": PRIVACY_VERSION})
    check("... and login says provider_unknown", login_error(r) == "provider_unknown", r.headers)
    providers.register(microsoft)
    providers.register(google)
    r = c.get("/api/auth/providers")
    check("providers configured: enabled, in order, with the policy version",
          r.json() == {"enabled": True, "policy_version": PRIVACY_VERSION,
                       "providers": [{"id": "google", "label": "Google"}, {"id": "microsoft", "label": "Microsoft"}]}, r.text)

    def start(cl, provider="google", return_to="/batch", policy=PRIVACY_VERSION, language="en", headers=None):
        auth.LIMITER.hits.clear()
        return cl.get(f"/api/auth/{provider}/login",
                      params={"return_to": return_to, "policy_version": policy, "language": language}, headers=headers or {})

    def sign_in(cl, provider="google", **kw):
        return cl.get(start(cl, provider, **kw).headers["location"])

    # ── refusals before anyone is created ──
    for bad in ("//evil.example", "https://evil.example/x", "/\\evil.example", "/\t/evil.example"):
        r = start(client(), return_to=bad)
        check(f"external return refused: {bad!r}", r.headers["location"] == "/?login_error=bad_return_to"
              and not cookies_set(r), r.headers)
    r = start(client(), policy="2000-01-01")
    check("old policy: policy_required, nothing started", login_error(r) == "policy_required" and not cookies_set(r), r.headers)
    r = start(client(), policy="")
    check("no policy: policy_required", login_error(r) == "policy_required", r.headers)
    r = start(client(), headers={"Sec-Fetch-Site": "cross-site"})
    check("a login started by another site is refused", login_error(r) == "login_failed" and not cookies_set(r), r.headers)
    r = start(client(), provider="github")
    check("unknown provider", login_error(r) == "provider_unknown", r.headers)

    def refused(label, expected, cl, location):
        r = cl.get(location)
        check(label, login_error(r) == expected and session_cookie(r) is None and count("users") == 0
              and count("auth_sessions") == 0, (r.headers.get("location"), count("users")))
        return r

    cl = client()
    to = start(cl).headers["location"]
    r = refused("wrong state", "login_failed", cl, re.sub(r"state=[^&]+", "state=forged", to))
    check("... and returns to / (the cookie's address is not trusted then)", r.headers["location"] == "/?login_error=login_failed",
          r.headers)
    cl = client()
    refused("callback without the flow cookie (another browser)", "login_failed", cl, start(client()).headers["location"])
    cl = client()
    to = start(cl).headers["location"]
    google.wrong_nonce = True
    refused("wrong nonce", "login_failed", cl, to)
    google.wrong_nonce = False
    cl = client()
    to = start(cl).headers["location"]
    google.broken = RuntimeError("TOKEN-SECRET person@example.org")
    refused("the provider fails", "login_failed", cl, to)
    google.broken = None
    cl = client()
    to = start(cl).headers["location"]
    state = parse_qs(urlsplit(to).query)["state"][0]
    r = refused("cancelled at the provider", "login_cancelled", cl, f"/api/auth/google/callback?error=access_denied&state={state}")
    check("... back to the page it started from, keeping the flow cookie no longer",
          r.headers["location"].startswith("/batch?") and any(c.startswith('__Host-pysqa_login=""') for c in cookies_set(r)), r.headers)
    cl = client()
    to = start(cl).headers["location"]
    refused("a flow of one provider does not answer at the other", "login_failed", cl, to.replace("/google/", "/microsoft/"))
    cl = client()
    to = start(cl).headers["location"]
    flow = json.loads(base64.urlsafe_b64decode(cl.cookies["__Host-pysqa_login"].strip('"')))
    for label, change in (("expired flow cookie", {"expires": int(time.time()) - 1}),
                          ("flow cookie with an external return", {"return_to": "//evil.example"})):
        forged = client()
        forged.cookies.set("__Host-pysqa_login", base64.urlsafe_b64encode(json.dumps({**flow, **change}).encode()).decode())
        refused(label, "login_failed", forged, to)
    forged = client()
    forged.cookies.set("__Host-pysqa_login", "not base64 json")
    refused("garbage flow cookie", "login_failed", forged, to)

    # ── a sign-in ──
    ana = client()
    ana.cookies.set("__Host-pysqa_session", "A" * 43, domain="pysqa.com", path="/")    # planted before the sign-in
    r = start(ana, return_to="/batch?tab=flow#top")
    login_cookie = cookies_set(r)[0]
    check("flow cookie: __Host-, HttpOnly, Secure, Lax, Path=/, a few minutes", login_cookie.startswith("__Host-pysqa_login=")
          and all(a in login_cookie for a in ("HttpOnly", "Secure", "SameSite=lax", "Path=/;", "Max-Age=600")), login_cookie)
    to = r.headers["location"]
    r = ana.get(to)
    check("sign-in: back to return_to", r.status_code == 302 and r.headers["location"] == "/batch?tab=flow#top"
          and r.headers["cache-control"] == "no-store", (r.status_code, r.headers))
    cookie = session_cookie(r) or ""
    token = cookie.split(";")[0].split("=", 1)[1]
    check("session cookie: HttpOnly, Secure, SameSite=Lax, Path=/, 30 days",
          all(a in cookie for a in ("HttpOnly", "Secure", "SameSite=lax", "Path=/", "Max-Age=2592000"))
          and "Domain" not in cookie, cookie)
    check("a token the browser brought is not adopted", token != "A" * 43 and len(token) == 43, token)
    stored = [bytes(x[0]) for x in sql.execute("SELECT token_hash FROM auth_sessions")]
    check("the database keeps only the SHA-256 of the token", stored == [hashlib.sha256(token.encode()).digest()])
    ana.cookies.clear()
    ana.cookies.set("__Host-pysqa_session", token)
    replay = client()
    replay.cookies.set("__Host-pysqa_session", token)
    r = ana.get("/api/me")
    me = r.json()
    check("GET /api/me", r.status_code == 200 and r.headers["cache-control"] == "no-store" and me["display_name"] == "Ana Teste"
          and me["language"] == "en" and me["consent"]["policy_version"] == PRIVACY_VERSION == me["policy_version"]
          and me["identities"][0]["provider"] == "google" and me["identities"][0]["email"] == "same@example.org"
          and me["company"] == "" and me["created_at"].endswith("Z"), me)
    contract.Me(**me)
    r = client().get(to)
    check("the same callback again, without the flow cookie, signs nobody in", session_cookie(r) is None, r.headers)

    # rotation at the next sign-in of the same browser
    r = sign_in(ana)
    second = session_cookie(r).split(";")[0].split("=", 1)[1]
    check("signing in again rotates the token and ends the old session",
          second != token and count("auth_sessions") == 1 and replay.get("/api/me").status_code == 401, count("auth_sessions"))
    ana.cookies.clear()
    ana.cookies.set("__Host-pysqa_session", second)
    check("... and the same person is the same account", count("users") == 1 and ana.get("/api/me").status_code == 200)

    # ── another person with the same e-mail ──
    rui = client()
    r = sign_in(rui, "microsoft", language="pt")
    check("second provider signs in", session_cookie(r) is not None, r.headers)
    check("the same e-mail is never merged", count("users") == 2, count("users"))
    other = rui.get("/api/me").json()
    check("each sees only their own account", other["display_name"] == "Rui" and len(other["identities"]) == 1
          and ana.get("/api/me").json()["display_name"] == "Ana Teste", other)

    # ── profile ──
    r = ana.patch("/api/me", json={"company": "  ACME  ", "sector": "noise\u0000\u0007", "language": "pt"}, headers=SAME)
    body = r.json()
    check("PATCH changes the fields sent, without control characters", r.status_code == 200 and body["company"] == "ACME"
          and body["sector"] == "noise" and body["language"] == "pt" and body["display_name"] == "Ana Teste", body)
    r = ana.patch("/api/me", json={"company": "", "display_name": None}, headers=SAME)
    check('"" empties an optional field, null changes nothing', r.json()["company"] == "" and r.json()["display_name"] == "Ana Teste",
          r.text)
    for body in ({"email": "x@example.org"}, {"display_name": "x" * 121}, {"language": "fr"}, {"id": str(uuid.uuid4())}):
        r = ana.patch("/api/me", json=body, headers=SAME)
        check(f"PATCH refuses {list(body)}", r.status_code == 422 and r.headers["cache-control"] == "no-store", r.status_code)
    check("the other account did not change", rui.get("/api/me").json()["sector"] == "")
    r = ana.patch("/api/me", json={"company": "x"}, headers={"Origin": "https://evil.example"})
    check("PATCH from another origin: 403 and nothing changes",
          r.status_code == 403 and ana.get("/api/me").json()["company"] == "", r.status_code)
    got = [ana.post("/api/auth/logout", headers={"Origin": "https://evil.example"}).status_code,
           ana.delete("/api/me", headers={"Origin": "null"}).status_code, ana.delete("/api/me").status_code]
    check("logout and delete from elsewhere are refused", got == [403, 403, 403] and ana.get("/api/me").status_code == 200, got)

    # ── consent ──
    r = ana.put("/api/me/consent", json={"policy_version": "2000-01-01"}, headers=SAME)
    check("consent to another version: 400 policy_required", r.status_code == 400 and code_of(r) == "policy_required", r.text)
    sql.execute("UPDATE consents SET policy_version = '2000-01-01'")
    check("an older consent shows", ana.get("/api/me").json()["consent"]["policy_version"] == "2000-01-01")
    r = ana.put("/api/me/consent", json={"policy_version": PRIVACY_VERSION}, headers=SAME)
    check("PUT consent records the current one", r.status_code == 200
          and r.json()["consent"]["policy_version"] == PRIVACY_VERSION, r.text)
    check("... twice is one record", ana.put("/api/me/consent", json={"policy_version": PRIVACY_VERSION},
                                             headers=SAME).status_code == 200 and count("consents") == 3, count("consents"))

    # ── export ──
    uid, other_uid = [sql.execute("SELECT user_id FROM identities WHERE subject = %s", (s,)).fetchone()[0] for s in ("g-1", "m-1")]
    for owner, item in ((uid, "mine"), (other_uid, "theirs")):
        sql.execute("INSERT INTO saved_items (user_id, kind, name, payload) VALUES (%s, 'batch_flow', %s, '{\"a\": 1}')",
                    (owner, item))
    r = ana.get("/api/me/export")
    data = r.json()
    check("export: an attachment, not stored", r.status_code == 200 and "attachment" in r.headers["content-disposition"]
          and r.headers["cache-control"] == "no-store", r.headers)
    contract.AccountExport(**data)
    check("export: profile, identities, consents and only my items", data["profile"]["display_name"] == "Ana Teste"
          and len(data["identities"]) == 1 and len(data["consents"]) == 2
          and [i["name"] for i in data["items"]] == ["mine"] and data["items"][0]["payload"] == {"a": 1}, data)
    check("export: no token or hash", second not in r.text and "token" not in r.text and "Rui" not in r.text)

    # ── sessions end ──
    check("no cookie: 401 auth_required", (lambda r: r.status_code == 401 and code_of(r) == "auth_required")(client().get("/api/me")))
    for bad in ("x", "B" * 43, second[:-1], second + "a", "'; DROP TABLE users;--"):
        cl = client()
        cl.cookies.set("__Host-pysqa_session", bad)
        r = cl.get("/api/me")
        check(f"a token that is not ours: 401 ({bad[:12]!r})", r.status_code == 401, r.status_code)
    cl = client()
    cl.cookies.set("__Host-pysqa_session", hashlib.sha256(second.encode()).hexdigest()[:43])
    check("the stored hash does not sign anyone in", cl.get("/api/me").status_code == 401)
    sql.execute("UPDATE auth_sessions SET created_at = now() - interval '31 days', expires_at = now() - interval '1 second'"
                " WHERE user_id = %s", (uid,))
    got = [(r.status_code, code_of(r)) for r in (ana.get("/api/me"), ana.get("/api/me/export"),
                                                 ana.patch("/api/me", json={}, headers=SAME), ana.delete("/api/me", headers=SAME))]
    check("an expired session: 401 everywhere", got == [(401, "auth_required")] * 4 and count("users") == 2, got)
    sign_in(client(), "microsoft")
    check("a sign-in removes expired sessions", count("auth_sessions", "expires_at <= now()") == 0)

    ana = client()
    sign_in(ana)
    token = ana.cookies["__Host-pysqa_session"]
    r = ana.post("/api/auth/logout", headers=SAME)
    check("logout: 204 and the cookie goes", r.status_code == 204 and '__Host-pysqa_session=""' in (session_cookie(r) or ""), cookies_set(r))
    cl = client()
    cl.cookies.set("__Host-pysqa_session", token)
    check("... and the session ended on the server", cl.get("/api/me").status_code == 401)
    check("logout when already out: 204", client().post("/api/auth/logout", headers=SAME).status_code == 204)

    before = count("auth_sessions", "user_id = %s", (uid,))
    with db.connection() as conn:
        for _ in range(sessions.MAX_SESSIONS_PER_USER + 3):
            sessions.create(conn, uid)
    check("sessions per user are limited", before == 0
          and count("auth_sessions", "user_id = %s", (uid,)) == sessions.MAX_SESSIONS_PER_USER)

    # ── an existing account signing in without the current policy is not created anew ──
    from accounts.providers import VerifiedIdentity
    with db.connection() as conn:
        again = users.sign_in(conn, "google", VerifiedIdentity(subject="g-1", nonce="n", email="new@example.org"), None, "en")
    check("sign_in: an existing account needs no new acceptance; the e-mail shown is updated",
          again == uid and count("identities", "email = 'new@example.org'") == 1)
    try:
        with db.connection() as conn:
            users.sign_in(conn, "google", VerifiedIdentity(subject="g-new", nonce="n"), "2000-01-01", "en")
        made = True
    except users.PolicyRequired:
        made = False
    check("sign_in: no new account without the current policy", not made and count("users") == 2)
    for subject in ("", "x" * 256, "a\u0000b"):
        try:
            with db.connection() as conn:
                users.sign_in(conn, "google", VerifiedIdentity(subject=subject, nonce="n"), PRIVACY_VERSION, "en")
            made = True
        except providers.LoginError:
            made = False
        check(f"sign_in: subject {subject[:6]!r} ({len(subject)}) refused", not made)

    # the same new person twice at once: one account
    results, errors = [], []
    barrier = threading.Barrier(4)

    def run():
        try:
            barrier.wait(timeout=20)
            with db.connection() as conn:
                results.append(users.sign_in(conn, "google", VerifiedIdentity(subject="g-race", nonce="n"),
                                             PRIVACY_VERSION, "pt"))
        except Exception as e:    # noqa: BLE001
            errors.append(repr(e))

    threads = [threading.Thread(target=run) for _ in range(4)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=60)
    check("four sign-ins of a new person at once: one account", not errors and len(set(results)) == 1 and count("users") == 3,
          (errors, results, count("users")))

    # ── deletion ──
    ana = client()
    sign_in(ana)
    elsewhere = client()
    sign_in(elsewhere)
    token = ana.cookies["__Host-pysqa_session"]
    r = ana.delete("/api/me", headers=SAME)
    check("DELETE /api/me: 204 and the cookie goes", r.status_code == 204 and '__Host-pysqa_session=""' in (session_cookie(r) or ""),
          (r.status_code, cookies_set(r)))
    left = [count(t, "user_id = %s", (uid,)) for t in ("identities", "auth_sessions", "consents", "saved_items")]
    check("deletion removes everything of the account", left == [0, 0, 0, 0] and count("users", "id = %s", (uid,)) == 0, left)
    check("... every browser of theirs is out", elsewhere.get("/api/me").status_code == 401)
    check("... and nothing of anyone else", count("saved_items", "user_id = %s", (other_uid,)) == 1
          and count("identities", "user_id = %s", (other_uid,)) == 1)

    # ── rate limit ──
    auth.LIMITER.hits.clear()
    cl = client()
    got = [login_error(cl.get("/api/auth/google/login", params={"policy_version": PRIVACY_VERSION},
                              headers={"X-Forwarded-For": f"10.0.{i}.1, 203.0.113.9"})) for i in range(auth.LIMITER.limit + 2)]
    check("login: limited per address, a forged X-Forwarded-For does not dodge it",
          got == [None] * auth.LIMITER.limit + ["rate_limited"] * 2, got)
    r = cl.get("/api/auth/google/callback?code=x&state=y", headers={"X-Forwarded-For": "203.0.113.9"})
    check("callback counts in the same limit", login_error(r) == "rate_limited", r.headers)
    auth.LIMITER.hits.clear()

    # ── an unexpected error says nothing of the data ──
    real = users.me
    cl = client()
    sign_in(cl, "microsoft")

    def broken(conn, user_id):
        raise RuntimeError("Key (email)=(same@example.org) SECRET-ROW")

    users.me = broken
    import contextlib
    import io
    out = io.StringIO()
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(out):
            r = cl.get("/api/me")
    finally:
        users.me = real
    check("crash in an account route: 500 with an id, not stored", r.status_code == 500 and r.json().get("error_id")
          and r.headers["cache-control"] == "no-store" and "SECRET" not in r.text, r.text)
    check("... and the log has the kind and place, not the message", "RuntimeError" in out.getvalue()
          and "SECRET-ROW" not in out.getvalue() and "same@example.org" not in out.getvalue(), out.getvalue())


def uvicorn_checks(url):
    """The development server as the frontend uses it, over real HTTP: the whole sign-in, and what the log keeps."""
    import http.client

    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        port = s.getsockname()[1]
    log = open(TMP / "server.log", "w+", encoding="utf-8")
    proc = subprocess.Popen([sys.executable, str(HERE / "dev_accounts_server.py")], stdout=log, stderr=subprocess.STDOUT,
                            env=dict(os.environ, DATABASE_URL=url, PORT=str(port), RENDER="", PYTHONUNBUFFERED="1"))

    def call(method, path, headers=None, body=None):
        con = http.client.HTTPConnection("127.0.0.1", port, timeout=20)
        con.request(method, path, body=body, headers={"Host": f"localhost:{port}", **(headers or {})})
        r = con.getresponse()
        data = r.read()
        con.close()
        return r.status, r.headers, data

    try:
        end = time.monotonic() + 120
        ready = False
        while not ready and time.monotonic() < end and proc.poll() is None:
            try:
                ready = json.loads(call("GET", "/api/auth/providers")[2])["enabled"]
            except (OSError, ValueError, KeyError):
                pass
            time.sleep(0.2)
        check("development server: sign-in offered", ready)
        status, headers, _ = call("GET", f"/api/auth/google/login?return_to=/batch&policy_version={PRIVACY_VERSION}")
        to, flow = headers["location"], headers["set-cookie"].split(";")[0]
        status, headers, _ = call("GET", to, {"Cookie": flow})
        cookie = next(v for k, v in headers.items() if k.lower() == "set-cookie" and v.startswith("pysqa_session=")).split(";")[0]
        check("development server: signed in through relative addresses", status == 302 and headers["location"] == "/batch",
              (status, headers.items()))
        status, _, data = call("GET", "/api/me", {"Cookie": cookie})
        check("development server: /api/me", status == 200 and json.loads(data)["display_name"] == "Ana Teste", data)
        origin = {"Cookie": cookie, "Origin": "http://localhost:5173", "Content-Type": "application/json"}
        status, _, data = call("PATCH", "/api/me", origin, json.dumps({"company": "Vite"}))
        check("development server: a change from the Vite page is accepted", status == 200, (status, data))
    finally:
        proc.terminate()
        proc.wait(timeout=30)
        log.seek(0)
        text = log.read()
        log.close()
    secrets_seen = [cookie.split("=", 1)[1], parse_qs(urlsplit(to).query)["code"][0], parse_qs(urlsplit(to).query)["state"][0],
                    "ana@example.org", "Ana Teste", "fake-google"]
    check("server log: the requests are there, without token, code, state or personal data",
          "/api/auth/google/callback?..." in text and not [s for s in secrets_seen if s in text], text[-1500:])


if ADMIN:
    postgres_checks()
elif os.environ.get("GITHUB_ACTIONS"):
    check("CI gives a test database (PYSQA_TEST_DATABASE_URL, see .github/workflows/ci.yml)", False)
else:
    print("SKIPPED: sign-in, sessions and account checks need a Postgres. Set PYSQA_TEST_DATABASE_URL "
          "(a user that may CREATE DATABASE) to run them; CI does.")

providers.clear()
print(f"\nFAILS: {len(FAILS)} {FAILS}")
sys.exit(1 if FAILS else 0)
