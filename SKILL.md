---
name: on-page-editor
description: Use when a plain HTML page needs blocks dragged into a new order or copy rewritten in place and saved straight back to the file. Two files, one script tag, no CMS, no build step.
license: MIT
---

# On-Page Editor (OPE)

A capability you attach to a page you already have. Drop `ope.js` and `serve.py` beside the HTML,
add one `<script>` tag, open the page through the bundled server. An **Edit Mode** pill appears in
the corner: click it, drag blocks to new positions, rewrite wording inline, save. The HTML file on
disk is the single source of truth and the only thing written.

OPE is not an application. No database, no accounts, no admin panel, no config file, no plugin
ecosystem, no build, no dependencies. Nothing to install and nothing to uninstall: delete the two
files and the server is gone. What a session *does* leave behind in the served directory is the
`<!-- ope-ver: N -->` marker in the pages it saved, a `<page>.bak` per saved page, and
`changes.md` — plain files you can read, diff or delete on their own.


## The nine buttons (consolidated engine, 2026-11-29)

`ope.js` is now 829 lines / `serve.py` 315 (was 478 / 241). The original five behave as before;
four are new, and three behaviours changed:

| Button | Notes |
|---|---|
| 👁 View Mode · 🖐 Move Blocks · ✏️ Edit Text · 💾 Save · ↩ Reload | unchanged |
| 🗑 **Delete Block** | removes a picked block, offers Undo in a toast |
| 📏 **Draw Line** | drag a rule anywhere (Shift = horizontal), resizable, deletable |
| 📄 **PDF** | `serve.py` route `/pdf`, prints the page through headless Chrome |
| ⬇ **Download HTML** | no server needed — `downloadOnSaveFail` hands back the edited file |
| 🖼 **Add Image** (v1.2) | pick a local image (data-URI, <2 MB) → drag to place, drag the corner to resize (Shift = free ratio) |
| 🔤 **Add Text Box** (v1.2) | insert a text box → type; floating bar sets **font family / size / bold / italic / underline** (execCommand → plain `<b>/<i>/<u>/<span>`) |

## Images, text boxes, and validated fields (v1.2, 2026-11-30)

Three new features. New nodes are **self-describing** in the saved markup (inline styles +
`data-ope-*` attributes), so `doSave`'s `outerHTML` captures them and a reloaded page renders
them with no engine-driven rebuild. The extension gets them automatically — root `ope.js` is the
single source and `scripts/sync_engine.py` regenerates the extension copy + bookmarklet.

- **Add Image** — `🖼 Add Image` opens a file picker, inserts a `position:absolute` `<img>` with
  `data-ope-node="image"` as a **data-URI** (cap 2 MB; larger is refused with a message so the saved
  HTML stays portable — no external asset to lose). Drag to place, corner-handle to resize.
- **Add Text Box** — `🔤 Add Text Box` inserts a `data-ope-node="text"` box with an inner
  `.ope-text-inner` (placeholder via CSS). A floating `#ope-fmtbar` styles the selection with
  `document.execCommand` (`bold/italic/underline/fontName`) and per-run font-size spans. **Output is
  plain portable HTML** that renders without the engine.
- **Per-field validation** — any element with `data-ope-field="<type>"` is a field. Types: `text,
  email, tel, number, date, url, postcode, none`. A type is **auto-suggested from the field name**
  (`window.OPE.suggestType`), chosen via the chooser (double-click a field), or set with
  `window.OPE.makeField(el, 'email')`. Validation fires on **input/blur**: `.ope-field-ok` (green ✓)
  / `.ope-field-bad` (red ✗ + badge). **Per-field, not form-submit.** The typed value is what carries
  into a saved page.

**Editable-PDF forms are a separate post-process** — see `docs/FORMS-TO-PDF.md`
(`tools/acroform_overlay.py`). The `/pdf` route flattens fields to text; the overlay re-creates them
as AcroForm widgets. HTML validation is live-page only; the PDF field is fillable, not format-checked.

Changed: drag writes **millimetres** and compensates ancestor `transform:scale`/CSS zoom
(`dUnitScale`/`dEffScale`); arrow keys nudge 0.5 mm (Shift 0.1 mm); after a save you return to the
mode you were in (`restoreModeAfterSave`).

**Print hygiene is mandatory on any page that styles editable blocks.** An editor outline such as
`body.ope-move [data-blk]{outline:1px dashed rgba(37,99,235,.55)}` will bake into any PDF printed
from the page (measured: 18,928 blue dashed pixels). The engine now ships a `@media print` override;
if you add your own mode styles, include the same override.

**Do not strip every `[contenteditable]` on save.** Mark the nodes the editor bound with
`data-ope-ce` and strip only those, or you delete fields the host page authored itself.

## Use this when

- A static page or a hand-written artifact needs layout or copy changes, and the person making them
  will not run a build, a CMS, or a developer loop.
- The page already exists as a file on disk that you are allowed to overwrite.
- You want the change history in plain text next to the page (`changes.md`), not in a database.

## Do not use this when

- The page is generated by a framework or a build step; edits would be overwritten on the next build.
- The page needs multi-user review, permissions, or workflow. There are no accounts and no auth.
- The directory you would serve holds anything private. See the exposure note below.

## Install

Two files, copied next to the page:

