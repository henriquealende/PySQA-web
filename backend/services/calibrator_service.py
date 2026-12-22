"""Sensitivity of a microphone from a recording of an acoustic calibrator (pistonphone or electronic, 94 dB / 114 dB SPL at 1 kHz).

The recording holds a steady tone of known sound pressure level. Its RMS value in the recording, in volts, divided by its RMS
pressure in pascals, is the sensitivity of the microphone and the chain behind it:

    p_rms = 20e-6 * 10 ** (level_db / 20)          (Pa)
    v_rms = rms_digital * fs_voltage                (V; rms_digital is the RMS of the samples, full scale = 1)
    sensitivity = v_rms * 1000 / p_rms              (mV/Pa)

which is the inverse of the rule the server applies afterwards (calibration_pa = fs_voltage * 1000 / sensitivity).

The tone is measured with a band-pass filter (zero phase) around the calibrator frequency, so hum and room noise outside the band do
not count, and only on the steadiest stretch of the file: the start (the calibrator is switched on, the microphone is seated) and the end
(it is pulled out) are left out. Pure function, no session: the router in routers/audio.py calls it.
"""
from __future__ import annotations

from typing import Any, Dict, List

import numpy as np
from scipy.signal import butter, sosfiltfilt

from utils.lang import msg

P_REF = 20e-6                    # Pa
FRAME_S = 0.1                    # length of the frames whose RMS is followed over time
MIN_DURATION_S = 0.5
MAX_WINDOW_S = 3.0               # the stretch that is averaged (the steadiest one of this length, or the whole file if shorter)
BAND_HALF_WIDTH = 2.0 ** (1 / 6)    # a third of an octave around the frequency
TONE_PRESENT = 0.7               # a window counts only when its level is this fraction of the loud frames' (pure noise must not win as "steady")


class CalibratorError(ValueError):
    """The recording cannot be used (too short, silent...). The message is translated (HTTP 400)."""


MIN_PURITY_DB = -10.0     # below this share of the power in the band there is no calibrator tone at that frequency


def _band(x: np.ndarray, fs: int, f0: float) -> np.ndarray:
    lo, hi = f0 / BAND_HALF_WIDTH, min(f0 * BAND_HALF_WIDTH, 0.49 * fs)
    sos = butter(4, [lo, hi], btype="bandpass", fs=fs, output="sos")
    return sosfiltfilt(sos, x)


PEAK_SEGMENT_S = 4.0          # s read (from the middle) to find the frequency of the tone


def _peak_frequency(x: np.ndarray, fs: int, f0: float) -> float:
    """Frequency of the strongest line within +-5 % of the nominal one (the generator is never exactly on it).

    Read on at most 4 s from the middle of the recording: the 4x zero-padded FFT of a whole 240 s file took over 1 GB for a moment,
    outside the compute slot, while 4 s give a 0.06 Hz grid, far finer than the +-5 % search and the band-pass that follows.
    """
    seg = int(min(len(x), round(PEAK_SEGMENT_S * fs)))
    start = (len(x) - seg) // 2
    x = x[start:start + seg]
    n = len(x)
    spec = np.abs(np.fft.rfft(x * np.hanning(n), n=max(n, 1) * 4))
    freqs = np.fft.rfftfreq(max(n, 1) * 4, 1.0 / fs)
    sel = (freqs >= 0.95 * f0) & (freqs <= 1.05 * f0)
    if not sel.any() or spec[sel].max() <= 0:
        return f0
    return float(freqs[sel][int(np.argmax(spec[sel]))])


