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


WEIGHT_OCTAVES = 1.0 / 3.0   # width of the smoothing that sets the frequency weights (#243)


def frf_weights(f: np.ndarray, H: np.ndarray, octaves: float = WEIGHT_OCTAVES) -> np.ndarray:
    """Weights (No, Nf) that give every part of a wide band the same say in the least-squares fits (#243). A receptance
    falls about 40 dB per decade, so with unit weights the lowest lines decide everything and a mode a decade or two
    higher is lost (or its shape is wrong) although the FRF shows it clearly. The weight of output o is 1 / its level,
    the RMS over the references of |H_o| smoothed over `octaves` (a mean of |H|^2 on a log-frequency window): the
    trend of the FRF goes, while a resonance (a few per cent wide) still stands out of its neighbourhood. This is the
    1/|H| weighting of the pLSCF literature, smoothed so that antiresonances and noisy lines do not get huge weights."""
    No, Ni, Nf = H.shape
    e2 = np.mean(np.abs(H) ** 2, axis=1)                              # (No, Nf)
    lf = np.log2(np.maximum(f, 1e-12))
    half = octaves / 2.0
    lo = np.searchsorted(lf, lf - half, side="left")
    hi = np.searchsorted(lf, lf + half, side="right")
    c = np.concatenate([np.zeros((No, 1)), np.cumsum(e2, axis=1)], axis=1)
    sm = (c[:, hi] - c[:, lo]) / np.maximum(hi - lo, 1)[None, :]
    # lines are evenly spaced, so the top octave holds half of them: 1/sqrt(f) gives every octave the same total weight
    W = 1.0 / np.sqrt(np.maximum(sm, 1e-300) * np.maximum(f, f[f > 0][0] if np.any(f > 0) else 1.0)[None, :])
    W /= np.maximum(np.sqrt(np.mean(W ** 2, axis=1, keepdims=True)), 1e-300)
    return W


def normal_equations(f: np.ndarray, H: np.ndarray, pmax: int, W: Optional[np.ndarray] = None
                     ) -> Tuple[np.ndarray, np.ndarray, np.ndarray, float]:
    """R (No, P, P), S (No, P, P*Ni) and sum_o T_o (P*Ni x P*Ni), with P = pmax + 1; W (No, Nf) weights each output's
    lines (None = unit weights)."""
    No, Ni, Nf = H.shape
    Om0, dt = _basis(f, pmax)
    P = pmax + 1
    R = np.empty((No, P, P))
    S = np.empty((No, P, P * Ni))
    T = np.zeros((P * Ni, P * Ni))
    for o in range(No):
        Om = Om0 if W is None else Om0 * W[o][:, None]
        Ho = H[o].T                                                  # (Nf, Ni)
        Y = -(Om[:, :, None] * Ho[:, None, :]).reshape(Nf, P * Ni)   # row k = -w_k kron(Omega_k, H_o(w_k))
        R[o] = np.real(Om.conj().T @ Om)
        S[o] = np.real(Om.conj().T @ Y)
        T += np.real(Y.conj().T @ Y)
    return R, S, T, dt


def poles_of_order(R: np.ndarray, S: np.ndarray, T: np.ndarray, dt: float, p: int, Ni: int
                   ) -> Tuple[np.ndarray, np.ndarray]:
    """Physical poles (lambda, rad/s) of model order p and their participation vectors (Ni each)."""
    P, q = p + 1, (p + 1) * Ni
    M = T[:q, :q].copy()
    for o in range(S.shape[0]):
        So = S[o, :P, :q]
        M -= So.T @ np.linalg.solve(R[o, :P, :P], So)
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
                  zeta_max: float = 0.5, W: Optional[np.ndarray] = None) -> Dict[str, Any]:
    """Poles for every model order from min_order to max_order, each with its stability code:
    'o' new, 'f' frequency stable, 'd' frequency and damping, 'v' frequency and vector, 's' all of them."""
    No, Ni, Nf = H.shape
    R, S, T, dt = normal_equations(f, H, max_order, W)
    flo, fhi = float(f[0]), float(f[-1])
    orders: List[Dict[str, Any]] = []
    parts: List[np.ndarray] = []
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
            **({"participation": [participation_json(L[:, k]) for k in range(len(fn))]} if Ni > 1 else {}),
        })
        parts.append(L)
        prev = (fn, z, L)
    # participation: the participation vector (Ni, poles) of every order, for suggest(); not JSON, the service drops it
    return {"orders": orders, "participation": parts, "n_inputs": Ni, "n_outputs": No, "dt": dt}


