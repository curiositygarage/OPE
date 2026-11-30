#!/usr/bin/env python3
"""Sync the single engine source into its generated copies, or verify they match.

The engine has ONE source of truth: the root ``ope.js``. Two files are generated
from it and must never be hand-edited:

  * ``extension/ope.js``      — a byte-identical copy (the MV3 extension injects it)
  * ``extension/bookmarklet.txt`` — the engine wrapped in a ``javascript:`` IIFE

Usage:
  python3 scripts/sync_engine.py            # regenerate copies from root ope.js
  python3 scripts/sync_engine.py --check    # verify copies match root; exit 1 on drift

``--check`` is the drift gate: it makes "root is the source, copies are generated"
enforceable in CI instead of a convention someone forgets. If it fails, run the
sync (default mode) and commit the result — do NOT edit the copies by hand.
"""
import sys
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "ope.js"
EXT = ROOT / "extension" / "ope.js"
BM = ROOT / "extension" / "bookmarklet.txt"

# The bookmarklet is exactly <PREFIX> + <ope.js verbatim> + <SUFFIX>. The prefix
# prompts for selectors and sets OPE_CONFIG; the suffix closes the two IIFEs the
# prefix opens. Kept here so the wrapper is reproducible, not hand-pasted.
BM_PREFIX = (
    "javascript:(function(){"
    "var D=prompt('Draggable blocks (CSS selectors, comma separated)',"
    "'.card, .panel, header, section');if(D===null)return;"
    "var E=prompt('Editable text (CSS selectors)',"
    "'h1, h2, h3, p, .body');if(E===null)return;"
    "var sp=function(s){return s.split(',').map(function(x){return x.trim()})"
    ".filter(Boolean)};"
    "window.OPE_CONFIG={page:(location.pathname.split('/').pop()||'index.html'),"
    "draggable:sp(D),editable:sp(E),startIn:'edit',downloadOnSaveFail:true};"
)
BM_SUFFIX = "})();"


def render_bookmarklet(engine: str) -> str:
    return BM_PREFIX + engine + BM_SUFFIX


def main() -> int:
    check = "--check" in sys.argv[1:]
    engine = SRC.read_text(encoding="utf-8")

    expected_ext = engine
    expected_bm = render_bookmarklet(engine)

    if check:
        problems = []
        actual_ext = EXT.read_text(encoding="utf-8") if EXT.exists() else None
        actual_bm = BM.read_text(encoding="utf-8") if BM.exists() else None
        if actual_ext != expected_ext:
            problems.append("extension/ope.js is out of sync with ope.js")
        if actual_bm != expected_bm:
            problems.append("extension/bookmarklet.txt is out of sync with ope.js")
        if problems:
            print("ENGINE SYNC DRIFT — the generated copies do not match the root ope.js:", file=sys.stderr)
            for p in problems:
                print("  - " + p, file=sys.stderr)
            print("Fix: run `python3 scripts/sync_engine.py` and commit the result.", file=sys.stderr)
            return 1
        print("engine sync OK — extension/ope.js and bookmarklet.txt match root ope.js")
        return 0

    EXT.write_text(expected_ext, encoding="utf-8")
    BM.write_text(expected_bm, encoding="utf-8")
    print("synced: extension/ope.js and extension/bookmarklet.txt regenerated from ope.js")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
