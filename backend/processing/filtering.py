"""
Filtering module
================
Applies frequency-selective filters to a signal.

Supported filter types (matching the UI combo-box labels):
    Band-pass, Low-pass, High-pass, Band-reject, Octave band

Octave-band equalizer gains (from OctaveEqualizerDialog) are applied as
a set of cascaded second-order sections derived from standard octave-band
centre frequencies.

Typical usage
-------------
>>> from processing.filtering import apply_filter, FilterType
>>> filtered = apply_filter(data, fs,
...                         filter_type=FilterType.BANDPASS,
...                         cutoff=1000.0,
...                         order=4)
"""

from __future__ import annotations

from enum import Enum
from typing import Optional, Sequence

import numpy as np
from scipy import signal as sp

from utils.lang import msg


# ---------------------------------------------------------------------------
# Filter type enumeration
# ---------------------------------------------------------------------------

class FilterType(str, Enum):
    BANDPASS       = "Band-pass"
    LOWPASS        = "Low-pass"
    HIGHPASS       = "High-pass"
    BANDSTOP       = "Band-reject"
    OCTAVE         = "1/3-Octave band"
    HARMONIC_NOTCH = "Harmonic Notch"

    @classmethod
    def from_label(cls, label: str) -> "FilterType":
        for member in cls:
            if member.value.lower() == label.strip().lower():
                return member
        raise ValueError(msg(f"Tipo de filtro desconhecido: {label!r}", f"Unknown filter type: {label!r}"))


# ---------------------------------------------------------------------------
# Standard octave-band centre frequencies (ISO 266)
# ---------------------------------------------------------------------------

# Standard octave-band centre frequencies (ISO 266)
OCTAVE_CENTRES_HZ = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]

# Standard 1/3-octave-band centre frequencies (ISO 266, 20 Hz – 20 kHz)
THIRD_OCTAVE_CENTRES_HZ = [
    20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160,
    200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
    2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000,
]


# ---------------------------------------------------------------------------
# Core function
# ---------------------------------------------------------------------------