def _steady_runs(mem: List[tuple]) -> List[List[tuple]]:
    """The members of a chain cut into runs of orders where its pole hardly moves: 0.1 % in frequency, 10 % in damping from one to the next."""
    runs, cur = [], [mem[0]]
    for a, b in zip(mem[:-1], mem[1:]):
        if abs(b[1] - a[1]) / a[1] < 0.001 and abs(b[2] - a[2]) / max(a[2], 1e-12) < 0.1:
            cur.append(b)
        else:
            runs.append(cur); cur = [b]
    runs.append(cur)
    return runs


def suggest(orders: List[Dict[str, Any]], participation: Optional[List[np.ndarray]] = None, min_hits: int = 4,
            persist: float = 0.3, share: float = 0.25, tol_f: float = 0.005, tol_z: float = 0.25, tol_mac: float = 0.9,
            twins: bool = False) -> List[Dict[str, Any]]:
    """A starting choice of poles the user can change. Each pole is followed from order to order (one-to-one, frequency within
    tol_f and damping within tol_z, the cheapest link first; with several references a participation MAC under tol_mac makes
    a link dearer, which keeps close modes apart; a chain survives two orders without its pole): a physical
    mode makes one chain that comes back at every order once it appears, so two modes 0.2 % apart keep two chains (they
    were merged by a 0.5 % frequency grouping, #236). A chain is suggested when it holds at least `min_hits` poles and is
    present in at least `persist` of the orders from its first one to the highest and in more than `share` of all orders, as
    often with the diagram's code 's' or 'd' (#238: noise poles come and go, or appear only at high orders). The
    pole given is the most typical one of the chain's last long plateau (nearest its median frequency and damping, then
    the highest order: the converged stretch, #253),
    with `orders_stable` (how many orders hold it) and `first_order`. A shorter chain inside the half-power band of a kept
    one is left out unless its participation vector differs (MAC under tol_mac); with `twins` it is returned with
    `twin: True` instead, for a caller that can tell two modes from one by their shapes (#264), when it is at least
    TIE_FRACTION of the half-power half-width away."""
    if not orders:
        return []
    top = max(o["order"] for o in orders)
    chains: List[Dict[str, Any]] = []
    active: List[int] = []
    for oi, o in enumerate(orders):
        fn, z = np.asarray(o["fn_hz"], float), np.asarray(o["zeta"], float)
        L = participation[oi] if participation is not None else None
        cand = []
        for ci in active:
            last = chains[ci]["last"]
            for k in range(len(fn)):
                df = abs(fn[k] - last[0]) / fn[k]
                dz = abs(z[k] - last[1]) / max(z[k], last[1], 1e-12)
                if df >= tol_f or dz >= tol_z:
                    continue
                cost = df / tol_f + dz / tol_z
                if L is not None and L.shape[0] > 1 and last[2] is not None:
                    cost += (1.0 - mac(L[:, k], last[2])[0, 0]) / (1.0 - tol_mac)
                cand.append((cost, ci, k))
        cand.sort()
        used_c, used_k, nxt = set(), set(), []
        for cost, ci, k in cand:
            if ci in used_c or k in used_k:
                continue
            used_c.add(ci); used_k.add(k)
            ch = chains[ci]
            ch["members"].append((o["order"], fn[k], z[k], o["lambda_re"][k], o["lambda_im"][k], o["code"][k],
                                  None if L is None else L[:, k]))
            ch["last"] = (fn[k], z[k], None if L is None else L[:, k])
            ch["miss"] = 0
            nxt.append(ci)
        for ci in active:                                   # a chain survives up to 2 orders without a pole
            if ci not in used_c:
                chains[ci]["miss"] = chains[ci].get("miss", 0) + 1
                if chains[ci]["miss"] <= 2:
                    nxt.append(ci)
        for k in range(len(fn)):
            if k not in used_k:
                chains.append({"members": [(o["order"], fn[k], z[k], o["lambda_re"][k], o["lambda_im"][k], o["code"][k],
                                            None if L is None else L[:, k])],
                               "last": (fn[k], z[k], None if L is None else L[:, k]), "miss": 0})
                nxt.append(len(chains) - 1)
        active = nxt
    out = []
    kept: List[Tuple[float, float, Optional[np.ndarray]]] = []
    # The steadiest chain first: of two chains on one mode the first is kept. A noise pole passing beside a mode can swap chains with
    # it (order 32 of 80: 98.72 Hz went on in the younger chain, and the older one wandered from 98.9 to 99.4 Hz); by the count of stable
    # orders the wandering one won, the screening turned it down and the mode was lost
    for ch in sorted(chains, key=lambda c: (-max(len(r) for r in _steady_runs(c["members"])), -sum(1 for m in c["members"] if m[5] in ("s", "d")))):
        mem = ch["members"]
        first = mem[0][0]
        stable = sum(1 for m in mem if m[5] in ("s", "d"))
        need = max(min_hits, persist * (top - first + 1), share * top)
        if len(mem) < need or stable < max(min_hits, share * top):
            continue
        # the representative comes from the chain's last long plateau: a run of orders where its pole hardly moves (0.1 %
        # in frequency, 10 % in damping from one to the next) at least 0.6 times as long as the longest one. At low orders two
        # close modes share one pole that drifts to one of them as the order grows (#253: 100.307 Hz for modes at 100.0
        # and 101.0 Hz, picked by the median of the whole chain); at high orders a mode can split in two poles that
        # wander (44.04-44.31 Hz for a mode at 44.38) in short runs; the converged stretch is the last long one
        runs = _steady_runs(mem)
        longest = max(len(r) for r in runs)
        top_part = [r for r in runs if len(r) >= max(min(4, longest), 0.6 * longest)][-1]
        mf = float(np.median([m[1] for m in top_part]))
        mz = float(np.median([m[2] for m in top_part]))
        near = [m for m in top_part if abs(m[1] - mf) / mf < 0.001 and abs(m[2] - mz) / max(mz, 1e-12) < 0.05]
        best = max(near, key=lambda m: m[0]) if near else min(top_part, key=lambda m: abs(m[1] - mf) / mf + abs(m[2] - mz) / max(mz, 1e-12))
        # a second chain inside the half-power band of a longer one is the same mode (several references give a pole per
        # reference at high orders), unless the participation vectors tell two modes apart
        Lc = ch["last"][2]
        twin = any(abs(best[1] - kf) < max(best[2], kz) * kf and (Lc is None or kL is None or len(Lc) < 2 or mac(Lc, kL)[0, 0] > tol_mac)
                   for kf, kz, kL in kept)
        # a twin closer than TIE_FRACTION of the half-power half-width is a split of the same pole (one mode at order 80:
        # 98.692 + 98.731 Hz, 2 % of zeta * fn apart), not a second mode one reference could tell (80.0 + 80.4 Hz: 77 %)
        if twin and (not twins or any(abs(best[1] - kf) < TIE_FRACTION * max(best[2], kz) * kf for kf, kz, _ in kept)):
            continue
        if not twin:
            kept.append((float(best[1]), float(best[2]), Lc))
        out.append({"fn_hz": float(best[1]), "zeta": float(best[2]), "lambda_re": float(best[3]), "lambda_im": float(best[4]),
                    "order": int(best[0]), "orders_stable": stable, "orders_seen": len(mem), "first_order": int(first),
                    **({"twin": True} if twin else {}),
                    **({"participation": participation_json(best[6])} if best[6] is not None and len(best[6]) > 1 else {})})
    out.sort(key=lambda d: d["fn_hz"])
    return out


