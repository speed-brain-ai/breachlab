// Electron smoke test: starts the real app (main.js) with an empty data folder and checks the
// main process, the menu, the renderer and the most important flows. Exit code 1 on any failure.
//
//   npx electron tests/electron_smoke.js                 (Linux CI: xvfb-run -a npx electron --no-sandbox tests/electron_smoke.js)
//   SMOKE_LANG=de npx electron tests/electron_smoke.js   German UI
'use strict';
const { app, Menu, BrowserWindow } = require('electron');
const fs = require('fs'), os = require('os'), path = require('path');

const ROOT = process.env.SMOKE_ROOT || path.join(__dirname, '..');   // SMOKE_ROOT: test a packaged app.asar
const LANG = process.env.SMOKE_LANG || 'en';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'breachlab-smoke-'));
app.setPath('appData', dir);
// main.js keeps its data in <appData>/<DATA_FOLDER>; read the folder name from main.js so the settings land there
const DATA_FOLDER = (fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8').match(/DATA_FOLDER\s*=\s*['"]([^'"]+)['"]/) || [])[1] || 'BreachLab';
fs.mkdirSync(path.join(dir, DATA_FOLDER), { recursive: true });
const PROJECTS = path.join(dir, 'Projects');
fs.writeFileSync(path.join(dir, DATA_FOLDER, 'settings.json'), JSON.stringify({ lang: LANG, projectsRoot: PROJECTS }));

// material for the project folder: text, e-mail, Word (built with jszip) and a minimal PDF
function minimalPdf(text) {
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>', '<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>', null, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  const stream = `BT /F1 14 Tf 20 100 Td (${text}) Tj ET`;
  objs[3] = `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n'; const off = [];
  objs.forEach((o, i) => { off.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + off.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('') + `trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
async function fixtures() {
  const src = path.join(dir, 'fixtures'); fs.mkdirSync(src, { recursive: true });
  fs.writeFileSync(path.join(src, 'kickoff notes.md'), '# Kickoff\n\nThe works council must agree before the pilot starts.\n');
  fs.writeFileSync(path.join(src, 'approval.eml'), 'From: Anna <anna@example.com>\r\nSubject: =?UTF-8?Q?Freigabe_f=C3=BCr_den_Piloten?=\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nDie Freigabe f=C3=BCr den Piloten kommt nach der DSFA.\r\n');
  fs.writeFileSync(path.join(src, 'minutes.pdf'), minimalPdf('Security Lead approves the RAG pilot'));
  const JSZip = require(path.join(ROOT, 'node_modules', 'jszip')); const z = new JSZip();
  z.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  z.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Scope</w:t></w:r></w:p><w:p><w:r><w:t>Answer time under four seconds for operations staff.</w:t></w:r></w:p></w:body></w:document>');
  fs.writeFileSync(path.join(src, 'scope.docx'), await z.generateAsync({ type: 'nodebuffer' }));
  return ['kickoff notes.md', 'approval.eml', 'minutes.pdf', 'scope.docx'].map(f => path.join(src, f));
}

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
setTimeout(() => { check('finished within 150 s', false); finish(); }, 150000);

app.on('browser-window-created', (_e, w) => {
  // Electron 35+: the details are on the event (level 'error'); older versions pass (event, level, message)
  w.webContents.on('console-message', (ev, level, msg) => { const lv = ev && ev.level != null ? ev.level : level; if (lv === 'error' || lv >= 3) errors.push((ev && ev.message) || msg); });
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
      // the project folder: created, material imported and read, notes in the notepad, a whiteboard
      for (let i = 0; i < 20 && !(await js('!!(window.SB.core.S.project && window.SB.core.S.project.folder)')); i++) await sleep(250);
      const folder = await js('window.SB.core.S.project.folder');
      check('project folder created in the projects folder', folder && folder.startsWith(PROJECTS) && path.basename(folder) === 'smoke-test' && ['notes', 'whiteboards', 'material'].every(d => fs.existsSync(path.join(folder, d))), folder);
      const F = JSON.stringify(folder);
      // as if dropped from Explorer (the page itself can only import File objects the user dropped)
      (await fixtures()).forEach(f => fs.copyFileSync(f, path.join(folder, 'material', path.basename(f))));
      await js("window.SB.files.refresh().then(() => window.SB.core.showTab('files'))"); await sleep(300);
      check('Files tab lists the material', await js("document.querySelectorAll('#tab-files .fx-row').length >= 7"));
      const found = await js(`window.host.pf.search({ folder: ${F}, query: 'approves' })`);
      check('find in files reads the PDF', found.hits.some(h => h.rel === 'material/minutes.pdf'), found.hits.map(h => h.rel));
      const de = await js(`window.host.pf.search({ folder: ${F}, query: 'Freigabe' })`);
      check('find in files reads the e-mail', de.hits.some(h => h.rel === 'material/approval.eml'), de.hits.map(h => h.rel));
      const ctx = await js("window.SB.files.agentContext('Who approves the pilot and what is the answer time?').then(c => c && c.text)");
      check('the AI agents get the material', /Security Lead approves/.test(ctx || '') && /four seconds/.test(ctx || '') && /works council/.test(ctx || ''), (ctx || '').slice(0, 200));
      await js("window.SB.files.newNote('Smoke note', '# Smoke\\n\\nhello')");
      for (let i = 0; i < 40 && !(await js('!!(window.monaco && window.SB.docs.editor() && window.SB.docs.editor().getModel())')); i++) await sleep(250);
      check('notepad opens a note with the editor', await js("window.SB.docs.isOpen() && window.SB.docs.editor().getModel().getValue().startsWith('# Smoke') && window.SB.docs.editor().getModel().getLanguageId() === 'markdown'"));
      await js("window.SB.docs.editor().getModel().setValue('# Smoke\\n\\nchanged by the test')");
      check('changes mark the tab as modified', await js("window.SB.docs.tabs()[0].dirty === true && !!document.querySelector('.dp-tab.dirty')"));
      await js("window.SB.docs.compare('saved')"); await sleep(1200);
      check('compare shows the changes', await js("!document.querySelector('#dpDiff').classList.contains('hidden') && document.querySelectorAll('#dpDiff .line-insert, #dpDiff .char-insert, #dpDiff .line-delete').length > 0"));
      await js("window.SB.docs.save()"); await sleep(300);
      check('the note is saved in notes/', fs.readFileSync(path.join(folder, 'notes', 'Smoke note.md'), 'utf8').includes('changed by the test'));
      fs.writeFileSync(path.join(folder, 'whiteboards', 'Context.board.json'), JSON.stringify({ type: 'breachlab-whiteboard', version: 1, name: 'Context', items: [] }));
      await js("window.SB.files.refresh().then(() => window.SB.docs.openBoard('whiteboards/Context.board.json'))"); await sleep(600);
      await js("(() => { const b = window.SB.docs.active().board; b.add([{ id: 'u', type: 'ellipse', x: 0, y: 0, w: 140, h: 70, text: 'Operations staff' }, { id: 'r', type: 'rect', x: 320, y: 0, w: 160, h: 80, text: 'RAG API' }, { id: 'f', type: 'frame', x: 280, y: -40, w: 260, h: 160, text: 'Azure (EU)' }, { type: 'arrow', from: { id: 'u' }, to: { id: 'r' }, points: [[0, 0], [1, 1]], text: 'HTTPS' }]); return b.flush(); })()"); await sleep(800);
      check('whiteboard saved with SVG and PNG', ['Context.board.json', 'Context.svg', 'Context.png'].every(f => fs.existsSync(path.join(folder, 'whiteboards', f))) && fs.statSync(path.join(folder, 'whiteboards', 'Context.png')).size > 1000);
      const wb = await js("window.SB.files.agentContext('Explain my whiteboard')");
      check('the agents understand the whiteboard', wb && /"Operations staff" -> "RAG API" labelled "HTTPS"/.test(wb.text) && /inside "Azure \(EU\)"/.test(wb.text) && wb.images.length === 1, wb && wb.text.slice(wb.text.indexOf('WHITEBOARDS'), wb.text.indexOf('WHITEBOARDS') + 400));
      await js("window.SB.docs.show(false)");
      const repo = await js(`window.SB.exporters.repoFiles(window.SB.core.S.project, { pptx: false, png: false }).then(files => window.host.writeRepo({ folder: ${F}, files, message: 'smoke' }))`);
      check('the repository is the project folder', repo.path === folder && fs.existsSync(path.join(folder, 'docs', 'arc42', 'architecture.md')) && /material\//.test(fs.readFileSync(path.join(folder, '.gitignore'), 'utf8')), repo.log);
      check('no local paths in the repository copy', !fs.readFileSync(path.join(folder, 'project.sbproj.json'), 'utf8').includes(PROJECTS));
      await js("window.SB.core.runAct('simulate')");
      for (let i = 0; i < 60 && !(await js('window.SB.core.S.simulated === true && !window.SB.core.S.busy')); i++) await sleep(500);
      check('security simulation', await js('(window.SB.core.S.findings || []).length > 0'));
      // ArchiMate layers above the map and the second window (dual screen)
      await js("window.SB.layers.setNotation('archimate')"); await sleep(300);
      await js("window.SB.levels.go('lx:am-business')"); await sleep(300);
      await js("window.SB.layers.canvas.addElement('am-bprocess', 0, 0)"); await sleep(200);
      check('ArchiMate business layer', await js("window.SB.core.S.level === 'lx:am-business' && window.SB.core.S.model.lx.nodes.length === 1"));
      await js("window.SB.layers.openSecond()");
      let w2 = null;
      for (let i = 0; i < 40 && !(w2 = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().includes('layerwin'))); i++) await sleep(250);
      const js2 = code => w2.webContents.executeJavaScript(code);
      for (let i = 0; w2 && i < 40 && !(await js2("document.querySelectorAll('#lxwSeg button[data-l]').length === 4")); i++) await sleep(250);
      check('second window opens with the layers', w2 && (await js2("[...document.querySelectorAll('#lxwSeg button[data-l]')].map(b => b.dataset.l).join()")) === 'am-strategy,am-business,am-application,logical');
      check('second window shows the layer below the main window', w2 && (await js2("document.querySelector('#lxwSeg .on').dataset.l")) === 'am-application');
      await js2("document.querySelector('#lxwPalette [data-drag=\"lx:am-acomponent\"]').click()"); await sleep(700);
      check('an edit in the second window reaches the main window', await js("window.SB.core.S.model.lx.nodes.some(n => n.type === 'am-acomponent')"));
      await js("window.SB.core.undo()"); await sleep(500);
      check('undo in the main window reaches the second window', (await js2("document.querySelectorAll('#lxwView .lx-node').length")) === 0);
      await js2("document.querySelector('#lxwSeg [data-3d]').click()"); await sleep(600);
      check('3D view in the second window', await js2("!document.querySelector('#lxw3d').classList.contains('hidden') && Object.keys(window.SB ? {} : {}).length === 0"));
      w2.close(); await sleep(600);
      const st = await js('window.host.stt.status()');
      check('voice input: speech model status', st && st.state === 'off' && st.models.length === 3 && st.model === 'Xenova/whisper-base', st);
      const cs = await js(`window.host.code.scan({ source: 'folder', path: ${JSON.stringify(path.join(__dirname, '..', 'src'))}, langs: ['js'] })`);
      check('code import: the main process scans a folder (JavaScript)', cs && cs.counts.files > 20 && cs.files.some(f => f.path === 'layernotation.js' && f.functions.length > 10), cs && cs.counts);
      const bad = await js("window.host.code.scan({ source: 'git', url: 'file:///etc', langs: ['python'] }).then(() => 'accepted', e => e.message)");
      check('code import: only https or git@ repository addresses', /https/.test(bad), bad);
      await js("window.SB.econUI.open('report')"); await sleep(400);
      check('business view opens in the desktop app', await js("!document.querySelector('#econView').classList.contains('hidden') && document.querySelectorAll('#econView .ec-kpi').length >= 7"));
      await js("window.SB.econUI.close()");
      check('closing the second window is reported', await js("!document.querySelector('#lxSecondBtn').classList.contains('on')"));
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
