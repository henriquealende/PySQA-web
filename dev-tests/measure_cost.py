"""Measure the memory and time of the metrics on the machine it runs on, to fill COST and TIME in backend/utils/limits.py.

Meant for the Render Shell (Dashboard > the service > Shell), so the numbers are those of the server (1 CPU, Linux):

    cd backend && python ../dev-tests/measure_cost.py              # the metrics measured away from Render, 10 and 30 s
    python ../dev-tests/measure_cost.py --long                     # also 60 s (more memory: run it when nobody is using the site)
    python ../dev-tests/measure_cost.py level_laf ipm --durations 5 20

Each case runs in its own process. The peak resident memory (VmHWM) is reset after a 1 s warm-up, so the growth printed is
the transient memory of the calculation alone (what COST models), not the imports. The run shares the server's memory:
it refuses a case that would not fit in what is free now. At the end it prints the fitted (base MB, MB per second) and
(fixed s, s per second) next to the current values, and a JSON block to paste in issue #37.
"""
import argparse
import json
import os
import subprocess
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.join(os.path.dirname(HERE), "backend")
SR = 48000

# The entries of COST / TIME that were measured away from Render (see the comments in limits.py)
DEFAULT = ["sharpness_aures", "sharpness_bismarck", "sharpness_fastl", "tnr_ecma", "pr_ecma", "sii_ansi", "fluctuation_ecma",
           "level_laf", "level_las", "modulation_spectrum", "tonal_audibility", "tonality_aures"]


def _status(field):
    with open("/proc/self/status", "r", encoding="ascii") as fh:
        for line in fh:
            if line.startswith(field + ":"):
                return int(line.split()[1]) / 1024
    return None


def child(key, seconds):
    """One case: warm up on 1 s, reset the peak, compute `seconds` of audio, print JSON."""
    sys.path.insert(0, BACKEND)
    os.chdir(BACKEND)
    import numpy as np
    from services import audio_service as svc

    def signal(n_s):
        rng = np.random.default_rng(1)
        n = int(n_s * SR)
        white = rng.standard_normal(n)
        spec = np.fft.rfft(white)
        f = np.fft.rfftfreq(n, 1 / SR)
        spec[1:] /= np.sqrt(f[1:])
        spec[0] = 0
        pink = np.fft.irfft(spec, n)
        pink *= 0.063 / np.sqrt(np.mean(pink ** 2))                          # about 70 dB SPL
        t = np.arange(n) / SR
        tone = 0.028 * np.sqrt(2) * np.sin(2 * np.pi * 1000 * t)              # 1 kHz at 63 dB
        am = 1 + 0.5 * np.sin(2 * np.pi * 4 * t)                              # 4 Hz modulation (fluctuation)
        return (pink + tone) * am

    svc._dispatch_metric(signal(1.0), SR, key)                                # imports, caches, first allocations
    x = signal(seconds)
    import gc
    gc.collect()
    try:                                                                      # give the warm-up's freed memory back to the system,
        import ctypes                                                         # or the case would reuse it and look cheaper
        ctypes.CDLL("libc.so.6").malloc_trim(0)
    except (OSError, AttributeError):
        pass
    reset = True
    try:
        with open("/proc/self/clear_refs", "w") as fh:                        # "5" resets VmHWM to the current RSS
            fh.write("5")
    except OSError:
        reset = False
    before = _status("VmRSS")
    t0 = time.perf_counter()
    res = svc._dispatch_metric(x, SR, key)
    dt = time.perf_counter() - t0
    peak = _status("VmHWM")
    err = res.get("error") if isinstance(res, dict) else None
    print(json.dumps({"key": key, "s": seconds, "mb": round(peak - before, 1), "time": round(dt, 2), "reset": reset, "error": err}))


