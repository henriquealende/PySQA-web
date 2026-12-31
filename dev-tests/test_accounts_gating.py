"""Tools that need a free account (#382): accounts/gating.py, the recognition of the site's example files and the routes.

Run from the backend folder:  python ../dev-tests/test_accounts_gating.py      (TestClient, no server of its own)

Most of it needs no database: "accounts are working and nobody is signed in" is simulated by a database that answers. The
checks with a session (signed in, expired, signed out again, a database that goes away) need a real Postgres:

    PYSQA_TEST_DATABASE_URL=postgresql://user:password@localhost:5432/postgres   (may CREATE DATABASE)

Without it that part is SKIPPED, except under GitHub Actions, where it fails. The provider is dev-tests/fake_provider.py.
"""
import io
import os
import socket
import sys
import tempfile
import time
import uuid
import warnings
from contextlib import contextmanager
from pathlib import Path

warnings.filterwarnings("ignore")
HERE = Path(__file__).resolve().parent
TMP = Path(tempfile.mkdtemp(prefix="pysqa_gating_"))
os.environ["PYSQA_TMP_DIR"] = str(TMP / "sessions")
os.environ.pop("DATABASE_URL", None)
sys.path[:0] = [os.getcwd(), str(HERE)]

import numpy as np                                       # noqa: E402
import soundfile as sf                                   # noqa: E402
from fastapi.testclient import TestClient                # noqa: E402

import main                                              # noqa: E402
import services.frf_service as frf                       # noqa: E402
import services.session_store as store                   # noqa: E402
from accounts import contract, db, gating, providers     # noqa: E402
from accounts.policy import PRIVACY_VERSION              # noqa: E402
from fake_provider import FakeProvider                   # noqa: E402
from routers import auth                                 # noqa: E402
from utils import example_content, example_frf, example_sounds, limits, reference_sounds   # noqa: E402

FAILS = []
SITE = "https://pysqa.com"


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {str(detail)[:500]}" if not ok and detail != "" else ""), flush=True)
    if not ok:
        FAILS.append(name)


def client():
    return TestClient(main.app, base_url=SITE, follow_redirects=False)


# heavy work is recorded: a refusal must come before any of it
SLOTS = []
_slot = limits.heavy_slot


def _recorded_slot(*a, **kw):
    SLOTS.append(1)
    return _slot(*a, **kw)


limits.heavy_slot = _recorded_slot


def refused(r):
    return r.status_code == 401 and r.json().get("code") == "account_required"


def show(r):
    return (r.status_code, r.text[:200])


# ── the files ────────────────────────────────────────────────────────────────

def wav(data, fs=48000):
    b = io.BytesIO()
    sf.write(b, np.asarray(data, dtype=np.float32), fs, format="WAV", subtype="FLOAT")
    return b.getvalue()


RUNUP = example_sounds.wav_bytes("runup")                                    # sound + tachometer
PINK = reference_sounds.wav_bytes("pink")
t = np.arange(3 * 48000) / 48000
tacho = (np.sin(2 * np.pi * 30 * t) > 0.99).astype(float) * 0.5
OWN = wav(np.stack([0.05 * np.sin(2 * np.pi * 60 * t) + 0.001 * np.random.default_rng(1).standard_normal(t.size), tacho], axis=1))
_x, _fs = sf.read(io.BytesIO(RUNUP), dtype="float32")
_x = _x.copy()
_x[1000, 0] += 1e-4
ALTERED = wav(_x)                                                            # one sample of an example changed


