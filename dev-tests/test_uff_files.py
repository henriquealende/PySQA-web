"""The UFF reader of System Analysis on files written by real software (#172): the test files of pyuff (MIT), downloaded by
external_files.py from a pinned commit with SHA-256 checks (never committed).

Run from the backend folder:  python ../dev-tests/test_uff_files.py      (no server; the first run needs the network)

What is checked does not come from the reader itself:
  * BK_4_channels.uff (B&K LAN-XI 3053, 25.6 kHz bandwidth, so 2.56 x 25.6 kHz = 65 536 samples/s): four time records in V at
    exactly 65 536 Hz (the header's 6-digit time step reads 65 535.7 Hz);
  * the same microphone record as ASCII (dataset 58) and binary (58b): the same samples, rate and unit;
  * a binary file whose byte count is wrong and pyuff's corrected copy: the same four records;
  * a binary record of 8-byte values (100 Hz, g);
  * dataset58_all_cases.uff (one FRF written with every ordinate type and spacing): each well-formed set gives the same values
    on the same lines, real ones as complex with zero imaginary part; a set with its lines out of order keeps each value with
    its own line;
  * units written in Latin-1 (m/s²) are read as written;
  * a PSD (function type 9) is not read as an FRF: refused with a message that names it;
  * the files load through POST /api/frf/{session}/load like an upload.
"""
import os
import sys
import tempfile
import warnings

warnings.filterwarnings("ignore")
os.environ["PYSQA_TMP_DIR"] = tempfile.mkdtemp(prefix="pysqa_uff_")
sys.path.insert(0, os.getcwd())
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__))))

import numpy as np
from fastapi.testclient import TestClient

from external_files import pyuff_file
from services import frf_service as fs
from utils.lang import set_lang

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if str(detail) != "" else ""))
    if not ok:
        FAILS.append(name)


def read(name, notes=None):
    p = pyuff_file(name)
    return fs.read_uff("t", name, p.read_bytes(), notes)


set_lang("en")

# B&K LAN-XI
bk = read("BK_4_channels.uff")
check("LAN-XI: four time records", len(bk) == 4 and all(c.kind == "time" for c in bk), [c.kind for c in bk])
check("LAN-XI: 65 536 samples/s exactly", all(c.fs == 65536.0 for c in bk), [c.fs for c in bk])
check("LAN-XI: unit V, names from the header", all(c.unit == "V" for c in bk) and "LAN-XI" in bk[0].name and bk[0].name.endswith("Input 1"),
      (bk[0].unit, bk[0].name))
check("LAN-XI: records of the same length", len({c.n for c in bk}) == 1, [c.n for c in bk])

# ASCII and binary of the same record
a = read("Sample_UFF58_ascii.uff")
b = read("Sample_UFF58b_bin.uff")
ok = len(a) == 1 and len(b) == 1 and a[0].n == b[0].n
err = float(np.max(np.abs(a[0].data - b[0].data)) / np.max(np.abs(b[0].data))) if ok else 1.0
check("ASCII and binary: the same samples (within the ASCII digits)", ok and err < 1e-5, err)
check("ASCII and binary: 65 536 Hz and Pa", ok and a[0].fs == b[0].fs == 65536.0 and a[0].unit == b[0].unit == "Pa",
      (a[0].fs, b[0].fs, a[0].unit) if ok else None)

# Wrong byte count and the corrected copy
m1 = read("MPSTD#Set001_2024_10_08_10_27_07.uff")
m2 = read("MPSTD#Set001_2024_10_08_10_27_07_fixed_test.uff")
same = len(m1) == len(m2) == 4 and all(x.n == y.n and np.array_equal(x.data, y.data) and x.fs == y.fs for x, y in zip(m1, m2))
check("wrong byte count: the same four records as the corrected file", same, [(c.n, c.fs) for c in m1])
check("wrong byte count: 3200 Hz, m/s2, nodes kept", len(m1) == 4 and all(c.fs == 3200.0 and c.unit == "m/s2" for c in m1)
      and m1[0].node == "1:3", [(c.fs, c.unit, c.node) for c in m1])

# 8-byte binary values
b8 = read("binary8byte.uff")
check("8-byte binary: one record at 100 Hz in g, read in m/s² (#241)", len(b8) == 1 and b8[0].fs == 100.0 and b8[0].unit == "m/s²" and b8[0].n == 250,
      [(c.fs, c.unit, c.n) for c in b8])

# One FRF in every form
import pyuff  # noqa: E402   (installed library, reading the downloaded file as data)
sets = pyuff.UFF(str(pyuff_file("dataset58_all_cases.uff"))).read_sets()
ac = read("dataset58_all_cases.uff")
ref_vals = np.array([0, -1.25, 2.5, 0, 0], complex)
good = [s for s in sets if np.asarray(s["data"]).size == 5 and np.all(np.diff(np.asarray(s["x"], float)) > 0)]
check("all cases: one FRF per well-formed set, plus the set with lines out of order", len(ac) == len(good) + 1, (len(ac), len(good)))
same_lines = True
for s, c in zip(good, ac):
    want = np.asarray(s["data"]).astype(complex)
    same_lines &= bool(np.allclose(c.data, want) and np.allclose(c.freqs, np.asarray(s["x"], float)) and c.kind == "frf")
check("all cases: every form gives its values on its lines", same_lines)
real_ok = all(np.all(c.data.imag == 0) for s, c in zip(good, ac) if not np.iscomplexobj(np.asarray(s["data"])))
check("all cases: real FRFs become complex with zero imaginary part", real_ok)
odd = [s for s in sets if np.asarray(s["data"]).size >= 4 and not np.all(np.diff(np.asarray(s["x"], float)) > 0)]
if odd:
    s = odd[0]
    x = np.asarray(s["x"], float)
    y = np.asarray(s["data"]).astype(complex)
    c = ac[-1]
    pairs_ok = all(np.any(np.isclose(x, f) & np.isclose(y, v)) for f, v in zip(c.freqs, c.data))
    check("lines out of order: each value stays with its own line, increasing", pairs_ok and np.all(np.diff(c.freqs) > 0),
          list(zip(c.freqs.round(3), c.data.round(3))))

# Latin-1 units
na = read("non_ascii_header.uff")
check("Latin-1 unit read as written", len(na) == 1 and na[0].unit == "(1/N)*(m/s²)", na[0].unit if na else None)

# A PSD is not an FRF
try:
    read("sample_dataset58_psd.uff")
    check("PSD refused", False, "it was read")
except fs.FrfError as exc:
    check("PSD refused, with a message that names it", "PSD" in str(exc) and "type 9" in str(exc), str(exc))

# Upload through the API
import main  # noqa: E402

cl = TestClient(main.app)
files = [("files", (n, pyuff_file(n).read_bytes(), "application/octet-stream")) for n in ("BK_4_channels.uff", "sample_dataset58_psd.uff")]
r = cl.post("/api/frf/uffpyuff01/load", files=files, data={"file_ids": ["bk", "psd"]}, headers={"Accept-Language": "en"})
js = r.json()
check("upload: the LAN-XI file loads as four channels, the PSD file is reported",
      r.status_code == 200 and len(js["channels"]) == 4 and len(js["errors"]) == 1 and js["errors"][0]["file"] == "sample_dataset58_psd.uff",
      (r.status_code, len(js.get("channels", [])), js.get("errors")))
check("upload: channel rate 65 536 Hz", all(abs(c["fs"] - 65536) < 1e-9 for c in js["channels"]), [c["fs"] for c in js["channels"]])

print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
