// OPE visual + interaction harness — the gate the first v1.2 build lacked.
//
// The earlier browser test only asserted "a style value changed". This harness asserts
// WHAT A USER SEES AND FEELS: toolbar size/visibility, handle centring + glue through
// scroll/drag/resize, text wrapping, placeholder, image aspect ratio, rule usability,
// mode exclusivity, and zero console errors — at two viewport sizes.
//
// Local: node tests/visual-harness.js
// CI:    'engine-browser' job runs this (see .github/workflows/check.yml).
//
// One assertion function per invariant; each returns {ok, detail}. FAIL lists what broke.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

process.on('unhandledRejection', (e) => {
  const msg = String(e && e.message || e);
  if (/rimraf|callback function required/.test(msg)) return;
  console.error('UNHANDLED:', msg);
});
// playwright-core (node18 system package) throws the rimraf cleanup bug as an
// UNCAUGHT exception during browser/page close — swallow only that known signature
// so the harness verdict (printed BEFORE any close) decides the exit code.
process.on('uncaughtException', (e) => {
  const msg = String(e && e.message || e);
  if (/rimraf|callback function required/.test(msg)) return;
  console.error('UNCAUGHT:', msg);
  process.exit(2);
});

async function launch() {
  // CI (ubuntu): playwright's bundled chromium via the default launch.
  // T590: system Google Chrome (bundled versions on the box are mismatched).
  try { return await chromium.launch({ args: ['--no-sandbox'] }); }
  catch (e) { /* fall through */ }
  try { return await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] }); }
  catch (e) { return chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }); }
}

function buildPageHtml(configOverride) {
  const fixture = fs.readFileSync(path.join(__dirname, 'fixture-page.html'), 'utf8');
  const engine = fs.readFileSync(path.join(ROOT, 'ope.js'), 'utf8');
  let html = fixture.replace('<script src="ope.js"></script>', '<script>' + engine + '</script>');
  if (configOverride) {
    // swap the OPE_CONFIG object: mm-unit pages (the print-exact form contract)
    html = html.replace(
      /window\.OPE_CONFIG = \{[\s\S]*?\};/,
      'window.OPE_CONFIG = ' + JSON.stringify(configOverride) + ';'
    );
  }
  return html;
}

async function openPage(browser, viewport, configOverride) {
  const page = await browser.newPage({ viewport });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vh-'));
  const f = path.join(tmp, 'page.html');
  fs.writeFileSync(f, buildPageHtml(configOverride));
  await page.goto('file://' + f);
  await page.waitForTimeout(250);
  return { page, errs };
}

const RED = '\x1b[31m', GREEN = '\x1b[32m', RESET = '\x1b[0m';

