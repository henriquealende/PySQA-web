"""1/3-octave band analysis according to IEC 61260-1 (class 1 filters, base-10 frequency ratio).

Method
------
* Base 10: G = 10^(3/10), exact mid-band frequencies fm = 1000 * 10^(k/10) Hz (k = -17 ... +13 gives
  the 31 bands 20 Hz ... 20 kHz) and band edges f1,2 = fm * G^(-/+1/6). The nominal centres of ISO 266
  (20, 25, 31.5 ...) are kept as labels.
* Every band is a 6th-order Butterworth band-pass (SOS form, bilinear design with pre-warped edges; the -3 dB bandwidth is
  slightly narrower than the nominal one, see `design_edges_hz`) applied forward only (`sosfilt`): the squared magnitude of a zero-phase
  `sosfiltfilt` doubles the attenuation (-6 dB at the band edge) and is not what the standard describes.
* Multirate: a band is filtered at a sample rate between about 10 and 20 times its mid-band frequency. The signal is
  decimated by a cascade of factor-2 stages (linear-phase FIR with a Kaiser window, more than 100 dB of rejection),
  so low bands stay numerically stable and keep the shape of the analogue prototype. Bands in the top octave of a low
  sample rate are filtered after interpolating by 2, so the bilinear-transform warping near Nyquist does not
  push the response outside the class 1 limits.
* Start-up: a forward-only filter starts from rest. A lead-in made by even reflection of the beginning of the
  signal (long enough for the filter to settle) is filtered first and discarded, so a stationary signal gives the
  same level at the start as in the middle. The level is the RMS of the filtered signal over the whole section.
"""
from __future__ import annotations

from typing import Dict, List, Optional, Sequence, Tuple

import numpy as np
from scipy import signal as sp

G10 = 10.0 ** 0.3                    # octave frequency ratio, base 10 (IEC 61260-1, 5.2)
ORDER = 3                            # butter(N=3) band-pass = 6th-order filter
K_RANGE = range(-17, 14)             # 31 bands: 19.95 Hz ... 19.95 kHz

# Nominal centres (ISO 266), same order as K_RANGE
NOMINAL_CENTRES_HZ = [
    20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160,
    200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
    2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
]

_TARGET_RATIO = 12.0                 # target fs_band / fm


def exact_centres_hz() -> List[float]:
    """Exact mid-band frequencies, base 10: fm = 1000 * G^(k/3) with G = 10^(3/10)."""
    return [1000.0 * G10 ** (k / 3.0) for k in K_RANGE]


def band_edges_hz(fm: float) -> Tuple[float, float]:
    """Lower and upper band-edge frequencies (IEC 61260-1, 5.4): fm * G^(-/+1/6)."""
    return fm * G10 ** (-1.0 / 6.0), fm * G10 ** (1.0 / 6.0)


# Half-band style low-pass for the factor-2 stages: 127 taps, Kaiser beta 12 (about 115 dB of rejection), centre
# of the transition at 0.215 of the input rate, stop-band from 0.245. Everything the next stage could still
# see above the new Nyquist frequency (0.25 of the input rate) is rejected, so no aliased copy of a strong
# component lands in a low band; the pass-band reaches 0.185 of the input rate, far above any band read there.
_H2 = sp.firwin(127, 0.43, window=("kaiser", 12.0))


# Interpolation by 2 (bands in the top octave of the sample rate): pass-band up to 0.233 of the output rate,
# stop-band from 0.267 (the image of the content just below Nyquist), 255 taps.
def _h_up(u: int) -> np.ndarray:
    return sp.firwin(128 * u - 1, 1.0 / u, window=("kaiser", 9.0))


_H_UP = {2: _h_up(2), 4: _h_up(4)}


def _decimate2(x: np.ndarray) -> np.ndarray:
    return sp.resample_poly(x, 1, 2, window=_H2, padtype="line")


def _plan(fm: float, fs: float) -> int:
    """Rate plan of the band centred at *fm*: q > 0 decimates by 2^q, q < 0 interpolates by 2^-q, 0 filters at fs.

    The band filter runs at 12 to 24 times fm when the signal can be decimated; above fs/12 it runs at the sample rate
    itself while fs/fm is at least 9 and at 2 or 4 times it above that, so the warping of the bilinear transform near
    Nyquist keeps the response inside the class 1 limits.
    """
    ratio = fs / fm
    if ratio >= _TARGET_RATIO:
        return int(np.floor(np.log2(ratio / _TARGET_RATIO)))
    if ratio >= 9.0:
        return 0
    return -1 if ratio >= 4.5 else -2


_NARROW = 0.6      # fraction of the noise-bandwidth correction applied (see design_edges_hz)


def design_edges_hz(fm: float) -> Tuple[float, float]:
    """-3 dB edges of the Butterworth filter of the band centred at *fm* (geometric centre kept at fm).

    A Butterworth filter of order N has a noise bandwidth (pi/2N)/sin(pi/2N) times its -3 dB bandwidth (4.7 % for N = 3,
    0.2 dB): with the -3 dB points on the nominal band edges, the bands of white noise would add up 0.2 dB high. Narrowing
    the filter by the whole factor (ANSI S1.11) makes the effective bandwidth exact but a tone on a band edge then
    reads 0.65 dB low in the sum of its two neighbours. 60 % of the correction splits the difference: white noise sums
    0.08 dB high, a tone at an edge 0.37 dB low (the power ripple of the filter bank is -0.37 ... +0.23 dB).
    """
    f1, f2 = band_edges_hz(fm)
    qr = fm / (f2 - f1)
    qd = ((np.pi / (2 * ORDER)) / np.sin(np.pi / (2 * ORDER))) ** _NARROW * qr
    alpha = (1.0 + np.sqrt(1.0 + 4.0 * qd * qd)) / (2.0 * qd)
    return fm / alpha, fm * alpha


