// BreachLab (speedbrain) - Electron main process
// Holds secrets (LLM API key, GitHub token) encrypted with the OS keychain (safeStorage),
// makes all network calls, writes repositories and runs the Azure CLI on request.
const { app, BrowserWindow, ipcMain, dialog, safeStorage, shell, Menu, nativeImage, screen, net, session } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFile, spawn } = require('child_process');
const QRCode = require('qrcode');

// Release info (name, version, contact, licence) comes from build/release.json.
const DEFAULT_NAME = 'BreachLab';
// Data folder name from the first releases ("speedbrain Cloud Simulator"); kept so settings and keys survive renames.
const DATA_FOLDER = 'speedbrain Cloud Simulator';
function loadRelease() {
  const pkg = (() => { try { return require('./package.json'); } catch { return {}; } })();
  let rel = {};
  try { rel = JSON.parse(fs.readFileSync(path.join(__dirname, 'build', 'release.json'), 'utf8')); } catch { /* fall back to package.json */ }
  return {
    productName: rel.productName || pkg.productName || DEFAULT_NAME,
    version: rel.version || pkg.version || app.getVersion(),
    releaseDate: rel.releaseDate || '', channel: rel.channel || '',
    author: rel.author || '', email: rel.email || '', website: rel.website || '', repository: rel.repository || '',
    license: (rel.license || '').trim(), releaseNotes: Array.isArray(rel.releaseNotes) ? rel.releaseNotes.map(String) : []
  };
}
function loadLicenseText() {
  try {
    const t = fs.readFileSync(path.join(__dirname, 'LICENSE'), 'utf8');
    return /LICENSE TEMPLATE - NOT FILLED IN YET/.test(t) ? '' : t.trim();
  } catch { return ''; }
}
const RELEASE = loadRelease();
app.setName(RELEASE.productName);
// Settings, encrypted keys and the autosaved project stay in the same folder even if the app is renamed.
app.setPath('userData', path.join(app.getPath('appData'), DATA_FOLDER));

let win;
const isWin = process.platform === 'win32';
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');

function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; }
}
function writeSettings(s) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
}
function enc(v) { const b = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(v) : Buffer.from(v, 'utf8'); return b.toString('base64'); }
function dec(v) {
  if (!v) return '';
  try { const b = Buffer.from(v, 'base64'); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString('utf8'); } catch { return ''; }
}
const getKey = () => dec(readSettings().keyEnc);
const getGithubToken = () => dec(readSettings().githubTokenEnc);
const send = (ch, data) => { if (win && !win.isDestroyed()) win.webContents.send(ch, data); };
// proxy (Windows settings, PAC, manual or none) for every connection of the app (network.js)
const network = require('./network').register({ app, session, net, ipcMain, readSettings, writeSettings, enc, dec });
// project folders: material, notes, whiteboards and the repository of every project (folders.js)
const folders = require('./folders').register({ ipcMain, dialog, shell, app, readSettings, writeSettings, getWin: () => win, send });

