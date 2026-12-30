"""Sign-in with Google (#380): the OpenID Connect provider against a local stand-in, and the addresses it is offered on.

Run from the backend folder:  python ../dev-tests/test_google_signin.py      (no network: 127.0.0.1 only)

The routes run with a stand-in for the database, so no Postgres is needed; with PYSQA_TEST_DATABASE_URL one sign-in also
goes into a real one (CI does). Nothing here talks to Google, and no real key is used.
"""
import base64
import contextlib
import io
import json
import os
import subprocess
import sys
import tempfile
import time
import uuid
import warnings
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

warnings.filterwarnings("ignore")
HERE = Path(__file__).resolve().parent
TMP = Path(tempfile.mkdtemp(prefix="pysqa_google_"))
os.environ["PYSQA_TMP_DIR"] = str(TMP / "sessions")
for name in ("DATABASE_URL", "PYSQA_GOOGLE_CLIENT_ID", "PYSQA_GOOGLE_CLIENT_SECRET", "PYSQA_CANONICAL_HOST"):
    os.environ.pop(name, None)
os.environ["no_proxy"] = os.environ["NO_PROXY"] = "127.0.0.1,localhost"
sys.path[:0] = [os.getcwd(), str(HERE)]

from cryptography.hazmat.primitives import serialization      # noqa: E402
from fastapi.testclient import TestClient                     # noqa: E402

import main                                                   # noqa: E402
from accounts import db, gating, google, providers, sessions, users, web   # noqa: E402
from accounts.policy import PRIVACY_VERSION                   # noqa: E402
from fake_google import CLIENT_ID, CLIENT_SECRET, FakeGoogle, make_key     # noqa: E402
from routers import auth                                      # noqa: E402

FAILS = []
SITE = "https://pysqa.com"
REDIRECT = SITE + "/api/auth/google/callback"


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {str(detail)[:500]}" if not ok and detail != "" else ""), flush=True)
    if not ok:
        FAILS.append(name)


LOG = io.StringIO()


@contextlib.contextmanager
def quiet():
    """What the server prints, kept to check that no code, token, address or secret is in it."""
    with contextlib.redirect_stdout(LOG):
        yield


fake = FakeGoogle()


def provider():
    return google.GoogleProvider(CLIENT_ID, CLIENT_SECRET, endpoints=fake.endpoints)


def reset():
    fake.defect, fake.forge, fake.token_answer, fake.delay, fake.certs_status = {}, None, None, 0.0, 200


def attempt(p, verifier="v" * 64, nonce="N-1", redirect=REDIRECT):
    """One code exchange: the identity, or None when refused."""
    challenge = base64.urlsafe_b64encode(__import__("hashlib").sha256(verifier.encode()).digest()).rstrip(b"=").decode()
    code, _ = fake.authorize(p.authorization_url(redirect_uri=redirect, state="s", nonce=nonce, code_challenge=challenge))
    try:
        with quiet():
            return p.exchange(code=code, redirect_uri=redirect, code_verifier=verifier)
    except providers.LoginError:
        return None


# ── the address sent to Google ───────────────────────────────────────────────
real = google.GoogleProvider("id", "secret")
url = urlsplit(real.authorization_url(redirect_uri=REDIRECT, state="S", nonce="N", code_challenge="C"))
q = {k: v[0] for k, v in parse_qs(url.query).items()}
check("authorization address: Google's, pinned", f"{url.scheme}://{url.netloc}{url.path}" == "https://accounts.google.com/o/oauth2/v2/auth")
check("... code flow, PKCE S256, state, nonce, minimal scopes, no offline access, no secret",
      q == {"client_id": "id", "redirect_uri": REDIRECT, "response_type": "code", "scope": "openid email profile",
            "state": "S", "nonce": "N", "code_challenge": "C", "code_challenge_method": "S256", "prompt": "select_account"}, q)
check("token and keys: Google's, over https", (google.GOOGLE.token, google.GOOGLE.jwks) ==
      ("https://oauth2.googleapis.com/token", "https://www.googleapis.com/oauth2/v3/certs"))

