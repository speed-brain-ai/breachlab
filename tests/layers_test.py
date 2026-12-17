"""UI test for the ArchiMate / C4 layers (src/layers.js, layercanvas.js, layerwin.js), in a real Chromium without Electron.

Covers: notation per project, layer buttons, palette filtered by layer, drag and drop from the palette,
drill-down with Alt+Down and the context menu, auto-linking while drilled down, links to the Azure map,
missing-connection findings (layer rules), undo, C4, and the second window with a simulated IPC bridge.

    python tests/layers_test.py            # CHROME_PATH=/usr/bin/google-chrome to use an installed Chrome
"""
import asyncio
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = (ROOT / 'src' / 'index.html').as_uri()
WIN2 = (ROOT / 'src' / 'layerwin.html').as_uri()
SHOTS = Path(os.environ.get('SHOTS', '')) if os.environ.get('SHOTS') else None
fails = []


def check(name, ok, extra=''):
    print(('OK   ' if ok else 'FAIL ') + name + (f'  [{extra}]' if extra != '' else ''), flush=True)
    if not ok:
        fails.append(name)


async def ready(pg):
    for _ in range(120):
        if await pg.evaluate('window.__sbReady === true'):
            await pg.wait_for_timeout(500)
            return True
        await pg.wait_for_timeout(250)
    return False

