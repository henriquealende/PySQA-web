"""Where a number comes from: application and library versions, the standard behind each metric, and the
"Metadata" block that every export carries (XLSX sheet, CSV `#` header lines).
"""
from __future__ import annotations

import importlib
import importlib.metadata as md
import platform
from datetime import datetime, timezone
from typing import Dict, List, Optional, Sequence, Tuple

from utils.lang import msg
from version import __version__

APP_NAME = "PySQA Web"

# Distribution names whose versions are reported (import name differs for some)
_LIBS = ("numpy", "scipy", "mosqito", "sottek-hearing-model", "soundfile", "openpyxl")


def _dist_version(name: str) -> str:
    try:
        return md.version(name)
    except md.PackageNotFoundError:
        return "not installed"


def library_versions() -> Dict[str, str]:
    """Versions of the libraries that decide the numbers (Python included)."""
    out: Dict[str, str] = {"python": platform.python_version()}
    for name in _LIBS:
        out[name] = _dist_version(name)
    try:
        sf = importlib.import_module("soundfile")
        out["libsndfile"] = str(getattr(sf, "__libsndfile_version__", "unknown"))
    except Exception:
        out["libsndfile"] = "unknown"
    return out


def version_info() -> dict:
    # `standards`: the standard behind each metric key, shown on the result card of the frontend (same text as in the exports)
    return {"app": APP_NAME, "version": __version__, "libraries": library_versions(),
            "standards": {k: text for k, (text, _libs) in METRIC_STANDARDS.items()}}


def _lib(name: str) -> str:
    return f"{name} {_dist_version(name)}"


# Standard / reference behind each metric key (keys of `_dispatch_metric`), and the library that computes it
METRIC_STANDARDS: Dict[str, Tuple[str, Sequence[str]]] = {
    "loudness_zwk": ("ISO 532-1:2017 (Zwicker), stationary loudness and time-varying N(t)", ("mosqito",)),
    "loudness_ecma": ("ECMA-418-2 (Sottek Hearing Model), loudness in sone_HMS", ("sottek-hearing-model",)),
    "sharpness_din": ("DIN 45692:2009 (specific loudness of ISO 532-1), acum", ("mosqito",)),
    "sharpness_aures": ("Sharpness with the weighting of Aures (1985), acum", ("mosqito",)),
    "sharpness_bismarck": ("Sharpness with the weighting of von Bismarck (1974), acum", ("mosqito",)),
    "sharpness_fastl": ("Sharpness with the weighting of Fastl and Zwicker, acum", ("mosqito",)),
    "roughness_dw": ("Daniel and Weber (1997) roughness, asper; global = 90th percentile", ("mosqito",)),
    "roughness_ecma": ("ECMA-418-2 roughness (Sottek Hearing Model), asper_HMS", ("sottek-hearing-model",)),
    "fluctuation_ecma": ("ECMA-418-2 clause 9, fluctuation strength, vacil_HMS (NumPy port)", ()),
    "tonality_ecma": ("ECMA-418-2 tonality (Sottek Hearing Model), tu_HMS", ("sottek-hearing-model",)),
    "ipm": ("Impulsive Prominence Metric (Silveira, 2024), PySQA implementation", ()),
    "tnr_ecma": ("ECMA-74 Annex D, tone-to-noise ratio", ("mosqito",)),
    "pr_ecma": ("ECMA-74 Annex D, prominence ratio", ("mosqito",)),
    "sii_ansi": ("ANSI S3.5 Speech Intelligibility Index", ("mosqito",)),
    "level_laf": ("IEC 61672-1:2013 sound level meter: A weighting, time weighting F (125 ms); LAeq, LAFmax/min, LN, LCpeak, SEL", ("scipy",)),
    "level_las": ("IEC 61672-1:2013 sound level meter: A weighting, time weighting S (1 s); LAeq, LASmax/min, LN, LCpeak, SEL", ("scipy",)),
    "tonality_aures": ("Aures (1985) tonality with the tone extraction of Terhardt et al. (1982), t.u.; global = mean of K(t); port of SQAT Tonality_Aures1985 (GPL-3.0)", ("mosqito",)),
    "tonal_audibility": ("ISO/TS 20065:2022 audibility of tones in noise (engineering method), dB; mean of the decisive audibility of 3 s spectra; distinctness criterion and uncertainty not applied", ("scipy",)),
    "modulation_spectrum": ("Modulation spectrum per critical band (Zwicker bands, envelope by complex demodulation); not a standardized metric", ("scipy",)),
}

OCTAVE_METHOD = ("IEC 61260-1:2014, class 1 filters, base-10 ratio, 6th-order Butterworth band-pass, forward-only, multirate; "
                 "band level = RMS of the filtered signal")