# ── the ID token ─────────────────────────────────────────────────────────────
p = provider()
who = attempt(p)
check("a good token is accepted", who is not None and (who.subject, who.nonce, who.email, who.name) ==
      ("g-100", "N-1", "ana@example.org", "Ana Teste"), who)
check("the exchange sends the secret, the verifier and the code to the token endpoint",
      fake.last_form.get("client_secret") == CLIENT_SECRET and fake.last_form.get("code_verifier") == "v" * 64
      and fake.last_form.get("grant_type") == "authorization_code", list(fake.last_form))

other = make_key()
pem = fake.keys["k1"].public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)


def b64(d):
    return base64.urlsafe_b64encode(json.dumps(d).encode()).rstrip(b"=").decode()


def hs256(claims):
    """A token "signed" with the public key as the secret (algorithm confusion), written by hand: PyJWT refuses to."""
    import hashlib
    import hmac
    signed = f"{b64({'alg': 'HS256', 'typ': 'JWT', 'kid': 'k1'})}.{b64(claims)}"
    mac = base64.urlsafe_b64encode(hmac.new(pem, signed.encode(), hashlib.sha256).digest()).rstrip(b"=").decode()
    return f"{signed}.{mac}"


def tampered(claims):
    head, _, sig = fake.sign(claims).split(".")
    return f"{head}.{b64({**claims, 'sub': 'somebody-else'})}.{sig}"


now = int(time.time())
FORGED = {
    "signed with another key": lambda c: fake.sign(c, key=other),
    "payload changed after signing": tampered,
    "alg none": lambda c: f"{b64({'alg': 'none', 'kid': 'k1'})}.{b64(c)}.",
    "HS256 with the public key as secret": hs256,
    "RS384": lambda c: fake.sign(c, alg="RS384"),
    "no kid": lambda c: __import__("jwt").encode(c, fake.keys["k1"], algorithm="RS256"),
    "not a token": lambda c: "abc",
}
for label, forge in FORGED.items():
    reset()
    fake.forge = forge
    check(f"refused: {label}", attempt(p) is None)
CLAIMS = {
    "another audience": {"aud": "someone-else", "azp": None},
    "a second audience": {"aud": [CLIENT_ID, "someone-else"]},
    "another azp": {"azp": "someone-else"},
    "another issuer": {"iss": "https://accounts.example.com"},
    "issuer with a suffix": {"iss": "https://accounts.google.com.example.com"},
    "expired": {"iat": now - 7200, "exp": now - 120},
    "issued in the future": {"iat": now + 600, "exp": now + 3600},
    "no exp": {"exp": None}, "no iat": {"iat": None}, "no iss": {"iss": None}, "no aud": {"aud": None, "azp": None},
    "no sub": {"sub": None}, "empty sub": {"sub": ""}, "numeric sub": {"sub": 7}, "no nonce": {"nonce": None},
}
for label, defect in CLAIMS.items():
    reset()
    fake.defect = defect
    check(f"refused: {label}", attempt(p) is None)
# the controls of the refusals above: the same changes within what is allowed
for label, defect in (("no azp", {"azp": None}), ("aud as a list of one", {"aud": [CLIENT_ID]}),
                      ("the older issuer form", {"iss": "accounts.google.com"}),
                      ("expired within the leeway", {"iat": now - 3600, "exp": now - 20}),
                      ("clock of the issuer slightly ahead", {"iat": now + 30})):
    reset()
    fake.defect = defect
    check(f"accepted: {label}", attempt(p) is not None)
for label, defect in (("unverified", {"email_verified": False}), ("no email_verified", {"email_verified": None}),
                      ('the text "true"', {"email_verified": "true"})):
    reset()
    fake.defect = defect
    who = attempt(p)
    check(f"e-mail {label}: signs in, the address is not kept", who is not None and who.email is None, who)
reset()

# ── keys: cache, rotation, limit ─────────────────────────────────────────────
p = provider()
n = fake.hits["certs"]
for _ in range(3):
    attempt(p)
