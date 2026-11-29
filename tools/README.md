# tools/inject_ope.py

Attach OPE to an existing page without hand-editing markup.

```bash
python3 tools/inject_ope.py page.html --discover                       # proposes selectors, changes nothing
python3 tools/inject_ope.py page.html --draggable '.card,.panel' --editable 'h1,h2,p'
python3 tools/inject_ope.py form.html --units mm --mm-anchor '#sheet' --mm-width 148 --start edit
python3 tools/inject_ope.py page.html --remove                         # take it back out
```

Keeps a `.bak`, is idempotent, and refuses to add a second engine unless `--force` (which replaces
the old tag rather than stacking toolbars).
