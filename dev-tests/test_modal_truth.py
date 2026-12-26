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
import re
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


def twin_chain(eps, alpha=3.0, beta=2e-5):
    """Two copies of the 3-mass chain, the second eps stiffer: each mode comes twice, eps/2 apart (repeated modes)."""
    M1, _, K1 = chain((1.2, 0.9, 0.6), (4.0e5, 2.5e5, 1.5e5))
    Z = np.zeros((3, 3))
    M = np.block([[M1, Z], [Z, M1]])
    K = np.block([[K1, Z], [Z, K1 * (1 + eps)]])
    return M, alpha * M + beta * K, K


def modal_sys(fn, zeta, Phi):
    """M, C, K of a system with the given modes (Hz), damping ratios and real mass-normalized shapes (columns of Phi)."""
    Phi = np.asarray(Phi, float)
    w = 2 * np.pi * np.asarray(fn, float)
    M = np.linalg.inv(Phi @ Phi.T)
    K = M @ Phi @ np.diag(w ** 2) @ Phi.T @ M
    C = M @ Phi @ np.diag(2 * np.asarray(zeta, float) * w) @ Phi.T @ M
    return M, C, K


PHI4 = np.array([[1.0, 0.9, 0.8, 0.7], [0.8, 0.2, -0.6, -1.0], [0.5, -0.7, -0.4, 0.9], [0.2, -0.9, 1.0, -0.5]])
PHI_WEAK = np.array([[1.0, 1.0, 0.3, 0.8], [0.6, -0.4, 1.0, -0.9], [-0.5, 0.8, 0.7, 0.4], [0.3, -0.9, -0.6, 1.0]])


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


