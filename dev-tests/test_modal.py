"""System Analysis, MDOF modal analysis (#50): pLSCF stabilization, LSFD mode shapes, MAC, multi-reference FRFs and
the UFF export, against mass-spring chains whose modes are known exactly (processing.modal.exact_modes: the undamped
eigenproblem; no estimation).

Run from the backend folder:  python ../dev-tests/test_modal.py
No server: the module is called directly and the router through TestClient.
"""
import io
import os
import sys
import tempfile

import numpy as np

sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, os.getcwd())
from processing import modal as md   # noqa: E402
from utils.lang import set_lang   # noqa: E402
set_lang("en")

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (f" -> {detail}" if not (isinstance(detail, str) and detail == "") else ""))
    if not ok:
        FAILS.append(name)


def noisy(H, level, seed=1):
    rng = np.random.default_rng(seed)
    return H * (1 + level * (rng.standard_normal(H.shape) + 1j * rng.standard_normal(H.shape)))


def compare(tag, fn, z, phi, sug, f, H, tol_f=0.002, tol_z=0.05, min_mac=0.999):
    got = sorted(sug, key=lambda s: s["fn_hz"])
    check(f"{tag}: {len(fn)} poles suggested", len(got) == len(fn), [round(s["fn_hz"], 3) for s in got])
    if len(got) != len(fn):
        return None
    lam = [s["lambda_re"] + 1j * s["lambda_im"] for s in got]
    mm = md.modal_model(f, H, lam)
    ef = np.max(np.abs(mm["fn_hz"] / fn - 1))
    ez = np.max(np.abs(mm["zeta"] / z - 1))
    macs = np.diag(md.mac(mm["psi"], phi.astype(complex)))
    check(f"{tag}: natural frequencies within {tol_f * 100:g} %", ef < tol_f, f"{ef * 100:.3f} %")
    check(f"{tag}: damping ratios within {tol_z * 100:g} %", ez < tol_z, f"{ez * 100:.2f} %")
    check(f"{tag}: MAC with the exact shapes > {min_mac}", macs.min() > min_mac, macs.round(5))
    check(f"{tag}: MPC of proportional damping > 0.99", mm["mpc"].min() > 0.99, mm["mpc"].round(4))
    return mm


# 1. Three degrees of freedom, analytic receptance with 1 % noise, one and two references
M, C, K = md.chain_system([1.0, 0.8, 1.2], [4e5, 3e5, 2e5], 2.0, 2e-5)
fn, z, phi = md.exact_modes(M, C, K)
f = np.linspace(5, 300, 1500)
Hfull = md.receptance(M, C, K, f)
for refs in ([0], [0, 2]):
    H = noisy(Hfull[:, refs, :], 0.01)
    st = md.stabilization(f, H, 30)
    mm = compare(f"3 DOF, {len(refs)} reference(s)", fn, z, phi, md.suggest(st["orders"]), f, H)
    if mm is not None:
        check(f"3 DOF, {len(refs)} reference(s): synthesized FRFs within 3 % (noise 1 %)", mm["fit_error"].max() < 0.03,
              mm["fit_error"].max().round(4))
        off = mm["automac"] - np.eye(3)
        check(f"3 DOF, {len(refs)} reference(s): auto-MAC off-diagonal < 0.9", off.max() < 0.9, off.max().round(3))

# codes: the stable column of a mode carries 's' at high orders
st = md.stabilization(f, noisy(Hfull[:, [0], :], 0.01), 30)
last = st["orders"][-1]
near = [c for a, c in zip(last["fn_hz"], last["code"]) if abs(a / fn[1] - 1) < 0.002]
check("stabilization: the 2nd mode is stable ('s') at order 30", near == ["s"], near)
check("stabilization: orders 1..30 listed", [o["order"] for o in st["orders"]] == list(range(1, 31)))

# 2. Two closely spaced modes (2 % apart, 1 % damping: the peaks overlap) with two references
k, kc = 4e5, 0.0202 * 4e5
M2 = np.eye(2)
K2 = np.array([[k + kc, -kc], [-kc, k + kc]])
C2 = 2.0 * M2 + 3e-5 * K2
fn2, z2, phi2 = md.exact_modes(M2, C2, K2)
f2 = np.linspace(60, 140, 1200)
H2 = noisy(md.receptance(M2, C2, K2, f2), 0.005, seed=3)
st2 = md.stabilization(f2, H2, 24)
compare("close modes (%.2f / %.2f Hz), 2 references" % tuple(fn2), fn2, z2, phi2, md.suggest(st2["orders"]), f2, H2,
        tol_f=0.002, tol_z=0.08, min_mac=0.99)