// ---------- splash window ----------
// Shown while the main window loads; closed when the UI reports that the start-up is done.
let splash = null, splashAt = 0;
const lightTheme = () => ['light', 'glass'].includes(readSettings().theme);
function createSplash() {
  if (process.env.BREACHLAB_NO_SPLASH === '1') return;
  const de = readSettings().lang === 'de';
  const iconPath = path.join(__dirname, 'build', 'icon.png');
  splash = new BrowserWindow({
    width: 580, height: 350, frame: false, transparent: true, resizable: false, maximizable: false, fullscreenable: false,
    show: false, center: true, backgroundColor: '#00000000', title: RELEASE.productName,
    icon: fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  const search = new URLSearchParams({
    name: RELEASE.productName, version: RELEASE.version, theme: lightTheme() ? 'light' : 'dark',
    tag: de ? 'Entwerfen, angreifen, absichern, bevor es echt wird.' : 'Design it, break it, fix it, before it is real.',
    status: de ? 'Projekte und Tabs werden geladen …' : 'Loading projects and tabs…'
  }).toString();
  splash.loadFile(path.join(__dirname, 'src', 'splash.html'), { search });
  splash.once('ready-to-show', () => { if (splash && !splash.isDestroyed()) { splash.show(); splashAt = Date.now(); } });
  splash.on('closed', () => { splash = null; });
  splashAt = Date.now();
}
function closeSplash() {
  const done = () => {
    if (win && !win.isDestroyed() && !win.isVisible()) { win.show(); win.focus(); }
    if (splash && !splash.isDestroyed()) splash.destroy();
    splash = null;
  };
  // keep the splash at least a moment, so it does not just flicker
  setTimeout(done, Math.max(0, 1600 - (Date.now() - splashAt)));
}
ipcMain.handle('app:ready', () => { closeSplash(); return true; });
ipcMain.handle('ui:reload', () => { buildMenu(); if (win && !win.isDestroyed()) win.webContents.reload(); return true; });

function createWindow() {
  const iconPath = path.join(__dirname, 'build', 'icon.png');
  createSplash();
  win = new BrowserWindow({
    width: 1680, height: 1000, minWidth: 1200, minHeight: 720, show: !splash,
    backgroundColor: lightTheme() ? '#f3f4f6' : '#0b0b0c',
    title: RELEASE.productName,
    icon: fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  // the second window (layer view) lives and dies with the main window
  win.on('closed', () => { if (lxWin && !lxWin.isDestroyed()) lxWin.destroy(); lxWin = null; });
  win.webContents.on('did-finish-load', () => { applyZoom(readSettings().uiZoom || autoZoom(), false); setTimeout(closeSplash, 15000); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file://')) { e.preventDefault(); if (/^https:\/\//.test(url)) shell.openExternal(url); } });
  // unsaved documents in the notepad: ask before the window closes or reloads
  win.webContents.on('will-prevent-unload', e => {
    const de = readSettings().lang === 'de';
    const c = dialog.showMessageBoxSync(win, { type: 'warning', buttons: de ? ['Ohne Speichern schließen', 'Abbrechen'] : ['Close without saving', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true,
      title: RELEASE.productName, message: de ? 'Einige Dokumente im Notepad sind nicht gespeichert.' : 'Some documents in the notepad have unsaved changes.', detail: de ? 'Speichern Sie sie mit Strg+S, bevor Sie schließen.' : 'Save them with Ctrl+S before you close.' });
    if (c === 0) e.preventDefault();
  });
  buildMenu();
}

// ---------- second window: a layer view on the second screen (dual screen, like DaVinci Resolve) ----------
// The main window owns the model; the second window shows one ArchiMate / C4 layer (or the Azure map read-only)
// and sends its edits back. Messages are relayed between the two windows as they are (layers.js <-> layerwin.js).
let lxWin = null;
function openLayerWindow() {
  if (lxWin && !lxWin.isDestroyed()) { lxWin.show(); lxWin.focus(); return true; }
  const iconPath = path.join(__dirname, 'build', 'icon.png');
  const mainDisp = win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
  const other = screen.getAllDisplays().find(d => d.id !== mainDisp.id);
  const a = (other || mainDisp).workArea;
  const w = other ? a.width : Math.round(a.width * 0.6), h = other ? a.height : Math.round(a.height * 0.7);
  lxWin = new BrowserWindow({
    x: a.x + Math.round((a.width - w) / 2), y: a.y + Math.round((a.height - h) / 2), width: w, height: h, minWidth: 760, minHeight: 520,
    backgroundColor: lightTheme() ? '#f3f4f6' : '#0b0b0c', title: `${RELEASE.productName} · Layers`,
    icon: fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath) : undefined, show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  lxWin.removeMenu();
  lxWin.loadFile(path.join(__dirname, 'src', 'layerwin.html'));
  lxWin.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  lxWin.webContents.on('will-navigate', e => e.preventDefault());
  lxWin.webContents.on('did-finish-load', () => { if (win && !win.isDestroyed() && lxWin && !lxWin.isDestroyed()) lxWin.webContents.setZoomFactor(win.webContents.getZoomFactor()); });
  lxWin.once('ready-to-show', () => { if (!lxWin || lxWin.isDestroyed()) return; if (other) lxWin.maximize(); lxWin.show(); });
  lxWin.on('closed', () => { lxWin = null; send('lxwin:msg', { t: 'closed' }); });
  return true;
}
ipcMain.handle('lxwin:open', () => openLayerWindow());
ipcMain.handle('lxwin:close', () => { if (lxWin && !lxWin.isDestroyed()) lxWin.close(); return true; });
ipcMain.handle('lxwin:isOpen', () => !!(lxWin && !lxWin.isDestroyed()));
ipcMain.on('lxwin:send', (e, msg) => {
  if (!msg || typeof msg !== 'object' || typeof msg.t !== 'string') return;
  const fromMain = !!(win && !win.isDestroyed() && e.sender === win.webContents);
  const fromSecond = !!(lxWin && !lxWin.isDestroyed() && e.sender === lxWin.webContents);
  if (fromMain && lxWin && !lxWin.isDestroyed()) lxWin.webContents.send('lxwin:msg', msg);
  else if (fromSecond) send('lxwin:msg', msg);
});

// German labels for the native menu (the renderer translates itself, see src/i18n.js)
const MENU_DE = {
  File: 'Datei', 'New project…': 'Neues Projekt …', 'Projects…': 'Projekte …', 'Templates…': 'Vorlagen …', 'Import project file…': 'Projektdatei importieren …', 'Save project': 'Projekt speichern',
  'Save project as file…': 'Projekt als Datei speichern …', 'Close tab': 'Tab schließen', 'Repository (local / GitHub)…': 'Repository (lokal / GitHub) …', Export: 'Export',
  'PowerPoint presentation': 'PowerPoint-Präsentation', Mindmap: 'Mindmap', Infographic: 'Infografik', 'Map as PNG': 'Karte als PNG', 'Settings…': 'Einstellungen …', Quit: 'Beenden',
  View: 'Ansicht', 'Architecture level (arc42)': 'Architekturebene (arc42)', 'Logical level (map)': 'Logische Ebene (Karte)', 'Technical level': 'Technische Ebene', Topology: 'Topologie',
  'Layered bottom-up': 'Schichten von unten nach oben', 'Level map on/off': 'Ebenenkarte ein/aus', 'Second window (layers)': 'Zweites Fenster (Ebenen)', 'Fit to screen': 'An Bildschirm anpassen', 'Organize view': 'Ansicht ordnen', 'Select all': 'Alles auswählen', 'Zoom in (UI)': 'Vergrößern (UI)', 'Zoom out (UI)': 'Verkleinern (UI)',
  'Actual size (UI)': 'Originalgröße (UI)', 'Search everything…': 'Alles durchsuchen …', 'Next tab': 'Nächster Tab', 'Previous tab': 'Vorheriger Tab', 'Full screen': 'Vollbild', 'Developer tools': 'Entwicklertools',
  Simulate: 'Simulieren', 'Security simulation': 'Sicherheitssimulation', 'Chaos: human error': 'Chaos: menschlicher Fehler', 'Order: GPU training instance': 'Bestellung: GPU-Trainingsinstanz',
  'Order: chatbot with company data': 'Bestellung: Chatbot mit Unternehmensdaten', 'Order: ML training + quality gates': 'Bestellung: ML-Training + Qualitätsschranken', 'Build-up presentation': 'Aufbau-Präsentation',
  'Project folder': 'Projektordner', 'Notepad and whiteboards': 'Notepad und Whiteboards', 'New note': 'Neue Notiz', 'New whiteboard': 'Neues Whiteboard', 'Add files to the project…': 'Dateien zum Projekt hinzufügen …', 'Find in files': 'In Dateien suchen', 'Open project folder': 'Projektordner öffnen',
  Deploy: 'Deploy', 'Check Azure connection…': 'Azure-Verbindung prüfen …', 'Bicep and scripts': 'Bicep und Skripte', 'Deploy (simulated)': 'Bereitstellen (simuliert)', 'Destroy (simulated)': 'Abbauen (simuliert)',
  'Destroy + rebuild (simulated)': 'Abbauen + neu aufbauen (simuliert)', 'Run with Azure CLI…': 'Mit Azure CLI ausführen …', AI: 'KI', 'AI desk (chat)': 'KI-Anlaufstelle (Chat)', 'Project agent…': 'Projekt-Agent …',
  'Validate and judge the simulation': 'Simulation prüfen und beurteilen', 'AI consultant': 'KI-Berater', Help: 'Hilfe', Handbook: 'Handbuch', About: 'Über'
};
function buildMenu() {
  const de = readSettings().lang === 'de';
  const L = t => (de && MENU_DE[t]) || t;
  const act = id => () => send('menu', id);
  const item = (label, id, accel) => ({ label: L(label), click: act(id), accelerator: accel, registerAccelerator: false });
  const template = [
    { label: L('File'), submenu: [item('New project…', 'new'), item('Projects…', 'projects'), item('Templates…', 'templates', 'Ctrl+T'), item('Import project file…', 'open', 'Ctrl+O'), item('Save project', 'save', 'Ctrl+S'), item('Save project as file…', 'save-file'), { type: 'separator' }, { label: L('Project folder'), submenu: [item('Notepad and whiteboards', 'docs', 'Ctrl+E'), item('New note', 'note-new'), item('New whiteboard', 'board-new'), item('Add files to the project…', 'files-add'), item('Find in files', 'find-in-files', 'Ctrl+Shift+F'), { type: 'separator' }, item('Open project folder', 'folder-open')] }, { type: 'separator' }, item('Close tab', 'tab-close', 'Ctrl+W'), { type: 'separator' }, item('Repository (local / GitHub)…', 'repo'), { label: L('Export'), submenu: [item('PowerPoint presentation', 'export-pptx'), item('Mindmap', 'mindmap'), item('Infographic', 'infographic'), item('Map as PNG', 'export')] }, { type: 'separator' }, item('Settings…', 'settings'), { type: 'separator' }, { role: 'quit', label: L('Quit') }] },
    { label: L('View'), submenu: [item('Architecture level (arc42)', 'level:architecture'), item('Logical level (map)', 'level:logical'), item('Technical level', 'level:technical'), { type: 'separator' }, item('Topology', 'view:topology'), item('Layered bottom-up', 'view:layered', 'L'), item('Level map on/off', 'levelmap', 'M'), item('Second window (layers)', 'lxwin'), item('Fit to screen', 'fit', 'F'), item('Organize view', 'organize', 'O'), item('Select all', 'select-all', 'Ctrl+A'), { type: 'separator' }, { label: L('Zoom in (UI)'), accelerator: 'CmdOrCtrl+=', click: () => zoomOp('in') }, { label: L('Zoom out (UI)'), accelerator: 'CmdOrCtrl+-', click: () => zoomOp('out') }, { label: L('Actual size (UI)'), accelerator: 'CmdOrCtrl+0', click: () => zoomOp('reset') }, { type: 'separator' }, item('Search everything…', 'search', 'Ctrl+K'), { type: 'separator' }, item('Next tab', 'tab-next', 'Ctrl+Tab'), item('Previous tab', 'tab-prev', 'Ctrl+Shift+Tab'), { type: 'separator' }, { role: 'togglefullscreen', label: L('Full screen') }, { role: 'toggleDevTools', label: L('Developer tools') }] },
    { label: L('Simulate'), submenu: [item('Security simulation', 'simulate'), item('Chaos: human error', 'chaos'), { type: 'separator' }, item('Order: GPU training instance', 'order-gpu'), item('Order: chatbot with company data', 'order-chatbot'), item('Order: ML training + quality gates', 'order-ml'), { type: 'separator' }, item('Build-up presentation', 'buildup')] },
    { label: L('Deploy'), submenu: [item('Check Azure connection…', 'azcheck'), { type: 'separator' }, item('Bicep and scripts', 'bicep'), item('Deploy (simulated)', 'deploy-sim'), item('Destroy (simulated)', 'destroy-sim'), item('Destroy + rebuild (simulated)', 'rebuild-sim'), { type: 'separator' }, item('Run with Azure CLI…', 'az-run')] },
    { label: L('AI'), submenu: [item('AI desk (chat)', 'agent', 'Ctrl+J'), item('Project agent…', 'project-agent'), { type: 'separator' }, item('Validate and judge the simulation', 'aivalidate'), item('AI consultant', 'advisor')] },
    { label: L('Help'), submenu: [item('Handbook', 'handbook', 'F1'), item('AI desk (chat)', 'agent', 'Ctrl+J'), { type: 'separator' }, { label: `${L('About')} ${RELEASE.productName}`, click: act('about') }, ...(RELEASE.website ? [{ label: RELEASE.website.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, ''), click: () => shell.openExternal(RELEASE.website) }] : [])] }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(async () => { try { await network.apply(); } catch (e) { console.warn('proxy:', e.message); } createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// ---------- settings ----------
ipcMain.handle('settings:get', () => {
  const s = readSettings();
  return {
    provider: s.provider || 'anthropic', model: s.model || '',
    azureEndpoint: s.azureEndpoint || '', azureDeployment: s.azureDeployment || '', azureApiVersion: s.azureApiVersion || '2024-10-21',
    azureAuth: s.azureAuth === 'entra' ? 'entra' : 'key',
    localUrl: s.localUrl || 'http://localhost:11434/v1', localDirect: s.localDirect !== false, hasLocalKey: !!s.localKeyEnc,
    promptCache: s.promptCache !== false, promptCacheTtl: s.promptCacheTtl === '1h' ? '1h' : '5m',
    // hasKey: the AI features can call a model (API key stored, Azure OpenAI with your az login, or a local model)
    hasKey: !!s.keyEnc || ((s.provider || 'anthropic') === 'azure' && s.azureAuth === 'entra') || (s.provider === 'local' && !!(s.model || '').trim()), hasApiKey: !!s.keyEnc, hasGithubToken: !!s.githubTokenEnc, githubOwner: s.githubOwner || '',
    azSubscription: s.azSubscription || '', azResourceGroup: s.azResourceGroup || 'rg-sbsim-demo', azLocation: s.azLocation || 'germanywestcentral', azStack: s.azStack || 'stack-sbsim',
    iconFolder: s.iconFolder || '',
    notesToRepo: s.notesToRepo === true, semanticSearch: s.semanticSearch === true, uiZoom: s.uiZoom || 0,
    theme: APPEARANCE.theme.includes(s.theme) ? s.theme : 'dark', font: APPEARANCE.font.includes(s.font) ? s.font : 'plex',
    heading: s.heading === 'sans' ? 'sans' : 'serif', lang: LANGS.includes(s.lang) ? s.lang : 'en',
    embedModel: embRepo(s.embedModel), projectsRoot: folders.root(),
    voiceInput: s.voiceInput === true, sttModel: sttRepo(s.sttModel), sttLanguage: STT_LANGS.includes(s.sttLanguage) ? s.sttLanguage : 'auto', sttAutoSend: s.sttAutoSend === true
  };
});
const APPEARANCE = { theme: ['dark', 'light', 'glass', 'present'], font: ['plex', 'inter', 'source', 'atkinson', 'segoe', 'system'] };
const LANGS = ['en', 'de'];   // planned: pl, uk, zh
const REPO_ID = /^[A-Za-z0-9][\w.-]{0,95}\/[\w.-]{1,95}$/;
ipcMain.handle('settings:set', (_e, patch) => {
  const s = readSettings();
  const { apiKey, githubToken, localKey, ...rest } = patch || {};
  const allowed = ['provider', 'model', 'azureEndpoint', 'azureDeployment', 'azureApiVersion', 'azureAuth', 'githubOwner', 'azSubscription', 'azResourceGroup', 'azLocation', 'azStack'];
  if ('localUrl' in rest) { const u = String(rest.localUrl || '').trim().replace(/\/+$/, ''); if (u && !/^https?:\/\/[^\s]+$/i.test(u)) throw new Error('The address of the local model must start with http:// or https://'); s.localUrl = u; }
  if ('localDirect' in rest) s.localDirect = rest.localDirect !== false;
  if ('promptCache' in rest) { s.promptCache = rest.promptCache !== false; cacheRefused = false; }
  if ('promptCacheTtl' in rest) s.promptCacheTtl = rest.promptCacheTtl === '1h' ? '1h' : '5m';
  if (typeof localKey === 'string') { if (localKey === '') delete s.localKeyEnc; else s.localKeyEnc = enc(localKey); }
  for (const k of allowed) if (k in rest) s[k] = String(rest[k] || '');
  for (const k of ['notesToRepo', 'semanticSearch', 'voiceInput', 'sttAutoSend']) if (k in rest) s[k] = rest[k] === true;
  if ('sttModel' in rest && STT_MODELS[rest.sttModel]) s.sttModel = rest.sttModel;
  if ('sttLanguage' in rest && STT_LANGS.includes(rest.sttLanguage)) s.sttLanguage = rest.sttLanguage;
  if ('theme' in rest && APPEARANCE.theme.includes(rest.theme)) s.theme = rest.theme;
  if ('font' in rest && APPEARANCE.font.includes(rest.font)) s.font = rest.font;
  if ('heading' in rest) s.heading = rest.heading === 'sans' ? 'sans' : 'serif';
  if ('lang' in rest && LANGS.includes(rest.lang)) s.lang = rest.lang;
  if ('embedModel' in rest) { if (REPO_ID.test(String(rest.embedModel || ''))) { if (s.embedModel !== rest.embedModel) { s.embedModel = rest.embedModel; embedder = null; embedderLoading = null; } } else if (!rest.embedModel) delete s.embedModel; }
  if (typeof apiKey === 'string') { if (apiKey === '') delete s.keyEnc; else s.keyEnc = enc(apiKey); }
  if (typeof githubToken === 'string') { if (githubToken === '') delete s.githubTokenEnc; else s.githubTokenEnc = enc(githubToken); }
  writeSettings(s);
  return true;
});

// ---------- UI zoom (4K screens) ----------
// Starting zoom from the work area width in device-independent pixels; the user can change it any time.
function autoZoom() {
  try { const w = screen.getPrimaryDisplay().workAreaSize.width; return w >= 3400 ? 1.5 : w >= 2800 ? 1.25 : 1; } catch { return 1; }
}
function applyZoom(f, persist = true) {
  if (!win || win.isDestroyed()) return 1;
  f = Math.min(3, Math.max(0.5, Math.round(Number(f) * 100) / 100 || 1));
  win.webContents.setZoomFactor(f);
  if (persist) { const s = readSettings(); s.uiZoom = f; writeSettings(s); }
  send('ui:zoom', f);
  return f;
}
function zoomOp(op) {
  const cur = win && !win.isDestroyed() ? win.webContents.getZoomFactor() : 1;
  if (op === 'in') return applyZoom(cur * 1.1);
  if (op === 'out') return applyZoom(cur / 1.1);
  if (op === 'reset') { const s = readSettings(); delete s.uiZoom; writeSettings(s); return applyZoom(autoZoom(), false); }
  if (typeof op === 'number') return applyZoom(op);
  return cur;
}
ipcMain.handle('ui:zoom', (_e, op) => zoomOp(op));

// ---------- project library ----------
// Projects live in %APPDATA%\<data folder>\projects; deleted ones move to projects\.trash (recoverable).
const projDir = () => path.join(app.getPath('userData'), 'projects');
const SAFE_ID = /^[A-Za-z0-9_-]{1,40}$/;
const projFile = id => { if (!SAFE_ID.test(String(id))) throw new Error('Invalid project id'); return path.join(projDir(), `${id}.sbproj.json`); };
function readBundle(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
ipcMain.handle('projects:list', () => {
  fs.mkdirSync(projDir(), { recursive: true });
  return fs.readdirSync(projDir()).filter(f => f.endsWith('.sbproj.json')).map(f => {
    try {
      const d = readBundle(path.join(projDir(), f)), p = d.project || {};
      return { id: p.id, name: p.name || f, customer: p.customer || '', blueprint: p.blueprint || '', updatedAt: p.updatedAt || d.savedAt || '', nodes: d.model && Array.isArray(d.model.nodes) ? d.model.nodes.length : 0 };
    } catch { return null; }
  }).filter(x => x && SAFE_ID.test(String(x.id))).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
});
ipcMain.handle('projects:load', (_e, id) => readBundle(projFile(id)));
ipcMain.handle('projects:readAll', () => {
  fs.mkdirSync(projDir(), { recursive: true });
  return fs.readdirSync(projDir()).filter(f => f.endsWith('.sbproj.json')).map(f => { try { return readBundle(path.join(projDir(), f)); } catch { return null; } }).filter(Boolean);
});
ipcMain.handle('projects:save', (_e, bundle) => {
  const id = bundle && bundle.project && bundle.project.id;
  const file = projFile(id);
  fs.mkdirSync(projDir(), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(bundle));
  fs.renameSync(tmp, file);
  return true;
});
ipcMain.handle('projects:delete', (_e, id) => {
  const file = projFile(id);
  if (!fs.existsSync(file)) return { ok: false, message: 'Project not found' };
  const trash = path.join(projDir(), '.trash');
  fs.mkdirSync(trash, { recursive: true });
  const dest = path.join(trash, `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}.sbproj.json`);
  fs.renameSync(file, dest);
  return { ok: true, trash };
});
ipcMain.handle('projects:openTrash', () => { const t = path.join(projDir(), '.trash'); fs.mkdirSync(t, { recursive: true }); return shell.openPath(t); });

// ---------- semantic search (BGE-M3, local) ----------
// Multilingual embeddings with BAAI bge-m3 (ONNX, int8, ~570 MB) via transformers.js on the CPU.
// The model is downloaded once into the data folder; document embeddings are cached by content hash.
// BGE-M3 is hosted on the author's Hugging Face account; until that copy exists the original conversion is used.
const DEFAULT_EMB_MODEL = 'speed-brain-ai/bge-m3-onnx';
// earlier default (2.6.0–2.7.0); a saved value equal to it follows the new default
const LEGACY_EMB_MODELS = ['John-creative/bge-m3-onnx'];
const embRepo = v => (REPO_ID.test(v || '') && !LEGACY_EMB_MODELS.includes(v) ? v : DEFAULT_EMB_MODEL);
const FALLBACK_EMB_MODEL = 'Xenova/bge-m3';
const crypto = require('crypto');
let embedder = null, embedderLoading = null;
const embState = { state: 'off', message: '', progress: 0 };
const embCacheFile = () => path.join(app.getPath('userData'), 'index', 'bge-m3.json');
let embCache = null;
function loadEmbCache() {
  if (embCache) return embCache;
  try { embCache = JSON.parse(fs.readFileSync(embCacheFile(), 'utf8')); } catch { embCache = {}; }
  return embCache;
}
let embSaveTimer = null;
function saveEmbCache() {
  clearTimeout(embSaveTimer);
  embSaveTimer = setTimeout(() => { fs.mkdirSync(path.dirname(embCacheFile()), { recursive: true }); fs.writeFileSync(embCacheFile(), JSON.stringify(embCache)); }, 500);
}
const toB64 = arr => Buffer.from(new Float32Array(arr).buffer).toString('base64');
const fromB64 = s => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer, b.byteOffset, b.length / 4); };
function setEmbState(state, message, progress) { Object.assign(embState, { state, message: message || '', progress: progress || 0 }); send('search:state', embState); }

function loadTransformers() {
  // transformers.js imports "sharp" for image models only; the Windows build ships without it, so text models load with a stub.
  const Module = require('module');
  const orig = Module._load;
  Module._load = function (request, ...rest) { if (request === 'sharp') return {}; return orig.call(this, request, ...rest); };
  try { return require('@huggingface/transformers'); } finally { Module._load = orig; }
}
// Test mode only (SB_FAKE_EMBEDDINGS=1): deterministic character-trigram vectors, no model download.
function fakeVec(t) {
  const v = new Float32Array(256), s = ' ' + String(t).toLowerCase() + ' ';
  for (let i = 0; i < s.length - 2; i++) { let h = 2166136261; for (let j = 0; j < 3; j++) { h ^= s.charCodeAt(i + j); h = Math.imul(h, 16777619); } v[(h >>> 0) % 256] += 1; }
  let n = 0; v.forEach(x => { n += x * x; }); n = Math.sqrt(n) || 1;
  return Array.from(v, x => x / n);
}
const FAKE = process.env.SB_FAKE_EMBEDDINGS === '1';
const isNetErr = e => /fetch failed|ENOTFOUND|ECONN|ETIMEDOUT|net::ERR|Failed to fetch/i.test(String(e && (e.message + ' ' + (e.cause && e.cause.message))));
async function getEmbedder() {
  if (FAKE) { setEmbState('ready', 'test embeddings', 1); return async texts => ({ tolist: () => texts.map(fakeVec) }); }
  if (embedder) return embedder;
  if (embedderLoading) return embedderLoading;
  embedderLoading = (async () => {
    setEmbState('loading', 'Loading BGE-M3 (first time: ~570 MB download)…', 0);
    const T = loadTransformers();
    T.env.cacheDir = path.join(app.getPath('userData'), 'models');
    T.env.allowLocalModels = false;
    // download through Chromium's network stack: uses the Windows proxy settings and certificate store
    T.env.fetch = (url, opts) => network.httpFetch(String(url), opts);
    const files = {};
    const load = repo => T.pipeline('feature-extraction', repo, {
      dtype: 'q8', device: 'cpu',
      progress_callback: p => {
        if (p && p.status === 'progress' && p.total) {
          files[p.file] = [p.loaded || 0, p.total];
          const all = Object.values(files), done = all.reduce((a, f) => a + f[0], 0), tot = all.reduce((a, f) => a + f[1], 0);
          setEmbState('loading', `Downloading BGE-M3 from ${repo}: ${(done / 1e6).toFixed(0)} / ${(tot / 1e6).toFixed(0)} MB`, tot ? done / tot : 0);
        }
      }
    });
    const s = readSettings();
    const primary = embRepo(s.embedModel);
    let ex, used = primary;
    try { ex = await load(primary); }
    catch (e) {
      // a missing or private repository is not a network problem: fall back to the original conversion
      if (primary === FALLBACK_EMB_MODEL || isNetErr(e)) throw e;
      used = FALLBACK_EMB_MODEL; Object.keys(files).forEach(k => delete files[k]);
      ex = await load(FALLBACK_EMB_MODEL);
    }
    embedder = ex;
    setEmbState('ready', `BGE-M3 ready (${used})`, 1);
    return ex;
  })();
  try { return await embedderLoading; } catch (e) {
    embedderLoading = null;
    const msg = isNetErr(e) ? 'Could not download the BGE-M3 model from huggingface.co. Check the internet connection (or proxy) and try again.' : String(e.message || e);
    setEmbState('error', msg); throw new Error(msg);
  }
}
async function embedTexts(texts) {
  const ex = await getEmbedder();
  const out = [];
  for (let i = 0; i < texts.length; i += 8) {
    const t = await ex(texts.slice(i, i + 8).map(s => String(s).slice(0, 2000)), { pooling: 'cls', normalize: true });
    out.push(...t.tolist());
  }
  return out;
}
// ---------- code level: scan a repository (local folder or git URL) for Python and JavaScript / TypeScript ----------
const codescan = require('./codescan');
const GIT_URL = /^(https:\/\/[\w.-]+(:\d+)?\/[\w.~%+@\/-]+|git@[\w.-]+:[\w.~%+\/-]+)$/;
ipcMain.handle('code:scan', async (_e, o) => {
  o = o || {};
  const langs = (Array.isArray(o.langs) ? o.langs : []).filter(l => ['python', 'js'].includes(l));
  if (!langs.length) throw new Error('Choose at least one language.');
  let root, webBase = '', branch = '';
  if (o.source === 'git') {
    const url = String(o.url || '').trim(), br = String(o.branch || '').trim();
    if (!GIT_URL.test(url)) throw new Error('Enter the https:// (or git@) address of the repository.');
    if (br && !/^[\w.\/-]{1,100}$/.test(br)) throw new Error('The branch name is not valid.');
    if (!(await run('git', ['--version'])).ok) throw new Error('Git is not installed on this computer; it is needed to clone the repository. Alternatively clone it yourself and choose the local folder.');
    const dir = path.join(app.getPath('userData'), 'code', require('crypto').createHash('sha1').update(url + '#' + br).digest('hex').slice(0, 12));
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(path.dirname(dir), { recursive: true });
    const tls = isWin && network.envProxy() ? ['-c', 'http.sslBackend=schannel', '-c', 'http.schannelCheckRevoke=best-effort'] : [];
    const c = await run('git', tls.concat(['clone', '--depth', '1', '--single-branch'], br ? ['--branch', br] : [], ['--', url, dir]), { env: Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: '0' }), timeout: 240000 });
    if (!c.ok) throw new Error('git clone failed: ' + ((c.stderr || c.stdout || '').trim().split('\n').filter(l => !/password|token/i.test(l)).slice(-2).join(' ') || 'unknown error') + (/terminal prompts disabled|Authentication/i.test(c.stderr) ? ' (a private repository needs your Git credentials; sign in with Git once, or clone it yourself and choose the folder).' : ''));
    const b = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: dir });
    branch = b.ok ? b.stdout.trim() : (br || 'main'); webBase = codescan.webBaseOf(url); root = dir;
  } else {
    root = String(o.path || '');
    if (!root || !path.isAbsolute(root) || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('Choose an existing folder.');
    const rem = await run('git', ['remote', 'get-url', 'origin'], { cwd: root }); if (rem.ok) webBase = codescan.webBaseOf(rem.stdout);
    const b = await run('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root }); branch = b.ok ? b.stdout.trim() : 'main';
  }
  const r = codescan.scan(root, { langs, subdir: o.subdir });
  return Object.assign(r, { webBase, branch, source: o.source === 'git' ? String(o.url) : root });
});

// ---------- voice input (Whisper, local, speech to text only) ----------
// The microphone is recorded in the window (16 kHz mono) and transcribed here with Whisper via transformers.js on the CPU.
// Multilingual; the model is downloaded once (Settings > Voice input) into the data folder, nothing leaves the computer.
const STT_MODELS = {
  'Xenova/whisper-base': { name: 'Whisper base', mb: 80, dtypes: ['q8', 'fp32'] },
  'Xenova/whisper-small': { name: 'Whisper small', mb: 250, dtypes: ['q8', 'fp32'] },
  'onnx-community/whisper-large-v3-turbo': { name: 'Whisper large-v3 turbo', mb: 1000, dtypes: ['q8', 'q4', 'fp16'] }
};
const STT_LANGS = ['auto', 'de', 'en', 'uk', 'pl', 'fr', 'es', 'it', 'nl', 'pt', 'ru', 'tr', 'zh', 'ja', 'cs', 'sv', 'da', 'fi', 'hu', 'ro'];
const sttRepo = v => (STT_MODELS[v] ? v : 'Xenova/whisper-base');
const modelsDir = () => path.join(app.getPath('userData'), 'models');
let stt = null, sttLoading = null, sttLoadedRepo = null;
const sttState = { state: 'off', message: '', progress: 0 };
function setSttState(state, message, progress) { Object.assign(sttState, { state, message: message || '', progress: progress || 0 }); send('stt:state', sttState); }
const sttCached = repo => fs.existsSync(path.join(modelsDir(), ...repo.split('/'), 'config.json'));
async function getStt() {
  const repo = sttRepo(readSettings().sttModel);
  if (stt && sttLoadedRepo === repo) return stt;
  if (sttLoading) return sttLoading;
  if (stt && sttLoadedRepo !== repo) { try { await stt.dispose(); } catch { /* ignore */ } stt = null; }
  const info = STT_MODELS[repo];
  sttLoading = (async () => {
    setSttState('loading', sttCached(repo) ? `Loading ${info.name}…` : `Downloading ${info.name} (first time: about ${info.mb} MB)…`, 0);
    const T = loadTransformers();
    T.env.cacheDir = modelsDir();
    T.env.allowLocalModels = false;
    T.env.fetch = (url, opts) => network.httpFetch(String(url), opts);
    const files = {};
    const load = dtype => T.pipeline('automatic-speech-recognition', repo, {
      dtype, device: 'cpu',
      progress_callback: p => {
        if (p && p.status === 'progress' && p.total) {
          files[p.file] = [p.loaded || 0, p.total];
          const all = Object.values(files), done = all.reduce((a, f) => a + f[0], 0), tot = all.reduce((a, f) => a + f[1], 0);
          setSttState('loading', `Downloading ${info.name}: ${(done / 1e6).toFixed(0)} / ${(tot / 1e6).toFixed(0)} MB`, tot ? done / tot : 0);
        }
      }
    });
    let asr = null, lastErr = null;
    // not every conversion has every precision: take the first one that exists
    for (const dt of info.dtypes) {
      try { asr = await load(dt); break; } catch (e) { lastErr = e; if (isNetErr(e)) throw e; Object.keys(files).forEach(k => delete files[k]); }
    }
    if (!asr) throw lastErr || new Error('The speech model could not be loaded.');
    stt = asr; sttLoadedRepo = repo;
    setSttState('ready', `${info.name} ready`, 1);
    return asr;
  })();
  try { return await sttLoading; } catch (e) {
    const msg = isNetErr(e) ? `Could not download ${info.name} from huggingface.co. Check the internet connection (or proxy) and try again.` : String(e.message || e);
    setSttState('error', msg); throw new Error(msg);
  } finally { sttLoading = null; }
}
ipcMain.handle('stt:status', () => { const s = readSettings(), repo = sttRepo(s.sttModel); return { ...sttState, model: repo, downloaded: sttCached(repo), enabled: s.voiceInput === true, models: Object.entries(STT_MODELS).map(([id, m]) => ({ id, name: m.name, mb: m.mb, downloaded: sttCached(id) })) }; });
ipcMain.handle('stt:prepare', async () => { await getStt(); return { ...sttState, downloaded: true }; });
ipcMain.handle('stt:remove', async () => {
  const repo = sttRepo(readSettings().sttModel);
  if (sttLoadedRepo === repo && stt) { try { await stt.dispose(); } catch { /* ignore */ } stt = null; sttLoadedRepo = null; }
  const dir = path.join(modelsDir(), ...repo.split('/'));
  if (path.resolve(dir).startsWith(path.resolve(modelsDir()) + path.sep)) fs.rmSync(dir, { recursive: true, force: true });
  setSttState('off', 'Model removed');
  return { ...sttState, downloaded: false };
});
// audio: Float32Array, 16 kHz mono, at most a few minutes
ipcMain.handle('stt:transcribe', async (_e, arg) => {
  const raw = arg && arg.audio;
  const audio = raw instanceof Float32Array ? raw : new Float32Array(raw || []);
  if (audio.length < 1600) return { text: '' };
  if (audio.length > 16000 * 300) throw new Error('The recording is too long (more than 5 minutes).');
  const asr = await getStt();
  const s = readSettings();
  const lang = STT_LANGS.includes(arg.language) ? arg.language : (STT_LANGS.includes(s.sttLanguage) ? s.sttLanguage : 'auto');
  setSttState('busy', 'Transcribing…', 1);
  try {
    const out = await asr(audio, Object.assign({ task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 }, lang !== 'auto' ? { language: lang } : {}));
    return { text: String((Array.isArray(out) ? out.map(o => o.text).join(' ') : out.text) || '').trim() };
  } finally { setSttState('ready', `${STT_MODELS[sttLoadedRepo || sttRepo(s.sttModel)].name} ready`, 1); }
});

// cache key: the mirror holds the same weights, so vectors stay valid whichever copy was downloaded
const hashText = t => crypto.createHash('sha1').update(FALLBACK_EMB_MODEL + '\n' + t).digest('hex').slice(0, 20);
let indexing = false;
ipcMain.handle('search:status', () => ({ ...embState, model: embRepo(readSettings().embedModel), cached: Object.keys(loadEmbCache()).length, enabled: readSettings().semanticSearch === true }));
ipcMain.handle('search:prepare', async () => { await getEmbedder(); return { ...embState }; });
// docs: [{ text }] -> indexes missing texts, returns their hashes in order
ipcMain.handle('search:index', async (_e, docs) => {
  const cache = loadEmbCache();
  const list = (Array.isArray(docs) ? docs : []).map(d => String(d.text || '')).filter(Boolean);
  const hashes = list.map(hashText);
  const missing = [...new Set(hashes.map((h, i) => cache[h] ? null : i).filter(i => i !== null))];
  if (missing.length && !indexing) {
    indexing = true;
    try {
      for (let i = 0; i < missing.length; i += 16) {
        const part = missing.slice(i, i + 16);
        const vecs = await embedTexts(part.map(j => list[j]));
        part.forEach((j, k) => { cache[hashes[j]] = toB64(vecs[k]); });
        setEmbState('indexing', `Indexing ${Math.min(i + 16, missing.length)} / ${missing.length}`, Math.min(1, (i + 16) / missing.length));
        saveEmbCache();
      }
      setEmbState('ready', 'Index up to date', 1);
    } finally { indexing = false; }
  }
  return { hashes, indexed: hashes.filter(h => cache[h]).length, total: hashes.length };
});
// cosine similarity between the query and indexed documents (vectors are normalised, so dot product)
ipcMain.handle('search:query', async (_e, { query, hashes }) => {
  const cache = loadEmbCache();
  const [q] = await embedTexts([String(query || '')]);
  return (hashes || []).map(h => { const v = cache[h] && fromB64(cache[h]); if (!v) return null; let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * q[i]; return s; });
});

// ---------- about ----------
ipcMain.handle('about:info', () => ({ ...RELEASE, licenseText: loadLicenseText(), electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, platform: `${process.platform} ${process.arch}` }));
ipcMain.handle('qr:svg', async (_e, text) => {
  if (typeof text !== 'string' || text.length > 500) return null;
  return QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0b0b0cff', light: '#ffffffff' } });
});
const MAILTO = /^mailto:[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
ipcMain.handle('shell:openExternal', (_e, url) => { if (typeof url === 'string' && (/^https:\/\//.test(url) || MAILTO.test(url))) return shell.openExternal(url); return false; });
ipcMain.handle('shell:openPath', (_e, p) => { if (typeof p === 'string' && fs.existsSync(p)) return shell.openPath(p); return 'not found'; });

// ---------- files ----------
ipcMain.handle('file:save', async (_e, { content, suggestedName, filters }) => {
  const r = await dialog.showSaveDialog(win, { defaultPath: suggestedName, filters });
  if (r.canceled || !r.filePath) return null;
  if (typeof content === 'string' && content.startsWith('data:')) fs.writeFileSync(r.filePath, Buffer.from(content.split(',')[1], 'base64'));
  else fs.writeFileSync(r.filePath, content, 'utf8');
  return r.filePath;
});
ipcMain.handle('file:open', async (_e, { filters }) => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
  if (r.canceled || !r.filePaths.length) return null;
  return { path: r.filePaths[0], content: fs.readFileSync(r.filePaths[0], 'utf8') };
});
ipcMain.handle('dialog:pickFolder', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'] });
  return r.canceled || !r.filePaths.length ? null : r.filePaths[0];
});

// Optional: official Azure icon pack (download it yourself from Microsoft's "Azure architecture icons" page).
ipcMain.handle('icons:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
  if (r.canceled || !r.filePaths.length) return null;
  const s = readSettings(); s.iconFolder = r.filePaths[0]; writeSettings(s);
  return loadIcons(r.filePaths[0]);
});
ipcMain.handle('icons:load', () => { const s = readSettings(); return s.iconFolder && fs.existsSync(s.iconFolder) ? loadIcons(s.iconFolder) : []; });
function loadIcons(dir) {
  const out = [];
  const walk = (d, depth) => {
    if (depth > 4 || out.length > 1500) return;
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) walk(p, depth + 1);
      else if (f.name.toLowerCase().endsWith('.svg')) { try { const svg = fs.readFileSync(p, 'utf8'); if (svg.length < 200000) out.push({ name: f.name, svg }); } catch { /* skip */ } }
    }
  };
  walk(dir, 0);
  return out;
}

// ---------- repositories ----------
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;
function run(cmd, args, opts) {
  return new Promise(resolve => {
    execFile(cmd, args, Object.assign({ windowsHide: true, maxBuffer: 10 * 1024 * 1024 }, opts || {}), (err, stdout, stderr) => resolve({ ok: !err, code: err ? (err.code || 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), err }));
  });
}
function writeFiles(root, files) {
  const rootAbs = path.resolve(root);
  for (const f of files) {
    const rel = String(f.path || '').replace(/\\/g, '/');
    if (!rel || rel.startsWith('/') || rel.split('/').includes('..')) throw new Error('Invalid file path: ' + rel);
    const abs = path.resolve(rootAbs, rel);
    if (!abs.startsWith(rootAbs + path.sep)) throw new Error('Path outside repository: ' + rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, f.encoding === 'base64' ? Buffer.from(f.content, 'base64') : String(f.content), f.encoding === 'base64' ? undefined : 'utf8');
  }
}
// the repository is the project folder itself; `parent` + `name` is the older form
ipcMain.handle('repo:writeLocal', async (_e, { folder, parent, name, files, message }) => {
  let root;
  if (folder) root = folders.checkFolder(folder);
  else {
    if (!SAFE_NAME.test(name || '')) throw new Error('Invalid repository name');
    if (!parent || !fs.existsSync(parent)) throw new Error('Parent folder does not exist');
    root = path.join(parent, name);
  }
  const log = [];
  fs.mkdirSync(root, { recursive: true });
  writeFiles(root, files || []);
  log.push(`Wrote ${files.length} files to ${root}`);
  const git = await run('git', ['--version']);
  if (!git.ok) { log.push('Git not found on this computer: files written without version control.'); return { path: root, log }; }
  if (!fs.existsSync(path.join(root, '.git'))) {
    let r = await run('git', ['init', '-b', 'main'], { cwd: root });
    if (!r.ok) r = await run('git', ['init'], { cwd: root });
    log.push(r.ok ? 'git init' : 'git init failed: ' + r.stderr.trim());
  }
  await run('git', ['add', '-A'], { cwd: root });
  const who = await run('git', ['config', 'user.name'], { cwd: root });
  const ident = who.stdout.trim() ? [] : ['-c', `user.name=${RELEASE.productName}`, '-c', 'user.email=simulator@speedbrain.ai'];
  const c = await run('git', [...ident, 'commit', '-m', String(message || `Update from ${RELEASE.productName}`).slice(0, 200)], { cwd: root });
  log.push(c.ok ? 'Committed: ' + (c.stdout.split('\n')[0] || 'ok') : (/nothing to commit/.test(c.stdout + c.stderr) ? 'Nothing changed since the last commit.' : 'git commit failed: ' + (c.stderr || c.stdout).trim()));
  return { path: root, log };
});

async function gh(method, url, token, body) {
  const res = await network.httpFetch('https://api.github.com' + url, { method, headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'speedbrain-cloud-simulator', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
  return { status: res.status, ok: res.ok, data };
}
ipcMain.handle('repo:github', async (_e, { name, description, private: priv, files, localPath }) => {
  const token = getGithubToken();
  if (!token) throw new Error('No GitHub token configured (Settings).');
  if (!SAFE_NAME.test(name || '')) throw new Error('Invalid repository name');
  const log = [];
  const me = await gh('GET', '/user', token);
  if (!me.ok) throw new Error('GitHub authentication failed: ' + (me.data && me.data.message));
  const owner = readSettings().githubOwner || me.data.login;
  const isOrg = owner.toLowerCase() !== String(me.data.login).toLowerCase();
  let repo = await gh('GET', `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, token);
  if (repo.status === 404) {
    repo = await gh('POST', isOrg ? `/orgs/${encodeURIComponent(owner)}/repos` : '/user/repos', token, { name, description: String(description || '').slice(0, 300), private: priv !== false, auto_init: false });
    if (!repo.ok) throw new Error('Could not create repository: ' + (repo.data && repo.data.message));
    log.push('Created ' + repo.data.html_url);
  } else if (repo.ok) log.push('Using existing ' + repo.data.html_url);
  else throw new Error('GitHub: ' + (repo.data && repo.data.message));
  const full = repo.data.full_name, url = repo.data.html_url;
  // prefer pushing the local Git history when a local repository exists
  const git = await run('git', ['--version']);
  if (localPath && fs.existsSync(path.join(localPath, '.git')) && git.ok) {
    const remote = `https://github.com/${full}.git`;
    const has = await run('git', ['remote', 'get-url', 'origin'], { cwd: localPath });
    if (!has.ok) await run('git', ['remote', 'add', 'origin', remote], { cwd: localPath });
    const header = 'AUTHORIZATION: basic ' + Buffer.from('x-access-token:' + token).toString('base64');
    const viaProxy = isWin && network.envProxy() ? ['-c', 'http.sslBackend=schannel', '-c', 'http.schannelCheckRevoke=best-effort'] : [];
    const p = await run('git', [...viaProxy, '-c', 'http.extraheader=' + header, 'push', '-u', 'origin', 'HEAD:main'], { cwd: localPath });
    if (p.ok) { log.push('Pushed local history to ' + remote); return { url, log }; }
    log.push('git push failed, uploading files through the API instead: ' + (p.stderr || '').split('\n').filter(l => !/AUTHORIZATION/i.test(l))[0]);
  }
  let n = 0;
  for (const f of files || []) {
    const rel = String(f.path).replace(/\\/g, '/');
    if (rel.split('/').includes('..')) continue;
    const ep = `/repos/${full}/contents/${rel.split('/').map(encodeURIComponent).join('/')}`;
    const cur = await gh('GET', ep, token);
    const content = f.encoding === 'base64' ? f.content : Buffer.from(String(f.content), 'utf8').toString('base64');
    const r = await gh('PUT', ep, token, { message: `${cur.ok ? 'Update' : 'Add'} ${rel} (${RELEASE.productName})`, content, sha: cur.ok && cur.data ? cur.data.sha : undefined });
    if (!r.ok) log.push(`  ${rel}: ${r.data && r.data.message}`); else n++;
  }
  log.push(`Uploaded ${n} of ${(files || []).length} files.`);
  return { url, log };
});

// ---------- Azure CLI ----------
const AZ = isWin ? 'az.cmd' : 'az';
const SAFE_ARG = /^[A-Za-z0-9._\-()/:\\ ]+$/;
const quote = a => (isWin && /\s/.test(a) ? `"${a}"` : a);
ipcMain.handle('az:check', async () => {
  const v = await run(AZ, ['version', '-o', 'json'], { shell: isWin });
  if (!v.ok) return { ok: false, message: 'Azure CLI not found. Install it from https://aka.ms/azcli and run "az login".' };
  let ver = ''; try { ver = JSON.parse(v.stdout)['azure-cli']; } catch { /* ignore */ }
  const acc = await run(AZ, ['account', 'show', '-o', 'json'], { shell: isWin });
  if (!acc.ok) return { ok: false, message: `Azure CLI ${ver} found, but not signed in: run "az login" in a terminal first.` };
  let a = {}; try { a = JSON.parse(acc.stdout); } catch { /* ignore */ }
  return { ok: true, message: `Azure CLI ${ver} · signed in as ${a.user && a.user.name} · subscription ${a.name} (${a.id})` };
});
ipcMain.handle('az:run', async (_e, { action, files, project }) => {
  const s = readSettings();
  const rg = s.azResourceGroup || 'rg-sbsim-demo', loc = s.azLocation || 'germanywestcentral', stack = s.azStack || 'stack-sbsim', sub = s.azSubscription || '';
  for (const v of [rg, loc, stack, sub].filter(Boolean)) if (!/^[A-Za-z0-9._\-()]+$/.test(v)) throw new Error('Invalid Azure setting: ' + v);
  if (!['whatif', 'deploy', 'destroy'].includes(action)) throw new Error('Unknown action');
  const dir = path.join(app.getPath('userData'), 'deployments', String(project || 'sbsim').replace(/[^A-Za-z0-9._-]/g, '-'));
  fs.mkdirSync(dir, { recursive: true });
  writeFiles(dir, (files || []).filter(f => f.path.startsWith('infra/')));
  const main = path.join(dir, 'infra', 'main.bicep'), params = path.join(dir, 'infra', 'main.bicepparam');
  if (action !== 'whatif') {
    const r = await dialog.showMessageBox(win, { type: 'warning', buttons: ['Cancel', action === 'deploy' ? 'Deploy' : 'Destroy'], defaultId: 0, cancelId: 0, title: 'Confirm Azure change', message: action === 'deploy' ? `Deploy the stack "${stack}" to resource group "${rg}"?` : `Destroy the stack "${stack}" and delete every resource it manages in "${rg}"?`, detail: `Location: ${loc}${sub ? '\nSubscription: ' + sub : ''}\nThis creates or deletes real, billable Azure resources.` });
    if (r.response !== 1) return { code: -1, cancelled: true };
  }
  const subArgs = sub ? ['--subscription', sub] : [];
  const steps = [];
  if (action !== 'destroy') steps.push(['group', 'create', '--name', rg, '--location', loc, '--output', 'none', ...subArgs]);
  if (action === 'whatif') steps.push(['deployment', 'group', 'what-if', '--resource-group', rg, '--template-file', main, '--parameters', params, ...subArgs]);
  if (action === 'deploy') steps.push(['stack', 'group', 'create', '--name', stack, '--resource-group', rg, '--template-file', main, '--parameters', params, '--action-on-unmanage', 'deleteAll', '--deny-settings-mode', 'none', '--yes', ...subArgs]);
  if (action === 'destroy') steps.push(['stack', 'group', 'delete', '--name', stack, '--resource-group', rg, '--action-on-unmanage', 'deleteAll', '--yes', ...subArgs]);
  let code = 0;
  for (const args of steps) {
    if (!args.every(a => SAFE_ARG.test(a))) throw new Error('Unsafe argument');
    send('az:out', `$ az ${args.join(' ')}\n`);
    code = await new Promise(resolve => {
      const p = spawn(AZ, args.map(quote), { shell: isWin, windowsHide: true, cwd: dir });
      p.stdout.on('data', d => send('az:out', d.toString()));
      p.stderr.on('data', d => send('az:out', d.toString()));
      p.on('close', c => resolve(c == null ? 1 : c));
      p.on('error', err => { send('az:out', 'ERROR: ' + err.message + '\n'); resolve(1); });
    });
    if (code !== 0) break;
  }
  return { code };
});

// ---------- Azure connection check ----------
// Read-only Azure CLI queries for the check wizard. Every argument is validated; changes to the
// subscription (registering resource providers) need a confirmation in a native dialog.
const GUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
const LOCATION = /^[a-z0-9]{3,40}$/;
const RES_NAME = /^[A-Za-z0-9][A-Za-z0-9._()-]{0,89}$/;
const NAMESPACE = /^Microsoft\.[A-Za-z]{2,60}$/;
const azErr = t => String(t || '').split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^WARNING:/i.test(l)).slice(0, 4).join(' ').slice(0, 600);
async function azJson(args, timeout = 90000, env) {
  if (!args.every(a => SAFE_ARG.test(a))) throw new Error('Unsafe argument');
  const r = await run(AZ, [...args, '--output', 'json', '--only-show-errors'], { shell: isWin, timeout, env: Object.assign({}, process.env, env || {}) });
  const missing = (r.err && r.err.code === 'ENOENT') || /is not recognized|not found|No such file/i.test(r.stderr) && /az(\.cmd)?/i.test(r.stderr);
  if (!r.ok) return { ok: false, error: r.err && r.err.killed ? 'The Azure CLI did not answer in time.' : azErr(r.stderr) || (r.err && r.err.message) || 'Azure CLI failed', missing: !!missing };
  try { return { ok: true, data: JSON.parse(r.stdout || 'null') }; } catch { return { ok: false, error: 'Unexpected output from the Azure CLI.' }; }
}
const subArg = sub => { if (!GUID.test(String(sub || ''))) throw new Error('Choose a subscription first.'); return ['--subscription', sub]; };
ipcMain.handle('azx:run', async (_e, a) => {
  try { return await azxStep(a || {}); } catch (err) { return { ok: false, error: err.message }; }
});
async function azxStep(a) {
  switch (a.step) {
    case 'version': {
      const r = await azJson(['version']);
      return r.ok ? { ok: true, version: r.data && r.data['azure-cli'] } : r;
    }
    case 'account': {
      const r = await azJson(['account', 'show']);
      if (!r.ok) return Object.assign(r, { signedOut: /az login|Please run|login/i.test(r.error || '') });
      const d = r.data || {};
      return { ok: true, user: d.user && d.user.name, userType: d.user && d.user.type, tenantId: d.tenantId, tenantName: d.tenantDisplayName || '', subscriptionId: d.id, subscriptionName: d.name };
    }
    case 'login': {
      // opens the browser for the sign-in; the new interactive subscription picker is switched off because there is no terminal
      const r = await azJson(['login'], 300000, { AZURE_CORE_LOGIN_EXPERIENCE_V2: 'off' });
      return r.ok ? { ok: true, count: Array.isArray(r.data) ? r.data.length : 0 } : r;
    }
    case 'subscriptions': {
      const r = await azJson(['account', 'list', '--all']);
      if (!r.ok) return r;
      return { ok: true, list: (r.data || []).map(x => ({ id: x.id, name: x.name, state: x.state, tenantId: x.tenantId, isDefault: !!x.isDefault, user: x.user && x.user.name })) };
    }
    case 'roles': {
      const sub = subArg(a.sub)[1];
      const me = await azJson(['ad', 'signed-in-user', 'show']);
      const who = me.ok && me.data && GUID.test(me.data.id || '') ? me.data.id : null;
      if (!who) return { ok: false, error: 'Could not read your user object from Entra ID (' + (me.error || 'unknown') + ').' };
      const r = await azJson(['role', 'assignment', 'list', '--assignee', who, '--scope', '/subscriptions/' + sub, '--include-inherited', '--include-groups']);
      if (!r.ok) return r;
      return { ok: true, roles: (r.data || []).map(x => ({ role: x.roleDefinitionName, scope: x.scope })) };
    }
    case 'providers': {
      const r = await azJson(['provider', 'list', ...subArg(a.sub)]);
      if (!r.ok) return r;
      return { ok: true, list: (r.data || []).map(x => ({ ns: x.namespace, state: x.registrationState })) };
    }
    case 'register': {
      const list = (Array.isArray(a.namespaces) ? a.namespaces : []).filter(n => NAMESPACE.test(n));
      if (!list.length) return { ok: false, error: 'Nothing to register.' };
      const sa = subArg(a.sub);
      const c = await dialog.showMessageBox(win, { type: 'question', buttons: ['Cancel', 'Register'], defaultId: 1, cancelId: 0, title: 'Register resource providers', message: `Register ${list.length} resource provider${list.length > 1 ? 's' : ''} in your subscription?`, detail: list.join('\n') + '\n\nRegistering is free and only allows the subscription to use these services. It takes a few minutes.' });
      if (c.response !== 1) return { ok: false, cancelled: true };
      const out = [];
      for (const ns of list) { const r = await azJson(['provider', 'register', '--namespace', ns, ...sa]); out.push({ ns, ok: r.ok, error: r.error }); }
      return { ok: out.every(x => x.ok), results: out };
    }
    case 'group': {
      if (!RES_NAME.test(String(a.rg || ''))) return { ok: false, error: 'Invalid resource group name.' };
      const r = await azJson(['group', 'show', '--name', a.rg, ...subArg(a.sub)]);
      if (r.ok) return { ok: true, exists: true, location: r.data && r.data.location };
      if (/ResourceGroupNotFound|could not be found/i.test(r.error || '')) return { ok: true, exists: false };
      return r;
    }
    case 'aiquota': case 'vmquota': {
      if (!LOCATION.test(String(a.location || ''))) return { ok: false, error: 'Invalid region.' };
      const r = await azJson(a.step === 'aiquota' ? ['cognitiveservices', 'usage', 'list', '--location', a.location, ...subArg(a.sub)] : ['vm', 'list-usage', '--location', a.location, ...subArg(a.sub)]);
      if (!r.ok) return r;
      return { ok: true, list: (r.data || []).map(x => ({ name: x.name && (x.name.value || x.name), label: x.name && (x.name.localizedValue || x.name.value), used: Number(x.currentValue) || 0, limit: Number(x.limit) || 0, unit: x.unit || '' })) };
    }
    case 'aiaccounts': {
      const r = await azJson(['cognitiveservices', 'account', 'list', ...subArg(a.sub)]);
      if (!r.ok) return r;
      return { ok: true, list: (r.data || []).filter(x => ['OpenAI', 'AIServices'].includes(x.kind)).map(x => ({ name: x.name, resourceGroup: x.resourceGroup, location: x.location, kind: x.kind, endpoint: x.properties && x.properties.endpoint, keyless: !!(x.properties && x.properties.disableLocalAuth) })) };
    }
    case 'deployments': {
      if (!RES_NAME.test(String(a.rg || '')) || !RES_NAME.test(String(a.account || ''))) return { ok: false, error: 'Invalid account.' };
      const r = await azJson(['cognitiveservices', 'account', 'deployment', 'list', '--resource-group', a.rg, '--name', a.account, ...subArg(a.sub)]);
      if (!r.ok) return r;
      return { ok: true, list: (r.data || []).map(x => ({ name: x.name, model: x.properties && x.properties.model && x.properties.model.name, version: x.properties && x.properties.model && x.properties.model.version, sku: x.sku && x.sku.name, capacity: x.sku && x.sku.capacity })) };
    }
    case 'fetchkey': {
      // the key goes straight into the encrypted settings; it is never sent to the window
      if (!RES_NAME.test(String(a.rg || '')) || !RES_NAME.test(String(a.account || ''))) return { ok: false, error: 'Invalid account.' };
      const r = await azJson(['cognitiveservices', 'account', 'keys', 'list', '--resource-group', a.rg, '--name', a.account, ...subArg(a.sub)]);
      if (!r.ok) return r;
      const key = r.data && (r.data.key1 || r.data.key2);
      if (!key) return { ok: false, error: 'The account returned no key (keys may be disabled: use Entra ID).' };
      const s = readSettings(); s.keyEnc = enc(key); writeSettings(s);
      return { ok: true };
    }
    default: return { ok: false, error: 'Unknown step' };
  }
}

// Entra ID token for Azure OpenAI from the Azure CLI sign-in (no API key needed)
let aadToken = null;
async function azureToken() {
  if (aadToken && aadToken.exp - Date.now() > 120000) return aadToken.token;
  const s = readSettings();
  const r = await azJson(['account', 'get-access-token', '--resource', 'https://cognitiveservices.azure.com', ...(GUID.test(s.azSubscription || '') ? ['--subscription', s.azSubscription] : [])], 60000);
  if (!r.ok || !r.data || !r.data.accessToken) throw new Error('Could not get an Entra ID token from the Azure CLI (' + (r.error || 'no token') + '). Run the Azure connection check and sign in.');
  const exp = r.data.expires_on ? Number(r.data.expires_on) * 1000 : (Date.parse(r.data.expiresOn) || Date.now() + 30 * 60000);
  aadToken = { token: r.data.accessToken, exp };
  return aadToken.token;
}

// ---------- LLM ----------
// normalises a chat history: only user/assistant turns, starting with the user, alternating, last one from the user
function chatMessages(history, user) {
  const out = [];
  (Array.isArray(history) ? history : []).forEach(m => {
    if (!m || !['user', 'assistant'].includes(m.role)) return;
    const content = String(m.content || '').slice(0, 30000);
    if (!content) return;
    if (out.length && out[out.length - 1].role === m.role) out[out.length - 1].content += '\n\n' + content;
    else out.push({ role: m.role, content });
  });
  if (user) { if (out.length && out[out.length - 1].role === 'user') out[out.length - 1].content += '\n\n' + user; else out.push({ role: 'user', content: String(user) }); }
  while (out.length && out[0].role !== 'user') out.shift();
  return out.length ? out : [{ role: 'user', content: '' }];
}
// `messages` (chat history: [{role:'user'|'assistant', content}]) or a single `user` prompt.
// The answers are JSON; the renderer reads them with src/llmjson.js (repairs, completes and re-asks when needed).
const LLM_MAX_TOKENS = 16000;
// images: [{ folder, rel }] from a project folder (whiteboards); added to the last user message.
// A model that does not read images gets the request again without them.
function withImages(msgs, imgs, provider) {
  if (!imgs.length || !msgs.length) return msgs;
  const out = msgs.slice(), last = out[out.length - 1];
  if (last.role !== 'user') return msgs;
  const text = typeof last.content === 'string' ? last.content : '';
  out[out.length - 1] = provider === 'anthropic'
    ? { role: 'user', content: imgs.map(i => ({ type: 'image', source: { type: 'base64', media_type: i.mediaType, data: i.data } })).concat([{ type: 'text', text }]) }
    : { role: 'user', content: [{ type: 'text', text }].concat(imgs.map(i => ({ type: 'image_url', image_url: { url: `data:${i.mediaType};base64,${i.data}` } }))) };
  return out;
}
const imageRefused = m => /image|vision|multimodal|content.*(type|block)|does not support|not supported|invalid.*content/i.test(String(m || ''));
ipcMain.handle('llm:chat', async (_e, { system, user, messages: history, maxTokens, images }) => {
  const imgs = (Array.isArray(images) ? images : []).slice(0, 3).map(i => { try { return folders.imageFor(i.folder, i.rel); } catch { return null; } }).filter(Boolean);
  try { return await llmCall({ system, user, history, maxTokens, imgs }); }
  catch (e) {
    if (!imgs.length || !imageRefused(e.message)) throw e;
    const note = '\n\n[The whiteboard images were left out: the model does not read images. Use the text description of the boards.]';
    return llmCall({ system, user: user ? user + note : user, history: user ? history : appendNote(history, note), maxTokens, imgs: [] });
  }
});
function appendNote(history, note) { const h = (history || []).slice(); const i = h.length - 1; if (i >= 0 && h[i].role === 'user') h[i] = { role: 'user', content: String(h[i].content) + note }; return h; }
// ---------- Anthropic prompt caching ----------
// The system prompt (the instructions of an agent; context such as the map goes into the messages) gets an explicit
// breakpoint with the TTL from Settings (5 minutes or 1 hour). The conversation uses automatic caching: the top-level
// cache_control puts a breakpoint on the last block and moves it forward as the chat grows, so every turn reads the
// earlier turns from the cache. Prompts shorter than the model's minimum (512-4096 tokens) run uncached without error.
// A 1-hour entry comes before the 5-minute entries, as the API requires.
let cacheRefused = false;               // the API refused cache_control once: ask without it for this run
const usage = { requests: 0, input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0, model: '', last: null };
function anthropicBody(s, { system, messages, max }) {
  const body = { model: s.model || 'claude-sonnet-5-5', max_tokens: max, messages };
  const caching = s.promptCache !== false && !cacheRefused;
  if (system) body.system = caching ? [{ type: 'text', text: String(system), cache_control: s.promptCacheTtl === '1h' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' } }] : String(system);
  if (caching) body.cache_control = { type: 'ephemeral' };
  return body;
}
function countUsage(model, u) {
  if (!u) return;
  const cc = u.cache_creation || {};
  const w1h = Number(cc.ephemeral_1h_input_tokens) || 0;
  const w5m = cc.ephemeral_5m_input_tokens != null ? Number(cc.ephemeral_5m_input_tokens) || 0 : Math.max(0, (Number(u.cache_creation_input_tokens) || 0) - w1h);
  const last = { input: Number(u.input_tokens) || 0, cacheRead: Number(u.cache_read_input_tokens) || 0, cacheWrite5m: w5m, cacheWrite1h: w1h, output: Number(u.output_tokens) || 0, at: Date.now() };
  usage.requests++; usage.model = model; usage.last = last;
  for (const k of ['input', 'cacheRead', 'cacheWrite5m', 'cacheWrite1h', 'output']) usage[k] += last[k];
}
ipcMain.handle('llm:usage', () => Object.assign({}, usage, { cacheRefused }));

async function llmCall({ system, user, history, maxTokens, imgs }) {
  const s = readSettings();
  const provider = s.provider || 'anthropic';
  const entra = provider === 'azure' && s.azureAuth === 'entra';
  let max = Math.min(LLM_MAX_TOKENS, Math.max(64, Number(maxTokens) || 4000));
  if (provider === 'local') return localCall(s, { system, user, history, max, imgs });
  const key = entra ? null : getKey();
  if (!key && !entra) throw new Error('No API key configured. Open Settings and add one.');
  let res, data;
  if (provider === 'anthropic') {
    // an answer cut off by the token budget is requested again with a larger budget (JSON must arrive complete)
    for (let attempt = 0; ; attempt++) {
      const body = anthropicBody(s, { system, messages: withImages(chatMessages(history, user), imgs, 'anthropic'), max });
      const send = b => network.httpFetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
        body: JSON.stringify(b)
      });
      res = await send(body);
      data = await res.json();
      // an API (or gateway) that does not know cache_control: once more without caching, and remember it
      if (!res.ok && res.status === 400 && body.cache_control && /cache_control|cache control|ttl|Extra inputs/i.test(data?.error?.message || '')) {
        cacheRefused = true;
        res = await send(anthropicBody(s, { system, messages: body.messages, max }));
        data = await res.json();
      }
      if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
      countUsage(body.model, data.usage);
      const text = (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('\n');
      if (data.stop_reason !== 'max_tokens' || attempt >= 2 || max >= LLM_MAX_TOKENS) return text;
      max = Math.min(LLM_MAX_TOKENS, max * 2);
    }
  }
  const messages = [{ role: 'system', content: system }, ...withImages(chatMessages(history, user), imgs, 'openai')];
  if (provider === 'openai') {
    res = await network.httpFetch('https://api.openai.com/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify({ model: s.model || 'gpt-4o', messages, response_format: { type: 'json_object' } }) });
  } else if (provider === 'azure') {
    if (!s.azureEndpoint || !s.azureDeployment) throw new Error('Azure OpenAI endpoint and deployment are required.');
    const base = s.azureEndpoint.replace(/\/+$/, '');
    const url = `${base}/openai/deployments/${encodeURIComponent(s.azureDeployment)}/chat/completions?api-version=${encodeURIComponent(s.azureApiVersion || '2024-10-21')}`;
    const auth = entra ? { authorization: 'Bearer ' + await azureToken() } : { 'api-key': key };
    res = await network.httpFetch(url, { method: 'POST', headers: Object.assign({ 'content-type': 'application/json' }, auth), body: JSON.stringify({ messages, response_format: { type: 'json_object' } }) });
  } else throw new Error('Unknown provider ' + provider);
  data = await res.json();
  if (!res.ok) throw new Error(data?.error?.message || `HTTP ${res.status}`);
  return data.choices?.[0]?.message?.content || '';
}

// ---------- local AI (OpenAI-compatible server: Ollama, LM Studio, vLLM, llama.cpp, LocalAI…) ----------
// Called without the company proxy by default (localhost or a machine in the LAN). JSON mode is asked for;
// servers that do not know it get the request again without it (src/llmjson.js reads the answer either way).
const localBase = s => String(s.localUrl || 'http://localhost:11434/v1').replace(/\/+$/, '');
const localKey = s => (s.localKeyEnc ? dec(s.localKeyEnc) : '');
function localFetch(s, url, opts) { return (s.localDirect === false ? network.httpFetch : network.directFetch)(url, opts); }
async function localCall(s, { system, user, history, max, imgs }) {
  const model = String(s.model || '').trim();
  if (!model) throw new Error('Choose the model of the local AI server in Settings (for example llama3.1:8b or qwen2.5:14b).');
  const messages = [{ role: 'system', content: system }, ...withImages(chatMessages(history, user), imgs, 'openai')];
  const headers = { 'content-type': 'application/json' };
  if (localKey(s)) headers.authorization = 'Bearer ' + localKey(s);
  const send = async json => {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 10 * 60 * 1000);
    try {
      const body = Object.assign({ model, messages, max_tokens: max, temperature: 0.2, stream: false }, json ? { response_format: { type: 'json_object' } } : {});
      const res = await localFetch(s, localBase(s) + '/chat/completions', { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
      const text = await res.text();
      let data = null; try { data = JSON.parse(text); } catch { /* not JSON */ }
      return { res, data, text };
    } catch (e) {
      const hint = network.explain(e.message);
      throw new Error(`The local AI server at ${localBase(s)} did not answer: ${e.name === 'AbortError' ? 'no answer within 10 minutes' : e.message}${hint ? ' ' + hint : ''}`);
    } finally { clearTimeout(timer); }
  };
  let r = await send(true);
  if (!r.res.ok && /response_format|json_object|json_schema|grammar/i.test(r.text)) r = await send(false);
  if (!r.res.ok) {
    const msg = (r.data && (r.data.error && (r.data.error.message || r.data.error))) || r.text.slice(0, 300) || `HTTP ${r.res.status}`;
    throw new Error(r.res.status === 404 && /model/i.test(String(msg)) ? `The local server does not know the model "${model}". ${msg}` : String(msg));
  }
  return r.data?.choices?.[0]?.message?.content || '';
}
// the models the local server offers (OpenAI /models; Ollama also /api/tags)
ipcMain.handle('llm:localModels', async (_e, o) => {
  const s = Object.assign({}, readSettings(), o && o.url ? { localUrl: String(o.url) } : {}, o && 'direct' in o ? { localDirect: o.direct !== false } : {});
  if (!/^https?:\/\//i.test(localBase(s))) throw new Error('The address of the local model must start with http:// or https://');
  const headers = localKey(s) ? { authorization: 'Bearer ' + localKey(s) } : {};
  const get = async url => { const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000); try { const r = await localFetch(s, url, { headers, signal: ctl.signal }); return r.ok ? r.json() : null; } finally { clearTimeout(t); } };
  try {
    const d = await get(localBase(s) + '/models');
    let ids = (d && Array.isArray(d.data) ? d.data.map(m => m.id) : []).filter(Boolean);
    if (!ids.length) { const t = await get(localBase(s).replace(/\/v1$/, '') + '/api/tags').catch(() => null); ids = (t && Array.isArray(t.models) ? t.models.map(m => m.name || m.model) : []).filter(Boolean); }
    return { ok: true, models: Array.from(new Set(ids)).sort() };
  } catch (e) {
    const hint = network.explain(e.message);
    return { ok: false, error: (e.name === 'AbortError' ? 'No answer within 8 seconds.' : e.message) + (hint ? ' ' + hint : '') };
  }
});
