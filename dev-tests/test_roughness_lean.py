"""The lean ECMA-418-2 roughness (psychoacoustics/ecma_fast/roughness_exact.py, issue #46) must give the package's results.

No server. Compares every output of `sottek_hearing_model.shm_roughness_ecma` with the lean copy on short signals (mono at
48 and 44.1 kHz, free and diffuse field, stereo with the binaural combination), checks the decimated envelope against
`hilbert` and that the metric dispatch uses the lean copy. Run from backend/: python ../dev-tests/test_roughness_lean.py
"""
import os
import sys
import warnings

warnings.filterwarnings("ignore")
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "backend")))
import numpy as np
from scipy.signal import hilbert

from sottek_hearing_model import shm_roughness_ecma as pkg
from psychoacoustics.ecma_fast import roughness_exact
from psychoacoustics.ecma_fast.roughness_exact import _decimated_envelope, shm_roughness_ecma as lean

fails = []


def check(name, ok, extra=""):
    print(f"{'PASS' if ok else 'FAIL'}  {name}{'' if ok else ' ' + str(extra)}")
    if not ok:
        fails.append(name)


rng = np.random.default_rng(46)

# decimated envelope = every 32nd sample of |hilbert|
blocks = rng.standard_normal((16384, 5))
ref = np.abs(hilbert(blocks, axis=0))[0:-1:32]
got = _decimated_envelope(blocks.copy(), 32)
check("decimated envelope equals |hilbert|[::32]", got.shape == ref.shape and np.max(np.abs(got - ref)) < 1e-10,
      np.max(np.abs(got - ref)))


def signal(dur, fs, ch):
    t = np.arange(int(dur * fs)) / fs
    cols = [0.05 * (1 + 0.8 * np.sin(2 * np.pi * (40 + 30 * c) * t)) * np.sin(2 * np.pi * (700 + 1300 * c) * t)
            + 0.005 * rng.standard_normal(t.size) for c in range(ch)]
    return np.stack(cols, 1) if ch > 1 else cols[0]


cases = [("mono 48 kHz free", signal(1.5, 48000, 1), 48000, "free_frontal", False),
         ("mono 44.1 kHz diffuse", signal(1.5, 44100, 1), 44100, "diffuse", False),
         ("stereo binaural", signal(1.2, 48000, 2), 48000, "free_frontal", True)]
for name, x, fs, field, bi in cases:
    a = pkg(x, fs, soundfield=field, binaural=bi, wait_bar=False)
    b = lean(x, fs, soundfield=field, binaural=bi)
    check(f"{name}: same outputs", set(a) == set(b), sorted(set(a) ^ set(b)))
    worst = max(float(np.max(np.abs(np.asarray(a[k], float) - np.asarray(b[k], float)))) for k in a if k != "soundfield")
    check(f"{name}: max difference {worst:.1e} < 1e-9", worst < 1e-9)
    check(f"{name}: R90 {np.ravel(b['roughness90pc'])}", np.allclose(a["roughness90pc"], b["roughness90pc"], rtol=1e-10, atol=1e-12))

from psychoacoustics import roughness as rmod
check("Roughness().roughnessECMA_Shm uses the lean copy", rmod.shm_roughness_ecma is roughness_exact.shm_roughness_ecma)

from utils import limits
base, per_s = limits.COST["roughness_ecma"]
check("COST of roughness_ecma reflects the lean copy (< 20 MB/s)", per_s < 20, per_s)

print(f"FAILS: {fails}")
sys.exit(1 if fails else 0)