def metric_standard(key: Optional[str]) -> Optional[str]:
    """'Standard, library x.y' for a metric key, or None for an unknown key."""
    if not key or key not in METRIC_STANDARDS:
        return None
    text, libs = METRIC_STANDARDS[key]
    return text + "".join(f", {_lib(lib)}" for lib in libs) + f", PySQA Web {__version__}"


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")


def calibration_text(entry) -> str:
    """Calibration of one file in words: sensitivity and full-scale voltage, or 'not calibrated'."""
    pa = getattr(entry, "calibration_pa", None)
    if not pa:
        # #213: no pressure scale at all; levels are dBFS (0 dBFS = a full-scale sine) and the psychoacoustic metrics, which need
        # pascals, read the samples as if full scale were 1 Pa, so their values are not absolute
        return msg("não calibrado: níveis em dBFS (0 dBFS = seno de fundo de escala); as métricas leem o fundo de escala como 1 Pa, "
                   "então seus valores não são absolutos",
                   "not calibrated: levels in dBFS (0 dBFS = a full-scale sine); the metrics read full scale as 1 Pa, "
                   "so their values are not absolute")
    sens = getattr(entry, "sensitivity_mv_pa", None)
    fsv = getattr(entry, "fs_voltage", None)
    if sens and fsv:
        return msg(f"{sens:.4g} mV/Pa, fundo de escala {fsv:.4g} V (fundo de escala = {pa:.5g} Pa)",
                   f"{sens:.4g} mV/Pa, full-scale voltage {fsv:.4g} V (full scale = {pa:.5g} Pa)")
    return msg(f"calibrado (fundo de escala = {pa:.5g} Pa)", f"calibrated (full scale = {pa:.5g} Pa)")


def _channel_label(index: int, n: int) -> str:
    """The way channels are named on screen: L and R for a stereo file, the number (from 1) otherwise."""
    return ("L", "R")[index] if n == 2 and index in (0, 1) else str(index + 1)


def metadata_rows(entries: Sequence = (), metric_key: Optional[str] = None, view: Optional[str] = None,
                  extra: Optional[Sequence[Sequence]] = None, metric_keys: Optional[Sequence[str]] = None,
                  channels: Optional[dict] = None) -> List[List[str]]:
    """Rows [label, value] of the Metadata sheet / CSV header: application, libraries, date, files, metric, then the
    rows the browser adds (section, field type, statistic, spectrum parameters ...). `channels` is {audio_id: [channels used, from 0]}:
    a file with more than one channel then states which one(s) the numbers come from."""
    libs = library_versions()
    rows: List[List[str]] = [
        [msg("Aplicativo", "Application"), f"{APP_NAME} {__version__}"],
        [msg("Data e hora", "Date and time"), utc_now()],
        [msg("Bibliotecas", "Libraries"), ", ".join(f"{k} {v}" for k, v in libs.items())],
    ]
    many = len(entries) > 1
    for i, e in enumerate(entries, start=1):
        p = f" {i}" if many else ""
        rows.append([msg(f"Arquivo{p}", f"File{p}"), str(e.name)])
        rows.append([msg(f"Taxa de amostragem{p}", f"Sample rate{p}"), f"{e.sample_rate} Hz"])
        rows.append([msg(f"Canais{p}", f"Channels{p}"), str(e.channels)])
        used = (channels or {}).get(getattr(e, "audio_id", None))
        if e.channels > 1 and used:
            names = ", ".join(_channel_label(int(c), e.channels) for c in used)
            rows.append([msg(f"Canal usado{p}", f"Channel used{p}"), f"{names} " + msg(f"(de {e.channels})", f"(of {e.channels})")])
        rows.append([msg(f"Duração{p}", f"Duration{p}"), f"{e.duration_s:.3f} s"])
        rows.append([msg(f"Calibração{p}", f"Calibration{p}"), calibration_text(e)])
        hist = list(getattr(e, "history", None) or [])
        if hist:
            # how a processed file was made, with the parameters (#280): the name only carried "[high-pass]"
            rows.append([msg(f"Processamento{p}", f"Processing{p}"), " → ".join(hist)])
    keys = list(metric_keys or ([metric_key] if metric_key else []))
    for k in keys:
        std = metric_standard(k)
        if std:
            rows.append([msg("Métrica", "Metric"), str(k)])
            rows.append([msg("Norma e implementação", "Standard and implementation"), std])
    if view == "octave":
        rows.append([msg("Método de oitava", "Octave method"), OCTAVE_METHOD])
    for r in extra or []:
        if len(r) >= 2:
            rows.append([str(r[0]), str(r[1])])
    return rows
