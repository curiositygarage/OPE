#!/usr/bin/env python3
"""Give ANY html page the On-Page Editor — one command, no page rewrite.

    python3 inject_ope.py page.html                          # sensible defaults
    python3 inject_ope.py page.html --discover                # PROPOSE selectors, change nothing
    python3 inject_ope.py page.html --draggable '.card' --editable 'h1,h2,.body'
    python3 inject_ope.py form.html --units mm --mm-anchor '#sheet' --mm-width 148 --start edit
    python3 inject_ope.py page.html --remove                  # take the editor back out

Contract (Yun's, measured on 22 live pages): config is explicit, read at init from
window.OPE_CONFIG. Nothing is auto-bound, because a "block" is page-semantic, not
DOM-semantic — a heuristic that finds resume sections splits paragraphs on an
infographic and glues two cards together, silently. --discover only *proposes*.

What it changes in the file: one `<!-- ope-ver: N -->` marker and one script block
just before </body>. It keeps a .bak of the page the first time, and is idempotent:
re-running replaces the injected block instead of stacking a second one.
"""
import argparse
import json
import os
import re
import shutil
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = os.path.join(HERE, 'ope.js')
BEGIN = '<!-- ===== OPE (On-Page Editor) — injected by inject_ope.py ===== -->'
END = '<!-- ===== /OPE ===== -->'
MARK_RE = re.compile(r'<!--\s*ope-ver:\s*(\d+)\s*-->')


def die(msg):
    print('inject_ope: ' + msg, file=sys.stderr)
    sys.exit(2)


def marker(html):
    m = MARK_RE.search(html)
    return int(m.group(1)) if m else None


def strip_existing(html):
    """Remove a previous injection so re-runs update rather than stack."""
    pattern = re.compile(re.escape(BEGIN) + r'.*?' + re.escape(END) + r'\s*', re.S)
    return pattern.sub('', html)


def discover(html):
    """Propose draggable/editable selectors from the page's own structure.

    Deliberately dumb and transparent: it reports, it does not bind. The author
    pastes what is right."""
    from html.parser import HTMLParser

    class P(HTMLParser):
        def __init__(self):
            super().__init__()
            self.stack = []
            self.tags = {}
            self.classes = {}
            self.ids = []
            self.texts = []

        def handle_starttag(self, tag, attrs):
            a = dict(attrs)
            self.tags[tag] = self.tags.get(tag, 0) + 1
            for c in (a.get('class') or '').split():
                self.classes[c] = self.classes.get(c, 0) + 1
            if a.get('id'):
                self.ids.append((tag, a['id']))

        def handle_data(self, data):
            t = ' '.join(data.split())
            if t:
                self.texts.append(t)

    p = P()
    p.feed(html)
    print('--- proposed DRAGGABLE selectors (repeated, block-shaped classes) ---')
    for cls, n in sorted(p.classes.items(), key=lambda kv: -kv[1])[:14]:
        if n >= 2:
            print('   .%-28s x%d' % (cls, n))
    print('--- proposed EDITABLE selectors (headings + text-bearing classes) ---')
    for t in ('h1', 'h2', 'h3', 'p'):
        if p.tags.get(t):
            print('   %-29s x%d' % (t, p.tags[t]))
    for cls, n in sorted(p.classes.items(), key=lambda kv: -kv[1])[:14]:
        if n >= 2 and re.search(r'title|head|text|body|copy|label|name|desc|ctx|entity', cls, re.I):
            print('   .%-28s x%d   (text-ish name)' % (cls, n))
    print('--- ids in the page (useful as an mm anchor) ---')
    for tag, i in p.ids[:12]:
        print('   #%s  <%s>' % (i, tag))
    print('\nNothing was changed. Re-run with --draggable/--editable once you have picked.')


def build_block(cfg, engine_src, config_inline=True):
    cfg_js = json.dumps(cfg, ensure_ascii=False, indent=2)
    head = ''
    if config_inline:
        head = ('<script id="ope-config">\n'
                '/* OPE config — read by ope.js at init. Edit freely; it is plain data. */\n'
                'window.OPE_CONFIG = ' + cfg_js + ';\n'
                '</script>\n')
    return (BEGIN + '\n' + head +
            '<script src="' + engine_src + '" id="ope-engine"></script>\n' + END + '\n')