def contribution(f: np.ndarray, H: np.ndarray, lam: np.ndarray, Rres: np.ndarray) -> np.ndarray:
    """Share of each mode in the measured FRFs around its own frequency (#238): energy of its term over its half-power
    band (at least one line each side) divided by the energy of the FRFs there. A physical mode explains most of it
    (0.4-1, less when modes overlap); a computational pole a few per cent or nothing."""
    w = 2 * np.pi * f
    df = float(np.min(np.diff(f))) if len(f) > 1 else 1.0     # the finest spacing: the lines may be thinned (#258)
    out = np.zeros(len(lam))
    for m, l in enumerate(lam):
        R = Rres[:, :, m][:, :, None]
        fn = abs(l) / (2 * np.pi)
        bw = max(-l.real / np.pi, 1.5 * df)
        sel = (f > fn - bw) & (f < fn + bw)
        if not sel.any():
            sel = np.arange(len(f)) == int(np.argmin(np.abs(f - fn)))
        T = R / (1j * w[sel] - l) + np.conj(R) / (1j * w[sel] - np.conj(l))
        out[m] = float(np.sum(np.abs(T) ** 2) / max(float(np.sum(np.abs(H[:, :, sel]) ** 2)), 1e-300))
    return out


def participation_json(L: np.ndarray) -> List[List[float]]:
    """A participation vector as [[re, im], ...], scaled to unit length (its scale is free: R = psi L^T)."""
    v = np.asarray(L, complex)
    n = float(np.linalg.norm(v))
    v = v / n if n > 0 else v
    return [[round(float(x.real), 6), round(float(x.imag), 6)] for x in v]