check("the keys are read once and cached", fake.hits["certs"] - n == 1, fake.hits["certs"] - n)
fake.keys["k2"], fake.kid = make_key(), "k2"
n = fake.hits["certs"]
check("an unknown kid within a minute of the last reading: refused, not read again",
      attempt(p) is None and fake.hits["certs"] == n, fake.hits["certs"] - n)
p.keys._tried_at -= google.REFETCH_MIN_S + 1
check("rotation: a minute later the unknown kid reads the keys again and is accepted",
      attempt(p) is not None and fake.hits["certs"] == n + 1, fake.hits["certs"] - n)
fake.forge = lambda c: fake.sign(c, kid="nobody")
p.keys._tried_at -= google.REFETCH_MIN_S + 1
n = fake.hits["certs"]
got = [attempt(p) for _ in range(5)]
check("a kid that does not exist: refused, one reading for five attempts", got == [None] * 5 and fake.hits["certs"] == n + 1,
      fake.hits["certs"] - n)
reset()
p.keys._read_at -= google.KEYS_TTL_S + 1
p.keys._tried_at -= google.KEYS_TTL_S + 1
fake.certs_status = 500
check("old keys keep serving while they cannot be read again", attempt(p) is not None and p.keys.failed)
p.keys._read_at -= google.KEYS_STALE_S
check("... but not for ever", attempt(p) is None)
check("keys never read and the endpoint down: refused", attempt(provider()) is None)
reset()

# ── Google failing ───────────────────────────────────────────────────────────
ANSWERS = {
    "an error of the grant": (400, b'{"error": "invalid_grant"}'),
    "a wrong client": (401, b'{"error": "invalid_client", "error_description": "LEAK-1"}'),
    "an unknown error text": (400, b'{"error": "LEAK-2"}'),
    "status 500": (500, b"LEAK-3"),
    "status 429": (429, b"{}"),
    "not JSON": (200, b"<html>LEAK-4</html>"),
    "JSON without a token": (200, b"{}"),
    "a list": (200, b"[]"),
    "a huge answer": (200, b" " * (google.MAX_BODY + 10)),
    "a redirect (never followed)": (307, b"", [("Location", fake.endpoints.token)]),
}
for label, answer in ANSWERS.items():
    reset()
    fake.token_answer = answer
    p, n = provider(), fake.hits["token"]
    check(f"refused, as a LoginError: {label}", attempt(p) is None and fake.hits["token"] == n + 1, fake.hits["token"] - n)
reset()
saved = google.TIMEOUT_S, google.DEADLINE_S
google.TIMEOUT_S, google.DEADLINE_S = 0.5, 1
p = provider()
fake.delay = 2
t = time.monotonic()
check("a token endpoint that does not answer: refused after the timeout", attempt(p) is None and time.monotonic() - t < 1.8,
      time.monotonic() - t)
check("... and the tools are open for a while", p.reachable() is False and p._down_until > time.monotonic())
google.TIMEOUT_S, google.DEADLINE_S = saved
reset()
time.sleep(1.6)
check("the next sign-in that works closes them again", attempt(p) is not None and p._down_until < time.monotonic())
p = provider()
fake.token_answer = (400, b'{"error": "invalid_grant"}')
check("a refused code is not an outage (nobody can open the tools with one)",
      attempt(p) is None and p._down_until < time.monotonic())
reset()


def settle(p):
    """One call of the tools' check and the background reading it may start."""
    with quiet():
        p.reachable()
        time.sleep(0.5)
    return p.reachable()


p = provider()
fake.certs_status = 503
t = time.monotonic()
first = p.reachable()
check("the tools' check never waits for Google", first is True and time.monotonic() - t < 0.2)
check("... Google's keys not answering: unreachable", settle(p) is False)
reset()
p._probed_at -= google.REFETCH_MIN_S + 1
check("... and reachable again when they answer", settle(p) is True)

# ── registration ─────────────────────────────────────────────────────────────


def registered(**env):
    providers.clear()
    os.environ.update(env)
    try:
        with quiet():
            google.register_from_env()
    finally:
        for k in env:
            os.environ.pop(k, None)
    return providers.configured()


