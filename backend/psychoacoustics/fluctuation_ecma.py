"""
Fluctuation strength of ECMA-418-2 (4th ed., June 2025), clause 9: the Sottek Hearing Model.
Part of PySQA Web, licensed under the GNU Affero General Public License v3.0 (see LICENSE).

This is a NumPy port of ``fluctuation.py`` and ``hearing.py`` of ecma418-torch
(https://github.com/agrathwohl/ecma418-torch), which is under the MIT licence:

    Copyright 2026 Andrew A. Grathwohl

    Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
    documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
    rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
    persons to whom the Software is furnished to do so, subject to the following conditions:

    The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
    Software.

    THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
    WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
    COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
    OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

What changed in the port: PyTorch tensors became NumPy arrays (no gradients), the interpolation of clause 9.1.11 is SciPy's
``PchipInterpolator`` (which the original reproduces), and the blocks are processed in chunks. Formula numbers refer to the
standard. Two printed formulas are read as the mathematics requires, as in the original: (127) the phase term is
exp(-j*pi*f_n*(n1 + n2)); (144) the centroid uses the 0-based index k.

Three choices are not settled by the printed text. The original follows the print by default; this port follows the
reference implementation of the standard's authors (https://github.com/mlotinga/sottek-hearing-model, the one the other
ECMA-418-2 metrics of PySQA come from), because the printed values differ from it by a fraction of a percent:

    newton_cap = 0.2            step limit of Formula (152) (print: 2e-4 Hz)
    require_fundamental = True  clause 9.1.8 admits a harmonic order only if a component lies at its fundamental
    eps = 1e-12                 the epsilon of the formulae (print: machine epsilon)

Only a single channel (pascals) is supported. The result is the same dictionary as the original's, for one channel.
"""

from __future__ import annotations

import math

import numpy as np
from scipy import ndimage
from scipy.interpolate import PchipInterpolator

FS = 48000
P0 = 2e-5
N_BANDS = 53
DZ = 0.5
Z = np.arange(1, N_BANDS + 1, dtype=np.float64) * DZ  # 0.5 ... 26.5 Bark_HMS
DF0, C_BARK = 81.9289, 0.1618
FC = DF0 / C_BARK * np.sinh(C_BARK * Z)  # Formula (9)
BW = np.sqrt(DF0 ** 2 + (C_BARK * FC) ** 2)  # Formula (10)
ORDER = 5
EULER = (1.0, 11.0, 11.0, 1.0)  # Formula (15)

# Table 1: outer and middle/inner ear, (b0, b1, b2, a1, a2) per second-order section.
EAR_SOS = (
    (1.015896, -1.925299, 0.922118, -1.925299, 0.938014),
    (0.958943, -1.806088, 0.876439, -1.806088, 0.835382),
    (0.961372, -1.763632, 0.821788, -1.763632, 0.783160),
    (2.225804, -1.434650, -0.498204, -1.434650, 0.727599),
    (0.471735, -0.366092, 0.244145, -0.366092, -0.284120),
    (0.115267, 0.000000, -0.115267, -1.796003, 0.805838),
    (0.988029, -1.912434, 0.926132, -1.912434, 0.914161),
    (1.952238, 0.162320, -0.667994, 0.162320, 0.284244),
)

# Table 2 and Formula (23).
C_N = 0.0211964
ALPHA = 1.5
NU = (1.0, 0.6602, 0.0864, 0.6384, 0.0328, 0.4068, 0.2082, 0.3994, 0.6434)
PT = tuple(P0 * 10 ** (db / 20) for db in (15, 25, 35, 45, 55, 65, 75, 85))

# Table 3.
LTQ = np.array([
    0.3310, 0.1625, 0.1051, 0.0757, 0.0576, 0.0453, 0.0365, 0.0298, 0.0247, 0.0207, 0.0176,
    0.0151, 0.0131, 0.0115, 0.0103, 0.0093, 0.0086, 0.0081, 0.0077, 0.0074, 0.0073, 0.0072,
    0.0071, 0.0072, 0.0073, 0.0074, 0.0076, 0.0079, 0.0082, 0.0086, 0.0092, 0.0100, 0.0109,
    0.0122, 0.0138, 0.0157, 0.0172, 0.0180, 0.0180, 0.0177, 0.0176, 0.0177, 0.0182, 0.0190,
    0.0202, 0.0217, 0.0237, 0.0263, 0.0296, 0.0339, 0.0398, 0.0485, 0.0622,
], dtype=np.float64)