class Page:
    """One browser tab: a server session and the requests the site makes."""

    def __init__(self, c):
        self.c = c
        self.sid = uuid.uuid4().hex

    def upload(self, raw, name="file.wav", aid=None):
        aid = aid or uuid.uuid4().hex[:12]
        r = self.c.post("/api/audio/upload", data={"session_id": self.sid, "audio_ids": aid}, files={"files": (name, raw, "audio/wav")})
        assert r.status_code == 200, r.text
        return aid

    def process(self, path, aid, **body):
        return self.c.post(f"/api/processing/{path}", json={"session_id": self.sid, "audio_id": aid, **body})

    def window(self, aid, new=None):
        return self.process("window", aid, start_sample=0, end_sample=96000, window_type="rectangular", new_audio_id=new)

    def adjust(self, aid, ref):
        return self.process("loudness_adj", aid, reference_audio_id=ref)

    def vk(self, aid):
        return self.c.get(f"/api/audio/{self.sid}/{aid}/orders/vk", params={"tacho_channel": 1, "vk_orders": "2"})

    def order_filter(self, aid, new=None):
        return self.process("order-filter", aid, mode="extract", vk_orders="2", tacho_channel=1, new_audio_id=new)

    def order_split(self, aid):
        return self.process("order-split", aid, vk_orders="2", tacho_channel=1)

    def flow(self, aid):
        return self.c.post("/api/flow/run", json={"session_id": self.sid, "audio_id": aid, "steps": [], "analysis": {"type": "spectrum", "params": {}}})

    # the Batch page (#403)
    def access(self, *aids):
        return self.c.post(f"/api/audio/{self.sid}/batch/access", json={"audio_ids": list(aids)})

    def metric(self, aid, **extra):
        return self.c.post(f"/api/audio/{self.sid}/{aid}/metrics", json={"metric_key": "level_laf", **extra})

    def batch_route(self, *aids):
        return self.c.post(f"/api/audio/{self.sid}/batch", json={"audio_ids": list(aids), "metric_keys": ["level_laf"]})

    def render(self, aid, blocks=None):
        return self.c.post("/api/auralization/render", json={"session_id": self.sid, "audio_id": aid, "blocks": blocks or {}})

    def gated(self, aid):
        """Every gated route on one audio file: name -> response."""
        return {"flow": self.flow(aid), "orders/vk": self.vk(aid), "order-filter": self.order_filter(aid),
                "order-split": self.order_split(aid), "batch/access": self.access(aid), "batch metric": self.metric(aid, batch=True),
                "batch": self.batch_route(aid)}

    # System Analysis
    def load(self, fid, name, raw):
        r = self.c.post(f"/api/frf/{self.sid}/load", data={"file_ids": fid}, files={"files": (name, raw, "application/octet-stream")})
        assert r.status_code == 200 and not r.json()["errors"], r.text

    def frf(self, route, excitation, responses, poles=()):
        body = {"excitation": excitation, "responses": responses, "nperseg": 4096, "response_type": "acceleration",
                "show_as": "acceleration", "fmin": 10, "fmax": 250, "modal": {"max_order": 8, "poles": list(poles)}}
        return self.c.post(f"/api/frf/{self.sid}/{route}", json=body)


def all_open(label, page, aid):
    got = page.gated(aid)
    check(f"{label}: allowed on every audio tool", all(r.status_code == 200 for r in got.values()),
          {k: show(r) for k, r in got.items() if r.status_code != 200})


def all_refused(label, page, aid):
    n = len(SLOTS)
    got = page.gated(aid)
    check(f"{label}: 401 account_required on every audio tool", all(refused(r) for r in got.values()),
          {k: show(r) for k, r in got.items() if not refused(r)})
    check(f"{label}: ... before any heavy work", len(SLOTS) == n, len(SLOTS) - n)


# ── recognition ──────────────────────────────────────────────────────────────
def recognised(raw):
    data, fs = sf.read(io.BytesIO(raw), dtype="float32")
    return example_content.is_example_audio([example_content.audio_fingerprint(data, fs)])


SOUNDS = [(m, i) for m in (reference_sounds, example_sounds) for i in m.ids()]
served = {(m, i): m.wav_bytes(i) for m, i in SOUNDS}
time.sleep(1.1)                                      # libsndfile stamps the time into float WAVs
for m in (reference_sounds, example_sounds):
    m.wav_bytes.cache_clear()
example_content._sounds.cache_clear()
again = {(m, i): m.wav_bytes(i) for m, i in SOUNDS}
check("sounds: two downloads differ byte by byte (why the samples are fingerprinted)", any(served[k] != again[k] for k in served))
missing = [i for (m, i), raw in served.items() if not recognised(raw)]
check(f"all {len(SOUNDS)} reference and example sounds are recognised, also from an earlier download", not missing, missing)
check("an altered example and an own file are not", not recognised(ALTERED) and not recognised(OWN))

