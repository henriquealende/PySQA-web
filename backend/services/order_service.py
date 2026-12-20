"""Order and RPM analysis of one file (#45): RPM curve (tachometer channel or the sound itself), RPM x frequency and
RPM x order maps, order cuts and the overall level against RPM; Vold-Kalman order tracking (levels, and a new file with only the
orders or without them). The signal processing is in processing/order_analysis.py and processing/vold_kalman.py."""
from __future__ import annotations

from typing import Any, Dict, List, Optional

import numpy as np

from processing import order_analysis as oa
from processing import vold_kalman as vk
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


def _rpm_curve(entry: AudioEntry, e: AudioEntry, x: np.ndarray, p: Dict[str, Any], ch: int, sr: int):
    """The RPM curve of a section `e` of `entry`: (t, rpm, info), from a tachometer channel or the ridge of an order in x."""
    source = str(p.get("rpm_source", "tacho"))
    if source not in ("tacho", "sound"):
        raise OrderError(msg("Origem da RPM inválida (use tacômetro ou som).", "Invalid RPM source (use tacho or sound)."))
    n_orig = n_channels(entry)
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
            # the ridge stuck at an end of the range (probably the wrong order, or a range that does not hold the RPM), changes of
            # slope a shaft cannot make (the ridge switched order) and lines under the ridge (the reference may be a multiple): #205
            info.update(ref_order=o_ref, rpm_min=lo, rpm_max=hi,
                        strength_db=round(float(np.median(r["strength"])), 1), at_edge=round(r["at_edge"], 3), jumps=r["jumps"],
                        sub={str(m): round(v, 3) for m, v in r["sub"].items()})
            # a channel that is a pulse train: the RPM would be exact from it (#144)
            for k in range(n_orig):
                if k != ch and oa.looks_like_tacho(_mono(e.data, k), sr):
                    info.update(tacho_suggest=k, tacho_suggest_name=channel_name(k, n_orig))
                    break
    except (OrderError, ChannelError):
        raise
    except ValueError as ex:
        raise OrderError(_explain(str(ex))) from None
    if rpm.size < 2 or not np.all(np.isfinite(rpm)) or np.min(rpm) <= 0:
        raise OrderError(msg("Não foi possível obter uma curva de RPM. Com tacômetro, confira o canal e os pulsos por rotação; pelo som, confira a ordem de referência e a faixa de RPM.",
                                 "No RPM curve could be obtained. With a tachometer, check the channel and the pulses per revolution; from the sound, check the reference order and the RPM range."))

    return t_rpm, rpm, info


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
    # a cut above the highest order raises it to fit (and says so), instead of refusing the whole analysis (#144)
    cuts_req = _parse_orders(p.get("cuts", "1,2"), 200.0)
    asked_max = max_order
    if cuts_req and max(cuts_req) > max_order:
        max_order = float(min(np.ceil(max(cuts_req)), 200.0))
    order_res = float(p.get("order_resolution", 0.125))
    if order_res not in (1.0, 0.5, 0.25, 0.125, 0.0625):
        raise OrderError(msg("Resolução de ordem inválida.", "Invalid order resolution."))
    dyn = float(np.clip(float(p.get("dyn_range", 80.0)), 20.0, 160.0))

    t_rpm, rpm, info = _rpm_curve(entry, e, x, p, ch, sr)

    # ── Maps
    try:
        # default top of the frequency map: the highest order at the highest speed, with a margin
        fmax = float(p["fmax"]) if p.get("fmax") else min(1.25 * max_order * float(np.max(rpm)) / 60.0, sr / 2)
        y, spr, rpm_y, f_cut = oa.angular_resample(x, sr, t_rpm, rpm, max_order)
        blocks = oa.order_blocks(y, spr, rpm_y, order_res, max_order, 0.5, f_cut)
        # automatic step: not finer than the RPM change of one order block, so the order cuts have no holes (#223)
        step_req = p.get("rpm_step") or oa.auto_rpm_step(rpm, blocks["rpm"])
        fm = oa.rpm_frequency_map(x, sr, t_rpm, rpm, int(p.get("nfft", 4096)), 0.75, step_req, fmax)
    except ValueError as ex:
        raise OrderError(_explain(str(ex))) from None
    del y, rpm_y
    step = fm["rpm_step"]
    centres = fm["rpm"]
    om = oa._bin_power(blocks["rpm"], blocks["power"], centres, step)
    keep_o = blocks["order"] <= max_order + 1e-9
    om = om[:, keep_o]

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
        "max_order": max_order,
        **({"max_order_raised": [asked_max, max_order]} if max_order > asked_max else {}),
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