KEYS = {"PYSQA_GOOGLE_CLIENT_ID": "id", "PYSQA_GOOGLE_CLIENT_SECRET": "secret"}
check("no keys: no provider", registered() == [])
loaded = subprocess.run([sys.executable, "-c", "import sys, main; sys.exit('jwt' in sys.modules or 'cryptography' in sys.modules)"],
                        env={**os.environ, "PYTHONPATH": os.getcwd()}, capture_output=True)
check("no sign-in: the server does not load PyJWT and cryptography (~5 MB, test_limits)", loaded.returncode == 0, loaded.stderr[-300:])
check("only the id: no provider", registered(PYSQA_GOOGLE_CLIENT_ID="id") == [])
check("only the secret: no provider", registered(PYSQA_GOOGLE_CLIENT_SECRET="secret") == [])
got = registered(**KEYS)
check("both keys: Google only, on pysqa.com", [x.id for x in got] == ["google"] and got[0].host == "pysqa.com")
got = registered(PYSQA_GOOGLE_CLIENT_ID=" id\n", PYSQA_GOOGLE_CLIENT_SECRET="secret ", PYSQA_CANONICAL_HOST="Sound.Example.org")
check("values pasted with spaces are trimmed; the canonical host can be changed",
      (got[0].client_id, got[0]._secret, got[0].host) == ("id", "secret", "sound.example.org"))
for bad in ("https://pysqa.com", "pysqa.com/", "a b", "user@pysqa.com"):
    check(f"a canonical host that is not a host name: off ({bad!r})", registered(**KEYS, PYSQA_CANONICAL_HOST=bad) == [])
providers.clear()
code = ("import sys, warnings; warnings.filterwarnings('ignore'); sys.path.insert(0, '.'); import main\n"
        "from fastapi.testclient import TestClient; from accounts import providers\n"
        "with TestClient(main.app): print(','.join(p.id for p in providers.configured()) or '-')")
for label, extra, want in (("without keys", {}, "-"),
                           ("with the keys", {**KEYS, "PYSQA_MICROSOFT_CLIENT_ID": "x", "PYSQA_MICROSOFT_CLIENT_SECRET": "y"}, "google")):
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, env=dict(os.environ, **extra), timeout=300)
    check(f"a server started {label}: providers = {want}", out.stdout.strip().splitlines()[-1:] == [want],
          out.stdout[-500:] + out.stderr[-500:])


# ── the routes and the addresses they work on ────────────────────────────────
class Stub:
    """Stands for accounts/db.py."""

    def available(self):
        return True

    @contextlib.contextmanager
    def connection(self, statement_timeout_ms=0):
        yield None

    def stop(self):
        pass


SIGNED = []
originals = users.sign_in, sessions.create, sessions.user_of, sessions.revoke, db._db
users.sign_in = lambda conn, prov, identity, policy, language: SIGNED.append((prov, identity)) or uuid.uuid4()
sessions.create = lambda conn, user_id, previous_token=None: "T" * 43
sessions.user_of = lambda conn, token: None
sessions.revoke = lambda conn, token: None
db._db = Stub()
prov = provider()
providers.clear()
providers.register(prov)


def client(base=SITE):
    return TestClient(main.app, base_url=base, follow_redirects=False)


def login(c, **kw):
    auth.LIMITER.hits.clear()
    with quiet():
        return c.get("/api/auth/google/login", params={"return_to": "/batch", "policy_version": PRIVACY_VERSION}, **kw)


def error_of(r):
    return (parse_qs(urlsplit(r.headers.get("location", "")).query).get("login_error") or [None])[0]


def sign_in(c, **params):
    r = login(c)
    code, state = fake.authorize(r.headers["location"])
    with quiet():
        return r, c.get("/api/auth/google/callback", params={"code": code, "state": state, **params})


def cookies(r):
    return r.headers.get_list("set-cookie")


def gate_refuses(host):
    request = type("R", (), {"headers": {"host": host}, "cookies": {}, "url": type("U", (), {"scheme": "http"})()})()
    try:
        with quiet():
            gating.require("flow", request, lambda: False)
    except gating.AccountRequired:
        return True
    return False


