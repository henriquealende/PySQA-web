"""Vold-Kalman order tracking filter (#45, stage 3): one order of a rotating machine as a signal in time.

Written from the published formulation (Vold and Leuridan 1993; Tůma 2005), no code copied. The order is a slowly varying
complex envelope z(t) on a carrier whose phase follows the shaft: x(t) ≈ 2·Re[z(t)·e^{jθ(t)}], θ = 2π·order·revolutions(t).
The envelope minimises

    Σ |y(n)·e^{-jθ(n)} − z(n)|²  +  r² Σ |∇^p z(n)|²

(the data equation and the structural equation: the p-th difference of z is small), so (I + r²·DᵀD)·z = y·e^{-jθ} with D the
p-th difference matrix, a banded symmetric positive definite system (p = 1 or 2 "poles", p = 2 by default).

For a steady order the filter is a zero-phase low-pass on the demodulated signal with gain 1 / (1 + r²·(2 − 2·cos ω)^p), so
r is set from the -3 dB bandwidth B (the full width around the order, ±B/2):

    r² = (√2 − 1) / (2 − 2·cos(π·B / fs))^p

Narrow bandwidths at audio rates make that system badly conditioned (r² ~ 1e16 for 1 Hz at 48 kHz), so the demodulated
signal is first low-passed and decimated (polyphase, to about 40·B samples per second but at least 4·B + 100 Hz), the
envelope solved at that rate and interpolated back. Other orders and tones more than the decimated Nyquist frequency away
are removed by the anti-alias filter; nearer ones by the Vold-Kalman filter itself. The envelope is not reliable for about
one 1/B at each end of the signal (start-up of a zero-phase filter).
"""
from __future__ import annotations

import numpy as np
from scipy.linalg import solveh_banded
from scipy.signal import resample_poly

POLES = (1, 2)


def weight(bw_hz: float, fs: float, poles: int = 2) -> float:
    """The weighting factor r for a -3 dB bandwidth bw_hz (full width) at sample rate fs."""
    if poles not in POLES:
        raise ValueError("poles must be 1 or 2")
    w = np.pi * bw_hz / fs
    if not 0 < w < np.pi:
        raise ValueError("bandwidth must be between 0 and the sample rate")
    return float(np.sqrt((np.sqrt(2.0) - 1.0) / (2.0 - 2.0 * np.cos(w)) ** poles))


def _difference_banded(n: int, poles: int, r2: float) -> np.ndarray:
    """I + r²·DᵀD in the upper banded form of scipy.linalg.solveh_banded (p+1 rows)."""
    coef = np.array([1.0, -1.0]) if poles == 1 else np.array([1.0, -2.0, 1.0])
    k = coef.size
    # DᵀD = sum over the rows of D (one row per window of k samples) of cᵀc placed on that window
    ab = np.zeros((poles + 1, n))
    m = n - k + 1                       # number of rows of D
    for i in range(k):
        for j in range(i, k):
            v = r2 * coef[i] * coef[j]
            off = j - i                 # super-diagonal index
            # entries (s+i, s+j) for s = 0..m-1, stored at ab[poles - off, s+j]
            ab[poles - off, j:j + m] += v
    ab[poles] += 1.0
    return ab


def envelope(x: np.ndarray, fs: float, revolutions: np.ndarray, order: float, bw_hz: float, poles: int = 2) -> np.ndarray:
    """Complex envelope z(t) of one order at every sample: the order's own signal is 2·Re[z·e^{jθ}], its amplitude 2|z|,
    its RMS √2·|z|. `revolutions` is the shaft angle in revolutions at each sample."""
    x = np.asarray(x, dtype=np.float64)
    n = x.size
    if revolutions.shape != x.shape:
        raise ValueError("revolutions must have one value per sample")
    if not bw_hz > 0:
        raise ValueError("bandwidth must be positive")
    theta = (2.0 * np.pi * order) * revolutions
    base = x * np.exp(-1j * theta)
    # decimate the demodulated signal: the order is now near 0 Hz, its envelope within ±B/2
    fs_d_target = max(40.0 * bw_hz, 4.0 * bw_hz + 100.0)
    q = max(1, int(fs // fs_d_target))
    if q > 1:
        bd = resample_poly(base, 1, q)
    else:
        bd = base
    fs_d = fs / q
    r2 = weight(bw_hz, fs_d, poles) ** 2
    m = bd.size
    if m <= poles + 1:
        raise ValueError("signal too short for this bandwidth")
    ab = _difference_banded(m, poles, r2)
    zd = solveh_banded(ab, bd, lower=False, check_finite=False)
    if q > 1:
        z = resample_poly(zd, q, 1)[:n]
        if z.size < n:
            z = np.pad(z, (0, n - z.size), mode="edge")
    else:
        z = zd
    return z


def order_signal(z: np.ndarray, revolutions: np.ndarray, order: float) -> np.ndarray:
    """The order as a real signal in time: 2·Re[z·e^{jθ}]."""
    return 2.0 * np.real(z * np.exp(1j * (2.0 * np.pi * order) * revolutions))


def joint(x: np.ndarray, fs: float, revolutions: np.ndarray, orders: list, bw_hz: float, poles: int = 2,
          max_iter: int = 12, tol: float = 5e-3, on_envelope=None):
    """Several orders extracted together: the minimum of Σ_k (data + structural equations) with the data equation
    y ≈ Σ_k 2·Re[z_k·e^{jθ_k}] shared by all orders, reached by block Gauss-Seidel: each order in turn is solved by the
    single-order filter on the signal minus the other orders' current estimates, until no order changes by more than
    `tol` times the RMS of the signal (at most `max_iter` sweeps). Where two orders come close in frequency, the single-order
    filter reads their sum; here each keeps its own part.

    on_envelope(k, z) receives each order's final envelope (the last sweep), so only the real order signals are kept in
    memory (float32). Returns (sum of the order signals, the order signals, sweeps, last change / RMS of the signal)."""
    x = np.asarray(x, dtype=np.float64)
    n, k_n = x.size, len(orders)
    sig = np.zeros((k_n, n), dtype=np.float32)
    fit = np.zeros(n)
    scale = float(np.sqrt(np.mean(x * x))) or 1.0
    sweeps, change, last = 0, np.inf, False
    while True:
        # one order alone needs one pass; otherwise the last sweep is the one after convergence (or the limit)
        last = k_n == 1 or sweeps >= max_iter - 1 or change <= tol
        worst = 0.0
        for k, o in enumerate(orders):
            z = envelope(x - fit + sig[k], fs, revolutions, o, bw_hz, poles)
            s = order_signal(z, revolutions, o)
            if last and on_envelope is not None:
                on_envelope(k, z)
            del z
            d = s - sig[k]
            worst = max(worst, float(np.sqrt(np.mean(d * d))))
            fit += d
            sig[k] = s
        sweeps += 1
        change = worst / scale
        if last:
            break
    return fit, sig, sweeps, change
