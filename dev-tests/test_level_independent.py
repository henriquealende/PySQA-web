"""The Batch metrics a limit may judge on an uncalibrated file (#409) are the ones whose values do not change with the gain of the
signal. The list lives in frontend/src/utils/batchLimits.ts (LEVEL_INDEPENDENT_METRICS); this runs every metric in it on the same
signals from +20 to -80 dB and compares the value and the statistics a column can show. No server.
Run from backend/: python ../dev-tests/test_level_independent.py
"""
import os
import re
import sys

import numpy as np

sys.path.insert(0, os.getcwd())
from services import audio_service as A  # noqa: E402

FAILS = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f"  {detail}"))
    if not ok:
        FAILS.append(name)


here = os.path.dirname(os.path.abspath(__file__))
source = open(os.path.join(here, "..", "frontend", "src", "utils", "batchLimits.ts"), encoding="utf-8").read()
found = re.search(r"LEVEL_INDEPENDENT_METRICS[^=]*=\s*\[([^\]]*)\]", source)
METRICS = re.findall(r"'([a-z0-9_]+)'", found.group(1)) if found else []
check("the list is read from batchLimits.ts", bool(METRICS))

SR = 48000
t = np.arange(int(7.0 * SR)) / SR          # long enough for two 3 s spectra: tonal audibility then has a time series
rng = np.random.default_rng(1)
noise = rng.standard_normal(len(t))
noise /= np.sqrt(np.mean(noise ** 2))


def sine(f, rms):
    return np.sqrt(2) * rms * np.sin(2 * np.pi * f * t)


clicks = 0.02 * noise + sine(250, 0.04) + sine(3150, 0.03)
for k in range(1, 13):
    clicks[k * SR // 2: k * SR // 2 + 96] += 0.6 * np.hanning(96)
SIGNALS = {
    "a tone in noise": sine(1000, 0.05) + 0.05 * noise,
    "modulated noise": 0.06 * noise * (1 + 0.8 * np.sin(2 * np.pi * 4 * t)),
    "low tone, high tone and clicks": clicks,
}
GAINS_DB = (20, 0, -20, -40, -80)


def values(x, key):
    """The four numbers a Batch column can show (global, N5, N10, maximum)."""
    r = A._finite(A._dispatch_metric(x, SR, key))
    if "error" in r:
        return ("error", r["error"])
    A._add_statistics(r)
    st = r.get("stats") or {}
    ex = st.get("exceeded") or {}
    return (r.get("global"), ex.get("5"), ex.get("10"), st.get("max"))


def same(a, b):
    if a is None or b is None:
        return a is None and b is None
    return abs(a - b) <= 0.005 + 1e-4 * abs(a)          # the results are rounded


for key in METRICS:
    seen_value = False
    for name, x in SIGNALS.items():
        ref = values(x, key)
        check(f"{key}, {name}: computed", ref[0] != "error", ref)
        seen_value = seen_value or (ref[0] not in (None, "error") and ref[0] != 0)
        for g in GAINS_DB:
            if g == 0:
                continue
            got = values(x * 10 ** (g / 20), key)
            check(f"{key}, {name}: {g:+d} dB gives the same values",
                  len(got) == len(ref) and all(same(a, b) for a, b in zip(ref, got)), f"{ref} -> {got}")
    check(f"{key}: at least one signal gives a value other than zero (the test is not empty)", seen_value)

print(f"\nFAILS: {len(FAILS)} {FAILS}")
sys.exit(1 if FAILS else 0)
