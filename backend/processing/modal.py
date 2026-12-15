"""Experimental modal analysis from a matrix of FRFs (issue #50).

Written from the published methods, no code copied:

* Poles: poly-reference least-squares complex frequency-domain estimator (pLSCF, the estimator behind PolyMAX):
  Guillaume, Verboven, Vanlanduit, Van der Auweraer, Peeters, "A poly-reference implementation of the least-squares
  complex frequency-domain estimator", IMAC XXI (2003); Peeters, Van der Auweraer, Guillaume, Leuridan, "The PolyMAX
  frequency-domain method: a new standard for modal parameter estimation?", Shock and Vibration 11 (2004) 395-409.
  Right matrix-fraction model H_o(w) = B_o(z) A(z)^-1 with z = exp(j w dt), dt = 1 / (2 f_max), A(z) = sum_r alpha_r z^r
  (Ni x Ni, alpha_p = I) and B_o(z) = sum_r beta_or z^r (1 x Ni). Unit weights. The reduced normal equations
  M = sum_o (T_o - S_o^T R^-1 S_o) are built once for the highest order: every lower order uses their leading blocks
  (the polynomial basis is nested), so the stabilization diagram costs one pass over the data.
* Stabilization diagram: a pole of order p is compared with the nearest pole of order p - 1: frequency within 1 %,
  damping within 5 %, participation vector MAC above 0.98 (only meaningful with more than one reference).
* Residues: least-squares frequency-domain (LSFD) fit of H(w) = sum_m [R_m/(jw - l_m) + R_m*/(jw - l_m*)] + UR - LR/w^2
  for the chosen poles (Heylen, Lammens, Sas, "Modal Analysis Theory and Testing", KU Leuven 1997, ch. 3), with the
  conjugate residues tied, on the receptance.
* Mode shapes: rank-one SVD of each mode's residue matrix (No x Ni): R = psi L^T; MPC (modal phase collinearity,
  Pappa et al. 1993) tells how real the shape is; MAC (Allemang & Brown 1982) compares shapes.

Shapes: H is (No, Ni, Nf), f (Nf,) in Hz, strictly increasing and positive.
"""
from __future__ import annotations

from typing import Any, Dict, List, Optional, Sequence, Tuple

import numpy as np

TOL_F = 0.01        # relative frequency change of a stable pole
TOL_Z = 0.05        # relative damping change
TOL_MAC = 0.98      # participation-vector MAC


def _basis(f: np.ndarray, p: int) -> Tuple[np.ndarray, float]:
    dt = 1.0 / (2.0 * float(f[-1]))
    z = np.exp(1j * 2 * np.pi * f * dt)
    return z[:, None] ** np.arange(p + 1)[None, :], dt


def normal_equations(f: np.ndarray, H: np.ndarray, pmax: int) -> Tuple[np.ndarray, np.ndarray, np.ndarray, float]:
    """R (P x P), sum_o S_o^T-ready stack S (No, P, P*Ni) and sum_o T_o (P*Ni x P*Ni), with P = pmax + 1."""
    No, Ni, Nf = H.shape
    Om, dt = _basis(f, pmax)
    P = pmax + 1
    R = np.real(Om.conj().T @ Om)
    S = np.empty((No, P, P * Ni))
    T = np.zeros((P * Ni, P * Ni))
    for o in range(No):
        Ho = H[o].T                                                  # (Nf, Ni)
        Y = -(Om[:, :, None] * Ho[:, None, :]).reshape(Nf, P * Ni)   # row k = -kron(Omega_k, H_o(w_k))
        S[o] = np.real(Om.conj().T @ Y)
        T += np.real(Y.conj().T @ Y)
    return R, S, T, dt


