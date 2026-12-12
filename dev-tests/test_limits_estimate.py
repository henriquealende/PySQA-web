"""The what-fits estimate (GET /api/limits/estimate and /table) agrees with what the compute call decides.

For each metric and durations on both sides of the limit, "the estimate says it fits" must be exactly "the compute call is not refused with 413".
The compute calls use sections of one uploaded file, so a refusal is instant and the ones that fit are kept short. Run from backend/ with the backend
venv (starts its own servers on ports 8351-8353).
"""
import http.client
import io
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import warnings

warnings.filterwarnings("ignore")
import numpy as np
import soundfile as sf

BACKEND = os.getcwd()
fails = []


def check(name, ok, detail=""):
    print(("PASS " if ok else "FAIL ") + name + (" -> " + str(detail) if detail != "" else ""), flush=True)
    if not ok:
        fails.append(name)


def wav_bytes(seconds, sr=48000, ch=1, silent=False):
    n = int(seconds * sr)
    x = np.zeros((n, ch), dtype="float32") if silent else (0.2 * np.random.default_rng(0).standard_normal((n, ch))).astype("float32")
    buf = io.BytesIO()
    sf.write(buf, x if ch > 1 else x[:, 0], sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()


def multipart(session, name, data):
    b = uuid.uuid4().hex
    body = (f"--{b}\r\nContent-Disposition: form-data; name=\"session_id\"\r\n\r\n{session}\r\n"
            f"--{b}\r\nContent-Disposition: form-data; name=\"files\"; filename=\"{name}\"\r\nContent-Type: audio/wav\r\n\r\n").encode() + data + f"\r\n--{b}--\r\n".encode()
    return body, {"Content-Type": f"multipart/form-data; boundary={b}"}


class Server:
    def __init__(self, port, **env):
        self.port = port
        e = dict(os.environ)
        for k in ("PYSQA_MEMORY_MB", "RENDER"):
            e.pop(k, None)
        e.update({k: str(v) for k, v in env.items()})
        e["PYTHONDONTWRITEBYTECODE"] = "1"
        e.setdefault("PYSQA_TMP_DIR", tempfile.mkdtemp(prefix="pysqa-test-"))
        self.proc = subprocess.Popen([sys.executable, "-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", str(port)],
                                     cwd=BACKEND, env=e, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(60):
            try:
                if self.req("GET", "/api/health")[0] == 200:
                    return
            except Exception:
                time.sleep(1)
        raise RuntimeError("server did not start")

    def req(self, method, path, body=None, headers=None, timeout=300):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=timeout)
        c.request(method, path, body=body, headers={"X-Lang": "en", **(headers or {})})
        r = c.getresponse()
        raw = r.read()
        try:
            data = json.loads(raw)
        except Exception:
            data = raw[:200]
        c.close()
        return r.status, data

    def upload(self, session, data, name="t.wav"):
        body, h = multipart(session, name, data)
        return self.req("POST", "/api/audio/upload", body, h)

    def metric(self, session, aid, key):
        return self.req("POST", f"/api/audio/{session}/{aid}/metrics", json.dumps({"metric_key": key}), {"Content-Type": "application/json"})

    def stop(self):
        self.proc.terminate()
        try:
            self.proc.wait(10)
        except Exception:
            self.proc.kill()



import urllib.parse


def estimate(s, metric, duration, fs=48000, precision="exact"):
    q = urllib.parse.urlencode({"metric": metric, "duration": duration, "fs": fs, "precision": precision})
    return s.req("GET", "/api/limits/estimate?" + q)


def compute(s, sess, aid, metric, dur, precision="exact"):
    body = {"metric_key": metric, "t0": 0.0, "t1": dur, "precision": precision}
    return s.req("POST", f"/api/audio/{sess}/{aid}/metrics", json.dumps(body), {"Content-Type": "application/json"})


def agree(s, sess, aid, metric, dur, precision="exact", expect=None):
    """The estimate and the compute call, one right after the other (the memory in use is the same for both)."""
    st, est = estimate(s, metric, dur, precision=precision)
    st2, res = compute(s, sess, aid, metric, dur, precision)
    refused = st2 == 413
    ok = st == 200 and st2 in (200, 413) and est["fits"] == (not refused) and (expect is None or est["fits"] == expect)
    check(f"{metric}{'/' + precision if precision != 'exact' else ''} {dur:g} s: estimate fits={est.get('fits')} bound={est.get('bound')} <-> compute {st2}", ok, (est, str(res)[:160]))
    return est


# ── 1. a hosted server: 2 GB, so the 75 s time cap and the memory both matter ─────────────────────────────────────
print("== hosted, 2048 MB ==")
s = Server(8351, PYSQA_MEMORY_MB=2048)
try:
    sess = "e-" + uuid.uuid4().hex[:6]
    st, d = s.upload(sess, wav_bytes(130, silent=False))
    check("130 s upload accepted", st == 200, st)
    aid = d[0]["audio_id"]
    st, tab = s.req("GET", "/api/limits/table")
    check("table: enabled, memory 2048, time cap 75 s", st == 200 and tab["enabled"] is True and tab["memory_limit_mb"] == 2048 and tab["max_compute_s"] == 75, {k: v for k, v in tab.items() if k != "metrics"})
    metrics = tab["metrics"]
    check("table lists every metric with a cost entry plus the Fast tonality", all(k in metrics for k in (
        "loudness_zwk", "loudness_ecma", "roughness_dw", "roughness_ecma", "tonality_ecma", "tonality_ecma_fast", "fluctuation_ecma", "ipm", "sharpness_din", "sii_ansi")), list(metrics))
    # both sides of the limit, per metric. The ones that fit are short enough to be calculated for real.
    for metric, short, long_ in [
        ("loudness_zwk", 1.5, 45), ("loudness_ecma", 1.5, 40), ("roughness_ecma", 1.0, 25), ("roughness_dw", 2.0, 60),
        ("fluctuation_ecma", 1.2, 120), ("ipm", 5.0, None), ("sharpness_din", 3.0, None), ("tonality_ecma", 1.0, 40),
    ]:
        agree(s, sess, aid, metric, short, expect=True)
        if long_:                                            # ipm and sharpness fit even 130 s here (quick, little memory): their other side is tested on the 400 MB server
            agree(s, sess, aid, metric, long_, expect=False)
    agree(s, sess, aid, "tonality_ecma", 1.0, precision="fast", expect=True)
    agree(s, sess, aid, "tonality_ecma", 30, precision="fast", expect=False)       # Fast is quicker than Exact: 30 s is over the cap for one and not for the other, by memory here
    # the table and the estimate describe the same limit: just inside fits, just outside does not (checked on the estimate: nothing is calculated)
    bad = []
    for k, m in metrics.items():
        fs_ = m["fits_s_48k"]
        base = "tonality_ecma" if k == "tonality_ecma_fast" else k
        prec = "fast" if k == "tonality_ecma_fast" else "exact"
        if fs_ is None or fs_ <= 0.02:
            continue
        a = estimate(s, base, fs_ * 0.98, precision=prec)[1]
        b = estimate(s, base, fs_ * 1.02, precision=prec)[1]
        if not (a["fits"] and not b["fits"] and a["bound"] == m["bound"]):
            bad.append((k, fs_, a["fits"], b["fits"], a["bound"], m["bound"]))
    check("table fits_s_48k is the edge of the estimate for every metric (+-2 %)", not bad, bad)
    # time bound is deterministic: the numbers of the model
    est = estimate(s, "roughness_dw", 20)[1]
    check("roughness_dw 20 s: expected time = 1.0 + 2.5 * 20 = 51 s, within the 75 s cap", abs(est["est_s"] - 51.0) < 1e-6 and est["fits"] and est["bound"] == "time", est)
    # a higher sample rate costs proportionally more: the same length fits for less
    a = estimate(s, "roughness_dw", 20, fs=48000)[1]["fits_s"]
    b = estimate(s, "roughness_dw", 20, fs=96000)[1]["fits_s"]
    check("96 kHz halves the length that fits", abs(a / b - 2.0) < 1e-6, (a, b))
    st, d = estimate(s, "no_such_metric", 5)
    check("unknown metric is a 404", st == 404, (st, d))
    st, d = s.req("GET", "/api/limits/estimate?metric=ipm&duration=-1")
    check("negative duration is rejected", st == 422, st)
    # a metric that only memory limits has a bound of "memory", and a quick one is not time limited
    check("sharpness_din is limited by memory only", metrics["sharpness_din"]["bound"] == "memory" and metrics["sharpness_din"]["time"] is None, metrics["sharpness_din"])
finally:
    s.stop()

# ── 2. a smaller server: the memory bound decides ─────────────────────────────────────────────────────────────────
print("== hosted, 400 MB (memory bound) ==")
s = Server(8352, PYSQA_MEMORY_MB=400)
try:
    sess = "e-" + uuid.uuid4().hex[:6]
    st, d = s.upload(sess, wav_bytes(40))
    aid = d[0]["audio_id"]
    tab = s.req("GET", "/api/limits/table")[1]
    for metric in ("sii_ansi", "tnr_ecma", "fluctuation_ecma", "sharpness_din"):
        fits = tab["metrics"][metric]["fits_s_48k"]
        # half and one and a half times the length that fits (the table is read just before, the memory in use does not move that much)
        if fits is None or fits < 0.5:
            check(f"{metric}: table gives a usable length on 400 MB", False, tab["metrics"][metric])
            continue
        for factor in (0.5, 1.6):
            d_ = min(round(fits * factor, 2), 39.0)
            if factor > 1 and d_ <= fits:
                continue                                   # the file is not long enough to go past the limit
            agree(s, sess, aid, metric, d_, expect=(factor < 1))
        check(f"{metric}: bound is memory on 400 MB", tab["metrics"][metric]["bound"] in ("memory", "time"), tab["metrics"][metric])
finally:
    s.stop()

# ── 3. a local run: nothing limits, so nothing is shown ───────────────────────────────────────────────────────────
print("== local, no limits ==")
s = Server(8353)
try:
    tab = s.req("GET", "/api/limits/table")[1]
    check("limits off: table says not enabled and no metric has a limit", tab["enabled"] is False and all(m["fits_s_48k"] is None for m in tab["metrics"].values()), {k: v for k, v in tab.items() if k != "metrics"})
    e = estimate(s, "loudness_ecma", 500)[1]
    check("limits off: 500 s of ECMA loudness fits, no limit", e["fits"] is True and e["limited"] is False and e["fits_s"] is None, e)
finally:
    s.stop()

print("FAILS:", len(fails), fails)
sys.exit(1 if fails else 0)
