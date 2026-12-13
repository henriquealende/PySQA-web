"""SPA fallback must not serve files outside frontend/dist (path traversal) and 500 responses must not leak a traceback.

No server needed (TestClient, fake dist folder in a temp dir via PYSQA_DIST_DIR). Run from `backend/`:

    python ../dev-tests/test_static_paths.py

It must end with `FAILS: []`.
"""
import os
import sys
import tempfile
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
sys.path.insert(0, os.getcwd())

tmp = tempfile.mkdtemp(prefix="pysqa_dist_")
dist = Path(tmp) / "dist"
(dist / "assets").mkdir(parents=True)
(dist / "index.html").write_text("<html>INDEX_MARKER</html>")
(dist / "favicon.svg").write_text("<svg>FAVICON_MARKER</svg>")
(dist / "assets" / "app.js").write_text("console.log('ASSET_MARKER')")
(Path(tmp) / "secret.txt").write_text("SECRET_OUTSIDE_DIST")   # sibling of dist: must never be served
os.environ["PYSQA_DIST_DIR"] = str(dist)

from fastapi.testclient import TestClient
import main

fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail)[:200] if detail != "" else ""), flush=True)
    if not ok:
        fails.append(name)


client = TestClient(main.app, raise_server_exceptions=False)
main_src = (Path(main.__file__)).read_text()

check("DIST taken from PYSQA_DIST_DIR", main.DIST == dist, main.DIST)

r = client.get("/favicon.svg")
check("normal file served", r.status_code == 200 and "FAVICON_MARKER" in r.text)
r = client.get("/assets/app.js")
check("/assets mount works", r.status_code == 200 and "ASSET_MARKER" in r.text)
for route in ("/", "/post-processing", "/docs", "/docs/m-loudness", "/redoc"):
    r = client.get(route)
    check(f"SPA route {route}", r.status_code == 200 and "INDEX_MARKER" in r.text)
r = client.get("/api/docs")
check("API docs moved to /api/docs (#90)", r.status_code == 200 and "swagger" in r.text.lower())
r = client.get("/api/openapi.json")
check("OpenAPI schema at /api/openapi.json", r.status_code == 200 and r.json().get("info", {}).get("title") == "PySQA Web API")

attacks = [
    "/..%2F..%2Fbackend%2Fmain.py",
    "/..%2Fsecret.txt",
    "/%2e%2e%2fsecret.txt",
    "/..%2f..%2f..%2f..%2f..%2f..%2f..%2f..%2fetc%2fhostname",
    "/..%2F..%2F..%2F..%2F..%2F..%2F..%2F..%2Fproc%2Fself%2Fenviron",
    "/assets/..%2F..%2Fsecret.txt",
    "/%2Fetc%2Fhostname",
    "/etc/hostname",
    "/../secret.txt",
]
hostname = Path("/etc/hostname").read_text().strip() if Path("/etc/hostname").exists() else None
for a in attacks:
    r = client.get(a)
    body = r.text
    leaked = ("SECRET_OUTSIDE_DIST" in body) or ("def spa_fallback" in body) or bool(hostname and hostname in body and "INDEX_MARKER" not in body)
    check(f"traversal blocked {a}", not leaked and ("INDEX_MARKER" in body or r.status_code in (400, 404)), (r.status_code, body[:60]))


# 500 responses: no traceback, with an error id
def _boom():
    raise RuntimeError("secret internal detail /srv/app/file.py")


main.app.router.add_api_route("/api/_test_boom", _boom, methods=["GET"])
main.app.router.routes.insert(0, main.app.router.routes.pop())   # before the catch-all SPA route


r = client.get("/api/_test_boom")
j = r.json()
check("500 status", r.status_code == 500, r.status_code)
check("500 has error_id", isinstance(j.get("error_id"), str) and len(j["error_id"]) >= 6, j)
check("500 has no traceback key", "traceback" not in j, list(j))
check("500 does not leak exception text or paths", "secret internal detail" not in r.text and "file.py" not in r.text and "Traceback" not in r.text, r.text)
check("500 detail mentions id", j.get("error_id", "?") in j.get("detail", ""), j)
r = client.get("/api/_test_boom", headers={"X-Lang": "en"})
check("500 detail translated (en)", "Internal server error" in r.json()["detail"], r.json())

print("FAILS:", fails)
sys.exit(1 if fails else 0)