def poles_of_order(R: np.ndarray, S: np.ndarray, T: np.ndarray, dt: float, p: int, Ni: int
                   ) -> Tuple[np.ndarray, np.ndarray]:
    """Physical poles (lambda, rad/s) of model order p and their participation vectors (Ni each)."""
    P, q = p + 1, (p + 1) * Ni
    Rp = R[:P, :P]
    M = T[:q, :q].copy()
    for o in range(S.shape[0]):
        So = S[o, :P, :q]
        M -= So.T @ np.linalg.solve(Rp, So)
    m = p * Ni
    try:
        alpha = -np.linalg.solve(M[:m, :m], M[:m, m:q])             # (p*Ni, Ni): alpha_0 ... alpha_{p-1}
    except np.linalg.LinAlgError:
        alpha = -np.linalg.lstsq(M[:m, :m], M[:m, m:q], rcond=None)[0]
    C = np.zeros((m, m))
    if p > 1:
        C[: m - Ni, Ni:] = np.eye(m - Ni)
    C[m - Ni:, :] = -np.hstack([alpha[r * Ni:(r + 1) * Ni, :] for r in range(p)])
    zs, V = np.linalg.eig(C)
    with np.errstate(divide="ignore", invalid="ignore"):
        lam = np.log(zs.astype(complex)) / dt
    keep = np.isfinite(lam) & (lam.imag > 0) & (lam.real < 0)
    return lam[keep], V[:Ni, keep]


def mac(A: np.ndarray, B: np.ndarray) -> np.ndarray:
    """Modal assurance criterion between the columns of A (n x a) and B (n x b)."""
    A = np.atleast_2d(A.T).T if A.ndim == 1 else A
    B = np.atleast_2d(B.T).T if B.ndim == 1 else B
    num = np.abs(A.conj().T @ B) ** 2
    den = np.real(np.sum(A.conj() * A, axis=0))[:, None] * np.real(np.sum(B.conj() * B, axis=0))[None, :]
    with np.errstate(divide="ignore", invalid="ignore"):
        out = np.where(den > 0, num / den, 0.0)
    return np.real(out)


