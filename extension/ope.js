/* ==========================================================================
 * OPE v3 — On-Page Editor (family engine)
 * V-A base · Yun ☁️ 2026-08-02 · consolidated by Hermes 🤖 2026-11-29 · Willie directive: every infographic page editable,
 * drag blocks, edit wording inline, changes logged to changes.md.
 *
 * Per-page config (define BEFORE this script in each page):
 *   window.OPE_CONFIG = {
 *     page: 'index.html',                       // filename for /save
 *     draggable: ['.card-node','.dur', ...],    // blocks/boxes/cards to drag
 *     editable:  ['.entity','.ctx', ...],       // text blocks to edit inline
 *     svg: true                                 // drag SVG milestone groups ([data-mi])
 *   };
 *
 * Injects: toolbar (#ope-editbar), view-mode pill (#ope-view-toggle), CSS.
 * Save: POST /save?file=<page>  body=JSON {html, ope_ver, changes}
 * ========================================================================== */
(function () {
  'use strict';

  var CFG = window.OPE_CONFIG || {};
  var PAGE = CFG.page || 'index.html';
  var DRAGGABLE = (CFG.draggable || []).join(',');
  var EDITABLE = (CFG.editable || []).join(',');
  var HAS_SVG = !!CFG.svg;
  var MIN_DRAG = 3; // px before a mousedown counts as a move

  // ---------- state ----------
  var bar, dragBtn, textBtn, saveBtn, resetBtn, viewBtn, statusEl, viewToggle, dragOnEl, pdfBtn;
  var dragOn = false, textOn = false;
  var dragging = null, startX = 0, startY = 0, startPos = null, moved = false;
  var changes = [];        // {type:'move'|'text', id, label, before, after}
  var textBefore = {};     // el._opeId -> innerText at edit start

  // ---------- css (injected) ----------
  // Selector-group helper: every selector in the comma list must be prefixed with
  // the state class (body.ope-dragging / body.ope-texting). Naive `'body.' + list`
  // only prefixes the FIRST selector -> the rest become UNCONDITIONAL and their
  // outlines/grabs leak into View Mode. Fixed 2026-08-02 (Willie bug report).
  function scoped(prefix, list) {
    return (list || []).map(function (s) {
      return prefix + ' ' + s.trim();
    }).join(',');
  }
  var css = '' +
    '#ope-editbar{position:fixed;top:12px;right:12px;z-index:99999;display:flex;flex-direction:column;gap:6px;' +
      'background:rgba(11,30,61,.94);border:1px solid rgba(255,255,255,.25);border-radius:12px;padding:10px;' +
      'box-shadow:0 8px 28px rgba(0,0,0,.35);backdrop-filter:blur(4px);max-width:210px;font-family:Segoe UI,Helvetica,Arial,sans-serif}' +
    '#ope-editbar .ope-title{color:#d6e0f5;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;text-align:center}' +
    '#ope-editbar button{display:block;width:100%;background:#1a4480;color:#fff;border:1px solid rgba(255,255,255,.25);' +
      'border-radius:8px;padding:7px 10px;font-size:11px;font-weight:700;cursor:pointer;transition:background .15s;font-family:inherit}' +
    '#ope-editbar button:hover{background:#2553a8}' +
    '#ope-editbar button.active{background:#059669;border-color:#10b981}' +
    '#ope-editbar .ope-hint{color:#bcc8e0;font-size:9.5px;line-height:1.4;text-align:center}' +
    '#ope-editbar .ope-status{color:#7ee2a8;font-size:10px;font-weight:700;text-align:center;min-height:14px}' +
    '#ope-editbar .ope-mode-note{color:#fbbf24;font-size:9.5px;text-align:center;font-weight:700;display:none}' +
    '#ope-view-toggle{position:fixed;bottom:14px;right:14px;z-index:99998;background:rgba(11,30,61,.85);color:#d6e0f5;' +
      'border:1px solid rgba(255,255,255,.25);border-radius:999px;padding:7px 14px;font-size:11px;font-weight:700;cursor:pointer;' +
      'backdrop-filter:blur(4px);box-shadow:0 6px 20px rgba(0,0,0,.3);display:none;transition:background .15s;font-family:inherit}' +
    '#ope-view-toggle:hover{background:#1a4480;color:#fff}' +
    'body.ope-view #ope-editbar{display:none}' +
    scoped('body.ope-dragging', CFG.draggable) + '{cursor:grab;outline:1px dashed rgba(37,99,235,.6);outline-offset:3px}' +
    scoped('body.ope-dragging', CFG.draggable) + ':active{cursor:grabbing}' +
    scoped('body.ope-texting', CFG.editable) + '{outline:1px dashed rgba(5,150,105,.55);outline-offset:2px;cursor:text}' +
    (HAS_SVG ? 'body.ope-dragging .tl-svg{position:relative;z-index:100;pointer-events:none}' +
               'body.ope-dragging .tl-svg [data-mi]{pointer-events:auto}' : '') +
    (HAS_SVG ? 'body.ope-dragging .callout,body.ope-dragging .sec-title,body.ope-dragging .tags,' +
               'body.ope-dragging .asean-block,body.ope-dragging header{position:relative;z-index:200}' : '') +
    '';
  var styleEl = document.createElement('style');
  styleEl.id = 'ope-v2-style';
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  // ---------- toolbar markup (injected) ----------
  function buildToolbar() {
    bar = document.createElement('div');
    bar.id = 'ope-editbar';
    bar.innerHTML =
      '<div class="ope-title">✏️ Edit Mode</div>' +
      '<button id="ope-view" type="button">👁 View Mode</button>' +
      '<button id="ope-drag" type="button">🖐 Drag Elements</button>' +
      '<div class="ope-mode-note" id="ope-dragmode-on">Drag ON — move blocks, then Save</div>' +
      '<button id="ope-text" type="button">✍️ Edit Text</button>' +
      '<div class="ope-mode-note" id="ope-textmode-on">Text ON — click wording to edit, then Save</div>' +
      '<button id="ope-save" type="button">💾 Save to Server</button>' +
      '<button id="ope-pdf" type="button">📄 Generate PDF</button>' +
      '<button id="ope-reset" type="button">↩️ Reload (undo)</button>' +
      '<div class="ope-hint">Click a green-outlined block to edit its wording. Drag blue-outlined blocks to move. Save writes the page + logs to changes.md. Generate PDF renders the current page (unsaved edits included) as a download.</div>' +
      '<div class="ope-status" id="ope-status"></div>';
    document.body.appendChild(bar);

    viewToggle = document.createElement('button');
    viewToggle.id = 'ope-view-toggle';
    viewToggle.type = 'button';
    viewToggle.textContent = '✏️ Edit Mode';
    document.body.appendChild(viewToggle);

    dragBtn = document.getElementById('ope-drag');
    textBtn = document.getElementById('ope-text');
    saveBtn = document.getElementById('ope-save');
    pdfBtn = document.getElementById('ope-pdf');
    resetBtn = document.getElementById('ope-reset');
    viewBtn = document.getElementById('ope-view');
    statusEl = document.getElementById('ope-status');
    dragOnEl = document.getElementById('ope-dragmode-on');
    // text-mode note element
    window._ybTextOnEl = document.getElementById('ope-textmode-on');
  }

  // ---------- helpers ----------
  function setStatus(t, ok) {
    statusEl.textContent = t;
    statusEl.style.color = ok ? '#7ee2a8' : '#fca5a5';
    clearTimeout(setStatus._t);
    setStatus._t = setTimeout(function () { statusEl.textContent = ''; }, 5000);
  }

  function opeId(el) {
    if (!el._opeId) {
      var idx = 0;
      var sels = DRAGGABLE.split(',').concat(EDITABLE.split(','));
      for (var i = 0; i < sels.length; i++) {
        var s = sels[i].trim();
        if (!s) continue;
        var all = document.querySelectorAll(s);
        for (var j = 0; j < all.length; j++) {
          if (!all[j]._opeId) all[j]._opeId = (s.replace(/[^a-zA-Z0-9_-]/g, '') + '-' + j);
        }
      }
      if (!el._opeId) el._opeId = 'el-' + Math.floor(Math.random() * 1e6);
    }
    return el._opeId;
  }

  function labelFor(el) {
    // human label: prefer heading/entity text inside, else class+id
    var h = el.querySelector('h1,h2,h3,h4,.entity,.e-entity,.rname,.name');
    if (h && h.textContent.trim()) return h.textContent.trim().slice(0, 42);
    return (el.className || el.tagName) + ' #' + opeId(el);
  }

  function recordMove(el) {
    var id = opeId(el);
    var st = el._opeStart;
    if (!st) return;
    var cur = { left: parseFloat(el.style.left) || 0, top: parseFloat(el.style.top) || 0 };
    var dx = Math.abs(cur.left - st.left), dy = Math.abs(cur.top - st.top);
    if (dx < 1 && dy < 1) return; // no real move
    changes.push({
      type: 'move', id: id, label: labelFor(el),
      before: 'left ' + st.left + 'px, top ' + st.top + 'px',
      after: 'left ' + cur.left + 'px, top ' + cur.top + 'px'
    });
    el._opeStart = null;
  }

  function recordSvgMove(grp) {
    var els = document.querySelectorAll('[data-mi="' + grp + '"]');
    var parts = [];
    els.forEach(function (el) {
      var tag = el.tagName.toLowerCase();
      if (tag === 'circle') parts.push('cx ' + el.getAttribute('cx') + ' cy ' + el.getAttribute('cy'));
      else if (tag === 'text') parts.push('x ' + el.getAttribute('x') + ' y ' + el.getAttribute('y'));
      else if (tag === 'line') parts.push('x1 ' + el.getAttribute('x1') + ' y1 ' + el.getAttribute('y1'));
    });
    if (window._svgStart && window._svgStart[grp]) {
      changes.push({
        type: 'move', id: 'svg-' + grp, label: 'SVG milestone ' + grp,
        before: window._svgStart[grp], after: parts.join('; ')
      });
    }
    window._svgStart = window._svgStart || {};
    window._svgStart[grp] = parts.join('; ');
  }

  // ---------- view / edit mode ----------
  function setViewMode(view) {
    document.body.classList.toggle('ope-view', view);
    viewToggle.style.display = view ? 'block' : 'none';
    if (view) {
      dragOn = false; textOn = false;
      document.body.classList.remove('ope-dragging', 'ope-texting');
      if (dragBtn) { dragBtn.classList.remove('active'); dragBtn.textContent = '🖐 Drag Elements'; }
      if (textBtn) { textBtn.classList.remove('active'); textBtn.textContent = '✍️ Edit Text'; }
      if (dragOnEl) dragOnEl.style.display = 'none';
      if (window._ybTextOnEl) window._ybTextOnEl.style.display = 'none';
      endTextEdit();
    }
  }

  // ---------- text edit mode ----------
  function beginTextEdit() {
    if (!EDITABLE) return;
    document.body.classList.add('ope-texting');
    var els = document.querySelectorAll(EDITABLE);
    for (var i = 0; i < els.length; i++) {
      (function (el) {
        if (el.tagName === 'UL' || el.tagName === 'OL') return; // list containers edited via items
        var id = opeId(el);
        el.setAttribute('data-ope-ce', '1');   // ours — a save must not touch the page's own
        el.setAttribute('contenteditable', 'true');
        el.setAttribute('data-ope-id', id);
        textBefore[id] = el.innerText;
        // Guard: only bind listeners once per element — restoreModeAfterSave()
        // calls beginTextEdit() again after save, and without this guard the
        // input/blur handlers would stack and double-log every edit.
        if (el._opeBound) return;
        el._opeBound = true;
        // Capture on input — fires on every real keystroke; blur-only loses edits
        // when the user hits Save mid-edit or synthetic focus/blur never fires.
        el.addEventListener('input', function () {
          var id2 = el.getAttribute('data-ope-id');
          var before = textBefore[id2];
          var after = el.innerText;
          if (before !== after) {
            changes.push({ type: 'text', id: id2, label: labelFor(el), before: before, after: after });
            textBefore[id2] = after; // next input diffs from here
          }
        });
        el.addEventListener('blur', function () {
          var id2 = el.getAttribute('data-ope-id');
          var before = textBefore[id2];
          var after = el.innerText;
          if (before !== after) {
            changes.push({ type: 'text', id: id2, label: labelFor(el), before: before, after: after });
          }
          textBefore[id2] = after; // next edit diffs from here
        });
      })(els[i]);
    }
  }

  function endTextEdit() {
    if (!EDITABLE) return;
    var els = document.querySelectorAll(EDITABLE);
    for (var i = 0; i < els.length; i++) {
      els[i].removeAttribute('contenteditable');
      els[i].removeAttribute('data-ope-ce');
    }
  }

  // ---------- drag ----------
  function svgToUser(e) {
    var svg = document.querySelector('.tl-svg');
    if (!svg) return { x: 0, y: 0 };
    var pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    var m = svg.getScreenCTM().inverse();
    var p = pt.matrixTransform(m);
    return { x: p.x, y: p.y };
  }

  document.addEventListener('mousedown', function (e) {
    if (!dragOn) return;
    if (e.target.closest && e.target.closest('#ope-editbar')) return;
    e.preventDefault();

    // SVG group
    if (HAS_SVG) {
      var mi = e.target.closest ? e.target.closest('[data-mi]') : null;
      if (mi && mi.ownerSVGElement) {
        var grp = mi.getAttribute('data-mi');
        var els = document.querySelectorAll('[data-mi="' + grp + '"]');
        if (els.length) {
          dragging = { type: 'svg', grp: grp };
          startPos = {};
          els.forEach(function (el) {
            var tag = el.tagName.toLowerCase();
            if (tag === 'circle') startPos[el] = { x: parseFloat(el.getAttribute('cx')), y: parseFloat(el.getAttribute('cy')) };
            else if (tag === 'text') startPos[el] = { x: parseFloat(el.getAttribute('x')), y: parseFloat(el.getAttribute('y')) };
            else if (tag === 'line') startPos[el] = { x: parseFloat(el.getAttribute('x1')), y: parseFloat(el.getAttribute('y1')) };
          });
          startX = e.clientX; startY = e.clientY; moved = false;
          return;
        }
      }
    }

    var el = e.target.closest ? e.target.closest(DRAGGABLE) : null;
    if (!el) return;
    dragging = { type: 'html', el: el };
    moved = false;
    startX = e.clientX; startY = e.clientY;
    var cs = getComputedStyle(el);
    var wasStatic = (cs.position === 'static');
    if (wasStatic) el.style.position = 'relative';
    var il = parseFloat(el.style.left), it = parseFloat(el.style.top);
    var k0 = dUnitScale();
    if (!isNaN(il) && !isNaN(it)) {
      // inline left/top already set (a saved drag). In mm mode the inline value IS
      // millimetres: parseFloat("16mm") -> 16, so no conversion.
      startPos = { left: il, top: it };
    } else if (wasStatic || cs.position === 'relative') {
      // In-flow element: left/top are OFFSETS from its natural position, so the base
      // is (0,0). offsetTop here double-counts the flow position and flings the block
      // off-screen on the second drag (Yun's 08-20 bug) — keep the v2 guard.
      startPos = { left: 0, top: 0 };
    } else {
      // absolute without inline left/top: offset is the base (layout px -> page unit)
      startPos = { left: el.offsetLeft * k0, top: el.offsetTop * k0 };
    }
    el._opeStart = startPos;
    if (el.classList.contains('card-node')) el.style.transform = 'none';
  });

  document.addEventListener('mousemove', function (e) {
    if (!dragging) return;
    var dx = e.clientX - startX, dy = e.clientY - startY;
    if (Math.abs(dx) + Math.abs(dy) > MIN_DRAG) moved = true;
    if (dragging.type === 'svg') {
      var u = svgToUser(e);
      var p0 = svgToUser({ clientX: startX, clientY: startY });
      var udx = u.x - p0.x, udy = u.y - p0.y;
      document.querySelectorAll('[data-mi="' + dragging.grp + '"]').forEach(function (el) {
        var tag = el.tagName.toLowerCase();
        var s = startPos[el];
        if (!s) return;
        if (tag === 'circle') { el.setAttribute('cx', s.x + udx); el.setAttribute('cy', s.y + udy); }
        else if (tag === 'text') { el.setAttribute('x', s.x + udx); el.setAttribute('y', s.y + udy); }
        else if (tag === 'line') { el.setAttribute('x1', s.x + udx); el.setAttribute('y1', s.y + udy); }
      });
    } else {
      // Unit-aware write. dx/dy are SCREEN px; dividing by the element's effective
      // scale undoes any transform:scale()/CSS zoom on an ancestor (Yun's gotcha #1),
      // then dUnitScale() turns layout px into the page's own unit.
      var sc = dEffScale(dragging.el) || 1;
      var k = dUnitScale();
      var nx2 = startPos.left + (dx / sc) * k;
      var ny2 = startPos.top + (dy / sc) * k;
      if (DUNIT === 'mm') {
        dragging.el.style.left = (Math.round(nx2 * 100) / 100) + 'mm';
        dragging.el.style.top = (Math.round(ny2 * 100) / 100) + 'mm';
      } else {
        dragging.el.style.left = nx2 + 'px';
        dragging.el.style.top = ny2 + 'px';
      }
    }
  });

  document.addEventListener('mouseup', function () {
    if (!dragging) return;
    if (moved) {
      if (dragging.type === 'html') recordMove(dragging.el);
      else recordSvgMove(dragging.grp);
      setStatus('Moved — click 💾 Save to write it', true);
    }
    dragging = null;
  });

  // ---------- save ----------
  function currentVersion() {
    var m = document.documentElement.outerHTML.match(/<!--\s*ope-ver:\s*(\d+)\s*-->/);
    return m ? parseInt(m[1], 10) : 0;
  }

  function setVersionInDom(v) {
    var commentNodes = [];
    var walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_COMMENT, null, false);
    var n;
    while ((n = walker.nextNode())) commentNodes.push(n);
    commentNodes.forEach(function (c) {
      if (/ope-ver\s*:/.test(c.nodeValue)) c.nodeValue = ' ope-ver: ' + v + ' ';
    });
  }

  function doSave() {
    // capture any pending text edit (blur may not have fired)
    var active = document.activeElement;
    if (active && active.isContentEditable && active.blur) active.blur();

    // Remember which mode we're in so we can restore it after save — the user
    // expects the OPE dialog to STAY alive after saving (they iterate: save →
    // tweak → save again). Previously we called stripEditState() BEFORE the
    // snapshot, which removed the toolbar/pill from the DOM → uiSnap was empty
    // → nothing restored → the dialog vanished until refresh.
    var wasView = document.body.classList.contains('ope-view');
    var wasDrag = dragOn, wasText = textOn;

    // Snapshot the OPE UI FIRST, then strip it from the serialized DOM (so the
    // toolbar + pill don't get baked into the saved HTML → 2 bars next load).
    var uiSnap = [];
    var uiEls = document.querySelectorAll('#ope-editbar, #ope-view-toggle, style#ope-v2-style, style#ope-extras-style');
    for (var u = 0; u < uiEls.length; u++) {
      var elUi = uiEls[u];
      if (!elUi || !elUi.parentNode) continue;
      uiSnap.push({ el: elUi, parent: elUi.parentNode, next: elUi.nextSibling });
      elUi.parentNode.removeChild(elUi);
    }
    // Also strip transient edit attributes from the serialized DOM
    document.querySelectorAll('[data-ope-id]').forEach(function (el) { el.removeAttribute('data-ope-id'); });
    document.querySelectorAll('[data-ope-ce]').forEach(function (el) { el.removeAttribute('contenteditable'); el.removeAttribute('data-ope-ce'); });
    // Don't serialize transient edit-mode body classes (self-heals on load via
    // init() → setViewMode(true), but keep the saved file clean).
    document.body.classList.remove('ope-dragging', 'ope-texting', 'ope-view');

    var html = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
    var ver = currentVersion();
    var payload = { html: html, ope_ver: ver, changes: changes, page: PAGE };

    // restore UI now (fetch is async; the page keeps its toolbar)
    for (var v = 0; v < uiSnap.length; v++) {
      var snap = uiSnap[v];
      if (snap.next && snap.next.parentNode) snap.parent.insertBefore(snap.el, snap.next);
      else snap.parent.appendChild(snap.el);
    }
    var barStill = document.getElementById('ope-editbar');
    if (barStill) { bar = barStill; dragBtn = document.getElementById('ope-drag'); textBtn = document.getElementById('ope-text'); saveBtn = document.getElementById('ope-save'); pdfBtn = document.getElementById('ope-pdf'); resetBtn = document.getElementById('ope-reset'); viewBtn = document.getElementById('ope-view'); statusEl = document.getElementById('ope-status'); dragOnEl = document.getElementById('ope-dragmode-on'); window._ybTextOnEl = document.getElementById('ope-textmode-on'); viewToggle = document.getElementById('ope-view-toggle'); }

    fetch('/save?file=' + encodeURIComponent(PAGE), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (r) {
        if (r.status === 409) return r.text().then(function (t) { throw new Error(t); });
        return r.json().catch(function () { return { ok: false, error: 'bad response' }; });
      })
      .then(function (j) {
        if (j && j.ok) {
          setVersionInDom(j.version);
          changes = [];
          setStatus('✅ saved v' + j.version + ' (' + (j.changes || 0) + ' changes logged)', true);
        } else {
          setStatus('❌ ' + (j && j.error ? j.error : 'save failed'), false);
        }
        // Restore the mode the user was in — keep the OPE alive for iterating.
        // Only fall back to clean view mode if they were already in view mode.
        restoreModeAfterSave(wasView, wasDrag, wasText);
      })
      .catch(function (err) {
        // no /save endpoint (file:// or extension-injected): hand the file back
        if (CFG.downloadOnSaveFail !== false && typeof downloadHtml === 'function') {
          downloadHtml();
          setStatus('no server here \u2014 downloaded the edited page instead', true);
        } else {
          setStatus('\u274c ' + err.message, false);
        }
        restoreModeAfterSave(wasView, wasDrag, wasText);
      });
  }

  function restoreModeAfterSave(wasView, wasDrag, wasText) {
    // If the user was in clean view mode, return there (pill stays visible).
    if (wasView) { setViewMode(true); return; }
    // Otherwise stay in edit mode with the toolbar visible.
    setViewMode(false);
    if (wasDrag) {
      dragOn = true;
      document.body.classList.add('ope-dragging');
      if (dragBtn) { dragBtn.classList.add('active'); dragBtn.textContent = '✋ Dragging (click to stop)'; }
      if (dragOnEl) dragOnEl.style.display = 'block';
    } else if (wasText) {
      textOn = true;
      document.body.classList.add('ope-texting');
      if (textBtn) { textBtn.classList.add('active'); textBtn.textContent = '✍️ Editing (click to stop)'; }
      if (window._ybTextOnEl) window._ybTextOnEl.style.display = 'block';
      beginTextEdit();
    }
  }

  // ---------- generate pdf ----------
  // Renders the CURRENT live DOM (unsaved edits included) to a PDF download via
  // POST /pdf. Mirrors doSave's snapshot-strip-serialize-restore so the toolbar
  // and edit state are never baked into the rendered output.
  function doPDF() {
    // capture any pending text edit (blur may not have fired)
    var active = document.activeElement;
    if (active && active.isContentEditable && active.blur) active.blur();

    var wasView = document.body.classList.contains('ope-view');
    var wasDrag = dragOn, wasText = textOn;

    // Snapshot the OPE UI FIRST, then strip it from the serialized DOM.
    var uiSnap = [];
    var uiEls = document.querySelectorAll('#ope-editbar, #ope-view-toggle, style#ope-v2-style, style#ope-extras-style');
    for (var u = 0; u < uiEls.length; u++) {
      var elUi = uiEls[u];
      if (!elUi || !elUi.parentNode) continue;
      uiSnap.push({ el: elUi, parent: elUi.parentNode, next: elUi.nextSibling });
      elUi.parentNode.removeChild(elUi);
    }
    document.querySelectorAll('[data-ope-id]').forEach(function (el) { el.removeAttribute('data-ope-id'); });
    document.querySelectorAll('[data-ope-ce]').forEach(function (el) { el.removeAttribute('contenteditable'); el.removeAttribute('data-ope-ce'); });
    document.body.classList.remove('ope-dragging', 'ope-texting', 'ope-view');

    var html = '<!DOCTYPE html>\n' + document.documentElement.outerHTML;
    var payload = { html: html, page: PAGE };

    // restore UI now (fetch is async; the page keeps its toolbar)
    for (var v = 0; v < uiSnap.length; v++) {
      var snap = uiSnap[v];
      if (snap.next && snap.next.parentNode) snap.parent.insertBefore(snap.el, snap.next);
      else snap.parent.appendChild(snap.el);
    }

    setStatus('📄 Generating PDF…', true);
    fetch('/pdf?file=' + encodeURIComponent(PAGE), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (r) {
        if (!r.ok) return r.text().then(function (t) { throw new Error(t); });
        return r.blob();
      })
      .then(function (blob) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = PAGE.replace(/\.html?$/, '') + '.pdf';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
        setStatus('✅ PDF downloaded', true);
        restoreModeAfterSave(wasView, wasDrag, wasText);
      })
      .catch(function (err) {
        setStatus('❌ ' + err.message, false);
        restoreModeAfterSave(wasView, wasDrag, wasText);
      });
  }


  // ==========================================================================
  // CONSOLIDATED EXTRAS — Hermes 🤖 2026-11-29
  // Additive to Yun's V-A core. Nothing above this line is rewritten; the only
  // edits to her code are the ope-* namespace, the extra style id in the strip
  // list, and the unit-aware drag write. Everything below is new capability:
  //   delete+undo · draw-a-rule · resize · arrow-nudge · mm drag · print hiding
  //   · HTML download (works from file:// where /save cannot).
  // ==========================================================================
  var DUNIT = (CFG.units === 'mm') ? 'mm' : 'px';
  var MM_ANCHOR = CFG.mmAnchor || null;   // selector of the box that is MM_WIDTH wide
  var MM_WIDTH = CFG.mmWidth || 0;        // that box's true width in mm
  var extraOn = null;                     // 'delete' | 'line'
  var undoS = [];                         // delete undo stack
  var drawnN = 0;
  var elSel = null;                       // arrow-nudge target
  var btnDel, btnLine, btnDl, readEl;

  function dAnchor() {
    return (MM_ANCHOR && document.querySelector(MM_ANCHOR)) || document.body;
  }
  // layout px -> page unit (mm) using the anchor's rendered width as the ruler
  function dUnitScale() {
    if (DUNIT !== 'mm') return 1;
    var r = dAnchor().getBoundingClientRect();
    return (MM_WIDTH && r.width) ? (MM_WIDTH / r.width) : 1;
  }
  // screen px -> layout px for an element under transform/zoom (gotcha #1)
  function dEffScale(el) {
    try {
      var r = el.getBoundingClientRect();
      return (r.width && el.offsetWidth) ? (r.width / el.offsetWidth) : 1;
    } catch (e) { return 1; }
  }
  function dNum(v) { var n = parseFloat(v); return isNaN(n) ? 0 : n; }
  function dPos(el) {
    var k = dUnitScale();
    var l = el.style.left, t = el.style.top;
    if (l && /mm|px/.test(l)) return { left: dNum(l) * (/px/.test(l) ? k : 1), top: dNum(t) * (/px/.test(t) ? k : 1) };
    return { left: el.offsetLeft * k, top: el.offsetTop * k };
  }
  function dSet(el, left, top) {
    if (DUNIT === 'mm') {
      el.style.left = (Math.round(left * 100) / 100) + 'mm';
      el.style.top = (Math.round(top * 100) / 100) + 'mm';
    } else {
      el.style.left = Math.round(left) + 'px';
      el.style.top = Math.round(top) + 'px';
    }
  }
  function dRead(t) { if (readEl) readEl.textContent = t || ''; }

  // ---------------- css (stripped from saves by the extended selector list) ----
  var xcss = '' +
    'body.ope-deleting ' + (DRAGGABLE || '[data-blk]') + '{cursor:crosshair!important;outline:1px dashed rgba(185,28,28,.6)!important}' +
    'body.ope-deleting ' + (DRAGGABLE || '[data-blk]') + ':hover{outline:2px solid #dc2626!important;background:rgba(220,38,38,.06)}' +
    'body.ope-drawing{user-select:none}' +
    'body.ope-drawing #ope-editbar{cursor:default}' +
    '.ope-rule{position:absolute;height:0;border-top:1px solid currentColor;opacity:.9}' +
    '.ope-guide{position:absolute;height:0;border-top:1px dashed #2563eb;opacity:.75}' +
    '#ope-editbar .ope-read{color:#7ee2a8;font-size:9.5px;font-weight:700;text-align:center;font-variant-numeric:tabular-nums;min-height:12px}' +
    '#ope-editbar button.danger.active{background:#b91c1c;border-color:#ef4444}' +
    '#ope-editbar .ope-row{display:flex;gap:5px}' +
    '#ope-editbar .ope-row button{font-size:10.5px;padding:5px 4px;text-align:center}' +
    '@media print{#ope-editbar,#ope-view-toggle,.ope-guide{display:none!important}}';
  var xstyle = document.createElement('style');
  xstyle.id = 'ope-extras-style';
  xstyle.textContent = xcss;
  document.head.appendChild(xstyle);

  // ---------------- toolbar ----------------
  function initExtras() {
    if (!bar) return;
    btnDel = document.createElement('button');
    btnDel.id = 'ope-del'; btnDel.type = 'button'; btnDel.className = 'danger';
    btnDel.textContent = '🗑 Delete Block';
    bar.insertBefore(btnDel, saveBtn);

    btnLine = document.createElement('button');
    btnLine.id = 'ope-line'; btnLine.type = 'button';
    btnLine.textContent = '📏 Draw Rule';
    bar.insertBefore(btnLine, saveBtn);

    readEl = document.createElement('div');
    readEl.className = 'ope-read';
    bar.insertBefore(readEl, saveBtn);

    var row = document.createElement('div');
    row.className = 'ope-row';
    btnDl = document.createElement('button');
    btnDl.id = 'ope-dl'; btnDl.type = 'button'; btnDl.textContent = '⬇ HTML';
    row.appendChild(btnDl);
    bar.insertBefore(row, statusEl);

    btnDel.addEventListener('click', function () { setExtra(extraOn === 'delete' ? null : 'delete'); });
    btnLine.addEventListener('click', function () { setExtra(extraOn === 'line' ? null : 'line'); });
    btnDl.addEventListener('click', downloadHtml);

  }

  function setExtra(mode) {
    extraOn = mode;
    document.body.classList.toggle('ope-deleting', mode === 'delete');
    document.body.classList.toggle('ope-drawing', mode === 'line');
    if (btnDel) { btnDel.classList.toggle('active', mode === 'delete'); btnDel.textContent = mode === 'delete' ? '🗑 Deleting (click to stop)' : '🗑 Delete Block'; }
    if (btnLine) { btnLine.classList.toggle('active', mode === 'line'); btnLine.textContent = mode === 'line' ? '📏 Drawing (click to stop)' : '📏 Draw Rule'; }
    if (mode) {                        // the three modes are exclusive
      if (dragOn) dragBtn.click();
      if (textOn) textBtn.click();
      setStatus(mode === 'delete' ? 'Delete ON — click a block to remove it · U undoes'
                                  : 'Draw ON — drag across the page to add a rule · Shift keeps it level');
    } else dRead('');
  }

  // ---------------- delete + undo ----------------
  document.addEventListener('click', function (e) {
    if (extraOn !== 'delete') return;
    if (e.target.closest && e.target.closest('#ope-editbar')) return;
    var el = e.target.closest ? e.target.closest(DRAGGABLE || '[data-blk]') : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    undoS.push({ el: el, parent: el.parentNode, next: el.nextSibling });
    changes.push({ type: 'delete', id: opeId(el), label: labelFor(el), before: 'present', after: 'removed' });
    el.parentNode.removeChild(el);
    setStatus('Deleted “' + labelFor(el) + '” — press U to undo, then 💾 Save', true);
    dRead('deleted · U to undo');
  }, true);

  document.addEventListener('keydown', function (e) {
    if (/input|textarea/i.test(e.target.tagName) || e.target.isContentEditable) return;
    if ((e.key === 'u' || e.key === 'U') && undoS.length) {
      var last = undoS.pop();
      if (last.next && last.next.parentNode) last.parent.insertBefore(last.el, last.next);
      else last.parent.appendChild(last.el);
      setStatus('Restored — nothing saved yet', true);
      dRead('');
      return;
    }
    if (elSel && (e.key.indexOf('Arrow') === 0)) {
      var step = e.shiftKey ? (DUNIT === 'mm' ? 0.1 : 1) : (DUNIT === 'mm' ? 0.5 : 5);
      var p = dPos(elSel);
      if (e.key === 'ArrowLeft') p.left -= step;
      if (e.key === 'ArrowRight') p.left += step;
      if (e.key === 'ArrowUp') p.top -= step;
      if (e.key === 'ArrowDown') p.top += step;
      e.preventDefault();
      dSet(elSel, p.left, p.top);
      dRead('nudge ' + step + (DUNIT === 'mm' ? 'mm' : 'px'));
      setStatus('Nudged — 💾 Save to write it', true);
    }
  });

  // ---------------- draw a rule ----------------
  var lineStart = null, lineGhost = null;
  document.addEventListener('mousedown', function (e) {
    if (extraOn !== 'line') return;
    if (e.target.closest && e.target.closest('#ope-editbar')) return;
    e.preventDefault(); e.stopPropagation();
    var a = dAnchor(), r = a.getBoundingClientRect(), k = dUnitScale();
    // k is mm-per-px, so screen offset * k = mm. (Dividing here made a 80 mm rule
    // come out at 301 mm — measured and fixed 2026-11-29.)
    lineStart = { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k, k: k, r: r };
    lineGhost = document.createElement('div');
    lineGhost.className = 'ope-guide';
    lineGhost.style.left = lineStart.x + (DUNIT === 'mm' ? 'mm' : 'px');
    lineGhost.style.top = lineStart.y + (DUNIT === 'mm' ? 'mm' : 'px');
    lineGhost.style.width = '1px';
    a.appendChild(lineGhost);
  }, true);

  document.addEventListener('mousemove', function (e) {
    if (!lineGhost || !lineStart) return;
    var k = lineStart.k, r = lineStart.r;
    var x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
    var L = Math.min(lineStart.x, x), W = Math.abs(x - lineStart.x);
    var Y = e.shiftKey ? lineStart.y : y;
    lineGhost.style.left = L + (DUNIT === 'mm' ? 'mm' : 'px');
    lineGhost.style.width = Math.max(W, 1) + (DUNIT === 'mm' ? 'mm' : 'px');
    lineGhost.style.top = Y + (DUNIT === 'mm' ? 'mm' : 'px');
    dRead('new rule · ' + L.toFixed(1) + ',' + Y.toFixed(1) + ' · ' + W.toFixed(1) + (DUNIT === 'mm' ? 'mm' : 'px'));
  });

  document.addEventListener('mouseup', function (e) {
    if (!lineGhost) return;
    var g = lineGhost; lineGhost = null; lineStart = null;
    var w = parseFloat(g.style.width);
    if (!(w > 1)) { g.parentNode.removeChild(g); dRead(''); return; }
    g.className = 'ope-rule';
    g.setAttribute('data-ope-rule', '1');
    g.style.width = Math.max(w, 1) + (DUNIT === 'mm' ? 'mm' : 'px');
    if (CFG.ruleColor) g.style.color = CFG.ruleColor;
    changes.push({ type: 'add', id: 'rule-' + (++drawnN), label: 'rule drawn',
                   before: '-', after: g.style.left + ',' + g.style.top + ' w' + g.style.width });
    setStatus('Rule added — 💾 Save to write it', true);
    dRead('');
  });

  // ---------------- resize (right end of a rule or a sized block) ----------------
  var rz = null;
  document.addEventListener('mousedown', function (e) {
    if (extraOn) return;
    var el = e.target.closest ? e.target.closest('[data-ope-rule]') : null;
    if (!el) return;
    var r = el.getBoundingClientRect();
    if (Math.abs(e.clientX - r.right) > 8) return;
    e.preventDefault(); e.stopPropagation();
    rz = { el: el, x0: e.clientX, w0: r.width / dEffScale(el), k: dUnitScale() };
  }, true);
  document.addEventListener('mousemove', function (e) {
    if (!rz) return;
    var w = (rz.w0 + (e.clientX - rz.x0) / dEffScale(rz.el)) * rz.k;
    rz.el.style.width = Math.max(1, Math.round(w * 10) / 10) + (DUNIT === 'mm' ? 'mm' : 'px');
    dRead('width ' + Math.round(w * 10) / 10 + (DUNIT === 'mm' ? 'mm' : 'px'));
  });
  document.addEventListener('mouseup', function () {
    if (rz) { setStatus('Resized — 💾 Save to write it', true); rz = null; }
  });

  // ---------------- selection for arrow-nudge ----------------
  document.addEventListener('mousedown', function (e) {
    var el = e.target.closest ? e.target.closest(DRAGGABLE || '[data-blk]') : null;
    elSel = el || null;
    if (el) dRead(labelFor(el) + '  ' + dPos(el).left.toFixed(2) + ' , ' + dPos(el).top.toFixed(2));
  }, true);

  // ---------------- download (file:// safe) ----------------
  function downloadHtml() {
    var clone = document.documentElement.cloneNode(true);
    ['#ope-editbar', '#ope-view-toggle', 'style#ope-v2-style', 'style#ope-extras-style', '.ope-guide']
      .forEach(function (s) { Array.prototype.forEach.call(clone.querySelectorAll(s), function (n) { n.parentNode.removeChild(n); }); });
    Array.prototype.forEach.call(clone.querySelectorAll('[contenteditable],[data-ope-id]'), function (n) {
      n.removeAttribute('contenteditable'); n.removeAttribute('data-ope-id');
    });
    Array.prototype.forEach.call(clone.querySelectorAll('body'), function (b) {
      b.classList.remove('ope-view', 'ope-dragging', 'ope-texting', 'ope-deleting', 'ope-drawing');
    });
    var blob = new Blob(['<!DOCTYPE html>\n' + clone.outerHTML], { type: 'text/html;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = PAGE;
    document.body.appendChild(a); a.click(); a.remove();
    setStatus('Downloaded ' + PAGE, true);
  }

  // keep the read-out honest while the core drags
  document.addEventListener('mouseup', function () {
    if (elSel && !extraOn) { var p = dPos(elSel); dRead(labelFor(elSel) + '  ' + p.left.toFixed(2) + ' , ' + p.top.toFixed(2)); }
  });

  // ---------- wire up ----------
  function init() {
    buildToolbar();
    initExtras();

    viewBtn.addEventListener('click', function () { setViewMode(true); });
    viewToggle.addEventListener('click', function () { setViewMode(false); });

    dragBtn.addEventListener('click', function () {
      if (textOn) { // mutually exclusive
        textBtn.classList.remove('active');
        textBtn.textContent = '✍️ Edit Text';
        window._ybTextOnEl.style.display = 'none';
        document.body.classList.remove('ope-texting');
        endTextEdit();
        textOn = false;
      }
      dragOn = !dragOn;
      document.body.classList.toggle('ope-dragging', dragOn);
      dragBtn.classList.toggle('active', dragOn);
      dragBtn.textContent = dragOn ? '✋ Dragging (click to stop)' : '🖐 Drag Elements';
      dragOnEl.style.display = dragOn ? 'block' : 'none';
      if (!dragOn) setStatus('Drag OFF — layout locked', true);
    });

    textBtn.addEventListener('click', function () {
      if (dragOn) { // mutually exclusive
        dragBtn.classList.remove('active');
        dragBtn.textContent = '🖐 Drag Elements';
        dragOnEl.style.display = 'none';
        document.body.classList.remove('ope-dragging');
        dragOn = false;
      }
      textOn = !textOn;
      document.body.classList.toggle('ope-texting', textOn);
      textBtn.classList.toggle('active', textOn);
      textBtn.textContent = textOn ? '✍️ Editing (click to stop)' : '✍️ Edit Text';
      window._ybTextOnEl.style.display = textOn ? 'block' : 'none';
      if (textOn) beginTextEdit();
      else endTextEdit();
    });

    saveBtn.addEventListener('click', doSave);
    pdfBtn.addEventListener('click', doPDF);
    resetBtn.addEventListener('click', function () { location.reload(); });

    // Default: VIEW mode — page opens presentation-clean, unless the page asks
    // for edit (CFG.startIn === 'edit'), which forms and templates want.
    setViewMode(CFG.startIn !== 'edit');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
