"""
Extension of a finite recording past its ends, for filters that need a lead-in and a tail.

A recording starts and ends abruptly; a filter that sees the bare ends rings, and in the low 1/3-octave bands that
ringing can read far above the real content (a 94 dB tone at 1 kHz read 57-67 dB in the 20 Hz band, depending
only on the tone's phase at the first sample). Reflecting the signal keeps its value and slope at the join but
flips its curvature, which leaks as much. Here each end is continued by linear prediction (Burg's method, order
32, from the nearest 4096 samples, roots pulled to radius 0.99995): a tone or a narrow resonance goes on as itself, noise decays smoothly. The
prediction is crossfaded over the whole extension into the odd reflection (whose 2*x0 offset is faded out), so
far from the join the filter still sees the signal's own spectrum and starts settled.
"""
from __future__ import annotations

import numpy as np
import scipy.signal as sp

ORDER = 32
SPAN = 4096
SHRINK = 0.99995     # bandwidth expansion: every root of the predictor is moved to at most this radius (a pure tone puts
                     # roots on the unit circle, and rounding can push one outside: the prediction then grows without bound)


def burg(x: np.ndarray, order: int) -> np.ndarray:
    """Prediction-error filter [1, a1, ..., ap] by Burg's method (minimum phase, so the prediction is stable)."""
    x = np.asarray(x, dtype=np.float64)
    f = x[1:].copy()
    b = x[:-1].copy()
    a = np.array([1.0])
    e0 = float(x @ x) / max(len(x), 1)
    for _ in range(order):
        den = float(f @ f + b @ b) * (1.0 + 1e-9)
        if den <= 0.0 or len(f) < 2 or den / (2 * len(f)) < 1e-9 * e0:
            break                     # predicted to 90 dB already (a pure tone): more poles would only model rounding
        k = -2.0 * float(f @ b) / den
        a = np.concatenate([a, [0.0]])
        a = a + k * a[::-1]
        f, b = (f + k * b)[1:], (b + k * f)[:-1]
    return a


def predict(x: np.ndarray, n: int, order: int = ORDER, span: int = SPAN) -> "np.ndarray | None":
    """Continue *x* forward by *n* samples by linear prediction from its last *span* samples (None if it cannot)."""
    seg = np.asarray(x[-min(len(x), span):], dtype=np.float64)
    mu = float(seg.mean())
    s = seg - mu
    p = min(order, len(s) // 4)
    if p < 1 or not np.any(s):
        return None
    a = burg(s, p)
    r = float(np.max(np.abs(np.roots(a)))) if len(a) > 1 else 0.0
    a = a * (SHRINK / max(r, SHRINK)) ** np.arange(len(a))      # scales every root: none above SHRINK
    zi = sp.lfiltic([1.0], a, s[::-1][:len(a) - 1])
    y, _ = sp.lfilter([1.0], a, np.zeros(n), zi=zi)
    if not np.all(np.isfinite(y)) or np.max(np.abs(y)) > 4.0 * np.max(np.abs(s)):
        return None                                              # did not behave: the caller keeps the reflection
    return y + mu


def odd_reflection(x: np.ndarray, n_pad: int) -> np.ndarray:
    """Odd reflection by n_pad samples at both ends, its 2*x0 offset faded out with a raised cosine (n_pad < len(x))."""
    k = np.arange(n_pad, 0, -1)                                  # distance from the join, far end first
    w = np.cos(0.5 * np.pi * k / (n_pad + 1)) ** 2               # 1 at the join, 0 far away
    head = -x[k] + 2.0 * x[0] * w
    tail = -x[-1 - k[::-1]] + 2.0 * x[-1] * w[::-1]
    return np.concatenate([head, x, tail])


def extend(x: np.ndarray, n_pad: int) -> np.ndarray:
    """*x* with n_pad samples added at both ends (n_pad < len(x)): prediction at the join, reflection far away."""
    x = np.asarray(x, dtype=np.float64)
    n = len(x)
    if n_pad < 1:
        return x.copy()
    out = odd_reflection(x, n_pad)
    w = np.cos(0.5 * np.pi * np.arange(1, n_pad + 1) / (n_pad + 1)) ** 2    # 1 next to the join -> 0
    tail = predict(x, n_pad)
    head = predict(x[::-1], n_pad)
    if tail is not None:
        out[n_pad + n:] = w * tail + (1.0 - w) * out[n_pad + n:]
    if head is not None:
        out[:n_pad] = w[::-1] * head[::-1] + (1.0 - w[::-1]) * out[:n_pad]
    return out
