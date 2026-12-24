"""Third-party test files: downloaded on first use from a pinned commit, checked by SHA-256 and kept in dev-tests/.cache/ (not in git).

The files are not copied into this repository: each one keeps the licence and the origin given here. Use from a test:

    from external_files import iso532_1
    path = iso532_1("Annex B.5/Test signal 15 (vehicle interior 40 kmh).wav")

A missing network or a changed file stops the test with a message that says which file and what to do.
"""
import hashlib
import time
import urllib.error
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


RETRY_WAITS_S = (3, 10, 30)      # a busy server (HTTP 5xx, 429) or a dropped connection is tried again; a 404 is not


def fetch(url, sha256, dest):
    """Path of *dest* (under the cache), downloading *url* first when it is missing or its hash differs."""
    dest = CACHE / dest
    if dest.exists() and _sha256(dest) == sha256:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(dest.name + ".part")
    for wait in (*RETRY_WAITS_S, None):
        try:
            with urllib.request.urlopen(url, timeout=120) as r, open(tmp, "wb") as f:
                while True:
                    block = r.read(1 << 20)
                    if not block:
                        break
                    f.write(block)
            break
        except OSError as e:
            passing = not isinstance(e, urllib.error.HTTPError) or e.code >= 500 or e.code == 429
            if passing and wait is not None:
                print(f"{url}: {e}; trying again in {wait} s")
                time.sleep(wait)
                continue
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


# DIN 45692:2009 sharpness test signals (narrow-band and broad-band noises, 5 s, 16-bit, full scale = 1 Pa), as distributed in
# the validation folder of MoSQITo (Apache-2.0) at the same commit; the expected values are in dev-tests/validation.py.
DIN45692_BASE = (f"https://raw.githubusercontent.com/Eomys/MoSQITo/{MOSQITO_COMMIT}"
                 "/validations/sq_metrics/sharpness_din/input/")
