// BreachLab - project folders (main process).
// Every project has a folder: <projects root>\<repository name>. It holds the user's material (notes, PDFs,
// presentations, e-mails…), the whiteboards and the generated repository. The renderer works only with paths
// inside a registered project folder; every relative path is checked here.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const X = require('./extract');

const SUBDIRS = ['notes', 'whiteboards', 'material'];
const SKIP_DIRS = new Set(['.git', 'node_modules', '.breachlab', '.venv', 'venv', '__pycache__', '.vs', '.idea']);
const EXEC_EXT = new Set(['.exe', '.bat', '.cmd', '.com', '.ps1', '.psm1', '.vbs', '.vbe', '.js', '.jse', '.wsf', '.wsh', '.msi', '.msp', '.scr', '.lnk', '.hta', '.jar', '.cpl', '.reg', '.pif', '.application', '.appref-ms', '.url', '.sh']);
const MAX_EDIT = 10 * 1024 * 1024;
const MAX_IMPORT = 400 * 1024 * 1024;
const MAX_LIST = 5000;
const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

function register({ ipcMain, dialog, shell, app, readSettings, writeSettings, getWin, send }) {
  const defaultRoot = () => path.join(app.getPath('documents'), 'BreachLab', 'Projects');
  const root = () => { const s = readSettings(); return s.projectsRoot && path.isAbsolute(s.projectsRoot) ? s.projectsRoot : defaultRoot(); };
  const norm = p => path.resolve(String(p || '')).replace(/[\\/]+$/, '');
  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const within = (child, parent) => { const c = norm(child), p = norm(parent); return same(c, p) || (process.platform === 'win32' ? c.toLowerCase().startsWith(p.toLowerCase() + path.sep) : c.startsWith(p + path.sep)); };

  // folders outside the projects root that the user chose or that held an existing repository
  const known = () => (readSettings().knownFolders || []).filter(f => typeof f === 'string');
  function remember(folder) {
    const s = readSettings(), f = norm(folder);
    if (within(f, root())) return;
    s.knownFolders = Array.from(new Set((s.knownFolders || []).concat([f]))).slice(-200);
    writeSettings(s);
  }
  function allowed(folder) {
    if (!folder || typeof folder !== 'string' || !path.isAbsolute(folder)) return false;
    const f = norm(folder);
    if (same(f, norm(root()))) return false;              // the root itself is not a project
    return within(f, root()) || known().some(k => same(norm(k), f));
  }
  function checkFolder(folder) {
    if (!allowed(folder)) throw new Error('Not a project folder: ' + folder);
    if (!fs.existsSync(folder)) throw new Error('The project folder does not exist any more: ' + folder);
    return norm(folder);
  }
  // a path inside the project folder; no absolute paths, no "..", no links leading out
  function inFolder(folder, rel) {
    const f = checkFolder(folder);
    const r = String(rel == null ? '' : rel).replace(/\\/g, '/').replace(/^\/+/, '');
    if (r.split('/').some(seg => seg === '..') || path.isAbsolute(r)) throw new Error('Invalid path: ' + rel);
    const abs = path.resolve(f, r);
    if (!within(abs, f)) throw new Error('Path outside the project folder: ' + rel);
    if (fs.existsSync(abs)) { const real = fs.realpathSync(abs); if (!within(real, fs.realpathSync(f))) throw new Error('Path leads outside the project folder: ' + rel); }
    return abs;
  }
  const relOf = (folder, abs) => path.relative(folder, abs).split(path.sep).join('/');
  const folderSlug = s => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/[^\w\s.-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '').slice(0, 80) || 'project';
  function uniqueDir(parent, base) {
    let n = 1, name = base;
    while (fs.existsSync(path.join(parent, name))) name = `${base}-${++n}`;
    return path.join(parent, name);
  }
  function uniqueFile(dir, name) {
    const ext = name.toLowerCase().endsWith('.board.json') ? '.board.json' : path.extname(name);
    const stem = name.slice(0, name.length - ext.length);
    let n = 1, cand = name;
    while (fs.existsSync(path.join(dir, cand))) cand = `${stem} (${++n})${ext}`;
    return path.join(dir, cand);
  }
  function prepare(folder, id) {
    SUBDIRS.forEach(d => fs.mkdirSync(path.join(folder, d), { recursive: true }));
    if (id) { fs.mkdirSync(path.join(folder, '.breachlab'), { recursive: true }); fs.writeFileSync(path.join(folder, '.breachlab', 'project-id'), String(id)); }
  }
  // a project folder the user renamed or moved inside the root is found again by its id
  function findById(id) {
    if (!id || !fs.existsSync(root())) return null;
    for (const d of fs.readdirSync(root(), { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      try { if (fs.readFileSync(path.join(root(), d.name, '.breachlab', 'project-id'), 'utf8').trim() === String(id)) return path.join(root(), d.name); } catch { /* none */ }
    }
    return null;
  }

  ipcMain.handle('pf:root', () => ({ root: root(), isDefault: !readSettings().projectsRoot, defaultRoot: defaultRoot() }));
  ipcMain.handle('pf:setRoot', async (_e, reset) => {
    let next = null;
    if (!reset) {
      const r = await dialog.showOpenDialog(getWin(), { title: 'Folder for new projects', defaultPath: root(), properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths.length) return null;
      next = r.filePaths[0];
    }
    // projects that already live in the old root stay reachable
    const s = readSettings(), old = root();
    if (fs.existsSync(old)) s.knownFolders = Array.from(new Set((s.knownFolders || []).concat(fs.readdirSync(old, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => path.join(old, d.name))))).slice(-400);
    if (next) s.projectsRoot = next; else delete s.projectsRoot;
    writeSettings(s);
    return root();
  });

  // ensure({ id, folder, name, adopt }) -> { folder, created }
  ipcMain.handle('pf:ensure', (_e, o) => {
    o = o || {};
    if (o.folder && allowed(o.folder) && fs.existsSync(o.folder)) { prepare(o.folder, o.id); return { folder: norm(o.folder), created: false }; }
    const moved = findById(o.id);
    if (moved) { prepare(moved, o.id); return { folder: moved, created: false, moved: true }; }
    // an existing local repository of this project becomes its folder
    if (o.adopt && path.isAbsolute(o.adopt) && fs.existsSync(o.adopt) && (fs.existsSync(path.join(o.adopt, '.git')) || fs.existsSync(path.join(o.adopt, 'project.sbproj.json')))) {
      remember(o.adopt); prepare(o.adopt, o.id); return { folder: norm(o.adopt), created: false, adopted: true };
    }
    fs.mkdirSync(root(), { recursive: true });
    const folder = uniqueDir(root(), folderSlug(o.name));
    fs.mkdirSync(folder, { recursive: true });
    prepare(folder, o.id);
    return { folder, created: true };
  });
  // use another existing folder for this project (chosen by the user in a dialog)
  ipcMain.handle('pf:choose', async (_e, o) => {
    const r = await dialog.showOpenDialog(getWin(), { title: 'Project folder', defaultPath: (o && o.folder) || root(), properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return null;
    const f = norm(r.filePaths[0]);
    if (same(f, norm(root()))) throw new Error('Choose a folder inside the projects folder, not the projects folder itself.');
    if (same(f + path.sep, path.parse(f).root) || same(f, norm(path.parse(f).root)) || same(f, norm(app.getPath('home'))) || same(f, norm(app.getPath('documents'))) || same(f, norm(app.getPath('desktop'))))
      throw new Error('Choose a folder for this project, not a whole drive or a personal folder such as Documents or Desktop.');
    remember(f); prepare(f, o && o.id);
    return f;
  });
  // rename the project folder (= repository name)
  ipcMain.handle('pf:rename', (_e, { folder, name }) => {
    const f = checkFolder(folder);
    if (!SAFE_NAME.test(String(name || ''))) throw new Error('Use letters, digits, dot, dash or underscore for the folder name.');
    const dest = path.join(path.dirname(f), name);
    if (same(dest, f)) return f;
    if (fs.existsSync(dest)) throw new Error('A folder with this name already exists: ' + dest);
    fs.renameSync(f, dest);
    if (!within(dest, root())) remember(dest);
    return dest;
  });

  // ------------------------------------------------------------------ listing and files
  ipcMain.handle('pf:list', (_e, { folder }) => {
    const f = checkFolder(folder);
    const out = [];
    const walk = (dir, depth) => {
      if (depth > 8 || out.length >= MAX_LIST) return;
      let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      ents.sort((a, b) => (b.isDirectory() - a.isDirectory()) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
      for (const d of ents) {
        if (out.length >= MAX_LIST) return;
        if (d.isSymbolicLink()) continue;
        const abs = path.join(dir, d.name);
        if (d.isDirectory()) {
          if (SKIP_DIRS.has(d.name)) continue;
          out.push({ rel: relOf(f, abs), name: d.name, dir: true, depth });
          walk(abs, depth + 1);
        } else if (d.isFile()) {
          let st; try { st = fs.statSync(abs); } catch { continue; }
          if (/^~\$|\.tmp$/i.test(d.name)) continue;   // Office lock files
          out.push({ rel: relOf(f, abs), name: d.name, dir: false, depth, size: st.size, mtime: st.mtimeMs, kind: X.kindOf(abs) });
        }
      }
    };
    walk(f, 0);
    return { folder: f, items: out, truncated: out.length >= MAX_LIST };
  });
  ipcMain.handle('pf:read', (_e, { folder, rel }) => {
    const abs = inFolder(folder, rel);
    const st = fs.statSync(abs);
    if (st.size > MAX_EDIT) throw new Error('The file is too large for the editor (' + Math.round(st.size / 1048576) + ' MB). Open it with its own program.');
    const buf = fs.readFileSync(abs);
    const k = X.kindOf(abs);
    if (!['text', 'whiteboard'].includes(k) && !X.looksText(buf)) throw new Error('This is not a text file. Open it with its own program.');
    const d = X.decodeText(buf);
    return { text: d.text, encoding: d.encoding, eol: /\r\n/.test(d.text) ? 'crlf' : 'lf', mtime: st.mtimeMs, size: st.size };
  });
  ipcMain.handle('pf:write', (_e, { folder, rel, text, encoding, expectMtime, create }) => {
    let abs = inFolder(folder, rel);
    if (create && fs.existsSync(abs)) abs = uniqueFile(path.dirname(abs), path.basename(abs));
    if (expectMtime && fs.existsSync(abs)) { const m = fs.statSync(abs).mtimeMs; if (Math.abs(m - expectMtime) > 1) return { conflict: true, mtime: m }; }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const tmp = abs + '.~sbtmp';
    fs.writeFileSync(tmp, X.encodeText(String(text == null ? '' : text), encoding || 'utf8'));
    fs.renameSync(tmp, abs);
    return { rel: relOf(checkFolder(folder), abs), mtime: fs.statSync(abs).mtimeMs };
  });
  ipcMain.handle('pf:writeBinary', (_e, { folder, rel, base64 }) => {
    const abs = inFolder(folder, rel);
    if (!/\.(png|svg)$/i.test(abs)) throw new Error('Only PNG and SVG images are written here.');
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, Buffer.from(String(base64 || ''), 'base64'));
    return { rel: relOf(checkFolder(folder), abs) };
  });
  ipcMain.handle('pf:mkdir', (_e, { folder, rel }) => { const abs = inFolder(folder, rel); fs.mkdirSync(abs, { recursive: true }); return relOf(checkFolder(folder), abs); });
  ipcMain.handle('pf:renameFile', (_e, { folder, rel, name }) => {
    const abs = inFolder(folder, rel);
    if (!name || /[\\/:*?"<>|]/.test(name) || name === '.' || name === '..') throw new Error('Invalid file name.');
    const dest = path.join(path.dirname(abs), name);
    inFolder(folder, relOf(checkFolder(folder), dest));
    if (fs.existsSync(dest) && !same(dest, abs)) throw new Error('A file with this name already exists.');
    fs.renameSync(abs, dest);
    return relOf(checkFolder(folder), dest);
  });
  ipcMain.handle('pf:trash', async (_e, { folder, rel }) => {
    const abs = inFolder(folder, rel);
    if (same(norm(abs), checkFolder(folder))) throw new Error('The project folder itself cannot be deleted here.');
    await shell.trashItem(abs);
    return true;
  });
  // open a file with its program; programs and scripts are only shown in Explorer, never started
  ipcMain.handle('pf:open', (_e, { folder, rel, reveal }) => {
    const abs = rel ? inFolder(folder, rel) : checkFolder(folder);
    if (reveal || EXEC_EXT.has(path.extname(abs).toLowerCase())) { shell.showItemInFolder(abs); return 'revealed'; }
    return shell.openPath(abs);
  });

  // ------------------------------------------------------------------ import (dialog or drag and drop)
  function copyInto(folder, destDir, src, count) {
    const st = fs.lstatSync(src);
    if (st.isSymbolicLink()) return [];
    if (st.isDirectory()) {
      if (SKIP_DIRS.has(path.basename(src))) return [];
      const d = uniqueDir(destDir, path.basename(src));
      fs.mkdirSync(d, { recursive: true });
      return fs.readdirSync(src).flatMap(n => (count.n < 2000 ? copyInto(folder, d, path.join(src, n), count) : []));
    }
    if (!st.isFile()) return [];
    if (st.size > MAX_IMPORT) throw new Error(`${path.basename(src)} is larger than ${MAX_IMPORT / 1048576} MB.`);
    // a file that is already in this folder is not copied again
    if (within(src, folder)) return [relOf(folder, src)];
    const dest = uniqueFile(destDir, path.basename(src));
    fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
    count.n++;
    return [relOf(folder, dest)];
  }
  function importPaths(folder, paths, sub) {
    const f = checkFolder(folder);
    const destDir = inFolder(f, sub || 'material');
    fs.mkdirSync(destDir, { recursive: true });
    const count = { n: 0 };
    const out = [];
    for (const p of (paths || []).slice(0, 500)) {
      if (typeof p !== 'string' || !path.isAbsolute(p) || !fs.existsSync(p)) continue;
      out.push(...copyInto(f, destDir, p, count));
    }
    return out;
  }
  ipcMain.handle('pf:import', (_e, { folder, paths, sub }) => importPaths(folder, paths, sub));
  ipcMain.handle('pf:importDialog', async (_e, { folder, sub }) => {
    checkFolder(folder);
    const r = await dialog.showOpenDialog(getWin(), { title: 'Add files to the project folder', properties: ['openFile', 'multiSelections'] });
    if (r.canceled || !r.filePaths.length) return [];
    return importPaths(folder, r.filePaths, sub);
  });

  // ------------------------------------------------------------------ text of the files (cached)
  const mem = new Map();
  const cacheDir = () => path.join(app.getPath('userData'), 'extract-cache');
  async function textOf(abs) {
    const st = fs.statSync(abs);
    const key = crypto.createHash('sha1').update(`${abs}|${st.size}|${st.mtimeMs}`).digest('hex');
    if (mem.has(key)) return mem.get(key);
    const file = path.join(cacheDir(), key + '.json');
    let r = null;
    try { r = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* not cached */ }
    if (!r) {
      r = await X.extract(abs);
      if (!['text', 'whiteboard'].includes(r.kind)) { try { fs.mkdirSync(cacheDir(), { recursive: true }); fs.writeFileSync(file, JSON.stringify(r)); } catch { /* cache is optional */ } }
    }
    mem.set(key, r);
    if (mem.size > 400) mem.delete(mem.keys().next().value);
    return r;
  }
  function filesOf(f) {
    const out = [];
    const walk = (dir, depth) => {
      if (depth > 8 || out.length >= MAX_LIST) return;
      let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const d of ents) {
        const abs = path.join(dir, d.name);
        if (d.isSymbolicLink()) continue;
        if (d.isDirectory()) { if (!SKIP_DIRS.has(d.name)) walk(abs, depth + 1); }
        else if (d.isFile() && !/^~\$|\.~sbtmp$/i.test(d.name)) { try { const st = fs.statSync(abs); out.push({ abs, rel: relOf(f, abs), size: st.size, mtime: st.mtimeMs, kind: X.kindOf(abs) }); } catch { /* gone */ } }
      }
    };
    walk(f, 0);
    return out;
  }
  const readable = x => ['text', 'whiteboard', 'email', 'outlook', 'word', 'powerpoint', 'excel', 'pdf'].includes(x.kind) || (x.kind === 'other' && x.size < 2 * 1024 * 1024);

  // the text the AI reads from a file (PDF, Office, e-mail…)
  ipcMain.handle('pf:extract', async (_e, { folder, rel }) => {
    const abs = inFolder(folder, rel);
    const r = await textOf(abs);
    return { kind: r.kind, text: r.text || '', error: r.error || '' };
  });
  // find in files: plain text or regular expression, also inside Word, PowerPoint, Excel, PDF and e-mails
  ipcMain.handle('pf:search', async (_e, { folder, query, regex, caseSensitive, wholeWord }) => {
    const f = checkFolder(folder);
    const q = String(query || ''); if (!q) return { hits: [], files: 0 };
    let re;
    try {
      const src = regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      re = new RegExp(wholeWord ? `\\b(?:${src})\\b` : src, caseSensitive ? 'g' : 'gi');
    } catch (e) { throw new Error('Invalid regular expression: ' + e.message); }
    const hits = []; let files = 0;
    for (const x of filesOf(f)) {
      if (hits.length >= 1000) break;
      if (!readable(x)) continue;
      const r = await textOf(x.abs).catch(() => null);
      if (!r || !r.text) continue;
      let any = false;
      const lines = r.text.split(/\r?\n/);
      for (let i = 0; i < lines.length && hits.length < 1000; i++) {
        re.lastIndex = 0;
        const m = re.exec(lines[i]);
        if (m) { any = true; const off = Math.max(0, m.index - 24); hits.push({ rel: x.rel, kind: x.kind, line: i + 1, col: m.index + 1, len: m[0].length, text: lines[i].slice(off, m.index + m[0].length + 120), offset: off }); }
      }
      if (any) files++;
    }
    return { hits, files, truncated: hits.length >= 1000 };
  });

  // ------------------------------------------------------------------ context for the AI agents
  const STOP = new Set('the and for with that this from what which have has are was were will would should could into about your you our their them they then than also only into over under when where while who whom how not but can may must per via der die das und oder mit für von den dem des ein eine einer eines ist sind war wird werden auf aus bei nach über unter wie was wer wo als auch nur nicht noch zum zur im am an es sie er wir ihr ich du bitte'.split(' '));
  const words = s => (String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9äöüß][a-z0-9äöüß_-]{2,}/g) || []).filter(w => !STOP.has(w));
  function chunks(text, size) {
    const out = []; let cur = '';
    for (const para of String(text).split(/\n{2,}|(?=\n#{1,6} )/)) {
      if (!para) continue;
      if (cur && (cur.length + para.length) > size) { out.push(cur); cur = ''; }
      if (para.length > size * 1.5) { for (let i = 0; i < para.length; i += size) out.push(para.slice(i, i + size)); continue; }
      cur += (cur ? '\n\n' : '') + para;
    }
    if (cur.trim()) out.push(cur);
    return out;
  }
  // context({ folder, query, budget, include: [rel] }) -> { files, excerpts, boards }
  ipcMain.handle('pf:context', async (_e, { folder, query, budget, include }) => {
    const f = checkFolder(folder);
    budget = Math.max(2000, Math.min(60000, Number(budget) || 20000));
    const all = filesOf(f).sort((a, b) => b.mtime - a.mtime);
    const files = all.slice(0, 300).map(x => ({ rel: x.rel, kind: x.kind, size: x.size, modified: new Date(x.mtime).toISOString().slice(0, 16).replace('T', ' ') }));
    const boards = [];
    for (const x of all.filter(a => a.kind === 'whiteboard').slice(0, 8)) {
      const r = await textOf(x.abs).catch(() => null);
      const png = x.rel.replace(/\.board\.json$/i, '.png');
      boards.push({ rel: x.rel, description: r ? String(r.text).slice(0, 3000) : '', image: fs.existsSync(path.join(f, png)) ? png : null });
    }
    // documents, ranked by how well their chunks match the question
    const docs = [];
    for (const x of all.filter(a => readable(a) && a.kind !== 'whiteboard').slice(0, 400)) {
      const r = await textOf(x.abs).catch(() => null);
      if (r && r.text && r.text.trim()) docs.push({ x, text: r.text });
      else if (r && r.error) docs.push({ x, text: '', error: r.error });
    }
    const q = words(query);
    const pieces = [];
    docs.forEach(d => chunks(d.text, 1400).forEach((c, i) => pieces.push({ rel: d.x.rel, kind: d.x.kind, i, text: c, w: words(c + ' ' + d.x.rel.replace(/[/_.-]/g, ' ')) })));
    const df = {}; pieces.forEach(p => new Set(p.w).forEach(w => { df[w] = (df[w] || 0) + 1; }));
    const N = pieces.length || 1;
    pieces.forEach(p => {
      const tf = {}; p.w.forEach(w => { tf[w] = (tf[w] || 0) + 1; });
      p.score = q.reduce((s, w) => s + (tf[w] ? (1 + Math.log(tf[w])) * Math.log(1 + N / (df[w] || 1)) : 0), 0) / Math.sqrt(1 + p.w.length / 200);
      if (q.some(w => p.rel.toLowerCase().includes(w))) p.score += 1.5;
    });
    const picked = []; let used = 0;
    const take = p => { if (used + p.text.length > budget) return false; picked.push(p); used += p.text.length; return true; };
    // files the user named first (up to half of the budget), then the best matches, then the start of each file
    const inc = new Set((include || []).map(String));
    pieces.filter(p => inc.has(p.rel)).forEach(p => { if (used < budget / 2) take(p); });
    pieces.filter(p => p.score > 0 && !picked.includes(p)).sort((a, b) => b.score - a.score).forEach(p => take(p));
    if (used < budget * 0.6) pieces.filter(p => p.i === 0 && !picked.includes(p)).forEach(p => take(Object.assign({}, p, { text: p.text.slice(0, 900) })));
    const order = new Map(); picked.forEach(p => { if (!order.has(p.rel)) order.set(p.rel, []); order.get(p.rel).push(p); });
    const excerpts = Array.from(order, ([rel, ps]) => ({ rel, kind: ps[0].kind, text: ps.sort((a, b) => a.i - b.i).map(p => p.text).join('\n[…]\n') }));
    const unreadable = docs.filter(d => d.error).map(d => ({ rel: d.x.rel, error: d.error }));
    return { folder: f, files, excerpts, boards, unreadable, totalFiles: all.length };
  });
  // image of a whiteboard (or another image in the folder) for models that read images
  function imageFor(folder, rel) {
    const abs = inFolder(folder, rel);
    const ext = path.extname(abs).toLowerCase();
    const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }[ext];
    if (!type) return null;
    const st = fs.statSync(abs);
    if (st.size > 4.5 * 1024 * 1024) return null;
    return { mediaType: type, data: fs.readFileSync(abs).toString('base64'), name: path.basename(abs) };
  }

  // ------------------------------------------------------------------ watching the active folder
  let watcher = null, watched = null, timer = null;
  ipcMain.handle('pf:watch', (_e, folder) => {
    if (watcher) { try { watcher.close(); } catch { /* closed */ } watcher = null; watched = null; }
    if (!folder) return false;
    const f = checkFolder(folder);
    try {
      watcher = fs.watch(f, { recursive: true }, (_ev, file) => {
        const n = String(file || '');
        if (/(^|[\\/])(\.git|\.breachlab|node_modules)([\\/]|$)|\.~sbtmp$|^~\$/.test(n)) return;
        clearTimeout(timer);
        timer = setTimeout(() => send('pf:changed', { folder: f, file: n.split(path.sep).join('/') }), 350);
      });
      watcher.on('error', () => { /* folder removed */ });
      watched = f;
    } catch { watcher = null; }
    return !!watcher;
  });

  return { root, allowed, inFolder, imageFor, checkFolder, watched: () => watched };
}

module.exports = { register, SUBDIRS };
