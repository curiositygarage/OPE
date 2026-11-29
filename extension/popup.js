/* OPE popup — injects the engine into the ACTIVE tab on demand.
 *
 * The engine itself is page-agnostic: it needs two things only, and neither is
 * knowledge of the page it is editing —
 *   1. SELECTORS to bind (draggable / editable), and
 *   2. a save sink (POST /save if a server happens to be running, otherwise the
 *      engine downloads the edited HTML).
 * So nothing has to be pre-wired into a page: this popup supplies (1) at click
 * time, and the engine supplies (2).
 */

const $ = (id) => document.getElementById(id);
const state = (msg, cls) => { const el = $('state'); el.textContent = msg; el.className = cls || ''; };

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

/* Runs IN the page. Returns proposal data only — binds nothing. */
function discoverInPage() {
  const cls = {}, tags = {};
  document.querySelectorAll('*').forEach((el) => {
    el.classList.forEach((c) => { cls[c] = (cls[c] || 0) + 1; });
    tags[el.tagName.toLowerCase()] = (tags[el.tagName.toLowerCase()] || 0) + 1;
  });
  const repeated = Object.entries(cls)
    .filter(([, n]) => n >= 2 && n <= 400)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 40)
    .map(([c, n]) => ({ sel: '.' + c, n }));
  const heads = ['h1', 'h2', 'h3', 'h4'].filter((t) => tags[t]);
  const textish = repeated
    .filter((r) => /title|head|text|body|copy|label|name|desc|ctx|entity|card|item|row|panel|block/i.test(r.sel))
    .map((r) => r.sel);
  return { repeated, heads, textish, hasToolbar: !!document.getElementById('ope-editbar') };
}

$('suggest').addEventListener('click', async () => {
  const tab = await activeTab();
  if (!tab || !tab.id) return state('no active tab', 'bad');
  try {
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: discoverInPage });
    const d = res.result;
    if (!d) return state('could not read the page', 'bad');
    const drags = d.repeated.slice(0, 4).map((r) => r.sel);
    if (!drags.length) {
      state('no repeated blocks found — type selectors by hand', 'bad');
    } else {
      if (!$('drag').value) $('drag').value = drags.join(', ');
      const edits = d.heads.concat(d.textish.slice(0, 3));
      if (!$('edit').value) $('edit').value = [...new Set(edits)].join(', ');
      state('proposed ' + drags.length + ' block selector(s) — edit them if wrong', 'ok');
    }
  } catch (e) {
    state(/cannot access|chrome:\/\//i.test(e.message)
      ? 'this page blocks extensions (chrome://, Web Store)' : 'error: ' + e.message, 'bad');
  }
});

$('inject').addEventListener('click', async () => {
  const tab = await activeTab();
  if (!tab || !tab.id) return state('no active tab', 'bad');
  const draggable = $('drag').value.split(',').map((s) => s.trim()).filter(Boolean);
  const editable = $('edit').value.split(',').map((s) => s.trim()).filter(Boolean);
  if (!draggable.length && !editable.length) return state('pick selectors first (🔍 Suggest)', 'bad');

  try {
    // is the editor already on this page? two engines = two toolbars.
    const [has] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => !!document.getElementById('ope-editbar'),
    });
    if (has.result) return state('editor is already on this page', 'bad');

    await chrome.scripting.insertCSS({ target: { tabId: tab.id }, files: [] }).catch(() => {});
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: (cfg) => { window.OPE_CONFIG = cfg; },
      args: [{
        page: (location.pathname.split('/').pop() || 'index.html'),
        draggable, editable,
        units: 'px',
        startIn: 'edit',
        downloadOnSaveFail: true,   // there is no server behind an extension click
      }],
    });
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['ope.js'] });
    state('editor injected — toolbar is in the page', 'ok');
    setTimeout(() => window.close(), 900);
  } catch (e) {
    const fileHint = /cannot access|file:\/\//i.test(e.message + tab.url);
    state(fileHint ? 'file:// is blocked — enable “Allow access to file URLs” for this extension'
                   : 'error: ' + e.message, 'bad');
  }
});

$('remove').addEventListener('click', async () => {
  const tab = await activeTab();
  if (!tab || !tab.id) return state('no active tab', 'bad');
  try {
    const [res] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const gone = [];
        ['#ope-editbar', '#ope-view-toggle', 'style#ope-v2-style', 'style#ope-extras-style']
          .forEach((s) => document.querySelectorAll(s).forEach((n) => { n.remove(); gone.push(s); }));
        document.body.classList.remove('ope-view', 'ope-dragging', 'ope-texting', 'ope-deleting', 'ope-drawing');
        document.querySelectorAll('[contenteditable][data-ope-ce]').forEach((n) => {
          n.removeAttribute('contenteditable'); n.removeAttribute('data-ope-ce');
        });
        return gone.length;
      },
    });
    state(res.result ? 'editor removed (reload the tab to be certain)' : 'no editor on this page', res.result ? 'ok' : 'bad');
  } catch (e) {
    state('error: ' + e.message, 'bad');
  }
});