def own_share(f: np.ndarray, H: np.ndarray, lam: Sequence[complex], Rres: np.ndarray, synth: np.ndarray) -> np.ndarray:
    """Share of each mode in what the other terms leave around its frequency (#244): energy of its term over its half-power
    band divided by the energy of H minus every other term there. A weak mode beside a strong one explains little of the
    FRF (contribution) but nearly all of what the strong mode leaves; a computational pole fits a fraction of the noise."""
    w = 2 * np.pi * f
    df = float(np.min(np.diff(f))) if len(f) > 1 else 1.0     # the finest spacing: the lines may be thinned (#258)
    out = np.zeros(len(lam))
    for m, l in enumerate(lam):
        R = Rres[:, :, m][:, :, None]
        fn = abs(l) / (2 * np.pi)
        bw = max(-l.real / np.pi, 1.5 * df)
        sel = (f > fn - bw) & (f < fn + bw)
        if not sel.any():
            sel = np.arange(len(f)) == int(np.argmin(np.abs(f - fn)))
        T = R / (1j * w[sel] - l) + np.conj(R) / (1j * w[sel] - np.conj(l))
        left = H[:, :, sel] - synth[:, :, sel] + T
        out[m] = float(np.sum(np.abs(T) ** 2) / max(float(np.sum(np.abs(left) ** 2)), 1e-300))
    return out


TIE_FRACTION = 0.3     # poles closer than this share of the half-power half-width (zeta * fn) are tied to their participation


def repeated_poles(lam: np.ndarray) -> np.ndarray:
    """Poles with another pole within TIE_FRACTION of their half-power half-width (|f1 - f2| < 0.3 x the larger
    zeta * fn): repeated or nearly repeated modes, the ones whose free residues are ill-conditioned. Two close but
    distinct modes (80.0 and 80.4 Hz at 0.6 %: 0.83 of it) keep free residues: tied to participation vectors that
    barely tell them apart, their shapes mixed (MAC 0.64-0.79 against 0.95-1.00 free, #261)."""
    fn, z = fn_zeta(np.asarray(lam, complex))
    out = np.zeros(len(fn), bool)
    for a in range(len(fn)):
        for b in range(len(fn)):
            if a != b and abs(fn[a] - fn[b]) < TIE_FRACTION * max(z[a] * fn[a], z[b] * fn[b]):
                out[a] = True
    return out