for host in ("pysqa.com", "PYSQA.com"):
    check(f"{host}: sign-in offered", client(f"https://{host}").get("/api/auth/providers").json()["providers"]
          == [{"id": "google", "label": "Google"}])
r = login(client())
check("login goes to the provider with the callback address of the canonical host",
      parse_qs(urlsplit(r.headers["location"]).query)["redirect_uri"] == [REDIRECT], r.headers.get("location"))
flow = cookies(r)[0]
check("flow cookie: __Host-, Secure, HttpOnly, Lax, Path=/, no Domain, 10 minutes",
      flow.startswith("__Host-pysqa_login=") and all(a in flow for a in ("Secure", "HttpOnly", "SameSite=lax", "Path=/;", "Max-Age=600"))
      and "Domain" not in flow, flow)
c = client()
_, r = sign_in(c)
session = next((x for x in cookies(r) if x.startswith("__Host-pysqa_session=")), "")
check("callback: signed in, back to the page", r.status_code == 302 and r.headers["location"] == "/batch" and session, r.headers)
check("session cookie: __Host-, Secure, HttpOnly, Lax, Path=/, no Domain",
      all(a in session for a in ("Secure", "HttpOnly", "SameSite=lax", "Path=/;")) and "Domain" not in session, session)
check("... the identity is Google's sub", SIGNED[-1][0] == "google" and SIGNED[-1][1].subject == "g-100")
for label, setup in (("a token with another nonce", lambda: setattr(fake, "defect", {"nonce": "another"})),
                     ("a token with a bad signature", lambda: setattr(fake, "forge", lambda x: fake.sign(x, key=other))),
                     ("the token endpoint failing", lambda: setattr(fake, "token_answer", (500, b"LEAK-5")))):
    reset()
    setup()
    n = len(SIGNED)
    _, r = sign_in(client())
    check(f"route, {label}: login_failed, nobody signed in, no 500",
          r.status_code == 302 and error_of(r) == "login_failed" and len(SIGNED) == n
          and not any("pysqa_session" in x for x in cookies(r)), (r.status_code, r.headers))
reset()
prov._down_until = float("-inf")
c = client()
r = login(c)
_, state = fake.authorize(r.headers["location"])
for err, want in (("access_denied", "login_cancelled"), ("server_error", "login_failed")):
    r = login(c)
    _, state = fake.authorize(r.headers["location"])
    n = fake.hits["token"]
    with quiet():
        r = c.get("/api/auth/google/callback", params={"error": err, "state": state})
    check(f"error {err} from the provider: {want}", error_of(r) == want and fake.hits["token"] == n, r.headers)

# other addresses of the same server
for host in ("pysqa-web.onrender.com", "www.pysqa.com", "pysqa.com:8443", "pysqa.com.", "pysqa.com.evil.example", "evil.example"):
    c = client(f"https://{host}")
    got = c.get("/api/auth/providers").json()
    r = login(c)
    with quiet():
        r2 = c.get("/api/auth/google/callback", params={"code": "x", "state": "y"})
    check(f"{host}: no sign-in offered, started or finished",
          got == {"enabled": False, "providers": [], "policy_version": None} and error_of(r) == "provider_unknown"
          and r.headers["location"].startswith("/batch?") and not cookies(r) and error_of(r2) == "provider_unknown",
          (got, r.headers, r2.headers))
    check(f"{host}: ... so no tool asks for an account", not gate_refuses(host))
check("pysqa.com: signed out, the tool asks for an account", gate_refuses("pysqa.com"))
prov._down_until = time.monotonic() + 60
check("pysqa.com while Google does not answer: the tool is open", not gate_refuses("pysqa.com"))
prov._down_until = float("-inf")
db._db = db.Database(None)
check("pysqa.com without a database: the tool is open", not gate_refuses("pysqa.com"))
db._db = Stub()

