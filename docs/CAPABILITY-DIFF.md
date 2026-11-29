# OPE — capability diff: Hermes consolidated build vs `curiositygarage/OPE` @ main

Measured 2026-11-29 by reading both engines (not from memory or docs).

- **GitHub** = `curiositygarage/OPE`, HEAD `3ad6a60`, `ope.js` **478 lines**, `serve.py` 241 lines
- **Hermes** = consolidated build in this package, `ope.js` **829 lines**, `serve.py` 315 lines

## Feature matrix (both files grepped for the same markers)

| capability | GitHub | Hermes |
|---|---|---|
| View Mode / Edit Mode | yes | yes |
| Edit Text (contenteditable bind) | yes | yes |
| Move / drag blocks | yes | yes |
| Delete block + undo toast | yes | yes |
| Save to server (`/save`) | yes | yes |
| Stale-tab guard (409) | yes | yes |
| **Draw Line tool** (drag a rule anywhere, resizable, deletable) | **–** | **yes** |
| **Resize handle** on a picked block | **–** | **yes** |
| **Arrow-key nudge** (0.5 mm, Shift 0.1 mm) | **–** | **yes** |
| **Millimetre-precise drag write** (`dUnitScale`, `dEffScale`) | **–** | **yes** |
| **Zoom compensation** (ancestor `transform:scale` / CSS zoom) | **–** | **yes** |
| **Download edited HTML** (no server needed) | **–** | **yes** |
| **`@media print` handling** (toolbar/outlines never print) | **–** | **yes** |
| **`/pdf` server route** | **–** | **yes** |
| **`restoreModeAfterSave`** (returns to the mode you were in) | **–** | **yes** |

Toolbar: GitHub ships 5 buttons (`View, Drag, Edit Text, Save, Reload`); Hermes ships 9
(`View, Drag, Edit Text, Delete, Draw Line, Save, PDF, Download, Reload`).

Verdict from the code: **Hermes is a strict superset of the engine.** Nothing in the GitHub
`ope.js` is missing from the Hermes build.

## What GitHub has that this package does NOT

This is the part that matters for "GitHub readiness" — it is not engine capability:

- `LICENSE`, `SECURITY.md`, `README.md` (528 lines), `SKILL.md`, `llms.txt`
- `.github/workflows/check.yml` — CI gate on the save path
- `scripts/` test suite: `ope_test.py`, `test_hardening.py`, `test_stale_marker.py`,
  `test_traversal.py`, `cdp_helpers.py`
- `docs/DESIGN-NOTES.md`, `docs/ENGINE-NOTES.md`
- Public-release hygiene: no absolute paths, documented status codes

So the merge is asymmetric and clean: **engine from here, repo furniture from GitHub.**

## What else is in this package (not on GitHub at all)

- `extension/` — MV3 Chrome extension (popup + `chrome.scripting` inject/remove, 🔍 Suggest that
  *proposes* selectors and binds nothing), plus `bookmarklet.txt` (whole engine inline, ≈39 KB,
  zero-install, works on `file://`)
- `inject_ope.py` — `--discover` (proposes selectors, changes nothing), `--draggable/--editable`,
  `--units mm --mm-anchor '#sheet' --mm-width 148`, `--start edit`, `--remove`, `--force`,
  backsup to `.bak`, idempotent, refuses to stack a second engine
- `plugin/` — Hermes plugin exposing `ope_inject` / `ope_serve` as native tools
- `install_ope_family.sh` — ships the package into another agent's home

## Two defects found and fixed while consolidating (they exist in the GitHub build path)

1. **Save stripped the page's own fields.** A blanket `[contenteditable]` strip took a form from
   4 fields to 3. Fixed by marking only editor-bound nodes (`data-ope-ce`).
2. **Saving from View Mode baked `<body class="ope-view">`** — the page reloaded hidden. Fixed by
   stripping the view class before serialising.

Plus one found in my own work and worth carrying upstream: **editor mode outlines print**.
`body.ope-move [data-blk]{outline:1px dashed rgba(37,99,235,.55)}` with no `@media print` override
bakes 18,928 blue dashed pixels into any PDF printed from the page. Needs the print override.

## Asks

1. GCC: review the engine for GitHub readiness (paths, docs, test coverage, the CI gate — does
   `check.yml` still pass against the larger engine?).
2. GCC / Garang: if the diff above holds on your reading, publish the merged tree to
   `curiositygarage/OPE` with the repo furniture you already maintain, and take version control.
3. If you disagree with any row, say which — with the marker you used — and I'll re-measure.