DIN45692_SHA256 = {
    "broadband_250.wav": "959fe5b52fabdea6a8ee6d95828a339bb196f0fd567a61ec4cccbc9d54ba647e",
    "broadband_350.wav": "c60bac830b1fc48eeb71d76846d8a7db95e6b021a7a5cdf03a0b0b41c93f4bb4",
    "broadband_450.wav": "df0e8d3dce76dc2b936832a9455d8739bc6804d725d5dfc9c57cd5e02c511ff0",
    "broadband_570.wav": "4b22473b9ba78d518fd5a54e17b35a45f45c9d6d6824474d37572c8c7028d4d6",
    "broadband_700.wav": "28171861a2d0f6042580edd6f14df930289b6a694253584364eab90af5e8d1b3",
    "broadband_840.wav": "13cb182249a2f9a5470bf7bb3b598a4fed62a674a54367a71111314f62602273",
    "broadband_1000.wav": "fc4380ddc13a9a737f3587aed3cdc245bd19f55c37f6585003a652e98c29fead",
    "broadband_1170.wav": "7ca003bccb4bf09caa2e9e084a18adceba5b043466635851252621a509dc4428",
    "broadband_1370.wav": "4c2547d7564f0dcf61ea7cfd502c6f8db5d96615e6b6c33a18d4692bf289343b",
    "broadband_1600.wav": "ff7a73842817909b9a18197b08a355ec3ef91aaa7fc99f4d4e63455df96e6486",
    "broadband_1850.wav": "0afb7a0ffe5a0857b2e43401dddc4bc3daca68407adc1c11f955c83a2b170cec",
    "broadband_2150.wav": "eaa4414f113012ba0dee61ecc438dd3a9e4e9fb2d1e21e12851e81166c8b5a0b",
    "broadband_2500.wav": "6245bd8dd5eb409b3f83f5f41dfd35056d8378f3da52fe8553acce3e4cb438aa",
    "broadband_2900.wav": "89ee2fd5dcbb49a78fb7361a09c440c5fea09917ded9f8532a7bcfe34c4e7eb9",
    "broadband_3400.wav": "2bd8baf3074d45d574e0722f563fa1031c865ec77e0b4120aa72885946ea679b",
    "broadband_4000.wav": "f30821fe6951209d92bf2fe49936e41c5336c0c99717930384b9ac834f111cc3",
    "broadband_4800.wav": "a23c773d67e69f0c62d38fb85e8162b7e5af774cba261da967dc0981c4bca402",
    "broadband_5800.wav": "8801f22d41dd5f3115d7d09932c0b4454fdda45caa35094a4cb7c68e10c01f02",
    "broadband_7000.wav": "e797946356bcf969ce532fb421912550f34b25e94041c9da608c0626a9fc1efd",
    "broadband_8500.wav": "f03c6d26a1f4900e92a64a8549498c1e0d18bd9431a511f350ca6996b368e357",
    "narrowband_250.WAV": "856c944f042368bdd4b7e9c3769e141b15ed61d17cbcf8f3114162e58c1f8320",
    "narrowband_350.wav": "ac7ae84ecc1cf6efe7f3fe9a0be1e7afd39a4a88854fd517e224608b06e4d9ef",
    "narrowband_450.wav": "586315812f4d4c9038c3873f16822bc147019c3c97e5711761f8eff71044ab13",
    "narrowband_570.wav": "78b7962d793c7bd6188fa0a92a576fdb126698b1900ba04a3eeb5af5a11e2312",
    "narrowband_700.wav": "a8b2dd69c7e6af1eacbe979022a32f37a23f730a460e504eb7fd4f73d743d6c8",
    "narrowband_840.wav": "56245e29d2ba99c25db27f951b2194782b4f0f9296b3fda87df1588da5f333c4",
    "narrowband_1000.wav": "b89fe9769dc6382e8938a8aa1f64f025bdf6a38851035694016525fe482adada",
    "narrowband_1170.wav": "08c2c727537bbcbda479e7fb21910722baf4dfbee566e53014995909da5476c7",
    "narrowband_1370.wav": "2265dd4879d1b8e57d22764007d65bdfa26bd465d337b2d0866912921ded1899",
    "narrowband_1600.wav": "b68d12b3287d9ef1684df4ff7a2569c400e2b6c59677c523e36378a3bd8fcc25",
    "narrowband_1850.wav": "3109bd4b1bcc500bcad1fd40cfe59b1d73f41992d65a052c25daa95dcf46a6c5",
    "narrowband_2150.wav": "9ca187e0587adbd5dc93c9071119cc37dc2cca7d5bc9af4ca0a3fc2948374eca",
    "narrowband_2500.wav": "ddd176f073b8c7f629bd70b23288a3b1ff9f79f2902947e8748fece728e1e5e8",
    "narrowband_2900.wav": "ee37b1994e733fb8cce025fcb99222a5b5a2c6b01aa9bd08d9bd1664d50e46d3",
    "narrowband_3400.wav": "84e6749e990bd5dfdb0ed14757d0bcadc48486ce29931247d7fcd71ae5aa2c1f",
    "narrowband_4000.wav": "6386a54112a43408b1956a13c72d5d69b04773bc7fa0d04955bc72cf8c614e12",
    "narrowband_4800.wav": "c1f0322873fe35a1206b7c702cb6ec5e93e6c5074033c951febd8e3f827658f3",
    "narrowband_5800.wav": "d8489bf5acac09466f7411fe8d0b49c72cf37d776b7fa3c9ef4e33a72fb09a45",
    "narrowband_7000.wav": "cc3bcd40fe6be613e14505c9ec3d26ee8b2db57c564a6d7ec4e051d36ea2d818",
    "narrowband_8500.wav": "d544855d44c09df8c52e18aa6e5c931ae9ff2522ebc1991400acae13258165bb",
    "narrowband_10500.wav": "7bf874d82c5e19e958c3068b68937e64727ffb09c9bf288aa876bbf3b7289735",
}


def din45692(name):
    """A sharpness test signal of DIN 45692 by its file name, e.g. "narrowband_1000.wav" (one file is named with .WAV)."""
    return fetch(DIN45692_BASE + urllib.parse.quote(name), DIN45692_SHA256[name], Path("din45692") / name)


# Roughness of 100 % AM tones against the modulation frequency (Zwicker & Fastl, Psychoacoustics, Fig. 11.2), digitized as one
# workbook per carrier (columns fmod, R) in the validation folder of MoSQITo (Apache-2.0) at the same commit. The signals are
# generated in dev-tests/validation.py; only the reference curves are downloaded.
ROUGHNESS_DW_BASE = (f"https://raw.githubusercontent.com/Eomys/MoSQITo/{MOSQITO_COMMIT}"
                     "/validations/sq_metrics/roughness_dw/input/")