(async () => {
  const browser = await launch();
  const all = {};

  for (const vp of [{ width: 1280, height: 900 }, { width: 900, height: 700 }]) {
    const tag = vp.width + 'x' + vp.height;
    const { page, errs } = await openPage(browser, vp);
    const r = {};

    // 1. toolbar fits + is compact + collapsible
    r.toolbarFits = await page.evaluate(() => {
      const bar = document.getElementById('ope-editbar');
      const b = bar.getBoundingClientRect();
      const fits = b.right <= window.innerWidth + 0.5 && b.bottom <= window.innerHeight + 0.5;
      return { ok: fits && b.height <= 360, detail: `h=${Math.round(b.height)} right=${Math.round(b.right)} bottom=${Math.round(b.bottom)}` };
    });
    r.toolbarCollapses = await page.evaluate(async () => {
      const bar = document.getElementById('ope-editbar');
      document.getElementById('ope-collapse').click();
      await new Promise(res => setTimeout(res, 60));
      const collapsed = bar.getBoundingClientRect().height < 60;
      document.getElementById('ope-collapse').click();
      await new Promise(res => setTimeout(res, 60));
      const expanded = bar.getBoundingClientRect().height > 100;
      return { ok: collapsed && expanded, detail: `collapsed=${collapsed} expanded=${expanded}` };
    });

    // 2. all toolbar buttons present
    r.buttonsPresent = await page.evaluate(() => {
      const ids = ['ope-view', 'ope-drag', 'ope-text', 'ope-del', 'ope-line', 'ope-img', 'ope-box', 'ope-elem', 'ope-save', 'ope-pdf', 'ope-reset', 'ope-dl'];
      const missing = ids.filter(id => !document.getElementById(id));
      return { ok: missing.length === 0, detail: missing.join(',') || 'all present' };
    });

    // 3. text box: wraps long text, shows placeholder when empty
    await page.evaluate(() => document.getElementById('ope-box').click());
    r.textWraps = await page.evaluate(() => {
      const inner = document.querySelector('.ope-text-inner');
      inner.textContent = 'A very long sentence that must wrap inside the box instead of overflowing horizontally';
      const clipped = inner.scrollWidth > inner.clientWidth + 2;
      return { ok: !clipped, detail: `content=${inner.scrollWidth} box=${inner.clientWidth}` };
    });
    r.placeholderShows = await page.evaluate(() => {
      const inner = document.querySelector('.ope-text-inner');
      inner.textContent = '';
      const before = getComputedStyle(inner, '::before');
      return { ok: /Type here/.test(before.content), detail: before.content };
    });

    // 4. text box drags + deletes
    r.textDrag = await page.evaluate(() => {
      const box = document.querySelector('[data-ope-node="text"]');
      const l0 = box.style.left;
      const b = box.getBoundingClientRect();
      box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: b.x + 5, clientY: b.y + 5 }));
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: b.x + 75, clientY: b.y + 45 }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      return { ok: box.style.left !== l0, detail: `${l0} -> ${box.style.left}` };
    });
    r.textDelete = await page.evaluate(async () => {
      const box = document.querySelector('[data-ope-node="text"]');
      const b = box.getBoundingClientRect();
      box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: b.x + 4, clientY: b.y + 4 }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
      await new Promise(res => setTimeout(res, 30));
      return { ok: !document.querySelector('[data-ope-node="text"]'), detail: 'removed' };
    });

    // 5. image: inserts, aspect preserved on resize, corner handle centred + glued
    await page.evaluate(async () => {
      const uri = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const dt = new DataTransfer();
      dt.items.add(new File([await (await fetch(uri)).blob()], 'r.png', { type: 'image/png' }));
      const i = document.getElementById('ope-img-file');
      i.files = dt.files; i.dispatchEvent(new Event('change'));
      await new Promise(res => setTimeout(res, 200));
    });
    r.imageResizeKeepsAspect = await page.evaluate(async () => {
      const img = document.querySelector('img[data-ope-node="image"]');
      const r0 = img.getBoundingClientRect();
      const ratio0 = r0.width / r0.height;
      const h = document.querySelector('[data-ope-handle]');
      const hr = h.getBoundingClientRect();
      h.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: hr.x + 7, clientY: hr.y + 7 }));
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: hr.x + 107, clientY: hr.y + 7 }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await new Promise(res => setTimeout(res, 50));
      const r1 = img.getBoundingClientRect();
      const grew = r1.width > r0.width + 10;
      const ratioKept = Math.abs(r1.width / r1.height - ratio0) < 0.01;
      return { ok: grew && ratioKept, detail: `w ${Math.round(r0.width)}->${Math.round(r1.width)} ratio ${ratio0.toFixed(3)}->${(r1.width / r1.height).toFixed(3)}` };
    });
    r.handleCentredAndGlued = await page.evaluate(async () => {
      const img = document.querySelector('img[data-ope-node="image"]');
      const h = document.querySelector('[data-ope-handle]');
      const measure = () => {
        const br = img.getBoundingClientRect(), hr = h.getBoundingClientRect();
        return { dx: hr.right - br.right, dy: hr.bottom - br.bottom };
      };
      const m1 = measure();
      window.scrollTo(0, 200);
      window.dispatchEvent(new Event('scroll'));
      await new Promise(res => setTimeout(res, 50));
      const m2 = measure();
      const centred = Math.abs(m1.dx - 7) < 2 && Math.abs(m1.dy - 7) < 2;
      const glued = Math.abs(m2.dx - m1.dx) < 1 && Math.abs(m2.dy - m1.dy) < 1;
      return { ok: centred && glued, detail: `before(${m1.dx},${m1.dy}) after-scroll(${m2.dx},${m2.dy})` };
    });

    // 6. rule: draw -> selected -> movable -> mode released
    r.ruleUsable = await page.evaluate(async () => {
      document.getElementById('ope-line').click();
      const lineOn = document.body.classList.contains('ope-drawing');
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 300, clientY: 400 }));
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 520, clientY: 400 }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await new Promise(res => setTimeout(res, 50));
      const rule = document.querySelector('[data-ope-rule]');
      const exists = !!rule;
      const modeReleased = !document.body.classList.contains('ope-drawing');
      const selected = rule && rule.classList.contains('ope-selected');
      const l0 = rule ? rule.style.left : null;
      if (rule) {
        const rb = rule.getBoundingClientRect();
        rule.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: rb.x + rb.width / 2, clientY: rb.y }));
        document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: rb.x + rb.width / 2 + 60, clientY: rb.y + 30 }));
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      }
      const moved = rule && rule.style.left !== l0;
      return { ok: lineOn && exists && modeReleased && selected && moved, detail: `lineOn=${lineOn} exists=${exists} released=${modeReleased} selected=${selected} moved=${moved}` };
    });

    // 7. mode exclusivity: only one mode active at a time
    r.modeExclusive = await page.evaluate(async () => {
      const classes = () => document.body.className.split(/\s+/).filter(c => /^ope-(dragging|texting|drawing|deleting|editelem)$/.test(c));
      document.getElementById('ope-line').click();
      const afterLine = classes();
      document.getElementById('ope-drag').click();
      const afterDrag = classes();
      document.getElementById('ope-elem').click();
      const afterElem = classes();
      document.getElementById('ope-elem').click();
      const afterOff = classes();
      const ok = afterLine.length === 1 && afterDrag.length === 1 && afterDrag[0] === 'ope-dragging' &&
                 afterElem.length === 1 && afterElem[0] === 'ope-editelem' && afterOff.length === 0;
      return { ok, detail: `line=[${afterLine}] drag=[${afterDrag}] elem=[${afterElem}] off=[${afterOff}]` };
    });

    // 8. text formatting via execCommand (bold + font family)
    await page.evaluate(() => { if (!document.querySelector('[data-ope-node="text"]')) document.getElementById('ope-box').click(); });
    r.formatWorks = await page.evaluate(() => {
      const box = document.querySelector('[data-ope-node="text"]');
      const inner = box.querySelector('.ope-text-inner');
      inner.innerHTML = 'Hello World';
      const range = document.createRange(); range.selectNodeContents(inner);
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      document.execCommand('bold');
      const f = document.querySelector('#ope-fmt-font');
      f.value = 'Georgia, serif'; f.dispatchEvent(new Event('change'));
      return { ok: !!inner.querySelector('b,strong') && /Georgia/.test(box.style.fontFamily), detail: box.style.fontFamily };
    });

    // 9. per-field validation states (live input)
    r.validationWorks = await page.evaluate(() => {
      const t = (id, v) => { const e = document.getElementById(id); e.value = v;
        e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('blur')); };
      t('f-email', 'bad'); const eBad = document.getElementById('f-email').classList.contains('ope-field-bad');
      t('f-email', 'a@b.com'); const eOk = document.getElementById('f-email').classList.contains('ope-field-ok');
      t('f-tel', '12'); const tBad = document.getElementById('f-tel').classList.contains('ope-field-bad');
      t('f-amt', '1,250.00'); const aOk = document.getElementById('f-amt').classList.contains('ope-field-ok');
      t('f-url', 'example.com'); const uBad = document.getElementById('f-url').classList.contains('ope-field-bad');
      return { ok: eBad && eOk && tBad && aOk && uBad, detail: `email bad/ok, tel bad, amount ok, url bad` };
    });

    // 10. save/download strip contract — drive the REAL save path (file:// falls back to
    // downloadHtml) and assert on the produced HTML + that the LIVE editor survives the save.
    r.saveContract = await (async () => {
      try {
        if (!document.querySelector('[data-ope-node="text"]')) document.getElementById('ope-box').click();
      } catch (e) {}
      // type into a real field first — the typed value must survive save (it is a
      // live property; outerHTML serialises attributes only, so the engine must sync it)
      await page.evaluate(() => {
        const el = document.getElementById('f-email');
        el.value = 'kept@value.com';
        el.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const dlPromise = page.waitForEvent('download', { timeout: 5000 }).catch(() => null);
      await page.evaluate(() => { document.getElementById('ope-save').click(); });
      const dl = await dlPromise;
      if (!dl) return { ok: false, detail: 'no download produced by real save path' };
      const savedPath = await dl.path();
      let html = fs.readFileSync(savedPath, 'utf8');
      // The harness inlines the engine as a <script> (file:// needs it); the engine's own
      // source text contains the literal strings we assert against, so strip script
      // content before checking what the strip paths actually baked into the page body.
      html = html.replace(/<script[\s\S]*?<\/script>/gi, '');
      const baked = (pat) => new RegExp(pat).test(html);
      const ok =
        baked('data-ope-node="image"') && baked('data-ope-node="text"') && // nodes persist
        baked('kept@value.com') &&                                          // typed field value survives
        !baked('id="ope-fmtbar"') && !baked('id="ope-ftype"') &&           // floating UI not baked
        !baked('id="ope-img-file"') && !baked('data-ope-handle') &&        // runtime bits not baked
        !baked('contenteditable="true"') && !baked('ope-selected');
      // live editor must survive the save: handle still present and re-pins on selection
      const liveOk = await page.evaluate(() => {
        const h = document.querySelector('[data-ope-handle]');
        if (!h) return false;
        const img = document.querySelector('img[data-ope-node="image"]');
        img.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: img.getBoundingClientRect().x + 4, clientY: img.getBoundingClientRect().y + 4 }));
        document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
        return getComputedStyle(h).display === 'block';
      });
      return { ok: ok && liveOk, detail: `stripped=${ok} liveEditorAlive=${liveOk} bytes=${html.length}` };
    })();

    // 11. no console/page errors
    r.noErrors = { ok: errs.length === 0, detail: errs.join(' | ') || 'none' };

    all[tag] = r;
    try { await page.close(); } catch (e) {}
  }

  // 9b. millimetre-unit page: new nodes + rules must stay in mm (never rewrite to px)
  {
    const mmCfg = { page: 'index.html', draggable: ['.cm-block'], editable: ['h1'],
                    units: 'mm', mmAnchor: '#sheet', mmWidth: 148,
                    startIn: 'edit', downloadOnSaveFail: true };
    const { page } = await openPage(browser, { width: 1280, height: 900 }, mmCfg);
    const r = {};
    r.mmRuleKeepsMm = await page.evaluate(async () => {
      document.getElementById('ope-line').click();
      document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 400, clientY: 400 }));
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 560, clientY: 400 }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await new Promise(res => setTimeout(res, 60));
      const rule = document.querySelector('[data-ope-rule]');
      const leftIsMm = /mm$/.test(rule.style.left);
      const rb = rule.getBoundingClientRect();
      rule.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: rb.x + rb.width / 2, clientY: rb.y }));
      document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: rb.x + rb.width / 2 + 40, clientY: rb.y + 20 }));
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      await new Promise(res => setTimeout(res, 40));
      return { ok: leftIsMm && /mm$/.test(rule.style.left) && /mm$/.test(rule.style.width), detail: `left=${rule.style.left} w=${rule.style.width}` };
    });
    r.mmNewNodesAreMm = await page.evaluate(async () => {
      document.getElementById('ope-box').click();
      const box = document.querySelector('[data-ope-node="text"]');
      const ok = /mm$/.test(box.style.left) && /mm$/.test(box.style.width);
      return { ok, detail: `left=${box.style.left} w=${box.style.width}` };
    });
    for (const [name, res] of Object.entries(r)) {
      const mark = res.ok ? GREEN + 'PASS' + RESET : RED + 'FAIL' + RESET;
      console.log(`[mm-page] ${name}: ${mark} ${res.detail || ''}`);
      if (!res.ok) all['mm-page'] = Object.assign(all['mm-page'] || {}, { [name]: res });
    }
    try { await page.close(); } catch (e) {}
  }

  // 9. screenshot artifacts for human review (desktop size only)
  let shots = {};
  {
    const { page } = await openPage(browser, { width: 1280, height: 900 });
    const shotDir = path.join(__dirname, 'shots');
    if (!fs.existsSync(shotDir)) fs.mkdirSync(shotDir);
    const toolbarShot = path.join(shotDir, 'toolbar.png');
    await page.screenshot({ path: toolbarShot });
    await page.evaluate(() => document.getElementById('ope-box').click());
    const boxShot = path.join(shotDir, 'textbox.png');
    await page.screenshot({ path: boxShot });
    shots = { toolbarShot, boxShot };
    try { await page.close(); } catch (e) {}
  }

  // NOTE: browser.close() is deliberately NOT awaited. This playwright-core build
  // (node18 system package) hangs forever in its cleanup (rimraf bug), so we print
  // the verdict first and terminate the process — node exit reaps the browser child.
  let fails = [];
  for (const [vp, checks] of Object.entries(all)) {
    for (const [name, res] of Object.entries(checks)) {
      const mark = res.ok ? GREEN + 'PASS' + RESET : RED + 'FAIL' + RESET;
      console.log(`[${vp}] ${name}: ${mark} ${res.detail || ''}`);
      if (!res.ok) fails.push(`${vp}/${name}`);
    }
  }
  console.log('\nSHOTS:', shots.toolbarShot, shots.boxShot);
  console.log('VISUAL HARNESS:', fails.length === 0 ? GREEN + 'PASS' + RESET : RED + 'FAIL (' + fails.join(', ') + ')' + RESET);
  process.exit(fails.length === 0 ? 0 : 1);
})();
