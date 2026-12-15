"""Web demo test (Hugging Face Space build): run `node scripts/build-space.js` first.

Checks the browser host, the start page, a project from a template, the security simulation,
the switched-off client features, the locked AI settings, the offline AI desk, PNG export,
an order simulation, the embedded video dialog and German. Exit code 1 on any failure.

    python tests/space_test.py           # CHROME_PATH=/usr/bin/google-chrome to use an installed Chrome
"""
import asyncio, json, os, subprocess, sys, time
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1]
SPACE = ROOT / 'build' / 'space'
PORT = int(os.environ.get('SPACE_TEST_PORT', '8765'))
from playwright.async_api import async_playwright
fails = []
def check(name, cond, extra=''):
    print(('OK   ' if cond else 'FAIL ') + name + (('  ' + str(extra)) if extra != '' else ''))
    if not cond: fails.append(name)
async def main():
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '-d', str(SPACE)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1)
    try:
        async with async_playwright() as p:
            b = await p.chromium.launch(args=['--no-sandbox'], **({'executable_path': os.environ['CHROME_PATH']} if os.environ.get('CHROME_PATH') else {}))
            ctx = await b.new_context(viewport={'width': 1600, 'height': 960}, accept_downloads=True)
            pg = await ctx.new_page()
            errs = []
            pg.on('pageerror', lambda e: errs.append('PAGEERROR: ' + str(e)))
            pg.on('response', lambda r: errs.append('HTTP %s %s' % (r.status, r.url)) if r.status >= 400 else None)
            pg.on('console', lambda m: errs.append(f'{m.type}: {m.text} @ {m.location}') if m.type == 'error' else None)
            await pg.goto(f'http://localhost:{PORT}/index.html'); [await pg.wait_for_timeout(250) for _ in range(80) if not await pg.evaluate('window.__sbReady === true')]; await pg.wait_for_timeout(1200)
            E = pg.evaluate
            check('web demo host', await E("window.host.isWebDemo === true && window.host.isElectron === false"))
            check('banner shown', await E("!!document.querySelector('#demoBar')"))
            check('release version', await E("window.SB.release.version"), await E("window.SB.release.version"))
            check('start page without a project', await E("document.body.classList.contains('no-project') && !window.SB.core.S.project"))
            await pg.click('[data-start-tpl="baseline"]'); await pg.wait_for_timeout(400)
            check('template opens the empty wizard', await E("document.querySelector('#w-name').value === '' && document.querySelector('#w-bps .on').dataset.bp === 'baseline'"))
            await pg.fill('#w-name', 'Demo landing zone'); await pg.click('#w-create'); await pg.wait_for_timeout(1500)
            check('project created from template', await E("!document.body.classList.contains('no-project') && window.SB.core.S.model.nodes.length > 20"), await E("window.SB.core.S.project && window.SB.core.S.project.name"))
            # simulation works
            await E("window.SB.core.runAct('simulate')"); await pg.wait_for_timeout(9000)
            check('security simulation ran', await E("window.SB.core.S.simulated === true"))
            # blocked actions
            for act in ['azcheck', 'az-run', 'repo', 'aivalidate']:
                await E(f"window.SB.core.runAct('{act}')"); await pg.wait_for_timeout(250)
                t = await E("document.querySelector('#modalCard').innerText")
                check(f'{act} shows the client dialog', 'Windows client' in t, t[:80])
                await E("window.SB.core.closeModal()")
            await E("window.SB.core.runAct('azcheck')"); await pg.wait_for_timeout(250); await E("window.SB.core.closeModal()")
            # settings lock
            await E("window.SB.settings.open('ai')"); await pg.wait_for_timeout(300)
            check('AI settings locked', await E("document.querySelector('#s-provider').disabled === true && !!document.querySelector('.demo-lock')"))
            await E("document.querySelector('#s-cancel').click()")
            # desk offline answer
            await E("window.SB.agent.openDesk()"); await pg.wait_for_timeout(400)
            t = await E("document.querySelector('#agentLog').innerText")
            check('desk mentions web demo', 'Web demo' in t, t[-200:])
            await E("window.SB.agent.send('How do I create a use case?')"); await pg.wait_for_timeout(1500)
            t = await E("document.querySelector('#agentLog').innerText")
            check('desk answers offline from the handbook', 'handbook' in t.lower(), t[-200:])
            # export PNG download
            async with pg.expect_download() as dl:
                await E("window.SB.core.runAct('export')")
            d = await dl.value
            check('PNG export downloads', d.suggested_filename.endswith('.png'), d.suggested_filename)
            # order simulation
            await E("window.SB.core.runAct('order-chatbot')"); await pg.wait_for_timeout(300)
            await pg.select_option('#o-speed', '2.5'); await pg.click('#o-go'); await pg.wait_for_timeout(14000)
            check('order simulation produced a result', await E("document.body.innerText.includes('live') || document.body.innerText.includes('blocked') || document.body.innerText.includes('Order')"))
            # new project persists in browser
            await E("window.SB.core.runAct('new')"); await pg.wait_for_timeout(300)
            await pg.click('#w-bps [data-bp="hybrid-chatbot"]'); await pg.click('#w-create'); await pg.wait_for_timeout(1500)
            n = await E("Object.keys(JSON.parse(localStorage.getItem('sbsim.library')||'{}')).length")
            check('project saved in the browser', n >= 1, n)
            # German
            await E("localStorage.setItem('sbsim.appearance', JSON.stringify({theme:'dark', lang:'de'}))"); await pg.reload(); [await pg.wait_for_timeout(250) for _ in range(80) if not await pg.evaluate('window.__sbReady === true')]; await pg.wait_for_timeout(1000)
            t = await E("document.querySelector('#demoBar').innerText")
            check('German banner', 'Windows-Client' in t, t.replace('\n', ' | ')[:120])
            # embedded video (YouTube is not loaded in the test)
            await pg.route('**/*youtube-nocookie.com/**', lambda r: r.fulfill(status=200, content_type='text/html', body='<html></html>'))
            if await E("!!document.querySelector('#demoBarVideo')"):
                await pg.click('#demoBarVideo'); await pg.wait_for_timeout(500)
                check('video plays embedded', await E("(document.querySelector('.demo-video iframe')?.src || '').startsWith('https://www.youtube-nocookie.com/embed/')"))
                await pg.keyboard.press('Escape'); await pg.mouse.click(5, 500); await pg.wait_for_timeout(300)
                check('closing the video stops it', await E("!document.querySelector('.demo-video iframe')"))
            check('no page errors', not [e for e in errs if 'youtube' not in e], errs[:3])
            await b.close()
    finally:
        srv.terminate()
    print(f'\n{len(fails)} failure(s)' + (': ' + ', '.join(fails) if fails else ''))
    return 1 if fails else 0
sys.exit(asyncio.run(main()))
