"""Version and provenance metadata (no server). Run from the backend folder: python ../dev-tests/test_provenance.py"""
import json
import os
import sys
import warnings
from pathlib import Path

warnings.filterwarnings("ignore")
sys.path.insert(0, os.getcwd())
import numpy as np

from services.session_store import AudioEntry
from utils import provenance
from utils.lang import set_lang
from version import __version__

set_lang("en")

fails = []


def check(name, ok, info=""):
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else f" -> {info}"))
    if not ok:
        fails.append(name)


pkg = json.loads((Path(os.getcwd()).parent / "frontend" / "package.json").read_text(encoding="utf-8"))
check("frontend/package.json carries the same version as backend/version.py", pkg["version"] == __version__, (pkg["version"], __version__))
lock = json.loads((Path(os.getcwd()).parent / "frontend" / "package-lock.json").read_text(encoding="utf-8"))
check("package-lock.json carries it too", lock["version"] == __version__ and lock["packages"][""]["version"] == __version__)

cff = (Path(__file__).resolve().parent.parent / "CITATION.cff").read_text(encoding="utf-8")
check("CITATION.cff carries it too", f'\nversion: "{__version__}"\n' in cff)
v = provenance.version_info()
check("version_info: app, version and the libraries that decide the numbers",
      v["version"] == __version__ and all(k in v["libraries"] and v["libraries"][k] != "not installed" for k in ("python", "numpy", "scipy", "mosqito", "sottek-hearing-model", "soundfile")), v)

check("version_info: the standard of every metric key (the result card of the frontend reads them)",
      set(v["standards"]) == set(provenance.METRIC_STANDARDS) and all(isinstance(t, str) and t for t in v["standards"].values()), sorted(v.get("standards", {})))

e = AudioEntry(audio_id="a", name="x.wav", sample_rate=48000, channels=2, duration_s=1.5, data=np.zeros((10, 2)), raw_path=Path("x"),
               calibration_pa=20.0, sensitivity_mv_pa=50.0, fs_voltage=1.0)
rows = dict(provenance.metadata_rows([e], "loudness_zwk", "octave", [["Section", "whole file"]]))
check("rows: application and version", rows["Application"].endswith(__version__), rows)
text = json.dumps(rows, ensure_ascii=False)
check("rows: file, sample rate, channels", "x.wav" in text and "48000 Hz" in text and rows["Channels"] == "2", rows)
check("rows: calibration with mV/Pa and full-scale pressure", "50 mV/Pa" in text and "20 Pa" in text, rows)
check("rows: standard of the metric with the MoSQITo version", "ISO 532-1" in text and f"mosqito {v['libraries']['mosqito']}" in text, rows)
check("rows: octave method and the browser's extra rows", "IEC 61260-1" in text and "whole file" in text, rows)
e.calibration_pa = None
check("rows: an uncalibrated file says so", "not calibrated" in json.dumps(provenance.metadata_rows([e])))
check("every metric of the dispatcher has a standard", all(provenance.metric_standard(k) for k in provenance.METRIC_STANDARDS))
import re
src = Path("services/audio_service.py").read_text(encoding="utf-8")
keys = set(re.findall(r'\bkey == "([a-z_0-9]+)"', src))
check("the dispatcher keys were found", len(keys) >= 10, keys)
missing = sorted(k for k in keys if k not in provenance.METRIC_STANDARDS and k not in ("none",))
check("no metric of the dispatcher lacks a standard", not missing, missing)

print("FAILS:", len(fails), fails)
sys.exit(1 if fails else 0)