def _lsfd_tied(f: np.ndarray, H: np.ndarray, lam: np.ndarray, L: np.ndarray, residuals: bool, W: Optional[np.ndarray]
               ) -> Tuple[np.ndarray, np.ndarray]:
    """LSFD with the participation factors fixed (R_m = psi_m L_m^T, the PolyMAX way) for the repeated poles
    (repeated_poles): per output only their shape components psi_om are unknown, fitted to every reference at once; the
    other poles keep a free residue per FRF (a participation vector estimated by the pLSCF is less accurate than the
    data where nothing is ill-conditioned), plus residual terms per FRF. Two poles at nearly the
    same frequency (repeated modes) are told apart by their participation vectors instead of by free residues, which
    are ill-conditioned there (#248: shapes with MPC 0.3, or two terms cancelling)."""
    No, Ni, Nf = H.shape
    w = 2 * np.pi * f
    jw = 1j * w
    Nm = len(lam)
    G = 1.0 / (jw[:, None] - lam[None, :])                      # (Nf, Nm)
    Gc = 1.0 / (jw[:, None] - np.conj(lam)[None, :])
    tied = repeated_poles(lam)
    ti = np.flatnonzero(tied)
    fr = np.flatnonzero(~tied)
    # the free columns of one reference (the same for every reference of an output: Re R, Im R of each free pole and the
    # residual terms), and the tied columns of every reference (Re psi, Im psi of each tied pole times its L)
    fc = []
    for m in fr:
        fc += [G[:, m] + Gc[:, m], 1j * G[:, m] - 1j * Gc[:, m]]
    if residuals:
        fc += [np.ones(Nf, complex), 1j * np.ones(Nf, complex), -1.0 / w ** 2 + 0j, -1j / w ** 2]
    F = np.stack(fc, axis=1) if fc else np.zeros((Nf, 0), complex)     # (Nf, nf)
    T = np.zeros((Ni, Nf, 2 * len(ti)), complex)                         # (Ni, Nf, nt)
    for k, m in enumerate(ti):
        T[:, :, 2 * k] = L[:, m][:, None] * G[None, :, m] + np.conj(L[:, m])[:, None] * Gc[None, :, m]
        T[:, :, 2 * k + 1] = 1j * L[:, m][:, None] * G[None, :, m] - 1j * np.conj(L[:, m])[:, None] * Gc[None, :, m]
    sf = np.linalg.norm(F, axis=0) * np.sqrt(Ni); sf[sf == 0] = 1.0
    st = np.linalg.norm(T.reshape(Ni * Nf, -1), axis=0); st[st == 0] = 1.0
    Fs, Ts = F / sf, T / st
    Rres = np.zeros((No, Ni, Nm), complex)
    synth = np.zeros((No, Ni, Nf), complex)
    ri = lambda z: np.concatenate([z.real, z.imag], axis=0)            # complex rows -> real rows
    if W is None or np.ndim(W) == 1:
        # one weight for every output: one QR, every output at once
        wt = np.ones(Nf) if W is None else np.asarray(W, float)
        Fw = ri(Fs * wt[:, None])
        Q, Rq = np.linalg.qr(Fw) if Fw.shape[1] else (np.zeros((2 * Nf, 0)), np.zeros((0, 0)))
        perp = lambda z: z - Q @ (Q.T @ z)
        Tw = [ri(Ts[i] * wt[:, None]) for i in range(Ni)]
        Y = [ri((H[:, i, :] * wt[None, :]).T) for i in range(Ni)]       # (2Nf, No) each
        if Ts.shape[2]:
            At = np.vstack([perp(Tw[i]) for i in range(Ni)])
            t = np.linalg.lstsq(At, np.vstack([perp(Y[i]) for i in range(Ni)]), rcond=None)[0]     # (nt, No)
        else:
            t = np.zeros((0, No))
        tt = t / st[:, None] if len(st) and Ts.shape[2] else t
        for i in range(Ni):
            xf = (np.linalg.solve(Rq, Q.T @ (Y[i] - Tw[i] @ t)) if Fw.shape[1] else np.zeros((0, No))) / sf[:, None]
            for k, m in enumerate(fr):
                Rres[:, i, m] = xf[2 * k] + 1j * xf[2 * k + 1]
            synth[:, i, :] = (F @ xf + T[i] @ tt).T
        for k, m in enumerate(ti):
            Rres[:, :, m] = (tt[2 * k] + 1j * tt[2 * k + 1])[:, None] * L[:, m][None, :]
        return Rres, synth
    for o in range(No):
        # Per output the free unknowns of each reference sit in their own block, so they are eliminated with one QR of
        # the weighted free columns (#256: one least-squares problem of Ni*Nf rows per output took minutes on 40 x 3
        # FRFs); the tied unknowns are then fitted to what every reference leaves, and the free ones follow
        wt = np.ones(Nf) if W is None else W[o]
        Fw = ri(Fs * wt[:, None])                                       # (2Nf, nf)
        Q, Rq = np.linalg.qr(Fw) if Fw.shape[1] else (np.zeros((2 * Nf, 0)), np.zeros((0, 0)))
        Tw = [ri(Ts[i] * wt[:, None]) for i in range(Ni)]               # (2Nf, nt) each
        yw = [ri(H[o, i] * wt) for i in range(Ni)]
        perp = lambda z: z - Q @ (Q.T @ z)
        t = np.zeros(Ts.shape[2])
        if len(t):
            At = np.vstack([perp(Tw[i]) for i in range(Ni)])
            bt = np.concatenate([perp(yw[i]) for i in range(Ni)])
            t = np.linalg.lstsq(At, bt, rcond=None)[0]
        for i in range(Ni):
            x = np.linalg.lstsq(Rq, Q.T @ (yw[i] - Tw[i] @ t), rcond=None)[0] if Fw.shape[1] else np.zeros(0)
            xf = x / sf
            for k, m in enumerate(fr):
                Rres[o, i, m] = xf[2 * k] + 1j * xf[2 * k + 1]
            synth[o, i] = F @ xf + T[i] @ (t / st)
        tt = t / st
        for k, m in enumerate(ti):
            Rres[o, :, m] = L[:, m] * (tt[2 * k] + 1j * tt[2 * k + 1])
    return Rres, synth