def main():
    ap = argparse.ArgumentParser(description='Inject the On-Page Editor into any HTML page.')
    ap.add_argument('page')
    ap.add_argument('--page-name', dest='pagename', help='filename the /save endpoint writes (default: basename)')
    ap.add_argument('--draggable', default='', help="comma list, e.g. '.card,.panel'")
    ap.add_argument('--editable', default='', help="comma list, e.g. 'h1,h2,.body'")
    ap.add_argument('--svg', action='store_true', help='also drag SVG milestone groups ([data-mi])')
    ap.add_argument('--units', choices=['px', 'mm'], default='px',
                    help='mm = write positions in millimetres (print-exact forms)')
    ap.add_argument('--mm-anchor', default='', help='selector of the box that is --mm-width wide')
    ap.add_argument('--mm-width', type=float, default=0.0, help='its true width in mm, e.g. 148')
    ap.add_argument('--start', choices=['view', 'edit'], default='view',
                    help='which mode the page opens in (default view = presentation-clean)')
    ap.add_argument('--rule-color', default='', help='CSS colour for rules drawn with the tool')
    ap.add_argument('--discover', action='store_true', help='propose selectors and exit, changing nothing')
    ap.add_argument('--remove', action='store_true', help='remove a previous injection')
    ap.add_argument('--engine', default='ope.js', help='path written into the script src (default ope.js)')
    ap.add_argument('--no-copy', action='store_true', help='do not copy ope.js next to the page')
    ap.add_argument('--force', action='store_true',
                    help='page already loads ope.js — replace that engine tag instead of refusing')
    a = ap.parse_args()

    path = os.path.abspath(a.page)
    if not os.path.exists(path):
        die('no such file: ' + path)
    html = open(path, encoding='utf-8').read()

    if a.discover:
        discover(html)
        return 0

    if a.remove:
        out = strip_existing(html)
        if out == html:
            print('nothing to remove — no OPE block in this file')
            return 0
        shutil.copy(path, path + '.bak')
        open(path, 'w', encoding='utf-8').write(out)
        print('removed the OPE block from %s (.bak kept)' % os.path.basename(path))
        return 0

    if not a.draggable and not a.editable:
        die('--draggable and/or --editable is required (run --discover first to see what the page offers)')

    cfg = {'page': a.pagename or os.path.basename(path)}
    if a.draggable:
        cfg['draggable'] = [s.strip() for s in a.draggable.split(',') if s.strip()]
    if a.editable:
        cfg['editable'] = [s.strip() for s in a.editable.split(',') if s.strip()]
    if a.svg:
        cfg['svg'] = True
    if a.units == 'mm':
        cfg['units'] = 'mm'
        if not a.mm_anchor or not a.mm_width:
            die('--units mm needs --mm-anchor <selector> and --mm-width <mm>')
        cfg['mmAnchor'] = a.mm_anchor
        cfg['mmWidth'] = a.mm_width
    if a.start == 'edit':
        cfg['startIn'] = 'edit'
    if a.rule_color:
        cfg['ruleColor'] = a.rule_color

    # engine next to the page so it works over file:// too
    if not a.no_copy:
        dst = os.path.join(os.path.dirname(path), os.path.basename(a.engine))
        if os.path.abspath(dst) != os.path.abspath(ENGINE):
            if not os.path.exists(ENGINE):
                die('engine not found: ' + ENGINE)
            shutil.copy(ENGINE, dst)

    base = strip_existing(html)
    # A page that ALREADY loads an engine gets two toolbars and two sets of handlers
    # if we add another one (measured on Yun's demo.html: 2x #ope-editbar). Refuse
    # unless --force, in which case the old tag is replaced by ours.
    old_engine = re.search(r'<script[^>]+src=["\'][^"\']*ope\.js[^"\']*["\'][^>]*>\s*</script>', base, re.I)
    if old_engine:
        if not a.force:
            die('this page already loads ope.js at '
                + old_engine.group(0)[:80] + '\n'
                '  Re-run with --force to replace that tag (keeps one engine), or remove it by hand.')
        base = base.replace(old_engine.group(0), '')

    ver = marker(base)
    new_ver = (ver or 0) + 1
    if ver is None:
        base = base.replace('<head>', '<head>\n<!-- ope-ver: %d -->' % new_ver, 1)
    else:
        base = MARK_RE.sub('<!-- ope-ver: %d -->' % new_ver, base, count=1)

    # A page that already declares window.OPE_CONFIG (Yun's demo, or an earlier
    # hand-wiring) gets ITS config updated in place — adding a second config block
    # leaves two sources of truth and the last one silently wins.
    cfg_re = re.compile(r'window\.OPE_CONFIG\s*=\s*\{[\s\S]*?\};')
    cfg_js = json.dumps(cfg, ensure_ascii=False, indent=2)
    if cfg_re.search(base):
        base = cfg_re.sub(lambda m: 'window.OPE_CONFIG = ' + cfg_js + ';', base, count=1)
        block = build_block(cfg, a.engine, config_inline=False)
        print('note: updated the page\'s existing OPE_CONFIG instead of adding a second one')
    else:
        block = build_block(cfg, a.engine)
    if '</body>' not in base:
        die('no </body> in the page — cannot inject')
    out = base.replace('</body>', block + '</body>', 1)

    shutil.copy(path, path + '.bak')
    open(path, 'w', encoding='utf-8').write(out)
    print('injected into %s  (v%d, .bak kept)' % (os.path.basename(path), new_ver))
    print('   draggable: %s' % (cfg.get('draggable') or '-'))
    print('   editable : %s' % (cfg.get('editable') or '-'))
    if cfg.get('units') == 'mm':
        print('   units    : mm against %s (%s mm wide)' % (cfg['mmAnchor'], cfg['mmWidth']))
    print('   serve it : python3 serve.py 8892   →  http://localhost:8892/%s' % cfg['page'])
    return 0


if __name__ == '__main__':
    sys.exit(main())
