// Electron smoke test: starts the real app (main.js) with an empty data folder and checks the
// main process, the menu, the renderer and the most important flows. Exit code 1 on any failure.
//
//   npx electron tests/electron_smoke.js                 (Linux CI: xvfb-run -a npx electron --no-sandbox tests/electron_smoke.js)
//   SMOKE_LANG=de npx electron tests/electron_smoke.js   German UI
'use strict';
const { app, Menu } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');

const ROOT = path.join(__dirname, '..');
const LANG = process.env.SMOKE_LANG || 'en';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'breachlab-smoke-'));
app.setPath('appData', dir);
// main.js keeps its data in <appData>/<DATA_FOLDER>; read the folder name from main.js so the settings land there
const DATA_FOLDER = (fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8').match(/DATA_FOLDER\s*=\s*['"]([^'"]+)['"]/) || [])[1] || 'BreachLab';
fs.mkdirSync(path.join(dir, DATA_FOLDER), { recursive: true });
fs.writeFileSync(path.join(dir, DATA_FOLDER, 'settings.json'), JSON.stringify({ lang: LANG }));

const release = JSON.parse(fs.readFileSync(path.join(ROOT, 'build', 'release.json'), 'utf8'));
const results = [], errors = [];
const check = (name, ok, extra) => { results.push({ name, ok: !!ok }); console.log(`${ok ? 'OK  ' : 'FAIL'} [${LANG}] ${name}${extra !== undefined ? '  ' + JSON.stringify(extra) : ''}`); };
let started = false;

function finish() {
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${failed} failure(s)`);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* ignore */ }
  app.exit(failed ? 1 : 0);
}
setTimeout(() => { check('finished within 90 s', false); finish(); }, 90000);

app.on('browser-window-created', (_e, w) => {
  w.webContents.on('console-message', (_ev, level, msg) => { if (level >= 3) errors.push(msg); });
  w.webContents.on('did-finish-load', async () => {
    if (w.webContents.getURL().includes('splash') || started) return;
    started = true;
    const js = code => w.webContents.executeJavaScript(code);
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    try {
      for (let i = 0; i < 80 && !(await js('window.__sbReady === true')); i++) await sleep(250);
      check('renderer ready', await js('window.__sbReady === true'));
      const menu = Menu.getApplicationMenu();
      check('application menu', menu && menu.items.length >= 5, menu && menu.items.map(i => i.label));
      check('version', (await js('window.host.aboutInfo()')).version === release.version, release.version);
      check('language', (await js('window.SB.i18n.lang')) === LANG);
      check('start page without a project', await js("document.body.classList.contains('no-project') && !window.SB.core.S.project"));
      await js("window.SB.tabs.openTemplate('forgot-firewall')"); await sleep(500);
      check('template opens the empty wizard', await js("document.querySelector('#w-name').value === '' && document.querySelector('#w-bps .on').dataset.bp === 'forgot-firewall'"));
      await js("document.querySelector('#w-name').value = 'Smoke test'; document.querySelector('#w-create').click()"); await sleep(1500);
      check('project created and saved', await js("(async () => (await window.host.projectsList()).some(p => p.name === 'Smoke test'))()"));
      await js("window.SB.core.runAct('simulate')");
      for (let i = 0; i < 60 && !(await js('window.SB.core.S.simulated === true && !window.SB.core.S.busy')); i++) await sleep(500);
      check('security simulation', await js('(window.SB.core.S.findings || []).length > 0'));
      await js("window.SB.tabs.close(window.SB.tabs.active(), { force: true })"); await sleep(800);
      check('closing the last tab shows the start page', await js("document.body.classList.contains('no-project')"));
      check('no renderer errors', !errors.length, errors.slice(0, 3));
    } catch (e) {
      check('no exception: ' + e.message, false);
    }
    finish();
  });
});

require(path.join(ROOT, 'main.js'));
