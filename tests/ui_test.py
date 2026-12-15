"""UI regression test for the renderer (src/), run in a real Chromium without Electron.

Covers the flows that broke before a release: start page without a project, the empty
new-project wizard, templates through the wizard, security simulation with findings and fixes,
closing the last tab, robust reading of model answers, German UI. Exit code 1 on any failure.

    pip install playwright && python -m playwright install chromium
    python tests/ui_test.py                 # CHROME_PATH=/usr/bin/google-chrome to use an installed Chrome
"""
import asyncio
import os
import sys
from pathlib import Path

from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
URL = (ROOT / 'src' / 'index.html').as_uri()
fails = []


def check(name, ok, extra=''):
    print(('OK   ' if ok else 'FAIL ') + name + (f'  [{extra}]' if extra != '' else ''), flush=True)
    if not ok:
        fails.append(name)


async def ready(pg):
    for _ in range(120):   # polling: the page's Content-Security-Policy blocks wait_for_function
        if await pg.evaluate('window.__sbReady === true'):
            await pg.wait_for_timeout(500)
            return True
        await pg.wait_for_timeout(250)
    return False


async def run(browser, lang):
    ctx = await browser.new_context(viewport={'width': 1500, 'height': 950}, accept_downloads=True)
    pg = await ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(f'pageerror: {e}'))
    pg.on('console', lambda m: errs.append(f'console: {m.text}') if m.type == 'error' else None)
    await pg.add_init_script(f"if (!sessionStorage.getItem('t')) {{ sessionStorage.setItem('t', '1'); const a = {{theme: 'dark', lang: '{lang}', font: 'plex', heading: 'serif'}}; localStorage.setItem('sbsim.appearance', JSON.stringify(a)); localStorage.setItem('azsim.settings', JSON.stringify(a)); }}")
    E = pg.evaluate
    await pg.goto(URL)
    check(f'[{lang}] app starts', await ready(pg))

    # 1. no project -> start page, no map
    st = await E("({none: document.body.classList.contains('no-project'), main: getComputedStyle(document.querySelector('#main')).display, project: !!window.SB.core.S.project, tpls: document.querySelectorAll('[data-start-tpl]').length})")
    check(f'[{lang}] start page without a project', st['none'] and st['main'] == 'none' and not st['project'] and st['tpls'] > 0, st)

    # 2. the new-project wizard is empty
    await E("window.SB.core.runAct('new')"); await pg.wait_for_timeout(400)
    w = await E("({name: q('#w-name'), cust: q('#w-cust'), desc: q('#w-desc'), goals: q('#w-goals'), repo: q('#w-repname'), presets: document.querySelector('#w-presets').checked, bp: document.querySelector('#w-bps .on')?.dataset.bp})".replace('q(', '((s) => document.querySelector(s).value)('))
    check(f'[{lang}] new project wizard is empty', not any([w['name'], w['cust'], w['desc'], w['goals'], w['repo']]) and not w['presets'] and w['bp'] == 'blank', w)
    await pg.click('#w-bps .order-card[data-bp="hybrid-chatbot"]')
    check(f'[{lang}] choosing a blueprint does not tick presets', not await E("document.querySelector('#w-presets').checked"))
    await E("window.SB.core.closeModal()")

    # 3. a template opens the wizard with that blueprint; creating makes a project with the map
    await pg.click('[data-start-tpl="baseline"]'); await pg.wait_for_timeout(400)
    check(f'[{lang}] template opens the wizard preselected', await E("document.querySelector('#w-bps .on')?.dataset.bp === 'baseline' && document.querySelector('#w-name').value === ''"))
    await pg.fill('#w-name', 'UI test landing zone')
    await pg.click('#w-create'); await pg.wait_for_timeout(1500)
    p = await E("({none: document.body.classList.contains('no-project'), name: window.SB.core.S.project?.name, nodes: window.SB.core.S.model.nodes.length, kpis: window.SB.core.S.project?.kpis.length, tabs: window.SB.tabs.list().length})")
    check(f'[{lang}] project created from a template', not p['none'] and p['name'] == 'UI test landing zone' and p['nodes'] > 20 and p['kpis'] == 0 and p['tabs'] == 1, p)

    # 4. a challenge: simulate, findings, fix
    await E("window.SB.tabs.openTemplate('forgot-firewall')"); await pg.wait_for_timeout(400)
    await pg.click('#w-create'); await pg.wait_for_timeout(1500)
    await E("window.SB.core.runAct('simulate')")
    for _ in range(60):
        await pg.wait_for_timeout(500)
        if await E("window.SB.core.S.simulated === true && !window.SB.core.S.busy"):
            break
    sim = await E("({done: window.SB.core.S.simulated === true, findings: (window.SB.core.S.findings || []).length, score: window.SB.core.S.score})")
    check(f'[{lang}] security simulation finds the missing firewall', sim['done'] and sim['findings'] > 0, sim)
    await E("window.SB.core.showTab('findings')"); await pg.wait_for_timeout(300)
    fixed = await E("(() => { const b = document.querySelector('#tab-findings [data-fact=\"fix\"]'); if (!b) return false; b.click(); return true; })()")
    await pg.wait_for_timeout(600)
    check(f'[{lang}] a finding can be fixed', fixed)

    # 5. closing every tab shows the start page again, nothing stale is left
    for _ in range(5):
        if not await E("window.SB.tabs.list().length"):
            break
        await E("window.SB.tabs.close(window.SB.tabs.active(), {force: true})"); await pg.wait_for_timeout(600)
    st = await E("({none: document.body.classList.contains('no-project'), project: window.SB.core.S.project, nodes: window.SB.core.S.model.nodes.length, recent: document.querySelectorAll('[data-start-open]').length})")
    check(f'[{lang}] closing the last tab shows the start page', st['none'] and st['project'] is None and st['nodes'] == 0 and st['recent'] >= 2, st)
    await pg.keyboard.press('Control+a'); await pg.keyboard.press('Delete'); await pg.keyboard.press('Control+z')

    # 6. reload: still the start page; a recent project opens again
    await pg.reload(); await ready(pg)
    check(f'[{lang}] after a restart the start page stays', await E("document.body.classList.contains('no-project')"))
    await pg.click('[data-start-open]'); await pg.wait_for_timeout(1200)
    check(f'[{lang}] a recent project opens', await E("!document.body.classList.contains('no-project') && window.SB.core.S.model.nodes.length > 20"))

    # banners: results hide themselves, progress messages stay, the close button works
    await E("window.SB.core.banner('ok', 'Banner test', 'short')")
    shown = await E("!document.querySelector('#banner').classList.contains('hidden')")
    await pg.wait_for_timeout(7200)
    gone = await E("document.querySelector('#banner').classList.contains('hidden')")
    await E("window.SB.core.banner('info', 'Working', 'still running', { sticky: true })")
    await pg.wait_for_timeout(7200)
    sticky = await E("!document.querySelector('#banner').classList.contains('hidden')")
    await pg.click('#banner .b-close')
    closed = await E("document.querySelector('#banner').classList.contains('hidden')")
    check(f'[{lang}] result banners hide themselves, progress stays, close works', shown and gone and sticky and closed, [shown, gone, sticky, closed])

    # whiteboard: writing into shapes with real mouse and keyboard (double-click, select and type, draw and type)
    await E("""(() => { const h = document.createElement('div'); h.id = 'wbTest'; h.style.cssText = 'position:fixed;left:0;top:0;width:1100px;height:700px;z-index:999'; document.body.appendChild(h);
      window.__wb = window.SB.whiteboard.create(h, { name: 'T', items: [{ id: 'r1', type: 'rect', x: 0, y: 0, w: 200, h: 120, text: '' }] }, { save: async () => true }); })()""")
    await pg.wait_for_timeout(300)
    c = await E("(() => { const r = document.querySelector('#wbTest [data-id=r1] rect').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()")
    await pg.mouse.dblclick(c[0], c[1]); await pg.wait_for_timeout(200)
    await pg.keyboard.type('Chat UI'); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
    await pg.mouse.click(c[0], c[1]); await pg.wait_for_timeout(600)
    await pg.keyboard.type('X'); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
    await pg.click('#wbTest [data-tool=diamond]'); await pg.mouse.move(700, 300); await pg.mouse.down(); await pg.mouse.move(820, 400, steps=4); await pg.mouse.up(); await pg.wait_for_timeout(200)
    await pg.keyboard.type('Allowed?'); await pg.keyboard.press('Escape'); await pg.wait_for_timeout(150)
    wb = await E("window.__wb.items().map(i => i.type + ':' + (i.text || ''))")
    check(f'[{lang}] whiteboard: write by double-click, by typing on a selected shape and after drawing', wb == ['rect:Chat UIX', 'diamond:Allowed?'], wb)
    await E("window.__wb.destroy(); document.getElementById('wbTest').remove()")

    # project folders, notepad and whiteboards belong to the Windows client: the Files tab says so
    await E("window.SB.core.showTab('files'); document.querySelector('#inspector [data-tab=files]').click()"); await pg.wait_for_timeout(300)
    ft = await E("document.querySelector('#tab-files').innerText")
    check(f'[{lang}] Files tab explains the project folder', ('Windows client' in ft) or ('Windows-Client' in ft), ft[:120])

    # 7. model answers that are cut off or broken never show raw JSON (src/llmjson.js)
    await E("""(() => {
      const cut = '{"reply":"I derived 10 stakeholders. Two questions: 1) How long does it take today?","draft":{"description":"Northstar Services employees spend too much time","goals":["Find the valid procedure in under a minute","Users only see documents they may read"],"constraints":["All data in EU regions","No public internet access: access via VPN/priv';
      window.__llm = [cut, 'not json {'];
      const fake = async () => window.__llm.length ? window.__llm.shift() : '{"x":';
      const orig = window.host.getSettings.bind(window.host);
      window.host.getSettings = async () => Object.assign(await orig(), { hasKey: true });
      window.host.llmChat = fake; if (window.SB.host) window.SB.host.llmChat = fake;
    })()""")
    await E("window.SB.core.runAct('project-agent')"); await pg.wait_for_timeout(500)
    await pg.fill('#pa-input', 'Describe the RAG pilot'); await pg.click('#pa-send')
    for _ in range(40):
        await pg.wait_for_timeout(250)
        if not await E("window.SB.projectAgent._cur().busy"):
            break
    a = await E("(() => { const log = document.querySelector('#pa-log').innerText, c = window.SB.projectAgent._cur(); return { json: /\\{\\s*\"|\"reply\"|\"draft\"/.test(log), reply: log.includes('I derived 10 stakeholders'), goals: (c.draft.goals || []).length, cons: (c.draft.constraints || []).length }; })()")
    check(f'[{lang}] cut-off agent answer: reply shown, draft kept, no JSON', not a['json'] and a['reply'] and a['goals'] == 2 and a['cons'] == 2, a)
    await pg.fill('#pa-input', 'Next'); await pg.click('#pa-send')
    for _ in range(40):
        await pg.wait_for_timeout(250)
        if not await E("window.SB.projectAgent._cur().busy"):
            break
    b = await E("({ json: /\"x\"/.test(document.querySelector('#pa-log').innerText), retry: !!document.querySelector('#pa-log [data-retry]') })")
    check(f'[{lang}] unreadable agent answer: message and retry button, no JSON', not b['json'] and b['retry'], b)
    await E("window.__llm = ['{\"reply\":\"Second try worked.\",\"draft\":{},\"complete\":40}']")
    await pg.click('#pa-log [data-retry]')
    for _ in range(40):
        await pg.wait_for_timeout(250)
        if not await E("window.SB.projectAgent._cur().busy"):
            break
    c = await E("({ ok: document.querySelector('#pa-log').innerText.includes('Second try worked.'), err: !!document.querySelector('#pa-log .pa-err'), retry: !!document.querySelector('#pa-log [data-retry]') })")
    check(f'[{lang}] retry replaces the failed answer', c['ok'] and not c['err'] and not c['retry'], c)
    await E("window.SB.core.closeModal()")

    if lang == 'de':
        t = await E("({lang: window.SB.i18n.lang, active: window.SB.i18n.active, sim: document.querySelector('[data-menu=sim]').textContent, proj: document.querySelector('#projectBtn').textContent})")
        check('[de] German UI', t['lang'] == 'de' and 'Simulieren' in t['sim'] and 'Projekte' in t['proj'], t)
    check(f'[{lang}] no page errors', not errs, errs[:3])
    await ctx.close()


async def main():
    async with async_playwright() as p:
        opts = {'args': ['--allow-file-access-from-files', '--no-sandbox']}
        if os.environ.get('CHROME_PATH'):
            opts['executable_path'] = os.environ['CHROME_PATH']
        browser = await p.chromium.launch(**opts)
        for lang in ('en', 'de'):
            await run(browser, lang)
        await browser.close()
    print(f'\n{len(fails)} failure(s)' + (': ' + ', '.join(fails) if fails else ''))
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