RECORDS = [(i, f, pt) for i in example_frf.ids() for f in example_frf.formats(i) for pt in (True, False)]


def record_bytes(i, f, pt):
    return (example_frf.csv_bytes if f == "csv" else example_frf.uff_bytes)(i, pt)


first = {k: record_bytes(*k) for k in RECORDS}
example_frf.csv_bytes.cache_clear()
example_frf.uff_bytes.cache_clear()
time.sleep(1.1)
diff = [k for k in RECORDS if record_bytes(*k) != first[k]]
check(f"the {len(RECORDS)} measurement records (CSV and UFF, PT and EN) are the same bytes every time", not diff, diff)
missing = [k for k in RECORDS if not example_content.is_example_record(example_content.record_fingerprint(first[k]))]
check("... and all are recognised", not missing, missing)
CSV = first[("shaker", "csv", True)]
OWN_CSV = CSV + b"40.0000000000;1;1;1;1\n"                              # one more sample
check("an altered record is not", OWN_CSV != CSV and not example_content.is_example_record(example_content.record_fingerprint(OWN_CSV)))
check("the sounds are recognised as records too (a WAV in System Analysis)",
      example_content.is_example_record(example_content.record_fingerprint(PINK)))


# ── fail open ────────────────────────────────────────────────────────────────
class Stub:
    """Stands for accounts/db.py: "ready", and counts the lookups. `error` makes the database fail."""

    def __init__(self):
        self.lookups = 0
        self.error = None

    def available(self):
        return True

    @contextmanager
    def connection(self, statement_timeout_ms=0):
        self.lookups += 1
        if self.error:
            raise self.error
        yield None      # a request without a cookie runs no query of its own

    def stop(self):
        pass


def open_to_everyone(label, page, aid):
    all_open(label, page, aid)
    page.load("ownrecord", "own.csv", OWN_CSV)
    r = page.frf("modal", "ownrecord_0", ["ownrecord_1"])
    check(f"{label}: allowed on the modal analysis", r.status_code == 200, show(r))