def lsfd(f: np.ndarray, H: np.ndarray, lam: Sequence[complex], residuals: bool = True, W: Optional[np.ndarray] = None,
         L: Optional[np.ndarray] = None) -> Tuple[np.ndarray, np.ndarray]:
    """Residues (No, Ni, Nm) of the poles `lam` fitted to receptance FRFs H, and the synthesized FRFs (No, Ni, Nf). W
    (No, Nf) weights each output's lines (frf_weights; None = unit weights). L (Ni, Nm): participation factors of the
    poles (from the pLSCF); with several references the residues are then tied to them (_lsfd_tied). W may also be one
    weight vector (Nf,) for every output: then every output is solved at once (the screening of the suggestion, #256)."""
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
    Nm = len(lam)
    if W is not None and np.ndim(W) == 1:
        Aw = As * np.asarray(W, float)[:, None]
        Yw = Y * np.asarray(W, float)[:, None]
        X = np.linalg.lstsq(np.vstack([Aw.real, Aw.imag]), np.vstack([Yw.real, Yw.imag]), rcond=None)[0] / scale[:, None]
    elif W is None:
        Yr = np.vstack([Y.real, Y.imag])
        X = np.linalg.lstsq(Ar, Yr, rcond=None)[0] / scale[:, None]
    else:
        # one weighted least-squares problem per output (its references share the weights)
        X = np.empty((A.shape[1], No * Ni))
        for o in range(No):
            Aw = As * W[o][:, None]
            Yw = Y[:, o * Ni:(o + 1) * Ni] * W[o][:, None]
            X[:, o * Ni:(o + 1) * Ni] = np.linalg.lstsq(np.vstack([Aw.real, Aw.imag]), np.vstack([Yw.real, Yw.imag]),
                                                        rcond=None)[0] / scale[:, None]
    Nm = len(lam)
    Rres = (X[0:2 * Nm:2] + 1j * X[1:2 * Nm:2]).T.reshape(No, Ni, Nm)
    synth = (A @ X).T.reshape(No, Ni, Nf)
    if L is not None and Ni > 1 and np.any(repeated_poles(lam)) and free_fails(lam, Rres):
        return _lsfd_tied(f, H, lam, np.asarray(L, complex), residuals, W)
    return Rres, synth