# window.host.lxwin for the browser: messages go through Python to the other page
BRIDGE_MAIN = """
(() => {
  const fake = { open: async () => { await window.__toPy({ t: '__open' }); return true; }, close: async () => true, isOpen: async () => false,
    send: msg => window.__toSecond(JSON.stringify(msg)), onMessage: fn => { window.__lxOn = fn; } };
  let h;
  Object.defineProperty(window, 'host', { configurable: true, get() { return h; }, set(v) { h = v; if (h && !h.lxwin) h.lxwin = fake; } });
  window.__lxRecv = s => window.__lxOn && window.__lxOn(JSON.parse(s));
})();
"""
BRIDGE_SECOND = """
(() => {
  window.host = { isElectron: true, lxwin: { open: async () => true, close: async () => true, isOpen: async () => true,
    send: msg => window.__toMain(JSON.stringify(msg)), onMessage: fn => { window.__lxOn = fn; } } };
  window.__lxRecv = s => window.__lxOn && window.__lxOn(JSON.parse(s));
})();
"""


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get('CHROME_PATH') or None, args=['--allow-file-access-from-files'])
        ctx = await browser.new_context(viewport={'width': 1600, 'height': 960})
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
        pg.on('console', lambda m: errs.append(f'console: {m.text}') if m.type == 'error' else None)
        await pg.add_init_script("if (!sessionStorage.getItem('t')) { sessionStorage.setItem('t', '1'); const a = {theme: 'dark', lang: 'en', font: 'plex', heading: 'serif'}; localStorage.setItem('sbsim.appearance', JSON.stringify(a)); }")
        pages = {'second': None}

        async def to_second(s):
            if pages['second']:
                await pages['second'].evaluate('s => window.__lxRecv(s)', s)

        async def to_py(msg):
            return True
        await pg.expose_function('__toSecond', to_second)
        await pg.expose_function('__toPy', to_py)
        await pg.add_init_script(BRIDGE_MAIN)
        E = pg.evaluate
        await pg.goto(URL)
        check('app starts', await ready(pg))

        # 1. new project with ArchiMate
        await E("window.SB.core.runAct('new')"); await pg.wait_for_timeout(400)
        check('wizard offers the layer notation', await E("!!document.querySelector('#w-notation') && document.querySelector('#w-notation').value === 'none'"))
        await pg.fill('#w-name', 'Layer test')
        await pg.click('#w-bps .order-card[data-bp="baseline"]')
        await pg.select_option('#w-notation', 'archimate')
        await pg.click('#w-create'); await pg.wait_for_timeout(1500)
        st = await E("({nt: window.SB.core.S.project.notation, btns: [...document.querySelectorAll('#levelSeg button')].map(b => b.dataset.level), nodes: window.SB.core.S.model.nodes.length})")
        check('project has ArchiMate and the layer buttons', st['nt'] == 'archimate' and st['btns'] == ['architecture', 'lx:am-strategy', 'lx:am-business', 'lx:am-application', 'logical', 'technical'] and st['nodes'] > 10, st)

        # 2. business layer: palette shows only business elements
        await pg.click('#levelSeg [data-level="lx:am-business"]'); await pg.wait_for_timeout(500)
        v = await E("({level: window.SB.core.S.level, view: !document.querySelector('#lxView').classList.contains('hidden'), canvas: document.querySelector('#canvas').classList.contains('hidden'), pal: [...document.querySelectorAll('#lxPalette [data-drag]')].map(x => x.dataset.drag), azPal: document.querySelector('#paletteList').offsetParent === null})")
        check('business layer shows its own canvas', v['level'] == 'lx:am-business' and v['view'] and v['canvas'], v)
        check('palette is filtered to business elements', len(v['pal']) == 13 and all(d.startswith('lx:am-b') or d in ('lx:am-contract', 'lx:am-representation', 'lx:am-product') for d in v['pal']) and v['azPal'], v['pal'])
        await pg.fill('#paletteSearch', 'process'); await pg.wait_for_timeout(200)
        check('palette search filters inside the layer', await E("[...document.querySelectorAll('#lxPalette [data-drag]')].map(x => x.dataset.drag).join()") == 'lx:am-bprocess')
        await pg.fill('#paletteSearch', '')
        await pg.wait_for_timeout(200)

        # 3. drag and drop from the palette
        await pg.drag_and_drop('#lxPalette [data-drag="lx:am-bprocess"]', '#lxView .lx-svg', target_position={'x': 500, 'y': 350})
        await pg.wait_for_timeout(400)
        await pg.drag_and_drop('#lxPalette [data-drag="lx:am-bactor"]', '#lxView .lx-svg', target_position={'x': 200, 'y': 350})
        await pg.wait_for_timeout(400)
        els = await E("window.SB.core.S.model.lx.nodes.map(n => n.layer + ':' + n.type)")
        check('drag and drop adds business elements', els == ['am-business:am-bprocess', 'am-business:am-bactor'], els)
        rej = await E("window.SB.layers.canvas.addElement('am-acomponent', 0, 0)")
        check('an application element cannot be added to the business layer', rej is None and len(await E("window.SB.core.S.model.lx.nodes")) == 2)
        # rename through the inspector
        pid = await E("window.SB.core.S.model.lx.nodes[0].id")
        await E(f"window.SB.layers.canvas.select({{kind: 'el', id: '{pid}'}})"); await pg.wait_for_timeout(200)
        await pg.fill('#lxi-name', 'Handle claim'); await pg.press('#lxi-name', 'Tab'); await pg.wait_for_timeout(200)
        check('rename in the inspector', await E(f"window.SB.notation.elById(window.SB.core.S.model, '{pid}').name") == 'Handle claim')
        # connect actor -> process with a real mouse drag from the port
        aid = await E("window.SB.core.S.model.lx.nodes[1].id")
        port = await E(f"(() => {{ const g = document.querySelector('#lxView [data-id=\"{aid}\"]'); g.classList.add('sel'); const r = g.querySelector('[data-port=r]').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }})()")
        tgt = await E(f"(() => {{ const r = document.querySelector('#lxView [data-id=\"{pid}\"] .lx-selbox').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }})()")
        await pg.mouse.move(port[0], port[1]); await pg.mouse.down(); await pg.mouse.move(tgt[0], tgt[1], steps=6); await pg.mouse.up(); await pg.wait_for_timeout(300)
        rel = await E("window.SB.core.S.model.lx.edges.map(e => e.kind)")
        check('dragging from the port draws a relationship', rel == ['assignment'], rel)
        # move an element with the mouse
        before = await E(f"(() => {{ const n = window.SB.notation.elById(window.SB.core.S.model, '{pid}'); return [n.x, n.y]; }})()")
        await pg.mouse.move(tgt[0] - 30, tgt[1] + 10); await pg.mouse.down(); await pg.mouse.move(tgt[0] + 90, tgt[1] + 70, steps=5); await pg.mouse.up(); await pg.wait_for_timeout(300)
        after = await E(f"(() => {{ const n = window.SB.notation.elById(window.SB.core.S.model, '{pid}'); return [n.x, n.y]; }})()")
        check('elements move with the mouse', after != before, [before, after])
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)
        check('Ctrl+Z undoes the move', await E(f"(() => {{ const n = window.SB.notation.elById(window.SB.core.S.model, '{pid}'); return [n.x, n.y]; }})()") == before)

        # 4. Alt+Down with the process selected drills into the application layer
        await E(f"window.SB.layers.canvas.select({{kind: 'el', id: '{pid}'}})")
        await pg.mouse.click(5, 500)  # focus the page without hitting the canvas
        await E(f"window.SB.layers.canvas.select({{kind: 'el', id: '{pid}'}})")
        await pg.keyboard.press('Alt+ArrowDown'); await pg.wait_for_timeout(600)
        d = await E("({level: window.SB.core.S.level, focus: window.SB.layers.canvas.focus && window.SB.layers.canvas.focus.from, pal: document.querySelectorAll('#lxPalette [data-drag]').length})")
        check('Alt+Down drills from the process into the application layer', d['level'] == 'lx:am-application' and d['focus'] == pid and d['pal'] == 9, d)
        cid = await E("window.SB.layers.canvas.addElement('am-acomponent', 300, 200)")
        await pg.wait_for_timeout(200)
        lk = await E(f"window.SB.core.S.model.lx.links.filter(l => l.from === '{pid}' && l.to === '{cid}').map(l => l.kind)")
        check('an element added while drilled down is linked to the element above', lk == ['serving'], lk)
        f = await E(f"window.SB.notation.analyze(window.SB.core.S.model, 'archimate').filter(x => x.elements.includes('{cid}')).map(x => x.rule)")
        check('layer check: the component runs on nothing', 'LX_NO_DOWN' in f, f)

        # 5. link the component to an Azure resource in the inspector
        await E(f"window.SB.layers.canvas.select({{kind: 'el', id: '{cid}'}})"); await pg.wait_for_timeout(200)
        az = await E("(() => { const s = document.querySelector('#tab-props [data-addlink=\"logical\"]'); const o = [...s.options].find(o => / · appservice$/.test(o.textContent)) || s.options[1]; return o.value; })()")
        await pg.select_option('#tab-props [data-addlink="logical"]', az); await pg.wait_for_timeout(300)
        f = await E(f"window.SB.notation.analyze(window.SB.core.S.model, 'archimate').filter(x => x.elements.includes('{cid}')).map(x => x.rule)")
        check('linking to Azure clears the finding', 'LX_NO_DOWN' not in f and await E(f"window.SB.core.S.model.lx.links.some(l => l.from === '{cid}' && l.to === '{az}')"), f)

        # 6. right-click: drill down to the Azure map; Alt+Up from the Azure node drills back
        box = await E(f"(() => {{ const r = document.querySelector('#lxView [data-id=\"{cid}\"] .lx-selbox').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }})()")
        await pg.mouse.click(box[0], box[1], button='right'); await pg.wait_for_timeout(200)
        items = await E("[...document.querySelectorAll('#ctxMenu button span:first-child')].map(s => s.textContent)")
        check('context menu offers drill down and drill up', any('Drill down' in i and 'Technology' in i for i in items) and any('Drill up' in i and 'Business' in i for i in items), items)
        await E("[...document.querySelectorAll('#ctxMenu button')].find(b => b.textContent.includes('Drill down')).click()"); await pg.wait_for_timeout(700)
        check('drill down lands on the Azure map', await E("window.SB.core.S.level") == 'logical')
        await E(f"window.SB.core.select({{type: 'node', id: '{az}'}})")
        await pg.keyboard.press('Alt+ArrowUp'); await pg.wait_for_timeout(700)
        u = await E("({level: window.SB.core.S.level, ids: window.SB.layers.canvas.focus ? [...window.SB.layers.canvas.focus.ids] : []})")
        check('Alt+Up from an Azure node shows the elements running on it', u['level'] == 'lx:am-application' and cid in u['ids'], u)
        await pg.keyboard.press('Escape')
        await pg.keyboard.press('Alt+ArrowUp'); await pg.wait_for_timeout(500)
        check('Alt+Up without selection moves one layer up', await E("window.SB.core.S.level") == 'lx:am-business')

        # 7. two components that talk, on Azure nodes without a network path -> high finding
        await E("""(() => { const m = window.SB.core.S.model, N = window.SB.notation; window.SB.core.commit(); const lx = N.ensure(m);
          const a = m.nodes.find(n => n.kind === 'appservice') || m.nodes[0];
          const lone = { id: 'lonely-vm', kind: 'vm', label: 'Lonely VM', x: 4000, y: 4000, props: {} }; m.nodes.push(lone);
          lx.nodes.push({ id: 'cA', layer: 'am-application', type: 'am-acomponent', name: 'Portal', x: 900, y: 200 }, { id: 'cB', layer: 'am-application', type: 'am-acomponent', name: 'Batch', x: 1200, y: 200 });
          lx.edges.push({ id: 'fl1', from: 'cA', to: 'cB', kind: 'flow' });
          lx.links.push({ id: 'k1', from: 'cA', to: a.id, kind: 'realization' }, { id: 'k2', from: 'cB', to: 'lonely-vm', kind: 'realization' });
          window.SB.core.afterModelChange(true); })()""")
        f = await E("window.SB.layers.findings().filter(x => x.rule === 'LX_NO_NETWORK_PATH').map(x => x.severity + ' ' + x.title)")
        check('layer check: talking components need a network path on Azure', len(f) == 1 and f[0].startswith('high'), f)
        await E("window.SB.core.showTab('findings')"); await pg.wait_for_timeout(200)
        check('Findings tab lists the missing connections', await E("document.querySelectorAll('#tab-findings [data-lxf]').length") >= 1)
        if SHOTS:
            await pg.click('#levelSeg [data-level="lx:am-application"]'); await pg.wait_for_timeout(500)
            await E("window.SB.layers.canvas.select({kind: 'el', id: 'cA'})"); await pg.wait_for_timeout(300)
            await pg.screenshot(path=str(SHOTS / 'archimate-application.png'))
            await E("window.SB.levels.setMap(true)"); await pg.wait_for_timeout(300)
            await pg.screenshot(path=str(SHOTS / 'archimate-levelmap.png'))
            await E("window.SB.levels.setMap(false)")

        # 8. second window: state, edit, selection hint
        pg2 = await ctx.new_page()
        pg2.on('pageerror', lambda e: errs.append(f'win2 pageerror: {e}'))
        pg2.on('console', lambda m: errs.append(f'win2 console: {m.text}') if m.type == 'error' else None)

        async def to_main(s):
            await pg.evaluate('s => window.__lxRecv(s)', s)
        await pg2.expose_function('__toMain', to_main)
        await pg2.add_init_script(BRIDGE_SECOND)
        pages['second'] = pg2
        await pg2.goto(WIN2); await pg2.wait_for_timeout(1200)
        main_level = await E("window.SB.core.S.level")
        w2 = await pg2.evaluate("({seg: [...document.querySelectorAll('#lxwSeg button[data-l]')].map(b => b.dataset.l), on: document.querySelector('#lxwSeg .on')?.dataset.l})")
        w2['want'] = {'lx:am-strategy': 'am-business', 'lx:am-business': 'am-application', 'lx:am-application': 'logical'}.get(main_level, 'logical')
        check('second window gets the layers and shows the layer below the main window', w2['seg'] == ['am-strategy', 'am-business', 'am-application', 'logical'] and w2['on'] == w2['want'], w2)
        await pg2.evaluate("window.SB.notation && document.querySelector('#lxwSeg [data-l=\"am-business\"]').click()"); await pg2.wait_for_timeout(300)
        await pg2.evaluate("document.querySelector('#lxwPalette [data-drag=\"lx:am-bservice\"]').click()"); await pg2.wait_for_timeout(600)
        check('an element added in the second window reaches the main window', await E("window.SB.core.S.model.lx.nodes.some(n => n.type === 'am-bservice')"))
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(500)
        check('undo in the main window reverts it in both windows', not await E("window.SB.core.S.model.lx.nodes.some(n => n.type === 'am-bservice')") and await pg2.evaluate("document.querySelectorAll('#lxwView .lx-node').length") == 2)
        await pg2.evaluate(f"document.querySelector('#lxwSeg [data-l=\"am-application\"]').click()"); await pg2.wait_for_timeout(300)
        await E(f"window.SB.levels.go('lx:am-business').then(() => window.SB.layers.canvas.select({{kind: 'el', id: '{pid}'}}))"); await pg.wait_for_timeout(500)
        check('selecting in the main window highlights the linked element in the second window', await pg2.evaluate(f"document.querySelector('#lxwView [data-id=\"{cid}\"]').classList.contains('hint')"))
        await pg2.evaluate("document.querySelector('#lxwSeg [data-l=\"logical\"]').click()"); await pg2.wait_for_timeout(500)
        check('the Azure map is shown read-only in the second window', await pg2.evaluate("document.querySelectorAll('#lxwView .lx-az-node').length") > 10 and await pg2.evaluate("document.querySelectorAll('#lxwPalette [data-drag]').length") == 0)
        if SHOTS:
            await pg2.evaluate("document.querySelector('#lxwSeg [data-l=\"am-application\"]').click()"); await pg2.wait_for_timeout(400)
            await pg2.screenshot(path=str(SHOTS / 'second-window.png'))

        # 9. C4
        await E("window.SB.layers.setNotation('c4')"); await pg.wait_for_timeout(500)
        st = await E("({level: window.SB.core.S.level, btns: [...document.querySelectorAll('#levelSeg button')].map(b => b.dataset.level)})")
        check('switching to C4 changes the layers', st['btns'] == ['architecture', 'lx:c4-context', 'lx:c4-container', 'lx:c4-component', 'lx:c4-code', 'logical', 'technical'] and st['level'] == 'logical', st)
        await pg.click('#levelSeg [data-level="lx:c4-context"]'); await pg.wait_for_timeout(400)
        sid = await E("window.SB.layers.canvas.addElement('c4-system', 200, 200)")
        per = await E("window.SB.layers.canvas.addElement('c4-person', -200, 200)")
        await E(f"window.SB.layers.canvas.connect('{per}', '{sid}')")
        await E(f"window.SB.layers.canvas.select({{kind: 'el', id: '{sid}'}})")
        await pg.keyboard.press('Alt+ArrowDown'); await pg.wait_for_timeout(500)
        api = await E("window.SB.layers.canvas.addElement('c4-api', 0, 0)")
        db = await E("window.SB.layers.canvas.addElement('c4-database', 300, 0)")
        await E(f"window.SB.layers.canvas.connect('{api}', '{db}')")
        c4 = await E(f"({{level: window.SB.core.S.level, parents: window.SB.core.S.model.lx.links.filter(l => l.from === '{sid}').length, kind: window.SB.core.S.model.lx.edges.find(e => e.from === '{api}').kind, rules: window.SB.layers.findings().map(f => f.rule)}})")
        check('C4: drill into a system, its containers belong to it', c4['level'] == 'lx:c4-container' and c4['parents'] == 2 and c4['kind'] == 'reads' and 'LX_NOT_DEPLOYED' in c4['rules'], c4)
        old = await E("window.SB.core.S.model.lx.nodes.filter(n => n.layer.startsWith('am-')).length")
        check('ArchiMate elements stay in the model after switching to C4', old >= 4, old)
        if SHOTS:
            await E(f"window.SB.layers.canvas.setFocus(null)"); await pg.wait_for_timeout(200)
            await pg.screenshot(path=str(SHOTS / 'c4-container.png'))

        # 10. German
        await E("localStorage.setItem('sbsim.appearance', JSON.stringify({theme: 'dark', lang: 'de', font: 'plex', heading: 'serif'}))")
        await pg2.close(); pages['second'] = None
        await pg.wait_for_timeout(1200)   # autosave
        await pg.reload(); await ready(pg)
        await pg.wait_for_timeout(600)
        if not await E("String(window.SB.core.S.level).startsWith('lx:')"):
            await E("window.SB.levels.go('lx:c4-container')"); await pg.wait_for_timeout(500)
        check('layers are saved with the project', await E("window.SB.core.S.model.lx.nodes.filter(n => n.layer === 'c4-container').length") == 2)
        de = await E("({ph: document.querySelector('#paletteSearch').placeholder, grp: document.querySelector('#lxPalette .cat-head')?.textContent})")
        check('German UI in the layer view', 'Elemente' in de['ph'] or 'suchen' in de['ph'].lower(), de)
        if SHOTS:
            await pg.screenshot(path=str(SHOTS / 'c4-de.png'))

        # 11. layer demos from the Templates menu
        for nt, first, rules in [('archimate', 'lx:am-strategy', {'LX_NO_NETWORK_PATH', 'LX_NO_DOWN'}), ('c4', 'lx:c4-context', {'LX_NOT_DEPLOYED', 'LX_MISSING_UP_REL', 'LX_NO_REPO'})]:
            await pg.click('#tplBtn'); await pg.wait_for_timeout(300)
            await pg.click(f'#menu-tpl [data-tpl="layers-{nt}"]'); await pg.wait_for_timeout(500)
            check(f'layer demo {nt}: the wizard preselects the notation', await E("document.querySelector('#w-notation').value") == nt)
            await pg.click('#w-create'); await pg.wait_for_timeout(1800)
            d = await E("({level: window.SB.core.S.level, nt: window.SB.core.S.project.notation, rules: window.SB.layers.findings().map(f => f.rule), per: window.SB.layers.levels().map(l => window.SB.core.S.model.lx.nodes.filter(n => 'lx:' + n.layer === l).length)})")
            check(f'layer demo {nt}: opens on the top layer, every layer filled, the planted gaps found', d['level'] == first and d['nt'] == nt and all(c >= 6 for c in d['per']) and set(d['rules']) == rules, d)

        # 12. same editing as on the map: selection frame, group move, Ctrl+A, Delete
        await E("window.SB.levels.go('lx:c4-container')"); await pg.wait_for_timeout(500)
        await E("window.SB.layers.canvas.setFocus(null); window.SB.layers.canvas.fit()"); await pg.wait_for_timeout(300)
        r = await E("(() => { const r = document.querySelector('#lxView .lx-svg').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })()")
        await pg.mouse.move(r[0] + 5, r[1] + 60); await pg.mouse.down(); await pg.mouse.move(r[0] + r[2] - 5, r[1] + r[3] - 70, steps=8); await pg.mouse.up(); await pg.wait_for_timeout(300)
        n = await E("window.SB.layers.canvas.multi ? window.SB.layers.canvas.multi.size : 0")
        check('a selection frame selects several elements', n >= 6, n)
        ids = await E("[...window.SB.layers.canvas.multi]")
        before = await E(f"{json.dumps(ids)}.map(id => window.SB.notation.elById(window.SB.core.S.model, id).x)")
        await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(200)
        after = await E(f"{json.dumps(ids)}.map(id => window.SB.notation.elById(window.SB.core.S.model, id).x)")
        check('arrow keys move the whole group', all(b2 - b1 == 10 for b1, b2 in zip(before, after)), [before[:3], after[:3]])
        await pg.keyboard.press('Control+a'); await pg.wait_for_timeout(200)
        total = await E("window.SB.notation.elementsOf(window.SB.core.S.model, 'c4-container').length")
        check('Ctrl+A selects the whole layer', await E("window.SB.layers.canvas.multi.size") == total)
        await pg.keyboard.press('Delete'); await pg.wait_for_timeout(300)
        check('Delete removes the group', await E("window.SB.notation.elementsOf(window.SB.core.S.model, 'c4-container').length") == 0)
        await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)
        check('one Ctrl+Z brings the group back', await E("window.SB.notation.elementsOf(window.SB.core.S.model, 'c4-container').length") == total)

        # 13. 3D view and the simulations through the layers
        await pg.keyboard.press('3'); await pg.wait_for_timeout(700)
        check('3 opens the 3D view', await E("window.SB.layers.is3d() && Object.keys(window.SB.layers.view3d.nodes).length > 50"))
        leg = await E("[...document.querySelectorAll('#lx3dView .l3-legend .l3-line')].map(d => d.textContent.trim())")
        check('legend explains the four line styles', len(leg) == 4 and all(any(ch.isdigit() for ch in l) for l in leg), leg)
        await E("window.SB.layers.view3d.speed = 25"); await pg.click('#lx3dView [data-l3="request"]')
        done = "!document.querySelector('#lx3dView .l3-sum').classList.contains('hidden')"
        nsteps = await E("document.querySelectorAll('#lx3dView .l3-step').length")
        check('the step list shows every step from the start', nsteps > 3 and await E("document.querySelectorAll('#lx3dView .l3-step.pending').length") >= nsteps - 2, nsteps)
        for _ in range(40):
            if await E(done): break
            await pg.wait_for_timeout(250)
        types = await E("[...document.querySelectorAll('#lx3dView .l3-step .l3-type')].map(d => d.textContent.replace(/^\\S+\\s/, ''))")
        summ = await E("document.querySelector('#lx3dView .l3-sum').textContent")
        sw = lambda l, *p: l.startswith(p)
        check('request flow runs down to Azure and back up', any(sw(l, 'Down', 'Nach unten') for l in types) and any(sw(l, 'Network', 'Netzwerk') for l in types) and any(sw(l, 'Answer up', 'Antwort nach oben') for l in types) and sw(summ, 'Done', 'Fertig'), [types, summ])
        check('all steps are marked done', await E("document.querySelectorAll('#lx3dView .l3-step.done').length") == nsteps and (await E("document.querySelector('#lx3dView .l3-prog').textContent")) == f'{nsteps} / {nsteps}')
        check('the request runs one hop at a time', await E("window.SB.layers.view3d.sim && true") and all(len(x) == 1 for x in await E("window.SB.notation.requestTrace(window.SB.core.S.model, 'c4', 'c4-container').steps")))
        await pg.hover('#lx3dView .l3-step[data-i="1"]'); await pg.wait_for_timeout(150)
        check('hovering a step highlights its hop', await E("!!window.SB.layers.view3d.hoverHop"))
        cid = await E("document.querySelector('#lx3dView .l3-step[data-i=\"0\"] .l3-chip[data-id]').dataset.id")
        await pg.click('#lx3dView .l3-step[data-i="0"] .l3-chip[data-id] .l3-cn'); await pg.wait_for_timeout(450)
        check('a click on an element in the list selects it in 3D', await E("window.SB.layers.view3d.sel") == cid, cid)
        await pg.click('#lx3dView [data-l3="reset"]'); await pg.wait_for_timeout(200)
        check('Reset view goes back to the start (no traces, no log)', await E("!window.SB.layers.view3d.sim && document.querySelector('#lx3dView .l3-log').classList.contains('hidden')"))
        # right-click on an element: its properties in the Properties panel, the 3D view stays open
        pos = await E("(() => { const v = window.SB.layers.view3d, r = v.cv.getBoundingClientRect(); const x = v.screen.filter(s => !s.n.az && s.q.x > 40 && s.q.x < r.width - 40 && s.q.y > 80 && s.q.y < r.height - 40).pop(); return [r.left + x.q.x, r.top + x.q.y, x.n.id]; })()")
        await pg.mouse.click(pos[0], pos[1], button='right'); await pg.wait_for_timeout(400)
        pin = await E("(() => { const p = document.querySelector('#tab-props .lx-pinned'); return p ? p.textContent : null; })()")
        check('right-click in 3D shows the properties of the element', pin is not None and await E("window.SB.layers.is3d()") and await E(f"document.querySelector('#tab-props .p-title').textContent === (window.SB.notation.elById(window.SB.core.S.model, {json.dumps(pos[2])}).name)"), [pin, pos[2]])
        await E(f"(() => {{ const i = document.querySelector('#lxi-name'); if (i) {{ i.value = 'Renamed in 3D'; i.dispatchEvent(new Event('change', {{ bubbles: true }})); i.dispatchEvent(new Event('input', {{ bubbles: true }})); }} }})()"); await pg.wait_for_timeout(400)
        check('properties edited from the 3D view change the model and stay open', await E(f"window.SB.notation.elById(window.SB.core.S.model, {json.dumps(pos[2])}).name") == 'Renamed in 3D' and await E("!!document.querySelector('#tab-props .lx-pinned')"))
        await E("document.activeElement && document.activeElement.blur()"); await E("window.SB.core.undo()"); await pg.wait_for_timeout(300)
        azp = await E("(() => { const v = window.SB.layers.view3d, r = v.cv.getBoundingClientRect(); const x = v.screen.filter(s => s.n.az && s.q.x > 40 && s.q.x < r.width - 40 && s.q.y > 80 && s.q.y < r.height - 40).pop(); return [r.left + x.q.x, r.top + x.q.y, x.n.id]; })()")
        await pg.mouse.click(azp[0], azp[1], button='right'); await pg.wait_for_timeout(400)
        check('right-click on an Azure resource shows its Azure properties', await E("window.SB.core.S.sel && window.SB.core.S.sel.id") == azp[2] and not await E("!!document.querySelector('#tab-props .lx-pinned')"), azp)
        await E("window.SB.layers.view3d.select('search')"); await pg.click('#lx3dView [data-l3="breach"]')
        for _ in range(40):
            if await E(done): break
            await pg.wait_for_timeout(250)
        intro = await E("document.querySelector('#lx3dView .l3-intro').textContent")
        types = await E("[...document.querySelectorAll('#lx3dView .l3-step .l3-type')].map(d => d.textContent.replace(/^\\S+\\s/, ''))")
        summ = await E("document.querySelector('#lx3dView .l3-sum').textContent")
        check('breach of a selected resource rises through the layers', sw(intro, 'Breach', 'Einbruch') and any(sw(l, 'Impact', 'Auswirkung') for l in types) and sw(summ, 'Done', 'Fertig'), [intro, types, summ])
        await pg.keyboard.press('Escape'); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        check('Esc closes the 3D view', not await E("window.SB.layers.is3d()"))

        # 14. C4 code level: own palette, repository link opens
        await E("window.SB.levels.go('lx:c4-code')"); await pg.wait_for_timeout(500)
        check('code level has its own palette', len(await E("[...document.querySelectorAll('#lxPalette [data-drag]')].map(x => x.dataset.drag)")) == 7)
        check('the map button reads Deployment in C4', await E("document.querySelector('#levelSeg [data-level=logical]').textContent") in ('Deployment',))
        await E("window.__opened = []; window.host.openExternal = async u => { window.__opened.push(u); }")
        await E("window.SB.layers.canvas.select({kind: 'el', id: 'xc-k-conv'})"); await pg.wait_for_timeout(200)
        await pg.click('#lxi-open'); await pg.wait_for_timeout(200)
        check('the repository link opens', (await E("window.__opened"))[-1:] == ['https://github.com/your-org/ops-assistant/blob/main/backend/app/services/conversation.py'])

        # 15. code level: slim palette and import from a repository (main-process scan mocked with a real codescan result)
        heads = await E("[...document.querySelectorAll('#lxPalette .cat-head')].map(h => [h.textContent.trim(), h.classList.contains('collapsed')])")
        check('code palette: Code group open, Advanced collapsed', heads in ([['Code', False], ['Advanced', True]], [['Code', False], ['Erweitert', True]]), heads)
        fx = tempfile.mkdtemp()
        os.makedirs(os.path.join(fx, 'svc', 'api'))
        open(os.path.join(fx, 'svc', '__init__.py'), 'w').write('')
        open(os.path.join(fx, 'svc', 'models.py'), 'w').write('class Base:\n    pass\nclass Order(Base):\n    """An order."""\n    pass\n')
        open(os.path.join(fx, 'svc', 'api', 'orders.py'), 'w').write('from svc.models import Order\n\ndef list_orders():\n    return []\n')
        scan = subprocess.run(['node', '-e', f"const r=require({json.dumps(str(ROOT / 'codescan.js'))}).scan({json.dumps(fx)},{{langs:['python']}});r.webBase='https://github.com/org/shop';r.branch='main';process.stdout.write(JSON.stringify(r))"], capture_output=True, text=True).stdout
        shutil.rmtree(fx, ignore_errors=True)
        await E("s => { window.__scanOpts = null; window.host.code = { scan: async o => { window.__scanOpts = o; return JSON.parse(s); } }; }", scan)
        await E("window.SB.layers.canvas.select({kind: 'el', id: 'xc-k-conv'})"); await pg.wait_for_timeout(150)
        await E("window.SB.layers.canvas.select(null)"); await pg.wait_for_timeout(200)
        await pg.click('#lxi-import'); await pg.wait_for_timeout(300)
        await pg.check('[name=ci-src][value=git]'); await pg.fill('#ci-url', 'https://github.com/org/shop.git'); await pg.fill('#ci-branch', 'main')
        await pg.click('#ci-go'); await pg.wait_for_timeout(800)
        opts = await E("window.__scanOpts")
        check('import dialog passes source, URL, branch and languages', opts and opts['source'] == 'git' and opts['url'] == 'https://github.com/org/shop.git' and opts['branch'] == 'main' and opts['langs'] == ['python', 'js'], opts)
        imp = await E("window.SB.notation.elementsOf(window.SB.core.S.model, 'c4-code').filter(n => n.src).map(n => [n.src, n.type, n.url])")
        srcs = [x[0] for x in imp]
        check('import creates packages, modules, classes and functions with GitHub line links', 'dir:svc' in srcs and 'svc/models.py#Order' in srcs and 'svc/api/orders.py#list_orders()' in srcs and ['svc/models.py#Order', 'c4-class', 'https://github.com/org/shop/blob/main/svc/models.py#L3'] in imp, imp)
        check('the project remembers the import for Import again', (await E("window.SB.core.S.project.codeImport.url")) == 'https://github.com/org/shop.git' and await E("!!document.querySelector('#lxi-reimport')"))
        n0 = len(srcs)
        await pg.click('#lxi-reimport'); await pg.wait_for_timeout(600)
        check('Import again updates without duplicates', len(await E("window.SB.notation.elementsOf(window.SB.core.S.model, 'c4-code').filter(n => n.src)")) == n0)
        f0 = await E("window.SB.layers.findings().filter(f => f.rule === 'LX_CODE_NO_COMPONENT').map(f => f.elements.length)")
        pid = await E("window.SB.notation.elementsOf(window.SB.core.S.model, 'c4-code').filter(n => n.src === 'dir:svc' || n.src === 'dir:svc/api').map(n => n.id)")
        await E(f"window.SB.layers.canvas.setMulti({json.dumps(pid)})"); await pg.wait_for_timeout(300)
        await pg.select_option('#lxi-massign', 'xc-ctrl'); await pg.wait_for_timeout(300)
        f1 = await E("window.SB.layers.findings().filter(f => f.rule === 'LX_CODE_NO_COMPONENT').map(f => f.elements.length)")
        check('assigning a package to a component clears its code from the finding', f0 and (not f1 or f1[0] <= f0[0] - n0), [f0, f1])
        await E("document.activeElement && document.activeElement.blur()")
        for _ in range(3):
            await pg.keyboard.press('Control+z'); await pg.wait_for_timeout(300)
        check('the import is undone with Ctrl+Z', not await E("window.SB.notation.elementsOf(window.SB.core.S.model, 'c4-code').some(n => n.src)"), await E("({h: window.SB.core.S.history.length, n: window.SB.notation.elementsOf(window.SB.core.S.model, 'c4-code').filter(n => n.src).length, a: document.activeElement.tagName + '#' + document.activeElement.id, modal: !document.querySelector('#modal').classList.contains('hidden')})"))

        # 16. business view: costs, people, benefits, backlog, burn-down (demo data of the layer demo)
        await E("window.SB.layers.close3d && window.SB.layers.close3d()")
        await E("document.activeElement && document.activeElement.blur()")
        await pg.keyboard.press('b'); await pg.wait_for_timeout(500)
        check('B opens the business view', await E("!document.querySelector('#econView').classList.contains('hidden')"))
        kp = await E("document.querySelectorAll('#econView .ec-kpi').length")
        charts = await E("document.querySelectorAll('#econView .ec-chart > svg').length")
        check('report: KPIs, timeline, cumulative result and sweet spot', kp >= 7 and charts == 3 and await E("/Sweet spot|Sweet Spot/.test(document.querySelector('#econView .ec-note').textContent)"), [kp, charts])
        for t in ['costs', 'people', 'benefits', 'backlog', 'burndown', 'assumptions', 'report']:
            await E(f"document.querySelector('#econView [data-tab=\"{t}\"]').click()"); await pg.wait_for_timeout(250)
        check('every tab of the business view renders', not errs, errs[:3])
        await E("document.querySelector('#econView [data-tab=\"costs\"]').click()"); await pg.wait_for_timeout(250)
        check('cost points of the demo are listed', await E("document.querySelectorAll('#econView .ec-row').length") == 11)
        await pg.fill('#econView [data-f="costs|c1|amount"]', '200'); await pg.keyboard.press('Tab'); await pg.wait_for_timeout(300)
        check('editing an amount changes the model and keeps the focus in the next field', await E("window.SB.core.S.model.econ.costs.find(c => c.id === 'c1').amount") == 200 and await E("document.activeElement && document.activeElement.dataset.f") is not None)
        await E("document.activeElement.blur()"); await E("window.SB.core.undo()"); await pg.wait_for_timeout(200)
        check('one undo step per change', await E("window.SB.core.S.model.econ.costs.find(c => c.id === 'c1').amount") == 140)
        # CSV export
        await E("window.__saved = null; window.host.saveFile = async (c, n) => { window.__saved = [c, n]; return 'C:/x/' + n; }")
        await pg.click('#econView [data-act="csv"]'); await pg.wait_for_timeout(300)
        csvrows = await E("(() => { const c = window.__saved; if (!c) return 0; const t = decodeURIComponent(escape(atob(c[0].split(',')[1]))); return t.split('\\r\\n').filter(Boolean).length; })()")
        check('CSV export: header and one row per month', csvrows == 37, csvrows)
        await pg.click('#econView [data-act="close"]'); await pg.wait_for_timeout(200)
        # Properties panel of an Azure resource: cost point, group, backlog item
        await E("window.SB.levels.go('logical')"); await pg.wait_for_timeout(500)
        await E("window.SB.core.select({ type: 'node', id: 'search' })"); await pg.wait_for_timeout(300)
        check('Properties panel shows costs, groups and backlog of the object', await E("!!document.querySelector('#tab-props .ec-ins')") and await E("document.querySelector('#tab-props .ec-ins').textContent.includes('AI Search S1')"))
        nc = await E("window.SB.core.S.model.econ.costs.length")
        await pg.fill('#tab-props #ec-qamt', '0.5'); await pg.select_option('#tab-props #ec-qunit', 'hour'); await pg.click('#tab-props [data-ec="addcost"]'); await pg.wait_for_timeout(300)
        c = await E("window.SB.core.S.model.econ.costs.slice(-1)[0]")
        check('quick cost point on the object (0.5 per hour = 365 per month)', await E("window.SB.core.S.model.econ.costs.length") == nc + 1 and c['target'] == 'search' and c['unit'] == 'hour' and abs(await E("window.SB.econ.monthlyOf(window.SB.core.S.model.econ.costs.slice(-1)[0])") - 365) < 1e-6, c)
        await pg.select_option('#tab-props #ec-qgroup', 'g1'); await pg.wait_for_timeout(300)
        check('assign the object to a group', await E("window.SB.core.S.model.econ.groups.find(g => g.id === 'g1').objects.includes('search')"))
        await pg.fill('#tab-props #ec-qitem', 'Semantic ranker'); await pg.fill('#tab-props #ec-qpts', '3'); await pg.click('#tab-props [data-ec="additem"]'); await pg.wait_for_timeout(300)
        it = await E("window.SB.core.S.model.econ.backlog.items.slice(-1)[0]")
        check('new backlog item linked to the object', it['title'] == 'Semantic ranker' and it['points'] == 3 and it['links'][0]['id'] == 'search' and it['sprint'] is None, it)
        await pg.click('#tab-props [data-ec="bd"]'); await pg.wait_for_timeout(400)
        check('Burn-down of the object opens with its scope', await E("window.SB.econUI.tab()") == 'burndown' and await E("document.querySelector('#ec-bdscope').value") == 'search' and await E("document.querySelectorAll('#econView .ec-chart > svg').length") >= 1)
        # multi-selection on a layer: assign to a group in one step
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        await E("window.SB.levels.go('lx:c4-component')"); await pg.wait_for_timeout(400)
        await E("window.SB.layers.canvas.setMulti(['xc-ctrl', 'xc-conv'])"); await pg.wait_for_timeout(300)
        await pg.select_option('#tab-props #ec-mgroup', 'g2'); await pg.wait_for_timeout(300)
        check('several selected elements go into a group', await E("['xc-ctrl', 'xc-conv'].every(id => window.SB.core.S.model.econ.groups.find(g => g.id === 'g2').objects.includes(id))"))
        check('business view: no page errors', not errs, errs[:4])
        check('no page errors', not errs, errs[:6])
        await browser.close()
    print(f'\n{len(fails)} failure(s)')
    sys.exit(1 if fails else 0)


asyncio.run(main())