with client() as c:
    page = Page(c)
    own = page.upload(OWN, "own.wav")
    real_db = db._db
    known = example_content._sounds
    hashed = []
    example_content._sounds = lambda: hashed.append(1) or known()

    providers.register(FakeProvider())
    open_to_everyone("no database (with a provider)", page, own)

    providers.clear()
    db._db = Stub()
    open_to_everyone("database ready but no provider configured", page, own)
    check("... without asking the database", db._db.lookups == 0, db._db.lookups)
    check("open tools: the data is not even compared with the examples", not hashed, len(hashed))
    example_content._sounds = known

    providers.register(FakeProvider())
    for error in (db.DatabaseUnavailable("timeout"), RuntimeError("relation does not exist")):
        db._db = Stub()
        db._db.error = error
        open_to_everyone(f"the database fails ({type(error).__name__})", page, own)

    # ── accounts working, nobody signed in ──
    db._db = Stub()
    ex = page.upload(RUNUP, "my recording.wav")
    n = db._db.lookups
    all_open("signed out, example (renamed)", page, ex)
    check("... without asking the database", db._db.lookups == n, db._db.lookups - n)
    all_refused("signed out, own file", page, own)
    all_refused("signed out, own file named like an example", page, page.upload(OWN, "pysqa_ex_runup.wav"))
    all_refused("signed out, example with one sample changed", page, page.upload(ALTERED, "pysqa_ex_runup.wav"))

    r = page.flow(own)
    check("the refusal: status, code, text and no-store",
          r.json() == {"detail": contract.ERRORS["account_required"][1], "code": "account_required"}
          and r.headers["cache-control"] == "no-store", (r.text, r.headers.get("cache-control")))
    r = c.post("/api/flow/run", headers={"X-Lang": "en"}, json={"session_id": page.sid, "audio_id": own, "analysis": {"type": "spectrum"}})
    check("... in English when asked", r.json().get("detail") == contract.ERRORS["account_required"][2]
          and "free account" in r.text, r.text[:200])

    for url in (f"/api/audio/{page.sid}/{own}/waveform", f"/api/audio/{page.sid}/{own}/spectrum",
                f"/api/audio/{page.sid}/{own}/orders?tacho_channel=1", f"/api/audio/{page.sid}/{own}/octave"):
        r = c.get(url)
        check(f"open to everyone: {url.split('/')[-1]}", r.status_code == 200, show(r))
    r = c.post(f"/api/audio/{page.sid}/{own}/metrics", json={"metric_key": "level_laf"})
    check("open to everyone: metrics", r.status_code == 200, show(r))

    # derived files
    d = page.window(ex).json()["audio_id"]
    d2 = page.process("weighting", d, curve="A").json()["audio_id"]
    all_open("signed out, derived of a derived of an example", page, d2)
    all_refused("signed out, derived of an own file", page, page.window(own).json()["audio_id"])
    ex2 = page.upload(example_sounds.wav_bytes("fan"), "fan.wav")
    all_open("signed out, example level-matched to another example", page, page.adjust(ex, ex2).json()["audio_id"])
    all_refused("signed out, example level-matched to an own file", page, page.adjust(ex, own).json()["audio_id"])
    all_refused("signed out, own file level-matched to an example", page, page.adjust(own, ex).json()["audio_id"])

    # ── the Batch page (#403) ──
    r = page.access(ex, ex2)
    check("Batch of two examples: allowed", r.status_code == 200 and r.json() == {"allowed": True}, show(r))
    for label, ids in (("an example and an own file", (ex, own)), ("the own file first", (own, ex))):
        r = page.access(*ids)
        check(f"Batch with {label}: asks for an account", refused(r), show(r))
        check(f"... also on /batch, before any heavy work", refused(page.batch_route(*ids)))
    r = page.access(ex, "nosuchfile")
    check("Batch access of a file the server lost: 404, so the browser puts it back", r.status_code == 404, show(r))
    before = page.metric(own)
    check("Post-Processing: the same metric of an own file stays open", before.status_code == 200, show(before))
    keys = set(store.get_entry(page.sid, own)._cache)
    n = len(SLOTS)
    r = page.metric(own, batch=True)
    check("... a result already in the cache does not skip the Batch gate", refused(r) and len(SLOTS) == n, show(r))
    a, b = page.metric(ex), page.metric(ex, batch=True)
    check("the Batch gets the same result as Post-Processing", b.status_code == 200 and a.json() == b.json(), show(b))
    cached = len(store.get_entry(page.sid, ex)._cache)
    page.metric(ex, batch=True)
    check("... and the parameter is not part of the cache key",
          cached == len(store.get_entry(page.sid, ex)._cache) == len(store.get_entry(page.sid, own)._cache)
          and set(store.get_entry(page.sid, own)._cache) == keys and len(keys) > 0, (cached, keys))

    r = page.render(ex)
    check("Audio Preparation of an example", r.status_code == 200, show(r))
    r = page.flow(r.json()["audio_id"])
    check("... its result is still an example", r.status_code == 200, show(r))
    imp = np.zeros(4800)
    imp[0] = 0.5
    room = c.post("/api/auralization/assets", data={"session_id": page.sid, "kind": "rir"},
                  files={"file": ("room.wav", wav(imp), "audio/wav")}).json()["asset_id"]
    r = page.render(ex, {"environment": {"type": "rir", "asset": room}})
    check("Audio Preparation of an example with an uploaded room", r.status_code == 200, show(r))
    r2 = page.flow(r.json()["audio_id"])
    check("... its result needs an account", refused(r2), show(r2))

    # the same id, other data
    same = page.upload(RUNUP, "a.wav")
    page.upload(OWN, "a.wav", same)
    all_refused("an example replaced by own data under its id", page, same)
    victim = page.upload(RUNUP, "b.wav")
    page.window(own, new=victim)
    all_refused("a file derived from own data under an example's id", page, victim)
    page.window(ex, new=victim)
    all_open("... and from an example under that id again", page, victim)

    # rebuilt by the browser (recovery and projects repeat the requests with the same ids)
    fresh = Page(c)
    a, b = fresh.upload(RUNUP, "x.wav", ex), uuid.uuid4().hex[:12]
    r = fresh.window(a, new=b)
    all_open("rebuilt session: example and derived", fresh, b)
    vkid = uuid.uuid4().hex[:12]
    r = fresh.order_filter(b, new=vkid)
    all_open("rebuilt session: the Vold-Kalman file of an example", fresh, vkid)
    mine = fresh.upload(OWN, "own.wav")
    r = fresh.order_filter(mine, new=uuid.uuid4().hex[:12])
    check("rebuilding the Vold-Kalman file of an own one while signed out: the same 401", refused(r), show(r))

    # a restart of the server keeps what each file is; a session saved before this change counts as own data
    store._sessions.clear()
    store.load_all_sessions()
    all_open("after a server restart, the derived example", page, d2)
    all_refused("after a server restart, the own file", page, own)
    store.get_entry(page.sid, ex).sources = []
    all_refused("a file of unknown origin", page, ex)
    all_refused("... level-matched to an example", page, page.adjust(ex, ex2).json()["audio_id"])

    # ── System Analysis ──
    frf_page = Page(c)
    frf_page.load("examplerec", "pysqa_frf_shaker.csv", CSV)
    frf_page.load("minerecord", "pysqa_frf_shaker.csv", OWN_CSV)
    resp = ["examplerec_1", "examplerec_2", "examplerec_3"]
    r = frf_page.frf("modal", "examplerec_0", resp)
    check("modal analysis of the example record", r.status_code == 200 and r.json()["suggested"], show(r))
    poles = [{k: q[k] for k in ("lambda_re", "lambda_im")} for q in r.json()["suggested"]]
    for route in ("modal/fit", "export/uff"):
        r = frf_page.frf(route, "examplerec_0", resp, poles)
        check(f"... {route}", r.status_code == 200, show(r))
    for label, exc, rsp in (("own record", "minerecord_0", ["minerecord_1"]), ("own response with the example's force", "examplerec_0", ["examplerec_1", "minerecord_1"]),
                            ("own force with the example's responses", "minerecord_0", resp)):
        n = len(SLOTS)
        got = {route: frf_page.frf(route, exc, rsp, poles) for route in ("modal", "modal/fit", "export/uff")}
        check(f"modal, {label}: 401 on the three routes, before any heavy work",
              all(refused(r) for r in got.values()) and len(SLOTS) == n, {k: show(r) for k, r in got.items()})
    r = frf_page.c.post(f"/api/frf/{frf_page.sid}/modal", json={"excitations": ["examplerec_0", "minerecord_0"], "responses": resp})
    check("modal with several forces, one of them own: 401", refused(r), show(r))
    r = frf_page.frf("compute", "minerecord_0", ["minerecord_1"])
    check("open to everyone: FRF", r.status_code == 200, show(r))
    r = frf_page.frf("export/uff", "minerecord_0", ["minerecord_1"])
    check("open to everyone: the FRFs as UFF, without mode shapes", r.status_code == 200, show(r))
    # the check also happens where the data is read, so a file loaded again while the request waits does not pass
    held = frf.stored_channels
    frf.stored_channels = lambda *a: []
    r = frf_page.frf("modal", "minerecord_0", ["minerecord_1"])
    frf.stored_channels = held
    check("the channels are checked again as they are read", refused(r), show(r))
    frf_page.load("examplerec", "other.csv", OWN_CSV)
    r = frf_page.frf("modal", "examplerec_0", resp)
    check("an example record replaced under its id: 401", refused(r), show(r))
    uffs = Page(c)
    uffs.load("uffrecord", "pysqa_frf_shaker.uff", first[("shaker", "uff", False)])
    r = uffs.frf("modal", "uffrecord_0", ["uffrecord_1", "uffrecord_2", "uffrecord_3"])
    check("modal analysis of the example record in UFF (English)", r.status_code == 200, show(r))
    uffs.load("frfsetrec", "renamed.uff", first[("frf_set", "uff", True)])
    r = uffs.c.post(f"/api/frf/{uffs.sid}/modal", json={"responses": ["frfsetrec_0", "frfsetrec_1", "frfsetrec_2"], "response_type": "acceleration", "show_as": "acceleration"})
    check("modal analysis of the example FRF set", r.status_code == 200, show(r))

    db._db = real_db
    providers.clear()