SB, SH = 65536, 16384  # block and hop of the segmentation (clause 9.1.1)
NK = 2048  # envelope block length at 1500 Hz
RS = 1500.0
DF = RS / NK
KMAX = 49  # k = 0..48, clause 9.1.4
C_F = 0.003840572
SKIP = 36  # l50 <= 35 discarded, clauses 9.1.12 and 9.1.14
MACHINE_EPS = float(np.finfo(np.float64).eps)
F_GRID = 0.25 * 2 ** ((np.arange(1, 17, dtype=np.float64) - 2) / 3)  # clause 9.1.5
MIN_SECONDS = 1.0  # shorter signals leave too few 50 Hz frames after the first 36 are discarded


class FluctuationInputError(ValueError):
    """The signal cannot be analysed (too short, or not finite)."""


# ── Front end (clause 5) ─────────────────────────────────────────────────────

def _safe_sqrt(x):
    return np.sqrt(np.where(x > 0, x, 0.0))


def _safe_pow(x, e):
    pos = x > 0
    return np.where(pos, np.where(pos, x, 1.0) ** e, 0.0)


def _fast_len(n: int) -> int:
    """Smallest 2^a 3^b 5^c >= n."""
    best = 1 << (n - 1).bit_length()
    p5 = 1
    while p5 < best:
        p35 = p5
        while p35 < best:
            m = p35
            while m < n:
                m *= 2
            best = min(best, m)
            p35 *= 3
        p5 *= 5
    return best


