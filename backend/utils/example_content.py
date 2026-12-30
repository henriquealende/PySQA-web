"""Which data is one of the site's own example files, by content (#382): never by a file name or anything the browser says.

The sounds are fingerprinted by their decoded samples, not by the bytes of the WAV: libsndfile writes the time of generation
into float WAVs (the PEAK chunk), so two downloads of one sound differ. The measurement records (CSV, UFF) are the same bytes
every time and are fingerprinted as files. Everything is computed on first use and kept: nothing is generated at start.
"""
from __future__ import annotations

import hashlib
import io
from functools import lru_cache
from typing import Iterable

import numpy as np

from utils import example_frf, example_sounds, reference_sounds

# No sound of the site is longer, has more channels or has another rate, so other files need no hashing at all
FS = reference_sounds.FS
MAX_CHANNELS = 2
MAX_FRAMES = 30 * FS


def audio_fingerprint(data: np.ndarray, sample_rate: int) -> str:
    """The fingerprint of decoded audio (full scale 1.0), or "" when it cannot be one of the site's sounds."""
    channels = 1 if data.ndim == 1 else data.shape[1]
    if sample_rate != FS or channels > MAX_CHANNELS or data.shape[0] > MAX_FRAMES:
        return ""
    h = hashlib.sha256(f"{sample_rate}:{channels}:".encode())
    h.update(np.ascontiguousarray(data, dtype="<f4").tobytes())
    return h.hexdigest()


@lru_cache(maxsize=1)
def _sounds() -> frozenset:
    return frozenset(audio_fingerprint(mod.samples(i), FS) for mod in (reference_sounds, example_sounds) for i in mod.ids())


def is_example_audio(sources: Iterable[str]) -> bool:
    """Whether every upload a file was made from (`AudioEntry.sources`) is one of the site's sounds."""
    sources = list(sources)
    return bool(sources) and all(sources) and all(s in _sounds() for s in sources)


# ── records of System Analysis ────────────────────────────────────────────

def record_fingerprint(raw: bytes) -> str:
    """The fingerprint of a file loaded in System Analysis: a WAV by its samples, any other format by its bytes."""
    if raw[:4] == b"RIFF":
        import soundfile as sf
        try:
            data, fs = sf.read(io.BytesIO(raw), dtype="float32")
        except Exception:    # unreadable: it is not one of the site's, and the reader will say what is wrong
            return ""
        return "wav:" + audio_fingerprint(data, fs)
    return hashlib.sha256(raw).hexdigest()


@lru_cache(maxsize=None)
def _record_digest(example_id: str, fmt: str, lang_pt: bool) -> str:
    make = example_frf.csv_bytes if fmt == "csv" else example_frf.uff_bytes
    return hashlib.sha256(make(example_id, lang_pt)).hexdigest()


def is_example_record(fingerprint: str) -> bool:
    """Whether a `record_fingerprint` is one of the site's files. The records are made one at a time, until one matches."""
    if not fingerprint:
        return False
    if fingerprint.startswith("wav:"):
        return is_example_audio([fingerprint[4:]])
    return any(_record_digest(i, fmt, pt) == fingerprint
               for i in example_frf.ids() for fmt in example_frf.formats(i) for pt in (True, False))
