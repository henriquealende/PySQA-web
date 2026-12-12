"""Speech Intelligibility Index, ANSI S3.5-1997 (R2017), one-third octave band procedure (clause 4, Table 3).

Written from the standard for PySQA Web (issue #36). MoSQITo 1.2.1 ``sii_ansi`` was used before; its core formulas agree with the
ANSI working group's reference program, but it compared the noise *band* level of the recording with the speech *spectrum* level
(dB per Hz) of the standard: the noise counted 16-30 dB too high and the SII came out far too low (white noise of 10 dB/Hz: 0.15
instead of 0.76). Here the noise spectrum level of each band is the mean power spectral density in the band (Welch, Hann, 1 s
segments), which is what the standard calls the equivalent noise spectrum level N'.

Assumptions: the recording is the noise at the listener's position (calibrated, Pa, free-field equivalent), the speech is the
standard speech spectrum of Table 3 for the chosen vocal effort, the listener has normal hearing (threshold 0 dB HL) and the band
importance is the average speech one of Table 3. Checked in ``dev-tests/validation.py`` against the two test cases of the
working group's reference program (SII 0.445 and 0.438).
"""
import numpy as np
from scipy import signal as sps

P0 = 20e-6
# ANSI S3.5-1997 Table 3. The tables were typed from the standard and checked against two other transcriptions
# (MoSQITo 1.2.1 and google/speech_intelligibility_index, a translation of H. Muesch's program for the ASA working group).
# They differ in one value, "loud" at 400 Hz (43.30 in the working group's program, 43.4 in MoSQITo): the program's value is kept.
# The app uses "normal" only.
CENTRES = np.array([160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000], float)
IMPORTANCE = np.array([0.0083, 0.0095, 0.0150, 0.0289, 0.0440, 0.0578, 0.0653, 0.0711, 0.0818, 0.0844, 0.0882, 0.0898,
                       0.0868, 0.0844, 0.0771, 0.0527, 0.0364, 0.0185])
INTERNAL_NOISE = np.array([0.6, -1.7, -3.9, -6.1, -8.2, -9.7, -10.8, -11.9, -12.5, -13.5, -15.4, -17.7, -21.2, -24.2,
                           -25.9, -23.6, -15.8, -7.1])
SPEECH = {
    "normal": np.array([32.41, 34.48, 34.75, 33.98, 34.59, 34.27, 32.06, 28.30, 25.01, 23.00, 20.15, 17.32, 13.18, 11.55,
                        9.33, 5.31, 2.59, 1.13]),
    "raised": np.array([33.81, 33.92, 38.98, 38.57, 39.11, 40.15, 38.78, 36.37, 33.86, 31.89, 28.58, 25.32, 22.35, 20.15,
                        16.78, 11.47, 7.67, 5.07]),
    "loud": np.array([35.29, 37.76, 41.55, 43.78, 43.30, 44.85, 45.55, 44.05, 42.16, 40.53, 37.70, 34.39, 30.98, 28.21,
                      25.41, 18.35, 13.87, 11.39]),
    "shout": np.array([30.77, 36.65, 42.50, 46.51, 47.40, 49.24, 51.21, 51.44, 51.31, 49.63, 47.65, 44.32, 40.80, 38.13,
                       34.41, 28.24, 23.45, 20.72]),
}
SPEECH_LEVELS = tuple(SPEECH)


def sii_core(speech, noise, threshold=None, importance=IMPORTANCE):
    """Clause 4: SII and band values from the equivalent speech and noise spectrum levels (dB re 20 uPa per Hz, 18 bands)."""
    e = np.asarray(speech, float)
    n = np.asarray(noise, float)
    t = np.zeros(18) if threshold is None else np.asarray(threshold, float)
    v = e - 24.0                                                   # 4.3.2.1 self-speech masking
    b = np.maximum(v, n)                                           # 4.3.2.2
    c = 0.6 * (b + 10 * np.log10(CENTRES) - 6.353) - 80.0          # 4.3.2.3 slope of the spread of masking
    z = np.empty(18)
    z[0] = b[0]
    for i in range(1, 18):                                         # 4.3.2.5 equivalent masking spectrum level
        z[i] = 10 * np.log10(10 ** (0.1 * n[i]) + np.sum(10 ** (0.1 * (b[:i] + 3.32 * c[:i] * np.log10(0.89 * CENTRES[i] / CENTRES[:i])))))
    d = np.maximum(z, INTERNAL_NOISE + t)                          # 4.4-4.5 disturbance
    lvl = np.minimum(1.0, 1 - (e - SPEECH["normal"] - 10) / 160)   # 4.6 level distortion
    k = np.clip((e - d + 15) / 30, 0.0, 1.0)                       # 4.7 audibility
    band = np.asarray(importance, float) * lvl * k
    return float(band.sum()), band


def noise_spectrum_levels(p, fs):
    """Equivalent noise spectrum level of each band (dB re 20 uPa per Hz): mean PSD between the one-third octave band edges.
    Bands above the Nyquist frequency are averaged over the part that exists."""
    p = np.asarray(p, float).ravel()
    nper = int(min(len(p), fs))
    f, psd = sps.welch(p, fs, window="hann", nperseg=nper, noverlap=nper // 2, scaling="density")
    out = np.empty(18)
    for i, fc in enumerate(CENTRES):
        sel = (f >= fc * 2 ** (-1 / 6)) & (f < fc * 2 ** (1 / 6))
        m = float(np.mean(psd[sel])) if sel.any() else 0.0
        out[i] = 10 * np.log10(max(m, 1e-30) / P0 ** 2)
    return out


def sii_from_noise(p, fs, speech_level="normal"):
    """SII of the standard speech of *speech_level* heard in the noise *p* (Pa). Returns (sii, band values, noise spectrum levels)."""
    if speech_level not in SPEECH:
        raise ValueError(f"speech_level must be one of {SPEECH_LEVELS}")
    n = noise_spectrum_levels(p, fs)
    s, band = sii_core(SPEECH[speech_level], n)
    return s, band, n
