// BreachLab - the project folder in the UI.
// Every project has a folder (Documents\BreachLab\Projects\<repository name>, see folders.js). This module creates
// it for new and older projects, shows it in the inspector tab "Files" (tree, filter, import by dialog or drag and
// drop, new notes and whiteboards) and gives the AI agents the relevant material from it.
(function () {
  'use strict';
  const SB = window.SB, core = SB.core, S = core.S, bus = SB.bus;
  const $ = s => document.querySelector(s);
  const esc = core.esc;
  const L = (x, v) => (SB.i18n ? SB.i18n.t(x, v) : x.replace(/\{(\w+)\}/g, (a, k) => (v && v[k] != null ? v[k] : a)));
  const host = () => window.host;
  const has = () => !!(window.host && window.host.pf);

  const st = { folder: null, pid: null, items: [], open: new Set(['material', 'notes', 'whiteboards']), q: '', sel: null, err: '', pinned: null, flash: new Set() };
  let ensuring = null;

  // ------------------------------------------------------------------ icons
  const P = {
    folder: '<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v9A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z"/>',
    file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
    text: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 15h6M9 18h4"/>',
    note: '<path d="M5 4h14v16H5z"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    whiteboard: '<rect x="3" y="4" width="18" height="13" rx="1.5"/><path d="M7 13l3-4 3 3 4-5M9 21l3-4 3 4"/>',
    email: '<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M3.5 6.5l8.5 6 8.5-6"/>',
    outlook: '<rect x="3" y="5" width="18" height="14" rx="1.5"/><path d="M3.5 6.5l8.5 6 8.5-6"/>',
    pdf: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M8.5 16.5c2-1 4.5-4.5 3.5-6.5-.8-1.4-2 .5-.5 2.5 1.2 1.6 3.5 2.6 4.5 2"/>',
    word: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M8.5 11l1.2 6 1.8-4 1.8 4 1.2-6"/>',
    powerpoint: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M10 18v-7h2.3a2 2 0 0 1 0 4H10"/>',
    excel: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9.5 11l5 7M14.5 11l-5 7"/>',
    image: '<rect x="3" y="5" width="18" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18l6-5 4 3 3-2 3 3"/>',
    ask: '<path d="M4 5h16v10H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    open: '<path d="M14 4h6v6M20 4l-9 9M18 14v5H5V6h5"/>',
    more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    upload: '<path d="M12 16V4M7 9l5-5 5 5M4 17v3h16v-3"/>'
  };
  const icon = (n, size) => `<svg viewBox="0 0 24 24" width="${size || 15}" height="${size || 15}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || P.file}</svg>`;
  const kindIcon = it => it.dir ? 'folder' : /\.md$|\.txt$/i.test(it.name) && it.rel.startsWith('notes/') ? 'note' : P[it.kind] ? it.kind : it.kind === 'text' ? 'text' : 'file';
  const size = b => b == null ? '' : b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(b < 10240 ? 1 : 0) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
  const base = rel => String(rel || '').split('/').pop();
  const boardName = rel => base(rel).replace(/\.board\.json$/i, '');

  // ------------------------------------------------------------------ the folder of the active project
  async function sync() {
    const p = S.project;
    if (!has()) { draw(); return; }
    if (!p || p.transient) {
      if (st.folder) { st.folder = null; st.pid = null; st.items = []; host().pf.watch(null).catch(() => {}); bus.emit('files:folder', null); }
      draw(); return;
    }
    if (st.pid === p.id && st.folder && p.folder === st.folder) return;
    if (ensuring) return ensuring;
    ensuring = (async () => {
      try {
        const r = await host().pf.ensure({ id: p.id, folder: p.folder || '', name: (p.repo && p.repo.name) || p.name, adopt: (p.repo && p.repo.localPath) || '' });
        if (S.project !== p) return;
        p.repo = p.repo || { mode: 'none' };
        const name = r.folder.split(/[\\/]/).pop();
        const changed = p.folder !== r.folder || p.repo.name !== name || p.repo.localPath !== r.folder;
        p.folder = r.folder; p.repo.name = name; p.repo.localPath = r.folder;
        st.folder = r.folder; st.pid = p.id; st.err = ''; st.sel = null;
        if (changed) SB.project.touch();
        host().pf.watch(r.folder).catch(() => {});
        bus.emit('files:folder', r.folder);
        await refresh();
      } catch (e) { st.err = e.message; draw(); }
      finally { ensuring = null; }
    })();
    return ensuring;
  }
  async function refresh() {
    if (!st.folder) { draw(); return; }
    try { const r = await host().pf.list(st.folder); st.items = r.items; st.err = ''; }
    catch (e) { st.err = e.message; st.items = []; }
    draw(); bus.emit('files:changed', st.items);
  }
  let refreshT = null;
  function changedOnDisk(d) {
    if (!d || d.folder !== st.folder) return;
    clearTimeout(refreshT); refreshT = setTimeout(refresh, 200);
    bus.emit('files:disk', d);
  }

  // ------------------------------------------------------------------ the tree
  // board exports (<name>.png / .svg next to <name>.board.json) are not listed separately
  function visible() {
    const boards = new Set(st.items.filter(i => /\.board\.json$/i.test(i.name)).map(i => i.rel.replace(/\.board\.json$/i, '')));
    let items = st.items.filter(i => !(i.dir === false && /\.(png|svg)$/i.test(i.name) && boards.has(i.rel.replace(/\.(png|svg)$/i, ''))));
    const q = st.q.trim().toLowerCase();
    if (q) {
      const hit = new Set(items.filter(i => !i.dir && i.rel.toLowerCase().includes(q)).map(i => i.rel));
      const dirs = new Set(); hit.forEach(r => { const parts = r.split('/'); for (let k = 1; k < parts.length; k++) dirs.add(parts.slice(0, k).join('/')); });
      return items.filter(i => (i.dir ? dirs.has(i.rel) : hit.has(i.rel))).map(i => Object.assign({}, i, { forced: i.dir }));
    }
    return items.filter(i => { const parts = i.rel.split('/'); for (let k = 1; k < parts.length; k++) if (!st.open.has(parts.slice(0, k).join('/'))) return false; return true; });
  }
  function rowHtml(it, opts) {
    const open = it.forced || st.open.has(it.rel);
    const name = /\.board\.json$/i.test(it.name) ? boardName(it.rel) : it.name;
    const label = it.kind === 'whiteboard' ? L('Whiteboard') : it.kind && it.kind !== 'other' && it.kind !== 'text' ? it.kind : '';
    return `<div class="fx-row${it.dir ? ' dir' : ''}${st.sel === it.rel ? ' sel' : ''}${st.flash.has(it.rel) ? ' flash' : ''}" data-rel="${esc(it.rel)}"${it.dir ? ' data-dir="1"' : ''} style="--d:${it.depth}" title="${esc(it.rel)}${it.size != null ? ' · ' + size(it.size) : ''}${it.mtime ? ' · ' + new Date(it.mtime).toLocaleString() : ''}">
      <span class="fx-tw">${it.dir ? (open ? '▾' : '▸') : ''}</span><span class="fx-ic k-${esc(it.dir ? 'folder' : it.kind || 'other')}">${icon(kindIcon(it))}</span><span class="fx-name" data-noi18n>${esc(name)}</span>
      ${it.dir ? '' : `<span class="fx-meta">${esc(label ? label + ' · ' : '')}${size(it.size)}</span>`}
      ${opts && opts.compact ? '' : `<span class="fx-acts">${it.dir ? '' : `<button class="fx-act" data-fa="ask" title="${esc(L('Ask the AI about this file'))}">${icon('ask', 14)}</button>`}<button class="fx-act" data-fa="more" title="${esc(L('More'))}">${icon('more', 14)}</button></span>`}
    </div>`;
  }
  function treeHtml(opts) {
    const items = visible();
    if (!items.length) return `<div class="fx-none muted">${st.q ? esc(L('No file name matches the filter.')) : esc(L('The folder is empty. Add files or drop them here.'))}</div>`;
    return items.map(it => rowHtml(it, opts)).join('');
  }
  function draw() {
    const pane = $('#tab-files'); if (!pane) return;
    if (!has()) {
      pane.innerHTML = `<div class="fx-empty"><b>${esc(L('Project folder'))}</b><p class="muted">${esc(L('In the Windows client every project has a folder for notes, PDFs, presentations, e-mails and whiteboards. The AI agents read it, and the notepad and the whiteboard work in it.'))}</p>${window.host && window.host.isWebDemo ? `<button class="primary" id="fxDemo">${esc(L('Download the Windows client'))}</button>` : ''}</div>`;
      const d = $('#fxDemo'); if (d) d.onclick = () => SB.demo && SB.demo.download && SB.demo.download();
      return;
    }
    if (!S.project) { pane.innerHTML = `<div class="fx-empty muted">${esc(L('Open or create a project first.'))}</div>`; return; }
    const keepScroll = pane.querySelector('.fx-tree') ? pane.querySelector('.fx-tree').scrollTop : 0;
    const focusFilter = document.activeElement && document.activeElement.id === 'fxFilter';
    pane.innerHTML = `<div class="fx-head">
        <div class="fx-top"><div class="fx-path" id="fxPath" title="${esc(st.folder ? st.folder + ' · ' + L('Open the folder in Explorer') : '')}">${icon('folder', 14)}${st.folder ? `<b data-noi18n>${esc(st.folder.split(/[\\/]/).pop())}</b><span data-noi18n>${esc(L('in'))} ${esc(st.folder.split(/[\\/]/).slice(0, -1).join(st.folder.includes('\\') ? '\\' : '/'))}</span>` : `<span>${esc(L('Preparing the project folder…'))}</span>`}</div>
          <span class="fx-topbtns"><button id="fxFind" class="icon" title="${esc(L('Find in files (Ctrl+Shift+F)'))}">${icon('search', 14)}</button><button id="fxRefresh" class="icon" title="${esc(L('Refresh'))}">${icon('refresh', 14)}</button><button id="fxOpen" class="icon" title="${esc(L('Open the folder in Explorer'))}">${icon('open', 14)}</button></span></div>
        <div class="fx-tools">
          <button id="fxAdd" title="${esc(L('Copy files into the project folder (material)'))}">${icon('upload', 14)} ${esc(L('Add files…'))}</button>
          <button id="fxNote" title="${esc(L('New Markdown note in notes/'))}">${icon('note', 14)} ${esc(L('Note'))}</button>
          <button id="fxBoard" title="${esc(L('New whiteboard in whiteboards/'))}">${icon('whiteboard', 14)} ${esc(L('Whiteboard'))}</button>
        </div>
        <input id="fxFilter" type="search" placeholder="${esc(L('Filter by file name…'))}" value="${esc(st.q)}">
      </div>
      ${st.err ? `<div class="fx-err">${esc(st.err)}</div>` : ''}
      <div class="fx-tree" id="fxTree">${st.folder ? treeHtml() : ''}</div>
      <div class="fx-foot muted">${esc(L('Drop files from Explorer here: they are copied into material/. The AI agents read the folder: text, Markdown, code, e-mails (.eml, .msg), Word, PowerPoint, Excel, PDF and whiteboards.'))}</div>`;
    const tree = $('#fxTree'); if (tree) tree.scrollTop = keepScroll;
    $('#fxAdd').onclick = () => addFiles();
    $('#fxNote').onclick = () => newNote();
    $('#fxBoard').onclick = () => newBoard();
    $('#fxFind').onclick = () => SB.docs && SB.docs.findInFiles();
    $('#fxRefresh').onclick = () => refresh();
    $('#fxOpen').onclick = () => st.folder && host().pf.open(st.folder, '');
    $('#fxPath').onclick = () => st.folder && host().pf.open(st.folder, '');
    const f = $('#fxFilter');
    f.oninput = () => { st.q = f.value; $('#fxTree').innerHTML = treeHtml(); };
    f.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Escape') { f.value = ''; st.q = ''; $('#fxTree').innerHTML = treeHtml(); } });
    if (focusFilter) { f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
  }
  // clicks in any tree (inspector tab and the documents pane)
  function bindTree(el, opts) {
    el.addEventListener('click', ev => {
      const row = ev.target.closest('.fx-row'); if (!row) return;
      const rel = row.dataset.rel;
      const act = ev.target.closest('[data-fa]');
      if (act) { ev.stopPropagation(); if (act.dataset.fa === 'ask') return ask(rel); if (act.dataset.fa === 'more') return menu(rel, act); }
      if (row.dataset.dir) { if (st.open.has(rel)) st.open.delete(rel); else st.open.add(rel); redrawTrees(); return; }
      st.sel = rel; redrawTrees();
      openItem(rel);
    });
    el.addEventListener('contextmenu', ev => { const row = ev.target.closest('.fx-row'); if (!row) return; ev.preventDefault(); st.sel = row.dataset.rel; redrawTrees(); menu(row.dataset.rel, { getBoundingClientRect: () => ({ left: ev.clientX, bottom: ev.clientY, right: ev.clientX }) }); });
    if (opts && opts.dropTarget !== false) {
      el.addEventListener('dragover', ev => { const row = ev.target.closest('.fx-row.dir'); el.querySelectorAll('.fx-row.drop').forEach(r => r !== row && r.classList.remove('drop')); if (row) row.classList.add('drop'); });
      el.addEventListener('dragleave', ev => { if (!el.contains(ev.relatedTarget)) el.querySelectorAll('.fx-row.drop').forEach(r => r.classList.remove('drop')); });
    }
  }
  function redrawTrees() {
    const t = $('#fxTree'); if (t) t.innerHTML = treeHtml();
    bus.emit('files:tree');
  }

  // ------------------------------------------------------------------ actions
  const item = rel => st.items.find(i => i.rel === rel);
  const isText = it => it && (it.kind === 'text' || (it.kind === 'other' && it.size < 2 * 1024 * 1024));
  const isDoc = it => it && ['pdf', 'word', 'powerpoint', 'excel', 'email', 'outlook'].includes(it.kind);
  async function openItem(rel, how) {
    const it = item(rel); if (!it || it.dir) return;
    try {
      if (how === 'system') return await host().pf.open(st.folder, rel);
      if (it.kind === 'whiteboard') return SB.docs.openBoard(rel);
      if (isText(it)) return SB.docs.openText(rel);
      if (how === 'text' && isDoc(it)) return SB.docs.openExtract(rel);
      await host().pf.open(st.folder, rel);
    } catch (e) { core.toast(e.message, 'err'); }
  }
  async function addFiles(sub) {
    if (!st.folder) return;
    try { const rels = await host().pf.importDialog(st.folder, sub || 'material'); afterImport(rels); }
    catch (e) { core.toast(e.message, 'err'); }
  }
  function afterImport(rels) {
    if (!rels || !rels.length) return;
    rels.forEach(r => { st.flash.add(r); const parts = r.split('/'); for (let k = 1; k < parts.length; k++) st.open.add(parts.slice(0, k).join('/')); });
    setTimeout(() => { rels.forEach(r => st.flash.delete(r)); redrawTrees(); }, 2600);
    core.toast(L('{n} file(s) added to the project folder. The AI agents can read them now.', { n: rels.length }), 'good');
    show();
  }
  // the inspector tab "Files", drawn fresh
  function show() { core.showTab('files'); draw(); if (has() && st.folder) refresh(); }
  async function importFiles(files, sub) {
    if (!files.length) return;
    if (!st.folder) { core.toast(L('Open or create a project first.')); return; }
    try { afterImport(await host().pf.import(st.folder, files, sub || 'material')); }
    catch (e) { core.toast(e.message, 'err'); }
  }
  const stamp = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}${z(d.getMinutes())}`; };
  const cleanName = s => String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^\.+/, '').slice(0, 120);
  async function newNote(title, text) {
    if (!st.folder) return;
    const name = title != null ? cleanName(title) : await prompt(L('New note'), L('Note') + ' ' + stamp(), L('Saved as Markdown in notes/. Markdown: # heading, - list, **bold**.'));
    if (!name) return;
    const file = /\.(md|txt|markdown)$/i.test(name) ? name : name + '.md';
    try {
      const r = await host().pf.write({ folder: st.folder, rel: 'notes/' + file, text: text != null ? text : `# ${name.replace(/\.(md|txt|markdown)$/i, '')}\n\n`, create: true });
      await refresh();
      SB.docs.openText(r.rel);
      return r.rel;
    } catch (e) { core.toast(e.message, 'err'); }
  }
  async function newBoard() {
    if (!st.folder) return;
    const name = await prompt(L('New whiteboard'), L('Whiteboard') + ' ' + stamp(), L('Draw boxes, arrows, sticky notes and freehand. The AI agents understand the drawing.'));
    if (!name) return;
    try {
      const board = { type: 'breachlab-whiteboard', version: 1, name, items: [], view: { x: 0, y: 0, z: 1 } };
      const r = await host().pf.write({ folder: st.folder, rel: `whiteboards/${cleanName(name)}.board.json`, text: JSON.stringify(board, null, 1), create: true });
      await refresh();
      SB.docs.openBoard(r.rel);
    } catch (e) { core.toast(e.message, 'err'); }
  }
  async function rename(rel) {
    const it = item(rel); if (!it) return;
    const board = /\.board\.json$/i.test(it.name);
    const name = await prompt(L('Rename'), board ? boardName(rel) : it.name);
    if (!name || name === it.name) return;
    try {
      const nn = board ? cleanName(name) + '.board.json' : cleanName(name);
      const nrel = await host().pf.renameFile({ folder: st.folder, rel, name: nn });
      // the board images move with the board
      if (board) for (const ext of ['png', 'svg']) { const r = rel.replace(/\.board\.json$/i, '.' + ext); if (item(r)) await host().pf.renameFile({ folder: st.folder, rel: r, name: cleanName(name) + '.' + ext }).catch(() => {}); }
      bus.emit('files:renamed', { from: rel, to: nrel });
      await refresh();
    } catch (e) { core.toast(e.message, 'err'); }
  }
  async function remove(rel) {
    const it = item(rel); if (!it) return;
    if (!(await confirmBox(L('Move "{name}" to the recycle bin?', { name: it.name }), L('You can restore it from the Windows recycle bin.'), L('Move to recycle bin')))) return;
    try {
      await host().pf.trash(st.folder, rel);
      if (/\.board\.json$/i.test(rel)) for (const ext of ['png', 'svg']) { const r = rel.replace(/\.board\.json$/i, '.' + ext); if (item(r)) await host().pf.trash(st.folder, r).catch(() => {}); }
      bus.emit('files:removed', rel);
      await refresh();
    } catch (e) { core.toast(e.message, 'err'); }
  }
  function menu(rel, anchor) {
    closeMenu();
    const it = item(rel); if (!it) return;
    const entries = it.dir
      ? [['add', L('Add files here…')], ['reveal', L('Show in Explorer')], ['rename', L('Rename…')], ['trash', L('Move to recycle bin')]]
      : [['open', L('Open')], ['ask', L('Ask the AI about this file')], ...(isDoc(it) ? [['text', L('Show the text the AI reads')]] : []), ['system', L('Open with its program')], ['reveal', L('Show in Explorer')], ['rename', L('Rename…')], ['trash', L('Move to recycle bin')]];
    const m = document.createElement('div');
    m.className = 'ctxmenu fx-menu';
    m.innerHTML = entries.map(([k, t]) => `<button data-k="${k}">${esc(t)}</button>`).join('');
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect();
    m.style.left = Math.min(window.innerWidth - 240, r.left) + 'px';
    m.style.top = Math.min(window.innerHeight - m.offsetHeight - 8, r.bottom + 4) + 'px';
    m.onclick = ev => {
      const b = ev.target.closest('[data-k]'); if (!b) return; closeMenu();
      ({ open: () => openItem(rel), ask: () => ask(rel), text: () => openItem(rel, 'text'), system: () => openItem(rel, 'system'), reveal: () => host().pf.open(st.folder, rel, true), rename: () => rename(rel), trash: () => remove(rel), add: () => addFiles(rel) })[b.dataset.k]();
    };
    setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  }
  function outside(ev) { if (!ev.target.closest('.fx-menu')) closeMenu(); }
  function closeMenu() { document.querySelectorAll('.fx-menu').forEach(m => m.remove()); document.removeEventListener('mousedown', outside, true); }

  // "ask the AI about this file": the AI desk gets the file as the main source for the next questions
  function ask(rel, liveText, dirty) {
    const it = item(rel);
    pin(rel, liveText, dirty);
    const name = it && /\.board\.json$/i.test(it.name) ? boardName(rel) : base(rel);
    const q = it && it.kind === 'whiteboard'
      ? L('Explain the whiteboard "{name}" and what it means for the architecture of this project.', { name })
      : L('Summarise "{name}" and tell me what it means for the architecture of this project.', { name });
    SB.agent.open(true);
    const inp = $('#agentInput');
    if (inp) { inp.value = q; inp.focus(); inp.setSelectionRange(q.length, q.length); }
  }
  function pin(rel, liveText, dirty) { st.pinned = { rel, text: liveText != null ? String(liveText) : null, dirty: !!dirty, uses: 4 }; }

  // ------------------------------------------------------------------ small dialogs (in the app, not the browser's)
  function prompt(title, value, hint) {
    return new Promise(resolve => {
      const card = $('#modalCard');
      card.className = 'modal-card';
      card.innerHTML = `<h2>${esc(title)}</h2>${hint ? `<div class="muted" style="margin-bottom:10px;line-height:1.5">${esc(hint)}</div>` : ''}<input id="fxPrompt" type="text" value="${esc(value || '')}"><div class="actions"><button id="fxPromptNo">${esc(L('Cancel'))}</button><button id="fxPromptOk" class="primary">${esc(L('OK'))}</button></div>`;
      $('#modal').classList.remove('hidden');
      const inp = $('#fxPrompt'); inp.focus(); inp.select();
      const done = v => { core.closeModal(); resolve(v); };
      $('#fxPromptOk').onclick = () => done(inp.value.trim());
      $('#fxPromptNo').onclick = () => done(null);
      inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') done(inp.value.trim()); if (ev.key === 'Escape') done(null); });
    });
  }
  function confirmBox(title, text, yes, opts) {
    return new Promise(resolve => {
      const card = $('#modalCard');
      card.className = 'modal-card';
      const third = opts && opts.third;
      card.innerHTML = `<h2>${esc(title)}</h2>${text ? `<div class="muted" style="line-height:1.5">${esc(text)}</div>` : ''}<div class="actions"><button id="fxNo">${esc(L('Cancel'))}</button>${third ? `<button id="fxThird">${esc(third)}</button>` : ''}<button id="fxYes" class="primary">${esc(yes || L('OK'))}</button></div>`;
      $('#modal').classList.remove('hidden');
      const done = v => { core.closeModal(); resolve(v); };
      $('#fxYes').onclick = () => done(true); $('#fxNo').onclick = () => done(false);
      if (third) $('#fxThird').onclick = () => done('third');
      $('#fxYes').focus();
    });
  }

  // ------------------------------------------------------------------ context for the AI agents
  const BOARD_WORDS = /white\s?board|board|zeichnung|skizze|sketch|drawing|diagramm|diagram|tafel|bild|image|picture|gemalt|gezeichnet/i;
  // agentContext(query, { include, images, budget }) -> { text, images: [{folder, rel}], files } or null
  async function agentContext(query, o) {
    o = o || {};
    if (!has() || !st.folder) return null;
    const pinned = st.pinned && st.pinned.uses > 0 ? st.pinned : null;
    if (pinned) pinned.uses--;
    const include = (o.include || []).concat(pinned ? [pinned.rel] : []);
    let c;
    try { c = await host().pf.context({ folder: st.folder, query: String(query || '') + ' ' + include.map(boardName).join(' '), budget: o.budget || 16000, include }); }
    catch (e) { return null; }
    if (!c.totalFiles) return null;
    const out = [];
    out.push(`PROJECT FOLDER "${c.folder.split(/[\\/]/).pop()}" (${c.totalFiles} files): the user's own material for this project (minutes, notes, documents, e-mails, slides, spreadsheets, whiteboards).`);
    out.push('FILES: ' + c.files.slice(0, 120).map(f => `${f.rel} (${f.kind}, ${size(f.size)}, ${f.modified})`).join('; ') + (c.files.length > 120 ? ` … and ${c.files.length - 120} more` : ''));
    if (c.unreadable.length) out.push('NOT READABLE: ' + c.unreadable.slice(0, 20).map(u => `${u.rel} (${u.error})`).join('; '));
    if (pinned) out.push(`THE USER ASKS ABOUT THIS FILE: ${pinned.rel}${pinned.dirty ? ' (open in the editor with unsaved changes; this is the editor text)' : ''}` + (pinned.text != null ? `\n${pinned.text.slice(0, 14000)}` : ''));
    if (c.boards.length) out.push('WHITEBOARDS (described as shapes and connections):\n' + c.boards.map(b => `[${b.rel}]\n${b.description}`).join('\n\n'));
    if (c.excerpts.length) out.push('EXCERPTS (the parts that fit the message best):\n' + c.excerpts.map(e => `[${e.rel}]\n${e.text}`).join('\n\n'));
    const q = String(query || '').toLowerCase();
    const imgs = o.images === false ? [] : c.boards.filter(b => b.image && (include.includes(b.rel) || BOARD_WORDS.test(q) || q.includes(boardName(b.rel).toLowerCase()))).slice(0, 2);
    return { text: out.join('\n\n'), images: imgs.map(b => ({ folder: c.folder, rel: b.image })), files: c.totalFiles };
  }
  // the agents may write notes into the project folder ({"op":"file"})
  const WRITABLE = /^(notes|docs)\/[^]+\.(md|txt|csv|json|ya?ml|mmd|puml)$/i;
  async function writeFromAgent(a) {
    if (!st.folder) throw new Error(L('Open or create a project first.'));
    const rel = String(a.path || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!WRITABLE.test(rel) || rel.split('/').includes('..')) throw new Error(L('The agent may only write text files into notes/ or docs/.'));
    let text = String(a.content || '');
    if (a.mode === 'append') { try { const cur = await host().pf.read(st.folder, rel); text = cur.text.replace(/\s*$/, '') + '\n\n' + text; } catch (e) { /* new file */ } }
    const r = await host().pf.write({ folder: st.folder, rel, text, create: a.mode === 'create' });
    await refresh();
    SB.docs.openText(r.rel, { reload: true });
    return r.rel;
  }

  // ------------------------------------------------------------------ drag and drop from Explorer (anywhere in the window)
  const hasFiles = ev => ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes('Files');
  window.addEventListener('dragover', ev => {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = has() && st.folder ? 'copy' : 'none';
    document.body.classList.add('fx-dragging');
  });
  window.addEventListener('dragleave', ev => { if (!ev.relatedTarget) document.body.classList.remove('fx-dragging'); });
  window.addEventListener('drop', ev => {
    document.body.classList.remove('fx-dragging');
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    if (!has()) { if (SB.demo && SB.demo.blocked) SB.demo.blocked('Project folder, notepad and whiteboards'); return; }
    const row = ev.target.closest && ev.target.closest('.fx-row.dir');
    document.querySelectorAll('.fx-row.drop').forEach(r => r.classList.remove('drop'));
    importFiles(Array.from(ev.dataTransfer.files || []), row ? row.dataset.rel : 'material');
  });

  // ------------------------------------------------------------------ wiring
  const tabBtn = document.querySelector('#inspector .tabs [data-tab="files"]');
  if (tabBtn) tabBtn.addEventListener('click', () => { draw(); if (has() && st.folder) refresh(); });
  const pane = $('#tab-files'); if (pane) bindTree(pane);
  bus.on('project:changed', () => { sync(); });
  bus.on('project:switched', () => { sync(); });
  bus.on('model:loaded', () => { sync(); });
  if (has()) host().pf.onChanged(changedOnDisk);
  Object.assign(core.ACTIONS, {
    'files': () => show(),
    'folder-open': () => { if (st.folder) host().pf.open(st.folder, ''); else core.toast(L('Open or create a project first.')); },
    'note-new': () => (has() ? newNote() : SB.demo && SB.demo.blocked('Project folder, notepad and whiteboards')),
    'board-new': () => (has() ? newBoard() : SB.demo && SB.demo.blocked('Project folder, notepad and whiteboards')),
    'files-add': () => (has() ? addFiles() : SB.demo && SB.demo.blocked('Project folder, notepad and whiteboards'))
  });

  SB.files = { sync, refresh, draw, show, treeHtml, bindTree, openItem, addFiles, importFiles, newNote, newBoard, rename, remove, ask, pin, agentContext, writeFromAgent, prompt, confirmBox, icon, has, state: st, folder: () => st.folder, items: () => st.items, size, boardName };
})();