def fit(points):
    """Least-squares line through (x, y) points; with one point the line goes through the origin."""
    if len(points) == 1:
        x, y = points[0]
        return 0.0, y / x
    n = len(points)
    mx = sum(p[0] for p in points) / n
    my = sum(p[1] for p in points) / n
    sxx = sum((p[0] - mx) ** 2 for p in points)
    slope = sum((p[0] - mx) * (p[1] - my) for p in points) / sxx if sxx else 0.0
    return my - slope * mx, slope


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("metrics", nargs="*", help="metric keys (default: the ones measured away from Render)")
    ap.add_argument("--durations", nargs="+", type=float, default=[10.0, 30.0])
    ap.add_argument("--long", action="store_true", help="add 60 s")
    args = ap.parse_args()
    metrics = args.metrics or DEFAULT
    durations = sorted(set(args.durations + ([60.0] if args.long else [])))

    sys.path.insert(0, BACKEND)
    from utils import limits
    unknown = [m for m in metrics if m not in limits.COST]
    if unknown:
        sys.exit(f"Unknown metric(s): {', '.join(unknown)}. Known: {', '.join(sorted(limits.COST))}")

    print(f"Machine: {os.cpu_count()} CPU, memory limit {limits.MEMORY_LIMIT_MB} MB; durations {durations} s\n")
    results = {}
    for key in metrics:
        base, per_s = limits.COST[key]
        for s in durations:
            expected = (base + per_s * s) * 1.3 + 400                         # the case, a margin, and Python + the libraries
            free = _free_mb()
            if free is not None and expected > free:
                print(f"{key:22s} {s:5.0f} s  skipped: needs about {expected:.0f} MB, {free:.0f} MB free now")
                continue
            out = subprocess.run([sys.executable, os.path.abspath(__file__), "--child", key, str(s)],
                                 capture_output=True, text=True, timeout=1800)
            line = (out.stdout.strip().splitlines() or [""])[-1]
            try:
                r = json.loads(line)
            except ValueError:
                print(f"{key:22s} {s:5.0f} s  FAILED: {(out.stderr.strip().splitlines() or ['no output'])[-1][:120]}")
                continue
            note = f"  error: {r['error']}" if r["error"] else ("" if r["reset"] else "  (peak not reset: includes imports)")
            print(f"{key:22s} {s:5.0f} s  +{r['mb']:7.1f} MB  {r['time']:7.2f} s{note}")
            if not r["error"]:
                results.setdefault(key, []).append(r)

    print("\nFitted on this machine (MB and s as limits.py writes them; COST/TIME there add a margin of their own):")
    print(f"{'metric':22s} {'COST now':>16s} {'measured':>16s}   {'TIME now':>14s} {'measured':>14s}")
    summary = {}
    for key, rs in results.items():
        b, m = fit([(r["s"], r["mb"]) for r in rs])
        tb, tm = fit([(r["s"], r["time"]) for r in rs])
        now_t = limits.TIME.get(key)
        print(f"{key:22s} {str(limits.COST[key]):>16s} {f'({max(b, 0):.1f}, {m:.2f})':>16s}   {str(now_t or '-'):>14s} {f'({max(tb, 0):.1f}, {tm:.3f})':>14s}")
        summary[key] = {"cases": [{"s": r["s"], "mb": r["mb"], "time_s": r["time"]} for r in rs],
                        "cost_fit": [round(max(b, 0), 1), round(m, 2)], "time_fit": [round(max(tb, 0), 2), round(tm, 3)]}
    print("\nPaste this in issue #37:\n```json")
    print(json.dumps({"cpu": os.cpu_count(), "durations": durations, "metrics": summary}, separators=(",", ":")))
    print("```")


def _free_mb():
    try:
        with open("/proc/meminfo", "r", encoding="ascii") as fh:
            for line in fh:
                if line.startswith("MemAvailable:"):
                    return int(line.split()[1]) / 1024
    except OSError:
        pass
    return None


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--child":
        child(sys.argv[2], float(sys.argv[3]))
    else:
        main()