# ── Vold-Kalman order tracking (#45, stage 3) ─────────────────────────────────────────────────────────────────────────

VK_MAX_SWEEPS = 12        # joint extraction: Gauss-Seidel sweeps at most (it usually settles in 4 to 8)


def _vk_check_time(duration_s: float, sr: int, n_orders: int, joint: bool) -> None:
    """The time of the worst case: every order solved in every sweep (plus the last one), counted as audio seconds."""
    solves = n_orders * (VK_MAX_SWEEPS if joint and n_orders > 1 else 1)
    limits.check_time("vold_kalman", duration_s * solves, sr)


def _vk_settings(p: Dict[str, Any]) -> tuple[List[float], float, int]:
    orders = _parse_orders(p.get("vk_orders") or p.get("cuts", "1,2"), 200.0)
    if not orders:
        raise OrderError(msg("Indique ao menos uma ordem.", "Name at least one order."))
    bw = float(p.get("vk_bandwidth", 5.0))
    if not 0.1 <= bw <= 200.0:
        raise OrderError(msg("Largura de banda do Vold-Kalman: de 0,1 a 200 Hz.", "Vold-Kalman bandwidth: 0.1 to 200 Hz."))
    poles = int(p.get("vk_poles", 2))
    if poles not in vk.POLES:
        raise OrderError(msg("Polos do Vold-Kalman: 1 ou 2.", "Vold-Kalman poles: 1 or 2."))
    return orders, bw, poles


def _above_nyquist(orders: List[float], rpm: np.ndarray, bw: float, sr: int) -> List[float]:
    top = float(np.max(rpm)) / 60.0
    return [o for o in orders if o * top + bw / 2 >= sr / 2]


