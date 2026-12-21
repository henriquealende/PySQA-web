"""System Analysis against a known truth (modal ground-truth suite): simulated test records whose modes are known exactly.

Each case is a mass-spring-damper system (any damping, proportional or not) measured as a lab would: a shaker driven by random
noise (Welch averaging) or an impact hammer (impact averaging), sensor noise, sometimes a fault of the test itself (a double hit,
an overloaded accelerometer, a noisy load cell). The records go through the API like an uploaded CSV, and the results are compared
with the exact modes of the system: the poles of its state-space matrix (natural frequency |lambda| / 2 pi, damping -Re lambda /
|lambda|) and the complex mode shapes (its eigenvectors), computed here and not by the code under test.

Two analyses per case, the way the page offers them:
* peak picking (POST /compute with modes): one value per peak, half-power and single-mode fit;
* MDOF (POST /modal, the suggested poles, then POST /modal/fit): pLSCF, LSFD, shapes, MPC.

What a correct tool must do: find every mode in the band with its frequency and damping inside the case's tolerance, or say why it
cannot (a warning on that mode or on the analysis); never present a peak of the noise as a mode without flagging it; and say when
the test itself is faulty. A finding of a review becomes a case here. Run from backend/. Ends with `FAILS: []`.
"""
import io
import os
import sys
import tempfile

os.environ.setdefault("PYSQA_TMP_DIR", tempfile.mkdtemp(prefix="pysqa_modal_truth_"))
sys.path.insert(0, os.getcwd())

import numpy as np
from fastapi.testclient import TestClient

from main import app

client = TestClient(app)
SESS = "9b" + "0" * 30
fails = []
TALLY = {"modes right": 0, "modes missed": 0, "wrong and not flagged": 0, "flagged": 0, "noise peaks shown as modes": 0}


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  -> {detail}"))
    if not ok:
        fails.append(name)


# ── Exact truth from the system matrices (independent of processing/modal.py)

def chain(masses, springs, extra_c=None, alpha=0.0, beta=0.0, ground=None):
    """A chain of masses: springs[0] to the ground, springs[k] between k-1 and k; `ground` adds springs from a mass to the
    ground {k: s}; damping alpha M + beta K plus dashpots `extra_c` {(i, j): c} (j = None: to the ground)."""
    n = len(masses)
    M = np.diag(np.asarray(masses, float))
    K = np.zeros((n, n))
    for k, s in enumerate(springs):
        if k == 0:
            K[0, 0] += s
        else:
            K[k - 1, k - 1] += s; K[k, k] += s; K[k - 1, k] -= s; K[k, k - 1] -= s
    for k, s in (ground or {}).items():
        K[k, k] += s
    C = alpha * M + beta * K
    for (i, j), c in (extra_c or {}).items():
        C[i, i] += c
        if j is not None:
            C[j, j] += c; C[i, j] -= c; C[j, i] -= c
    return M, C, K


def truth(M, C, K):
    """Natural frequencies (Hz), damping ratios and complex shapes (columns, largest component 1) from the state-space poles."""
    n = len(M)
    Mi = np.linalg.inv(M)
    A = np.block([[np.zeros((n, n)), np.eye(n)], [-Mi @ K, -Mi @ C]])
    lam, V = np.linalg.eig(A)
    up = lam.imag > 0
    lam, V = lam[up], V[:n, up]
    o = np.argsort(lam.imag)
    lam, V = lam[o], V[:, o]
    V = V / V[np.argmax(np.abs(V), axis=0), np.arange(V.shape[1])]
    return np.abs(lam) / (2 * np.pi), -lam.real / np.abs(lam), V


def mac(a, b):
    a, b = np.asarray(a, complex), np.asarray(b, complex)
    return float(abs(np.vdot(a, b)) ** 2 / (np.vdot(a, a).real * np.vdot(b, b).real))


def mpc(v):
    """Modal phase collinearity of a complex shape (1 = real mode)."""
    v = np.asarray(v, complex)
    sxx, syy, sxy = np.dot(v.real, v.real), np.dot(v.imag, v.imag), np.dot(v.real, v.imag)
    return float(((sxx - syy) ** 2 + 4 * sxy ** 2) / (sxx + syy) ** 2)


def accelerance(M, C, K, f, dof_in):
    w = 2 * np.pi * np.maximum(f, 1e-9)
    H = np.stack([np.linalg.solve(K - wk ** 2 * M + 1j * wk * C, np.eye(len(M))[:, dof_in]) for wk in w], axis=1)
    A = -(w ** 2) * H
    A[:, f == 0] = 0
    return A                                           # (n, Nf)