def hammer(M, C, K, hits, spacing, seed, double=None, width=4):
    """Columns: force (N), accelerations. Half-sine hits of `width` samples (4: about 4 ms); `double` = (hit index, delay s):
    that hit bounces once."""
    rng = np.random.default_rng(seed)
    n = int(hits * spacing * FS)
    force = np.zeros(n)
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
    # another draw that lost the 98.72 Hz mode at order 80 (a noise pole swapped columns with it)
    {"name": "shaker_clean_9", "sys": chain(**S3, alpha=6.0, beta=4e-5), "rec": lambda s: shaker(*s, 60, 9),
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
    # (0.09 to 0.3 lines in the half-power band): what cannot be right must be said. Several draws of the noise: read from the exact samples
    # (#143) the outcome depends on the draw, and one draw passed by chance
    *[{"name": f"light_damping_coarse{'' if sd == 4 else f'_{sd}'}", "sys": chain(**S3, alpha=0.4, beta=2.5e-6),
       "rec": lambda s, sd=sd: shaker(*s, 60, sd), "unresolved": True, "req": {"averaging": "welch", "nperseg": 1024}, "tol_f": 0.01,
       "tol_z": 0.30, "tol_f_md": 0.01, "tol_z_md": 0.30, "mac": 0.98} for sd in (4, 2, 6, 7, 9)],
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
CASES.append(
    # #236: three pairs of modes 0.2 % apart, two shakers (one on each copy): the references tell each pair apart
    {"name": "repeated_modes_2refs", "sys": twin_chain(0.004), "rec": lambda s: shaker(*s, 240, 13, inputs=(2, 5)), "inputs": 2,
     "req": {"averaging": "welch", "nperseg": 16384, "fmin": 10.0}, "tol_f_md": 0.003, "tol_z_md": 0.15, "mac": 0.98, "sdof": False})
CASES += [
    # #243: modes over a decade and a half (10-270 Hz): with unit weights on the receptance the top modes were lost
    {"name": "wide_band", "sys": modal_sys((10.0, 30.0, 90.0, 270.0), (0.02, 0.02, 0.02, 0.02), PHI4),
     "rec": lambda s: shaker(*s, 180, 16), "req": {"averaging": "welch", "nperseg": 16384}, "tol_f_md": 0.003, "tol_z_md": 0.15,
     "mac": 0.98, "sdof": False},
    # #244: a weak mode (101 Hz, 30 % at the reference) 1 % above a strong one, one reference: it was screened out
    {"name": "weak_mode_1ref", "sys": modal_sys((40.0, 100.0, 101.0, 160.0), (0.01, 0.008, 0.008, 0.01), PHI_WEAK),
     "rec": lambda s: shaker(*s, 240, 17), "req": {"averaging": "welch", "nperseg": 16384, "fmin": 10.0}, "tol_f_md": 0.003,
     "tol_z_md": 0.25, "mac": 0.98, "sdof": False},
    # #252: twelve modes in the lowest quarter of a band up to Nyquist, one shaker (the page's default band): the
    # pLSCF spent its order on the empty part and found none
    {"name": "twelve_modes_nyquist", "sys": chain((1.0,) * 12, (1.2e5,) * 12, alpha=1.5, beta=2e-5),
     "rec": lambda s: shaker(*s, 120, 21), "req": {"averaging": "welch", "nperseg": 8192, "fmax": "nyquist"},
     "tol_f_md": 0.003, "tol_z_md": 0.15, "mac": 0.98, "sdof": False},
    # #248: two modes at exactly the same frequency, two shakers: both must be suggested, their shapes span the right plane
    {"name": "repeated_exact_2refs", "sys": modal_sys((40.0, 100.0, 100.0, 160.0), (0.01, 0.008, 0.008, 0.01), PHI4),
     "rec": lambda s: shaker(*s, 300, 18, inputs=(0, 1)), "inputs": 2, "req": {"averaging": "welch", "nperseg": 8192, "fmin": 10.0},
     "tol_f_md": 0.003, "tol_z_md": 0.15, "mac": 0.98, "sdof": False, "repeated": True},
]
# Faults of the test itself: the analysis must say so (a warning naming it)
FAULTS = [
    {"name": "hammer_double_hit", "sys": chain(**S3, alpha=2.0, beta=1.5e-5), "rec": lambda s: hammer(*s, 5, 5.0, 11, double=(2, 0.012)),
     "req": {"averaging": "impact", "nperseg": 4096}, "words": ("dupl", "double", "rebote", "bounce")},
    # #240: hits every 0.8 s with a 1 s block: the next hit falls inside each block
    {"name": "hits_inside_block", "sys": chain(**S3, alpha=2.0, beta=1.5e-5), "rec": lambda s: hammer(*s, 8, 0.8, 14),
     "req": {"averaging": "impact", "nperseg": 1024}, "words": ("outro impacto", "another impact")},
    {"name": "overloaded_accelerometer", "sys": chain(**S3, alpha=6.0, beta=4e-5), "rec": lambda s: shaker(*s, 60, 12, clip_ch=2, clip_at=0.5),
     "req": {"averaging": "welch", "nperseg": 4096}, "words": ("satur", "clip", "sobrecarga", "overload")},
    # #249: a soft tip (a 20 ms pulse) with the default 8 ms force window: the force is cut
    {"name": "soft_tip_short_window", "sys": chain(**S3, alpha=2.0, beta=1.5e-5), "rec": lambda s: hammer(*s, 6, 4.0, 19, width=20),
     "req": {"averaging": "impact", "nperseg": 4096}, "words": ("janela de força", "force window")},
]
# #257: 10 % noise on force and response with H2: the coherence is poor over most of the band and H2 reads the noise
FAULTS.append({"name": "noisy_both_H2", "sys": chain(**S3, alpha=6.0, beta=4e-5),
               "rec": lambda s: shaker(*s, 60, 22, noise=0.1, force_noise=0.1),
               "req": {"averaging": "welch", "nperseg": 4096, "estimator": "H2"}, "words": ("h2 com coerência", "h2 with low coherence")})
# #257: hits 2 s apart on a structure at 0.1 % damping (a decay time of 4 s): each block starts with the last hit ringing
FAULTS.append({"name": "ringing_hits", "sys": chain(**S3, alpha=0.5, beta=0.0), "rec": lambda s: hammer(*s, 6, 2.0, 23),
               "req": {"averaging": "impact", "nperseg": 1024}, "words": ("ainda vibra", "still rings")})
# #257: a bounce 8 ms after the hit with a 20 ms force window: the window holds both pulses, the hit is used and said so
FAULTS.append({"name": "bounce_inside_window", "sys": chain(**S3, alpha=2.0, beta=1.5e-5),
               "rec": lambda s: hammer(*s, 5, 4.0, 24, double=(2, 0.008)),
               "req": {"averaging": "impact", "nperseg": 4096, "impact": {"trigger_pct": 20, "pretrigger_pct": 5, "force_ms": 20,
                                                                          "exp_end_pct": 1}},
               "words": ("dentro da janela de força", "inside the force window")})
# #257: a 20 ms tip (first zero of the force spectrum at 75 Hz) analysed up to 300 Hz: the force spectrum check names it
FAULTS.append({"name": "soft_tip_force_spectrum", "sys": chain(**S3, alpha=2.0, beta=1.5e-5),
               "rec": lambda s: hammer(*s, 6, 4.0, 25, width=20),
               "req": {"averaging": "impact", "nperseg": 4096, "impact": {"trigger_pct": 20, "pretrigger_pct": 5, "force_ms": 40,
                                                                          "exp_end_pct": 1}},
               "words": ("espectro da força cai", "force spectrum falls")})
# the same soft tip with a window that holds the pulse: no such warning
SOFT_OK = {"impact": {"trigger_pct": 20, "pretrigger_pct": 5, "force_ms": 40, "exp_end_pct": 1}}


def body(force_ids, resp_ids, req, fmax):
    b = {"excitation": force_ids[0] if len(force_ids) == 1 else None, "excitations": force_ids if len(force_ids) > 1 else [],
         "responses": resp_ids, "estimator": req.get("estimator", "H1"), "averaging": req["averaging"], "nperseg": req["nperseg"],
         "response_type": "acceleration", "show_as": "acceleration", "fmin": req.get("fmin", 2.0), "fmax": fmax}
    if "impact" in req:
        b["impact"] = req["impact"]
    return b


def match(fn_true, found):
    """The estimate nearest each true frequency (within 3 %), or None; an estimate answers one mode only (repeated modes)."""
    out, used = [], set()
    for f0 in fn_true:
        best = min((m for m in found if id(m) not in used), key=lambda m: abs(m["fn_hz"] - f0), default=None)
        ok = best is not None and abs(best["fn_hz"] / f0 - 1) < 0.03
        out.append(best if ok else None)
        if ok:
            used.add(id(best))
    return out


def peak_named(ans, f0):
    """A warning of the stabilization names the peak at f0 (within a line of 1 Hz) as one without a suggested pole."""
    heads = [w.split("Hz)")[0] for w in ans.get("warnings", []) if "polo sugerido" in w or "suggested pole" in w or "No pole suggested" in w]
    return any(abs(float(v) - f0) <= 1.0 for w in heads for v in re.findall(r"\d+\.\d", w))


SYNTH = {}
NEAR = {}
STAB = {}
for case in CASES:
    name = case["name"]
    M, C, K = case["sys"]
    fn, zt, V = truth(M, C, K)
    data = case["rec"]((M, C, K))
    n_in = case.get("inputs", 1)
    fids, rids = upload(name, data, n_in)
    req = case["req"]
    fmax = float((fn[1] + fn[2]) / 2) if req.get("fmax") == "between_2_3" else FS / 2 if req.get("fmax") == "nyquist" \
        else float(min(fn[-1] * 1.6, FS / 2.2))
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
            wt = " ".join(js.get("warnings", [])).lower()
            check(f"{name}: no test fault is called on a sound test (#257)",
                  not any(w in wt for w in ("ainda vibra", "espectro da força cai", "h2 com coerência", "dentro da janela de força")),
                  wt[:300])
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
            twice = [float(round(f0, 2)) for f0, z0 in zip(fn, zt) if sum(abs(m["fn_hz"] - f0) <= 0.5 * z0 * f0 and not m.get("doubtful")
                                                                     for m in got) > 1]
            check(f"{name}: peak picking lists each mode once (#255)", not twice, twice)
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
    r = client.post(f"/api/frf/{SESS}/modal", json={**b, "modal": {"max_order": case.get("order", 40)}})
    check(f"{name}: stabilization runs", r.status_code == 200, r.text[:200])
    if r.status_code != 200:
        continue
    st = r.json()
    sug = st["suggested"]
    hits = match(fnb, sug)
    for k, m in enumerate(hits):
        if m is None:
            # (unresolved cases only) with lines too coarse for the damping a mode may be lost, but then a warning must name its peak
            named = case.get("unresolved") and peak_named(st, fnb[k])
            TALLY["flagged" if named else "modes missed"] += 1
            check(f"{name}: MDOF suggests the mode at {fnb[k]:.2f} Hz" + (" (or a warning names its peak)" if case.get("unresolved") else ""), named,
                  ([round(x["fn_hz"], 2) for x in sug], st.get("warnings")))
    # a suggestion that is not the best match of a mode is extra: a noise pole, or a second pole beside a mode (#238)
    best = {id(m) for m in hits if m is not None}
    spurious = [s for s in sug if id(s) not in best]
    coarse40 = "resol" in " ".join(st.get("warnings", [])).lower()      # the resolution warning says a mode may show as two poles
    TALLY["flagged" if coarse40 else "noise peaks shown as modes"] += len(spurious)
    missed_warn = any("sem polo sugerido" in w or "no pole suggested" in w.lower() for w in st.get("warnings", []))
    check(f"{name}: no 'peak with no suggested pole' warning when every mode is suggested (#246)", not all(hits) or not missed_warn,
          st.get("warnings"))
    STAB[name] = (b, st, hits, fnb)
    check(f"{name}: MDOF suggests no pole that is not a mode (or warns about the resolution)", not spurious or coarse40,
          [round(s["fn_hz"], 2) for s in spurious])
    # the highest order the page offers (#238: 14 noise poles were suggested at order 80)
    r80 = client.post(f"/api/frf/{SESS}/modal", json={**b, "modal": {"max_order": 80}})
    if r80.status_code == 200:
        s80 = r80.json()
        h80 = match(fnb, s80["suggested"])
        extra = [s for s in s80["suggested"] if id(s) not in {id(m) for m in h80 if m is not None}]
        coarse = "resol" in " ".join(s80.get("warnings", [])).lower()
        found = all(m is not None or (case.get("unresolved") and peak_named(s80, f0)) for f0, m in zip(fnb, h80))
        check(f"{name}: at order 80 every mode is suggested once and nothing else" + (" (or a warning names it)" if case.get("unresolved") else ""),
              found and (not extra or coarse),
              ([round(s["fn_hz"], 2) for s in extra], [m is not None for m in h80]))
    poles = [m for m in hits if m is not None]
    if not poles:
        continue
    r = client.post(f"/api/frf/{SESS}/modal/fit", json={**b, "modal": {"max_order": 40, "poles": [
        {"lambda_re": m["lambda_re"], "lambda_im": m["lambda_im"], **({"participation": m["participation"]} if m.get("participation") else {})} for m in poles]}})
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
        flagged = bool(fm.get("warnings"))                      # this mode's own warning (#237), not any warning of the fit
        TALLY["modes right" if right else "flagged" if flagged else "wrong and not flagged"] += 1
        check(f"{name}: MDOF {fnb[k]:.2f} Hz: frequency {ef * 100:.3f} %, damping {ez * 100:.1f} % (or a warning)", right or flagged,
              f"fn {fm['fn_hz']:.4f} zeta {fm['zeta']:.5f} vs {ztb[k]:.5f}")
        psi = np.array(fm["shape_re"]) + 1j * np.array(fm["shape_im"])
        vt = V[:, band[k]]
        same = [j for j in band if abs(fn[j] / fnb[k] - 1) < 1e-6]
        if case.get("repeated") and len(same) > 1:
            # a repeated mode's shape is any vector of its plane: the share of psi inside the span of the exact shapes
            Q, _ = np.linalg.qr(V[:, same])
            inside = float(np.linalg.norm(Q.conj().T @ psi) ** 2 / np.linalg.norm(psi) ** 2)
            check(f"{name}: MDOF shape of {fnb[k]:.2f} Hz lies in the plane of the repeated mode (> {case['mac']})", inside > case["mac"],
                  round(inside, 4))
            # and it is a real (normal) shape of that plane, as the exact ones are (#248: MPC 0.06-0.6 before)
            check(f"{name}: MDOF shape of the repeated mode {fnb[k]:.2f} Hz is real (MPC > 0.95)", fm["mpc"] > 0.95, fm["mpc"])
        else:
            unresolved = case.get("unresolved") and any("perde precis" in w or "loses precision" in w for w in fm.get("warnings", []))
            check(f"{name}: MDOF shape of {fnb[k]:.2f} Hz: MAC with the exact complex shape > {case['mac']}" + (" (or its resolution warning)" if unresolved else ""),
                  mac(psi, vt) > case["mac"] or unresolved, round(mac(psi, vt), 4))
        if case.get("complex"):
            check(f"{name}: MDOF MPC of {fnb[k]:.2f} Hz matches the exact complexity (± 0.05)", abs(fm["mpc"] - mpc(vt)) < 0.05,
                  f"{fm['mpc']} vs {mpc(vt):.4f}")
    worst = max(c["error_pct"] for c in fit["curves"]) / 100
    SYNTH[name] = worst
    near = [c.get("error_modes_pct") for c in fit["curves"]]
    NEAR[name] = None if None in near else max(near) / 100
    print(f"   synthesis error (worst FRF): {worst * 100:.2f} %, near the modes {NEAR[name] if NEAR[name] is None else round(NEAR[name] * 100, 2)} %")
    if name == "shaker_clean":
        # the difference near the modes leaves out the noise of the antiresonances: it tells about the model (#258)
        check("shaker_clean: the fit's difference near the modes is under 5 % and under the one over the whole range (#258)",
              NEAR[name] is not None and NEAR[name] < min(0.05, worst), (NEAR[name], worst))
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
    if name == "soft_tip_short_window":
        r = client.post(f"/api/frf/{SESS}/compute", json={**body(fids, rids, case["req"], 300.0), **SOFT_OK})
        text = " ".join(r.json().get("warnings", [])).lower() if r.status_code == 200 else r.text.lower()
        check(f"{name}: with a 40 ms window the pulse is whole and nothing is said", r.status_code == 200 and
              not any(w in text for w in case["words"]), text[:300])

# #253: the pole suggested for a column is the converged one. Two columns of a diagram, written by hand: a pole shared by
# two close modes at low orders (100.30 Hz, 14 orders) that moves to 100.00 as the order grows, beside the second mode
# (101.00 Hz) from order 20 (13 orders); and a mode stable from order 5 that splits and wanders at high orders (44.2-44.3 Hz)
from processing import modal as md_
def _order(n, poles):
    return {"order": n, "fn_hz": [p[0] for p in poles], "zeta": [p[1] for p in poles],
            "lambda_re": [-2 * np.pi * p[0] * p[1] for p in poles], "lambda_im": [2 * np.pi * p[0] for p in poles],
            "code": ["s"] * len(poles)}
merged = [_order(n, [(100.30 + 0.002 * (n % 3), 0.005)]) for n in range(6, 20)] + \
         [_order(n, [(100.00 + 0.001 * (n % 2), 0.005), (101.00 + 0.001 * (n % 2), 0.005)]) for n in range(20, 33)]
sg = md_.suggest(merged)
check("suggest_converged: the pole of a column comes from its converged orders, not from the merged low ones (#253)",
      any(abs(q["fn_hz"] - 100.0) < 0.01 for q in sg) and not any(abs(q["fn_hz"] - 100.3) < 0.05 for q in sg),
      [round(q["fn_hz"], 3) for q in sg])
split = [_order(n, [(44.38 + 0.001 * (n % 2), 0.0165)]) for n in range(5, 25)] + \
        [_order(n, [(44.30 - 0.02 * (n % 4), 0.017 + 0.001 * (n % 3))]) for n in range(25, 40)]
sg = md_.suggest(split)
check("suggest_converged: a mode that wanders at high orders keeps the pole of its long stable stretch (#253)",
      len(sg) == 1 and abs(sg[0]["fn_hz"] - 44.38) < 0.005, [round(q["fn_hz"], 3) for q in sg])

# #246: an order too low for the band: the modes are not suggested, and the stabilization must say which and what to do
b, st, hits, fnb = STAB["wide_band"]
r = client.post(f"/api/frf/{SESS}/modal", json={**b, "modal": {"max_order": 8, "auto": False}})
if r.status_code == 200:
    lo = r.json()
    got = match(fnb, lo["suggested"])
    text = " ".join(lo.get("warnings", [])).lower()
    said = [float(v) for v in re.findall(r"\d+\.\d", text.split(" hz)")[0])]                # 269.9 names the 270 Hz mode
    named = [f0 for f0, m in zip(fnb, got) if m is None and any(abs(v / f0 - 1) < 0.01 for v in said)]
    check("wide_band at order 8: every mode left out of the suggestion is named, with the order or band to change (#246)",
          all(got) or (("polo sugerido" in text or "no pole suggested" in text) and "ordem" in text
                       and len(named) == sum(m is None for m in got)), (text[:300], [m is not None for m in got]))
else:
    check("wide_band at order 8: stabilization runs", False, r.text[:200])

# #255: peak picking on exact FRFs of heavily damped modes: the peaks of single FRFs beside the indicator's peak were fitted
# onto the same pole and listed as four modes at 99.9 Hz
from services.frf_service import find_modes
Mh, Ch, Kh = modal_sys((40.0, 100.0, 170.0, 300.0), (0.06, 0.08, 0.10, 0.08), PHI4)
fh = np.arange(0, 400.0, 0.25)
Ah = accelerance(Mh, Ch, Kh, fh, 0)
Rh = Ah / np.where(fh > 0, -(2 * np.pi * fh) ** 2, -1.0)
fm = find_modes(fh, Rh, Ah, None, prominence_db=6.0, min_sep_hz=0.5, max_modes=12, fmin=10.0, fmax=390.0, exp_decay=0.0, method="both")
near100 = [m["fn_hz"] for m in fm["modes"] if abs(m["fn_hz"] - 100.0) < 8.0]
check("peak picking at 8 % damping lists the 100 Hz mode once (#255)", len(near100) == 1, [m["fn_hz"] for m in fm["modes"]])

# #258: a block so long that the diagram thins the lines: a lightly damped low mode whose half-power band is narrower than
# the step must be named in a warning (it was lost, or found by chance, in silence)
Mt, Ct, Kt = modal_sys((5.0, 60.0, 200.0, 450.0), (0.005, 0.01, 0.01, 0.01), PHI4)
fi, ri = upload("thinned", shaker(Mt, Ct, Kt, 320, 41), 1)
bt = {**body(fi, ri, {"averaging": "welch", "nperseg": 65536, "fmin": 1.0}, None), "modal": {"max_order": 32, "auto": False}}
r = client.post(f"/api/frf/{SESS}/modal", json=bt)
if r.status_code == 200:
    tw = " ".join(r.json().get("warnings", [])).lower()
    check("thinned: the diagram thinned the lines and the warning names the 5 Hz mode and the band to use (#258)",
          ("1 de cada" in tw or "1 line in" in tw) and "5.0" in tw, tw[:400])
else:
    check("thinned: stabilization runs", False, r.text[:200])

# #247: one mode fitted with two poles (the user picks a second pole of the same column): the fit must say so
b, st, hits, fnb = STAB["shaker_clean"]
m0 = hits[1]
twin = {"lambda_re": m0["lambda_re"] * 1.05, "lambda_im": m0["lambda_im"] * (1 + 0.1 * m0["zeta"])}
r = client.post(f"/api/frf/{SESS}/modal/fit", json={**b, "modal": {"max_order": 40, "poles": [
    {"lambda_re": m["lambda_re"], "lambda_im": m["lambda_im"]} for m in hits if m is not None] + [twin]}})
if r.status_code == 200:
    ws = " ".join(w for m in r.json()["modes"] for w in m.get("warnings", [])).lower()
    check("duplicate_pole: two poles for one mode are flagged in the fit (#247)", "mesmo modo" in ws or "one mode" in ws, ws[:300])
else:
    check("duplicate_pole: the fit runs", False, r.text[:200])


# #254: a fit that leaves out a clear mode: the modes beside it are told their shapes may take part of it
b, st, hits, fnb = STAB["shaker_clean"]
part = [m for m in hits if m is not None][::2]          # the first and the third mode; the second is left out
r = client.post(f"/api/frf/{SESS}/modal/fit", json={**b, "modal": {"max_order": 40, "poles": [
    {"lambda_re": m["lambda_re"], "lambda_im": m["lambda_im"]} for m in part]}})
if r.status_code == 200:
    js = r.json()
    ws = [" ".join(m.get("warnings", [])).lower() for m in js["modes"]]
    f_out = f"{int(fnb[1])}."                               # 98.7 Hz is named from the indicator's peak line (98.9)
    check("missing_mode: both modes beside a peak left out of the fit say their shape may take part of it (#254)",
          len(ws) == 2 and all("polo no modelo" in w or "pole in the model" in w for w in ws)
          and f_out in " ".join(js.get("warnings", [])), (ws, js.get("warnings")))
else:
    check("missing_mode: the fit runs", False, r.text[:200])


# ── Fourth review (#260-#262)
PHI5 = np.array([[0.9, 0.7, -0.5, 0.6, 0.4], [0.6, -0.8, 0.9, -0.4, 0.7], [0.4, 0.5, 0.6, 0.9, -0.8],
                 [-0.7, 0.4, -0.8, 0.5, 0.9], [0.5, -0.6, -0.4, -0.8, -0.6]])
# references (points 0 and 3) that barely tell modes 2 and 3 apart: their participation vectors have a MAC near 1
PHI5_REF = PHI5.copy()
PHI5_REF[3, 1:3] = [0.68, -0.47]


def stab_of(name, sysm, rec, req, fmax=None, modal=None):
    fi, ri = upload(name, rec(sysm), len(req.get("inputs", (0,))))
    b = {**body(fi, ri, req, fmax), "modal": modal or {"max_order": 32}}
    r = client.post(f"/api/frf/{SESS}/modal", json=b)
    return b, (r.json() if r.status_code == 200 else None)


# #260: heavily damped modes (10-15 %) hardly make a peak: the automatic band must not cut them off in silence, and a
# typed range is kept
Mh5, Ch5, Kh5 = modal_sys((15.0, 40.0, 75.0, 105.0, 150.0), (0.12, 0.15, 0.10, 0.12, 0.15), PHI5)
fh5 = truth(Mh5, Ch5, Kh5)[0]
bh, sh = stab_of("heavy_auto", (Mh5, Ch5, Kh5), lambda s: shaker(*s, 240, 31), {"averaging": "welch", "nperseg": 4096})
if sh:
    a = sh.get("auto") or {}
    said = any("banda automática" in w or "automatic band" in w for w in sh.get("warnings", []))
    lost = [f0 for f0, m in zip(fh5, match(fh5, sh["suggested"])) if m is None]
    # a mode the method misses at 10-15 % inside the band is the method's limit; one cut off by the band must be said
    cut_off = [f0 for f0 in lost if a.get("cut") and f0 > a.get("fmax_hz", 1e9) * 0.9]
    check("heavy_auto: no mode at 10-15 % damping is cut off by the automatic band in silence (#260)",
          not cut_off or said, (lost, a, sh.get("warnings")))
    check("heavy_auto: at least four of the five modes are suggested with the automatic band (#260)", len(lost) <= 1,
          ([round(q["fn_hz"], 1) for q in sh["suggested"]], a))
    r = client.post(f"/api/frf/{SESS}/modal", json={**bh, "fmax": 250.0})
    a = r.json().get("auto") if r.status_code == 200 else None
    check("heavy_auto: a typed end of the range (250 Hz) is kept by the automatic band (#260)",
          a is not None and abs(a["fmax_hz"] - 250.0) < 1.0 and not a["cut"], a)
else:
    check("heavy_auto: stabilization runs", False)

# #261: two close but distinct modes (80.0 and 80.4 Hz, 0.6 %) with two references: free residues, right shapes, no
# advice to remove one of them
Mc5, Cc5, Kc5 = modal_sys((30.0, 80.0, 80.4, 150.0, 210.0), (0.01, 0.006, 0.006, 0.01, 0.012), PHI5_REF)
fc5, zc5, Vc5 = truth(Mc5, Cc5, Kc5)
bc, sc = stab_of("close_distinct_2refs", (Mc5, Cc5, Kc5), lambda s: shaker(*s, 240, 32, inputs=(0, 3)),
                 {"averaging": "welch", "nperseg": 16384, "inputs": (0, 3)}, modal={"max_order": 40})
if sc:
    # the exact poles, each with the participation the diagram would give it: with references that barely tell the two
    # modes apart, the pLSCF gives both nearly the same vector (here: the mean of the two exact ones)
    n5 = len(Mc5)
    A5 = np.block([[np.zeros((n5, n5)), np.eye(n5)], [-np.linalg.solve(Mc5, Kc5), -np.linalg.solve(Mc5, Cc5)]])
    lam5 = np.linalg.eigvals(A5)
    lam5 = lam5[lam5.imag > 0][np.argsort(lam5[lam5.imag > 0].imag)]
    Lr = [PHI5_REF[[0, 3], i].astype(complex) for i in range(5)]
    mean23 = (Lr[1] / np.linalg.norm(Lr[1]) + Lr[2] / np.linalg.norm(Lr[2])) / 2
    Lr[1] = Lr[2] = mean23
    pick = [{"lambda_re": float(l.real), "lambda_im": float(l.imag), "participation": [[float(v.real), float(v.imag)] for v in Lr[i]]}
            for i, l in enumerate(lam5)]
    r = client.post(f"/api/frf/{SESS}/modal/fit", json={**bc, "modal": {"max_order": 40, "poles": pick}})
    if r.status_code == 200:
        ms = r.json()["modes"]
        macs = [mac(np.array(m["shape_re"]) + 1j * np.array(m["shape_im"]), Vc5[:, i]) for i, m in enumerate(ms)]
        ws = " ".join(w for m in ms for w in m.get("warnings", [])).lower()
        check("close_distinct_2refs: the shapes of 80.0 and 80.4 Hz come out right (MAC > 0.95) (#261)",
              len(ms) == 5 and min(macs[1], macs[2]) > 0.95, [round(float(v), 3) for v in macs])
        check("close_distinct_2refs: no advice to remove one of two distinct close modes (#261)",
              "mesmo modo" not in ws and "one mode" not in ws, ws[:300])
    else:
        check("close_distinct_2refs: the fit runs", False, r.text[:200])
else:
    check("close_distinct_2refs: stabilization runs", False)

# #263: two modes 0.06 % apart (80.0 and 80.05 Hz) with two references make one peak of the indicator: the CMIF must
# say that there are two
Mr5, Cr5, Kr5 = modal_sys((30.0, 80.0, 80.05, 150.0, 210.0), (0.01, 0.006, 0.006, 0.01, 0.012), PHI5)
_, sr = stab_of("cmif_close_2refs", (Mr5, Cr5, Kr5), lambda s: shaker(*s, 240, 32, inputs=(0, 3)),
                {"averaging": "welch", "nperseg": 16384, "inputs": (0, 3)}, modal={"max_order": 40})
if sr:
    two = sum(abs(q["fn_hz"] - 80.02) < 0.5 for q in sr["suggested"]) >= 2
    told = any("CMIF" in w and "80.0" in w for w in sr.get("warnings", []))
    check("cmif_close_2refs: two modes at 80.0/80.05 Hz are suggested, or the CMIF warning names them (#263)", two or told,
          ([round(q["fn_hz"], 2) for q in sr["suggested"]], sr.get("warnings")))
    check("cmif_close_2refs: the stabilization returns the CMIF curves (one per reference)", len(sr.get("cmif_db") or []) == 2,
          len(sr.get("cmif_db") or []))
else:
    check("cmif_close_2refs: stabilization runs", False)
# no CMIF alarm on a plain test with two references
Mp5, Cp5, Kp5 = modal_sys((30.0, 80.0, 150.0, 210.0, 300.0), (0.01,) * 5, PHI5)
_, sp = stab_of("cmif_plain_2refs", (Mp5, Cp5, Kp5), lambda s: shaker(*s, 120, 35, inputs=(0, 3), noise=0.1),
                {"averaging": "welch", "nperseg": 8192, "inputs": (0, 3)})
check("cmif_plain_2refs: no CMIF warning on five separate modes with noise (#263)",
      sp is not None and not any("CMIF" in w for w in sp.get("warnings", [])), sp and sp.get("warnings"))

# #264: two modes 0.5 % apart (80.0 and 80.4 Hz) with one reference: both stable columns must be suggested (the second
# was dropped as a twin of the first: with one reference only the shapes tell them apart)
Mt5, Ct5, Kt5 = modal_sys((30.0, 80.0, 80.4, 150.0, 210.0), (0.01, 0.006, 0.006, 0.01, 0.012), PHI5)
_, s1 = stab_of("close_1ref", (Mt5, Ct5, Kt5), lambda s: shaker(*s, 240, 36), {"averaging": "welch", "nperseg": 16384},
                modal={"max_order": 64})
if s1:
    got = match(truth(Mt5, Ct5, Kt5)[0], s1["suggested"])
    check("close_1ref: both modes 0.5 % apart are suggested with one reference (#264)", all(got),
          [round(q["fn_hz"], 3) for q in s1["suggested"]])
else:
    check("close_1ref: stabilization runs", False)

# #262: a coarse block (Δf = 4 Hz) with a mode at 20 Hz: the lines left out at the start of a converted receptance must not
# take the mode away in silence (8 lines = 32 Hz did)
Ml, Cl, Kl = modal_sys((20.0, 60.0, 150.0, 300.0), (0.03, 0.02, 0.02, 0.02), PHI4)
bl, sl = stab_of("low_skip", (Ml, Cl, Kl), lambda s: shaker(*s, 60, 33), {"averaging": "welch", "nperseg": 256, "fmin": 0.0})
if sl:
    tl = " ".join(sl.get("warnings", []))
    got = match((20.0,), sl["suggested"])
    check("low_skip: the 20 Hz mode is in the modal band or named in a warning (#262)",
          sl["freqs"][0] < 16.0 and (got[0] is not None or "19." in tl or "20." in tl), (sl["freqs"][0], [round(q["fn_hz"], 1) for q in sl["suggested"]], tl[:300]))
else:
    check("low_skip: stabilization runs", False)


# ── FRFs read from a UFF file written by other software (#239, #241)
def write_uff(f, sets):
    """UFF 58 type 4 FRFs: sets = (response node, reference node, H, unit label, ordinate data type)."""
    import pyuff
    fd, path = tempfile.mkstemp(suffix=".uff")
    os.close(fd)
    os.remove(path)
    pyuff.UFF(path).write_sets([pyuff.prepare_58(
        binary=0, func_type=4, rsp_node=rn, rsp_dir=3, ref_node=cn, ref_dir=3, data=np.asarray(H, complex), x=f,
        id1=f"pt{rn} / ref{cn}", ord_data_type=5, abscissa_spacing=1, abscissa_min=float(f[0]), abscissa_inc=float(f[1] - f[0]),
        ordinate_axis_units_lab=unit, abscissa_axis_units_lab="Hz", abscissa_spec_data_type=18, ordinate_spec_data_type=qt,
        orddenom_spec_data_type=13, orddenom_axis_units_lab="N") for rn, cn, H, unit, qt in sets], mode="add")
    data = open(path, "rb").read()
    os.remove(path)
    return data


def load_uff(name, data):
    r = client.post(f"/api/frf/{SESS}/load", files={"files": (name + ".uff", data, "application/octet-stream")}, data={"file_ids": name})
    assert r.status_code == 200, r.text[:300]
    return [c["id"] for c in r.json()["channels"]], r.json()


def uff_body(ids, fmax, resp="acceleration"):
    return {"excitation": None, "excitations": [], "responses": ids, "estimator": "H1", "averaging": "welch", "nperseg": 4096,
            "response_type": resp, "show_as": resp, "fmin": 2.0, "fmax": fmax}


NR = 10
M, C, K = chain([1.0] * NR, [2.0e5] * NR, alpha=3.0, beta=2e-5)
fn, zt, V = truth(M, C, K)
fu = np.arange(0.25, 200.0, 0.125)
tip = NR - 1
A = np.array([accelerance(M, C, K, fu, j)[tip] for j in range(NR)])     # fixed accelerometer at the tip, hammer at every mass
rng = np.random.default_rng(15)
A = A * (1 + 0.005 * (rng.standard_normal(A.shape) + 1j * rng.standard_normal(A.shape)))
fmax_u = 160.0
band = [k for k in range(NR) if 2.0 < fn[k] < fmax_u]
print(f"-- roving_hammer_uff: {NR} hit points, modes " + ", ".join(f"{fn[k]:.2f}" for k in band))
# accelerance in g/N, as some software writes it (#241)
ids, js = load_uff("roving", write_uff(fu, [(tip + 1, j + 1, A[j] / 9.80665, "g", 12) for j in range(NR)]))
check("roving_hammer_uff: the UFF in g is read in SI (m/s²) with a note", all(c["unit"].startswith("m/s²") for c in js["channels"])
      and any("SI" in str(e) for e in js.get("errors", [])), ([c["unit"] for c in js["channels"]], js.get("errors")))
b = uff_body(ids, fmax_u)
r = client.post(f"/api/frf/{SESS}/modal", json={**b, "modal": {"max_order": 40}})
check("roving_hammer_uff: 1 response x 10 hit points is accepted (reciprocity, #239)", r.status_code == 200, r.text[:200])
if r.status_code == 200:
    st = r.json()
    check("roving_hammer_uff: the hit points become the shape's points (10 x 1)", (st["n_outputs"], st["n_inputs"]) == (NR, 1),
          (st["n_outputs"], st["n_inputs"]))
    check("roving_hammer_uff: the analysis says it used reciprocity", any("recipro" in w.lower() for w in st.get("warnings", [])),
          st.get("warnings"))
    hits = match(fn[band], st["suggested"])
    check("roving_hammer_uff: every mode in the band is suggested", all(hits), [round(s["fn_hz"], 2) for s in st["suggested"]])
    poles = [{"lambda_re": m["lambda_re"], "lambda_im": m["lambda_im"], **({"participation": m["participation"]} if m.get("participation") else {})} for m in hits if m is not None]
    rf = client.post(f"/api/frf/{SESS}/modal/fit", json={**b, "modal": {"max_order": 40, "poles": poles}})
    check("roving_hammer_uff: modal fit runs", rf.status_code == 200, rf.text[:200])
    if rf.status_code == 200:
        for k, fm in zip(band, sorted(rf.json()["modes"], key=lambda m: m["fn_hz"])):
            psi = np.array(fm["shape_re"]) + 1j * np.array(fm["shape_im"])
            check(f"roving_hammer_uff: shape of {fn[k]:.2f} Hz has {NR} points, MAC with the exact shape > 0.98",
                  len(psi) == NR and mac(psi, V[:, k]) > 0.98, (len(psi), round(mac(psi, V[:, k]), 4) if len(psi) == NR else None))
    ru = client.post(f"/api/frf/{SESS}/export/uff", json={**b, "modal": {"max_order": 40, "poles": poles}})
    check("roving_hammer_uff: UFF export runs", ru.status_code == 200, ru.text[:200])
    if ru.status_code == 200:
        import pyuff
        fd, path = tempfile.mkstemp(suffix=".uff")
        os.write(fd, ru.content)
        os.close(fd)
        back = pyuff.UFF(path).read_sets()
        os.remove(path)
        t58 = [s for s in back if s["type"] == 58]
        t55 = [s for s in back if s["type"] == 55]
        check("roving_hammer_uff: dataset 55 has the 10 hit points", bool(t55) and len(t55[0]["node_nums"]) == NR,
              [len(s["node_nums"]) for s in t55])
        # the exported accelerance is in m/s²/N: the g/N values x 9.80665 (#241: it carried the g numbers under an SI label)
        s0 = next(s for s in t58 if int(s["rsp_node"]) == 1)
        i = int(np.argmin(abs(np.asarray(s0["x"]) - fn[band[0]])))
        ratio = abs(s0["data"][i]) / abs(A[0][np.argmin(abs(fu - s0["x"][i]))] / 9.80665)
        check("roving_hammer_uff: exported values are m/s²/N (g/N x 9.80665)", abs(ratio / 9.80665 - 1) < 0.01, ratio)
# #245: roving hammer from time records, one file per hit point (force + the fixed accelerometer), as a two-channel DAQ
# gives them: each response must go with the force of its own file
def roving_records(M, C, K, point, tip, hits, seed):
    rng = np.random.default_rng(seed)
    spacing = 4.0
    n = int(hits * spacing * FS)
    force = np.zeros(n)
    pulse = np.sin(np.pi * np.arange(5) / 4)
    for h in range(hits):
        k = int((h * spacing + 0.5 + 0.13 * point) * FS)
        force[k:k + 5] += pulse * (150.0 + 10.0 * h)
    nfft = n + int(8 * FS)
    f = np.fft.rfftfreq(nfft, 1 / FS)
    acc = np.fft.irfft(accelerance(M, C, K, f, point)[tip] * np.fft.rfft(force, nfft), nfft)[:n]
    out = np.column_stack([force, acc])
    return out + rng.standard_normal(out.shape) * np.max(np.abs(out), axis=0) * 2e-4


M, C, K = chain(**S3, alpha=2.0, beta=1.5e-5)
fn, zt, V = truth(M, C, K)
fids, rids = [], []
for pnt in range(3):
    a, r = upload(f"rov_hit{pnt + 1}", roving_records(M, C, K, pnt, 2, 5, 20 + pnt), 1)
    fids += a; rids += r
print("-- roving_hammer_records: modes " + ", ".join(f"{v:.2f}" for v in fn))
bt = {**body(fids, rids, {"averaging": "impact", "nperseg": 4096}, 300.0), "excitation": None, "excitations": fids}
r = client.post(f"/api/frf/{SESS}/modal", json={**bt, "modal": {"max_order": 40}})
check("roving_hammer_records: one force per file is accepted in impact averaging", r.status_code == 200, r.text[:200])
if r.status_code == 200:
    st = r.json()
    check("roving_hammer_records: every file is a point of one reference (3 x 1)", (st["n_outputs"], st["n_inputs"]) == (3, 1),
          (st["n_outputs"], st["n_inputs"]))
    hits = match(fn, st["suggested"])
    check("roving_hammer_records: every mode is suggested", all(hits), [round(s["fn_hz"], 2) for s in st["suggested"]])
    poles = [{"lambda_re": m["lambda_re"], "lambda_im": m["lambda_im"]} for m in hits if m is not None]
    rf = client.post(f"/api/frf/{SESS}/modal/fit", json={**bt, "modal": {"max_order": 40, "poles": poles}})
    if rf.status_code == 200:
        for k, fm in enumerate(sorted(rf.json()["modes"], key=lambda m: m["fn_hz"])):
            psi = np.array(fm["shape_re"]) + 1j * np.array(fm["shape_im"])
            ef, ez = abs(fm["fn_hz"] / fn[k] - 1), abs(fm["zeta"] / zt[k] - 1)
            check(f"roving_hammer_records: {fn[k]:.2f} Hz within 0.3 % / damping 15 %, shape MAC > 0.98",
                  ef < 0.003 and ez < 0.15 and mac(psi, V[:, k]) > 0.98, (round(ef * 100, 3), round(ez * 100, 1), round(mac(psi, V[:, k]), 4)))
# the mistake: the force of file 1 with the responses of every file (the hits are at other instants): it must be said
r1 = client.post(f"/api/frf/{SESS}/compute", json={**bt, "excitation": fids[0], "excitations": []})
check("roving_hammer_records: a force paired with responses of other files is flagged",
      r1.status_code != 200 or any("outro arquivo" in w or "another file" in w for w in r1.json().get("warnings", [])), r1.text[:300])

# #266: roving hammer with two fixed accelerometers (masses 0 and 2) in every file: a 3 x 2 matrix (hit points x sensors),
# two references of one model, and shapes over the hit points
def roving_records_multi(M, C, K, point, tips, hits, seed):
    base = roving_records(M, C, K, point, tips[0], hits, seed)
    force = base[:, 0]
    n = len(force)
    nfft = n + int(8 * FS)
    f = np.fft.rfftfreq(nfft, 1 / FS)
    accs = [np.fft.irfft(accelerance(M, C, K, f, point)[t] * np.fft.rfft(force, nfft), nfft)[:n] for t in tips]
    out = np.column_stack([force] + accs)
    return out + np.random.default_rng(seed + 100).standard_normal(out.shape) * np.max(np.abs(out), axis=0) * 2e-4


fm2, rm2 = [], []
for pnt in range(3):
    a, r = upload(f"rov2_hit{pnt + 1}", roving_records_multi(M, C, K, pnt, (0, 2), 5, 40 + pnt), 1)
    fm2 += a; rm2 += r
bm = {**body(fm2, rm2, {"averaging": "impact", "nperseg": 4096}, 300.0), "excitation": None, "excitations": fm2}
r = client.post(f"/api/frf/{SESS}/modal", json={**bm, "modal": {"max_order": 40}})
if r.status_code == 200:
    st = r.json()
    check("roving_fixed_sensors: 3 hit points x 2 fixed sensors make a 3 x 2 matrix (#266)", (st["n_outputs"], st["n_inputs"]) == (3, 2),
          (st["n_outputs"], st["n_inputs"]))
    hits = match(fn, st["suggested"])
    poles = [{"lambda_re": m["lambda_re"], "lambda_im": m["lambda_im"]} for m in hits if m is not None]
    rf = client.post(f"/api/frf/{SESS}/modal/fit", json={**bm, "modal": {"max_order": 40, "poles": poles}})
    if rf.status_code == 200 and len(poles) == len(fn):
        macs = [mac(np.array(fm["shape_re"]) + 1j * np.array(fm["shape_im"]), V[:, k])
                for k, fm in enumerate(sorted(rf.json()["modes"], key=lambda m: m["fn_hz"]))]
        check("roving_fixed_sensors: the shapes over the 3 hit points have MAC > 0.98 (#266)", min(macs) > 0.98,
              [round(v, 4) for v in macs])
    else:
        check("roving_fixed_sensors: every mode is suggested and fitted", False, ([round(s["fn_hz"], 2) for s in st["suggested"]], rf.text[:200]))
else:
    check("roving_fixed_sensors: stabilization runs", False, r.text[:200])

# #270: the same roving hammer as UFF time records with node numbers (force at hit point 1x, accelerometer at node 3):
# the export puts each FRF and each mode shape on the hit point's node, and the fixed accelerometer is the reference
def write_uff_time(sigs):
    """UFF 58 type 1 time records: sigs = (node, samples, unit label, ordinate data type)."""
    import pyuff
    from utils.example_frf import _units_58
    fd, path = tempfile.mkstemp(suffix=".uff")
    os.close(fd)
    os.remove(path)
    pyuff.UFF(path).write_sets([pyuff.prepare_58(
        func_type=1, rsp_node=node, rsp_dir=3, ref_node=0, ref_dir=0, data=np.asarray(x, float), x=np.arange(len(x)) / FS,
        abscissa_spacing=1, id1=f"node {node} {lab}", ordinate_axis_units_lab=lab, abscissa_spec_data_type=17, ord_data_type=4,
        spec_data_type=1, abscissa_axis_units_lab="s", **_units_58(qt)) for node, x, lab, qt in sigs], mode="add")
    data = open(path, "rb").read()
    os.remove(path)
    return data


fu_ids, ru_ids = [], []
for pnt in range(3):
    rec = roving_records(M, C, K, pnt, 2, 5, 60 + pnt)
    ids_t, _ = load_uff(f"{pnt + 1:x}" * 32, write_uff_time([(11 + pnt, rec[:, 0], "N", 13), (3, rec[:, 1], "m/s2", 12)]))
    fu_ids.append(ids_t[0]); ru_ids.append(ids_t[1])
bu = {**body(fu_ids, ru_ids, {"averaging": "impact", "nperseg": 4096}, 300.0), "excitation": None, "excitations": fu_ids}
r = client.post(f"/api/frf/{SESS}/modal", json={**bu, "modal": {"max_order": 40}})
if r.status_code == 200:
    hits = match(fn, r.json()["suggested"])
    poles = [{"lambda_re": m["lambda_re"], "lambda_im": m["lambda_im"]} for m in hits if m is not None]
    ru = client.post(f"/api/frf/{SESS}/export/uff", json={**bu, "modal": {"max_order": 40, "poles": poles}})
    if ru.status_code == 200:
        import pyuff
        fd, path = tempfile.mkstemp(suffix=".uff")
        os.close(fd)
        open(path, "wb").write(ru.content)
        sets = pyuff.UFF(path).read_sets()
        os.remove(path)
        sets = sets if isinstance(sets, list) else [sets]
        t58 = [(int(s["rsp_node"]), int(s["ref_node"])) for s in sets if s["type"] == 58]
        t55 = [sorted(int(v) for v in s["node_nums"]) for s in sets if s["type"] == 55]
        check("roving_hammer_uff_nodes: each FRF is on its hit point's node, the accelerometer (node 3) the reference (#270)",
              sorted(t58) == [(11, 3), (12, 3), (13, 3)], t58)
        check("roving_hammer_uff_nodes: the mode shapes have the three hit points (#270)", bool(t55) and all(n == [11, 12, 13] for n in t55), t55)
    else:
        check("roving_hammer_uff_nodes: UFF export runs", False, ru.text[:200])
else:
    check("roving_hammer_uff_nodes: stabilization runs", False, r.text[:200])

# #269: two close modes (100.0 / 100.35 Hz, 1.5 %: inside 30 % of zeta * fn) seen by 16 points and 3 references, fitted
# with participation vectors as the pLSCF gives them (one vector for the pair): the free residues are right, and the fit
# must not tie them to those vectors (it did: shape MAC 0.83-0.96, 0.005 in a 64 x 8 test)
rng16 = np.random.default_rng(31)
Phi16 = rng16.standard_normal((16, 3))
fn16, z16 = np.array([60.0, 100.0, 100.35]), np.array([0.01, 0.015, 0.015])
lam16 = -z16 * 2 * np.pi * fn16 + 1j * 2 * np.pi * fn16 * np.sqrt(1 - z16 ** 2)
f16 = np.arange(1, 4097) * 0.05
refs16 = [0, 5, 10]
H16 = np.zeros((16, 3, len(f16)), complex)
for m in range(3):
    R = np.outer(Phi16[:, m], Phi16[refs16, m]) / (2j * lam16[m].imag)
    H16 += R[:, :, None] / (1j * 2 * np.pi * f16 - lam16[m]) + np.conj(R)[:, :, None] / (1j * 2 * np.pi * f16 - np.conj(lam16[m]))
H16 *= 1 + 0.005 * np.random.default_rng(5).standard_normal(H16.shape)
Lmix = np.array([Phi16[refs16, m] for m in range(3)]).T.astype(complex)
Lmix[:, 1] = Lmix[:, 2] = (Lmix[:, 1] / np.linalg.norm(Lmix[:, 1]) + Lmix[:, 2] / np.linalg.norm(Lmix[:, 2])) / 2
mm16 = md_.modal_model(f16, H16, lam16, L=Lmix)
mac16 = [mac(mm16["psi"][:, m], Phi16[:, m]) for m in range(3)]
check("tied_close_16x3: close modes with a shared participation keep their shapes (MAC > 0.99) (#269)", min(mac16) > 0.99,
      [round(v, 3) for v in mac16])

# a mobility UFF (ordinate type 11) read with the page's default response type, acceleration (#241)
Vm = A[[tip]] / (1j * 2 * np.pi * fu)
ids_m, _ = load_uff("mobility", write_uff(fu, [(tip + 1, tip + 1, Vm[0], "m/s", 11)]))
ids_a, _ = load_uff("accel", write_uff(fu, [(tip + 1, tip + 1, A[tip], "m/s2", 12)]))
ra = client.post(f"/api/frf/{SESS}/compute", json=uff_body(ids_a, fmax_u))
rm = client.post(f"/api/frf/{SESS}/compute", json=uff_body(ids_m, fmax_u))
if ra.status_code == 200 and rm.status_code == 200:
    da, dm = np.array(ra.json()["responses"][0]["mag_db"]), np.array(rm.json()["responses"][0]["mag_db"])
    check("mobility_uff: a mobility file is converted to accelerance (same curve within 0.1 dB)",
          float(np.nanmax(abs(da - dm)[5:])) < 0.1, float(np.nanmax(abs(da - dm)[5:])))
    check("mobility_uff: and the analysis says so", any("mobili" in w.lower() for w in rm.json().get("warnings", [])),
          rm.json().get("warnings"))
else:
    check("mobility_uff: compute runs", False, (ra.text[:200], rm.text[:200]))

print("TALLY", TALLY)
check("no mode wrong without a warning, no noise peak shown as a mode",
      TALLY["wrong and not flagged"] == 0 and TALLY["noise peaks shown as modes"] == 0 and TALLY["modes missed"] == 0, TALLY)
print(f"FAILS: {fails}")
sys.exit(1 if fails else 0)