```bash
# from a clone of the project
cp ope.js serve.py /path/to/your/site/
cd /path/to/your/site
python3 serve.py            # defaults to 127.0.0.1:8899
```

Open `http://127.0.0.1:8899/<page>.html`. Add the script tag just before `</body>`:

```html
<script src="ope.js"></script>
```

Python 3.9+ standard library only; no pip install, no npm install.

## Configure (per page, before the script tag)

```html
<script>
  window.OPE_CONFIG = {
    page: 'index.html',                 // filename the save posts back to
    draggable: ['.card', '.panel'],     // blocks that may be reordered
    editable: ['.title', '.body'],      // text blocks that may be rewritten inline
    svg: true                           // drag SVG groups carrying [data-mi] — needs a
                                        // canvas <svg class="tl-svg">; handles <circle>,
                                        // <text>, <line> children only
  };
</script>
```

Selectors are what the human is allowed to touch. Anything not listed stays fixed, which is how you
keep a page's structure honest while still letting its owner rearrange it.

## How a save works

`POST /save?file=<page>` with a JSON body `{html, changes, page}`:

- The path must resolve inside the served directory, checked on a path-component boundary, so a
  sibling directory whose name merely prefixes the served one cannot be written to.
- Only `.html` / `.htm` targets are writable.
- **The current file is copied to `<page>.bak` before the write.**
- An entry is appended to `changes.md`: what moved, what text changed, before and after. A save
  carrying an empty `changes` list writes no entry — there is nothing to record.
- `OPE_NOTIFY_DIR` (optional environment variable) drops a JSON notification after each save.

### Every status code the server returns

| Code | Meaning |
|---|---|
| `200` | Save accepted. Body is `{ok, file, version, changes, marker_inserted}`. |
| `400` | The body is not a JSON object, or carries no `html` string; or `Content-Length` is malformed. |
| `403` | The target resolves outside the served directory, is not `.html`/`.htm`, or the request is `Sec-Fetch-Site: cross-site`. |
| `404` | The requested path is not in the served directory (the stdlib GET handler answers this one). |
| `409` | Stale save — the incoming `html` marker is lower than the file on disk. See below. |
| `413` | Body exceeds the size limit. |
| `415` | `Content-Type` is not `application/json`. |

### The stale-tab guard, and the marker it depends on

A save is rejected with **HTTP 409** when the incoming `html` carries a **lower**
`<!-- ope-ver: N -->` marker than the file on disk — a stale tab cannot overwrite newer edits.

The version lives **only** in that comment inside `html`. An `ope_ver` field in the JSON body is
accepted and then ignored; it can never save you. Two consequences:

- **The server arms the guard itself.** A page with no marker is written with
  `<!-- ope-ver: 1 -->` (placed after the doctype, so it cannot force quirks mode) and the save
  reports `"marker_inserted": true`. From the *next* save on, a marker-less tab — an old tab, a
  page regenerated from a template that dropped the comment — reads as `v0` and gets a 409.
  So add the marker if you like, but an omission is no longer a silent hole.
- **Bumps never go backwards.** The version written is `max(tab, disk) + 1`, so a page replaced
  from outside the editor is not silently downgraded by the next save. Trust the `version` the
  server returns, not the number you sent.

## Security model, stated plainly

- Binds `127.0.0.1` by default. Passing a host (or setting `OPE_HOST`) exposes it; that is opt-in.
- `POST /save` requires `Content-Type: application/json`. A cross-origin `text/plain` form post is a
  CORS "simple request" that skips the preflight; requiring JSON forces a preflight, which this
  server never answers, so a third-party page cannot rewrite your files.
- Requests declaring `Sec-Fetch-Site: cross-site` are rejected.
- The body is bounded (32 MB) and each connection has a socket timeout, so an unbounded read cannot
  park a handler thread indefinitely.
- **Exposure note:** everything in the served directory is readable by anyone who can reach the
  port, including `<page>.bak` and `changes.md`. Serve a directory that holds only publishable
  files. `changes.md` accumulates the human's edited wording.

## Pitfalls

- **Stale cache after save.** HTML pages and `ope.js` are served `Cache-Control: no-cache` on
  purpose. Without it, a same-second mtime makes a reload return 304 and show the old content,
  which reads as "the save silently failed". Do not add caching in front of this server.
- **Two servers on one directory.** Concurrent editors overwrite each other's `html` payload; the
  409 guard only protects against a stale tab, not against two people.
- **`.bak` is one deep.** Each save overwrites the previous `.bak`; it is a safety net for the last
  edit, not a version control system. Keep the page in git if you want history.
- **Do not narrow `draggable` / `editable` with IDs that the page regenerates.** Use stable classes.

## Verify it works

1. Load the page through `serve.py`; the Edit Mode pill is visible in the corner.
2. Enter edit mode, move one block and change one word, save.
3. `git diff` (or `diff` against your copy) shows exactly those two changes; `<page>.bak` holds the
   previous bytes; `changes.md` gained one entry.

## Files

- `ope.js`: the shared editing engine, injects the toolbar, view toggle and CSS.
- `serve.py`: static server plus the guarded `/save` endpoint.
- `demo.html`: a page that exercises every editable surface.

MIT licensed. Copyright (c) 2026 OPE Project Authors.