def compute_vold_kalman(entry: AudioEntry, p: Dict[str, Any], t0: Optional[float] = None,
                        t1: Optional[float] = None) -> Dict[str, Any]:
    """Each order's RMS level in time and per RPM step, from its Vold-Kalman envelope (RMS = √2·|z|)."""
    ch = check_channel(entry, p.get("channel", 0))
    orders, bw, poles = _vk_settings(p)
    sec = _section(entry, t0, t1, as_float64=False)
    e = sec.entry
    sr = e.sample_rate
    joint = bool(p.get("vk_joint", True)) and len(orders) > 1
    _vk_check_time(e.duration_s, sr, len(orders), joint)
    # memory: one solve, plus the order signals kept in float32 while they are extracted together (measured away from Render:
    # +125 MB for 3 orders over 60 s, about a quarter of one solve per order)
    limits.check_budget("vold_kalman", e.duration_s * (1 + (0.25 * len(orders) if joint else 0)), sr, audio_ram_mb(), time_kind="")
    x = _mono(e.data, ch if e.data.ndim > 1 else 0)
    calibrated = entry.calibration_pa is not None
    if calibrated:
        x = x * entry.calibration_pa
    ref = 20e-6 if calibrated else 1.0 / np.sqrt(2.0)

    t_rpm, rpm, info = _rpm_curve(entry, e, x, p, ch, sr)
    high = _above_nyquist(orders, rpm, bw, sr)
    if high:
        raise OrderError(msg(f"A ordem {high[0]:g} passa da metade da taxa de amostragem nesta RPM.",
                             f"Order {high[0]:g} goes above half the sample rate at this RPM."))
    n = x.size
    rev = oa.shaft_revolutions(n, sr, t_rpm, rpm)
    hop = max(1, sr // 100)                      # one value every 10 ms
    nb = n // hop
    t_out = (np.arange(nb) + 0.5) * hop / sr
    rpm_out = oa.rpm_at(t_out, t_rpm, rpm)
    centres, step = oa.rpm_bins(rpm, p.get("rpm_step"))
    # the zero-phase filter needs about 1/B to settle at each end of the measured RPM (before the first tachometer pulse the
    # RPM, so the order's phase, is only held flat): those stretches stay out of the RPM steps and the overall value
    edge = 1.0 / bw
    inner = (t_out >= max(t_rpm[0], 0.0) + edge) & (t_out <= min(t_rpm[-1], n / sr) - edge)
    if not np.any(inner):
        raise OrderError(msg(f"Trecho curto demais para {bw:g} Hz: precisa de mais de {2 * edge:g} s.",
                             f"Section too short for {bw:g} Hz: it needs more than {2 * edge:g} s."))

    def blocks(ms: np.ndarray) -> np.ndarray:
        return ms[:nb * hop].reshape(nb, hop).mean(axis=1)

    out: List[Optional[Dict[str, Any]]] = [None] * len(orders)

    def keep(k: int, z: np.ndarray) -> None:
        ms = blocks(2.0 * (z.real ** 2 + z.imag ** 2))
        per_rpm = oa._bin_power(rpm_out[inner], ms[inner, None], centres, step)[:, 0]
        out[k] = {"order": orders[k], "level_db": _db_list(ms, ref, -300.0), "rpm_level_db": _db_list(per_rpm, ref, -300.0),
                  "overall_db": _db_list(np.array([np.mean(ms[inner])]), ref, -300.0)[0]}

    sweeps, change = 1, 0.0
    try:
        if joint:
            _, _, sweeps, change = vk.joint(x, sr, rev, orders, bw, poles, VK_MAX_SWEEPS, on_envelope=keep)
        else:
            for k, o in enumerate(orders):
                keep(k, vk.envelope(x, sr, rev, o, bw, poles))
    except ValueError as ex:
        raise OrderError(_explain(str(ex))) from None
    # the overall level over the same time as the filter's (about 1/B), not every 10 ms, which would follow each low period
    from scipy.ndimage import uniform_filter1d
    total = uniform_filter1d(blocks(x * x), size=max(1, int(round(edge / 0.01))), mode="nearest")
    return {
        "t": np.round(t_out + sec.offset_s, 3).tolist(),
        "rpm": np.round(rpm_out, 1).tolist(),
        "rpm_axis": np.round(centres, 1).tolist(),
        "rpm_step": step,
        "orders": out,
        "total_db": _db_list(total, ref, -300.0),
        "total_rpm_db": _db_list(oa._bin_power(rpm_out[inner], total[inner, None], centres, step)[:, 0], ref, -300.0),
        "bandwidth": bw,
        "poles": poles,
        "joint": joint,
        "sweeps": sweeps,
        "converged": bool(not joint or change <= 5e-3),
        "edge_s": round(edge, 3),
        "rpm_info": info,
        "unit": "dB SPL" if calibrated else "dBFS",
        "calibrated": calibrated,
        "section": sec.span,
        **({"channel": ch, "channel_name": channel_name(ch, n_channels(entry))} if n_channels(entry) > 1 else {}),
    }


def _vk_parts(entry: AudioEntry, p: Dict[str, Any], extra_copies: float = 0.0, info_out: Optional[Dict[str, Any]] = None):
    """The whole of `entry` split by Vold-Kalman: (orders, data as (n, channels), tachometer channel or None, parts) where
    parts[k] is order k in every channel, shape (n, channels), float32 (zero in the tachometer channel). `extra_copies`
    is the memory the caller keeps besides (in file lengths per order) for the budget check."""
    ch = check_channel(entry, p.get("channel", 0))
    orders, bw, poles = _vk_settings(p)
    sr = entry.sample_rate
    nch = max(1, n_channels(entry))
    joint = bool(p.get("vk_joint", True)) and len(orders) > 1
    _vk_check_time(entry.duration_s * nch, sr, len(orders), joint)
    limits.check_budget("vold_kalman", entry.duration_s * nch * (1 + (0.25 * len(orders) if joint else 0) + extra_copies * len(orders)),
                        sr, audio_ram_mb(), can_select=False, time_kind="")
    x = _mono(entry.data, ch if entry.data.ndim > 1 else 0)
    t_rpm, rpm, info = _rpm_curve(entry, entry, x, p, ch, sr)
    if info_out is not None:                                   # the RPM and its plausibility, for the caller's warnings (#205)
        info_out.update(info, rpm_lo=float(np.min(rpm)), rpm_hi=float(np.max(rpm)))
    high = _above_nyquist(orders, rpm, bw, sr)
    if high:
        raise OrderError(msg(f"A ordem {high[0]:g} passa da metade da taxa de amostragem nesta RPM.",
                             f"Order {high[0]:g} goes above half the sample rate at this RPM."))
    rev = oa.shaft_revolutions(x.size, sr, t_rpm, rpm)
    tch = info.get("tacho_channel")
    data = entry.data if entry.data.ndim > 1 else entry.data[:, None]
    parts = np.zeros((len(orders),) + data.shape, dtype=np.float32)
    try:
        for c in range(data.shape[1]):
            if c == tch:
                continue
            xc = data[:, c].astype(np.float64)
            if joint:
                parts[:, :, c] = vk.joint(xc, sr, rev, orders, bw, poles, VK_MAX_SWEEPS)[1]
            else:
                for k, o in enumerate(orders):
                    parts[k, :, c] = vk.order_signal(vk.envelope(xc, sr, rev, o, bw, poles), rev, o)
    except ValueError as ex:
        raise OrderError(_explain(str(ex))) from None
    return orders, data, tch, parts


def _order_tag(orders: List[float], remove: bool = False) -> str:
    return ("[minus_order_" if remove else "[order_") + "+".join(f"{o:g}" for o in orders) + "]"


def _keep(p: Dict[str, Any], orders: List[float]) -> List[int]:
    """Indexes of the orders `vk_keep` names (all of them when absent): each must be one of the extracted orders."""
    raw = p.get("vk_keep")
    if raw in (None, "", []):
        return list(range(len(orders)))
    idx = []
    for o in _parse_orders(raw, 200.0):
        hit = [k for k, q in enumerate(orders) if abs(q - o) < 1e-9]
        if not hit:
            raise OrderError(msg(f"A ordem {o:g} não está entre as ordens extraídas.", f"Order {o:g} is not among the extracted orders."))
        if hit[0] not in idx:
            idx.append(hit[0])
    return idx


def vold_kalman_data(entry: AudioEntry, p: Dict[str, Any], info_out: Optional[Dict[str, Any]] = None) -> tuple[np.ndarray, str]:
    """A new file from the whole of `entry`: only the named orders (`mode` extract; `vk_keep` picks some of them, the
    others still extracted with them so a joint extraction gives the same parts) or the file without them (remove),
    every channel but the tachometer one (kept as it is, so the new file can be analysed again). Data in the file's own units."""
    mode = str(p.get("mode", "extract"))
    if mode not in ("extract", "remove"):
        raise OrderError(msg("Modo inválido (extrair ou remover).", "Invalid mode (extract or remove)."))
    orders, _, _ = _vk_settings(p)
    keep = _keep(p, orders) if mode == "extract" else list(range(len(orders)))
    orders, data, tch, parts = _vk_parts(entry, p, info_out=info_out)
    part = parts[keep].sum(axis=0, dtype=np.float32)
    new = part if mode == "extract" else (data.astype(np.float32) - part)
    if tch is not None:
        new[:, tch] = data[:, tch]
    tag = _order_tag([orders[k] for k in keep], mode == "remove")
    return (new if entry.data.ndim > 1 else new[:, 0]), tag


def vold_kalman_split(entry: AudioEntry, p: Dict[str, Any]) -> List[tuple[Optional[float], np.ndarray, str]]:
    """Each order on its own and the rest (the file without them), from one extraction: [(order, data, tag), ...,
    (None, rest, tag)]. The same data as `vold_kalman_data` with `vk_keep` = that order, or mode remove."""
    orders, data, tch, parts = _vk_parts(entry, p, extra_copies=0.5)
    mono = entry.data.ndim == 1
    out: List[tuple[Optional[float], np.ndarray, str]] = []
    for k, o in enumerate(orders):
        d = parts[k].copy()
        if tch is not None:
            d[:, tch] = data[:, tch]
        out.append((o, d[:, 0] if mono else d, _order_tag([o])))
    rest = data.astype(np.float32) - parts.sum(axis=0, dtype=np.float32)
    if tch is not None:
        rest[:, tch] = data[:, tch]
    out.append((None, rest[:, 0] if mono else rest, _order_tag(orders, remove=True)))
    return out