# ── with a real Postgres ─────────────────────────────────────────────────────
ADMIN = os.environ.get("PYSQA_TEST_DATABASE_URL", "").strip()


def postgres_checks():
    import psycopg
    from psycopg.conninfo import make_conninfo

    name = "pysqa_test_" + uuid.uuid4().hex[:12]
    admin = psycopg.connect(ADMIN, autocommit=True, connect_timeout=10)
    admin.execute(f'CREATE DATABASE "{name}"')
    os.environ["DATABASE_URL"] = make_conninfo(ADMIN, dbname=name)
    providers.register(FakeProvider())
    try:
        with client() as c:
            end = time.monotonic() + 20
            while not db.available() and time.monotonic() < end:
                time.sleep(0.05)
            check("database ready", db.available())
            page = Page(c)
            own = page.upload(OWN, "own.wav")
            page.load("minerecord", "own.csv", OWN_CSV)
            all_refused("real database, signed out", page, own)

            def sign_in():
                auth.LIMITER.hits.clear()
                to = c.get("/api/auth/google/login", params={"return_to": "/", "policy_version": PRIVACY_VERSION}).headers["location"]
                assert c.get(to).status_code == 302 and c.get("/api/me").status_code == 200

            sign_in()
            all_open("signed in, own file", page, own)
            r = page.frf("modal", "minerecord_0", ["minerecord_1"])
            check("signed in, modal analysis of an own record", r.status_code == 200, show(r))

            with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as sql:
                sql.execute("UPDATE auth_sessions SET created_at = now() - interval '2 days', expires_at = now() - interval '1 day'")
            all_refused("expired session", page, own)
            sign_in()
            token = c.cookies.get("__Host-pysqa_session")
            c.post("/api/auth/logout", headers={"Origin": SITE})
            for label, value in (("signed out again (revoked token)", token), ("an invented token", "A" * 43), ("a garbage cookie", "x")):
                c.cookies.clear()
                c.cookies.set("__Host-pysqa_session", value)
                r = page.flow(own)
                check(f"{label}: 401", refused(r), show(r))
            c.cookies.clear()

            # the database goes away while the server thinks it is ready
            admin.execute(f'ALTER DATABASE "{name}" ALLOW_CONNECTIONS false')
            admin.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = %s", (name,))
            start = time.monotonic()
            r = page.flow(own)
            check("the database stops answering: the request is allowed", r.status_code == 200, show(r))
            check("... without a long wait", time.monotonic() - start < 8, time.monotonic() - start)
            end = time.monotonic() + 10
            while db.available() and time.monotonic() < end:
                time.sleep(0.05)
            start = time.monotonic()
            all_open("database known to be down", page, own)
    finally:
        os.environ.pop("DATABASE_URL", None)
        providers.clear()
        admin.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')
        admin.close()

    # down from the start
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        closed = s.getsockname()[1]
    os.environ["DATABASE_URL"] = f"postgresql://pysqa:secret@127.0.0.1:{closed}/pysqa"
    providers.register(FakeProvider())
    try:
        with client() as c:
            time.sleep(0.5)
            page = Page(c)
            own = page.upload(OWN, "own.wav")
            open_to_everyone("database down from the start", page, own)
    finally:
        os.environ.pop("DATABASE_URL", None)
        providers.clear()


if ADMIN:
    postgres_checks()
elif os.environ.get("GITHUB_ACTIONS"):
    check("PYSQA_TEST_DATABASE_URL is set under GitHub Actions", False)
else:
    print("SKIPPED: the checks with a session need PYSQA_TEST_DATABASE_URL.")

print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
