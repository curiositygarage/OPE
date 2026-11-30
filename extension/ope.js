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
    '#ope-editbar{position:fixed;top:12px;right:12px;z-index:99999;display:flex;flex-direction:column;gap:5px;' +
      'background:rgba(11,30,61,.94);border:1px solid rgba(255,255,255,.25);border-radius:10px;padding:8px;' +
      'box-shadow:0 8px 28px rgba(0,0,0,.35);backdrop-filter:blur(4px);width:180px;font-family:Segoe UI,Helvetica,Arial,sans-serif}' +
    '#ope-editbar .ope-title{color:#d6e0f5;font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.8px;' +
      'text-align:center;display:flex;align-items:center;justify-content:space-between;padding:0 2px}' +
    '#ope-editbar .ope-title button{width:auto;padding:1px 6px;font-size:10px;background:transparent;border:none;color:#9fb4d8}' +
    '#ope-editbar .ope-title-btns{display:flex;gap:2px}' +
    '#ope-editbar .ope-mode-note-wide{grid-column:1 / -1}' +
    '#ope-editbar .ope-read{color:#7ee2a8;font-size:9px;font-weight:700;text-align:center;font-variant-numeric:tabular-nums;min-height:11px;line-height:1.3}' +
    '#ope-editbar .ope-sec{color:#8fa7c9;font-size:8.5px;font-weight:800;text-transform:uppercase;letter-spacing:.6px;margin:2px 1px 0}' +
    '#ope-editbar .ope-grid{display:grid;grid-template-columns:1fr 1fr;gap:4px}' +
    '#ope-editbar .ope-grid .wide{grid-column:1 / -1}' +
    '#ope-editbar button{display:block;width:100%;background:#1a4480;color:#fff;border:1px solid rgba(255,255,255,.2);' +
      'border-radius:7px;padding:6px 4px;font-size:10.5px;font-weight:600;cursor:pointer;transition:background .15s;font-family:inherit;' +
      'white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '#ope-editbar button:hover{background:#2553a8}' +
    '#ope-editbar button.active{background:#059669;border-color:#10b981}' +
    '#ope-editbar .ope-hint{color:#bcc8e0;font-size:9.5px;line-height:1.4;text-align:center;display:none}' +
    '#ope-editbar .ope-status{color:#7ee2a8;font-size:9.5px;font-weight:700;text-align:center;min-height:13px;line-height:1.3}' +
    '#ope-editbar .ope-mode-note{color:#fbbf24;font-size:9.5px;text-align:center;font-weight:700;display:none}' +
    '#ope-editbar.ope-collapsed .ope-body{display:none}' +
    '#ope-editbar.ope-collapsed .ope-status{display:none}' +
    '#ope-editbar .ope-body{display:flex;flex-direction:column;gap:4px}' +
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
      '<div class="ope-title"><span>✏️ Edit Mode</span><span class="ope-title-btns">' +
        '<button id="ope-view" type="button" title="Switch to View Mode (hide the editor)">👁</button>' +
        '<button id="ope-collapse" type="button" title="Collapse / expand the toolbar">▾</button>' +
      '</span></div>' +
      '<div class="ope-body">' +
        '<div class="ope-sec">Insert</div>' +
        '<div class="ope-grid">' +
          '<button id="ope-img" type="button">🖼 Image</button>' +
          '<button id="ope-box" type="button">🔤 Text</button>' +
        '</div>' +
        '<div class="ope-sec">Tools</div>' +
        '<div class="ope-grid">' +
          '<button id="ope-drag" type="button">🖐 Drag</button>' +
          '<button id="ope-text" type="button">✍️ Text</button>' +
          '<button id="ope-del" type="button">🗑 Delete</button>' +
          '<button id="ope-line" type="button">📏 Rule</button>' +
          '<button id="ope-elem" type="button" class="wide">🎯 Element</button>' +
          '<div class="ope-mode-note ope-mode-note-wide" id="ope-dragmode-on">Drag ON — move blocks, then Save</div>' +
          '<div class="ope-mode-note ope-mode-note-wide" id="ope-textmode-on">Text ON — click wording to edit, then Save</div>' +
        '</div>' +
        '<div class="ope-sec">Actions</div>' +
        '<div class="ope-grid">' +
          '<button id="ope-save" type="button">💾 Save</button>' +
          '<button id="ope-dl" type="button">⬇ HTML</button>' +
          '<button id="ope-pdf" type="button">📄 PDF</button>' +
          '<button id="ope-reset" type="button">↩ Reload</button>' +
        '</div>' +
        '<div class="ope-read" id="ope-read"></div>' +
        '<div class="ope-status" id="ope-status"></div>' +
      '</div>';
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

    // collapse toggle
    document.getElementById('ope-collapse').addEventListener('click', function () {
      var c = bar.classList.toggle('ope-collapsed');
      this.textContent = c ? '▸' : '▾';
    });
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
      if (dragBtn) { dragBtn.classList.remove('active'); dragBtn.textContent = '🖐 Drag'; }
      if (textBtn) { textBtn.classList.remove('active'); textBtn.textContent = '✍️ Text'; }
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
    document.querySelectorAll(".ope-text-inner[contenteditable]").forEach(function (el) { el.removeAttribute("contenteditable"); });
    // v1.2 nodes: strip runtime-only bits (handles, badges, selection, validation state),
    // keep the node itself + its inline position/size/font + data-ope-node/field attrs.
    document.querySelectorAll('[data-ope-handle], .ope-field-badge').forEach(function (el) { el.parentNode && el.parentNode.removeChild(el); });
    document.querySelectorAll('[data-ope-node]').forEach(function (el) {
      el.classList.remove('ope-selected', 'ope-field-ok', 'ope-field-bad');
      el.removeAttribute('contenteditable');
    });
    document.querySelectorAll('.ope-field-node').forEach(function (el) { el.classList.remove('ope-field-node'); });
    // Don't serialize transient edit-mode body classes (self-heals on load via
    // init() → setViewMode(true), but keep the saved file clean).
    document.body.classList.remove('ope-dragging', 'ope-texting', 'ope-view', 'ope-drawing', 'ope-deleting', 'ope-editelem');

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
    document.querySelectorAll(".ope-text-inner[contenteditable]").forEach(function (el) { el.removeAttribute("contenteditable"); });
    document.body.classList.remove('ope-dragging', 'ope-texting', 'ope-view', 'ope-drawing', 'ope-deleting', 'ope-editelem');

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
  var extraOn = null;                     // 'delete' | 'line' | 'text'
  var undoS = [];                         // delete undo stack
  var drawnN = 0;
  var elSel = null;                       // arrow-nudge target
  var btnDel, btnLine, btnDl, btnImg, btnBox, btnElem, readEl, fileInput;
  var nodeN = 0;                          // count of image/text nodes added this session

  // Max image size accepted as a data-URI (Willie: keep the saved HTML portable, < 2 MB).
  var MAX_IMG_BYTES = 2 * 1024 * 1024;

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
    '.ope-rule::before{content:"";position:absolute;left:0;right:0;top:-6px;height:13px;cursor:move}' +
    '.ope-guide{position:absolute;height:0;border-top:1px dashed #2563eb;opacity:.75}' +
    '#ope-editbar button.danger.active{background:#b91c1c;border-color:#ef4444}' +
    '.ope-img-node{position:absolute;z-index:5;max-width:none;cursor:move}' +
    '.ope-img-node.ope-selected{outline:2px solid #2563eb;outline-offset:2px}' +
    '.ope-node-handle{position:fixed;width:14px;height:14px;background:#2563eb;border:2px solid #fff;' +
      'box-sizing:border-box;border-radius:3px;cursor:nwse-resize;z-index:100003;display:none;box-shadow:0 1px 4px rgba(0,0,0,.4)}' +
    '.ope-rule.ope-selected,[data-ope-rule].ope-selected{outline:2px solid #2563eb;outline-offset:3px}' +
    'body.ope-editelem [data-ope-node]:hover,body.ope-editelem .ope-rule:hover{outline:2px dashed #f59e0b!important}' +
    '.ope-text-node{position:absolute;z-index:5;min-width:40px;min-height:24px;padding:2px 4px;' +
      'background:transparent;cursor:move;outline:1px dashed transparent}' +
    '.ope-text-inner{min-height:20px;outline:none}' +
    '.ope-text-inner:empty::before{content:attr(data-ope-placeholder);color:#9ca3af;pointer-events:none}' +
    '.ope-text-node.ope-selected{outline:2px solid #059669;outline-offset:2px}' +
    '.ope-text-node[contenteditable="true"]{cursor:text;outline:1px solid #059669;background:rgba(5,150,105,.04)}' +
    '#ope-fmtbar{position:fixed;z-index:100001;display:none;gap:4px;align-items:center;' +
      'background:#0b1e3d;border:1px solid rgba(255,255,255,.25);border-radius:8px;padding:5px 7px;' +
      'box-shadow:0 6px 20px rgba(0,0,0,.4);font-family:Segoe UI,Helvetica,Arial,sans-serif}' +
    '#ope-fmtbar button,#ope-fmtbar select{background:#1a4480;color:#fff;border:1px solid rgba(255,255,255,.2);' +
      'border-radius:5px;padding:3px 6px;font-size:11px;cursor:pointer;font-family:inherit}' +
    '#ope-fmtbar button.active{background:#059669}' +
    '#ope-fmtbar .ope-fmt-sep{width:1px;height:18px;background:rgba(255,255,255,.2);margin:0 2px}' +
    '.ope-field-node{position:relative}' +
    '.ope-field-node.ope-field-ok{border-color:#059669!important;background:rgba(5,150,105,.06)!important}' +
    '.ope-field-node.ope-field-bad{border-color:#dc2626!important;background:rgba(220,38,38,.06)!important}' +
    '.ope-field-badge{position:absolute;right:-2px;top:-16px;font-size:9px;font-weight:700;padding:1px 4px;' +
      'border-radius:3px;pointer-events:none;display:none;white-space:nowrap}' +
    '.ope-field-node.ope-field-bad .ope-field-badge{display:block;background:#dc2626;color:#fff}' +
    '.ope-field-node.ope-field-ok .ope-field-badge{display:block;background:#059669;color:#fff}' +
    '#ope-ftype{position:fixed;z-index:100002;display:none;background:#0b1e3d;border:1px solid rgba(255,255,255,.25);' +
      'border-radius:8px;padding:8px;font-family:Segoe UI,Helvetica,Arial,sans-serif;font-size:11px;color:#d6e0f5;' +
      'box-shadow:0 6px 20px rgba(0,0,0,.4)}' +
    '#ope-ftype select{margin-top:4px;width:100%;background:#1a4480;color:#fff;border:1px solid rgba(255,255,255,.2);' +
      'border-radius:5px;padding:4px;font-size:11px}' +
    '@media print{#ope-editbar,#ope-view-toggle,.ope-guide,#ope-fmtbar,#ope-ftype,.ope-node-handle,.ope-field-badge{display:none!important}' +
      '.ope-img-node,.ope-text-node{outline:none!important}' +
      '.ope-img-node,.ope-text-node,.ope-field-node{outline:none!important;border:none!important}}';
  var xstyle = document.createElement('style');
  xstyle.id = 'ope-extras-style';
  xstyle.textContent = xcss;
  document.head.appendChild(xstyle);

  // ---------------- toolbar ----------------
  function initExtras() {
    if (!bar) return;
    // all buttons live in the toolbar markup (buildToolbar); grab references here.
    btnDel = document.getElementById('ope-del');
    btnLine = document.getElementById('ope-line');
    btnImg = document.getElementById('ope-img');
    btnBox = document.getElementById('ope-box');
    btnElem = document.getElementById('ope-elem');
    btnDl = document.getElementById('ope-dl');
    readEl = document.getElementById('ope-read');
    btnDel.className = 'danger';

    // hidden file input for Add Image
    fileInput = document.createElement('input');
    fileInput.type = 'file'; fileInput.accept = 'image/*';
    fileInput.style.display = 'none';
    fileInput.id = 'ope-img-file';
    document.body.appendChild(fileInput);

    btnDel.addEventListener('click', function () { setMode(MODE === 'delete' ? null : 'delete'); });
    btnLine.addEventListener('click', function () { setMode(MODE === 'line' ? null : 'line'); });
    btnElem.addEventListener('click', function () { setMode(MODE === 'element' ? null : 'element'); });
    btnDl.addEventListener('click', downloadHtml);
    btnImg.addEventListener('click', function () { fileInput.click(); });
    fileInput.addEventListener('change', onImagePicked);
    btnBox.addEventListener('click', addTextBox);

  }

  // ---------------- delete (click in Delete mode; Delete key handled below) -------
  document.addEventListener('click', function (e) {
    if (extraOn !== 'delete') return;
    if (e.target.closest && e.target.closest('#ope-editbar')) return;
    var el = e.target.closest ? e.target.closest('[data-ope-node],[data-ope-rule],.ope-rule,' + (DRAGGABLE || '[data-blk]')) : null;
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    removeElement(el);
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
    // leave draw mode so the mouse is not stuck drawing; select the new rule so it can be
    // moved / resized immediately (no second click needed).
    setMode(null);
    selectNode(g);
    setStatus('Rule added — it is selected: drag to move, corner to lengthen, Delete to remove, 💾 Save', true);
    dRead('');
  });

  // (rule/block resize is handled by the single unified corner handle above)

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
    // v1.2: drop runtime-only handle/badge elements and validation state from the clone
    Array.prototype.forEach.call(clone.querySelectorAll('[data-ope-handle], .ope-field-badge'), function (n) { n.parentNode && n.parentNode.removeChild(n); });
    Array.prototype.forEach.call(clone.querySelectorAll('[data-ope-node]'), function (n) {
      n.classList.remove('ope-selected', 'ope-field-ok', 'ope-field-bad'); n.removeAttribute('contenteditable');
    });
    Array.prototype.forEach.call(clone.querySelectorAll('.ope-field-node'), function (n) { n.classList.remove('ope-field-node'); });
    Array.prototype.forEach.call(clone.querySelectorAll('body'), function (b) {
      b.classList.remove('ope-view', 'ope-dragging', 'ope-texting', 'ope-deleting', 'ope-drawing', 'ope-editelem');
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

  // ==========================================================================
  // ========== v1.2 — Add Image · Add Text Box · Edit Element · per-field =====
  // New nodes are SELF-DESCRIBING in the saved markup (inline styles +
  // data-ope-* attrs), so doSave()'s outerHTML captures them and a reloaded
  // page renders them correctly with no engine-driven reconstruction.
  //
  // Interaction model (rewritten 2026-11-30 after first browser test):
  //  - ONE floating resize handle lives on <body>, pinned to the selected node's
  //    bottom-right corner (nested handles break on <img> — void elements cannot
  //    have children — and get wiped inside contenteditable boxes). This is why
  //    image resize + text-box drag failed before.
  //  - Any [data-ope-node], [data-ope-rule], or (in Edit Element mode) any picked
  //    element can be moved by dragging, resized via the corner handle, and deleted
  //    with Delete/Backspace (undoable). New nodes insert at the last mouse position.
  //  - Modes (drag / text / line / delete / element) are mutually exclusive via a
  //    single setMode() authority — activating one releases the others, so the
  //    mouse can never be stuck in the previous tool.
  // ==========================================================================
  var selNode = null;          // currently selected element (node, rule, or edit-elem)
  var rzNode = null;           // resize state for the selected element
  var fmtBar = null;           // floating format bar (text box)
  var ftypePanel = null;       // field-type chooser
  var activeTextNode = null;   // text node currently in text-edit mode
  var nodeDrag = null;         // drag state
  var lastMouse = { x: 0, y: 0 };
  var editElemOn = false;      // "Edit Element" universal mode
  var editElemEl = null;       // the element picked in Edit Element mode
  var cornerHandle = null;     // the single body-level handle

  document.addEventListener('mousemove', function (e) { lastMouse.x = e.clientX; lastMouse.y = e.clientY; }, true);

  // the element we treat as the interactive unit (node, rule, or edit-target)
  function interactiveTarget(el) {
    return el && el.closest ? el.closest('[data-ope-node],[data-ope-rule],.ope-rule') : null;
  }

  // ---- the single body-level corner handle ----
  function ensureHandle() {
    if (cornerHandle) return cornerHandle;
    cornerHandle = document.createElement('div');
    cornerHandle.className = 'ope-node-handle';
    cornerHandle.setAttribute('data-ope-handle', '1');
    cornerHandle.style.display = 'none';
    cornerHandle.addEventListener('mousedown', function (e) {
      e.preventDefault(); e.stopPropagation();
      if (!selNode) return;
      var r = selNode.getBoundingClientRect();
      rzNode = { el: selNode, x0: e.clientX, y0: e.clientY,
                 w0: r.width / dEffScale(selNode), h0: r.height / dEffScale(selNode),
                 isImg: selNode.tagName === 'IMG',
                 isRule: selNode.hasAttribute('data-ope-rule') || selNode.classList.contains('ope-rule') };
    });
    document.body.appendChild(cornerHandle);
    return cornerHandle;
  }
  function positionHandle() {
    if (!cornerHandle) return;
    if (!selNode || !selNode.isConnected) { cornerHandle.style.display = 'none'; return; }
    var r = selNode.getBoundingClientRect();
    cornerHandle.style.display = 'block';
    cornerHandle.style.left = (r.right - 7) + 'px';   // fixed positioning: viewport coords
    cornerHandle.style.top = (r.bottom - 7) + 'px';
  }

  // ---- selection ----
  function selectNode(node) {
    if (selNode && selNode !== node) selNode.classList.remove('ope-selected');
    selNode = node;
    if (node) { node.classList.add('ope-selected'); ensureHandle(); positionHandle(); }
    else if (cornerHandle) cornerHandle.style.display = 'none';
    positionFmtBar();
    if (node && node.tagName && (node.tagName === 'IMG')) {
      setStatus('Image selected — drag to move, drag the blue corner to resize, Delete to remove', true);
    } else if (node && (node.hasAttribute && (node.hasAttribute('data-ope-rule') || node.classList.contains('ope-rule')))) {
      setStatus('Rule selected — drag to move, drag the corner to lengthen, Delete to remove', true);
    }
  }
  function clearSelection() {
    if (selNode) selNode.classList.remove('ope-selected');
    selNode = null;
    if (cornerHandle) cornerHandle.style.display = 'none';
    if (fmtBar) fmtBar.style.display = 'none';
    if (ftypePanel) ftypePanel.style.display = 'none';
  }
  // re-pin the handle on scroll / window resize so it tracks the node
  window.addEventListener('scroll', positionHandle, true);
  window.addEventListener('resize', function () { positionHandle(); positionFmtBar(); });

  // ---- unified mode authority: exactly one tool active at a time ----
  // modes: 'drag' | 'text' | 'line' | 'delete' | 'element' | null
  var MODE = null;
  function setMode(next) {
    // tear down the previous mode's state
    if (MODE === 'drag' && dragOn) toggleDragRaw(false);
    if (MODE === 'text' && textOn) toggleTextRaw(false);
    if (MODE === 'line') { if (lineGhost) { lineGhost.parentNode && lineGhost.parentNode.removeChild(lineGhost); } lineGhost = null; lineStart = null; }
    if (MODE === 'element' && editElemEl) { editElemEl.classList.remove('ope-elem-hover'); editElemEl = null; }
    extraOn = (next === 'delete' || next === 'line') ? next : null;
    editElemOn = (next === 'element');
    document.body.classList.toggle('ope-deleting', next === 'delete');
    document.body.classList.toggle('ope-drawing', next === 'line');
    document.body.classList.toggle('ope-editelem', next === 'element');
    if (next === 'drag') toggleDragRaw(true);
    if (next === 'text') toggleTextRaw(true);
    MODE = next;
    syncModeButtons();
    if (next === 'delete') setStatus('Delete ON — click a block to remove it · U undoes', true);
    else if (next === 'line') setStatus('Draw ON — drag to add a rule; then drag/resize it like any element · Shift keeps level', true);
    else if (next === 'element') setStatus('Edit Element ON — click any element to move / resize / delete it', true);
    else if (!next) dRead('');
  }
  function syncModeButtons() {
    if (btnDel) { btnDel.classList.toggle('active', MODE === 'delete'); btnDel.textContent = MODE === 'delete' ? '🗑 Deleting (click to stop)' : '🗑 Delete Block'; }
    if (btnLine) { btnLine.classList.toggle('active', MODE === 'line'); btnLine.textContent = MODE === 'line' ? '📏 Drawing (click to stop)' : '📏 Draw Rule'; }
    if (btnElem) { btnElem.classList.toggle('active', MODE === 'element'); btnElem.textContent = MODE === 'element' ? '🎯 Picking (click to stop)' : '🎯 Edit Element'; }
    if (dragBtn) { dragBtn.classList.toggle('active', dragOn); dragBtn.textContent = dragOn ? '✋ Dragging (click to stop)' : '🖐 Drag'; }
    if (dragOnEl) dragOnEl.style.display = dragOn ? 'block' : 'none';
    if (textBtn) { textBtn.classList.toggle('active', textOn); textBtn.textContent = textOn ? '✍️ Editing (click to stop)' : '✍️ Text'; }
    if (window._ybTextOnEl) window._ybTextOnEl.style.display = textOn ? 'block' : 'none';
  }
  // low-level toggles (used by setMode; keep dragOn/textOn in sync with body classes)
  function toggleDragRaw(on) {
    dragOn = on;
    document.body.classList.toggle('ope-dragging', on);
  }
  function toggleTextRaw(on) {
    textOn = on;
    document.body.classList.toggle('ope-texting', on);
    if (on) beginTextEdit(); else endTextEdit();
  }

  // ---- Add Image ----
  function onImagePicked() {
    var file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!file) return;
    if (file.size > MAX_IMG_BYTES) {
      setStatus('Image is ' + Math.round(file.size / 1024) + ' KB — keep it under 2 MB so the saved HTML stays portable', false);
      return;
    }
    var reader = new FileReader();
    reader.onload = function () { addImageNode(reader.result); };
    reader.readAsDataURL(file);
  }

  function insertPos(w, h) {
    // place so the new node's centre is at the last mouse position (or viewport centre)
    var x = lastMouse.x || (window.innerWidth / 2);
    var y = lastMouse.y || (window.innerHeight / 2);
    return { left: Math.round(window.scrollX + x - w / 2), top: Math.round(window.scrollY + y - h / 2) };
  }

  function addImageNode(dataUri) {
    var img = document.createElement('img');
    img.setAttribute('data-ope-node', 'image');
    img.className = 'ope-img-node';
    img.src = dataUri;
    img.alt = 'added image';
    var pos = insertPos(240, 160);
    img.style.position = 'absolute';
    img.style.left = pos.left + 'px';
    img.style.top = pos.top + 'px';
    img.style.width = '240px';
    img.style.height = 'auto';
    img.style.zIndex = '5';
    document.body.appendChild(img);
    changes.push({ type: 'add', id: 'img-' + (++nodeN), label: 'image added', before: '-', after: 'image @ ' + img.style.left + ',' + img.style.top });
    selectNode(img);
    setStatus('Image added — drag to move, drag the blue corner to resize, Delete to remove, 💾 Save', true);
  }

  // ---- Add Text Box (rich text via execCommand -> plain portable HTML) ----
  function addTextBox() {
    var box = document.createElement('div');
    box.setAttribute('data-ope-node', 'text');
    box.className = 'ope-text-node';
    var pos = insertPos(280, 48);
    box.style.position = 'absolute';
    box.style.left = pos.left + 'px';
    box.style.top = pos.top + 'px';
    box.style.width = '280px';
    box.style.minHeight = '40px';
    box.style.fontFamily = 'Arial, Helvetica, sans-serif';
    box.style.fontSize = '14px';
    box.style.lineHeight = '1.4';
    box.style.color = '#111';
    box.style.zIndex = '5';
    var inner = document.createElement('div');
    inner.className = 'ope-text-inner';
    inner.setAttribute('data-ope-placeholder', 'Type here…');
    box.appendChild(inner);
    document.body.appendChild(box);
    changes.push({ type: 'add', id: 'text-' + (++nodeN), label: 'text box added', before: '-', after: 'text @ ' + box.style.left + ',' + box.style.top });
    selectNode(box);
    enterTextEdit(box);
    setStatus('Text box added — type inside; drag the box (not the text) to move, corner to resize, Delete to remove', true);
  }

  function textInner(box) { return box && box.querySelector ? box.querySelector('.ope-text-inner') : box; }

  function enterTextEdit(box) {
    if (!box) return;
    var inner = textInner(box);
    box.setAttribute('data-ope-ce', '1');
    (inner || box).setAttribute('contenteditable', 'true');
    activeTextNode = box;
    (inner || box).focus();
    positionFmtBar();
    if (fmtBar) fmtBar.style.display = 'flex';
  }
  function leaveTextEdit(box) {
    if (!box) return;
    var inner = textInner(box);
    if (inner) inner.removeAttribute('contenteditable');
    box.removeAttribute('contenteditable');
    box.removeAttribute('data-ope-ce');
    if (activeTextNode === box) activeTextNode = null;
    if (fmtBar) fmtBar.style.display = 'none';
  }

  // ---- floating format bar ----
  function buildFmtBar() {
    fmtBar = document.createElement('div');
    fmtBar.id = 'ope-fmtbar';
    var fonts = ['Arial, Helvetica, sans-serif', 'Georgia, serif', 'Times New Roman, serif',
                 'Verdana, sans-serif', 'Courier New, monospace', 'system-ui, sans-serif'];
    var opts = fonts.map(function (f) { return '<option value="' + f + '">' + f.split(',')[0] + '</option>'; }).join('');
    var sizes = [10, 11, 12, 14, 16, 18, 20, 24, 28, 32];
    var sopt = sizes.map(function (s) { return '<option value="' + s + '"' + (s === 14 ? ' selected' : '') + '>' + s + 'px</option>'; }).join('');
    fmtBar.innerHTML =
      '<button type="button" data-cmd="bold" title="Bold"><b>B</b></button>' +
      '<button type="button" data-cmd="italic" title="Italic"><i>I</i></button>' +
      '<button type="button" data-cmd="underline" title="Underline"><u>U</u></button>' +
      '<span class="ope-fmt-sep"></span>' +
      '<select id="ope-fmt-font" title="Font family">' + opts + '</select>' +
      '<select id="ope-fmt-size" title="Font size">' + sopt + '</select>';
    document.body.appendChild(fmtBar);
    fmtBar.querySelectorAll('button[data-cmd]').forEach(function (b) {
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });
      b.addEventListener('click', function () {
        if (!activeTextNode) return;
        try { document.execCommand(b.getAttribute('data-cmd'), false, null); } catch (err) {}
        b.classList.toggle('active');
        (textInner(activeTextNode) || activeTextNode).focus();
      });
    });
    var fsel = fmtBar.querySelector('#ope-fmt-font');
    fsel.addEventListener('change', function () {
      if (!activeTextNode) return;
      activeTextNode.style.fontFamily = fsel.value;
      try { document.execCommand('fontName', false, fsel.value); } catch (err) {}
      (textInner(activeTextNode) || activeTextNode).focus();
    });
    var ssel = fmtBar.querySelector('#ope-fmt-size');
    ssel.addEventListener('change', function () {
      if (!activeTextNode) return;
      activeTextNode.style.fontSize = ssel.value + 'px';
      try {
        var sel = window.getSelection();
        if (sel && sel.rangeCount && !sel.isCollapsed) {
          document.execCommand('fontSize', false, '7');
          activeTextNode.querySelectorAll('font[size="7"]').forEach(function (f) {
            var sp = document.createElement('span'); sp.style.fontSize = ssel.value + 'px';
            while (f.firstChild) sp.appendChild(f.firstChild);
            f.replaceWith(sp);
          });
        }
      } catch (err) {}
      (textInner(activeTextNode) || activeTextNode).focus();
    });
  }
  function positionFmtBar() {
    if (!fmtBar || !activeTextNode) return;
    var r = activeTextNode.getBoundingClientRect();
    fmtBar.style.left = Math.max(8, r.left) + 'px';
    fmtBar.style.top = Math.max(8, r.top - 40) + 'px';
  }

  // ---- resize (shared: img aspect-locked unless Shift; text/rule free) ----
  document.addEventListener('mousemove', function (e) {
    if (!rzNode) return;
    var sf = dEffScale(rzNode.el);
    var dw = (e.clientX - rzNode.x0) / sf;
    var dh = (e.clientY - rzNode.y0) / sf;
    var w = Math.max(20, rzNode.w0 + dw);
    if (rzNode.isRule) {
      // rules are height:0 lines — resize = length from the left edge
      rzNode.el.style.width = Math.max(1, Math.round(rzNode.w0 + dw)) + 'px';
      dRead('rule length ' + Math.round(rzNode.w0 + dw));
    } else if (rzNode.isImg && !e.shiftKey) {
      rzNode.el.style.width = Math.round(w) + 'px';
      rzNode.el.style.height = 'auto';
    } else {
      var h = Math.max(16, rzNode.h0 + dh);
      rzNode.el.style.width = Math.round(w) + 'px';
      rzNode.el.style.height = Math.round(h) + 'px';
    }
    positionHandle(); positionFmtBar();
    dRead('size ' + Math.round(rzNode.el.getBoundingClientRect().width) + ' × ' + Math.round(rzNode.el.getBoundingClientRect().height));
  });
  document.addEventListener('mouseup', function () {
    if (rzNode) { setStatus('Resized — 💾 Save to write it', true); rzNode = null; }
  });

  // ---- drag any interactive element (nodes, rules, edit-element target) ----
  document.addEventListener('mousedown', function (e) {
    if (e.target.closest && e.target.closest('#ope-editbar,#ope-fmtbar,#ope-ftype,[data-ope-handle]')) return;
    // Edit Element mode: pick the clicked element itself
    if (editElemOn) {
      if (e.target.closest && e.target.closest('#ope-editbar')) return;
      var pick = e.target === document.body || e.target === document.documentElement ? null : e.target;
      if (!pick) { clearSelection(); return; }
      // if the picked element is a node/rule, treat normally; else make it the edit target
      startDragOn(pick, e);
      e.preventDefault();
      return;
    }
    var target = interactiveTarget(e.target);
    if (target) {
      // allow text selection inside a focused text box: only drag from padding/handle,
      // i.e. when the contenteditable selection is collapsed.
      if (target.getAttribute('data-ope-node') === 'text' && target.contains(e.target) &&
          target.getAttribute('contenteditable') === 'true' &&
          window.getSelection && window.getSelection().rangeCount && !window.getSelection().isCollapsed) {
        selectNode(target);
        return;
      }
      startDragOn(target, e);
      e.preventDefault();
    } else if (selNode && !(activeTextNode && activeTextNode.contains(e.target))) {
      if (activeTextNode) leaveTextEdit(activeTextNode);
      clearSelection();
    }
  }, true);

  function startDragOn(el, e) {
    selectNode(el);
    if (el.getAttribute && el.getAttribute('data-ope-node') === 'text' && el.getAttribute('contenteditable') === 'true') {
      // let typing win over drag when the user clicks into the text; drag still works
      // because we only suppress when a non-collapsed selection exists (handled above)
    }
    var cs = getComputedStyle(el);
    var l0 = parseFloat(el.style.left), t0 = parseFloat(el.style.top);
    if (isNaN(l0)) l0 = cs.position === 'static' ? 0 : el.offsetLeft;
    if (isNaN(t0)) t0 = cs.position === 'static' ? 0 : el.offsetTop;
    nodeDrag = { el: el, x0: e.clientX, y0: e.clientY, l0: l0, t0: t0,
                 wasStatic: cs.position === 'static' };
    if (nodeDrag.wasStatic) { el.style.position = 'absolute'; el.style.left = l0 + 'px'; el.style.top = t0 + 'px'; }
  }
  document.addEventListener('mousemove', function (e) {
    if (!nodeDrag) return;
    var sf = dEffScale(nodeDrag.el);
    var nx = nodeDrag.l0 + (e.clientX - nodeDrag.x0) / sf;
    var ny = nodeDrag.t0 + (e.clientY - nodeDrag.y0) / sf;
    nodeDrag.el.style.left = Math.round(nx) + 'px';
    nodeDrag.el.style.top = Math.round(ny) + 'px';
    positionHandle(); positionFmtBar();
    dRead('at ' + Math.round(nx) + ',' + Math.round(ny));
  });
  document.addEventListener('mouseup', function () {
    if (nodeDrag) { setStatus('Moved — 💾 Save to write it', true); nodeDrag = null; }
  });

  // ---- keyboard: Delete removes the selected element (undoable) ----
  document.addEventListener('keydown', function (e) {
    if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selNode) {
      e.preventDefault();
      removeElement(selNode);
    }
  });

  function removeElement(el) {
    if (!el || !el.parentNode) return;
    undoS.push({ el: el, parent: el.parentNode, next: el.nextSibling });
    changes.push({ type: 'delete', id: (el.getAttribute && el.getAttribute('data-ope-fid')) || labelFor(el), label: labelFor(el), before: 'present', after: 'removed' });
    el.parentNode.removeChild(el);
    if (selNode === el) { selNode = null; if (cornerHandle) cornerHandle.style.display = 'none'; }
    setStatus('Deleted — press U to undo, then 💾 Save', true);
  }

  // double-click a text node to edit it; click a field node to open the type chooser
  document.addEventListener('dblclick', function (e) {
    var node = e.target.closest ? e.target.closest('[data-ope-node="text"]') : null;
    if (node) { enterTextEdit(node); selectNode(node); e.preventDefault(); return; }
    var field = e.target.closest ? e.target.closest('[data-ope-field]') : null;
    if (field) { openFieldType(field); e.preventDefault(); }
  }, true);

  // ==========================================================================
  // ============ per-field validation (v1.2.0) ===============================
  // A field is any element carrying data-ope-field="<type>". Type is chosen
  // by the human/agent (chooser) and auto-suggested from the name/label. The
  // value is validated on input/blur; visual state + badge. This is a LIVE-PAGE
  // feature — the value is what carries into a saved page / flat PDF.
  // ==========================================================================
  var VALIDATORS = {
    text:     function (v) { return v.length > 0; },
    email:    function (v) { return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v); },
    tel:      function (v) { var d = v.replace(/[^\d]/g, ''); return d.length >= 7 && d.length <= 15; },
    number:   function (v) { return /^-?\d+(\.\d+)?$/.test(v.replace(/,/g, '')); },
    date:     function (v) { return /^\d{4}-\d{2}-\d{2}$/.test(v) || /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(v); },
    url:      function (v) { return /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(v); },
    postcode: function (v) { return /^[A-Za-z0-9 -]{3,10}$/.test(v); },
    none:     function () { return true; }
  };
  var TYPE_LABELS = {
    text: 'Text', email: 'Email', tel: 'Phone / Tel', number: 'Number',
    date: 'Date', url: 'URL', postcode: 'Postcode / ZIP', none: 'No validation'
  };
  // auto-suggest a field type from its name/label/placeholder text
  var SUGGEST = [
    ['email',    /e-?mail/i],
    ['tel',      /phone|tel|mobile|contact\s*(no|num|number)?/i],
    ['number',   /amount|price|total|qty|quantity|count|number|salary|fee|cost/i],
    ['date',     /date|dob|birth|expiry|expire|issued/i],
    ['url',      /url|website|web ?site|link|homepage/i],
    ['postcode', /post ?code|postal|zip\b|zip ?code/i]
  ];
  function suggestType(text) {
    if (!text) return 'text';
    for (var i = 0; i < SUGGEST.length; i++) { if (SUGGEST[i][1].test(text)) return SUGGEST[i][0]; }
    return 'text';
  }

  function fieldValue(el) {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') return el.value || '';
    return (el.textContent || '').trim();
  }
  function validateField(el) {
    var type = el.getAttribute('data-ope-field') || 'text';
    if (type === 'none') { el.classList.remove('ope-field-ok', 'ope-field-bad'); return true; }
    var v = fieldValue(el);
    if (v === '') { el.classList.remove('ope-field-ok', 'ope-field-bad'); return true; } // empty = neutral
    var ok = (VALIDATORS[type] || VALIDATORS.text)(v);
    el.classList.toggle('ope-field-ok', ok);
    el.classList.toggle('ope-field-bad', !ok);
    var badge = el.querySelector ? el.querySelector('.ope-field-badge') : null;
    if (badge) badge.textContent = ok ? '✓ ' + (TYPE_LABELS[type] || type) : '✗ invalid ' + (TYPE_LABELS[type] || type);
    return ok;
  }
  // validate on input + blur for every field, now and as nodes are added
  document.addEventListener('input', function (e) {
    if (e.target && e.target.getAttribute && e.target.getAttribute('data-ope-field') != null) validateField(e.target);
  }, true);
  document.addEventListener('blur', function (e) {
    if (e.target && e.target.getAttribute && e.target.getAttribute('data-ope-field') != null) validateField(e.target);
  }, true);

  // ---- field-type chooser ----
  function buildFieldTypePanel() {
    ftypePanel = document.createElement('div');
    ftypePanel.id = 'ope-ftype';
    var opts = Object.keys(TYPE_LABELS).map(function (k) {
      return '<option value="' + k + '">' + TYPE_LABELS[k] + '</option>';
    }).join('');
    ftypePanel.innerHTML = '<div>Field type</div><select id="ope-ftype-sel">' + opts + '</select>';
    document.body.appendChild(ftypePanel);
    ftypePanel.querySelector('#ope-ftype-sel').addEventListener('change', function () {
      if (!ftypeTarget) return;
      ftypeTarget.setAttribute('data-ope-field', this.value);
      validateField(ftypeTarget);
      setStatus('Field type: ' + TYPE_LABELS[this.value], true);
    });
  }
  var ftypeTarget = null;
  function openFieldType(el) {
    ftypeTarget = el;
    if (!ftypePanel) return;
    var cur = el.getAttribute('data-ope-field') || suggestType(fieldValue(el) || el.textContent);
    ftypePanel.querySelector('#ope-ftype-sel').value = cur;
    var r = el.getBoundingClientRect();
    ftypePanel.style.left = Math.max(8, r.left) + 'px';
    ftypePanel.style.top = Math.min(window.innerHeight - 80, r.bottom + 4) + 'px';
    ftypePanel.style.display = 'block';
  }

  // ---- make an existing element a FIELD (text box -> validated field) ----
  // Called via the toolbar-adjacent flow; also exports a public hook so a page
  // author can mark nodes: window.OPE.makeField(el, 'email').
  function makeField(el, type) {
    if (!el) return;
    el.setAttribute('data-ope-field', type || suggestType(fieldValue(el) || el.textContent));
    if (!el.querySelector('.ope-field-badge')) {
      var b = document.createElement('span'); b.className = 'ope-field-badge'; el.appendChild(b);
    }
    el.classList.add('ope-field-node');
    el.setAttribute('data-ope-fid', el.getAttribute('data-ope-fid') || ('f' + (++nodeN)));
    validateField(el);
  }

  // bootstrap any fields already in the page (saved form re-opened in the engine)
  function initFields() {
    document.querySelectorAll('[data-ope-field]').forEach(function (el) {
      if (!el.querySelector('.ope-field-badge')) {
        var b = document.createElement('span'); b.className = 'ope-field-badge'; el.appendChild(b);
      }
      el.classList.add('ope-field-node');
      if (!el.getAttribute('data-ope-fid')) el.setAttribute('data-ope-fid', 'f' + (++nodeN));
      validateField(el);
    });
  }

  // ---- convert selected text box into a field (toolbar affordance) ----
  // A small button on the format bar context: pressing "Field" on a text node
  // promotes it. Simpler: expose via double-click on a field OR the public hook.
  // We add a "Make field" action when a TEXT node is selected and not editing.
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'F' && e.key !== 'f') return;
    if (/input|textarea/i.test(e.target.tagName) || e.target.isContentEditable) return;
    if (selNode && selNode.getAttribute('data-ope-node') === 'text') {
      makeField(selNode);
      openFieldType(selNode);
      setStatus('Marked as a field — choose its type', true);
      e.preventDefault();
    }
  });

  // public hook for page authors / agents: window.OPE.makeField(elOrSelector, type)
  window.OPE = window.OPE || {};
  window.OPE.makeField = function (sel, type) {
    var el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    makeField(el, type);
    return el;
  };
  window.OPE.suggestType = suggestType;

  // ---------- wire up ----------
  function init() {
    buildToolbar();
    initExtras();
    buildFmtBar();
    buildFieldTypePanel();
    initFields();

    viewBtn.addEventListener('click', function () { setViewMode(true); });
    viewToggle.addEventListener('click', function () { setViewMode(false); });

    dragBtn.addEventListener('click', function () {
      setMode(MODE === 'drag' ? null : 'drag');
      if (MODE !== 'drag') setStatus('Drag OFF — layout locked', true);
    });

    textBtn.addEventListener('click', function () {
      setMode(MODE === 'text' ? null : 'text');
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
