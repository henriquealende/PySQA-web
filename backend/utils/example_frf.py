"""
Example measurements for System Analysis (issue #137, epic #109): records to try the FRF and modal tools without a test rig.

All come from one simulated structure, a chain of three masses and springs fixed at one end (``processing.modal.chain_system``),
with proportional damping, so its modes are known exactly (``exact_modes``: the definitions, no estimation). The force acts on
mass 1; accelerometers sit on masses 1, 2 and 3 (``Acel. 1`` is the driving point). Each record is a CSV table, time in the
first column, ``;`` between columns, so it opens in System Analysis like a measured one:

* ``shaker``: a shaker driven by random noise. The shaker's moving mass loads the structure, so the force it delivers drops at
  each resonance (force = coil force / (1 + m_a * accelerance)); a little sensor noise on every channel. Coherence falls at the
  antiresonances, where the responses are weakest.
* ``shaker_noisy``: the same test with a noisy force sensor. The force is weakest at the resonances, so there the noise dominates
  the force reading: H1 reads the peaks too low and H2 does not.
* ``hammer``: five hits of an impact hammer (2 ms half-sine pulses) 5 s apart, with sensor noise; for impact averaging, the force
  window and the exponential window.

The time records are computed in the frequency domain (exact accelerance times the force spectrum, zero-padded so the response
decays before it could wrap around).

Each time record is also served as a UFF file (#170): one dataset 58 per channel (function type 1, time response), with the node,
direction and unit of the channel, as an analyser exports time data. One more example, ``frf_set``, is UFF only: the FRFs of the
``shaker`` test (H1, accelerance) as dataset 58 of function type 4 with response and reference nodes, as a measurement program
exports an FRF set for modal analysis.
"""
from __future__ import annotations

from functools import lru_cache
from typing import Dict, List

import os
import tempfile

import numpy as np

from processing.modal import chain_system, exact_modes, receptance

FS = 1024.0                         # Hz: the modes are below 200 Hz
MASSES = (1.2, 0.9, 0.6)            # kg
SPRINGS = (4.0e5, 2.5e5, 1.5e5)     # N/m; the first ties mass 1 to the ground
ALPHA, BETA = 6.0, 4.0e-5           # proportional damping C = alpha M + beta K
ARMATURE_KG = 0.25                  # the shaker's moving mass
FORCE_DOF = 0                       # the force acts on mass 1


def system():
    return chain_system(MASSES, SPRINGS, ALPHA, BETA)


def modes() -> Dict[str, list]:
    """The exact modes of the simulated structure (what an analysis should find)."""
    f, z, phi = exact_modes(*system())
    return {"freq_hz": [round(float(x), 3) for x in f], "damping_pct": [round(float(x) * 100, 3) for x in z],
            "shapes": [[round(float(v), 4) for v in phi[:, i]] for i in range(phi.shape[1])]}


def _accelerance(freqs: np.ndarray) -> np.ndarray:
    """(3, Nf) accelerance a_i / F at the force point, exact."""
    M, C, K = system()
    H = receptance(M, C, K, np.maximum(freqs, 1e-9))[:, FORCE_DOF, :]
    A = -(2 * np.pi * freqs) ** 2 * H
    A[:, freqs == 0] = 0
    return A


def _shaker(dur: float, seed: int, force_noise: float) -> np.ndarray:
    """Columns: force (N), accelerations 1-3 (m/s^2). Random coil force (white) through the shaker's armature."""
    rng = np.random.default_rng(seed)
    lead = 4.0                                            # s computed before the record, so it starts in steady state
    n = int((dur + lead) * FS)
    pad = int(8 * FS)
    coil = rng.standard_normal(n) * 10.0
    nfft = n + pad
    freqs = np.fft.rfftfreq(nfft, 1 / FS)
    A = _accelerance(freqs)
    Fc = np.fft.rfft(coil, nfft)
    F = Fc / (1 + ARMATURE_KG * A[FORCE_DOF])             # the armature's inertia takes part of the coil force
    force = np.fft.irfft(F, nfft)[:n]
    acc = np.fft.irfft(A * F[None, :], nfft, axis=1)[:, :n]
    k0 = int(lead * FS)
    force, acc = force[k0:], acc[:, k0:]
    out = np.column_stack([force, acc.T])
    rms = np.sqrt(np.mean(out ** 2, axis=0))
    noise = rng.standard_normal(out.shape) * rms * 0.01   # 1 % sensor noise on every channel
    noise[:, 0] += rng.standard_normal(len(out)) * np.sqrt(np.mean(force ** 2)) * force_noise
    return out + noise


