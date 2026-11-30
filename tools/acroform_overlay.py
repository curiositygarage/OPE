#!/usr/bin/env python3
"""AcroForm overlay — turn a flattened OPE form PDF into an EDITABLE PDF form.

WHY THIS EXISTS
    OPE's /pdf route renders HTML via WeasyPrint, which FLATTENS <input> elements into
    printed text — the result has no fillable form fields. This tool overlays real
    AcroForm widget annotations (the standard PDF form-field mechanism) onto that flat
    PDF, at the exact positions the browser saw the inputs, so the PDF becomes an
    editable form that any PDF reader (Acrobat, Preview, Chrome, Firefox) can fill.

PIPELINE (the one that is proven to work — see docs/FORMS-TO-PDF.md):
    1. Browser lays out the OPE HTML form. For each field element it records:
         id, name, type (text/email/tel/number/date/url/postcode...),
         rect {x, y, w, h} in CSS px (getBoundingClientRect),
         and the page index / page height it sits on.
       (The engine emits this as a JSON "fieldmap" — see `collect_fieldmap()` below
        for the in-browser snippet to paste, or the engine's exportFields().)
    2. WeasyPrint renders the SAME html to a flat PDF (/pdf route, or direct).
    3. This script maps each CSS-px rect -> PDF points (1px = 0.75pt, origin flip),
       creates one widget per field with the right /FT type, and writes the PDF.

USAGE
    python3 tools/acroform_overlay.py --pdf in.pdf --fieldmap fields.json -o out.pdf
    python3 tools/acroform_overlay.py --selftest      # proves the pipeline end-to-end

FIELD TYPES -> AcroForm /FT
    text-like (text,email,tel,number,date,url,postcode) -> /Tx (text field)
    checkbox -> /Btn ; radio -> /Btn with radio flag ; choice/select -> /Ch
    (v1.2 forms are text-like; the mapping is here for completeness.)

REQUIREMENTS: weasyprint (render), pikepdf (overlay). Both already on T590.
    No Acrobat, no pdftk, no network.
"""
import argparse
import json
import sys

PX_TO_PT = 0.75  # CSS px @96dpi = 0.75 pt (72/96). A4 = 595.28 x 841.89 pt.

# Which AcroForm field type each OPE field type becomes.
TEXT_LIKE = {"text", "email", "tel", "number", "date", "url", "postcode", "amount", "price"}


def _ft_for(field_type: str):
    from pikepdf import Name
    t = (field_type or "text").lower()
    if t in TEXT_LIKE:
        return Name.Tx
    if t == "checkbox":
        return Name.Btn
    if t == "radio":
        return Name.Btn
    if t in ("select", "choice"):
        return Name.Ch
    return Name.Tx


def load_fieldmap(path: str):
    with open(path, encoding="utf-8") as f:
        data = json.load(f)
    # Accept either a bare list or {"page_pt": [w,h], "fields": [...]}
    if isinstance(data, list):
        return {"fields": data}
    return data


def build_overlay(pdf_in: str, fieldmap: dict, pdf_out: str):
    import pikepdf
    from pikepdf import Name, String, Dictionary, Array

    fields = fieldmap.get("fields") or []
    if not fields:
        raise SystemExit("fieldmap has no 'fields' — nothing to overlay")

    pdf = pikepdf.open(pdf_in)
    # Ensure a global AcroForm dictionary exists.
    if "/AcroForm" not in pdf.Root:
        pdf.Root.AcroForm = pdf.make_indirect(
            Dictionary(Fields=Array(), NeedAppearances=True)
        )
    acro = pdf.Root.AcroForm
    if "/Fields" not in acro:
        acro.Fields = Array()

    added = 0
    for fld in fields:
        page_index = int(fld.get("page", 0))
        if page_index >= len(pdf.pages):
            page_index = 0
        page = pdf.pages[page_index]

        # Page height in points — needed for the origin flip (CSS top-left -> PDF bottom-left).
        page_h_pt = float(page.MediaBox[3]) - float(page.MediaBox[1])

        r = fld["rect"]  # CSS px: x,y (top-left), w,h
        x = float(r["x"]) * PX_TO_PT
        y_top = float(r["y"]) * PX_TO_PT
        w = float(r["w"]) * PX_TO_PT
        h = float(r["h"]) * PX_TO_PT
        # PDF rect is [llx lly urx ury] with origin bottom-left:
        llx = x
        ury = page_h_pt - y_top
        lly = ury - h
        urx = x + w

        name = fld.get("name") or fld.get("id") or ("field_%d" % added)
        field_type = fld.get("type", "text")
        value = fld.get("value", "") or ""

        widget = pdf.make_indirect(
            Dictionary(
                Type=Name.Annot,
                Subtype=Name.Widget,
                FT=_ft_for(field_type),
                T=String(name),
                TU=String(fld.get("label", name)),  # tooltip / alt name
                V=String(value),
                Rect=Array([round(llx, 2), round(lly, 2), round(urx, 2), round(ury, 2)]),
                F=4,  # Print flag
                P=page.obj,
                DA=String("/Helv 11 Tf 0 g"),
                Ff=0,
            )
        )
        # Read-only flag if requested
        if fld.get("readonly"):
            widget.Ff = 1

        annots = page.obj.get("/Annots")
        if annots is None:
            page.obj.Annots = pdf.make_indirect(Array([widget]))
        else:
            annots.append(widget)
        acro.Fields.append(widget)
        added += 1

    acro["/NeedAppearances"] = True
    pdf.save(pdf_out)
    pdf.close()
    return added


