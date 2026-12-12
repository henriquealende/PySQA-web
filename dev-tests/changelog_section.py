"""Prints the CHANGELOG.md section of one version (the notes of its GitHub release, see .github/workflows/release.yml).

Usage: python dev-tests/changelog_section.py 0.4.0      -> the text under "## [0.4.0]", up to the next "## "
       python dev-tests/changelog_section.py --check    -> exit 1 unless the version of backend/version.py has a section
                                                            (run by dev-tests/run_all.sh, so CI fails before a release without notes)
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def section(version: str) -> str | None:
    text = (ROOT / "CHANGELOG.md").read_text(encoding="utf-8")
    m = re.search(rf"^## \[{re.escape(version)}\][^\n]*\n(.*?)(?=^## |\Z)", text, re.S | re.M)
    return m.group(1).strip() if m else None


def current_version() -> str:
    return re.search(r'__version__\s*=\s*"([^"]+)"', (ROOT / "backend" / "version.py").read_text(encoding="utf-8")).group(1)


if __name__ == "__main__":
    arg = sys.argv[1] if len(sys.argv) > 1 else "--check"
    if arg == "--check":
        v = current_version()
        ok = bool(section(v))
        print(("PASS" if ok else "FAIL") + f" CHANGELOG.md has a section for version {v}")
        print("FAILS: []" if ok else f"FAILS: ['changelog {v}']")
        sys.exit(0 if ok else 1)
    s = section(arg)
    if s is None:
        sys.exit(f"CHANGELOG.md has no section for {arg}")
    print(s)
