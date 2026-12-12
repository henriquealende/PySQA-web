"""Reading the audio files a user uploads: one reader (libsndfile, through `soundfile`) for every accepted format.

Accepted: WAV (PCM 8/16/24/32-bit, float 32/64-bit, WAVE_FORMAT_EXTENSIBLE, A-law, mu-law ...), FLAC and AIFF/AIFC.
Not accepted: MP3 and Ogg Vorbis/Opus (lossy codecs: a sound quality measurement on them measures the codec).

Every file is decoded to float64 with full scale at 1.0 (see `read_audio`). `describe` reads the header only, so a limit on the
duration or the memory can be checked before anything is decoded.
"""
from __future__ import annotations

import io
from typing import NamedTuple, Optional, Tuple

import numpy as np
import soundfile as sf

from utils.samples import normalise_samples

# Extensions accepted by the upload (lower case, with the dot), and the libsndfile container each stands for.
AUDIO_EXTENSIONS = (".wav", ".flac", ".aif", ".aiff", ".aifc")
_FORMAT_BY_EXTENSION = {".wav": "WAV", ".flac": "FLAC", ".aif": "AIFF", ".aiff": "AIFF", ".aifc": "AIFF"}

# Containers a browser's <audio> element plays as they are, with the sample types for which that is true.
# (FLAC plays everywhere; AIFF only in Safari, so it is rewritten as float WAV; a WAV with 8-bit unsigned, 16, 24, 32-bit
# integer or 32-bit float samples plays everywhere; double precision, A-law, ADPCM ... do not.)
_PLAYABLE = {
    "WAV": {"PCM_U8", "PCM_16", "PCM_24", "PCM_32", "FLOAT"},
    "FLAC": {"PCM_16", "PCM_24", "PCM_S8"},
}
ACCEPTED_FORMATS = frozenset({"WAV", "WAVEX", "RF64", "FLAC", "AIFF"})      # what the content must be, whatever the file name says
_SUFFIX = {"WAV": ".wav", "FLAC": ".flac"}
_MEDIA_TYPE = {".wav": "audio/wav", ".flac": "audio/flac"}


class AudioHeader(NamedTuple):
    samplerate: int
    channels: int
    frames: int
    format: str        # "WAV", "FLAC", "AIFF"
    subtype: str       # "PCM_16", "FLOAT" ...


def is_supported_name(filename: str) -> bool:
    return (filename or "").lower().endswith(AUDIO_EXTENSIONS)


def describe(data: bytes) -> Optional[AudioHeader]:
    """Sample rate, channels, length and format from the header alone (None when libsndfile does not recognise the file)."""
    try:
        info = sf.info(io.BytesIO(data))
    except Exception:
        return None
    if not info.samplerate:
        return None
    return AudioHeader(int(info.samplerate), int(info.channels), int(info.frames), info.format, info.subtype)


def browser_can_play(header: Optional[AudioHeader]) -> bool:
    """True when the original bytes can be served to an <audio> element as they are."""
    return bool(header) and header.subtype in _PLAYABLE.get(header.format, ())


def suffix_for(header: Optional[AudioHeader]) -> str:
    """File suffix of the copy kept on disk when the original bytes are kept."""
    return _SUFFIX.get(header.format, ".wav") if header else ".wav"


def download_name(name: str, path) -> str:
    """The file name to offer for the copy on disk: an AIFF upload is kept as a WAV, so its extension follows."""
    suffix = str(path)[str(path).rfind("."):].lower()
    if (name or "").lower().endswith(suffix):
        return name
    stem = name.rsplit(".", 1)[0] if "." in (name or "") else (name or "audio")
    return stem + suffix


def media_type(path) -> str:
    return _MEDIA_TYPE.get(str(path)[str(path).rfind("."):].lower(), "application/octet-stream")


def read_audio(src) -> Tuple[np.ndarray, int]:
    """(samples, sample rate): float64, full scale = 1.0, shape (N,) for a mono file and (N, channels) otherwise.

    `src` is a path or a file object. The scaling is the one of the integer type of the file (integer PCM: divided by 2^(bits-1);
    8-bit WAV, which is unsigned, is centred first); float files are not scaled. libsndfile does exactly this, so the numbers
    are those of the previous reader (scipy.io.wavfile + `normalise_samples`): dev-tests/test_formats.py proves it bit by bit.
    A WAV that libsndfile refuses but scipy reads (64-bit integer PCM) still loads.
    """
    try:
        data, sr = sf.read(src, dtype="float64", always_2d=False)
        return data, int(sr)
    except Exception as first:
        if hasattr(src, "seek"):
            src.seek(0)
        try:
            from scipy.io import wavfile
            sr, raw = wavfile.read(src)
            return normalise_samples(raw), int(sr)
        except Exception:
            raise first
