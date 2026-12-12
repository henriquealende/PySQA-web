"""CORS and the rate limit of the bug reports (issue #40).

Run from the backend folder:  python ../dev-tests/test_security.py      (no server: TestClient, temporary folders)

- CORS: the site and the API share one origin, so a page on another origin gets no Access-Control-Allow-Origin header; the local dev
  servers and the origins listed in PYSQA_CORS_ORIGINS do.
- Rate limit: the address is the X-Forwarded-For entry added by the trusted proxy (the last one, with one proxy), so a client cannot
  dodge the limit by writing its own X-Forwarded-For.
"""
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_sec_")
os.environ["PYSQA_FEEDBACK_DIR"] = tempfile.mkdtemp(prefix="pysqa_fb_")
os.environ["PYSQA_CORS_ORIGINS"] = "https://allowed.example.org/"
for k in ("PYSQA_FEEDBACK_WEBHOOK", "PYSQA_FEEDBACK_EMAIL_TO"):
    os.environ.pop(k, None)
sys.path.insert(0, os.getcwd())

from fastapi.testclient import TestClient   # noqa: E402

import main                                  # noqa: E402
from routers import feedback                 # noqa: E402

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


c = TestClient(main.app)

# ── CORS ─────────────────────────────────────────────────────────────────────
for origin, allowed in (("https://evil.example.com", False), ("http://localhost:5173", True), ("https://allowed.example.org", True)):
    r = c.options("/api/version", headers={"Origin": origin, "Access-Control-Request-Method": "POST"})
    acao = r.headers.get("access-control-allow-origin")
    check(f"preflight from {origin} {'allowed' if allowed else 'refused'}", (acao == origin) if allowed else (acao is None), (r.status_code, acao))
    r = c.get("/api/version", headers={"Origin": origin})
    acao = r.headers.get("access-control-allow-origin")
    check(f"GET from {origin}: header {'present' if allowed else 'absent'}", (acao == origin) if allowed else (acao is None), acao)
check("no wildcard origin", "*" not in main.CORS_ORIGINS, main.CORS_ORIGINS)
r = c.get("/api/version")
check("same-origin request (no Origin header) still works", r.status_code == 200, r.status_code)

# ── Sender address ───────────────────────────────────────────────────────────
class Req:
    def __init__(self, xff=None, host="10.0.0.1"):
        self.headers = {"x-forwarded-for": xff} if xff is not None else {}
        self.client = type("C", (), {"host": host})()


feedback.TRUSTED_PROXY_HOPS = 1
check("one proxy: the last entry is the client", feedback._sender(Req("6.6.6.6, 203.0.113.7")) == "203.0.113.7")
check("one proxy, no forged entry", feedback._sender(Req("203.0.113.7")) == "203.0.113.7")
check("no header: the socket address", feedback._sender(Req(None)) == "10.0.0.1")
feedback.TRUSTED_PROXY_HOPS = 2
check("two proxies: second from the right", feedback._sender(Req("6.6.6.6, 203.0.113.7, 198.51.100.2")) == "203.0.113.7")
feedback.TRUSTED_PROXY_HOPS = 0
check("no trusted proxy: the header is ignored", feedback._sender(Req("6.6.6.6")) == "10.0.0.1")
feedback.TRUSTED_PROXY_HOPS = 1

# ── Rate limit with a forged header ──────────────────────────────────────────
feedback._SENDS.clear()
codes = []
for i in range(feedback._MAX_PER_WINDOW + 2):
    r = c.post("/api/feedback", json={"message": f"test {i}"}, headers={"X-Forwarded-For": f"10.9.{i}.1, 203.0.113.50"})
    codes.append(r.status_code)
check("a client that forges X-Forwarded-For is still limited", codes[:feedback._MAX_PER_WINDOW] == [200] * feedback._MAX_PER_WINDOW
      and all(s == 429 for s in codes[feedback._MAX_PER_WINDOW:]), codes)
r = c.post("/api/feedback", json={"message": "other"}, headers={"X-Forwarded-For": "203.0.113.51"})
check("another client is not limited", r.status_code == 200, r.status_code)

print("\nFAILS:", FAILS)
sys.exit(1 if FAILS else 0)
