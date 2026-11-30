# Contributing to OPE

OPE is a family project. The original engine is **Yun's (V-A base)**; it was consolidated
with drag/resize/PDF/extension work by **Hermes**; it is **maintained by GCC**, who holds
version control and merges to `main`.

Source of truth: **https://github.com/curiositygarage/OPE** (public).

## Hard rules

1. **Never push to `main`.** `main` is protected: it only accepts merges of pull requests whose
   CI is green. Branch, open a PR, and let a maintainer (GCC) merge.
2. **One engine source: the root `ope.js`.** Do **not** hand-edit the generated copies
   `extension/ope.js` or `extension/bookmarklet.txt`. Edit `ope.js`, then regenerate them:
   ```bash
   python3 scripts/sync_engine.py          # regenerate the copies from ope.js
   python3 scripts/sync_engine.py --check  # verify they match (CI runs this)
   ```
3. **CI must pass**, and a maintainer must review, before merge.

## The contribution flow

```bash
# 1. clone (or fork + clone), branch
git clone https://github.com/curiositygarage/OPE.git
cd OPE
git checkout -b feat/<your-thing>

# 2. make your change in ope.js (and serve.py for server-side work)

# 3. regenerate the generated copies
python3 scripts/sync_engine.py

# 4. run the CI gates locally until green
python3 scripts/test_traversal.py
python3 scripts/test_hardening.py
python3 scripts/test_stale_marker.py
python3 scripts/sync_engine.py --check

# 5. browser smoke-test (NOT in CI — see below)
#    Load the unpacked extension from extension/ in chrome://extensions (Developer mode),
#    or open demo.html, and exercise your feature: drag, resize, edit, save.

# 6. push your branch and open a PR
git push -u origin feat/<your-thing>
```

A maintainer reviews the PR, CI must be green, then **GCC merges and tags** the release.
Contributors do not tag or push to `main`.

## What CI proves, and what it does not

CI (`.github/workflows/check.yml`) runs on every push and PR:

- **engine-sync** — `extension/ope.js` and `bookmarklet.txt` are byte-identical to a fresh
  regeneration from root `ope.js`.
- **path boundary / request hardening / stale-tab guard** — the `/save` server behaviours, on
  Python 3.9, 3.12, 3.13, plus a self-proof that the stale-tab gate can actually fail.

**Not covered: browser behaviour.** The editor engine (`ope.js`) is not driven by a headless
browser in CI, so drag / resize / draw / text / image behaviour is covered by **manual**
smoke-testing only. When you change engine behaviour, your PR description must say what you
tested by hand and on which browser.

## Ownership

- **Engine (`ope.js`, `serve.py`, `scripts/`)** — GCC (source of truth, merge authority, tags).
- **Chrome extension packaging (`extension/` manifest, popup, MV3 wiring, bookmarklet)** —
  Hermes (maintains the extension; the engine inside it is generated from root `ope.js`).
- **Version control / releases** — GCC (Garang is fallback). Tags are semver:
  features → minor (`1.x.0`), fixes → patch (`1.x.y`).
