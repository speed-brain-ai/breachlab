// BreachLab - documents pane: notepad and whiteboards of the project folder, in tabs over the map.
// The notepad is Monaco (the editor of VS Code): syntax highlighting, find and replace (Ctrl+F, Ctrl+H),
// multi-cursor, compare with the saved version or another file, Markdown preview, find in files.
// Whiteboards are drawn with src/whiteboard.js. Esc or "Map" returns to the map; the tabs stay open.
(function () {
  'use strict';
  const SB = window.SB, core = SB.core, S = core.S, bus = SB.bus;
  const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
  const esc = core.esc;
  const L = (x, v) => (SB.i18n ? SB.i18n.t(x, v) : x.replace(/\{(\w+)\}/g, (a, k) => (v && v[k] != null ? v[k] : a)));
  const host = () => window.host;
  const F = () => SB.files;
  const VS = '../node_modules/monaco-editor/min/vs';

  // tab: { id, rel, kind: 'text'|'board'|'extract', title, model, view, saved, encoding, eol, mtime, lang, dirty, readOnly, diff, preview, board, conflict }
  const tabs = [];
  let active = null, monacoP = null, editor = null, diffEd = null, sideView = 'files', sideOn = true;
  let tabSeq = 0;

  // ------------------------------------------------------------------ DOM
  const pane = document.createElement('section');
  pane.id = 'docpane'; pane.className = 'hidden'; pane.setAttribute('aria-label', 'Documents');
  pane.innerHTML = `<div class="dp-head">
      <button id="dpSideBtn" class="icon on" title="Sidebar: files and find in files">☰</button>
      <div id="dpTabs" class="dp-tabs" role="tablist"></div>
      <span class="spacer"></span>
      <button id="dpAsk" title="Ask the AI about the open document">${'Ask AI'}</button>
      <button id="dpClose" title="Back to the map (Esc)">✕ Map</button>
    </div>
    <div class="dp-body">
      <aside id="dpSide" class="dp-side">
        <div class="seg dp-sidetabs"><button data-sv="files" class="on">Files</button><button data-sv="search">Find in files</button></div>
        <div id="dpSideFiles" class="dp-sidefiles"><div class="dp-sidetools"><button id="dpNewNote">+ Note</button><button id="dpNewBoard">+ Whiteboard</button><button id="dpAddFiles" title="Copy files into the project folder">+ Files…</button></div><div id="dpTree" class="fx-tree"></div></div>
        <div id="dpSideSearch" class="dp-sidesearch hidden">
          <input id="dpFind" type="search" placeholder="Find in files…">
          <div class="dp-findopts"><label class="check" title="Match case"><input id="dpCase" type="checkbox"> Aa</label><label class="check" title="Whole word"><input id="dpWord" type="checkbox"> ab|</label><label class="check" title="Regular expression"><input id="dpRe" type="checkbox"> .*</label></div>
          <div class="dp-replace"><input id="dpRepl" type="text" placeholder="Replace with… (text files)"><button id="dpReplAll" title="Replace in all matching text files">Replace all</button></div>
          <div id="dpFindInfo" class="muted"></div>
          <div id="dpFindRes" class="dp-findres"></div>
        </div>
      </aside>
      <div class="dp-main">
        <div id="dpEmpty" class="dp-empty"></div>
        <div id="dpText" class="dp-text hidden">
          <div class="dp-tools">
            <button id="dpSave" title="Save (Ctrl+S)">Save</button><button id="dpSaveAll" title="Save all (Ctrl+Shift+S)">Save all</button>
            <span class="dp-sep"></span>
            <button id="dpFindBtn" title="Find (Ctrl+F)">Find</button><button id="dpReplBtn" title="Replace (Ctrl+H)">Replace</button><button id="dpGoto" title="Go to line (Ctrl+G)">Go to line</button><button id="dpCmd" title="All editor commands: sort lines, upper and lower case, join lines, indentation, folding… (F1 in the editor)">Commands</button>
            <span class="dp-sep"></span>
            <div class="dp-dd"><button id="dpCompare" title="Compare (diff)">Compare ▾</button><div id="dpCompareMenu" class="menu"><button data-cmp="saved">With the saved version</button><button data-cmp="file">With another file…</button><button data-cmp="clip">With the clipboard</button></div></div>
            <button id="dpDiffClose" class="hidden" title="Close the comparison">✕ Compare</button><button id="dpDiffMode" class="hidden" title="Side by side or inline">Inline</button><button id="dpDiffPrev" class="hidden icon" title="Previous change">↑</button><button id="dpDiffNext" class="hidden icon" title="Next change">↓</button>
            <span class="dp-sep"></span>
            <button id="dpWrap" title="Word wrap (Alt+Z)">Wrap</button><button id="dpPrev" title="Markdown preview">Preview</button><button id="dpMini" title="Minimap">Minimap</button>
            <span class="spacer"></span>
            <select id="dpLangSel" title="Language for syntax highlighting"></select>
          </div>
          <div id="dpBar" class="dp-bar hidden"></div>
          <div class="dp-edwrap"><div id="dpEditor" class="dp-editor" data-noi18n></div><div id="dpDiff" class="dp-editor hidden" data-noi18n></div><div id="dpPreview" class="dp-preview md hidden"></div></div>
          <div class="dp-status"><span id="dpPos"></span><span id="dpSelInfo"></span><span class="spacer"></span><span id="dpPath" class="muted" data-noi18n></span><span id="dpEnc"></span><button id="dpEol" class="linkbtn" title="Line endings"></button><span id="dpLangName"></span><span id="dpState"></span></div>
        </div>
        <div id="dpBoard" class="dp-boardhost hidden"></div>
      </div>
    </div>`;
  document.body.appendChild(pane);

  // ------------------------------------------------------------------ Monaco (loaded on first use)
  const lightTheme = () => ['light', 'glass'].includes(document.documentElement.getAttribute('data-theme'));
  function loadMonaco() {
    if (monacoP) return monacoP;
    monacoP = new Promise((resolve, reject) => {
      // the editor starts its workers itself from blob URLs; the page's policy allows exactly that (worker-src 'self' blob:)
      const script = src => new Promise((ok, fail) => { const el = document.createElement('script'); el.src = src; el.onload = ok; el.onerror = () => fail(new Error('The editor could not be loaded.')); document.head.appendChild(el); });
      // German menus and messages of the editor: the language file only sets globals, so it is loaded as a plain script first
      const nls = SB.i18n && SB.i18n.lang === 'de' ? script(VS + '/nls/lang/de.js').catch(() => null) : Promise.resolve();
      nls.then(() => script(VS + '/loader.js')).then(() => {
        const req = window.require;
        req.config({ paths: { vs: VS } });
        req(['vs/editor/editor.main'], () => {
          const m = window.monaco;
          m.editor.defineTheme('breachlab-dark', { base: 'vs-dark', inherit: true, rules: [], colors: { 'editor.background': '#0f1012', 'editorGutter.background': '#0f1012', 'minimap.background': '#0f1012', 'editor.lineHighlightBackground': '#17181b' } });
          m.editor.defineTheme('breachlab-light', { base: 'vs', inherit: true, rules: [], colors: { 'editor.background': '#fbfbfa' } });
          resolve(m);
        }, err => reject(err));
      }).catch(reject);
    });
    return monacoP;
  }
  const themeName = () => (lightTheme() ? 'breachlab-light' : 'breachlab-dark');
  async function ensureEditor() {
    const m = await loadMonaco();
    if (!editor) {
      editor = m.editor.create($('#dpEditor'), {
        automaticLayout: true, theme: themeName(), fontFamily: 'Cascadia Code, Cascadia Mono, Consolas, "Courier New", monospace', fontSize: 13.5, lineHeight: 20,
        minimap: { enabled: localStorage.getItem('sbsim.dp.minimap') !== '0' }, wordWrap: localStorage.getItem('sbsim.dp.wrap') === '1' ? 'on' : 'off',
        renderWhitespace: 'selection', smoothScrolling: true, scrollBeyondLastLine: false, bracketPairColorization: { enabled: true }, guides: { bracketPairs: true, indentation: true },
        unicodeHighlight: { ambiguousCharacters: false }, links: true, mouseWheelZoom: true, stickyScroll: { enabled: true }, tabSize: 2, detectIndentation: true
      });
      editor.onDidChangeCursorPosition(status);
      editor.onDidChangeCursorSelection(status);
      editor.addCommand(m.KeyMod.Alt | m.KeyCode.KeyZ, () => toggleWrap());
      new MutationObserver(() => m.editor.setTheme(themeName())).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
      const sel = $('#dpLangSel');
      sel.innerHTML = m.languages.getLanguages().map(l => ({ id: l.id, name: (l.aliases && l.aliases[0]) || l.id })).sort((a, b) => a.name.localeCompare(b.name)).map(l => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('');
      sel.onchange = () => { const t = cur(); if (t && t.model) { m.editor.setModelLanguage(t.model, sel.value); t.lang = sel.value; status(); } };
    }
    return m;
  }
  function langFor(m, rel) {
    const name = rel.split('/').pop().toLowerCase();
    const ext = name.includes('.') ? '.' + name.split('.').pop() : '';
    const byName = { dockerfile: 'dockerfile', makefile: 'shell', '.gitignore': 'shell', 'jenkinsfile': 'groovy' };
    if (byName[name]) return byName[name];
    const extra = { '.mmd': 'markdown', '.puml': 'plaintext', '.bicepparam': 'bicep', '.tfvars': 'hcl', '.tf': 'hcl', '.jsonc': 'json', '.mm': 'xml', '.log': 'plaintext', '.eml': 'plaintext', '.csv': 'plaintext', '.tsv': 'plaintext', '.env': 'ini', '.conf': 'ini', '.cfg': 'ini', '.properties': 'ini', '.toml': 'ini' };
    if (extra[ext]) return m.languages.getLanguages().some(l => l.id === extra[ext]) ? extra[ext] : 'plaintext';
    const l = m.languages.getLanguages().find(x => (x.extensions || []).includes(ext) || (x.filenames || []).map(f => f.toLowerCase()).includes(name));
    return l ? l.id : 'plaintext';
  }

  // ------------------------------------------------------------------ opening
  const cur = () => tabs.find(t => t.id === active) || null;
  const byRel = (rel, kind) => tabs.find(t => t.rel === rel && (!kind || t.kind === kind));
  function show(on) {
    const open = on !== false;
    pane.classList.toggle('hidden', !open);
    document.body.classList.toggle('docs-open', open);
    if (open) { drawTabs(); drawSide(); activate(active); }
    else { const t = cur(); if (t && t.kind === 'board' && t.board) t.board.flush(); }
  }
  const isOpen = () => !pane.classList.contains('hidden');
  async function openText(rel, o) {
    o = o || {};
    if (!F().folder()) return;
    let t = byRel(rel, 'text');
    if (t && o.reload && !t.dirty) await reload(t, true);
    if (!t) {
      const m = await ensureEditor().catch(e => { core.toast(L('The editor could not be loaded.') + ' ' + e.message, 'err'); return null; });
      if (!m) return;
      let r;
      try { r = await host().pf.read(F().folder(), rel); } catch (e) { core.toast(e.message, 'err'); return; }
      const lang = langFor(m, rel);
      t = { id: 'd' + (++tabSeq), rel, kind: 'text', title: rel.split('/').pop(), saved: r.text, encoding: r.encoding, eol: r.eol, mtime: r.mtime, lang, dirty: false };
      t.model = m.editor.createModel(r.text, lang);
      t.model.setEOL(r.eol === 'crlf' ? m.editor.EndOfLineSequence.CRLF : m.editor.EndOfLineSequence.LF);
      t.model.onDidChangeContent(() => { const d = t.model.getValue() !== t.saved; if (d !== t.dirty) { t.dirty = d; drawTabs(); } status(); if (t.preview) previewSoon(t); });
      tabs.push(t);
    }
    active = t.id; show(true);
    if (o.line && editor) { editor.revealLineInCenter(o.line); editor.setPosition({ lineNumber: o.line, column: o.col || 1 }); if (o.len) editor.setSelection({ startLineNumber: o.line, startColumn: o.col, endLineNumber: o.line, endColumn: o.col + o.len }); }
    if (editor) editor.focus();
    return t;
  }
  // the text the AI reads from a PDF, Word, PowerPoint, Excel file or an e-mail (read only)
  async function openExtract(rel) {
    let t = byRel(rel, 'extract');
    if (!t) {
      const m = await ensureEditor(); let r;
      try { r = await host().pf.extract(F().folder(), rel); } catch (e) { core.toast(e.message, 'err'); return; }
      const text = r.text && r.text.trim() ? r.text : (r.error ? L('This file cannot be read: {msg}', { msg: r.error }) : L('No text found in this file.'));
      t = { id: 'd' + (++tabSeq), rel, kind: 'extract', title: rel.split('/').pop() + ' · ' + L('text'), saved: text, lang: 'markdown', readOnly: true };
      t.model = m.editor.createModel(text, 'markdown');
      tabs.push(t);
    }
    active = t.id; show(true);
  }
  async function openBoard(rel) {
    if (!F().folder()) return;
    let t = byRel(rel, 'board');
    if (!t) {
      let r;
      try { r = await host().pf.read(F().folder(), rel); } catch (e) { core.toast(e.message, 'err'); return; }
      let data; try { data = JSON.parse(r.text); } catch (e) { core.toast(L('The whiteboard file is damaged: {msg}', { msg: e.message }), 'err'); return; }
      t = { id: 'd' + (++tabSeq), rel, kind: 'board', title: F().boardName(rel), mtime: r.mtime, dirty: false };
      const hostEl = document.createElement('div'); hostEl.className = 'wb-host'; hostEl.dataset.tab = t.id; $('#dpBoard').appendChild(hostEl);
      t.el = hostEl;
      t.board = SB.whiteboard.create(hostEl, data, {
        name: t.title,
        onDirty: d => { t.dirty = d; drawTabs(); },
        save: async (json, svg, pngB64) => {
          const folder = F().folder(); if (!folder) throw new Error('No project folder');
          const res = await host().pf.write({ folder, rel: t.rel, text: json, expectMtime: t.mtime });
          if (res.conflict) {
            const keep = await F().confirmBox(L('The whiteboard was changed outside BreachLab.'), L('Keep your version and overwrite the file, or load the version on disk?'), L('Keep mine'), { third: L('Load from disk') });
            if (keep === 'third') { await reloadBoard(t); return false; }
            if (!keep) return false;
            const again = await host().pf.write({ folder, rel: t.rel, text: json });
            t.mtime = again.mtime;
          } else t.mtime = res.mtime;
          await host().pf.write({ folder, rel: t.rel.replace(/\.board\.json$/i, '.svg'), text: svg });
          if (pngB64) await host().pf.writeBinary({ folder, rel: t.rel.replace(/\.board\.json$/i, '.png'), base64: pngB64 });
          return true;
        },
        ask: () => askAbout(t)
      });
      tabs.push(t);
    }
    active = t.id; show(true);
  }
  async function reloadBoard(t) {
    const r = await host().pf.read(F().folder(), t.rel);
    t.board.load(JSON.parse(r.text)); t.mtime = r.mtime; t.dirty = false; drawTabs();
  }
  async function reload(t, quiet) {
    const r = await host().pf.read(F().folder(), t.rel);
    t.saved = r.text; t.mtime = r.mtime; t.encoding = r.encoding;
    if (t.model.getValue() !== r.text) t.model.pushEditOperations([], [{ range: t.model.getFullModelRange(), text: r.text }], () => null);
    t.dirty = false; t.conflict = false; drawTabs(); bar(); status();
    if (!quiet) core.toast(L('Reloaded from disk.'));
  }

  // ------------------------------------------------------------------ tabs
  function drawTabs() {
    const el = $('#dpTabs'); if (!el) return;
    el.innerHTML = tabs.map(t => `<div class="dp-tab${t.id === active ? ' on' : ''}${t.dirty ? ' dirty' : ''}" data-id="${t.id}" role="tab" title="${esc(t.rel)}"><span class="dp-tic">${F().icon(t.kind === 'board' ? 'whiteboard' : t.kind === 'extract' ? 'text' : /^notes\//.test(t.rel) ? 'note' : 'text', 13)}</span><span class="dp-tname" data-noi18n>${esc(t.title)}</span><span class="dp-dot">●</span><button class="dp-tx" data-close="${t.id}" title="${esc(L('Close (Ctrl+W)'))}">✕</button></div>`).join('');
  }
  $('#dpTabs').addEventListener('click', ev => {
    const x = ev.target.closest('[data-close]'); if (x) { ev.stopPropagation(); closeTab(x.dataset.close); return; }
    const t = ev.target.closest('.dp-tab'); if (t) activate(t.dataset.id);
  });
  $('#dpTabs').addEventListener('auxclick', ev => { const t = ev.target.closest('.dp-tab'); if (t && ev.button === 1) closeTab(t.dataset.id); });
  function activate(id) {
    const prev = cur();
    if (prev && prev.kind !== 'board' && editor && prev.model && editor.getModel() === prev.model) prev.view = editor.saveViewState();
    active = id;
    const t = cur();
    $('#dpEmpty').classList.toggle('hidden', !!t);
    $('#dpText').classList.toggle('hidden', !t || t.kind === 'board');
    $('#dpBoard').classList.toggle('hidden', !t || t.kind !== 'board');
    $$('#dpBoard .wb-host').forEach(h => h.classList.toggle('hidden', !t || h.dataset.tab !== t.id));
    if (!t) { drawEmpty(); drawTabs(); return; }
    if (t.kind === 'board') { t.board.focus(); t.board.resize(); }
    else if (editor) {
      closeDiff(true);
      editor.setModel(t.model);
      editor.updateOptions({ readOnly: !!t.readOnly });
      if (t.view) editor.restoreViewState(t.view);
      $('#dpLangSel').value = t.lang;
      setPreview(t, !!t.preview);
      bar(); status();
      setTimeout(() => editor.focus(), 0);
    }
    drawTabs();
    const ro = t.kind === 'extract';
    ['#dpSave', '#dpSaveAll', '#dpReplBtn'].forEach(s => { const b = $(s); if (b) b.disabled = ro; });
  }
  async function closeTab(id, force) {
    const t = tabs.find(x => x.id === id); if (!t) return;
    if (t.kind === 'board') await t.board.flush();
    if (t.dirty && !force) {
      const r = await F().confirmBox(L('Save changes to "{name}"?', { name: t.title }), L('Your changes are lost if you close without saving.'), L('Save'), { third: L('Close without saving') });
      if (r === false) return;
      if (r === true && !(await save(t))) return;
    }
    const i = tabs.indexOf(t); tabs.splice(i, 1);
    if (diffEd && diffEd.getModel() && (diffEd.getModel().modified === t.model || diffEd.getModel().original === t.diffOrig)) closeDiff(true);
    if (t.model) t.model.dispose();
    if (t.board) t.board.destroy();
    if (t.el) t.el.remove();
    if (active === id) active = (tabs[i] || tabs[i - 1] || {}).id || null;
    activate(active);
  }
  function drawEmpty() {
    $('#dpEmpty').innerHTML = `<div class="dp-emptybox"><h2>${esc(L('Notepad and whiteboards'))}</h2>
      <p class="muted">${esc(L('Open a file from the project folder on the left, or start something new. Everything is saved in the project folder, and the AI agents can read it.'))}</p>
      <div class="row"><button class="primary" id="dpE1">${esc(L('New note'))}</button><button id="dpE2">${esc(L('New whiteboard'))}</button><button id="dpE3">${esc(L('Add files…'))}</button></div>
      <p class="muted" style="margin-top:16px;font-size:12px">${esc(L('Shortcuts: Ctrl+S save · Ctrl+F find · Ctrl+H replace · Ctrl+Shift+F find in files · Ctrl+W close · Alt+Z word wrap · Esc back to the map'))}</p></div>`;
    $('#dpE1').onclick = () => F().newNote(); $('#dpE2').onclick = () => F().newBoard(); $('#dpE3').onclick = () => F().addFiles();
  }

  // ------------------------------------------------------------------ saving
  async function save(t) {
    t = t || cur(); if (!t) return false;
    if (t.kind === 'board') return t.board.flush();
    if (t.kind !== 'text') return true;
    const text = t.model.getValue();
    try {
      const r = await host().pf.write({ folder: F().folder(), rel: t.rel, text, encoding: t.encoding, expectMtime: t.mtime });
      if (r.conflict) {
        const keep = await F().confirmBox(L('"{name}" was changed outside BreachLab.', { name: t.title }), L('Overwrite the file with your version, or reload the version on disk (your changes are lost)?'), L('Overwrite'), { third: L('Reload from disk') });
        if (keep === 'third') { await reload(t); return false; }
        if (!keep) return false;
        const again = await host().pf.write({ folder: F().folder(), rel: t.rel, text, encoding: t.encoding });
        t.mtime = again.mtime;
      } else t.mtime = r.mtime;
      t.saved = text; t.dirty = false; t.conflict = false; drawTabs(); bar(); status();
      return true;
    } catch (e) { core.toast(e.message, 'err'); return false; }
  }
  async function saveAll() { for (const t of tabs) if (t.dirty) await save(t); }
  const dirtyCount = () => tabs.filter(t => t.dirty).length;

  // a file changed on disk: reload it if there are no local changes, otherwise ask
  bus.on('files:disk', async d => {
    const t = tabs.find(x => x.rel === d.file && x.kind === 'text'); if (!t) return;
    let r; try { r = await host().pf.read(F().folder(), t.rel); } catch (e) { return; }
    if (Math.abs(r.mtime - t.mtime) < 2 || r.text === t.model.getValue()) { t.mtime = r.mtime; return; }
    if (!t.dirty) { await reload(t, true); return; }
    t.conflict = true; if (t === cur()) bar();
  });
  bus.on('files:renamed', ({ from, to }) => { tabs.filter(t => t.rel === from).forEach(t => { t.rel = to; t.title = t.kind === 'board' ? F().boardName(to) : to.split('/').pop(); }); drawTabs(); status(); });
  bus.on('files:removed', rel => { tabs.filter(t => t.rel === rel).forEach(t => closeTab(t.id, true)); });
  bus.on('files:tree', drawSide);
  bus.on('files:changed', drawSide);
  // another project (or none): the documents of the old project are saved and closed
  let lastFolder = null;
  bus.on('files:folder', async folder => {
    if (lastFolder && folder !== lastFolder) {
      for (const t of tabs.slice()) {
        if (t.kind === 'board') await t.board.flush();
        else if (t.dirty) await save(t);
        closeTab(t.id, true);
      }
      show(false);
    }
    lastFolder = folder;
  });
  function bar() {
    const t = cur(), b = $('#dpBar');
    if (!t || !t.conflict) { b.classList.add('hidden'); return; }
    b.classList.remove('hidden');
    b.innerHTML = `${esc(L('The file was changed outside BreachLab while you edited it.'))} <button id="dpBarReload">${esc(L('Load from disk'))}</button> <button id="dpBarKeep">${esc(L('Keep mine'))}</button>`;
    $('#dpBarReload').onclick = () => reload(t);
    $('#dpBarKeep').onclick = async () => { const r = await host().pf.read(F().folder(), t.rel); t.mtime = r.mtime; t.conflict = false; bar(); };
  }

  // ------------------------------------------------------------------ status, wrap, preview, minimap
  function status() {
    const t = cur(); if (!t || t.kind === 'board' || !editor || !editor.getModel()) return;
    const p = editor.getPosition() || { lineNumber: 1, column: 1 };
    const sels = editor.getSelections() || [];
    const chars = sels.reduce((n, s) => n + editor.getModel().getValueInRange(s).length, 0);
    $('#dpPos').textContent = L('Ln {l}, Col {c}', { l: p.lineNumber, c: p.column });
    $('#dpSelInfo').textContent = chars ? L('{n} selected', { n: chars }) + (sels.length > 1 ? ` · ${sels.length} ${L('cursors')}` : '') : '';
    $('#dpPath').textContent = t.rel;
    $('#dpEnc').textContent = { utf8: 'UTF-8', utf8bom: 'UTF-8 BOM', utf16le: 'UTF-16 LE', utf16be: 'UTF-16 BE', windows1252: 'Windows-1252' }[t.encoding] || '';
    $('#dpEol').textContent = t.kind === 'text' ? (t.model.getEOL() === '\r\n' ? 'CRLF' : 'LF') : '';
    const lang = window.monaco && window.monaco.languages.getLanguages().find(l => l.id === t.model.getLanguageId());
    $('#dpLangName').textContent = lang ? ((lang.aliases && lang.aliases[0]) || lang.id) : '';
    $('#dpState').textContent = t.readOnly ? L('read only') : t.dirty ? L('modified') : L('saved');
    $('#dpState').className = t.dirty ? 'dp-mod' : 'muted';
    $('#dpWrap').classList.toggle('on', editor.getOption(window.monaco.editor.EditorOption.wordWrap) !== 'off');
    $('#dpMini').classList.toggle('on', editor.getOption(window.monaco.editor.EditorOption.minimap).enabled);
    $('#dpPrev').classList.toggle('hidden', !/^(markdown)$/.test(t.model.getLanguageId()));
    $('#dpPrev').classList.toggle('on', !!t.preview);
  }
  function toggleWrap() {
    const on = editor.getOption(window.monaco.editor.EditorOption.wordWrap) === 'off';
    editor.updateOptions({ wordWrap: on ? 'on' : 'off' }); localStorage.setItem('sbsim.dp.wrap', on ? '1' : '0'); status();
  }
  $('#dpEol').onclick = () => { const t = cur(); if (!t || t.readOnly) return; const m = window.monaco; t.model.pushEOL(t.model.getEOL() === '\r\n' ? m.editor.EndOfLineSequence.LF : m.editor.EndOfLineSequence.CRLF); t.dirty = true; drawTabs(); status(); };
  let prevT = null;
  const previewSoon = t => { clearTimeout(prevT); prevT = setTimeout(() => { if (t === cur() && t.preview) $('#dpPreview').innerHTML = markdown(t.model.getValue()); }, 180); };
  function setPreview(t, on) {
    t.preview = on;
    $('#dpPreview').classList.toggle('hidden', !on);
    $('#dpText').classList.toggle('split', on);
    if (on) { $('#dpPreview').innerHTML = markdown(t.model.getValue()); SB.notes.bindLinks && SB.notes.bindLinks($('#dpPreview')); }
  }
  // Markdown for the preview: headings, lists, tables, code blocks, quotes, rules
  function markdown(md) {
    const inline = SB.notes.inline, out = [];
    const lines = String(md || '').replace(/\r/g, '').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]; let m;
      if ((m = /^```\s*([\w+-]*)/.exec(line))) { const code = []; while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i]); out.push(`<pre class="md-code"><code>${esc(code.join('\n'))}</code></pre>`); continue; }
      if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); continue; }
      if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        const cells = l => l.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
        const head = cells(line); const rows = []; i++;
        while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) rows.push(cells(lines[++i]));
        out.push(`<table class="t"><tr>${head.map(c => `<th>${inline(c)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table>`); continue;
      }
      if (/^>\s?/.test(line)) { const q = [line.replace(/^>\s?/, '')]; while (i + 1 < lines.length && /^>\s?/.test(lines[i + 1])) q.push(lines[++i].replace(/^>\s?/, '')); out.push(`<blockquote>${q.map(inline).join('<br>')}</blockquote>`); continue; }
      if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
        const ordered = /^\s*\d/.test(line), items = [];
        while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) { const t = lines[i].replace(/^\s*([-*+]|\d+[.)])\s+/, ''); const box = /^\[( |x)\]\s+/i.exec(t); items.push(box ? `<li class="task"><input type="checkbox" disabled ${box[1].toLowerCase() === 'x' ? 'checked' : ''}> ${inline(t.slice(box[0].length))}</li>` : `<li>${inline(t)}</li>`); i++; }
        i--; out.push(ordered ? `<ol>${items.join('')}</ol>` : `<ul>${items.join('')}</ul>`); continue;
      }
      if (!line.trim()) continue;
      const para = [line]; while (i + 1 < lines.length && lines[i + 1].trim() && !/^(#{1,6}\s|```|>|\s*([-*+]|\d+[.)])\s|\s*\|)/.test(lines[i + 1])) para.push(lines[++i]);
      out.push(`<p>${para.map(inline).join('<br>')}</p>`);
    }
    return out.join('');
  }

  // ------------------------------------------------------------------ compare (diff)
  async function compare(kind) {
    const t = cur(); if (!t || t.kind === 'board') return;
    const m = await ensureEditor();
    let text = '', label = '';
    if (kind === 'saved') { text = t.saved; label = L('saved version'); }
    else if (kind === 'clip') { try { text = await navigator.clipboard.readText(); label = L('clipboard'); } catch (e) { core.toast(L('The clipboard cannot be read.'), 'err'); return; } }
    else {
      const files = F().items().filter(i => !i.dir && i.rel !== t.rel && (i.kind === 'text' || i.kind === 'whiteboard'));
      const rel = await pick(L('Compare with…'), files.map(f => f.rel)); if (!rel) return;
      try { text = (await host().pf.read(F().folder(), rel)).text; label = rel; } catch (e) { core.toast(e.message, 'err'); return; }
    }
    if (!diffEd) diffEd = m.editor.createDiffEditor($('#dpDiff'), { automaticLayout: true, theme: themeName(), renderSideBySide: true, originalEditable: false, readOnly: false, ignoreTrimWhitespace: false, renderOverviewRuler: true, fontFamily: 'Cascadia Code, Consolas, monospace', fontSize: 13.5 });
    if (t.diffOrig) t.diffOrig.dispose();
    t.diffOrig = m.editor.createModel(text, t.model.getLanguageId());
    diffEd.setModel({ original: t.diffOrig, modified: t.model });
    $('#dpEditor').classList.add('hidden'); $('#dpDiff').classList.remove('hidden');
    ['#dpDiffClose', '#dpDiffMode', '#dpDiffPrev', '#dpDiffNext'].forEach(s => $(s).classList.remove('hidden'));
    $('#dpDiffClose').textContent = '✕ ' + L('Compare') + ': ' + label;
    setPreview(t, false);
  }
  function closeDiff(quiet) {
    if (!$('#dpDiff') || $('#dpDiff').classList.contains('hidden')) return;
    $('#dpDiff').classList.add('hidden'); $('#dpEditor').classList.remove('hidden');
    ['#dpDiffClose', '#dpDiffMode', '#dpDiffPrev', '#dpDiffNext'].forEach(s => $(s).classList.add('hidden'));
    if (diffEd) diffEd.setModel(null);
    tabs.forEach(t => { if (t.diffOrig) { t.diffOrig.dispose(); t.diffOrig = null; } });
    if (!quiet && editor) editor.focus();
  }
  function pick(title, list) {
    return new Promise(resolve => {
      const card = $('#modalCard'); card.className = 'modal-card';
      card.innerHTML = `<h2>${esc(title)}</h2><input id="dpPickF" type="search" placeholder="${esc(L('Filter…'))}"><div class="dp-pick" data-noi18n>${list.map(r => `<button data-r="${esc(r)}">${esc(r)}</button>`).join('') || `<div class="muted">${esc(L('No other text files in the project folder.'))}</div>`}</div><div class="actions"><button id="dpPickNo">${esc(L('Cancel'))}</button></div>`;
      $('#modal').classList.remove('hidden');
      const done = v => { core.closeModal(); resolve(v); };
      card.querySelectorAll('[data-r]').forEach(b => b.onclick = () => done(b.dataset.r));
      $('#dpPickNo').onclick = () => done(null);
      const f = $('#dpPickF'); f.focus();
      f.oninput = () => card.querySelectorAll('[data-r]').forEach(b => { b.style.display = b.dataset.r.toLowerCase().includes(f.value.toLowerCase()) ? '' : 'none'; });
      f.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Escape') done(null); if (ev.key === 'Enter') { const b = Array.from(card.querySelectorAll('[data-r]')).find(x => x.style.display !== 'none'); if (b) done(b.dataset.r); } });
    });
  }

  // ------------------------------------------------------------------ sidebar: files and find in files
  function drawSide() {
    if (!isOpen()) return;
    $$('.dp-sidetabs button').forEach(b => b.classList.toggle('on', b.dataset.sv === sideView));
    $('#dpSideFiles').classList.toggle('hidden', sideView !== 'files');
    $('#dpSideSearch').classList.toggle('hidden', sideView !== 'search');
    if (sideView === 'files') $('#dpTree').innerHTML = F().treeHtml({ compact: false });
  }
  $$('.dp-sidetabs button').forEach(b => b.onclick = () => { sideView = b.dataset.sv; drawSide(); if (sideView === 'search') $('#dpFind').focus(); });
  F().bindTree($('#dpTree'));
  $('#dpNewNote').onclick = () => F().newNote();
  $('#dpNewBoard').onclick = () => F().newBoard();
  $('#dpAddFiles').onclick = () => F().addFiles();
  $('#dpSideBtn').onclick = () => { sideOn = !sideOn; pane.classList.toggle('noside', !sideOn); $('#dpSideBtn').classList.toggle('on', sideOn); };
  let findT = null, lastHits = [];
  const findOpts = () => ({ folder: F().folder(), query: $('#dpFind').value, regex: $('#dpRe').checked, caseSensitive: $('#dpCase').checked, wholeWord: $('#dpWord').checked });
  async function runFind() {
    const o = findOpts();
    if (!o.query || !o.folder) { $('#dpFindRes').innerHTML = ''; $('#dpFindInfo').textContent = ''; lastHits = []; return; }
    $('#dpFindInfo').textContent = L('Searching…');
    let r; try { r = await host().pf.search(o); } catch (e) { $('#dpFindInfo').textContent = e.message; return; }
    lastHits = r.hits;
    $('#dpFindInfo').textContent = r.hits.length ? L('{n} matches in {f} files', { n: r.hits.length + (r.truncated ? '+' : ''), f: r.files }) : L('No matches.');
    const groups = new Map(); r.hits.forEach(h => { if (!groups.has(h.rel)) groups.set(h.rel, []); groups.get(h.rel).push(h); });
    $('#dpFindRes').innerHTML = Array.from(groups, ([rel, hs]) => `<div class="dp-fg"><div class="dp-fgh" data-noi18n title="${esc(rel)}">${F().icon(hs[0].kind === 'text' ? 'text' : hs[0].kind, 13)} <b>${esc(rel.split('/').pop())}</b> <span class="muted">${esc(rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : '')} · ${hs.length}</span></div>${hs.slice(0, 50).map(h => {
      const s = h.text, at = h.col - 1 - h.offset;
      return `<button class="dp-hit" data-noi18n data-rel="${esc(rel)}" data-line="${h.line}" data-col="${h.col}" data-len="${h.len}" data-kind="${esc(h.kind)}"><span class="muted">${h.line}</span> ${esc(s.slice(0, at))}<mark>${esc(s.slice(at, at + h.len))}</mark>${esc(s.slice(at + h.len))}</button>`;
    }).join('')}</div>`).join('');
  }
  $('#dpFind').addEventListener('input', () => { clearTimeout(findT); findT = setTimeout(runFind, 300); });
  $('#dpFind').addEventListener('keydown', ev => { if (ev.key === 'Enter') { clearTimeout(findT); runFind(); } });
  ['#dpCase', '#dpWord', '#dpRe'].forEach(s => $(s).onchange = runFind);
  $('#dpFindRes').addEventListener('click', ev => {
    const b = ev.target.closest('.dp-hit'); if (!b) return;
    const kind = b.dataset.kind, rel = b.dataset.rel;
    if (kind === 'text' || kind === 'other') openText(rel, { line: +b.dataset.line, col: +b.dataset.col, len: +b.dataset.len });
    else if (kind === 'whiteboard') openBoard(rel);
    else openExtract(rel).then(() => { if (editor) { editor.revealLineInCenter(+b.dataset.line); editor.setPosition({ lineNumber: +b.dataset.line, column: 1 }); } });
  });
  // replace in all text files with matches (saved at once; open tabs get the new text)
  $('#dpReplAll').onclick = async () => {
    const o = findOpts(); if (!o.query) return;
    const rels = Array.from(new Set(lastHits.filter(h => h.kind === 'text').map(h => h.rel)));
    if (!rels.length) { core.toast(L('No matches in text files.')); return; }
    if (!(await F().confirmBox(L('Replace in {n} files?', { n: rels.length }), L('The files are changed and saved. Open files with unsaved changes are skipped. Ctrl+Z in an open file undoes it there.'), L('Replace all')))) return;
    let re; try { const src = o.regex ? o.query : o.query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); re = new RegExp(o.wholeWord ? `\\b(?:${src})\\b` : src, o.caseSensitive ? 'g' : 'gi'); } catch (e) { core.toast(e.message, 'err'); return; }
    let n = 0;
    for (const rel of rels) {
      const t = byRel(rel, 'text');
      if (t && t.dirty) continue;
      try {
        const r = await host().pf.read(F().folder(), rel);
        const next = r.text.replace(re, $('#dpRepl').value);
        if (next === r.text) continue;
        const w = await host().pf.write({ folder: F().folder(), rel, text: next, encoding: r.encoding, expectMtime: r.mtime });
        if (w.conflict) continue;
        if (t) { t.saved = next; t.mtime = w.mtime; t.model.pushEditOperations([], [{ range: t.model.getFullModelRange(), text: next }], () => null); t.dirty = false; }
        n++;
      } catch (e) { /* skip this file */ }
    }
    drawTabs(); core.toast(L('Replaced in {n} files.', { n }), 'good'); runFind();
  };
  function findInFiles(q) {
    if (!F().has()) { if (SB.demo && SB.demo.blocked) SB.demo.blocked('Project folder, notepad and whiteboards'); return; }
    if (!F().folder()) { core.toast(L('Open or create a project first.')); return; }
    sideView = 'search'; sideOn = true; pane.classList.remove('noside'); show(true);
    const t = cur();
    const sel = q || (editor && t && t.kind !== 'board' && editor.getModel() ? editor.getModel().getValueInRange(editor.getSelection()) : '');
    if (sel && !sel.includes('\n')) $('#dpFind').value = sel;
    $('#dpFind').focus(); $('#dpFind').select(); runFind();
  }

  // ------------------------------------------------------------------ toolbar
  $('#dpSave').onclick = () => save();
  $('#dpSaveAll').onclick = () => saveAll();
  $('#dpFindBtn').onclick = () => editor && editor.getAction('actions.find').run();
  $('#dpReplBtn').onclick = () => editor && editor.getAction('editor.action.startFindReplaceAction').run();
  $('#dpGoto').onclick = () => editor && (editor.focus(), editor.getAction('editor.action.gotoLine').run());
  $('#dpCmd').onclick = () => editor && (editor.focus(), editor.trigger('toolbar', 'editor.action.quickCommand', null));
  $('#dpWrap').onclick = () => toggleWrap();
  $('#dpMini').onclick = () => { const on = !editor.getOption(window.monaco.editor.EditorOption.minimap).enabled; editor.updateOptions({ minimap: { enabled: on } }); localStorage.setItem('sbsim.dp.minimap', on ? '1' : '0'); status(); };
  $('#dpPrev').onclick = () => { const t = cur(); if (t) { setPreview(t, !t.preview); status(); } };
  $('#dpCompare').onclick = ev => { ev.stopPropagation(); $('#dpCompareMenu').classList.toggle('open'); };
  $('#dpCompareMenu').onclick = ev => { const b = ev.target.closest('[data-cmp]'); if (!b) return; $('#dpCompareMenu').classList.remove('open'); compare(b.dataset.cmp); };
  document.addEventListener('click', ev => { if (!ev.target.closest('.dp-dd')) $('#dpCompareMenu').classList.remove('open'); });
  $('#dpDiffClose').onclick = () => closeDiff();
  $('#dpDiffMode').onclick = () => { if (!diffEd) return; const side = $('#dpDiffMode').textContent === L('Inline'); diffEd.updateOptions({ renderSideBySide: !side }); $('#dpDiffMode').textContent = side ? L('Side by side') : L('Inline'); };
  $('#dpDiffNext').onclick = () => { try { diffEd.goToDiff('next'); } catch (e) { /* older editor */ } };
  $('#dpDiffPrev').onclick = () => { try { diffEd.goToDiff('previous'); } catch (e) { /* older editor */ } };
  $('#dpClose').onclick = () => show(false);
  $('#dpAsk').onclick = () => { const t = cur(); if (t) askAbout(t); else SB.agent.open(true); };
  function askAbout(t) {
    if (t.kind === 'board') { t.board.flush().then(() => F().ask(t.rel)); return; }
    F().ask(t.rel, t.kind === 'text' ? t.model.getValue() : null, t.dirty);
  }

  // keys inside the pane stay in the pane (the map underneath must not react); a few are the pane's own
  pane.addEventListener('keydown', ev => {
    const k = ev.key.toLowerCase(), ctrl = ev.ctrlKey || ev.metaKey;
    if (ctrl && k === 's') { ev.preventDefault(); ev.stopPropagation(); if (ev.shiftKey) saveAll(); else save(); return; }
    if (ctrl && k === 'w') { ev.preventDefault(); ev.stopPropagation(); if (active) closeTab(active); return; }
    if (ctrl && ev.shiftKey && k === 'f') { ev.preventDefault(); ev.stopPropagation(); findInFiles(); return; }
    if (ctrl && (ev.key === 'Tab' || ev.key === 'PageDown' || ev.key === 'PageUp')) { ev.preventDefault(); ev.stopPropagation(); if (!tabs.length) return; const i = tabs.findIndex(t => t.id === active); const d = (ev.shiftKey || ev.key === 'PageUp') ? -1 : 1; activate(tabs[(i + d + tabs.length) % tabs.length].id); return; }
    if (ev.key === 'Escape' && !ev.defaultPrevented && !document.querySelector('.monaco-editor .find-widget.visible') && !document.querySelector('.monaco-editor .suggest-widget.visible') && !(ev.target.closest && ev.target.closest('.wb-root'))) { show(false); return; }
    if (ctrl && (k === 'k' || k === 'j') && !ev.shiftKey) return;   // search and AI desk work everywhere
    if (ev.key === 'F1') { if (ev.target.closest && ev.target.closest('#dpEditor, #dpDiff')) ev.stopPropagation(); return; }   // in the editor: its command list
    ev.stopPropagation();
  });
  // the map and the tab bar must not act on keys while the pane is open
  window.addEventListener('keydown', ev => {
    if (!isOpen() || pane.contains(ev.target) || !document.getElementById('modal').classList.contains('hidden')) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(ev.target.tagName)) return;
    const k = ev.key.toLowerCase(), ctrl = ev.ctrlKey || ev.metaKey;
    if (ctrl && (k === 'k' || k === 'j')) return;
    if (ev.target.closest && ev.target.closest('#agentPanel, .search-pal')) return;
    if (ev.key === 'Escape') { show(false); }
    if (ctrl && k === 's') { ev.preventDefault(); save(); }
    ev.stopImmediatePropagation();
  }, true);

  // leaving the app: the main process asks before closing when documents are unsaved
  window.addEventListener('beforeunload', ev => { if (dirtyCount()) { ev.preventDefault(); ev.returnValue = ''; } });

  Object.assign(core.ACTIONS, {
    docs: () => (F().has() ? (F().folder() ? show(!isOpen()) : core.toast(L('Open or create a project first.'))) : SB.demo && SB.demo.blocked('Project folder, notepad and whiteboards')),
    'find-in-files': () => findInFiles()
  });
  window.addEventListener('keydown', ev => {
    if ((ev.ctrlKey || ev.metaKey) && ev.shiftKey && ev.key.toLowerCase() === 'f' && !isOpen() && document.getElementById('modal').classList.contains('hidden')) { ev.preventDefault(); findInFiles(); }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'e' && !ev.shiftKey && document.getElementById('modal').classList.contains('hidden') && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) { ev.preventDefault(); core.runAct('docs'); }
  });

  SB.docs = { show, isOpen, openText, openBoard, openExtract, save, saveAll, closeTab, findInFiles, compare, dirtyCount, markdown, tabs: () => tabs.map(t => ({ id: t.id, rel: t.rel, kind: t.kind, dirty: !!t.dirty })), editor: () => editor, active: () => cur() };
})();