# 3. Through the server: random forces on masses 1 and 3, accelerations of all masses, Welch MIMO H1, modal fit, UFF
from fastapi.testclient import TestClient   # noqa: E402
import soundfile as sf   # noqa: E402
from main import app   # noqa: E402

FS = 1024
N = FS * 120
rng = np.random.default_rng(7)
Mt, Ct, Kt = md.chain_system([1.0, 0.8, 1.2], [4e5, 3e5, 2e5], 8.0, 4e-5)
fnt, zt, phit = md.exact_modes(Mt, Ct, Kt)
F = rng.standard_normal((2, N))
Fw = np.fft.rfft(F, axis=1)
fr = np.fft.rfftfreq(N, 1 / FS)
Hr = md.receptance(Mt, Ct, Kt, np.maximum(fr, 1e-3))          # (3, 3, Nf)
X = np.einsum("oif,if->of", Hr[:, [0, 2], :], Fw)
A = np.fft.irfft(-(2 * np.pi * fr) ** 2 * X, n=N, axis=1)
A *= 1e-3 / np.std(A)                                         # keep the WAV inside full scale
A += 1e-4 * np.std(A) * rng.standard_normal(A.shape)
Fs_ = F * 0.1
buf = io.BytesIO()
sf.write(buf, np.vstack([Fs_, A]).T, FS, subtype="FLOAT", format="WAV")
cl = TestClient(app)
sid = "modaltest01"
r = cl.post(f"/api/frf/{sid}/load", files=[("files", ("chain.wav", buf.getvalue(), "audio/wav"))], data={"file_ids": ["w"]})
check("load: five channels", r.status_code == 200 and len(r.json()["channels"]) == 5, r.status_code)
ids = [c["id"] for c in r.json()["channels"]]
body = dict(excitations=ids[:2], responses=ids[2:], nperseg=4096, overlap=50, window="hann",
            response_type="acceleration", show_as="acceleration", fmin=10, fmax=250, modal={"max_order": 30})
r = cl.post(f"/api/frf/{sid}/compute", json=body)
js = r.json()
check("compute with two inputs: six FRFs", r.status_code == 200 and len(js["responses"]) == 6, r.status_code)
if r.status_code == 200:
    coh = np.array(js["responses"][0]["coherence"])
    check("multiple coherence ~1 away from the antiresonances", np.median(coh) > 0.98, np.median(coh).round(4))