TIE_CANCEL = 3.0       # free residues of a pair whose sum is this many times smaller than their sizes cancel ...
TIE_SAME_SHAPE = 0.95  # ... or whose shapes are this alike did not separate the two modes
TIE_EXACT = 0.05       # poles closer than this share of zeta * fn are one repeated mode: always tied


def free_fails(lam: np.ndarray, Rres: np.ndarray) -> bool:
    """Whether the free residues of the repeated poles failed (#269), so the residues are tied to the participation
    vectors instead. Free residues are the default: tied to the pLSCF's participation they gave wrong shapes for close
    modes in every review (MAC 0.83 for 100.0 / 100.35 Hz with 3 references, 0.005 in a 64 x 8 test, where the free fit
    read 0.999). They fail for (nearly) repeated poles in two ways: the two terms cancel (large residues of opposite
    sign, the system being ill-conditioned), or the least-squares solution splits one residue between the two poles
    (the same shape twice). Either one, for any pair, means tie; so do poles under TIE_EXACT of zeta * fn apart, whose
    free residues depend on what else is in the model."""
    rep = repeated_poles(lam)
    psi, _ = shapes(Rres)
    fn, z = fn_zeta(lam)
    for a in np.flatnonzero(rep):
        for b in np.flatnonzero(rep):
            half = max(z[a] * fn[a], z[b] * fn[b])
            if b <= a or abs(fn[a] - fn[b]) >= TIE_FRACTION * half:
                continue
            if abs(fn[a] - fn[b]) < TIE_EXACT * half:
                return True     # one repeated mode (0.2 % of zeta * fn apart in the suite): free residues are a guess
            Ra, Rb = Rres[:, :, a], Rres[:, :, b]
            size = np.linalg.norm(Ra) + np.linalg.norm(Rb)
            if size > TIE_CANCEL * max(np.linalg.norm(Ra + Rb), 1e-300):
                return True
            if mac(psi[:, a], psi[:, b])[0, 0] > TIE_SAME_SHAPE:
                return True
    return False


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


REAL_BASIS_TOL = 0.1   # a group of repeated modes has a real basis when the next singular value is under this share
SAME_POLE = 0.02       # poles closer than this share of the half-power band are one repeated pole (#248)