# ── Test records

FS = 1024.0


def shaker(M, C, K, dur, seed, inputs=(0,), noise=0.01, force_noise=0.0, clip_ch=None, clip_at=None):
    """Columns: one force per input (N), then the accelerations of every mass (m/s^2). Independent white noise per input."""
    rng = np.random.default_rng(seed)
    lead = 6.0
    n = int((dur + lead) * FS)
    nfft = n + int(8 * FS)
    f = np.fft.rfftfreq(nfft, 1 / FS)
    forces, acc = [], 0
    for dof in inputs:
        F = np.fft.rfft(rng.standard_normal(n) * 10.0, nfft)
        forces.append(np.fft.irfft(F, nfft)[:n])
        acc = acc + accelerance(M, C, K, f, dof) * F[None, :]
    acc = np.fft.irfft(acc, nfft, axis=1)[:, :n]
    k0 = int(lead * FS)
    out = np.column_stack([fc[k0:] for fc in forces] + [a[k0:] for a in acc])
    rms = np.sqrt(np.mean(out ** 2, axis=0))
    out = out + rng.standard_normal(out.shape) * rms * noise
    for i in range(len(inputs)):
        out[:, i] += rng.standard_normal(len(out)) * rms[i] * force_noise
    if clip_ch is not None:
        c = len(inputs) + clip_ch
        lim = clip_at * np.max(np.abs(out[:, c]))
        out[:, c] = np.clip(out[:, c], -lim, lim)
    return out


def hammer(M, C, K, hits, spacing, seed, double=None):
    """Columns: force (N), accelerations. 2 ms half-sine hits; `double` = (hit index, delay s): that hit bounces once."""
    rng = np.random.default_rng(seed)
    n = int(hits * spacing * FS)
    force = np.zeros(n)
    width = 4
    pulse = np.sin(np.pi * np.arange(width + 1) / width)
    for h in range(hits):
        k = int((h * spacing + 0.5) * FS)
        force[k:k + width + 1] += pulse * (150.0 + 15.0 * (h % 3))
        if double and double[0] == h:
            k2 = k + int(double[1] * FS)
            force[k2:k2 + width + 1] += pulse * 90.0
    nfft = n + int(8 * FS)
    f = np.fft.rfftfreq(nfft, 1 / FS)
    acc = np.fft.irfft(accelerance(M, C, K, f, 0) * np.fft.rfft(force, nfft)[None, :], nfft, axis=1)[:, :n]
    out = np.column_stack([force, acc.T])
    return out + rng.standard_normal(out.shape) * np.max(np.abs(out), axis=0) * 2e-4


def upload(name, data, n_in):
    t = np.arange(len(data)) / FS
    heads = ["t (s)"] + [f"F{i + 1} (N)" for i in range(n_in)] + [f"A{k + 1} (m/s²)" for k in range(data.shape[1] - n_in)]
    buf = io.StringIO()
    buf.write(";".join(heads) + "\n")
    np.savetxt(buf, np.column_stack([t, data]), delimiter=";", fmt="%.7g")
    r = client.post(f"/api/frf/{SESS}/load", files={"files": (name + ".csv", buf.getvalue().encode(), "text/csv")},
                    data={"file_ids": name})
    assert r.status_code == 200, r.text[:300]
    ids = [c["id"] for c in r.json()["channels"]]
    return ids[:n_in], ids[n_in:]