def _resample(x: np.ndarray, fs: int) -> np.ndarray:
    """Band-limited resampling to 48 kHz (clause 5.1.1, note 2), exact rational ratio, by the Fourier method."""
    if fs == FS:
        return x
    g = math.gcd(int(fs), FS)
    up, down = FS // g, int(fs) // g
    n = x.shape[-1]
    n_pad = -(-(n + 4096) // down) * down
    m = n_pad * up // down
    spec = np.fft.rfft(x, n_pad)
    if m > n_pad and n_pad % 2 == 0:
        spec = np.concatenate([spec[..., :-1], spec[..., -1:] / 2], -1)
    return (np.fft.irfft(spec, m) * (m / n_pad))[..., : -(-n * up // down)]


def _fade_in(x: np.ndarray) -> np.ndarray:
    """Formula (1)."""
    n = np.arange(240, dtype=np.float64)
    w = 0.5 - 0.5 * np.cos(math.pi * n / 240)
    return np.concatenate([x[..., :240] * w, x[..., 240:]], -1)


def _ear_response(omega: np.ndarray, soundfield: str) -> np.ndarray:
    zi = np.exp(-1j * omega)
    h = np.ones_like(zi)
    for b0, b1, b2, a1, a2 in EAR_SOS[2:] if soundfield == "diffuse" else EAR_SOS:
        h = h * (b0 + b1 * zi + b2 * zi * zi) / (1 + a1 * zi + a2 * zi * zi)
    return h


def _band_response(omega: np.ndarray, band: int) -> np.ndarray:
    """DTFT of the real band-pass impulse response 2*Re(h_LP[n] e^{j w0 n}), Formulae (11), (12), in closed form."""
    tau = math.comb(2 * ORDER - 2, ORDER - 1) / 2 ** (2 * ORDER - 1) / float(BW[band])
    d = math.exp(-1.0 / (FS * tau))
    c = (1 - d) ** ORDER / sum(e * d ** (i + 1) for i, e in enumerate(EULER))
    w0 = 2 * math.pi * float(FC[band]) / FS

    def g(w):
        zi = np.exp(-1j * w)
        num = sum(e * d ** (i + 1) * zi ** (i + 1) for i, e in enumerate(EULER))
        return c * num / (1 - d * zi) ** ORDER

    return g(omega - w0) + np.conj(g(-omega - w0))


def _segment_times(n: int, sb: int, sh: int) -> np.ndarray:
    n_reg = (n - sb) // sh + 1
    t = np.arange(n_reg, dtype=np.float64) * sh / FS
    if (n_reg - 1) * sh + sb < n:
        t = np.concatenate([t, [(n - sb) / FS]])
    return t


def _segment(x: np.ndarray, sb: int, sh: int) -> np.ndarray:
    """Clause 5.1.5.2: blocks of sb every sh, plus a last block with the final sb samples when a remainder is left."""
    n = x.shape[-1]
    n_reg = (n - sb) // sh + 1
    blocks = np.lib.stride_tricks.sliding_window_view(x, sb, axis=-1)[..., ::sh, :][..., :n_reg, :]
    if (n_reg - 1) * sh + sb < n:
        blocks = np.concatenate([blocks, x[..., None, n - sb:]], -2)
    return blocks


def _envelope(blocks: np.ndarray, decim: int = 32) -> np.ndarray:
    """|analytic signal| of each block at samples 0, 32, 64, ... (Formula (119)), the analytic spectrum folded to the decimated length."""
    sb = blocks.shape[-1]
    half = sb // 2
    xb = np.fft.rfft(blocks)
    folded = 2 * xb[..., :half].reshape(*xb.shape[:-1], decim // 2, sb // decim).sum(-2)
    folded = np.concatenate([folded[..., :1] - xb[..., :1] + xb[..., half:], folded[..., 1:]], -1)
    return np.abs(np.fft.ifft(folded)) / decim


def _band_envelopes(x: np.ndarray, soundfield: str):
    """Envelopes (C, L, 53, NK) of the 53 auditory bands, and the block times, for x (C, n) at 48 kHz, faded in and zero-padded by SB."""
    c, n = x.shape
    nfft = _fast_len(n + 65536)  # the tail of the filter impulse responses beyond 2^16 samples is negligible
    omega = 2 * math.pi * np.arange(nfft // 2 + 1, dtype=np.float64) / nfft
    spec = np.fft.rfft(x, nfft) * _ear_response(omega, soundfield)
    t = _segment_times(n - SB + SB, SB, SH)
    env = np.empty((c, len(t), N_BANDS, NK), dtype=np.float64)
    for band in range(N_BANDS):
        y = np.fft.irfft(spec * _band_response(omega, band), nfft)[..., :n]
        env[:, :, band, :] = _envelope(_segment(y, SB, SH))
    return env, t


# ── Clause 9 ─────────────────────────────────────────────────────────────────

def _moving_median(x: np.ndarray, n: int) -> np.ndarray:
    """Centred moving median of odd length n along the last axis; near the ends the window shrinks to the samples that exist."""
    h = n // 2
    t = x.shape[-1]
    out = np.empty_like(x)
    if t <= 2 * h:
        for i in range(t):
            out[..., i] = np.median(x[..., max(0, i - h): min(t, i + h + 1)], axis=-1)
        return out
    out[:] = ndimage.median_filter(x, size=(1,) * (x.ndim - 1) + (n,), mode="nearest")
    for i in range(h):
        out[..., i] = np.median(x[..., : i + h + 1], axis=-1)
        out[..., t - 1 - i] = np.median(x[..., t - 1 - i - h:], axis=-1)
    return out


def _round(x):
    """Nearest integer, ties away from zero (note 42)."""
    return np.sign(x) * np.floor(np.abs(x) + 0.5)


def _analysis_windows(env: np.ndarray, chunk: int = 1024):
    """Clause 9.1.3 for envelopes (M, 2048): first and last index of the rectangular analysis window and whether the block is usable."""
    if env.shape[0] > chunk:
        parts = [_analysis_windows(env[i:i + chunk], chunk) for i in range(0, env.shape[0], chunk)]
        return tuple(np.concatenate(p) for p in zip(*parts))
    m, n = env.shape
    idx = np.arange(n)
    ps = np.round(_moving_median(env, 33) * 1e8) / 1e8
    pw = ps * ((idx >= 64) & (idx <= n - 1 - 64))
    pmax = pw.max(-1)
    thr = (np.round(0.01 * pmax * 1e8) / 1e8)[:, None]
    above = pw >= thr
    n1 = np.where(above, idx, n).min(-1)
    n2 = np.where(above, idx, -1).max(-1)
    quiet = ~above & (idx >= n1[:, None]) & (idx <= n2[:, None])
    cs = np.cumsum(quiet, -1)
    run = cs - np.maximum.accumulate(np.where(~quiet, cs, 0), axis=-1)
    qe = run.argmax(-1)  # (9.1.3.4) longest quieter period, first on ties
    qlen = run.max(-1)
    qb = qe - qlen + 1
    found = qlen > 320
    keep_left = (qb - n1) > (n2 - qe)  # (9.1.3.5)
    n2 = np.where(found & keep_left, qb - 64, n2)
    n1 = np.where(found & ~keep_left, qe + 64, n1)
    ok = (pmax > 5e-6) & (n2 - n1 + 1 >= 320) & (n2 >= 511)  # (9.1.3.2), (9.1.3.6)
    # (9.1.3.6) relative standard deviation of the linear-regression residuals
    sel = (idx >= n1[:, None] + 10) & (idx <= n2[:, None] - 10)
    c = np.maximum(sel.sum(-1), 3).astype(np.float64)
    t = idx.astype(np.float64)
    tm = (t * sel).sum(-1) / c
    ym = (pw * sel).sum(-1) / c
    dt = (t - tm[:, None]) * sel
    slope = (dt * (pw - ym[:, None])).sum(-1) / np.maximum((dt ** 2).sum(-1), 1)
    resid = (pw - ym[:, None] - slope[:, None] * (t - tm[:, None])) * sel
    rstd = np.sqrt((resid ** 2).sum(-1) / (c - 1))
    ok &= (ym != 0) & (rstd >= 1e-3 * np.abs(ym))
    return n1, n2, ok


def _window_response(f, s, length):
    """Formula (127): DFT bins k = 0..48 of exp(j 2 pi f n / 1500) over the window, for rates f (M, J)."""
    fn = np.arange(KMAX, dtype=np.float64) / NK - f[..., None] / RS
    lng = length[:, None, None]
    return np.exp(-1j * math.pi * fn * s[:, None, None]) * (lng * np.sinc(fn * lng) / np.sinc(fn))


def _solve(a, b):
    try:
        return np.linalg.solve(a, b[..., None])[..., 0]
    except np.linalg.LinAlgError:
        return (np.linalg.pinv(a) @ b[..., None])[..., 0]


def _hsa(f, on, spec, phi, s, length):
    """Formulae (123)-(135): least-squares fit of a constant plus one line pair per rate in f (M, J) where `on`, to the spectrum bins
    k < K_L. Returns the constant, the two-sided complex line amplitudes (M, J), and the error."""
    m, j = f.shape
    fz = np.where(on, f, 0.0)
    k_l = np.clip(_round(fz.max(-1) / DF) + 8, 17, KMAX)  # (125)
    kmask = (np.arange(KMAX) < k_l[:, None]).astype(np.float64)
    w0 = _window_response(np.zeros_like(f[:, :1]), s, length)
    wp, wm = _window_response(fz, s, length), _window_response(-fz, s, length)
    onb = on[..., None]
    basis = np.concatenate([w0, np.where(onb, wp + wm, 0), np.where(onb, 1j * (wp - wm), 0)], 1) * kmask[:, None]
    br, bi = basis.real, basis.imag
    a = br @ br.transpose(0, 2, 1) + bi @ bi.transpose(0, 2, 1)  # (131)
    b = (br @ spec.real[..., None] + bi @ spec.imag[..., None])[..., 0]  # (134)
    off = np.concatenate([np.zeros_like(on[:, :1]), ~on, ~on], 1)
    x = _solve(a + off[..., None] * np.eye(a.shape[-1]), b)
    err = (phi * kmask).sum(-1) - (b * x).sum(-1)  # (135) at the solution
    return x[:, 0], x[:, 1:1 + j] + 1j * x[:, 1 + j:], err


def _hsa1(f, spec, phi, s, length):
    """One line pair at each of the rates f (M, R): returns (const, line, error), each (M, R)."""
    m, r = f.shape
    spec, phi, s, length = (np.repeat(v, r, axis=0) for v in (spec, phi, s, length))
    c, p, e = _hsa(f.reshape(-1, 1), np.ones((m * r, 1), dtype=bool), spec, phi, s, length)
    return c.reshape(m, r), p.reshape(m, r), e.reshape(m, r)


def _weight_lh(f, fc):
    """Formula (148)."""
    fm = 4.8659
    fs = np.where(f > 0, f, 1.0)
    u = fs / fm - fm / fs
    band = 1 / (1 + 0.092623 * np.abs(np.log2(fc / 1000)) ** 1.24)
    g = np.where(fs <= fm, 1 / (1 + (u * 0.33048) ** 2) ** 0.85902, band / (1 + (u * 0.21792) ** 2) ** 4.6728)
    return np.where(f > 0, g, 0.0)


def _local_maxima(phi, cap):
    """Strict local maxima of phi (M, 49) at k = 1..47 at or above `cap` (M,), ascending, as (indices (M, 24), valid)."""
    pk = np.zeros(phi.shape, dtype=bool)
    pk[:, 1:-1] = (phi[:, 1:-1] > phi[:, :-2]) & (phi[:, 1:-1] > phi[:, 2:])
    pk &= phi >= cap[:, None]
    k = np.sort(np.where(pk, np.arange(KMAX), KMAX), -1)[:, :24]
    return np.minimum(k, KMAX - 2), k < KMAX


def _loudness_nonlinearity(p):
    """Formula (23), specific loudness from an RMS pressure in Pa."""
    out = C_N * p / P0
    for i, pt in enumerate(PT):
        out = out * (1 + (p / pt) ** ALPHA) ** ((NU[i + 1] - NU[i]) / ALPHA)
    return out


def _block_fluctuation(spec, s, length, band, newton_cap, require_fundamental, eps):
    """Clauses 9.1.5-9.1.10 for M usable blocks: spectrum bins (M, 49), window sum n1+n2 and length, band index (M,).
    Returns A-hat (157), the harmonic-complex power (159) and N'_HSA (161), each (M,)."""
    m = spec.shape[0]
    rows_m = np.arange(m)
    phi = spec.real ** 2 + spec.imag ** 2  # (122)
    fc = FC[band]
    args = (spec, phi, s, length)

    # 9.1.5: prominent spectral line pairs.
    km, on_m = _local_maxima(phi, np.maximum(0.001 * phi[:, 0], 0.15))  # (143)
    nb = np.stack([np.take_along_axis(phi, km + d, -1) for d in (-1, 0, 1)], -1)
    den = np.where(on_m, nb.sum(-1), 1.0)
    fp = ((km[..., None] + np.array([-1, 0, 1])) * nb).sum(-1) / den * DF  # (144)
    fp = np.where(on_m, fp, 0.0)
    _, _, e_grid = _hsa1(np.broadcast_to(F_GRID, (m, F_GRID.size)).copy(), *args)
    is_min = np.zeros(e_grid.shape, dtype=bool)
    is_min[:, 1:-1] = (e_grid[:, 1:-1] < e_grid[:, :-2]) & (e_grid[:, 1:-1] < e_grid[:, 2:])
    has_min = is_min.any(-1)
    f_min = F_GRID[np.where(is_min, e_grid, np.inf).argmin(-1)]
    dup = on_m & (np.abs(f_min[:, None] - fp) < 1.25 * DF) & has_min[:, None]  # (145)
    f1 = np.concatenate([fp, f_min[:, None]], 1)
    on1 = np.concatenate([on_m & ~dup, has_min[:, None]], 1)
    on2 = np.concatenate([on_m, np.zeros((m, 1), dtype=bool)], 1)
    _, p1, e1 = _hsa(f1, on1, *args)
    _, p2, e2 = _hsa(f1, on2, *args)
    use2 = (~has_min | (dup.any(-1) & (e2 < e1)))[:, None]
    on = np.where(use2, on2, on1)
    p = np.where(use2, p2, p1)
    amp = p.real ** 2 + p.imag ** 2
    on = on & (amp > 0.05 * np.where(on, amp, 0.0).max(-1, keepdims=True))  # (146)
    live = on.any(-1)

    # 9.1.6, 9.1.7: weighted power spectrum and fine tuning of its maximum.
    fcb = fc[:, None]
    at = amp * _weight_lh(f1, fcb)  # (147)
    i_max = np.where(on, at, -np.inf).argmax(-1)
    x0 = np.where(live, f1[rows_m, i_max], 1.0)
    x = x0.copy()
    active = np.nonzero(live)[0]  # rows that are not live are discarded at the end whatever x is
    for _ in range(40):
        if active.size == 0:
            break
        sub = tuple(a[active] for a in args)
        xa = x[active]
        _, _, e = _hsa1(np.stack([xa - 1e-5, xa, xa + 1e-5], -1), *sub)
        d1 = (e[:, 2] - e[:, 0]) / 2e-5  # (149)
        d2 = (e[:, 2] - 2 * e[:, 1] + e[:, 0]) / 1e-10  # (150)
        dx = 0.25 * np.sign(d1) * np.minimum(np.abs(d1) / (np.abs(d2) + eps), newton_cap)
        x[active] = xa - dx  # (151), (152)
        active = active[np.abs(dx) > 1e-7]
    tuned = np.abs(x - x0) <= 1.25 * DF
    f_opt = np.where(tuned, x, x0)
    _, p_opt, _ = _hsa1(f_opt[:, None], *args)
    first = (np.arange(f1.shape[1]) == i_max[:, None]) & tuned[:, None]
    f1 = np.where(first, f_opt[:, None], f1)
    p = np.where(first, p_opt, p)
    live = live & (f_opt >= 0.125)
    f_opt = np.where(live, f_opt, 1.0)
    at = (p.real ** 2 + p.imag ** 2) * _weight_lh(f1, fcb)

    # 9.1.8: harmonic analysis over assumed orders 1..3 of f_opt.
    orders = np.arange(1, 4, dtype=np.float64)
    fund = f_opt[:, None, None] / orders[:, None]  # (M, 3, 1)
    r = _round(f1[:, None, :] / fund)
    r = np.where(r > 5, 0.0, r)  # (153)
    dev = np.abs(f1[:, None, :] / (np.where(r > 0, r, 1) * fund) - 1)
    mem = on[:, None, :] & (r > 0) & (dev < 0.04)  # (154)
    if require_fundamental:
        mem &= (mem & (r == 1)).any(-1, keepdims=True)
    energy = np.where(mem, at[:, None, :], 0.0).sum(-1)  # (155)
    o_max = energy.argmax(-1)
    r_max = r[rows_m, o_max]
    m_max = mem[rows_m, o_max]
    present = np.stack([(m_max & (r_max == h)).any(-1) for h in range(1, 6)], -1)
    f_fund = f_opt / (o_max + 1)  # (156)
    rates = f_fund[:, None] * np.arange(1, 6, dtype=np.float64)
    c_h, p_h, _ = _hsa1(rates, *args)
    n_present = np.maximum(present.sum(-1), 1)
    const = np.where(present, c_h, 0.0).sum(-1) / n_present
    a_h = np.where(present, p_h.real ** 2 + p_h.imag ** 2, 0.0)
    at_h = a_h * _weight_lh(rates, fcb)

    # 9.1.9, 9.1.10.
    sum_at = at_h.sum(-1)
    cog = (rates * at_h).sum(-1) / (sum_at + eps)
    a_hat = (1 + 0.79577 * _safe_pow(np.abs(cog - f_opt), 0.43461)) * sum_at  # (157), (158)
    power = const ** 2 + 2 * a_h.sum(-1)
    n_hsa = np.maximum(_loudness_nonlinearity(_safe_sqrt(0.5 * power)) - LTQ[band], 0.0)  # (160), (161)
    zero = np.zeros_like(a_hat)
    return np.where(live, a_hat, zero), np.where(live, power, zero), np.where(live, n_hsa, zero)


def _calibrate(est, c, median_len):
    """Formulae (163)-(167): band-distribution exponent and calibration, est (C, T, 53) >= 0."""
    rms = _safe_sqrt((est ** 2).mean(-1))
    b = _moving_median(rms / (est.mean(-1) + MACHINE_EPS), median_len)  # (165)
    e = 0.37106 * (np.tanh(1.6407 * (b - 2.5804)) + 1) * 0.5 + 0.58449
    return c * _safe_pow(est, e[..., None])


def _smooth(x, tau_rise, tau_fall):
    """Formula (168): first-order low-pass along axis -2 at 50 Hz, rise and fall constants chosen per sample."""
    a_r, a_f = math.exp(-1 / (50 * tau_rise)), math.exp(-1 / (50 * tau_fall))
    out = np.empty_like(x)
    out[..., 0, :] = x[..., 0, :]
    for t in range(1, x.shape[-2]):
        xt, prev = x[..., t, :], out[..., t - 1, :]
        a = np.where(xt >= prev, a_r, a_f)
        out[..., t, :] = xt * (1 - a) + prev * a
    return out


def fluctuation_strength(x, fs, soundfield: str = "free", newton_cap: float = 0.2, require_fundamental: bool = True,
                         eps: float = 1e-12, chunk: int = 1024) -> dict:
    """ECMA-418-2 fluctuation strength of `x`, sound pressure in Pa, shape (n,), sampled at `fs` (any rate).

    Returns a dict: "specific" F'(l50, z) (T, 53) in vacil/Bark_HMS, "specific_avg" (53,) its time average, "time_dependent"
    F(l50) (T,) in vacil, "single" the 90th-percentile value in vacil, "time" the 50 Hz time axis (T,) and "band_centre_freqs".
    `soundfield` is "free" or "diffuse"."""
    x = np.asarray(x, dtype=np.float64)
    if x.ndim == 2:
        x = x.mean(axis=0 if x.shape[0] <= 2 else 1)
    x = x.ravel()
    if not np.all(np.isfinite(x)):
        raise FluctuationInputError("the signal has NaN or infinite values")
    if x.size < MIN_SECONDS * fs:
        raise FluctuationInputError(f"the signal is too short: {x.size / fs:.2f} s, the minimum is {MIN_SECONDS:g} s")

    xp = _fade_in(_resample(x[None], fs))
    n = xp.shape[-1]
    xp = np.pad(xp, ((0, 0), (SB, 0)))
    env, t = _band_envelopes(xp, soundfield)
    c, nl = env.shape[:2]
    flat = env.reshape(-1, NK)
    n1, n2, ok = _analysis_windows(flat)
    use = np.nonzero(ok)[0]
    idx = np.arange(NK)
    fl = flat[use]
    win = ((idx >= n1[use, None]) & (idx <= n2[use, None])).astype(np.float64)
    spec = np.fft.rfft(fl * win)[:, :KMAX]  # (121)
    del env, flat, fl, win
    s = (n1 + n2)[use].astype(np.float64)
    length = (n2 - n1 + 1)[use].astype(np.float64)
    band = np.tile(np.arange(N_BANDS), c * nl)[use]
    out = np.zeros((3, use.size))
    for i in range(0, use.size, chunk):
        sl = slice(i, i + chunk)
        out[:, sl] = np.stack(_block_fluctuation(spec[sl], s[sl], length[sl], band[sl], newton_cap, require_fundamental, eps))
    full = np.zeros((3, c * nl * N_BANDS))
    full[:, use] = out
    a_hat, power, n_hsa = full.reshape(3, c, nl, N_BANDS)
    n_max = n_hsa.max(-1, keepdims=True)
    a = a_hat * NK * n_hsa ** 2 / ((n_max + eps) * (power + eps))  # (159)
    a = np.where(a >= 5.2519, a, 0.0)
    t50 = np.arange(n * 50 // FS + 1, dtype=np.float64) / 50
    est = np.maximum(PchipInterpolator(t, a, axis=1)(t50), 0.0)  # (C, T, 53)
    spec_f = _smooth(_calibrate(est, C_F, 71), 0.75, 0.75)  # (163)-(168)

    total = DZ * spec_f.sum(-1)  # (169)
    return {
        "specific": spec_f[0],
        "specific_avg": spec_f[0, SKIP:, :].mean(-2),
        "time_dependent": total[0],
        "single": float(np.quantile(total[0, SKIP:], 0.9)),
        "time": np.arange(total.shape[-1], dtype=np.float64) / 50,
        "band_centre_freqs": FC.copy(),
    }
