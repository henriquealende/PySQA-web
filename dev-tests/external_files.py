"""Third-party test files: downloaded on first use from a pinned commit, checked by SHA-256 and kept in dev-tests/.cache/ (not in git).

The files are not copied into this repository: each one keeps the licence and the origin given here. Use from a test:

    from external_files import iso532_1
    path = iso532_1("Annex B.5/Test signal 15 (vehicle interior 40 kmh).wav")

A missing network or a changed file stops the test with a message that says which file and what to do.
"""
import hashlib
import urllib.parse
import urllib.request
from pathlib import Path

CACHE = Path(__file__).resolve().parent / ".cache"

# ISO 532-1:2017 Annex B.4 and B.5 test signals and result workbooks (time-varying loudness), as distributed in the
# validation folder of MoSQITo (Apache-2.0) at a fixed commit.
MOSQITO_COMMIT = "d990c33f94f1b2050b2d811dea492219ebe97b30"
ISO532_1_BASE = (f"https://raw.githubusercontent.com/Eomys/MoSQITo/{MOSQITO_COMMIT}"
                 "/validations/sq_metrics/loudness_zwtv/input/ISO_532-1/")
ISO532_1_SHA256 = {
    "Annex B.4/Results and tests for synthetic signals (time varying loudness).xlsx": "0a6365c914a58de3e2c91b60d01122eb78067b87c9a7faae91fc619bf282768e",
    "Annex B.4/Test signal 10 (tone pulse 1 kHz 10 ms 70 dB).wav": "06c92f24a6991785a75a53153f39f8271f3265c29d411921e3309243a9c4f907",
    "Annex B.4/Test signal 11 (tone pulse 1 kHz 50 ms 70 dB).wav": "2093bf1ca4b4f40cd9b3bc1ca37cb7e73292c4c8c660c6a3afebf9106abd5d6b",
    "Annex B.4/Test signal 12 (tone pulse 1 kHz 500 ms 70 dB).wav": "718bfe5246023c2b4ea6978183e638d2f76ac0d30d1bd402bf0d769dd400e571",
    "Annex B.4/Test signal 13 (combined tone pulses 1 kHz).wav": "37f33a68080c4c66baa7a15476432b537761ca70ee49a739d722ca6da054d2f6",
    "Annex B.4/Test signal 6 (tone 250 Hz 30 dB - 80 dB).wav": "160061507221a59dab0e5ccca64fa6d09ca1796bd3eece6d3f77d710eb16d3e5",
    "Annex B.4/Test signal 7 (tone 1 kHz 30 dB - 80 dB).wav": "fc6a727dc55cc518224a6495ee88d3c52606988b2be5fb5ac7f0670b8c0c9ec2",
    "Annex B.4/Test signal 8 (tone 4 kHz 30 dB - 80 dB).wav": "3bf8f362c5a40a5413758e2d32d4f9b0b6cae21f9d030e59ddeb1b735ed4eea0",
    "Annex B.4/Test signal 9 (pink noise 0 dB - 50 dB).wav": "0397a8463ee89b9620bb0dcbf490489384df10aa6e2820bb230b9cadd14fd1d9",
    "Annex B.5/Results and tests for technical signals (time varying loudness).xlsx": "9f456541830ad5b97f6ce2cb301357abd6a886572fb3e118eefa71b5f8e690a6",
    "Annex B.5/Test signal 14 (propeller-driven airplane).wav": "03ef3d50d608d74d1f7d0ffdf31a863d410d7871849c5abd920eaa30e5e09e5f",
    "Annex B.5/Test signal 15 (vehicle interior 40 kmh).wav": "5fdc83c79d961b7405c1f568b62f911f227daee248eaa8848fb3630891ce7eab",
    "Annex B.5/Test signal 16 (hairdryer).wav": "fc934315b9654ba9dd4fce053ffca06fe773ed286c4fa627267346287504c2ea",
    "Annex B.5/Test signal 17 (machine gun).wav": "6ed3b58faf76b28a94c1c4205f1154913aeadac589ac777ba645a56c7fb23e8d",
    "Annex B.5/Test signal 18 (hammer).wav": "7cfca7001bff2a0746cdc7d39e0ebfaa631b60d3d99726847db2d6914da13904",
    "Annex B.5/Test signal 19 (door creak).wav": "56fffe81fd0bcebc8db7cee42ecf89b3c22e37154914058ceaa3da1e47bf8c24",
    "Annex B.5/Test signal 20 (shaking coins).wav": "07bd62f41934bcfdc6a18667c3bb0bb46f57d2a63975562d3a88d239bd70c066",
    "Annex B.5/Test signal 21 (jackhammer).wav": "ecd777b7aa0d4b6b4eae1d7ca957357c45f3f5afccf4da811a28cfe8bb54310c",
    "Annex B.5/Test signal 22 (ratchet wheel (large)).wav": "82ce49e18d0eedff3a7cade98bc75fde41faa772aeb676a0f3d4051166f577d8",
    "Annex B.5/Test signal 23 (typewriter).wav": "51d9daea3810c4e32efbe43abcfec74960be74e58f5403bdf20ff9c9a7d26f26",
    "Annex B.5/Test signal 24 (woodpecker).wav": "85e566d2ba104b1b5f8b380720b37083448abca8d8913d159710e94a7c184fd4",
    "Annex B.5/Test signal 25 (full can rattle).wav": "972e87bbecb4531ab5b53255dbb9c13c11f59a769a726e37002875bc424c75a8",
}


def _sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def fetch(url, sha256, dest):
    """Path of *dest* (under the cache), downloading *url* first when it is missing or its hash differs."""
    dest = CACHE / dest
    if dest.exists() and _sha256(dest) == sha256:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".part")
    try:
        with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as f:
            while True:
                block = r.read(1 << 20)
                if not block:
                    break
                f.write(block)
    except OSError as e:
        raise SystemExit(f"Could not download {url} ({e}). Check the network and run again; the file is cached in {CACHE} afterwards.")
    got = _sha256(tmp)
    if got != sha256:
        tmp.unlink(missing_ok=True)
        raise SystemExit(f"{url} changed: SHA-256 {got}, expected {sha256}. Check the source before updating the hash in external_files.py.")
    tmp.replace(dest)
    return dest


def iso532_1(name):
    """A file of ISO 532-1 Annex B.4 / B.5 by its path in that folder, e.g. "Annex B.4/Test signal 6 (tone 250 Hz 30 dB - 80 dB).wav"."""
    return fetch(ISO532_1_BASE + urllib.parse.quote(name), ISO532_1_SHA256[name], Path("iso532-1") / name)