# ── Cases: (name, system, record maker, request, band, tolerances, expectations)
S3 = dict(masses=(1.2, 0.9, 0.6), springs=(4.0e5, 2.5e5, 1.5e5))
CASES = [
    {"name": "shaker_clean", "sys": chain(**S3, alpha=6.0, beta=4e-5), "rec": lambda s: shaker(*s, 60, 1),
     "req": {"averaging": "welch", "nperseg": 4096}, "tol_f": 0.005, "tol_z": 0.20, "tol_f_md": 0.003, "tol_z_md": 0.10, "mac": 0.99},
    # two modes 2 % apart (two equal masses on equal springs, weakly coupled)
    {"name": "close_modes", "sys": chain((1.0, 1.0), (4.0e4, 808.0), ground={1: 4.0e4}, alpha=1.0, beta=0.0),
     "rec": lambda s: shaker(*s, 120, 2), "req": {"averaging": "welch", "nperseg": 8192},
     "tol_f": 0.005, "tol_z": 0.30, "tol_f_md": 0.003, "tol_z_md": 0.15, "mac": 0.98},
    # the same with two shakers (multiple references separate close modes)
    {"name": "close_modes_2refs", "sys": chain((1.0, 1.0), (4.0e4, 808.0), ground={1: 4.0e4}, alpha=1.0, beta=0.0),
     "rec": lambda s: shaker(*s, 120, 3, inputs=(0, 1)), "inputs": 2, "req": {"averaging": "welch", "nperseg": 8192},
     "tol_f_md": 0.003, "tol_z_md": 0.15, "mac": 0.98, "sdof": False},
    # 0.2 % damping read with 1 Hz lines: the peaks are a few lines wide
    {"name": "light_damping_coarse", "sys": chain(**S3, alpha=0.4, beta=2.5e-6), "rec": lambda s: shaker(*s, 60, 4),
     "req": {"averaging": "welch", "nperseg": 1024}, "tol_f": 0.01, "tol_z": 0.30, "tol_f_md": 0.01, "tol_z_md": 0.30, "mac": 0.98},
    {"name": "heavy_damping", "sys": chain(**S3, alpha=20.0, beta=1.0e-4), "rec": lambda s: shaker(*s, 60, 5),
     "req": {"averaging": "welch", "nperseg": 4096}, "tol_f": 0.02, "tol_z": 0.25, "tol_f_md": 0.01, "tol_z_md": 0.15, "mac": 0.98},
    # a dashpot from mass 3 to the ground: complex modes (non-proportional damping)
    {"name": "nonproportional", "sys": chain(**S3, alpha=2.0, beta=1e-5, extra_c={(2, None): 25.0}), "rec": lambda s: shaker(*s, 60, 6),
     "req": {"averaging": "welch", "nperseg": 4096}, "tol_f": 0.01, "tol_z": 0.25, "tol_f_md": 0.005, "tol_z_md": 0.15, "mac": 0.98,
     "complex": True},
    # a noisy load cell: H1 reads the peaks low, H2 does not
    {"name": "noisy_force_H2", "sys": chain(**S3, alpha=6.0, beta=4e-5), "rec": lambda s: shaker(*s, 60, 7, force_noise=0.5),
     "req": {"averaging": "welch", "nperseg": 4096, "estimator": "H2"}, "tol_f": 0.005, "tol_z": 0.25, "tol_f_md": 0.005,
     "tol_z_md": 0.20, "mac": 0.98, "peak_db": 1.5},
    {"name": "hammer_exp_window", "sys": chain(**S3, alpha=2.0, beta=1.5e-5), "rec": lambda s: hammer(*s, 5, 5.0, 8),
     "req": {"averaging": "impact", "nperseg": 4096}, "tol_f": 0.005, "tol_z": 0.25, "tol_f_md": 0.003, "tol_z_md": 0.15, "mac": 0.98},
    # a band that leaves the third mode out: residual terms must absorb it
    {"name": "out_of_band_mode", "sys": chain(**S3, alpha=6.0, beta=4e-5), "rec": lambda s: shaker(*s, 60, 9),
     "req": {"averaging": "welch", "nperseg": 4096, "fmin": 5.0, "fmax": "between_2_3"}, "tol_f": 0.005, "tol_z": 0.20,
     "tol_f_md": 0.003, "tol_z_md": 0.10, "mac": 0.99, "synth_like": "shaker_clean"},
    # 10 % sensor noise and a low prominence: noise peaks show up, and must be flagged
    {"name": "noise_floor_peaks", "sys": chain(**S3, alpha=6.0, beta=4e-5), "rec": lambda s: shaker(*s, 30, 10, noise=0.10),
     "req": {"averaging": "welch", "nperseg": 4096, "modes": {"prominence_db": 2.0, "max_modes": 12}}, "tol_f": 0.01, "tol_z": 0.30,
     "tol_f_md": 0.005, "tol_z_md": 0.20, "mac": 0.98},
]
# Faults of the test itself: the analysis must say so (a warning naming it)
FAULTS = [
    {"name": "hammer_double_hit", "sys": chain(**S3, alpha=2.0, beta=1.5e-5), "rec": lambda s: hammer(*s, 5, 5.0, 11, double=(2, 0.012)),
     "req": {"averaging": "impact", "nperseg": 4096}, "words": ("dupl", "double", "rebote", "bounce")},
    {"name": "overloaded_accelerometer", "sys": chain(**S3, alpha=6.0, beta=4e-5), "rec": lambda s: shaker(*s, 60, 12, clip_ch=2, clip_at=0.5),
     "req": {"averaging": "welch", "nperseg": 4096}, "words": ("satur", "clip", "sobrecarga", "overload")},
]


