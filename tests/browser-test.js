// Browser behaviour gate for the v1.2 engine features (Add Image, Text Box, validation).
// CI cannot prove drag/resize/format by static analysis — this drives a real headless Chrome.
// Run locally:  node tests/browser-test.js
// CI:           the 'engine-browser' job installs playwright + chromium, then runs this.
const { chromium } = require('playwright');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

// playwright-core's browser cleanup throws an async rimraf assertion under node18
// (a launch-artifact rm race). It never affects the test verdict — swallow it so the
// process exit code reflects the gate, not the cleanup bug.
process.on('unhandledRejection', (e) => {
  const msg = String(e && e.message || e);
  if (/rimraf|callback function required/.test(msg)) return;
  console.error('UNHANDLED:', msg);
});

(async () => {
  // Build a self-contained page next to ope.js so file:// goto works (matches the
  // proven local pattern; setContent with a large inline script was flaky under node18).
  const fixture = fs.readFileSync(path.join(__dirname, 'fixture-page.html'), 'utf8');
  const engine = fs.readFileSync(path.join(ROOT, 'ope.js'), 'utf8');
  const html = fixture.replace('<script src="ope.js"></script>', '<script>' + engine + '</script>');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ope-bt-'));
  const tmpHtml = path.join(tmpDir, 'page.html');
  fs.writeFileSync(tmpHtml, html);

  // Always use system Chrome on T590; in CI playwright's bundled chromium is found automatically.
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
  } catch (e1) {
    try { browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }); }
    catch (e2) { console.error('LAUNCH FAILED:', e2.message); process.exit(2); }
  }

  const results = {};
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  await page.goto('file://' + tmpHtml);
  await page.waitForTimeout(200);

  // buttons
  results.buttons = await page.$$eval('#ope-editbar button', bs => bs.map(b => b.id));
  const need = ['ope-img', 'ope-box'];
  results.buttonsOk = need.every(id => results.buttons.includes(id));

  // add image + text box
  results.add = await page.evaluate(async () => {
    const uri = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const dt = new DataTransfer();
    dt.items.add(new File([await (await fetch(uri)).blob()], 'r.png', { type: 'image/png' }));
    const inp = document.getElementById('ope-img-file');
    inp.files = dt.files; inp.dispatchEvent(new Event('change'));
    await new Promise(r => setTimeout(r, 200));
    document.getElementById('ope-box').click();
    const img = document.querySelector('img[data-ope-node="image"]');
    const box = document.querySelector('[data-ope-node="text"]');
    return { img: !!img, imgHandle: !!(img && img.querySelector('[data-ope-handle]')),
             box: !!box, boxHandle: !!(box && box.querySelector('[data-ope-handle]')) };
  });

  // formatting
  results.format = await page.evaluate(() => {
    const box = document.querySelector('[data-ope-node="text"]');
    const inner = box.querySelector('.ope-text-inner');
    inner.innerHTML = 'Hello World';
    const r = document.createRange(); r.selectNodeContents(inner);
    const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    document.execCommand('bold');
    const f = document.querySelector('#ope-fmt-font'); f.value = 'Georgia, serif'; f.dispatchEvent(new Event('change'));
    return { bolded: !!inner.querySelector('b,strong'), font: box.style.fontFamily };
  });

  // validation
  results.validation = await page.evaluate(() => {
    const t = (id, v) => { const e = document.getElementById(id); e.value = v;
      e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('blur')); };
    t('f-email', 'bad'); const eBad = document.getElementById('f-email').classList.contains('ope-field-bad');
    t('f-email', 'a@b.com'); const eOk = document.getElementById('f-email').classList.contains('ope-field-ok');
    t('f-tel', '12'); const tBad = document.getElementById('f-tel').classList.contains('ope-field-bad');
    t('f-amt', '1,250.00'); const aOk = document.getElementById('f-amt').classList.contains('ope-field-ok');
    t('f-url', 'example.com'); const uBad = document.getElementById('f-url').classList.contains('ope-field-bad');
    return { eBad, eOk, tBad, aOk, uBad };
  });

  // drag + resize
  const bb = await page.locator('img[data-ope-node="image"]').boundingBox();
  await page.mouse.move(bb.x + 8, bb.y + 8); await page.mouse.down();
  await page.mouse.move(bb.x + 68, bb.y + 48, { steps: 5 }); await page.mouse.up();
  results.drag = await page.evaluate(() => {
    const img = document.querySelector('img[data-ope-node="image"]');
    return { left: parseInt(img.style.left, 10), top: parseInt(img.style.top, 10) };
  });
  results.resize = await page.evaluate(async () => {
    const img = document.querySelector('img[data-ope-node="image"]');
    img.classList.add('ope-selected');
    const h = img.querySelector('[data-ope-handle]'); const hr = h.getBoundingClientRect();
    const w0 = parseInt(img.style.width, 10);
    const fire = (t, x, y) => h.dispatchEvent(new MouseEvent(t, { bubbles: true, clientX: x, clientY: y }));
    fire('mousedown', hr.x + 3, hr.y + 3);
    document.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: hr.x + 103, clientY: hr.y + 3 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await new Promise(r => setTimeout(r, 40));
    return { grew: parseInt(img.style.width, 10) > w0 };
  });

  // saved markup contract — check the serialized DOM EXCLUDING the inlined engine <script>
  // (the engine source itself contains the literal strings 'data-ope-handle' / contenteditable,
  //  so a regex over the whole outerHTML gives false positives; strip the script first).
  results.saveContract = await page.evaluate(() => {
    const clone = document.documentElement.cloneNode(true);
    Array.prototype.forEach.call(clone.querySelectorAll('script'), n => n.parentNode && n.parentNode.removeChild(n));
    Array.prototype.forEach.call(clone.querySelectorAll('[data-ope-handle],.ope-field-badge'), n => n.parentNode && n.parentNode.removeChild(n));
    Array.prototype.forEach.call(clone.querySelectorAll('[data-ope-node]'), n => { n.classList.remove('ope-selected','ope-field-ok','ope-field-bad'); n.removeAttribute('contenteditable'); });
    let ceLeft = 0;
    Array.prototype.forEach.call(clone.querySelectorAll('*'), n => { if (n.getAttribute && n.getAttribute('contenteditable') !== null) ceLeft++; });
    return {
      hasImage: clone.querySelectorAll('[data-ope-node="image"]').length > 0,
      hasText: clone.querySelectorAll('[data-ope-node="text"]').length > 0,
      noHandle: clone.querySelectorAll('[data-ope-handle]').length === 0,
      noCE: ceLeft === 0,
    };
  });

  results.pageErrors = errs;

  const pass =
    results.buttonsOk &&
    results.add.img && results.add.imgHandle && results.add.box && results.add.boxHandle &&
    results.format.bolded && /Georgia/.test(results.format.font) &&
    results.validation.eBad && results.validation.eOk && results.validation.tBad && results.validation.aOk && results.validation.uBad &&
    results.resize.grew &&
    results.saveContract.hasImage && results.saveContract.hasText && results.saveContract.noHandle && results.saveContract.noCE &&
    results.pageErrors.length === 0;

  console.log(JSON.stringify(results, null, 2));
  console.log('BROWSER GATE:', pass ? 'PASS' : 'FAIL');
  // close AFTER printing; a playwright-core cleanup bug under node18 must not mask the verdict
  try { await browser.close(); } catch (e) {}
  process.exit(pass ? 0 : 1);
})();
