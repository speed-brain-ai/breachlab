// Layers in the main window: ArchiMate / C4 layers stacked on top of the Azure map.
// Level buttons, the layer canvas, the filtered palette, drill-down (right-click, Alt+↑/↓),
// missing-connection findings, AI validation of the layers and the second window (dual screen).
'use strict';

(function () {
  const core = window.SB.core, N = window.SB.notation, UI = window.SB.layerUI, bus = window.SB.bus;
  const { S, $, $$, esc, toast } = core;
  const T = (s, v) => (window.SB.i18n ? window.SB.i18n.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m)));
  const host = () => window.host || {};
  const second = { open: false, available: !!(window.host && window.host.lxwin), sel: null };
  let hintSet = new Set();
  S.lxAiFindings = S.lxAiFindings || [];

  const notation = () => { const n = S.project && S.project.notation; return N.NOTATIONS[n] ? n : 'none'; };
  const levels = () => N.lxLevels(notation());
  const active = () => String(S.level || '').startsWith('lx:');
  const curLayer = () => (active() ? S.level.slice(3) : null);

  // ------------------------------------------------------------------ DOM
  const view = document.createElement('div');
  view.id = 'lxView'; view.className = 'levelview lxview hidden';
  $('#techView').after(view);
  const view3 = document.createElement('div');
  view3.id = 'lx3dView'; view3.className = 'levelview l3view hidden';
  $('#stage').appendChild(view3);
  const pal = document.createElement('div');
  pal.id = 'lxPalette'; pal.className = 'hidden';
  $('#paletteList').after(pal);

  function edit(fn) {
    core.commit();
    N.ensure(S.model);
    fn(S.model);
    core.afterModelChange(true);
  }
  const cv = new window.SB.LayerCanvas(view, {
    main: true,
    model: () => S.model,
    notation,
    edit,
    begin: () => core.commit(),
    end: () => core.afterModelChange(true),
    onSelect: sel => { pinned = null; renderInspector(); core.showTab('props'); sendSel(sel && sel.id); },
    onDrill: (dir, id, layer) => drill(dir, id, layer),
    onNav: dir => step(dir === 'up' ? -1 : 1),
    hint: () => hintSet,
    toast: m => toast(m),
    repoBase: () => (S.project && S.project.repo && S.project.repo.url) || '',
    onSecond: second.available ? () => openSecond() : null,
    on3d: () => open3d()
  });
  // security findings with an attack path, most severe first (for the breach simulation)
  const SEV = ['critical', 'high', 'medium', 'low'];
  const attackPaths = () => S.aiFindings.concat(S.findings).filter(f => f.path && f.path.length > 1).sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity)).map(f => ({ title: f.title, severity: f.severity, path: f.path }));
  const v3 = new window.SB.Layer3D(view3, {
    model: () => S.model, notation,
    startLayer: () => curLayer() || 'logical',
    findings: attackPaths,
    onOpen: (level, id) => { close3d(); gotoEl(level, id); },
    onInspect: id => inspect(id),
    onClose: () => close3d(),
    toast: m => toast(m)
  });
  function open3d(run) {
    if (notation() === 'none') { toast(T('Choose a layer notation for the project first (Project tab).')); return; }
    view3.classList.remove('hidden'); $('#lx3dBtn') && $('#lx3dBtn').classList.add('on');
    v3.setActive(true);
    if (run === 'request') setTimeout(() => v3.runRequest(), 250);
    if (run === 'breach') setTimeout(() => v3.runBreach(), 250);
  }
  function close3d() { if (view3.classList.contains('hidden')) return; if (pinned) { pinned = null; renderInspector(); } v3.stop(); v3.setActive(false); view3.classList.add('hidden'); $('#lx3dBtn') && $('#lx3dBtn').classList.remove('on'); }
  const is3d = () => !view3.classList.contains('hidden');

  // ------------------------------------------------------------------ level buttons
  function syncSeg() {
    const seg = $('#levelSeg'); if (!seg) return;
    seg.querySelectorAll('[data-lxbtn]').forEach(b => b.remove());
    const nt = notation(), logical = seg.querySelector('[data-level="logical"]');
    N.NOTATIONS[nt].layers.forEach(l => {
      const b = document.createElement('button');
      b.dataset.level = 'lx:' + l; b.dataset.lxbtn = '1';
      b.textContent = N.LAYERS[l].short;
      b.title = `${N.LAYERS[l].name} (${N.NOTATIONS[nt].short}) · Alt+↑ / Alt+↓`;
      b.classList.toggle('on', S.level === 'lx:' + l);
      b.onclick = () => window.SB.levels.go('lx:' + l);
      seg.insertBefore(b, logical);
    });
    if (logical) {
      // in a layer notation the map is the Technology layer (ArchiMate) or the Deployment diagram (C4)
      logical.textContent = nt === 'none' ? 'Logical' : N.LOGICAL[nt].short;
      logical.title = nt === 'none' ? 'Logical level (map)' : nt === 'c4' ? 'Deployment: the Azure map. In C4 the containers are deployed here, not the components or the code.' : 'Technology layer: the Azure map';
      logical.classList.toggle('lx-bottom', nt !== 'none');
    }
    seg.classList.toggle('lx-on', nt !== 'none');
    $('#lxSecondBtn') && $('#lxSecondBtn').classList.toggle('hidden', nt === 'none' || !second.available);
    $('#lx3dBtn') && $('#lx3dBtn').classList.toggle('hidden', nt === 'none');
    if (nt === 'none') close3d();
  }
  // top bar: 3D view
  {
    const b = document.createElement('button');
    b.id = 'lx3dBtn'; b.className = 'icon hidden'; b.title = '3D view of all layers and their connections (3)';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M12 2.5l8.5 4.8v9.4L12 21.5l-8.5-4.8V7.3z"/><path d="M3.5 7.3L12 12l8.5-4.7M12 12v9.5"/></svg>';
    b.onclick = () => (is3d() ? close3d() : open3d());
    $('#mapBtn').before(b);
  }
  // a button in the top bar for the second window
  if (second.available) {
    const b = document.createElement('button');
    b.id = 'lxSecondBtn'; b.className = 'icon hidden'; b.title = 'Second window: show a layer on the second screen';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><rect x="2.5" y="5" width="11" height="9" rx="1.5"/><rect x="10.5" y="10" width="11" height="9" rx="1.5"/></svg>';
    b.onclick = () => (second.open ? closeSecond() : openSecond());
    $('#mapBtn').before(b);
  }

  // ------------------------------------------------------------------ show / hide (called by levels.go)
  function show(layer) {
    view.classList.remove('hidden');
    $('#paletteList').classList.add('hidden'); pal.classList.remove('hidden');
    $('#paletteSearch').placeholder = T('Search {layer} elements…', { layer: N.LAYERS[layer] ? T(N.LAYERS[layer].short) : '' });
    $('#paletteSearch').value = '';
    renderPalette();
    cv.setLayer(layer);
    renderInspector();
    core.showTab('props');
    $('#modeInfo').textContent = `${N.NOTATIONS[notation()].short} · ${N.LAYERS[layer] ? N.LAYERS[layer].name : layer}`;
    hintSet = second.sel ? UI.related(S.model, second.sel) : new Set();
  }
  function hide() {
    if (view.classList.contains('hidden')) return;
    view.classList.add('hidden');
    pal.classList.add('hidden'); $('#paletteList').classList.remove('hidden');
    $('#paletteSearch').placeholder = 'Search Azure + hybrid services…';
    $('#paletteSearch').value = ''; $('#paletteSearch').dispatchEvent(new Event('input'));
    $('#modeInfo').textContent = S.mode === 'layered' ? 'Layered view' : 'Topology view';
  }
  function renderPalette() { if (active()) UI.renderPalette(pal, notation(), curLayer(), $('#paletteSearch').value, type => { const r = cv.svg.getBoundingClientRect(); const w = cv.toWorld(r.left + r.width / 2, r.top + r.height / 2); cv.addElement(type, w.x, w.y); }); }
  $('#paletteSearch').addEventListener('input', () => { if (active()) renderPalette(); });

  function inspectorCtx() {
    return {
      model: S.model, notation: notation(), layer: curLayer(), sel: cv.sel, edit,
      repoBase: (S.project && S.project.repo && S.project.repo.url) || '', toast: m => toast(m),
      importCode: host().code ? again => importCode(again) : null,
      codeSource: S.project && S.project.codeImport ? (S.project.codeImport.source === 'git' ? S.project.codeImport.url : S.project.codeImport.path) : '',
      findings: findings(),
      select: sel => { cv.select(sel); if (sel) cv.reveal(sel.id); },
      drill: (dir, id, layer) => drill(dir, id, layer),
      goto: (level, id) => gotoEl(level, id)
    };
  }
  // properties of an element picked outside the 2D canvas (right-click in the 3D view, here or in the second window):
  // shown in the Properties panel without leaving the current view; editable like on its own layer
  let pinned = null;
  function inspect(id) {
    if (core.nodeById(id)) { pinned = { az: id }; core.select({ type: 'node', id }); core.showTab('props'); return; }
    const e = N.elById(S.model, id); if (!e) return;
    pinned = { el: id };
    renderInspector(); core.showTab('props');
  }
  function renderPinned() {
    if (!pinned) return false;
    if (pinned.az) return core.nodeById(pinned.az) ? true : (pinned = null, false);
    const e = N.elById(S.model, pinned.el); if (!e) { pinned = null; return false; }
    const ctx = Object.assign(inspectorCtx(), {
      layer: e.layer, sel: { kind: 'el', id: e.id },
      select: sel => { if (sel && sel.kind === 'el' && N.elById(S.model, sel.id)) inspect(sel.id); },
      drill: (dir, id, layer) => { pinned = null; close3d(); drill(dir, id, layer); },
      goto: (level, id) => { pinned = null; close3d(); gotoEl(level, id); }
    });
    UI.renderInspector($('#tab-props'), ctx);
    const t = $('#tab-props .p-title');
    if (t) t.insertAdjacentHTML('beforebegin', `<div class="lx-pinned">${esc(T('From the 3D view'))} · ${esc(T(N.LAYERS[e.layer].short))}<button class="icon" id="lxi-unpin" title="${esc(T('Back to the selection of this view'))}">✕</button></div>`);
    const u = $('#lxi-unpin'); if (u) u.onclick = () => { pinned = null; v3.select(null); if (active()) renderInspector(); else core.select(null); };
    return true;
  }
  function renderInspector() { if (renderPinned()) return; if (active()) UI.renderInspector($('#tab-props'), inspectorCtx()); }

  // ------------------------------------------------------------------ navigation
  async function gotoEl(level, id) {
    await window.SB.levels.go(level);
    if (level === 'logical') { if (core.nodeById(id)) { window.SB.levels.focusNode(id); } return; }
    if (id && N.elById(S.model, id)) { cv.select({ kind: 'el', id }); cv.setFocus({ ids: new Set([id]), label: N.elById(S.model, id).name || '' }); setTimeout(() => { if (cv.focus && cv.focus.ids.size === 1) cv.setFocus(null); }, 1800); }
  }
  // dir: 'down' or 'up'; id: element (or Azure node) to drill from; layer: the target layer id ('logical' for the map)
  async function drill(dir, id, layer) {
    const m = S.model;
    const label = N.elById(m, id) ? (N.elById(m, id).name || '') : (core.nodeById(id) ? core.nodeById(id).label : id);
    const ids = new Set(dir === 'down' ? N.linksDown(m, id, layer).map(l => l.to) : N.linksUp(m, id).filter(l => N.layerOfId(m, l.from) === layer).map(l => l.from));
    if (layer === 'logical') {
      await window.SB.levels.go('logical', { keepView: true });
      if (!ids.size) { toast(T('{name} is not linked to any Azure resource yet. Link it in the Properties panel of the layer above.', { name: label })); return; }
      flashAzure(ids, label);
      return;
    }
    await window.SB.levels.go('lx:' + layer);
    if (dir === 'up' && !ids.size) { toast(T('Nothing in the {layer} uses {name} yet.', { layer: N.LAYERS[layer].name, name: label })); cv.setFocus(null); return; }
    cv.setFocus({ from: dir === 'down' ? id : null, ids, label: dir === 'down' ? T('Inside {name} · {n}', { name: label, n: ids.size }) : T('Uses {name} · {n}', { name: label, n: ids.size }) });
    if (dir === 'down' && !ids.size) toast(T('Nothing linked yet: elements you add now belong to {name}.', { name: label }));
  }
  function flashAzure(ids, label) {
    core.els.nodes.forEach((g, nid) => g.classList.toggle('dim', !ids.has(nid)));
    core.els.edges.forEach(g => g.classList.add('dim'));
    ids.forEach(nid => core.flashNode(nid));
    core.banner('info', T('Runs on: {name}', { name: label }), [...ids].map(nid => (core.nodeById(nid) || {}).label).filter(Boolean).join(' · '));
    setTimeout(() => { core.els.nodes.forEach(g => g.classList.remove('dim')); core.els.edges.forEach(g => g.classList.remove('dim')); core.banner(null); }, 3600);
  }
  // Alt+↑ / Alt+↓: one layer up or down; with a selection it drills into what is linked
  async function step(delta) {
    const nt = notation();
    const st = nt === 'none' ? ['architecture', 'logical', 'technical'] : ['architecture'].concat(N.stack(nt));
    const i = st.indexOf(S.level);
    if (i < 0) return;
    const j = i + delta;
    if (j < 0 || j >= st.length) { toast(T(delta < 0 ? 'This is the top layer.' : 'This is the bottom layer.')); return; }
    const to = st[j];
    // with a selected element: follow its links
    if (active() && cv.sel && cv.sel.kind === 'el' && to !== 'architecture') {
      const el = N.elById(S.model, cv.sel.id);
      const target = to === 'technical' ? null : N.layerOfLevel(to);
      if (el && target && (delta > 0 ? N.downLayers(el).includes(target) : (N.LAYERS[target] && N.LAYERS[target].down.includes(el.layer)))) return drill(delta > 0 ? 'down' : 'up', el.id, target);
    }
    if (S.level === 'logical' && S.sel && S.sel.type === 'node') {
      if (delta < 0 && to.startsWith('lx:')) return drill('up', S.sel.id, to.slice(3));
      if (delta > 0 && to === 'technical') { bus.emit('drill', { to: 'technical', nodeId: S.sel.id }); return; }
    }
    await window.SB.levels.go(to);
  }

  // ------------------------------------------------------------------ keyboard
  window.addEventListener('keydown', ev => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) || document.activeElement.isContentEditable;
    if (typing || !$('#modal').classList.contains('hidden')) return;
    if (is3d()) {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); if (v3.sim) v3.stop(); else close3d(); return; }
      if (ev.key === '3' && !ev.ctrlKey && !ev.altKey) { ev.preventDefault(); ev.stopPropagation(); close3d(); return; }
      if (!ev.ctrlKey) { ev.stopPropagation(); return; }   // the map below gets no keys while the 3D view is open
    } else if (ev.key === '3' && !ev.ctrlKey && !ev.altKey && notation() !== 'none' && (active() || S.level === 'logical')) { ev.preventDefault(); ev.stopPropagation(); open3d(); return; }
    if (ev.altKey && !ev.ctrlKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
      ev.preventDefault(); ev.stopPropagation();
      step(ev.key === 'ArrowUp' ? -1 : 1);
      return;
    }
    if (!active()) return;
    if (cv.key(ev)) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);

  // ------------------------------------------------------------------ code level: import from a repository (codescan.js in the main process)
  async function importCode(again) {
    const prev = (S.project && S.project.codeImport) || {};
    const def = Object.assign({ source: 'folder', path: (S.project && ((S.project.repo && S.project.repo.localPath) || S.project.folder)) || '', url: (S.project && S.project.repo && S.project.repo.url) || '', branch: '', subdir: '', langs: ['python', 'js'], detail: 'symbols', tests: true }, prev);
    if (again && prev.source) return runImport(def);
    const card = $('#modalCard');
    card.className = 'modal-card wide';
    card.innerHTML = `<h2>${esc(T('Import code from a repository'))}</h2>
      <div class="muted" style="margin-bottom:12px;line-height:1.5">${esc(T('Reads Python and JavaScript / TypeScript files and creates the Code level: packages (folders), modules (files), classes and functions, with the imports as relationships and a repository link on every element. Importing again updates the elements, keeps their positions and their assignment to components, and removes what no longer exists. Elements you drew yourself stay.'))}</div>
      <div class="field"><label><input type="radio" name="ci-src" value="folder" ${def.source !== 'git' ? 'checked' : ''}> ${esc(T('Local folder (a clone of the repository)'))}</label>
        <div class="row" style="margin:4px 0 0 22px"><input id="ci-path" type="text" value="${esc(def.path)}" style="flex:1" placeholder="C:\\\\code\\\\my-repo"><button id="ci-pick">${esc(T('Choose…'))}</button></div></div>
      <div class="field"><label><input type="radio" name="ci-src" value="git" ${def.source === 'git' ? 'checked' : ''}> ${esc(T('Git URL (cloned read-only into the data folder, shallow)'))}</label>
        <div class="grid2" style="margin:4px 0 0 22px"><input id="ci-url" type="text" value="${esc(def.url)}" placeholder="https://github.com/org/repo.git"><input id="ci-branch" type="text" value="${esc(def.branch)}" placeholder="${esc(T('branch (default branch if empty)'))}"></div></div>
      <div class="grid2"><div class="field"><label>${esc(T('Only this subfolder (optional)'))}</label><input id="ci-sub" type="text" value="${esc(def.subdir)}" placeholder="backend/app"></div>
        <div class="field"><label>${esc(T('Level of detail'))}</label><select id="ci-detail"><option value="symbols">${esc(T('Packages, modules, classes and functions'))}</option><option value="modules">${esc(T('Packages and modules only'))}</option></select></div></div>
      <div class="row" style="gap:18px;margin:2px 0 8px"><label class="check"><input id="ci-py" type="checkbox" ${def.langs.includes('python') ? 'checked' : ''}> Python</label><label class="check"><input id="ci-js" type="checkbox" ${def.langs.includes('js') ? 'checked' : ''}> JavaScript / TypeScript</label><label class="check"><input id="ci-tests" type="checkbox" ${def.tests ? 'checked' : ''}> ${esc(T('Tests'))}</label></div>
      <div id="ci-result" class="muted" style="min-height:22px"></div>
      <div class="actions"><button id="ci-cancel">${esc(T('Cancel'))}</button><button id="ci-go" class="primary">${esc(T('Scan and import'))}</button></div>`;
    $('#modal').classList.remove('hidden');
    $('#ci-detail').value = def.detail;
    $('#ci-pick').onclick = async () => { const f = await window.host.pickFolder(); if (f) { $('#ci-path').value = f; card.querySelector('[name=ci-src][value=folder]').checked = true; } };
    $('#ci-url').onfocus = () => { card.querySelector('[name=ci-src][value=git]').checked = true; };
    $('#ci-cancel').onclick = () => core.closeModal();
    $('#ci-go').onclick = () => runImport({
      source: card.querySelector('[name=ci-src]:checked').value, path: $('#ci-path').value.trim(), url: $('#ci-url').value.trim(), branch: $('#ci-branch').value.trim(),
      subdir: $('#ci-sub').value.trim(), detail: $('#ci-detail').value, tests: $('#ci-tests').checked, langs: [$('#ci-py').checked && 'python', $('#ci-js').checked && 'js'].filter(Boolean)
    }, true);
  }
  async function runImport(o, inDialog) {
    const res = inDialog ? $('#ci-result') : null;
    const say = (t, err) => { if (res) { res.textContent = t; res.style.color = err ? 'var(--caution)' : ''; } else if (err) toast(t, 'err'); };
    if (inDialog) $('#ci-go').disabled = true;
    say(T(o.source === 'git' ? 'Cloning and scanning…' : 'Scanning…'));
    let scan;
    try { scan = await host().code.scan(o); }
    catch (e) { say(e.message, true); if (inDialog) $('#ci-go').disabled = false; return; }
    core.commit();
    const r = N.mergeCode(S.model, scan, { detail: o.detail, tests: o.tests, webBase: scan.webBase, branch: scan.branch });
    if (r.error) { S.history.pop(); say(r.error, true); if (inDialog) $('#ci-go').disabled = false; return; }
    if (S.project) { S.project.codeImport = o; window.SB.project.touch(); }
    core.afterModelChange(true);
    if (inDialog) { core.closeModal(); $('#modalCard').innerHTML = ''; }
    if (S.level !== 'lx:c4-code') await window.SB.levels.go('lx:c4-code');
    cv.fit();
    toast(T('Code imported: {f} files ({c} classes, {fn} functions) · {a} new, {u} updated, {d} removed.', { f: scan.counts.files, c: scan.counts.classes, fn: scan.counts.functions, a: r.added, u: r.updated, d: r.removed }) + (scan.truncated ? ' ' + T('(only the first 3000 files)') : ''), 'good');
  }

  // ------------------------------------------------------------------ findings
  function findings() { return N.analyze(S.model, notation()).concat(S.lxAiFindings || []); }
  function findingsHtml() {
    const fs = findings();
    if (!fs.length) return '';
    const row = f => `<div class="finding ${f.severity}" data-lxf="${esc(f.id)}"><div class="f-top"><span class="sev ${f.severity}">${f.severity}</span><span class="src ${f.source === 'ai' ? 'ai' : ''}">${f.source === 'ai' ? 'AI judge' : 'Layer check'}</span></div><div class="f-title">${esc(f.title)}</div><div class="f-detail">${esc(f.detail)}</div><div class="f-actions">${f.elements.length || (f.azure || []).length ? '<button data-lxact="open">Open</button>' : ''}${f.fix ? '<button data-lxact="fix" class="primary">Add it</button>' : ''}</div></div>`;
    return `<div class="section-title">${esc(N.NOTATIONS[notation()].short)} layers · missing connections</div>` + fs.map(row).join('');
  }
  function bindFindings(root) {
    root.querySelectorAll('[data-lxf] button').forEach(b => b.onclick = async ev => {
      ev.stopPropagation();
      const f = findings().find(x => x.id === b.closest('[data-lxf]').dataset.lxf); if (!f) return;
      if (b.dataset.lxact === 'fix') { UI.applyFix(inspectorCtx(), f); return; }
      const first = f.open || f.elements[0];
      if (first && N.elById(S.model, first)) {
        await window.SB.levels.go('lx:' + N.elById(S.model, first).layer);
        cv.select({ kind: 'el', id: first });
        cv.setFocus({ ids: new Set(f.elements), label: f.title.length > 48 ? f.title.slice(0, 47) + '…' : f.title });
      } else if ((f.azure || []).length) { await window.SB.levels.go('logical', { keepView: true }); flashAzure(new Set(f.azure), f.title); }
    });
  }

  // ------------------------------------------------------------------ AI validation of the layers
  async function aiValidate(o) {
    o = o || {};
    const nt = notation();
    if (nt === 'none' || !hasElements()) { if (!o.quiet) toast(T('Add elements to the layers first.')); return null; }
    if (!o.quiet) core.banner('info', T('AI judge is checking the layers…'), T('It looks for missing relationships and links between {layers} and the Azure map.', { layers: N.NOTATIONS[nt].layers.map(l => N.LAYERS[l].short).join(', ') }), { sticky: true });
    try {
      const r = await window.AI.validateLayers(S.model, nt, N.analyze(S.model, nt));
      S.lxAiFindings = r.findings;
      if (!o.quiet) core.banner(r.findings.some(f => f.severity === 'high' || f.severity === 'critical') ? 'breach' : 'ok', T('Layer check: {n} missing connections', { n: r.findings.length }), r.summary || '');
      afterFindings();
      if (!o.quiet) setTimeout(() => core.banner(null), 6000);
      return r;
    } catch (err) {
      if (!o.quiet) { core.banner(null); toast(T('AI layer check failed: {msg}', { msg: err.message }), 'err'); }
      throw err;
    }
  }
  function afterFindings() { core.updateStatus(); if (active()) { cv.render(); renderInspector(); } }
  const hasElements = () => N.lxOf(S.model).nodes.some(n => N.notationOf(n.layer) === notation());

  // ------------------------------------------------------------------ Azure map: context menu entries
  function azureMenu(id) {
    const nt = notation(); if (nt === 'none') return [];
    return Object.values(N.LAYERS).filter(L => L.notation === nt && L.down.includes('logical')).map(L => {
      const n = N.linksUp(S.model, id).filter(k => N.layerOfId(S.model, k.from) === L.id).length;
      return { label: T('Drill up → {layer}', { layer: L.short }), hint: n ? `${n} linked` : 'Alt+↑', run: () => drill('up', id, L.id) };
    });
  }

  // ------------------------------------------------------------------ second window (dual screen)
  const slim = m => ({
    nodes: (m.nodes || []).map(n => ({ id: n.id, kind: n.kind, label: n.label, x: n.x, y: n.y })),
    zones: (m.zones || []).map(z => ({ id: z.id, kind: z.kind, label: z.label, x: z.x, y: z.y, w: z.w, h: z.h })),
    edges: (m.edges || []).map(e => ({ id: e.id, from: e.from, to: e.to, kind: e.kind })),
    edgeTypes: m.edgeTypes || [], lx: N.lxOf(m)
  });
  let sendT = null;
  function broadcast(now) {
    if (!second.open) return;
    clearTimeout(sendT);
    const go = () => host().lxwin.send({ t: 'state', model: slim(S.model), notation: notation(), project: S.project ? S.project.name : '', mainLevel: S.level, aiFindings: S.lxAiFindings || [], attackPaths: attackPaths(), repoBase: (S.project && S.project.repo && S.project.repo.url) || '' });
    if (now) go(); else sendT = setTimeout(go, 60);
  }
  function sendSel(id) { if (second.open) host().lxwin.send({ t: 'select', id: id || null }); }
  async function openSecond() {
    if (!second.available) { toast(T('The second window needs the desktop app.')); return; }
    if (notation() === 'none') { toast(T('Choose a layer notation for the project first (Project tab).')); return; }
    try { await host().lxwin.open(); second.open = true; $('#lxSecondBtn') && $('#lxSecondBtn').classList.add('on'); broadcast(true); }
    catch (e) { toast(T('Could not open the second window: {msg}', { msg: e.message }), 'err'); }
  }
  async function closeSecond() { try { await host().lxwin.close(); } catch (e) { /* closed already */ } second.open = false; $('#lxSecondBtn') && $('#lxSecondBtn').classList.remove('on'); }
  if (second.available) host().lxwin.onMessage(msg => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'hello') { second.open = true; $('#lxSecondBtn') && $('#lxSecondBtn').classList.add('on'); broadcast(true); }
    else if (msg.t === 'closed') { second.open = false; second.sel = null; hintSet = new Set(); $('#lxSecondBtn') && $('#lxSecondBtn').classList.remove('on'); if (active()) cv.render(); }
    else if (msg.t === 'edit' && msg.lx && typeof msg.lx === 'object') {
      core.commit();
      S.model.lx = msg.lx; N.ensure(S.model);
      core.afterModelChange(true);
    }
    else if (msg.t === 'undo') core.undo();
    else if (msg.t === 'redo') core.redo();
    else if (msg.t === 'select') {
      second.sel = msg.id || null;
      hintSet = second.sel ? UI.related(S.model, second.sel) : new Set();
      if (active()) cv.render();
      core.els.nodes.forEach((g, nid) => g.classList.toggle('lx-hint', hintSet.has(nid) && nid !== second.sel));
    }
    else if (msg.t === 'goto' && typeof msg.level === 'string') gotoEl(msg.level, msg.id);
    else if (msg.t === 'inspect' && typeof msg.id === 'string') inspect(msg.id);
    else if (msg.t === 'aivalidate') aiValidate().then(() => broadcast(true)).catch(() => broadcast(true));
  });

  // ------------------------------------------------------------------ events
  bus.on('model:changed', () => {
    if (S.model.lx) N.prune(S.model);
    if (active()) cv.render();
    if (active() || pinned) renderInspector();
    if (is3d()) v3.refresh();
    broadcast();
  });
  bus.on('selection', sel => {
    if (pinned && pinned.az && !(sel && sel.type === 'node' && sel.id === pinned.az)) pinned = null;
    if (active() || pinned) renderInspector();
    if (sel && sel.type === 'node') sendSel(sel.id);
  });
  const projectChanged = () => {
    syncSeg();
    if (active() && !levels().includes(S.level)) window.SB.levels.go('logical');
    else if (active()) { renderPalette(); cv.render(); renderInspector(); }
    broadcast();
  };
  bus.on('project:changed', projectChanged);
  bus.on('tab:switched', () => { S.lxAiFindings = []; second.sel = null; hintSet = new Set(); projectChanged(); });
  bus.on('model:loaded', () => {
    S.lxAiFindings = []; cv.views = {}; cv.view = null; cv.focus = null; cv.sel = null;
    if (active() && levels().includes(S.level)) { cv.layer = null; cv.setLayer(curLayer()); }
    broadcast();
  });
  bus.on('level', () => { pinned = null; syncSeg(); if (is3d()) close3d(); broadcast(); });

  function setNotation(nt) {
    if (!S.project || !N.NOTATIONS[nt]) return;
    S.project.notation = nt;
    window.SB.project.touch();
    syncSeg();
    if (nt !== 'none') toast(T('{n}: the layers appear in the top bar next to Logical. Alt+↑ / Alt+↓ moves between them.', { n: N.NOTATIONS[nt].name }), 'good');
    if (active() && !levels().includes(S.level)) window.SB.levels.go('logical');
  }

  window.SB.layers = {
    levels, notation, setNotation, show, hide, step, drill, isActive: active, layer: curLayer,
    findings, findingsHtml, bindFindings, aiValidate, hasElements, azureMenu, openSecond, closeSecond,
    names: level => (level.startsWith('lx:') && N.LAYERS[level.slice(3)] ? N.LAYERS[level.slice(3)] : null),
    canvas: cv, sync: syncSeg, view3d: v3, open3d, close3d, is3d, inspect, gotoEl
  };
  core.ACTIONS.lxwin = () => (second.open ? closeSecond() : openSecond());
  core.ACTIONS.lx3d = () => (is3d() ? close3d() : open3d());
  core.ACTIONS['lx3d-request'] = () => open3d('request');
  core.ACTIONS['lx3d-breach'] = () => open3d('breach');
  syncSeg();
  // after a reload of the main window the second window may still be open
  if (second.available && host().lxwin.isOpen) host().lxwin.isOpen().then(o => { if (o) { second.open = true; $('#lxSecondBtn') && $('#lxSecondBtn').classList.add('on'); broadcast(true); } }).catch(() => {});
})();
