"""Example measurements of System Analysis (#137): utils/example_frf.py and GET /api/example-frf.

Run from the backend folder:  python ../dev-tests/test_example_frf.py      (no server: TestClient, temporary session folder)

The records come from a simulated three-mass chain whose modes are known exactly (the eigenproblem of its M, C, K: definitions,
not output of the code under test). Each record goes through the same endpoints as an upload and must give back what the
learning path teaches:
  * shaker: the three natural frequencies within 0.2 %, damping within 10 %, coherence near 1 at the peaks and lower at an
    antiresonance, H1 and H2 within 1 dB of the exact accelerance at the peaks (Hann window on 0.25 Hz lines
    flattens the narrowest peak by about 0.5 dB);
  * shaker_noisy: H1 at least 1 dB below the exact peak (bias of input noise) at every mode, H2 within 1 dB of it;
  * hammer: impact averaging finds the three modes with damping within 10 % (the exponential window is compensated);
  * all three: the MDOF analysis suggests three poles and the fitted shapes have MAC > 0.99 with the exact ones.
UFF (#170): the time records as UFF 58 give back the same samples at exactly 1024 Hz with the nodes of the bar, and the shaker test
read from its UFF gives the same analysis; the FRF set (UFF 58, function type 4) loads as three FRFs paired by node and leads the
MDOF analysis to the three exact modes.
"""
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_exfrf_")
sys.path.insert(0, os.getcwd())

import numpy as np
from fastapi.testclient import TestClient

import main
from processing import modal as md
from processing.modal import receptance
from utils import example_frf as ex

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if str(detail) != "" else ""))
    if not ok:
        FAILS.append(name)


cl = TestClient(main.app)
ref = ex.modes()
fn = np.array(ref["freq_hz"]); zn = np.array(ref["damping_pct"]) / 100
M, C, K = ex.system()
exact_db = 20 * np.log10(np.abs((2 * np.pi * fn) ** 2 * receptance(M, C, K, fn)[0, 0, :]))

r = cl.get("/api/example-frf", headers={"Accept-Language": "pt-BR"})
cat = r.json()
check("catalogue: four examples with titles", r.status_code == 200 and [e["id"] for e in cat["examples"]] == ["shaker", "shaker_noisy", "hammer", "frf_set"]
      and all(e["title"] and e["about"] for e in cat["examples"]))
check("catalogue: time records as CSV and UFF, the FRF set as UFF only",
      all(e["formats"] == ["csv", "uff"] and e["file_name"].endswith(".csv") for e in cat["examples"][:3])
      and cat["examples"][3]["formats"] == ["uff"] and cat["examples"][3]["file_name"] == "pysqa_frf_frf_set.uff")
check("catalogue: exact modes 3, increasing", len(cat["modes"]["freq_hz"]) == 3 and np.all(np.diff(cat["modes"]["freq_hz"]) > 0))
en = cl.get("/api/example-frf", headers={"Accept-Language": "en"}).json()
check("catalogue in English", en["examples"][0]["title"] != cat["examples"][0]["title"] and en["columns"][0].startswith("Force"))
check("unknown id is 404", cl.get("/api/example-frf/nope.csv").status_code == 404)
check("bad id is refused", cl.get("/api/example-frf/Bad-Id.csv").status_code == 422)
r = cl.get("/api/example-frf/shaker.csv", headers={"Accept-Language": "pt-BR"})
head = r.content[:200].decode("utf-8")
check("CSV: time column and named channels", r.status_code == 200 and head.startswith("t (s);Força (N);Acel. 1"), head[:60])
check("CSV under 2.5 MB", len(r.content) < 2.5e6, len(r.content))
check("the FRF set has no CSV (404)", cl.get("/api/example-frf/frf_set.csv").status_code == 404)
r = cl.get("/api/example-frf/hammer.uff")
check("UFF: served as a download", r.status_code == 200 and 'filename="pysqa_frf_hammer.uff"' in r.headers.get("content-disposition", ""),
      r.headers.get("content-disposition"))