def fn_zeta(lam: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    wn = np.abs(lam)
    return wn / (2 * np.pi), -lam.real / wn


def stabilization(f: np.ndarray, H: np.ndarray, max_order: int, min_order: int = 1, *,
                  tol_f: float = TOL_F, tol_z: float = TOL_Z, tol_mac: float = TOL_MAC,
                  zeta_max: float = 0.5) -> Dict[str, Any]:
    """Poles for every model order from min_order to max_order, each with its stability code:
    'o' new, 'f' frequency stable, 'd' frequency and damping, 'v' frequency and vector, 's' all of them."""
    No, Ni, Nf = H.shape
    R, S, T, dt = normal_equations(f, H, max_order)
    flo, fhi = float(f[0]), float(f[-1])
    orders: List[Dict[str, Any]] = []
    prev: Optional[Tuple[np.ndarray, np.ndarray, np.ndarray]] = None
    for p in range(max(1, min_order), max_order + 1):
        lam, L = poles_of_order(R, S, T, dt, p, Ni)
        fn, z = fn_zeta(lam)
        ok = (fn >= flo) & (fn <= fhi) & (z > 0) & (z < zeta_max)
        lam, L, fn, z = lam[ok], L[:, ok], fn[ok], z[ok]
        order_idx = np.argsort(fn)
        lam, L, fn, z = lam[order_idx], L[:, order_idx], fn[order_idx], z[order_idx]
        codes: List[str] = []
        for k in range(len(fn)):
            code = "o"
            if prev is not None and len(prev[0]):
                j = int(np.argmin(np.abs(prev[0] - fn[k])))
                sf = abs(prev[0][j] - fn[k]) / fn[k] < tol_f
                sz = abs(prev[1][j] - z[k]) / max(z[k], 1e-12) < tol_z
                sv = Ni == 1 or mac(L[:, k], prev[2][:, j])[0, 0] > tol_mac
                if sf and sz and (sv and Ni > 1):
                    code = "s"
                elif sf and sz:
                    code = "s" if Ni == 1 else "d"
                elif sf and sv and Ni > 1:
                    code = "v"
                elif sf:
                    code = "f"
            codes.append(code)
        orders.append({
            "order": p,
            "fn_hz": [float(v) for v in fn],
            "zeta": [float(v) for v in z],
            "lambda_re": [float(v) for v in lam.real],
            "lambda_im": [float(v) for v in lam.imag],
            "code": codes,
        })
        prev = (fn, z, L)
    return {"orders": orders, "n_inputs": Ni, "n_outputs": No, "dt": dt}


def suggest(orders: List[Dict[str, Any]], min_hits: int = 4, merge_rel: float = 0.005) -> List[Dict[str, float]]:
    """A starting choice of poles the user can change: poles stable in frequency and damping ('d' or 's') are grouped by
    frequency; a group seen in at least `min_hits` orders gives one pole: of the poles with nearly the most neighbours in the group
    (within 0.1 % in frequency and 2 % in damping: the pole that keeps coming back), the one of the highest order."""
    pts = [(o["order"], fn, z, lr, li) for o in orders for fn, z, lr, li, c in
           zip(o["fn_hz"], o["zeta"], o["lambda_re"], o["lambda_im"], o["code"]) if c in ("s", "d")]
    pts.sort(key=lambda t: t[1])
    clusters: List[List[Tuple]] = []
    for pt in pts:
        if clusters and abs(pt[1] - clusters[-1][-1][1]) / pt[1] < merge_rel:
            clusters[-1].append(pt)
        else:
            clusters.append([pt])
    out = []
    for cl in clusters:
        if len({c[0] for c in cl}) < min_hits:
            continue
        def hits(c):
            return sum(1 for d in cl if abs(d[1] - c[1]) / c[1] < 0.001 and abs(d[2] - c[2]) / max(c[2], 1e-12) < 0.02)
        counts = [hits(c) for c in cl]
        top = max(counts)
        best = max((c for c, n in zip(cl, counts) if n >= 0.8 * top), key=lambda c: c[0])   # of the well supported, the highest order
        out.append({"fn_hz": best[1], "zeta": best[2], "lambda_re": best[3], "lambda_im": best[4], "order": best[0]})
    return out


def lsfd(f: np.ndarray, H: np.ndarray, lam: Sequence[complex], residuals: bool = True
         ) -> Tuple[np.ndarray, np.ndarray]:
    """Residues (No, Ni, Nm) of the poles `lam` fitted to receptance FRFs H, and the synthesized FRFs (No, Ni, Nf)."""
    No, Ni, Nf = H.shape
    w = 2 * np.pi * f
    jw = 1j * w
    lam = np.asarray(lam, dtype=complex)
    cols = []
    for l in lam:
        g1 = 1.0 / (jw - l) + 1.0 / (jw - np.conj(l))        # coefficient of Re R
        g2 = 1j / (jw - l) - 1j / (jw - np.conj(l))          # coefficient of Im R
        cols += [g1, g2]
    if residuals:
        cols += [np.ones(Nf, complex), 1j * np.ones(Nf, complex), -1.0 / w ** 2 + 0j, -1j / w ** 2]
    A = np.stack(cols, axis=1)                                  # (Nf, 2 Nm (+4))
    # scale the columns so the residual terms do not dominate the conditioning
    scale = np.linalg.norm(A, axis=0)
    scale[scale == 0] = 1.0
    As = A / scale
    Ar = np.vstack([As.real, As.imag])
    Y = H.reshape(No * Ni, Nf).T                                # (Nf, No*Ni)
    Yr = np.vstack([Y.real, Y.imag])
    X = np.linalg.lstsq(Ar, Yr, rcond=None)[0] / scale[:, None]
    Nm = len(lam)
    Rres = (X[0:2 * Nm:2] + 1j * X[1:2 * Nm:2]).T.reshape(No, Ni, Nm)
    synth = (A @ X).T.reshape(No, Ni, Nf)
    return Rres, synth


def mpc(psi: np.ndarray) -> float:
    """Modal phase collinearity (1 = a real, normal mode; 0 = fully complex): ((l1 - l2) / (l1 + l2))^2 with l1, l2 the
    eigenvalues of the covariance of the real and imaginary parts."""
    re, im = psi.real, psi.imag
    sxx, syy, sxy = float(re @ re), float(im @ im), float(re @ im)
    tr = sxx + syy
    if tr <= 0:
        return 0.0
    d = np.sqrt((sxx - syy) ** 2 + 4 * sxy * sxy)
    return float((d / tr) ** 2)


def shapes(Rres: np.ndarray) -> Tuple[np.ndarray, np.ndarray]:
    """Mode shapes (No, Nm) and participation factors (Ni, Nm) from the residues by a rank-one SVD per mode. Each shape
    is scaled so its largest component is 1 + 0j."""
    No, Ni, Nm = Rres.shape
    psi = np.zeros((No, Nm), complex)
    L = np.zeros((Ni, Nm), complex)
    for m in range(Nm):
        U, s, Vh = np.linalg.svd(Rres[:, :, m], full_matrices=False)
        v = U[:, 0] * s[0]
        k = int(np.argmax(np.abs(v)))
        c = v[k]
        psi[:, m] = v / c if c != 0 else v
        L[:, m] = Vh[0].conj() * c if c != 0 else Vh[0].conj()
    return psi, L


def modal_model(f: np.ndarray, H: np.ndarray, lam: Sequence[complex]) -> Dict[str, Any]:
    """Residues, shapes, participation, MPC, auto-MAC and fit quality of the chosen poles."""
    lam = np.asarray(lam, dtype=complex)
    order = np.argsort(np.abs(lam))
    lam = lam[order]
    Rres, synth = lsfd(f, H, lam)
    psi, L = shapes(Rres)
    fn, z = fn_zeta(lam)
    err = np.linalg.norm(H - synth, axis=2) / np.maximum(np.linalg.norm(H, axis=2), 1e-300)
    return {
        "lambda": lam, "fn_hz": fn, "zeta": z, "residues": Rres, "synth": synth,
        "psi": psi, "participation": L, "mpc": np.array([mpc(psi[:, m]) for m in range(len(lam))]),
        "automac": mac(psi, psi), "fit_error": err,
    }


# ── A simulated structure with known modes, for the tests and the validation page ────────────────────────────────────
def chain_system(masses: Sequence[float], springs: Sequence[float], alpha: float, beta: float
                 ) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Mass-spring chain fixed at the left end: springs[0] ties mass 0 to the ground, springs[k] ties k-1 and k.
    Proportional damping C = alpha M + beta K. Returns M, C, K."""
    n = len(masses)
    M = np.diag(np.asarray(masses, float))
    K = np.zeros((n, n))
    for k, s in enumerate(springs):
        if k == 0:
            K[0, 0] += s
        else:
            K[k - 1, k - 1] += s; K[k, k] += s; K[k - 1, k] -= s; K[k, k - 1] -= s
    return M, alpha * M + beta * K, K


def exact_modes(M: np.ndarray, C: np.ndarray, K: np.ndarray) -> Tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Natural frequencies (Hz), damping ratios and mode shapes (columns, largest component 1) of a proportionally damped
    system, from the undamped eigenproblem K phi = w^2 M phi (the definitions; no estimation)."""
    from scipy.linalg import eigh
    w2, phi = eigh(K, M)
    wn = np.sqrt(w2)
    zeta = np.array([float(phi[:, i] @ C @ phi[:, i]) / (2 * wn[i] * float(phi[:, i] @ M @ phi[:, i])) for i in range(len(wn))])
    for i in range(phi.shape[1]):
        phi[:, i] /= phi[np.argmax(np.abs(phi[:, i])), i]
    return wn / (2 * np.pi), zeta, phi


def receptance(M: np.ndarray, C: np.ndarray, K: np.ndarray, f: np.ndarray) -> np.ndarray:
    """Exact receptance matrix (n, n, Nf) of the system: (K - w^2 M + j w C)^-1."""
    w = 2 * np.pi * f
    return np.stack([np.linalg.inv(K - wk ** 2 * M + 1j * wk * C) for wk in w], axis=2)