# this machine, over plain http: the cookies without the prefix
for base in ("http://localhost:8000", "http://127.0.0.1:8000"):
    c = client(base)
    r = login(c)
    flow = cookies(r)[0]
    check(f"{base}: offered, its own callback address, flow cookie without prefix under /api/auth",
          flow.startswith("pysqa_login=") and "Path=/api/auth" in flow and "Secure" in flow
          and parse_qs(urlsplit(r.headers["location"]).query)["redirect_uri"] == [base + "/api/auth/google/callback"],
          (flow, r.headers.get("location")))
    code, state = fake.authorize(r.headers["location"])
    # (the test client keeps Secure cookies from http only when they are put back by hand)
    value = flow.split(";")[0].split("=", 1)[1]
    with quiet():
        r = c.get("/api/auth/google/callback", params={"code": code, "state": state}, headers={"Cookie": f"pysqa_login={value}"})
    check(f"{base}: signed in, session cookie pysqa_session",
          r.headers["location"] == "/batch" and any(x.startswith("pysqa_session=TTT") for x in cookies(r)), r.headers)
# over https the unprefixed names (which a subdomain could plant) are not read
read = []
sessions.user_of = lambda conn, token: read.append(token)
with quiet():
    client().get("/api/me", headers={"Cookie": "pysqa_session=" + "P" * 43})
    client().get("/api/me", headers={"Cookie": "__Host-pysqa_session=" + "H" * 43})
check("over https only __Host-pysqa_session is read", read == [None, "H" * 43], read)
c = client()
r = login(c)
code, state = fake.authorize(r.headers["location"])
value = cookies(r)[0].split(";")[0].split("=", 1)[1]
with quiet():
    r = client().get("/api/auth/google/callback", params={"code": code, "state": state},
                     headers={"Cookie": f"pysqa_login={value}"})
check("... and a planted pysqa_login does not finish a sign-in", error_of(r) == "login_failed", r.headers)

users.sign_in, sessions.create, sessions.user_of, sessions.revoke, db._db = originals

# ── with a real Postgres ─────────────────────────────────────────────────────
ADMIN = os.environ.get("PYSQA_TEST_DATABASE_URL", "").strip()


def postgres_checks():
    import psycopg
    from psycopg.conninfo import make_conninfo

    name = "pysqa_test_" + uuid.uuid4().hex[:12]
    admin = psycopg.connect(ADMIN, autocommit=True, connect_timeout=10)
    admin.execute(f'CREATE DATABASE "{name}"')
    os.environ["DATABASE_URL"] = make_conninfo(ADMIN, dbname=name)
    providers.clear()
    providers.register(provider())
    try:
        with client() as c:
            end = time.monotonic() + 20
            while not db.available() and time.monotonic() < end:
                time.sleep(0.05)
            fake.defect = {"email_verified": False}
            _, r = sign_in(c)
            me = c.get("/api/me").json()
            check("real database: signed in, /api/me, unverified e-mail not stored",
                  r.headers["location"] == "/batch" and me["display_name"] == "Ana Teste"
                  and me["identities"][0]["provider"] == "google" and me["identities"][0]["email"] is None, me)
            reset()
            sign_in(c)
            with psycopg.connect(os.environ["DATABASE_URL"]) as sql:
                rows = sql.execute("SELECT provider, subject, email FROM identities").fetchall()
            check("... the same sub is the same account, now with the verified e-mail",
                  rows == [("google", "g-100", "ana@example.org")], rows)
    finally:
        os.environ.pop("DATABASE_URL", None)
        admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        admin.close()


if ADMIN:
    postgres_checks()
elif os.environ.get("GITHUB_ACTIONS"):
    check("PYSQA_TEST_DATABASE_URL is set under GitHub Actions", False)
else:
    print("SKIPPED: the sign-in into a real database needs PYSQA_TEST_DATABASE_URL.")

providers.clear()
fake.close()
log = LOG.getvalue()
leaks = [s for s in (CLIENT_SECRET, "CODE-", "ACCESS-TOKEN", "eyJ", "ana@example.org", "Ana Teste", "LEAK-", "g-100") if s in log]
check("the server printed why it refused, and no secret, code, token, e-mail or name",
      "token request refused: 401 invalid_client" in log and "InvalidSignatureError" in log and not leaks, leaks or log[:600])
print(f"\nFAILS: {len(FAILS)} {FAILS}")
sys.exit(1 if FAILS else 0)