def real_repeated(lam: np.ndarray, Rres: np.ndarray) -> np.ndarray:
    """Residues of repeated modes rotated to real shapes (#248). Repeated poles fix only the plane of their shapes: any
    combination of them is as good (poles within SAME_POLE of a half-power band), and the fit returns a complex one (MPC 0.06-0.6 for two shakers on two modes at the
    same frequency). When the plane has a real basis (normal modes, proportional damping: the k-th singular value of
    [Re psi, Im psi] holds and the next is under REAL_BASIS_TOL of the first), the group's shapes become that basis and
    its participation follows, so the sum of the group's residues (what the FRFs see) stays the same."""
    fn, z = fn_zeta(np.asarray(lam, complex))
    near = lambda b, c: abs(fn[b] - fn[c]) < SAME_POLE * max(z[b] * fn[b], z[c] * fn[c])
    # only poles at practically the same place: two close modes with poles apart are identified one by one
    rep = np.array([any(near(a, c) for c in range(len(fn)) if c != a) for a in range(len(fn))], bool)
    if not rep.any():
        return Rres
    R = Rres.copy()
    seen = np.zeros(len(lam), bool)
    for a in np.flatnonzero(rep):
        if seen[a]:
            continue
        grp, todo = [a], [a]
        while todo:                                   # the poles linked by overlapping half-power bands
            b = todo.pop()
            for c in np.flatnonzero(rep):
                if c not in grp and near(b, c):
                    grp.append(c); todo.append(c)
        seen[grp] = True
        k = len(grp)
        if k > min(R.shape[0], 4):
            continue
        S = np.sum(R[:, :, grp], axis=2)               # what the group puts in the FRFs (rank k at most)
        psi, _ = shapes(R[:, :, grp])
        M = np.hstack([psi.real, psi.imag])
        U, s, _ = np.linalg.svd(M, full_matrices=False)
        if len(s) > k and s[k] > REAL_BASIS_TOL * s[0]:
            continue                                  # complex modes: no real basis, keep the fit as it is
        B = U[:, :k]                                  # real basis of the plane
        # the group's residues as B Lb^T: least squares over the references of every column of S
        Lb = np.linalg.lstsq(B.astype(complex), S, rcond=None)[0]          # k x Ni
        # split it so each term keeps its pole: the share of each pole follows its own residue's projection on B
        P = np.array([np.linalg.lstsq(B.astype(complex), R[:, :, g], rcond=None)[0] for g in grp])   # k(poles) x k x Ni
        # one basis vector per pole: the assignment that keeps the most of each pole's own residue
        from itertools import permutations
        best = max(permutations(range(k)), key=lambda pm: sum(float(np.linalg.norm(P[j][pm[j]])) for j in range(k)))
        for j, g in enumerate(grp):
            R[:, :, g] = np.outer(B[:, best[j]], Lb[best[j]])
    return R


def fit_error(H: np.ndarray, synth: np.ndarray, W: Optional[np.ndarray] = None,
              lines: Optional[np.ndarray] = None) -> Optional[np.ndarray]:
    """Relative difference |W (H - synth)| / |W H| per FRF (No x Ni), over every line or only `lines` (a mask; None when
    it holds under 4 lines). With weights the error is weighted too: unweighted, a few noisy lines near 0 Hz of a
    receptance decide it (#243)."""
    if lines is not None:
        if int(np.sum(lines)) < 4:
            return None
        H, synth = H[:, :, lines], synth[:, :, lines]
        W = None if W is None else W[:, lines]
    Wb = np.ones(H.shape[2]) if W is None else W[:, None, :]
    return np.linalg.norm(Wb * (H - synth), axis=2) / np.maximum(np.linalg.norm(Wb * H, axis=2), 1e-300)


def modal_model(f: np.ndarray, H: np.ndarray, lam: Sequence[complex], W: Optional[np.ndarray] = None,
                L: Optional[np.ndarray] = None) -> Dict[str, Any]:
    """Residues, shapes, participation, MPC, auto-MAC and fit quality of the chosen poles (L: their participation
    factors, Ni x Nm, to tie the residues to)."""
    lam = np.asarray(lam, dtype=complex)
    order = np.argsort(np.abs(lam))
    lam = lam[order]
    L = None if L is None else np.asarray(L, complex)[:, order]
    Rres, synth = lsfd(f, H, lam, W=W, L=L)
    Rres = real_repeated(lam, Rres)
    psi, L = shapes(Rres)
    fn, z = fn_zeta(lam)
    err = fit_error(H, synth, W)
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