def _design(fm: float, fs: float) -> np.ndarray:
    f1, f2 = design_edges_hz(fm)
    return sp.butter(ORDER, [f1, f2], btype="bandpass", fs=fs, output="sos")


def _settle_s(fm: float) -> float:
    f1, f2 = band_edges_hz(fm)
    return 14.0 / (f2 - f1) + 0.01              # the start-up transient of the 6th-order filter is below -75 dB after about 14 / bandwidth


def _odd_ext(x: np.ndarray, n_pad: int) -> np.ndarray:
    """Extend *x* by n_pad samples at both ends, continuous in value and slope at the joins.

    Odd reflection (2*x0 - x[k], what sosfiltfilt uses) is smooth at the join but carries a DC offset of 2*x0 over
    the whole extension; the step where the offset ends leaks into the lowest bands (about -40 dB). Even reflection has
    no offset but a kink at the join, which leaks as much. Here the offset is faded out with a raised cosine
    (zero slope at the join): value and slope stay continuous, and the fade is far below the lowest band.
    """
    k = np.arange(n_pad, 0, -1)                                  # distance from the join, far end first
    w = np.cos(0.5 * np.pi * k / (n_pad + 1)) ** 2               # 1 at the join, 0 far away
    head = -x[k] + 2.0 * x[0] * w
    tail = -x[-1 - k[::-1]] + 2.0 * x[-1] * w[::-1]
    return np.concatenate([head, x, tail])


def band_rms(x: np.ndarray, fs: int, nominal: Optional[Sequence[float]] = None) -> Dict[float, Optional[float]]:
    """RMS of *x* in each 1/3-octave band, keyed by nominal centre frequency.

    Bands whose upper edge is not below 0.98 of the Nyquist frequency are None. Only the bands in
    *nominal* are computed when it is given.
    """
    x = np.asarray(x, dtype=np.float64)
    n = len(x)
    want = set(nominal) if nominal is not None else None
    todo = []
    for label, fm in zip(NOMINAL_CENTRES_HZ, exact_centres_hz()):
        if want is not None and label not in want:
            continue
        if band_edges_hz(fm)[1] >= fs / 2.0 * 0.98 or n < 8:
            todo.append((label, fm, None))
        else:
            todo.append((label, fm, _plan(fm, fs)))
    out: Dict[float, Optional[float]] = {label: None for label, _, _ in todo}
    live = [t for t in todo if t[2] is not None]
    if not live:
        return out

    # One lead-in and one tail (even reflection) for every band, long enough for the slowest one, a multiple of the
    # largest decimation factor so that it maps to a whole number of samples at every rate.
    q_max = max(0, max(q for _, _, q in live))
    step = 2 ** q_max
    pad = int(np.ceil(max(_settle_s(fm) for _, fm, _ in live) * fs / step)) * step
    pad = min(pad, ((n - 2) // step) * step)
    xp = _odd_ext(x, pad) if pad >= step else x
    pad = pad if pad >= step else 0

    # Bands from the highest to the lowest: the decimation chain only moves forward and one decimated copy is kept.
    live.sort(key=lambda t: t[2])
    cur_q, cur = 0, xp
    for label, fm, q in live:
        fs_b = fs / (2.0 ** q)
        sos = _design(fm, fs_b)
        a = int(round(pad * 2.0 ** (-q)))
        m = int(round(n * 2.0 ** (-q)))
        if q < 0:
            out[label] = _rms_upsampled(xp, sos, pad, n, 2 ** -q)
            continue
        while cur_q < q:
            cur = _decimate2(cur)
            cur_q += 1
        z = sp.sosfilt(sos, cur)[a:a + m]
        out[label] = float(np.sqrt(np.mean(z * z)))
    return out


def _rms_upsampled(xp: np.ndarray, sos: np.ndarray, pad: int, n: int, u: int, block: int = 1 << 15, ctx: int = 128) -> float:
    """RMS of the band output for a band filtered after interpolation by *u*, in blocks (constant memory)."""
    zi = np.zeros((sos.shape[0], 2))
    acc = 0.0
    cnt = 0
    a0, a1 = u * pad, u * (pad + n)                   # analysis window at the raised rate
    for s0 in range(0, len(xp), block):
        c0, c1 = max(0, s0 - ctx), min(len(xp), s0 + block + ctx)
        up = sp.resample_poly(xp[c0:c1], u, 1, window=_H_UP[u], padtype="line")
        up = up[u * (s0 - c0): u * (s0 - c0) + u * (min(s0 + block, len(xp)) - s0)]
        y, zi = sp.sosfilt(sos, up, zi=zi)
        lo, hi = max(a0, u * s0), min(a1, u * s0 + len(y))
        if hi > lo:
            seg = y[lo - u * s0: hi - u * s0]
            acc += float(np.dot(seg, seg))
            cnt += len(seg)
    return float(np.sqrt(acc / max(cnt, 1)))


def band_levels_db(x: np.ndarray, fs: int, calibrated: bool) -> List[Optional[float]]:
    """Level in each of the 31 bands: dB re 20 uPa when *x* is in Pa, dB re full scale (RMS) otherwise."""
    rms = band_rms(x, fs)
    ref = 20e-6 if calibrated else 1.0
    return [None if rms[c] is None else round(float(20.0 * np.log10(rms[c] / ref + 1e-12)), 2)
            for c in NOMINAL_CENTRES_HZ]