r = cl.post(f"/api/frf/{sid}/modal", json=body)
check("modal: stabilization diagram", r.status_code == 200, "" if r.status_code == 200 else r.text[:200])
if r.status_code == 200:
    js = r.json()
    check("modal: 3 x 2 matrix", js["n_outputs"] == 3 and js["n_inputs"] == 2, (js["n_outputs"], js["n_inputs"]))
    sug = sorted(js["suggested"], key=lambda s: s["fn_hz"])
    check("modal: three poles suggested", len(sug) == 3, [round(s["fn_hz"], 2) for s in sug])
    if len(sug) == 3:
        ef = max(abs(s["fn_hz"] / a - 1) for s, a in zip(sug, fnt))
        ez = max(abs(s["zeta"] / b - 1) for s, b in zip(sug, zt))
        check("modal (Welch): natural frequencies within 0.3 %", ef < 0.003, f"{ef * 100:.3f} %")
        check("modal (Welch): damping ratios within 15 %", ez < 0.15, f"{ez * 100:.1f} %")
        fit = dict(body, modal={"max_order": 30, "poles": [{"lambda_re": s["lambda_re"], "lambda_im": s["lambda_im"]} for s in sug]})
        r = cl.post(f"/api/frf/{sid}/modal/fit", json=fit)
        check("modal fit", r.status_code == 200, "" if r.status_code == 200 else r.text[:200])
        if r.status_code == 200:
            jf = r.json()
            psi = np.array([np.array(m["shape_re"]) + 1j * np.array(m["shape_im"]) for m in jf["modes"]]).T
            macs = np.diag(md.mac(psi, phit.astype(complex)))
            check("modal fit (Welch): MAC with the exact shapes > 0.995", macs.min() > 0.995, macs.round(4))
            check("modal fit: six curves with synthesis", len(jf["curves"]) == 6 and len(jf["curves"][0]["synth_db"]) == len(jf["freqs"]))
            check("modal fit: auto-MAC 3 x 3", np.array(jf["automac"]).shape == (3, 3))
        r = cl.post(f"/api/frf/{sid}/export/uff", json=fit)
        check("UFF export", r.status_code == 200, r.text[:200] if r.status_code != 200 else "")
        if r.status_code == 200:
            import pyuff
            tmp = os.path.join(tempfile.mkdtemp(), "m.uff")
            open(tmp, "wb").write(r.content)
            sets = pyuff.UFF(tmp).read_sets()
            sets = sets if isinstance(sets, list) else [sets]
            t58 = [s for s in sets if s["type"] == 58]
            t55 = [s for s in sets if s["type"] == 55]
            check("UFF: six FRFs (dataset 58) and three modes (dataset 55)", len(t58) == 6 and len(t55) == 3, (len(t58), len(t55)))
            if t55:
                fe = [abs(complex(s["eig"])) / (2 * np.pi) for s in t55]
                check("UFF: dataset 55 eigenvalues match the poles", max(abs(a / s["fn_hz"] - 1) for a, s in zip(fe, sug)) < 1e-4,
                      np.round(fe, 3))
                shp = np.array([[s["r3"][k] for k in range(3)] for s in t55]).T
                macu = np.diag(md.mac(shp, phit.astype(complex)))
                check("UFF: shapes in dataset 55 (MAC > 0.995)", macu.min() > 0.995, macu.round(4))
            # the exported FRFs are read back by the System Analysis reader with their nodes and references
            from services import frf_service as frf
            chs = [c for c in frf.read_any("u", "m.uff", open(tmp, "rb").read()) if c.kind == "frf"]
            check("UFF read back: six FRFs with node and reference", len(chs) == 6 and all(c.node and c.ref for c in chs),
                  [(c.node, c.ref) for c in chs][:3])
            # and the same file, loaded again, makes the same 3 x 2 matrix and the same poles (measured FRFs, no time data)
            r2 = cl.post(f"/api/frf/{sid}u/load", files=[("files", ("m.uff", r.content, "application/octet-stream"))])
            uids = [c["id"] for c in r2.json()["channels"] if c["kind"] == "frf"]
            r2 = cl.post(f"/api/frf/{sid}u/modal", json=dict(responses=uids, response_type="acceleration",
                                                               show_as="acceleration", fmin=10, fmax=250, modal={"max_order": 30}))
            ok = r2.status_code == 200
            j2 = r2.json() if ok else {}
            s2 = sorted(j2.get("suggested", []), key=lambda s: s["fn_hz"])
            check("UFF loaded again: 3 x 2 matrix from nodes and references", ok and (j2["n_outputs"], j2["n_inputs"]) == (3, 2),
                  (j2.get("n_outputs"), j2.get("n_inputs")) if ok else r2.text[:200])
            check("UFF loaded again: the same three poles (0.05 %)", len(s2) == 3 and
                  max(abs(a["fn_hz"] / b["fn_hz"] - 1) for a, b in zip(s2, sug)) < 5e-4, [round(s["fn_hz"], 3) for s in s2])

    # errors that say what to do
    r = cl.post(f"/api/frf/{sid}/modal/fit", json=body)
    check("fit with no poles: 400", r.status_code == 400, r.status_code)
    r = cl.post(f"/api/frf/{sid}/compute", json=dict(body, averaging="impact"))
    check("impact averaging with two inputs: 400", r.status_code == 400 and "entrada" in r.json()["detail"], r.text[:120])
    r = cl.post(f"/api/frf/{sid}/compute", json=dict(body, estimator="H2"))
    check("H2 with two inputs falls back to H1 with a warning", r.status_code == 200 and any("H1" in w for w in r.json()["warnings"]))
    r = cl.post(f"/api/frf/{sid}/modal", json=dict(body, modal={"max_order": 500}))
    check("model order capped", r.status_code == 200 and r.json()["max_order"] == 80, r.json().get("max_order"))

print("FAILS:", len(FAILS), FAILS)
sys.exit(1 if FAILS else 0)
