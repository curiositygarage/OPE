# OPE Chrome extension + bookmarklet

Load once: `chrome://extensions` → Developer mode → **Load unpacked** → pick this folder.
For `file://` pages also tick **Allow access to file URLs** on the card.

- `popup.html` / `popup.js` — 🔍 Suggest reads the page and *proposes* selectors (binds nothing),
  Inject sets `OPE_CONFIG` and loads `ope.js` via `chrome.scripting`, Remove cleans up.
- `bookmarklet.txt` — the entire engine inline; paste it as a bookmark URL. Works on any page,
  install-free, no server (`downloadOnSaveFail` hands back the edited file).

Chrome 137+ ignores `--load-extension` from the command line in automation builds (measured on 155:
the extension never registers). Load it interactively.