check("UFF of the shaker under 4 MB", len(ex.uff_bytes("shaker")) < 4e6, len(ex.uff_bytes("shaker")))
from services import frf_service as _fs   # noqa: E402
for eid in ("shaker", "hammer"):
    chs = _fs.read_uff("u", ex.file_name(eid, "uff"), ex.uff_bytes(eid))
    d = ex.record(eid)
    err = max(float(np.max(np.abs(chs[k].data - d[:, k])) / np.max(np.abs(d[:, k]))) for k in range(4)) if len(chs) == 4 else 1.0
    check(f"UFF {eid}: four time records equal to the simulation, 1024 Hz exactly", len(chs) == 4 and err < 1e-9
          and all(c.fs == ex.FS for c in chs), (len(chs), err, [c.fs for c in chs]))
    check(f"UFF {eid}: nodes 1, 1, 2, 3 in +Z and units N, m/s2", [c.node for c in chs] == ["1:3", "1:3", "2:3", "3:3"]
          and [c.unit for c in chs] == ["N", "m/s2", "m/s2", "m/s2"], ([c.node for c in chs], [c.unit for c in chs]))


def run(eid, fmt="csv"):
    sid = "exfrf" + eid.replace("_", "") + fmt + "01"
    raw = ex.csv_bytes(eid) if fmt == "csv" else ex.uff_bytes(eid)
    up = cl.post(f"/api/frf/{sid}/load", files=[("files", (ex.file_name(eid, fmt), raw, "application/octet-stream"))], data={"file_ids": ["e"]})
    ch = up.json()["channels"]
    eid = eid if fmt == "csv" else f"{eid} (UFF)"
    check(f"{eid}: loads as four time channels", up.status_code == 200 and len(ch) == 4 and all(c["kind"] == "time" for c in ch)
          and abs(ch[0]["fs"] - ex.FS) < 1e-6, (up.status_code, len(ch)))
    ids = [c["id"] for c in ch]
    avg = "impact" if eid.startswith("hammer") else "welch"
    base = dict(excitations=ids[:1], responses=ids[1:], averaging=avg, nperseg=4096, response_type="acceleration",
                show_as="acceleration", fmin=10, fmax=250)
    out = {}
    for est in ("H1", "H2"):
        js = cl.post(f"/api/frf/{sid}/compute", json=dict(base, estimator=est, modes={"enabled": True, "prominence_db": 6, "max_modes": 12, "method": "both"})).json()
        f = np.array(js["freqs"]); r0 = js["responses"][0]
        out[est] = dict(f=f, mag=np.array(r0["mag_db"]), coh=np.array(r0["coherence"]) if r0.get("coherence") else None, modes=js.get("modes", []))
    pk = lambda est: np.array([out[est]["mag"][np.argmin(abs(out[est]["f"] - x))] for x in fn])
    found = out["H2"]["modes"]
    fs_ = np.array([m["fn_hz"] for m in found]); zs = np.array([m["zeta"] or 0 for m in found])
    if eid != "shaker_noisy":
        ok = len(found) == 3
        check(f"{eid}: peak picking finds the three modes", ok, np.round(fs_, 2))
        if ok:
            check(f"{eid}: natural frequencies within 0.2 %", np.max(abs(fs_ / fn - 1)) < 0.002, np.round(fs_, 2))
            check(f"{eid}: damping within 10 %", np.max(abs(zs / zn - 1)) < 0.10, np.round(zs * 100, 2))
    if eid == "shaker":
        coh = out["H1"]["coh"]; f = out["H1"]["f"]
        cpk = np.array([coh[np.argmin(abs(f - x))] for x in fn])
        anti = np.min(coh[(f > 20) & (f < 200)])
        check("shaker: coherence > 0.95 at the peaks and < 0.8 at an antiresonance", cpk.min() > 0.95 and anti < 0.8, (cpk.round(3), round(anti, 3)))
        check("shaker: H1 and H2 within 1 dB of the exact peaks", max(abs(pk("H1") - exact_db).max(), abs(pk("H2") - exact_db).max()) < 1.0,
              (pk("H1").round(2), pk("H2").round(2), exact_db.round(2)))
    if eid == "shaker_noisy":
        check("noisy force: H1 at least 1 dB low at every peak", np.all(exact_db - pk("H1") > 1.0), (exact_db - pk("H1")).round(2))
        check("noisy force: H2 within 1 dB of the exact peaks", np.all(abs(pk("H2") - exact_db) < 1.0), (pk("H2") - exact_db).round(2))
    js = cl.post(f"/api/frf/{sid}/modal", json=dict(base, modal={"max_order": 30})).json()
    sug = sorted(js.get("suggested", []), key=lambda s: s["fn_hz"])
    check(f"{eid}: MDOF suggests three poles", len(sug) == 3, [round(s["fn_hz"], 2) for s in sug])
    if len(sug) == 3:
        jf = cl.post(f"/api/frf/{sid}/modal/fit", json=dict(base, modal={"max_order": 30, "poles": [{"lambda_re": s["lambda_re"], "lambda_im": s["lambda_im"]} for s in sug]})).json()
        psi = np.array([np.array(m["shape_re"]) + 1j * np.array(m["shape_im"]) for m in jf["modes"]]).T
        macs = np.diag(md.mac(psi, np.array(ref["shapes"]).T.astype(complex)))
        check(f"{eid}: fitted shapes MAC > 0.99 with the exact ones", macs.min() > 0.99, macs.round(4))


