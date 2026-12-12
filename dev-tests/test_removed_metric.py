"""The in-house fluctuation strength (`fluctuation_strength`) was removed in 0.3.0; `fluctuation_ecma` (ECMA-418-2 clause 9) replaces it.

Run from the backend folder:  python ../dev-tests/test_removed_metric.py      (no server: TestClient, temporary session folder)

Choice: a request for the removed key is REFUSED with a translated message that names the replacement (HTTP 410), never answered with
the other model's numbers under the old name: the two models differ by 4 to 30 times on noise, FM and clicks, so a silent mapping would
change results without anyone noticing. Results cached under the old key (a session saved by an older version) are dropped on load and
never served.
"""
import io
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_rm_")
sys.path.insert(0, os.getcwd())

import numpy as np
import soundfile as sf
from fastapi.testclient import TestClient

import main
from services import audio_service as svc
from services import session_store as store
from utils import limits

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if detail != "" else ""))
    if not ok:
        FAILS.append(name)


client = TestClient(main.app, raise_server_exceptions=False)
FS = 48000
t = np.arange(int(1.5 * FS)) / FS
x = 0.02 * np.sin(2 * np.pi * 1000 * t) * (1 + np.sin(2 * np.pi * 4 * t))
buf = io.BytesIO()
sf.write(buf, x.astype("float32"), FS, format="WAV", subtype="FLOAT")
sess = "rmtest01"
up = client.post("/api/audio/upload", data={"session_id": sess}, files=[("files", ("am.wav", buf.getvalue(), "audio/wav"))])
check("upload", up.status_code == 200, up.text[:100])
aid = up.json()[0]["audio_id"]

# The key is gone from the dispatcher, the limits and the provenance table
check("not in COST, TIME, LABELS", all("fluctuation_strength" not in d for d in (limits.COST, limits.TIME, limits.LABELS)))
from utils import provenance
check("not in METRIC_STANDARDS", "fluctuation_strength" not in provenance.METRIC_STANDARDS and "fluctuation_ecma" in provenance.METRIC_STANDARDS)
check("module deleted", not os.path.exists(os.path.join("psychoacoustics", "fluctuation_strength.py")))
check("no singleton left", not hasattr(svc, "_FS_CALC") and not hasattr(svc, "_metric_fluctuation"))

# A request for the old key is refused with a readable, translated message that names the replacement
for lang, word in (("en", "removed"), ("pt", "removida")):
    r = client.post(f"/api/audio/{sess}/{aid}/metrics", json={"metric_key": "fluctuation_strength"}, headers={"X-Lang": lang})
    d = r.json().get("detail", "")
    check(f"{lang}: HTTP 410 with the replacement named", r.status_code == 410 and "fluctuation_ecma" in d and word in d, (r.status_code, d))
check("a metric that never existed is still an unknown-metric error", client.post(f"/api/audio/{sess}/{aid}/metrics", json={"metric_key": "nonsense"}).status_code == 500)

# The replacement works on the same file (1.5 s is above the 1 s minimum)
r = client.post(f"/api/audio/{sess}/{aid}/metrics", json={"metric_key": "fluctuation_ecma"})
check("fluctuation_ecma answers", r.status_code == 200 and r.json().get("unit") == "vacil" and r.json().get("global", 0) > 0.3, r.text[:150])

# Batch: the old key is reported as skipped with the reason; the other metric of the same request is computed
r = client.post(f"/api/audio/{sess}/batch", json={"audio_ids": [aid], "metric_keys": ["fluctuation_strength", "fluctuation_ecma"]}, headers={"X-Lang": "en"})
b = r.json()
check("batch: old key skipped with a reason", r.status_code == 200 and any(s["metric"] == "fluctuation_strength" and "fluctuation_ecma" in s["reason"] for s in b["skipped"]), b.get("skipped"))
check("batch: the old column is empty, the new one has a value", b["rows"][0]["fluctuation_strength"] is None and b["rows"][0]["fluctuation_ecma"] is not None)

# Results cached under the old key (an old session on disk) are never served
entry = store.get_entry(sess, aid)
entry._cache["metric_fluctuation_strength_free_raw"] = {"global": 99.0, "unit": "vacil"}
try:
    svc.compute_metric(entry, "fluctuation_strength")
    check("a stale cached result is not served", False)
except svc.MetricRemovedError:
    check("a stale cached result is not served", True)
store.persist_session(sess)
store._sessions.clear()
store.load_all_sessions()
back = store.get_entry(sess, aid)
check("the session is restored", back is not None)
check("old cache keys are dropped on load, the others are kept",
      back is not None and not any(k.startswith("metric_fluctuation_strength") for k in back._cache) and any(k.startswith("metric_fluctuation_ecma") for k in back._cache),
      list(back._cache) if back else None)

print()
print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
