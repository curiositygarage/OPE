# FORMS → EDITABLE PDF — the AcroForm overlay extension (OPE v1.2+)

**Audience:** any family agent or builder who needs an OPE-built HTML form to become an
**editable PDF form** (fillable fields in Acrobat / Preview / Chrome / Firefox), as a
subsequent step after building the form with OPE.

**Scope:** this is an **extension to OPE v1.2**, not part of the v1.2.0 engine itself. v1.2.0
ships **HTML-native fields with live validation**. Turning those into an editable PDF is this
documented pipeline. It is deliberately separate because it is a *render + post-process* step,
not an in-page editing feature.

---

## 0. Why this exists (the measured truth)

OPE's `/pdf` route renders the page with **WeasyPrint**. WeasyPrint **flattens** `<input>`
elements into printed text — the output PDF has **no fillable fields**. Verified on T590:

- Rendering `<input type=email value=a@b.com>` → PDF text layer = `"a@b.com"`, **0 widgets**,
  no `/AcroForm`, no `/Widget`, no `/FT`. (measured, WeasyPrint 69.0)

So the PDF is a **picture of the form**, not an editable form. To make it editable you must
**overlay real AcroForm field widgets** at the positions the fields occupied. That is what
`tools/acroform_overlay.py` does.

The overlay itself is proven end-to-end (see §6 selftest): WeasyPrint flat PDF → pikepdf
widget injection → a field that a PDF reader fills, whose value round-trips.

---

## 1. The pipeline (the one that works)

```
┌─────────────────────┐     ┌──────────────────────┐     ┌────────────────────────┐
│ 1. OPE HTML form    │────▶│ 2. Browser measures  │────▶│ 3. WeasyPrint renders  │
│    with data-ope-   │     │    each field rect   │     │    the SAME html to a  │
│    field / data-ope-│     │    (getBoundingRect) │     │    flat PDF (/pdf)     │
│    fid on <input>   │     │    -> fieldmap.json  │     │                        │
└─────────────────────┘     └──────────────────────┘     └────────────────────────┘
                                                                     │
┌──────────────────────────┐     ┌──────────────────────────────────▼──────────┐
│ 5. Editable PDF form     │◀────│ 4. tools/acroform_overlay.py                 │
│    (AcroForm widgets at  │     │    maps fieldmap CSS-px rects -> PDF points, │
│    the field positions)  │     │    injects one /Widget per field (pikepdf)   │
└──────────────────────────┘     └──────────────────────────────────────────────┘
```

**Why the browser measures, not the PDF parser:** the PDF only holds flattened text with no
link back to which `<input>` it was. The **browser** knows exactly where each field sat after
CSS layout (`getBoundingClientRect`). So step 2 exports a **fieldmap** — a JSON list of
`{id, name, type, label, page, value, rect{x,y,w,h in CSS px}}` — and step 4 maps those onto the
rendered PDF. This is deterministic and does not depend on borders, text matching, or heuristics.

---

## 2. What the OPE form must carry (the contract)

For the overlay to work, each field `<input>` in the built form must carry:

| attribute | meaning | example |
|---|---|---|
| `data-ope-field` | the validation type (also drives the AcroForm `/FT`) | `data-ope-field="email"` |
| `data-ope-fid` | a unique field id (stable across save) | `data-ope-fid="f3"` |
| `name` | the PDF field name (the form key) | `name="applicant_email"` |
| `value` | optional default / filled value to seed the PDF field | `value="a@b.com"` |

v1.2.0's engine writes `data-ope-field` and `data-ope-fid` on every field it creates, so an
OPE form is overlay-ready out of the box.

**Type → AcroForm `/FT` mapping** (in `acroform_overlay.py`):

| `data-ope-field` | AcroForm `/FT` | PDF reader behaviour |
|---|---|---|
| `text`, `email`, `tel`, `number`, `date`, `url`, `postcode` | `/Tx` (text) | typeable text field |
| `checkbox` | `/Btn` | checkbox |
| `radio` | `/Btn` (radio flag) | radio group |
| `select` / `choice` | `/Ch` | dropdown/list |

> Note on PDF-side validation: AcroForm text fields are **fillable but not format-validated** by
> the reader (a PDF text field does not know "email" from "number"). The per-field *validation*
> is a **live-HTML** feature (v1.2.0). The PDF field accepts any text. If you need validation in
> the PDF itself, that is a JavaScript-for-Acrobat concern and out of scope for this pipeline —
> document it in the form's notes. The value the user typed in HTML is preserved as the field's
> default `V`, so the printed/filled value carries over correctly either way.

---

## 3. Step 2 — exporting the fieldmap (browser snippet)

The engine can emit this (recommended). The minimal browser snippet to paste into devtools (or
that the engine can run on save) is:

```js
// Run in the page AFTER the form is laid out (view mode, final positions).
function opeCollectFieldmap() {
  const pageEl = document.scrollingElement || document.body;
  const pageW = pageEl.scrollWidth, pageH = pageEl.scrollHeight;
  const fields = [];
  document.querySelectorAll('[data-ope-field]').forEach((el, i) => {
    const r = el.getBoundingClientRect();
    fields.push({
      id: el.getAttribute('data-ope-fid') || ('f' + i),
      name: el.getAttribute('name') || el.getAttribute('data-ope-fid') || ('field' + i),
      type: el.getAttribute('data-ope-field'),
      label: el.getAttribute('aria-label') || el.textContent || '',
      value: el.value != null ? el.value : (el.textContent || ''),
      page: Math.floor((r.top + window.scrollY) / pageH) || 0, // simple single-page assumption
      rect: { x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height },
    });
  });
  return { page_pt: [595.28, 841.89], page_px: [pageW, pageH], fields };
}
// -> copy(JSON.stringify(opeCollectFieldmap(), null, 2))
```

For a normal single-page A4 form, everything is `page: 0` and the rects are CSS px from the
top-left of the page. (Multi-page flows need the page-break mapping — noted in §7.)

---

## 4. Step 3+4 — render and overlay (T590, all local, no Acrobat)

```bash
# 1. Render the built HTML to a flat PDF (the existing OPE /pdf route, or directly):
python3 -c "from weasyprint import HTML; HTML('form.html').write_pdf('form_flat.pdf')"

# 2. Overlay the AcroForm fields using the fieldmap the browser exported:
python3 tools/acroform_overlay.py \
    --pdf form_flat.pdf \
    --fieldmap fields.json \
    -o form_editable.pdf
# -> "overlay: wrote N editable field(s) -> form_editable.pdf"
```

The output opens in any PDF reader as a **fillable form**. The field names, types, positions and
seeded values come from the fieldmap.

**Requirements (already on T590):** `weasyprint`, `pikepdf` (8.7.1), `qpdf` (validation),
PyMuPDF (`fitz`, selftest only). **No** Acrobat, **no** pdftk, **no** network.

---

## 5. Coordinate math (why it lines up)

- CSS px at 96 dpi → PDF points: **1 px = 0.75 pt** (72/96).
- CSS origin is **top-left**; PDF origin is **bottom-left**. So for page height `H_pt`:
  - `llx = x_px * 0.75`
  - `ury = H_pt - y_px * 0.75`
  - `lly = ury - h_px * 0.75`
  - `urx = llx + w_px * 0.75`
- `acroform_overlay.py` reads `H_pt` from the PDF page's `MediaBox`, so it is page-size-correct
  (A4 = 595.28 × 841.89 pt), not hardcoded.

---

## 6. Proof it works (selftest — run this first)

```bash
python3 tools/acroform_overlay.py --selftest
# SELFTEST: PASS — editable AcroForm field written and fillable
```

What it proves: a flat WeasyPrint PDF is turned into one with a real `/Tx` widget named `email`,
and a value set into it round-trips through save/reopen. If this fails, nothing downstream is real.

---

## 7. Known limits / how to extend

- **Single-page forms:** fieldmap `page` is derived from scroll/page height. For **multi-page**
  forms, compute the page index from the print-page break (`page-break-before`, or the element's
  offset within the paginated flow) — the overlay already honours `page` per field, so only the
  *measurement* step needs the page mapping. Not shipped; noted for whoever hits it.
- **PDF-side validation:** not carried (see §2 note). HTML validation is the v1.2.0 feature; the
  PDF is fillable, not format-checked. Adding Acrobat JS validation is a separate concern.
- **Non-text types:** checkbox/radio/choice mappings exist in `acroform_overlay.py` (`/Btn`, `/Ch`)
  but the v1.2.0 field UI is text-like; wire the checkbox/select fields before relying on them.
- **Appearance:** fields are injected with `NeedAppearances=true` so the reader draws them; some
  readers prefer pre-baked appearance streams. If a target reader shows blank fields, generate
  appearance streams (pikepdf + a font) — not needed for Acrobat/Chrome/Preview/Firefox, which
  honour `NeedAppearances`.

---

## 8. TL;DR for an agent building an OPE form destined for PDF

1. Build the form with OPE; every field carries `data-ope-field` + `data-ope-fid` + `name`.
2. After layout, export the fieldmap: `opeCollectFieldmap()` → `fields.json` (§3).
3. `weasyprint` the HTML → flat PDF.
4. `python3 tools/acroform_overlay.py --pdf flat.pdf --fieldmap fields.json -o editable.pdf`.
5. Verify: open in a PDF reader, the fields are fillable; or run `--selftest` to confirm the
   pipeline on your machine.

That is the AcroForm-overlay pipeline. It is an extension to v1.2 — the HTML form + live
validation ships in v1.2.0; the editable-PDF conversion is this post-process step.