def measure_calibrator(x: np.ndarray, fs: int, level_db: float = 94.0, freq_hz: float = 1000.0, fs_voltage: float = 1.0) -> Dict[str, Any]:
    """Sensitivity (mV/Pa) from a mono recording `x` (floats, full scale = 1) of a calibrator that produces `level_db` dB SPL at `freq_hz`.

    Returns sensitivity_mv_pa, calibration_pa, the RMS of the tone in digital full scale units and in dBFS, the frequency it was
    measured at, the stretch (seconds) that was used, how pure the tone is in that stretch (tone power over total power, dB) and warnings.
    """
    x = np.asarray(x, dtype=np.float64).ravel()
    if not (fs_voltage > 0 and np.isfinite(fs_voltage)):
        raise CalibratorError(msg("A tensão de fundo de escala precisa ser maior que 0.", "The full-scale voltage must be greater than 0."))
    if not (np.isfinite(level_db) and -20 < level_db < 200):
        raise CalibratorError(msg("Nível do calibrador fora do intervalo plausível.", "The calibrator level is outside the plausible range."))
    if not (np.isfinite(freq_hz) and 20 <= freq_hz < 0.45 * fs):
        raise CalibratorError(msg("Frequência do calibrador fora do intervalo (20 Hz até 0,45 fs).", "The calibrator frequency is out of range (20 Hz up to 0.45 fs)."))
    dur = len(x) / fs
    if dur < MIN_DURATION_S:
        raise CalibratorError(msg(f"Gravação curta demais ({dur:.2f} s): precisa de pelo menos {MIN_DURATION_S} s do tom.",
                                  f"Recording too short ({dur:.2f} s): at least {MIN_DURATION_S} s of the tone is needed."))
    if not np.any(x):
        raise CalibratorError(msg("A gravação é silêncio digital. Confira o canal, se o microfone está ligado e o ganho, e grave de novo.",
                                  "The recording is digital silence. Check the channel, that the microphone is on and the gain, and record again."))
    x = x - np.mean(x)

    f_meas = _peak_frequency(x, fs, freq_hz)
    y = _band(x, fs, f_meas)

    # RMS of the band signal in frames; the zero-phase filter rings at the two ends of the file, so the first and last frame are left out
    nf = int(round(FRAME_S * fs))
    n_frames = len(y) // nf
    if n_frames < 3:
        raise CalibratorError(msg("Gravação curta demais para achar um trecho estável. Grave de 5 a 10 s com o calibrador encaixado.",
                                  "Recording too short to find a steady stretch. Record 5 to 10 s with the calibrator in place."))
    frames = y[: n_frames * nf].reshape(n_frames, nf)
    r = np.sqrt(np.mean(frames ** 2, axis=1))
    first, last = 1, n_frames - 1                       # usable frames: [first, last)
    if last - first < 2:
        first, last = 0, n_frames
    k = int(min(max(round(MAX_WINDOW_S / FRAME_S), 3), last - first))
    loud = np.percentile(r[first:last], 90)
    if loud <= 0:
        raise CalibratorError(msg("Não há tom na banda do calibrador. Confira se o calibrador estava ligado e a frequência informada (em geral 1000 Hz).",
                                  "There is no tone in the calibrator band. Check that the calibrator was on and the frequency you gave (usually 1000 Hz)."))

    best, best_cv = None, np.inf
    for i in range(first, last - k + 1):
        w = r[i:i + k]
        if np.mean(w) < TONE_PRESENT * loud:
            continue
        cv = float(np.std(w) / np.mean(w))
        if cv < best_cv - 1e-12:
            best, best_cv = i, cv
    if best is None:
        raise CalibratorError(msg("Não há um trecho estável com tom. Grave de novo sem mexer no calibrador, de 5 a 10 s.",
                                  "There is no steady stretch with a tone. Record again without moving the calibrator, 5 to 10 s."))

    a, b = best * nf, (best + k) * nf
    rms_band = float(np.sqrt(np.mean(y[a:b] ** 2)))
    rms_total = float(np.sqrt(np.mean(x[a:b] ** 2)))
    purity_db = float(10 * np.log10(rms_band ** 2 / max(rms_total ** 2, 1e-30)))
    if purity_db < MIN_PURITY_DB:
        # the band holds almost none of the power (#278): no calibrator tone at the frequency given, so the sensitivity
        # would be off by orders of magnitude (a 250 Hz pistonphone read at 1 kHz gave 1.7e-8 mV/Pa). Say where the
        # tone is instead
        seg = x[a:b] - np.mean(x[a:b])
        spec = np.abs(np.fft.rfft(seg * np.hanning(len(seg))))
        fr = np.fft.rfftfreq(len(seg), 1.0 / fs)
        ok = fr >= 15.0
        f_dom = float(fr[ok][np.argmax(spec[ok])]) if np.any(ok) else 0.0
        # a tone stands 30 dB above the median line of the spectrum; noise alone does not (white noise: about 12 dB)
        tonal = np.any(ok) and float(np.max(spec[ok])) > 31.6 * float(np.median(spec[ok]) + 1e-30)
        if not tonal:
            raise CalibratorError(msg(
                f"Não há tom de calibrador em {freq_hz:.0f} Hz nem em outra frequência: a gravação é só ruído. Grave de novo com o "
                "calibrador encaixado e ligado, de 5 a 10 s.",
                f"There is no calibrator tone at {freq_hz:.0f} Hz nor at any other frequency: the recording is only noise. Record again "
                "with the calibrator fitted and switched on, 5 to 10 s."))
        raise CalibratorError(msg(
            f"Não há tom de calibrador em {freq_hz:.0f} Hz: a banda tem só {purity_db:.0f} dB da potência e o tom mais forte da "
            f"gravação está em {f_dom:.0f} Hz. Escolha a frequência do seu calibrador (por exemplo {f_dom:.0f} Hz) e meça de novo.",
            f"There is no calibrator tone at {freq_hz:.0f} Hz: the band holds only {purity_db:.0f} dB of the power and the strongest "
            f"tone of the recording is at {f_dom:.0f} Hz. Choose your calibrator's frequency (for example {f_dom:.0f} Hz) and measure again."))

    p_rms = P_REF * 10 ** (level_db / 20.0)
    v_rms = rms_band * fs_voltage
    sens = v_rms * 1000.0 / p_rms
    warnings: List[str] = []
    if best_cv > 0.05:
        warnings.append(msg(f"O nível do tom varia {best_cv * 100:.0f} % no trecho mais estável: confira se o calibrador ficou encaixado.",
                            f"The tone level varies by {best_cv * 100:.0f} % in the steadiest stretch: check that the calibrator stayed seated."))
    if purity_db < -1.0:
        warnings.append(msg(f"O tom tem só {purity_db:.1f} dB da potência total do trecho (ruído ou outro tom forte): a sensibilidade pode ter erro.",
                            f"The tone is only {purity_db:.1f} dB of the total power of the stretch (noise or another strong tone): the sensitivity may be off."))
    if float(np.max(np.abs(x))) >= 0.999:
        warnings.append(msg("A gravação tem amostras em fundo de escala (clipping): reduza o ganho e grave de novo.",
                            "The recording has full-scale samples (clipping): lower the gain and record again."))
    if abs(f_meas - freq_hz) / freq_hz > 0.03:
        warnings.append(msg(f"O tom foi achado em {f_meas:.0f} Hz, longe dos {freq_hz:.0f} Hz informados.",
                            f"The tone was found at {f_meas:.0f} Hz, away from the {freq_hz:.0f} Hz given."))
    return {
        "sensitivity_mv_pa": float(sens),
        "calibration_pa": float(fs_voltage * 1000.0 / sens),
        "fs_voltage": float(fs_voltage),
        "level_db": float(level_db),
        "freq_hz": float(freq_hz),
        "measured_freq_hz": float(f_meas),
        "rms_digital": rms_band,
        "rms_dbfs": float(20 * np.log10(max(rms_band, 1e-30))),
        "span_s": [round(a / fs, 3), round(b / fs, 3)],
        "variation": float(best_cv),
        "tone_purity_db": purity_db,
        "warnings": warnings,
    }