def apply_filter(
    data: np.ndarray,
    fs: int,
    filter_type: FilterType | str = FilterType.BANDPASS,
    cutoff: float | tuple[float, float] | None = None,
    order: int = 4,
    design: str = "Butterworth",
    octave_gains_db: Sequence[float] | None = None,
    fundamental: float | None = None,
    q_factor: float = 30.0,
) -> np.ndarray:
    """
    Apply a frequency-selective filter to *data*.

    Parameters
    ----------
    data : ndarray, shape (N,) or (N, channels)
        Input signal.
    fs : int
        Sample rate in Hz.
    filter_type : FilterType or str
        Type of filter to apply.
    cutoff : float, (float, float), or None
        Cut-off frequency in Hz.
        - Low-pass / High-pass: single float.
        - Band-pass: ``(low_hz, high_hz)`` tuple.
        - Octave band: ignored (gains are specified via *octave_gains_db*).
    order : int
        Filter order (Butterworth or Linkwitz-Riley).  Linkwitz-Riley uses
        ``order // 2`` Butterworth stages applied twice (zero-phase).
    design : str
        ``"Butterworth"`` or ``"Linkwitz"`` (Linkwitz-Riley).
    octave_gains_db : sequence of float or None
        Gains in dB for each of the 10 octave bands (ISO 266).
        Required when *filter_type* is ``FilterType.OCTAVE``.
        Length must match ``len(OCTAVE_CENTRES_HZ)`` (10 values).

    Returns
    -------
    filtered : ndarray
        Filtered signal, same shape as *data*.

    Raises
    ------
    ValueError
        On invalid parameters.
    """
    if isinstance(filter_type, str):
        filter_type = FilterType.from_label(filter_type)

    data = np.asarray(data, dtype=float)
    nyq = fs / 2.0

    if filter_type == FilterType.OCTAVE:
        return _apply_octave_eq(data, fs, octave_gains_db)

    if filter_type == FilterType.HARMONIC_NOTCH:
        if fundamental is None:
            raise ValueError(msg("Informe a frequência fundamental para o Notch harmônico.", "fundamental must be specified for Harmonic Notch."))
        return _apply_harmonic_notch(data, fs, fundamental, q_factor)

    # --- scalar / band-pass filters ---
    if cutoff is None:
        raise ValueError(msg("Informe a frequência de corte para este tipo de filtro.", "cutoff must be specified for this filter type."))

    linkwitz = design.lower().startswith("link")
    _check_cutoff(filter_type, cutoff, nyq)
    if not (isinstance(order, (int, np.integer)) and 1 <= int(order) <= 16):
        raise ValueError(msg("A ordem do filtro vai de 1 a 16.", "The filter order goes from 1 to 16."))

    match filter_type:
        case FilterType.LOWPASS:
            wn = float(cutoff) / nyq
            btype = "low"
        case FilterType.HIGHPASS:
            wn = float(cutoff) / nyq
            btype = "high"
        case FilterType.BANDPASS:
            if not hasattr(cutoff, "__len__") or len(cutoff) != 2:
                raise ValueError(msg("O corte do passa-faixa deve ser um par (baixa, alta).", "Band-pass cutoff must be a (low, high) tuple."))
            wn = (cutoff[0] / nyq, cutoff[1] / nyq)
            btype = "band"
        case FilterType.BANDSTOP:
            if not hasattr(cutoff, "__len__") or len(cutoff) != 2:
                raise ValueError(msg("O corte do rejeita-faixa deve ser um par (baixa, alta).", "Band-reject cutoff must be a (low, high) tuple."))
            wn = (cutoff[0] / nyq, cutoff[1] / nyq)
            btype = "bandstop"
        case _:
            raise ValueError(f"Unhandled filter type: {filter_type}")

    # Zero phase with the magnitude the name promises (#277): a Butterworth of order N is -3 dB at the cutoff and
    # falls 6N dB per octave; a Linkwitz-Riley of order N (two Butterworths of order N/2 in cascade) is -6 dB at the
    # cutoff. Run forward and backward (sosfiltfilt), as before, the magnitude was squared: -6 dB and 12N dB per
    # octave for the Butterworth, -12 dB for the Linkwitz-Riley.
    if linkwitz:
        sos = sp.butter(max(1, order // 2), wn, btype=btype, output='sos')
        return zero_phase(data, fs, sos, power=2, f_low=_lowest(wn, nyq))
    sos = sp.butter(order, wn, btype=btype, output='sos')
    return zero_phase(data, fs, sos, power=1, f_low=_lowest(wn, nyq))


def _lowest(wn, nyq: float) -> float:
    return float(np.min(np.atleast_1d(wn))) * nyq


def zero_phase(data: np.ndarray, fs: float, sos: np.ndarray, power: int = 1, f_low: float = 20.0,
               decay: float = 8.0) -> np.ndarray:
    """Filter *data* (N,) or (N, channels) with the magnitude |H(f)|^power of the sections *sos* and no phase shift.

    Applied in the frequency domain, so the magnitude is exactly the design's (a forward-backward run would square
    it). The signal is extended at both ends by its odd reflection, as sosfiltfilt does, over about *decay* periods
    of the lowest frequency of interest *f_low* (the filter's ring), and zero-padded past that, so neither the edges
    nor the circular convolution leave a transient."""
    from scipy import fft as sfft
    x = np.asarray(data, dtype=float)
    n = x.shape[0]
    if n < 2:
        return x.copy()
    pad = int(min(n - 1, max(64, round(decay * fs / max(f_low, 1e-3)))))
    first, last = x[:1], x[-1:]
    ext = np.concatenate([2 * first - x[pad:0:-1], x, 2 * last - x[-2:-pad - 2:-1]], axis=0)
    m = sfft.next_fast_len(ext.shape[0] + 2 * pad, real=True)
    f = np.fft.rfftfreq(m, 1.0 / fs)
    _, h = sp.sosfreqz(sos, worN=f, fs=fs)
    mag = np.abs(h) ** power
    if x.ndim == 2:
        mag = mag[:, None]
    y = sfft.irfft(sfft.rfft(ext, n=m, axis=0) * mag, n=m, axis=0)
    return y[pad:pad + n]


# ---------------------------------------------------------------------------
# Coefficients of the filter, for the live preview in the browser
# ---------------------------------------------------------------------------

_MAX_PREVIEW_SECTIONS = 60


def filter_sos(
    fs: int,
    filter_type: FilterType | str,
    cutoff: float | tuple[float, float] | None = None,
    order: int = 4,
    design: str = "Butterworth",
    fundamental: float | None = None,
    q_factor: float = 30.0,
) -> tuple[np.ndarray, int]:
    """
    The second-order sections of the filter :func:`apply_filter` would use, and how many times the
    cascade has to be run to give the same *magnitude* response.

    ``apply_filter`` applies the magnitude of these sections with zero phase, so a causal player gets the same
    tone by running them once (``passes`` = 1); the Linkwitz-Riley design is two Butterworths of half the order
    in cascade (``passes`` = 2). Only the phase differs from the real result.
    """
    if isinstance(filter_type, str):
        filter_type = FilterType.from_label(filter_type)
    nyq = fs / 2.0

    if filter_type == FilterType.OCTAVE:
        raise ValueError(msg("O equalizador de 1/3 de oitava não tem prévia ao vivo.", "The 1/3-octave equaliser has no live preview."))

    if filter_type == FilterType.HARMONIC_NOTCH:
        if check_notch(fs, fundamental, q_factor) > _MAX_PREVIEW_SECTIONS:
            raise ValueError(msg("Há harmônicos demais para a prévia ao vivo; aumente a fundamental.", "Too many harmonics for the live preview; raise the fundamental."))
        return _notch_sections(fs, fundamental, q_factor), 2      # forward and backward, as the real filter

    if cutoff is None:
        raise ValueError(msg("Informe a frequência de corte para este tipo de filtro.", "cutoff must be specified for this filter type."))
    two = filter_type in (FilterType.BANDPASS, FilterType.BANDSTOP)
    _check_cutoff(filter_type, cutoff, nyq)
    wn = (cutoff[0] / nyq, cutoff[1] / nyq) if two else float(cutoff) / nyq
    btype = {FilterType.LOWPASS: "low", FilterType.HIGHPASS: "high", FilterType.BANDPASS: "band", FilterType.BANDSTOP: "bandstop"}[filter_type]
    linkwitz = design.lower().startswith("link")
    sos = sp.butter(max(1, order // 2) if linkwitz else order, wn, btype=btype, output="sos")
    return np.asarray(sos, dtype=float), 2 if linkwitz else 1


# ---------------------------------------------------------------------------
# Octave-band equaliser
# ---------------------------------------------------------------------------

MAX_EQ_GAIN_DB = 24.0


def _check_cutoff(filter_type, cutoff, nyq: float) -> None:
    """Cutoffs the filter design accepts, said in the reader's language with the next step (#288: SciPy's English was shown)."""
    two = filter_type in (FilterType.BANDPASS, FilterType.BANDSTOP)
    vals = list(cutoff) if hasattr(cutoff, "__len__") else [cutoff]
    if two and len(vals) != 2:
        raise ValueError(msg("O corte deve ser um par de frequências (baixa, alta).", "The cutoff must be a pair of frequencies (low, high)."))
    if not two and len(vals) != 1:
        raise ValueError(msg("Este filtro tem uma frequência de corte só.", "This filter has a single cutoff frequency."))
    try:
        vals = [float(v) for v in vals]
    except (TypeError, ValueError):
        raise ValueError(msg("A frequência de corte precisa ser um número em Hz.", "The cutoff frequency must be a number in Hz.")) from None
    if not all(np.isfinite(v) and 0 < v < nyq for v in vals):
        raise ValueError(msg(f"A frequência de corte precisa ficar entre 0 e {nyq:g} Hz (a frequência de Nyquist deste arquivo): escolha um valor dentro disso.",
                             f"The cutoff frequency must lie between 0 and {nyq:g} Hz (this file's Nyquist frequency): choose a value inside it."))
    if two and not vals[0] < vals[1]:
        raise ValueError(msg("A frequência baixa da banda precisa ser menor que a alta: troque os dois valores.",
                             "The band's low frequency must be below the high one: swap the two values."))


def _apply_octave_eq(
    data: np.ndarray,
    fs: int,
    gains_db: Sequence[float] | None,
) -> np.ndarray:
    """
    Apply 1/3-octave-band gains in the **frequency domain**.

    Approach
    --------
    1. Compute the FFT of the signal.
    2. For each FFT frequency bin determine which ISO 266 1/3-octave band it
       belongs to (hard boundary at ±1/6 octave: f_low = fc/2^(1/6),
       f_high = fc×2^(1/6)).
    3. Multiply the complex spectrum by the linear-amplitude gain for that
       band.
    4. IFFT → reconstructed equalised signal.

    Parameters
    ----------
    data : ndarray, shape (N,) or (N, channels)
        Input signal.
    fs : int
        Sample rate in Hz.
    gains_db : sequence of 31 floats or None
        Per-band gain in dB.  ``None`` → all bands at 0 dB (unity).

    Returns
    -------
    out : ndarray
        Equalised signal, same shape as *data*.
    """
    if gains_db is None:
        gains_db = [0.0] * len(THIRD_OCTAVE_CENTRES_HZ)

    if len(gains_db) != len(THIRD_OCTAVE_CENTRES_HZ):
        raise ValueError(msg(
            f"Eram esperados {len(THIRD_OCTAVE_CENTRES_HZ)} valores de ganho, "
            f"mas vieram {len(gains_db)}.",
            f"Expected {len(THIRD_OCTAVE_CENTRES_HZ)} gain values, "
            f"got {len(gains_db)}."
        ))
    g = np.asarray(gains_db, dtype=float)
    if not np.all(np.isfinite(g)) or np.any(np.abs(g) > MAX_EQ_GAIN_DB):
        # the panel's sliders go from -24 to +24 dB; +200 dB was accepted through the API (#288)
        raise ValueError(msg(f"Os ganhos do equalizador vão de -{MAX_EQ_GAIN_DB:g} a +{MAX_EQ_GAIN_DB:g} dB por banda: ajuste os valores fora disso.",
                             f"The equaliser's gains go from -{MAX_EQ_GAIN_DB:g} to +{MAX_EQ_GAIN_DB:g} dB per band: change the values outside that."))

    data = np.asarray(data, dtype=float)
    N    = data.shape[0]
    nyq  = fs / 2.0

    # Frequency axis for rfft output (shape: N//2+1)
    freqs = np.fft.rfftfreq(N, 1.0 / fs)

    # Build gain curve (linear amplitude) over frequency bins.
    # Default: 1.0 (0 dB) for all bins outside any defined band.
    gain_curve = np.ones(len(freqs))

    # 1/3-octave band edges from the exact base-10 mid-band frequencies of IEC 61260-1 (G = 10^(3/10),
    # f_m = 1000·G^(k/3), k = -17 … 13, edges f_m·G^(∓1/6)), as the 1/3-octave analysis uses: from the nominal
    # centres (fc·2^(±1/6)) neighbouring bands overlapped, and the last one written won (a 1120 Hz tone, in the 1 kHz
    # band, got the gain of the 1250 Hz band)
    G = 10.0 ** 0.3
    for i, gain_db in enumerate(gains_db):
        fm = 1000.0 * G ** ((i - 17) / 3.0)
        f_low  = fm * G ** (-1.0 / 6.0)
        f_high = fm * G ** (1.0 / 6.0)
        # Extend first band down to DC and last band up to Nyquist
        if i == 0:
            f_low = 0.0
        if i == len(THIRD_OCTAVE_CENTRES_HZ) - 1:
            f_high = nyq
        mask = (freqs >= f_low) & (freqs < f_high)
        gain_curve[mask] = 10.0 ** (gain_db / 20.0)

    # Apply gains in the frequency domain (handles 1-D and multi-channel)
    if data.ndim == 1:
        out = np.fft.irfft(np.fft.rfft(data) * gain_curve, n=N)
    else:
        out = np.empty_like(data)
        for ch in range(data.shape[1]):
            out[:, ch] = np.fft.irfft(
                np.fft.rfft(data[:, ch]) * gain_curve, n=N
            )

    return out


# ---------------------------------------------------------------------------
# Helper: read slider values from OctaveEqualizerDialog
# ---------------------------------------------------------------------------

def gains_from_eq_dialog(eq_dialog) -> list[float]:
    """
    Extract the current slider values (dB) from an
    ``OctaveEqualizerDialog`` instance.

    Returns a list of 31 floats corresponding to ``THIRD_OCTAVE_CENTRES_HZ``.
    """
    return [s.value() for s in eq_dialog.sliders]


# ---------------------------------------------------------------------------
# Harmonic notch bank
# ---------------------------------------------------------------------------

# A notch run forward and backward squares its magnitude: designed with Q·K, K = sqrt(1 + sqrt(2)), the pair is 3 dB down
# exactly f/Q apart, the bandwidth the Q promises (#289; checked at 50 Hz, 1 kHz and 10 kHz: 1.667 / 33.33 / 333.3 Hz for Q 30).
# Run in the time domain it costs what the old forward-backward did, a quarter of the frequency-domain product (#277).
NOTCH_Q_FB = float(np.sqrt(1.0 + np.sqrt(2.0)))
MAX_NOTCH_HARMONICS = 500       # 50 Hz at 48 kHz has 479; a lower fundamental only takes CPU and wipes out the top of the band


def check_notch(fs: float, fundamental: Optional[float], q_factor: Optional[float]) -> int:
    """Number of harmonics of a valid harmonic notch; ValueError (a 400) for parameters that would hang or crash (#288)."""
    nyq = fs / 2.0
    if fundamental is None or not np.isfinite(fundamental) or fundamental <= 0:
        raise ValueError(msg("Informe uma frequência fundamental maior que 0 Hz para o notch harmônico (por exemplo 50 ou 60 Hz).",
                             "Give the harmonic notch a fundamental above 0 Hz (for example 50 or 60 Hz)."))
    if q_factor is None or not np.isfinite(q_factor) or q_factor <= 0:
        raise ValueError(msg("O fator Q do notch precisa ser maior que 0 (de 10 a 100 é o usual; 30 é o padrão).",
                             "The notch's Q factor must be above 0 (10 to 100 is usual; 30 is the default)."))
    if fundamental >= nyq:
        raise ValueError(msg(f"A fundamental ({fundamental:g} Hz) está acima da frequência de Nyquist ({nyq:g} Hz): escolha uma menor.",
                             f"The fundamental ({fundamental:g} Hz) is above the Nyquist frequency ({nyq:g} Hz): choose a lower one."))
    n = int(np.ceil(nyq / fundamental)) - 1
    if n > MAX_NOTCH_HARMONICS:
        lo = nyq / (MAX_NOTCH_HARMONICS + 1)
        raise ValueError(msg(f"Uma fundamental de {fundamental:g} Hz tem {n} harmônicos até Nyquist; o limite é {MAX_NOTCH_HARMONICS}. "
                             f"Use uma fundamental de pelo menos {lo:.0f} Hz, ou um passa-alta para o que estiver abaixo.",
                             f"A fundamental of {fundamental:g} Hz has {n} harmonics up to Nyquist; the limit is {MAX_NOTCH_HARMONICS}. "
                             f"Use a fundamental of at least {lo:.0f} Hz, or a high-pass for what lies below."))
    return n


def _notch_sections(fs: float, fundamental: float, q_factor: float) -> np.ndarray:
    from scipy.signal import iirnotch, tf2sos
    n = check_notch(fs, fundamental, q_factor)
    return np.array([tf2sos(*iirnotch(fundamental * k, q_factor * NOTCH_Q_FB, fs=float(fs)))[0] for k in range(1, n + 1)])


def _apply_harmonic_notch(
    data: np.ndarray,
    fs: int,
    fundamental: float,
    q_factor: float = 30.0,
) -> np.ndarray:
    """
    Apply a bank of IIR notch filters centred at the fundamental frequency
    and all of its harmonics that lie below the Nyquist frequency.

    Each notch is a 2nd-order IIR designed with
    ``scipy.signal.iirnotch(fn, Q, fs)``.  The filters are applied
    with zero phase (each notch's own magnitude, applied in the frequency domain: ``zero_phase``) so that
    group-delay distortion is eliminated.

    Parameters
    ----------
    data : ndarray, shape (N,) or (N, channels)
        Input signal (floating-point).
    fs : int
        Sample rate in Hz.
    fundamental : float
        Fundamental frequency in Hz.
    q_factor : float
        Quality factor of each notch (bandwidth = fn / Q).
        Higher values produce narrower notches.  Typical range: 10 – 100.

    Returns
    -------
    out : ndarray
        Filtered signal, same shape as *data*.
    """
    from scipy.signal import sosfiltfilt

    sos = _notch_sections(fs, fundamental, q_factor)
    x = np.asarray(data, dtype=np.float64)
    # zero phase forward and backward with the Q·K design: bandwidth fn / Q at -3 dB (#277, #289). The padding (odd
    # reflection) covers the ring of the lowest notch, about Q·K / (pi f) seconds, three times
    pad = int(min(x.shape[0] - 1, np.ceil(3.0 * q_factor * NOTCH_Q_FB / (np.pi * fundamental) * fs)))
    return sosfiltfilt(sos, x, axis=0, padtype="odd", padlen=max(pad, 0))


# ---------------------------------------------------------------------------
# Frequency weighting (IEC 61672-1)
# ---------------------------------------------------------------------------

def weighting_gain_db(f: np.ndarray, curve: str) -> np.ndarray:
    """Magnitude response in dB of the A or C weighting at frequencies *f* (Hz), 0 dB at 1 kHz.

    Exact analytic form of IEC 61672-1:2013 (annex E): no bilinear transform, so no warping near Nyquist.
    """
    f = np.asarray(f, dtype=float)
    f1, f2, f3, f4 = 20.598997, 107.65265, 737.86223, 12194.217

    def raw(x):
        x2 = x * x
        if curve == 'A':
            return (f4 ** 2 * x2 ** 2) / ((x2 + f1 ** 2) * np.sqrt((x2 + f2 ** 2) * (x2 + f3 ** 2)) * (x2 + f4 ** 2))
        return (f4 ** 2 * x2) / ((x2 + f1 ** 2) * (x2 + f4 ** 2))

    with np.errstate(divide="ignore"):
        return 20.0 * np.log10(np.maximum(raw(f) / raw(np.array(1000.0)), 1e-12))


def apply_weighting(
    data: np.ndarray,
    fs: int,
    curve: str,
) -> np.ndarray:
    """
    Apply the standard A or C frequency weighting to *data* (once, zero phase).

    The weighting is applied in the frequency domain with the exact IEC 61672-1 magnitude response, so the
    result has the standard's gain at every frequency, 0 dB at 1 kHz. (An earlier version ran a forward-backward
    IIR filter, which applied the curve twice: -38 dB at 100 Hz instead of -19 dB.)

    Parameters
    ----------
    data : ndarray, shape (N,) or (N, channels)
        Input signal (floating-point).
    fs : int
        Sample rate in Hz.
    curve : {'A', 'C'}
        Weighting curve.
    """
    from scipy.fft import next_fast_len, rfft, irfft, rfftfreq

    curve = curve.upper()
    if curve not in ('A', 'C'):
        raise ValueError(msg(f"Curva de ponderação desconhecida: {curve!r}. Use 'A' ou 'C'.", f"Unknown weighting curve: {curve!r}. Use 'A' or 'C'."))

    from processing.edges import extend

    x = np.asarray(data, dtype=float)
    n = x.shape[0]
    # Half a second of lead-in and tail continued by linear prediction (processing.edges): zero-phase weighting of the
    # bare ends rang into the start and end of the result (up to a quarter of the amplitude in the first 50 ms), which
    # read as false levels in the low bands of an A-weighted 1/3 octave.
    pad = min(int(fs) // 2, max(n - 2, 0))
    nfft = next_fast_len(n + 2 * pad + int(fs))  # one more second of zeros keeps the end from wrapping onto the start
    gain = 10.0 ** (weighting_gain_db(rfftfreq(nfft, 1.0 / fs), curve) / 20.0)

    def one(v: np.ndarray) -> np.ndarray:
        return irfft(rfft(extend(v, pad), nfft) * gain, nfft)[pad:pad + n]

    if x.ndim == 1:
        return one(x)
    out = np.empty_like(x)
    for ch in range(x.shape[1]):
        out[:, ch] = one(x[:, ch])
    return out