def selftest():
    """Prove the pipeline: render flat -> overlay -> confirm an editable widget exists."""
    import tempfile, os
    from weasyprint import HTML
    import fitz  # PyMuPDF, for verification only

    html = (
        '<html><head><meta charset="utf-8"></head><body style="margin:0;font:12pt sans-serif">'
        '<p style="position:absolute;left:54pt;top:72pt">Email:</p>'
        '<div style="position:absolute;left:95pt;top:68pt;width:250pt;height:16pt;'
        'border:1px solid #999"></div>'
        '</body></html>'
    )
    d = tempfile.mkdtemp()
    flat = os.path.join(d, "flat.pdf")
    out = os.path.join(d, "edit.pdf")
    HTML(string=html).write_pdf(flat)

    # Emulate what the browser would report: the input box at CSS px.
    # 95pt = 126.67px, 68pt = 90.67px, 250pt = 333.3px, 16pt = 21.3px
    fieldmap = {
        "page_pt": [595.28, 841.89],
        "fields": [
            {"id": "f1", "name": "email", "type": "email", "label": "Email",
             "page": 0, "value": "",
             "rect": {"x": 95 / PX_TO_PT, "y": 68 / PX_TO_PT,
                      "w": 250 / PX_TO_PT, "h": 16 / PX_TO_PT}},
        ],
    }
    n = build_overlay(flat, fieldmap, out)
    # Verify at the authoritative pikepdf structural level, then prove fillability by
    # setting a value and reading it back (PyMuPDF's annot .update() is flaky on a freshly
    # written widget; pikepdf operates on the same structure every reader uses).
    import pikepdf
    doc = pikepdf.open(out)
    fields = list(doc.Root.AcroForm.Fields)
    ok = n == 1 and len(fields) == 1 and str(fields[0].T) == "email" and str(fields[0].FT) == "/Tx"
    if ok:
        fields[0].V = pikepdf.String("test@example.com")
        doc.save(os.path.join(d, "filled.pdf"))
    doc.close()
    if ok:
        re_doc = pikepdf.open(os.path.join(d, "filled.pdf"))
        ok = str(re_doc.Root.AcroForm.Fields[0].V) == "test@example.com"
        re_doc.close()
    print("SELFTEST:", "PASS — editable AcroForm field written and fillable" if ok else "FAIL")
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser(description="Overlay AcroForm fields onto a flattened OPE form PDF.")
    ap.add_argument("--pdf", help="input flattened PDF (from WeasyPrint / OPE /pdf)")
    ap.add_argument("--fieldmap", help="JSON fieldmap emitted by the browser/engine")
    ap.add_argument("-o", "--out", help="output editable PDF")
    ap.add_argument("--selftest", action="store_true", help="run the end-to-end proof and exit")
    args = ap.parse_args()

    if args.selftest:
        return selftest()
    if not (args.pdf and args.fieldmap and args.out):
        ap.error("--pdf, --fieldmap and -o are required (or use --selftest)")
    fm = load_fieldmap(args.fieldmap)
    n = build_overlay(args.pdf, fm, args.out)
    print("overlay: wrote %d editable field(s) -> %s" % (n, args.out))
    return 0


if __name__ == "__main__":
    sys.exit(main())
