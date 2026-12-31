"""What the server accepts in the sensor library (#401), the one item of kind `sensors`.

The same rules as `frontend/src/utils/sensors.ts`. Unlike the other kinds, the payload is checked here: exactly these
fields, short texts, finite positive numbers in range, real dates and a unit that fits the kind of sensor.
"""
from __future__ import annotations

import math
import re
from datetime import date

FORMAT = "pysqa-sensors"
MAX_SENSORS = 200
MAX_TEXT = 80
MAX_VALIDITY_MONTHS = 600
UNITS = ("mV/Pa", "mV/(m/s2)", "mV/N")
KIND_UNIT = {"microphone": "mV/Pa", "accelerometer": "mV/(m/s2)", "hammer": "mV/N", "other": None}
FS_RANGE = (1e-3, 1e3)
_FIELDS = {"id", "name", "kind", "maker", "model", "serial", "sensitivity", "unit", "fsVoltage", "calibratedOn", "validityMonths"}
_ID = re.compile(r"^[A-Za-z0-9_-]{4,64}$")
_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})$")
_CONTROL = re.compile("[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]")


def _number(value, low: float, high: float) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value) and low <= value <= high


def _text(value, required: bool = False) -> bool:
    return isinstance(value, str) and len(value) <= MAX_TEXT and not _CONTROL.search(value) and (bool(value.strip()) or not required)


def _date(value) -> bool:
    if value == "":
        return True
    got = _DATE.match(value) if isinstance(value, str) else None
    if not got or not 1900 <= int(got[1]) <= 2999:
        return False
    try:
        date(int(got[1]), int(got[2]), int(got[3]))
    except ValueError:
        return False
    return True


def _sensor_problem(s) -> str | None:
    if not isinstance(s, dict) or set(s) != _FIELDS:
        return "a sensor must have exactly the fields " + ", ".join(sorted(_FIELDS))
    if not (isinstance(s["id"], str) and _ID.match(s["id"])):
        return "bad sensor id"
    if not (_text(s["name"], required=True) and all(_text(s[k]) for k in ("maker", "model", "serial"))):
        return f"name, maker, model and serial are texts of up to {MAX_TEXT} characters; the name is required"
    if not (isinstance(s["kind"], str) and s["kind"] in KIND_UNIT and s["unit"] in UNITS):
        return "unknown kind or unit"
    if KIND_UNIT[s["kind"]] not in (None, s["unit"]):
        return f"a {s['kind']} is in {KIND_UNIT[s['kind']]}"
    if not _number(s["sensitivity"], 1e-3 if s["unit"] == "mV/Pa" else 1e-4, 1e5):
        return "the sensitivity is not a positive number in range"
    if not _number(s["fsVoltage"], *FS_RANGE):
        return "the full-scale voltage is not a positive number in range"
    if not _date(s["calibratedOn"]):
        return "the calibration date is not a date (YYYY-MM-DD)"
    months = s["validityMonths"]
    if months is not None and not (isinstance(months, int) and not isinstance(months, bool) and 1 <= months <= MAX_VALIDITY_MONTHS):
        return f"the validity goes from 1 to {MAX_VALIDITY_MONTHS} months"
    return None


def problem(payload: dict) -> str | None:
    """Why this payload is not a sensor library; None when it is."""
    if set(payload) != {"format", "version", "sensors"} or payload["format"] != FORMAT or payload["version"] != 1:
        return f"not a {FORMAT} payload"
    sensors = payload["sensors"]
    if not isinstance(sensors, list) or len(sensors) > MAX_SENSORS:
        return f"sensors is a list of up to {MAX_SENSORS}"
    seen: set[str] = set()
    for s in sensors:
        why = _sensor_problem(s)
        if why:
            return why
        if s["id"] in seen:
            return "two sensors with the same id"
        seen.add(s["id"])
    return None