for eid in ("shaker", "shaker_noisy", "hammer"):
    run(eid)
run("shaker", "uff")

# The FRF set: three FRFs (UFF 58, type 4) paired by their nodes, analysed with no excitation channel
sid = "exfrffrfset01"
up = cl.post(f"/api/frf/{sid}/load", files=[("files", ("pysqa_frf_frf_set.uff", ex.uff_bytes("frf_set"), "application/octet-stream"))],
             data={"file_ids": ["s"]})
ch = up.json().get("channels", [])
check("FRF set: loads as three FRFs", up.status_code == 200 and len(ch) == 3 and all(c["kind"] == "frf" for c in ch), (up.status_code, len(ch)))
base = dict(excitations=[], responses=[c["id"] for c in ch], response_type="acceleration", show_as="acceleration", fmin=10, fmax=250)
js = cl.post(f"/api/frf/{sid}/compute", json=dict(base, modes={"enabled": True, "prominence_db": 6, "max_modes": 12, "method": "both"})).json()
f = np.array(js.get("freqs", [])); m0 = np.array(js["responses"][0]["mag_db"]) if js.get("responses") else np.zeros(1)
pk = np.array([m0[np.argmin(abs(f - x))] for x in fn]) if f.size else np.zeros(3)
check("FRF set: the driving point within 1 dB of the exact peaks", np.all(abs(pk - exact_db) < 1.0), (pk - exact_db).round(2))
js = cl.post(f"/api/frf/{sid}/modal", json=dict(base, modal={"max_order": 30})).json()
sug = sorted(js.get("suggested", []), key=lambda s: s["fn_hz"])
check("FRF set: MDOF suggests three poles", len(sug) == 3, [round(s["fn_hz"], 2) for s in sug])
if len(sug) == 3:
    check("FRF set: natural frequencies within 0.2 %", np.max(abs(np.array([s["fn_hz"] for s in sug]) / fn - 1)) < 0.002)
    jf = cl.post(f"/api/frf/{sid}/modal/fit", json=dict(base, modal={"max_order": 30, "poles": [{"lambda_re": s["lambda_re"], "lambda_im": s["lambda_im"]} for s in sug]})).json()
    psi = np.array([np.array(m["shape_re"]) + 1j * np.array(m["shape_im"]) for m in jf["modes"]]).T
    macs = np.diag(md.mac(psi, np.array(ref["shapes"]).T.astype(complex)))
    check("FRF set: fitted shapes MAC > 0.99 with the exact ones", macs.min() > 0.99, macs.round(4))

print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
