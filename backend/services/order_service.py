"""Order and RPM analysis of one file (#45): RPM curve (tachometer channel or the sound itself), RPM x frequency and
RPM x order maps, order cuts and the overall level against RPM. The signal processing is in processing/order_analysis.py."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np

from processing import order_analysis as oa
from services.audio_service import ChannelError, _mono, _section, channel_name, check_channel, n_channels
from services.session_store import AudioEntry, audio_ram_mb
from utils import limits
from utils.lang import msg


class OrderError(ValueError):
    """The order analysis cannot run with these settings (HTTP 400)."""


def _db_list(a: np.ndarray, ref: float, floor: float) -> List[Optional[float]]:
    """dB values rounded to 0.1, None where nothing was measured; values below `floor` are drawn as the floor."""
    with np.errstate(divide="ignore", invalid="ignore"):
        d = 10.0 * np.log10(np.maximum(a, 1e-30) / (ref * ref))
    d = np.round(np.maximum(d, floor), 1)
    return [None if not np.isfinite(v) or not np.isfinite(p) else float(v) for v, p in zip(d.ravel(), a.ravel())]


def _rows(a: np.ndarray, ref: float, floor: float) -> List[List[Optional[float]]]:
    flat = _db_list(a, ref, floor)
    n = a.shape[1]
    return [flat[i * n:(i + 1) * n] for i in range(a.shape[0])]


def compute_orders(entry: AudioEntry, p: Dict[str, Any], t0: Optional[float] = None,
                   t1: Optional[float] = None) -> Dict[str, Any]:
    ch = check_channel(entry, p.get("channel", 0))
    n_orig = n_channels(entry)
    source = str(p.get("rpm_source", "tacho"))
    if source not in ("tacho", "sound"):
        raise OrderError(msg("Origem da RPM inválida (use tacômetro ou som).", "Invalid RPM source (use tacho or sound)."))
    sec = _section(entry, t0, t1, as_float64=False)
    e = sec.entry
    sr = e.sample_rate
    limits.check_budget("orders", e.duration_s, sr, audio_ram_mb())

    x = _mono(e.data, ch if e.data.ndim > 1 else 0)
    calibrated = entry.calibration_pa is not None
    if calibrated:
        x = x * entry.calibration_pa
    # dB SPL re 20 uPa; uncalibrated, dBFS with 0 dBFS = a full-scale sine (RMS 1/sqrt 2), as the spectrogram view
    ref = 20e-6 if calibrated else 1.0 / np.sqrt(2.0)

    max_order = float(np.clip(float(p.get("max_order", 20.0)), 1.0, 200.0))
    order_res = float(p.get("order_resolution", 0.125))
    if order_res not in (1.0, 0.5, 0.25, 0.125, 0.0625):
        raise OrderError(msg("Resolução de ordem inválida.", "Invalid order resolution."))
    dyn = float(np.clip(float(p.get("dyn_range", 80.0)), 20.0, 160.0))

    # ── RPM curve
    info: Dict[str, Any] = {"source": source}
    try:
        if source == "tacho":
            tch = p.get("tacho_channel")
            if tch is None:
                raise OrderError(msg("Escolha o canal do tacômetro.", "Choose the tachometer channel."))
            tch = check_channel(entry, tch)
            if tch == ch:
                raise OrderError(msg("O canal do tacômetro não pode ser o canal analisado.",
                                     "The tachometer channel cannot be the analysed channel."))
            ppr = int(p.get("ppr", 1))
            if not 1 <= ppr <= 10000:
                raise OrderError(msg("Pulsos por rotação: de 1 a 10000.", "Pulses per revolution: 1 to 10000."))
            r = oa.rpm_from_tacho(_mono(e.data, tch), sr, ppr, p.get("tacho_level"), float(p.get("hysteresis", 0.1)))
            t_rpm, rpm = r["t"], r["rpm"]
            info.update(tacho_channel=tch, tacho_channel_name=channel_name(tch, n_orig), ppr=ppr,
                        n_pulses=r["n_edges"], n_dropped=r["n_dropped"])
        else:
            o_ref = float(p.get("ref_order", 1.0))
            lo, hi = float(p.get("rpm_min", 500.0)), float(p.get("rpm_max", 6000.0))
            r = oa.rpm_from_sound(x, sr, o_ref, lo, hi)
            t_rpm, rpm = r["t"], r["rpm"]
            # the ridge stuck at an end of the range: probably the wrong order, or a range that does not hold the RPM
            at_edge = float(np.mean((rpm <= lo * 1.01) | (rpm >= hi * 0.99)))
            # a change of slope worth 10 % of the speed between two frames (second difference): a real shaft does not do that,
            # the ridge switched to another order (it may glide from one order to the other over a few frames)
            jumps = int(np.sum(np.abs(np.diff(rpm, 2)) > 0.1 * rpm[1:-1])) if rpm.size > 2 else 0
            info.update(ref_order=o_ref, rpm_min=lo, rpm_max=hi,
                        strength_db=round(float(np.median(r["strength"])), 1), at_edge=round(at_edge, 3), jumps=jumps)
    except (OrderError, ChannelError):
        raise
    except ValueError as ex:
        raise OrderError(_explain(str(ex))) from None
    if rpm.size < 2 or not np.all(np.isfinite(rpm)) or np.min(rpm) <= 0:
        raise OrderError(msg("Não foi possível obter uma curva de RPM.", "No RPM curve could be obtained."))

    # ── Maps
    try:
        # default top of the frequency map: the highest order at the highest speed, with a margin
        fmax = float(p["fmax"]) if p.get("fmax") else min(1.25 * max_order * float(np.max(rpm)) / 60.0, sr / 2)
        fm = oa.rpm_frequency_map(x, sr, t_rpm, rpm, int(p.get("nfft", 4096)), 0.75, p.get("rpm_step"), fmax)
        y, spr, rpm_y, f_cut = oa.angular_resample(x, sr, t_rpm, rpm, max_order)
        blocks = oa.order_blocks(y, spr, rpm_y, order_res, max_order, 0.5, f_cut)
    except ValueError as ex:
        raise OrderError(_explain(str(ex))) from None
    del y, rpm_y
    step = fm["rpm_step"]
    centres = fm["rpm"]
    om = oa._bin_power(blocks["rpm"], blocks["power"], centres, step)
    keep_o = blocks["order"] <= max_order + 1e-9
    om = om[:, keep_o]

    cuts_req = _parse_orders(p.get("cuts", "1,2"), max_order)
    res = blocks["order_resolution"]
    off = [o for o in cuts_req if abs(o / res - round(o / res)) > 1e-6]
    if off:
        # a cut reads the line of the order: an order between two lines would read its neighbour's level
        raise OrderError(msg(f"A ordem {off[0]:g} não cai numa linha com resolução {res:g}: escolha uma resolução mais fina.",
                             f"Order {off[0]:g} does not fall on a line at resolution {res:g}: choose a finer resolution."))
    srt = sorted(set(cuts_req))
    close = [(a, b) for a, b in zip(srt, srt[1:]) if b - a < 3 * res - 1e-9]   # their cuts share a line (leak)
    cuts = []
    for o in cuts_req:
        c = oa.order_cut(blocks, o)[:, None]
        cuts.append({"order": o, "level_db": [v for v in _db_list(oa._bin_power(blocks["rpm"], c, centres, step)[:, 0],
                                                                   ref, -300.0)]})

    # Overall level per RPM step (mean square of the frames), and the colour range of the two maps
    overall = np.nansum(fm["power"], axis=1) / oa.HANN_ENBW
    overall[np.all(np.isnan(fm["power"]), axis=1)] = np.nan
    vmax = float(np.nanmax(oa.level_db(np.concatenate([fm["power"].ravel(), om.ravel()]), ref)))
    vmin = vmax - dyn

    rows_with_data = ~np.all(np.isnan(fm["power"]), axis=1)
    return {
        "rpm_curve": {"t": np.round(t_rpm + sec.offset_s, 4).tolist(), "rpm": np.round(rpm, 1).tolist()},
        "rpm_info": info,
        "rpm_axis": np.round(centres, 1).tolist(),
        "rpm_step": step,
        "rows_with_data": rows_with_data.tolist(),
        "freq_map": {"f": np.round(fm["f"], 2).tolist(), "level_db": _rows(fm["power"], ref, vmin), "df": round(fm["df"], 3)},
        "order_map": {"order": np.round(blocks["order"][keep_o], 4).tolist(), "level_db": _rows(om, ref, vmin),
                      "order_resolution": blocks["order_resolution"], "samples_per_rev": spr,
                      "lowpass_hz": round(f_cut, 1)},
        "cuts": cuts,
        "close_cuts": [[a, b] for a, b in close],
        "overall_db": _db_list(overall, ref, -300.0),
        "z_min": vmin, "z_max": vmax,
        "unit": "dB SPL" if calibrated else "dBFS",
        "calibrated": calibrated,
        "section": sec.span,
        **({"channel": ch, "channel_name": channel_name(ch, n_orig)} if n_orig > 1 else {}),
    }


def _parse_orders(v: Any, max_order: float) -> List[float]:
    if isinstance(v, (list, tuple)):
        items = list(v)
    else:
        items = [s for s in str(v).replace(";", ",").split(",") if s.strip()]
    out: List[float] = []
    for s in items[:8]:
        try:
            o = float(s)
        except (TypeError, ValueError):
            raise OrderError(msg(f"Ordem inválida: {s}", f"Invalid order: {s}")) from None
        if not 0 < o <= max_order:
            raise OrderError(msg(f"A ordem {o:g} está fora de 0 a {max_order:g}.", f"Order {o:g} is outside 0 to {max_order:g}."))
        out.append(o)
    return out


_MESSAGES = {
    "tacho: fewer than 3 pulses found": ("Menos de 3 pulsos no canal do tacômetro: confira o canal e o trecho.",
                                         "Fewer than 3 pulses on the tachometer channel: check the channel and the section."),
    "tacho: pulses too irregular": ("Os pulsos do tacômetro são irregulares demais.", "The tachometer pulses are too irregular."),
    "fewer than 2 revolutions in the signal": ("Menos de 2 rotações no trecho.", "Fewer than 2 revolutions in the section."),
}


def _explain(text: str) -> str:
    pt_en = _MESSAGES.get(text)
    if pt_en:
        return msg(*pt_en)
    return msg(f"Análise de ordens: {text}", f"Order analysis: {text}")