ROUGHNESS_DW_SHA256 = {
    "Test_fc_125.xlsx": "b76fea1c37337b98f7f7b06105b71bf590dd66a468e122fe437337f64a5c745c",
    "Test_fc_250.xlsx": "1fcfe65a5c7b7c0cf8f51d4953ca543127b2ecda4bf150f1c8c7253e690e0dc3",
    "Test_fc_500.xlsx": "5ab24195578ffc21fcdb35f4ed6b4accfb58988886f3d7afa181bfaa85fe8d8d",
    "Test_fc_1000.xlsx": "0d79ee8640c80777583e3bb80489d339020ae3ff0d978b92108e86bc0964d74c",
    "Test_fc_2000.xlsx": "6ddb6b2e5cbcbe5112e85e124eb0902d58808fdc8128a524fccf99b6a9530b9b",
    "Test_fc_4000.xlsx": "163c19fa52437ce6ddb38979b9cf03e0611e84ba19c8924d49a92d5371d24845",
    "Test_fc_8000.xlsx": "a16bedd6a0d05bb3448e3599a03906c34ef6c2d447a79785cfb630654e9385ab",
}


def roughness_dw_ref(name):
    """The digitized Zwicker & Fastl roughness curve of one carrier, e.g. "Test_fc_1000.xlsx"."""
    return fetch(ROUGHNESS_DW_BASE + urllib.parse.quote(name), ROUGHNESS_DW_SHA256[name], Path("roughness_dw") / name)


# A 442 Hz tone in white noise (44.1 kHz, 4 s), the TNR/PR validation file of MoSQITo (Apache-2.0) at the same commit. It has no
# published TNR or PR, so dev-tests/validation.py only checks that the tone is found at 442 Hz.
TNR_PR_442_URL = (f"https://raw.githubusercontent.com/Eomys/MoSQITo/{MOSQITO_COMMIT}"
                  "/validations/sq_metrics/tonality_tnr_pr/white_noise_tone_at_442_Hz.wav")
TNR_PR_442_SHA256 = "28efc846baac794f322bf5abb5e60202a23f77c2594e9527cc8bad1d0dff9826"


def tnr_pr_442():
    """The MoSQITo file with a 442 Hz tone in white noise."""
    return fetch(TNR_PR_442_URL, TNR_PR_442_SHA256, Path("tnr_pr") / "white_noise_tone_at_442_Hz.wav")


# Test files of pyuff (MIT, https://github.com/ladisk/pyuff) at a pinned commit, to test the UFF reader of System Analysis with files
# written by real acquisition and analysis software (B&K LAN-XI, binary and ASCII variants, Latin-1 units, a PSD). Read as data only.
PYUFF_COMMIT = "26af7a4c988553716e8ec18289e45f7aa553e1b5"
PYUFF_BASE = f"https://raw.githubusercontent.com/ladisk/pyuff/{PYUFF_COMMIT}/data/"
PYUFF_SHA256 = {
    "BK_4_channels.uff": "7e2d8860ce16b93dd11043b8f187bd280cfac08cb93079ba7192882586aa2d4b",
    "Sample_UFF58_ascii.uff": "d3e5e2814c0f5d33ab0d570b3fc0907c0097e7bfc4a091b1a424ab514e7d9060",
    "Sample_UFF58b_bin.uff": "0ca033c8a04470f9d459e1319f26ec9b79602c70cabfc20cee081c7b8340298b",
    "MPSTD#Set001_2024_10_08_10_27_07.uff": "62523c43d1bf8845d8745e0adb0e61088df683125fd312adf1a13dc2e0481b33",
    "MPSTD#Set001_2024_10_08_10_27_07_fixed_test.uff": "402b339549c8583eaeee3e736dcd4fcc500bd3140e58979614e4bacc2e39f8f5",
    "binary8byte.uff": "2f6f15f9513372f16c6039efd11f96889f494638b0fd9a3bb19c6a4dc4d0be5d",
    "dataset58_all_cases.uff": "97ccb8d434f1fa2cc62485c68fc05af5275209b23a9700bc3ef8ed19e92c41c8",
    "non_ascii_header.uff": "0d1c7951c620c6f3ae19d36099dfa1b8c46c20981ab5b6ddf2302a0bf0f61d12",
    "sample_dataset58_psd.uff": "7e9d7d20e05022ce51270d91008575580f2964b6059ab338e814ee9bada7f948",
}


def pyuff_file(name):
    """A test file of pyuff by its name in the data folder, e.g. "BK_4_channels.uff"."""
    return fetch(PYUFF_BASE + urllib.parse.quote(name), PYUFF_SHA256[name], Path("pyuff") / name)