def _hammer(hits: int, spacing: float, seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(hits * spacing * FS)
    force = np.zeros(n)
    width = int(round(0.002 * FS * 2)) // 2 or 1         # 2 ms half-sine
    pulse = np.sin(np.pi * np.arange(width + 1) / width)
    for h in range(hits):
        k = int((h * spacing + 0.5) * FS)
        force[k:k + width + 1] += pulse * (150.0 + 15.0 * (h % 3))   # hits of slightly different strength
    nfft = n + int(8 * FS)
    freqs = np.fft.rfftfreq(nfft, 1 / FS)
    A = _accelerance(freqs)
    acc = np.fft.irfft(A * np.fft.rfft(force, nfft)[None, :], nfft, axis=1)[:, :n]
    out = np.column_stack([force, acc.T])
    peak = np.max(np.abs(out), axis=0)
    return out + rng.standard_normal(out.shape) * peak * 2e-4   # sensor noise floor


COLUMNS = ("Força (N)", "Acel. 1 (m/s²)", "Acel. 2 (m/s²)", "Acel. 3 (m/s²)")
COLUMNS_EN = ("Force (N)", "Accel. 1 (m/s²)", "Accel. 2 (m/s²)", "Accel. 3 (m/s²)")

EXAMPLES: List[Dict] = [
    {"id": "shaker", "averaging": "welch", "make": lambda: _shaker(40.0, 81, 0.0),
     "title": ("Shaker com ruído aleatório", "Shaker with random noise"),
     "about": ("Barra simulada de três massas, excitada por um shaker na massa 1, com acelerômetros nas três massas. "
               "Use a média de Welch e veja os três picos, a fase e a coerência.",
               "A simulated three-mass bar driven by a shaker on mass 1, with accelerometers on the three masses. "
               "Use Welch averaging and look at the three peaks, the phase and the coherence.")},
    {"id": "shaker_noisy", "averaging": "welch", "make": lambda: _shaker(40.0, 82, 0.3),
     "title": ("Shaker com célula de carga ruidosa", "Shaker with a noisy load cell"),
     "about": ("O mesmo ensaio, com ruído no sinal de força. Nas ressonâncias a força cai e o ruído domina: compare H1 e H2 nos picos.",
               "The same test with noise on the force signal. At the resonances the force drops and the noise dominates: compare H1 and H2 at the peaks.")},
    {"id": "hammer", "averaging": "impact", "make": lambda: _hammer(5, 5.0, 83),
     "title": ("Martelo de impacto", "Impact hammer"),
     "about": ("Cinco batidas de martelo na massa 1, a cada 5 s. Use a média por impacto e veja as janelas de força e exponencial.",
               "Five hammer hits on mass 1, 5 s apart. Use impact averaging and look at the force and exponential windows.")},
    {"id": "frf_set", "averaging": "none", "make": None, "formats": ("uff",),
     "title": ("FRFs exportadas (UFF)", "Exported FRFs (UFF)"),
     "about": ("As FRFs do ensaio com shaker já calculadas (H1, acelerância), num arquivo UFF com os nós de resposta e de referência, "
               "como um software de medição exporta. Abra a análise modal (MDOF) e encontre os três modos.",
               "The FRFs of the shaker test already computed (H1, accelerance), in a UFF file with the response and reference nodes, "
               "as measurement software exports them. Open the modal analysis (MDOF) and find the three modes.")},
]
_BY_ID = {e["id"]: e for e in EXAMPLES}

# UFF (#170): the force and accelerometer i sit on node i of the bar (the force on node 1), all in +Z (direction 3)
UFF_NODES = (1, 1, 2, 3)
UFF_DIR = 3
UFF_UNITS = ("N", "m/s2", "m/s2", "m/s2")
_UFF_SPEC = (13, 12, 12, 12)                  # UFF specific data type: 13 force, 12 acceleration
FRF_SET_FMAX = 300.0                          # Hz: the lines of the FRF set (the modes are below 200 Hz)
FRF_SET_NPERSEG = 4096                        # 0.25 Hz lines, Hann, 50 % overlap, as the shaker example opens


def ids() -> List[str]:
    return list(_BY_ID)


def formats(example_id: str) -> tuple:
    return _BY_ID[example_id].get("formats", ("csv", "uff"))


def file_name(example_id: str, fmt: str = "csv") -> str:
    return f"pysqa_frf_{example_id}.{fmt}"


def catalog(lang_pt: bool) -> Dict:
    k = 0 if lang_pt else 1
    return {"fs": FS, "force_point": FORCE_DOF + 1, "modes": modes(),
            "columns": list(COLUMNS if lang_pt else COLUMNS_EN),
            "examples": [{"id": e["id"], "averaging": e["averaging"], "title": e["title"][k], "about": e["about"][k],
                          "formats": list(formats(e["id"])), "file_name": file_name(e["id"], formats(e["id"])[0]),
                          "files": {f: file_name(e["id"], f) for f in formats(e["id"])}} for e in EXAMPLES]}


def record(example_id: str) -> np.ndarray:
    """(n, 4): force and the three accelerations (KeyError for an unknown id; ValueError for an example with no time record)."""
    make = _BY_ID[example_id]["make"]
    if make is None:
        raise ValueError(example_id)
    return make()


@lru_cache(maxsize=6)
def csv_bytes(example_id: str, lang_pt: bool = True) -> bytes:
    data = record(example_id)
    t = np.arange(len(data)) / FS
    cols = COLUMNS if lang_pt else COLUMNS_EN
    lines = ["t (s);" + ";".join(cols)]
    lines += [f"{ti:.10f};" + ";".join(f"{v:.6g}" for v in row) for ti, row in zip(t, data)]
    return ("\n".join(lines) + "\n").encode("utf-8")


def frf_set() -> Dict[str, np.ndarray]:
    """H1 accelerance (m/s^2/N) of the ``shaker`` record at the three accelerometers: ``f`` (Hz, 0 to FRF_SET_FMAX) and ``H`` (3, Nf)."""
    from scipy.signal import csd, welch
    data = record("shaker")
    x = data[:, 0]
    f, sxx = welch(x, FS, window="hann", nperseg=FRF_SET_NPERSEG, noverlap=FRF_SET_NPERSEG // 2, detrend="constant")
    H = np.array([csd(x, data[:, k], FS, window="hann", nperseg=FRF_SET_NPERSEG, noverlap=FRF_SET_NPERSEG // 2,
                      detrend="constant")[1] / sxx for k in (1, 2, 3)])
    keep = f <= FRF_SET_FMAX
    return {"f": f[keep], "H": H[:, keep]}


def _units_58(spec: int, denom: int = 0) -> Dict:
    d = dict(ordinate_spec_data_type=spec, orddenom_spec_data_type=denom, z_axis_spec_data_type=0, z_axis_axis_units_lab="",
             orddenom_axis_units_lab="N" if denom else "")
    for pre in ("abscissa", "ordinate", "orddenom", "z_axis"):
        for u in ("len", "force", "temp"):
            d[f"{pre}_{u}_unit_exp"] = 0
    return d


def _write_uff(sets: List[Dict]) -> bytes:
    import pyuff
    fd, path = tempfile.mkstemp(suffix=".uff")
    os.close(fd)
    try:
        os.remove(path)
        pyuff.UFF(path).write_sets(sets, mode="add")
        with open(path, "rb") as fh:
            return fh.read()
    finally:
        try:
            os.remove(path)
        except OSError:
            pass


@lru_cache(maxsize=8)
def uff_bytes(example_id: str, lang_pt: bool = True) -> bytes:
    """The example as an ASCII UFF file: dataset 58 per channel (time records) or per FRF (``frf_set``)."""
    import pyuff
    if example_id not in _BY_ID or "uff" not in formats(example_id):
        raise KeyError(example_id)
    sets: List[Dict] = []
    if example_id == "frf_set":
        fs_ = frf_set()
        f, H = fs_["f"], fs_["H"]
        names = (COLUMNS if lang_pt else COLUMNS_EN)[1:]
        for k in range(3):
            sets.append(pyuff.prepare_58(
                binary=0, func_type=4, rsp_node=UFF_NODES[k + 1], rsp_dir=UFF_DIR, ref_node=UFF_NODES[0], ref_dir=UFF_DIR,
                id1=f"H1 {names[k].split(' (')[0]} / {'Força' if lang_pt else 'Force'}", id2="PySQA Web example (simulated)",
                ord_data_type=6, data=np.asarray(H[k], dtype=complex), x=np.asarray(f, dtype=float), abscissa_spacing=1, abscissa_spec_data_type=18, abscissa_axis_units_lab="Hz",
                ordinate_axis_units_lab="m/s2/N", spec_data_type=1, **_units_58(12, 13)))
        return _write_uff(sets)
    data = record(example_id)
    names = COLUMNS if lang_pt else COLUMNS_EN
    for k in range(4):
        sets.append(pyuff.prepare_58(
            binary=0, func_type=1, rsp_node=UFF_NODES[k], rsp_dir=UFF_DIR, ref_node=0, ref_dir=0,
            id1=names[k].split(" (")[0], id2="PySQA Web example (simulated)", ord_data_type=4,
            data=np.asarray(data[:, k], dtype=float), x=np.arange(len(data)) / FS, abscissa_spacing=1, abscissa_spec_data_type=17, abscissa_axis_units_lab="s", ordinate_axis_units_lab=UFF_UNITS[k], spec_data_type=1,
            **_units_58(_UFF_SPEC[k])))
    return _write_uff(sets)