def body(force_ids, resp_ids, req, fmax):
    b = {"excitation": force_ids[0] if len(force_ids) == 1 else None, "excitations": force_ids if len(force_ids) > 1 else [],
         "responses": resp_ids, "estimator": req.get("estimator", "H1"), "averaging": req["averaging"], "nperseg": req["nperseg"],
         "response_type": "acceleration", "show_as": "acceleration", "fmin": req.get("fmin", 2.0), "fmax": fmax}
    return b


def match(fn_true, found):
    """The estimate nearest each true frequency (within 3 %), or None."""
    out = []
    for f0 in fn_true:
        best = min(found, key=lambda m: abs(m["fn_hz"] - f0), default=None)
        out.append(best if best is not None and abs(best["fn_hz"] / f0 - 1) < 0.03 else None)
    return out


SYNTH = {}
for case in CASES:
    name = case["name"]
    M, C, K = case["sys"]
    fn, zt, V = truth(M, C, K)
    data = case["rec"]((M, C, K))
    n_in = case.get("inputs", 1)
    fids, rids = upload(name, data, n_in)
    req = case["req"]
    fmax = float((fn[1] + fn[2]) / 2) if req.get("fmax") == "between_2_3" else float(min(fn[-1] * 1.6, FS / 2.2))
    band = [k for k in range(len(fn)) if req.get("fmin", 2.0) < fn[k] < fmax]
    fnb, ztb = fn[band], zt[band]
    print(f"-- {name}: exact modes " + ", ".join(f"{a:.2f} Hz / {b * 100:.2f} %" for a, b in zip(fnb, ztb)))
    b = body(fids, rids, req, fmax)

    # ── Peak picking (one input only, as the page offers it)
    if case.get("sdof", True):
        mp = {"enabled": True, "prominence_db": 6.0, "max_modes": 12, "method": "both", **req.get("modes", {})}
        r = client.post(f"/api/frf/{SESS}/compute", json={**b, "modes": mp})
        check(f"{name}: peak picking runs", r.status_code == 200, r.text[:200])
        if r.status_code == 200:
            js = r.json()
            got = js.get("modes", [])
            for k, m in zip(range(len(fnb)), match(fnb, got)):
                if m is None:
                    TALLY["modes missed"] += 1
                    check(f"{name}: peak picking finds the mode at {fnb[k]:.2f} Hz", False, [x["fn_hz"] for x in got])
                    continue
                ef, ez = abs(m["fn_hz"] / fnb[k] - 1), (abs(m["zeta"] / ztb[k] - 1) if m["zeta"] else 9.9)
                right = ef < case["tol_f"] and ez < case["tol_z"]
                flagged = bool(m.get("warnings")) or m.get("doubtful")
                TALLY["modes right" if right else "flagged" if flagged else "wrong and not flagged"] += 1
                check(f"{name}: peak picking {fnb[k]:.2f} Hz: frequency {ef * 100:.2f} %, damping {ez * 100:.0f} % (or a warning)",
                      right or flagged, f"zeta {m['zeta']} vs {ztb[k]:.5f}, fn {m['fn_hz']}")
            spurious = [m for m in got if all(abs(m["fn_hz"] / f0 - 1) > 0.03 for f0 in fn) and not m.get("doubtful")]
            TALLY["noise peaks shown as modes"] += len(spurious)
            check(f"{name}: peak picking flags every peak that is not a mode", not spurious, [m["fn_hz"] for m in spurious])
            if case.get("peak_db"):
                # the FRF at each resonance against the exact accelerance (dB)
                f = np.array(js["freqs"])
                for k in range(len(fnb)):
                    i = int(np.argmin(abs(f - fnb[k])))
                    ex = 20 * np.log10(abs(accelerance(M, C, K, np.array([f[i]]), 0)[0, 0]))
                    meas = js["responses"][0]["mag_db"][i]
                    check(f"{name}: {b['estimator']} at the {fnb[k]:.1f} Hz peak within {case['peak_db']} dB of the exact FRF",
                          abs(meas - ex) < case["peak_db"], f"{meas:.2f} vs {ex:.2f} dB")

    # ── MDOF: stabilization, suggested poles, fit
    r = client.post(f"/api/frf/{SESS}/modal", json={**b, "modal": {"max_order": 40}})
    check(f"{name}: stabilization runs", r.status_code == 200, r.text[:200])
    if r.status_code != 200:
        continue
    st = r.json()
    sug = st["suggested"]
    hits = match(fnb, sug)
    for k, m in enumerate(hits):
        if m is None:
            TALLY["modes missed"] += 1
            check(f"{name}: MDOF suggests the mode at {fnb[k]:.2f} Hz", False, [round(x["fn_hz"], 2) for x in sug])
    spurious = [s for s in sug if all(abs(s["fn_hz"] / f0 - 1) > 0.03 for f0 in fn)]
    TALLY["noise peaks shown as modes"] += len(spurious)
    check(f"{name}: MDOF suggests no pole that is not a mode", not spurious, [round(s["fn_hz"], 2) for s in spurious])
    poles = [m for m in hits if m is not None]
    if not poles:
        continue
    r = client.post(f"/api/frf/{SESS}/modal/fit", json={**b, "modal": {"max_order": 40, "poles": [
        {"lambda_re": m["lambda_re"], "lambda_im": m["lambda_im"]} for m in poles]}})
    check(f"{name}: modal fit runs", r.status_code == 200, r.text[:200])
    if r.status_code != 200:
        continue
    fit = r.json()
    fitted = {round(m["fn_hz"], 6): m for m in fit["modes"]}
    for k, m in enumerate(hits):
        if m is None:
            continue
        fm = min(fit["modes"], key=lambda x: abs(x["fn_hz"] - m["fn_hz"]))
        ef, ez = abs(fm["fn_hz"] / fnb[k] - 1), abs(fm["zeta"] / ztb[k] - 1)
        right = ef < case["tol_f_md"] and ez < case["tol_z_md"]
        flagged = bool(fit.get("warnings"))
        TALLY["modes right" if right else "flagged" if flagged else "wrong and not flagged"] += 1
        check(f"{name}: MDOF {fnb[k]:.2f} Hz: frequency {ef * 100:.3f} %, damping {ez * 100:.1f} % (or a warning)", right or flagged,
              f"fn {fm['fn_hz']:.4f} zeta {fm['zeta']:.5f} vs {ztb[k]:.5f}")
        psi = np.array(fm["shape_re"]) + 1j * np.array(fm["shape_im"])
        vt = V[:, band[k]]
        check(f"{name}: MDOF shape of {fnb[k]:.2f} Hz: MAC with the exact complex shape > {case['mac']}", mac(psi, vt) > case["mac"],
              round(mac(psi, vt), 4))
        if case.get("complex"):
            check(f"{name}: MDOF MPC of {fnb[k]:.2f} Hz matches the exact complexity (± 0.05)", abs(fm["mpc"] - mpc(vt)) < 0.05,
                  f"{fm['mpc']} vs {mpc(vt):.4f}")
    worst = max(c["error_pct"] for c in fit["curves"]) / 100
    SYNTH[name] = worst
    print(f"   synthesis error (worst FRF): {worst * 100:.2f} %")
    if case.get("synth_like"):
        # a band that cuts a mode out must fit as well as the full band (the residual terms take the mode outside)
        ref = SYNTH[case["synth_like"]]
        check(f"{name}: the synthesized FRFs fit as well as with the whole band ({worst * 100:.1f} % vs {ref * 100:.1f} %)",
              worst < 1.5 * ref + 0.005, (worst, ref))

for case in FAULTS:
    name = case["name"]
    M, C, K = case["sys"]
    fids, rids = upload(name, case["rec"]((M, C, K)), 1)
    r = client.post(f"/api/frf/{SESS}/compute", json={**body(fids, rids, case["req"], 300.0), "modes": {"enabled": True}})
    text = " ".join(r.json().get("warnings", []) + [w for m in r.json().get("modes", []) for w in m.get("warnings", [])]).lower() \
        if r.status_code == 200 else r.text.lower()
    check(f"{name}: the analysis says the test is faulty", any(w in text for w in case["words"]), text[:300])

print("TALLY", TALLY)
check("no mode wrong without a warning, no noise peak shown as a mode",
      TALLY["wrong and not flagged"] == 0 and TALLY["noise peaks shown as modes"] == 0 and TALLY["modes missed"] == 0, TALLY)
print(f"FAILS: {fails}")
sys.exit(1 if fails else 0)
