"""What the server accepts as a product target set (#402), one saved item of kind `targets` per set.

The same rules as `frontend/src/utils/targetSets.ts`: exactly these fields, short texts, finite numbers, a known statistic
and only the settings a limit block may carry. Metric and analysis names are checked for their shape, not against a list:
a new metric of the browser needs nothing here, and the browser refuses a set it cannot read in full.
"""
from __future__ import annotations

import math
import re

FORMAT = "pysqa-targets"
MAX_NAME = 80
MAX_DESCRIPTION = 500
MAX_UNIT = 20
MAX_TABLE_LIMITS = 60
MAX_FLOW_LIMITS = 12
MAX_MASK = 20000
STATS = ("global", "n5", "n10", "max")
FLOW_NUMBERS = {"x_min", "x_max", "min_cover", "smooth_pts", "fail_points"}
FLOW_BOOLS = {"need_cal", "outside_fail"}
FLOW_TEXTS = {"limit_mode", "on_curve", "on_value", "mask", "v_ref", "v_up", "v_lo", "on_warning", "apply_group", "unit", "x_unit"}
_KEY = re.compile(r"^[a-z][a-z0-9_]{1,40}$")
_TIME = re.compile(r"^(\d{4}-\d{2}-\d{2}T[\d:.]+Z)?$")
_CONTROL = re.compile("[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]")
_MASK_BAD = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def _number(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and abs(value) <= 1e12


def _text(value, most: int, required: bool = False) -> bool:
    return isinstance(value, str) and len(value) <= most and not _CONTROL.search(value) and (bool(value.strip()) or not required)


def _limit_problem(lim) -> str | None:
    if not isinstance(lim, dict) or set(lim) != {"metric", "stat", "min", "max", "unit"}:
        return "a limit must have exactly metric, stat, min, max and unit"
    if not (isinstance(lim["metric"], str) and _KEY.match(lim["metric"])):
        return "bad metric"
    if lim["stat"] not in STATS:
        return "unknown statistic"
    if not all(v is None or _number(v) for v in (lim["min"], lim["max"])) or (lim["min"] is None and lim["max"] is None):
        return "a limit needs a minimum or a maximum, as finite numbers"
    if not _text(lim["unit"], MAX_UNIT):
        return "bad unit"
    return None


def _flow_problem(entry) -> str | None:
    if not isinstance(entry, dict) or set(entry) != {"analysis", "limit"}:
        return "a flow limit must have exactly analysis and limit"
    analysis, limit = entry["analysis"], entry["limit"]
    if not (isinstance(analysis, dict) and set(analysis) == {"type", "params"} and isinstance(analysis["type"], str)
            and _KEY.match(analysis["type"]) and isinstance(analysis["params"], dict) and len(analysis["params"]) <= 24):
        return "bad analysis"
    for key, value in analysis["params"].items():
        if not (_KEY.match(key) and (isinstance(value, bool) or _number(value) or _text(value, 200))):
            return "bad analysis setting"
    if not isinstance(limit, dict) or not set(limit) <= FLOW_NUMBERS | FLOW_BOOLS | FLOW_TEXTS:
        return "unknown limit setting"
    for key, value in limit.items():
        if key in FLOW_BOOLS:
            ok = isinstance(value, bool)
        elif key in FLOW_NUMBERS:
            ok = _number(value) or value == ""
        elif key == "mask":
            ok = isinstance(value, str) and len(value) <= MAX_MASK and not _MASK_BAD.search(value)
        else:
            ok = _text(value, 200)
        if not ok:
            return f"bad value of {key}"
    if not (limit.get("limit_mode") == "mask" or (limit.get("limit_mode") == "value" and limit.get("v_ref", "abs") == "abs")):
        return "a set holds masks and bounds on a single value only"
    if not _text(limit.get("unit"), MAX_UNIT, required=True):
        return "a flow limit needs its unit"
    return None


def problem(payload: dict) -> str | None:
    """Why this payload is not a target set; None when it is."""
    if (set(payload) != {"format", "version", "name", "description", "savedAt", "limits", "flow"} or payload["format"] != FORMAT
            or payload["version"] != 1):
        return f"not a {FORMAT} payload"
    if not (_text(payload["name"], MAX_NAME, required=True) and _text(payload["description"], MAX_DESCRIPTION)):
        return "bad name or description"
    if not (isinstance(payload["savedAt"], str) and len(payload["savedAt"]) <= 32 and _TIME.match(payload["savedAt"])):
        return "bad date"
    limits, flow = payload["limits"], payload["flow"]
    if not (isinstance(limits, list) and len(limits) <= MAX_TABLE_LIMITS and isinstance(flow, list) and len(flow) <= MAX_FLOW_LIMITS
            and limits + flow):
        return f"a set has 1 to {MAX_TABLE_LIMITS} table limits and up to {MAX_FLOW_LIMITS} flow limits"
    for why in [_limit_problem(x) for x in limits] + [_flow_problem(x) for x in flow]:
        if why:
            return why
    if len({x["metric"] for x in limits}) != len(limits):
        return "two limits of the same metric"
    return None
