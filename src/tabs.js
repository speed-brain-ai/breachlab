// Tabs: every open project lives in its own tab and is saved automatically to the library.
// There is no map without a project: a template is only the starting point of a new project
// (the new-project wizard opens with it preselected), and with no project open the start page shows.
// Only the active tab lives in core.S; inactive tabs keep their model, project, undo
// stack, viewport and agent chat in memory (or are loaded lazily after a restart).
'use strict';

(function () {
  const SB = window.SB, core = SB.core, bus = SB.bus;
  const { S, $, $$, esc, toast } = core;
  const SC = () => window.Scenarios.SCENARIOS;
  const KEY = 'sbsim.tabs';
  const ICON_PROJ = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
  const ICON_TPL = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';

  let tabs = [];          // { uid, kind:'project'|'template', projectId, templateId, title, state, loaded, base, forceDirty, snap }
  let active = null;      // uid of the active tab
  let switching = false;
  let seq = 0;
  const cur = () => tabs.find(t => t.uid === active) || null;
  const byUid = uid => tabs.find(t => t.uid === uid) || null;
  const rec = o => Object.assign({ uid: 't' + (++seq), kind: 'project', projectId: null, templateId: null, title: '…', state: null, loaded: false, base: null, forceDirty: false, snap: null }, o);
  const scenOf = p => ({ name: p.name, description: p.description || (p.customer ? 'Customer: ' + p.customer : '') });
  const modalOpen = () => !$('#modal').classList.contains('hidden');

  // --------------------------------------------------------------- state of one tab
  function capture() {
    const chat = SB.agent && SB.agent.chat;
    return { project: S.project, model: S.model, history: S.history, future: S.future, view: Object.assign({}, S.view), scenario: S.scenario, chat: chat ? chat.splice(0) : [] };
  }
  function resetFocus() { if (SB.levels && SB.levels.focus) { SB.levels.focus.nodeId = null; SB.levels.focus.blockId = null; } }
  function restore(st) {
    resetFocus();
    const chat = SB.agent && SB.agent.chat;
    if (chat) { chat.splice(0); chat.push(...(st.chat || [])); }
    S.project = st.project;
    core.loadModel(st.model, st.scenario, { history: st.history, future: st.future, view: st.view });
    SB.project.renderTab();
    bus.emit('project:changed');
  }
  // the active tab follows what is in S (e.g. after "Save as project" or an import)
  function syncActive() {
    const t = cur(); if (!t || !S.project) return;
    if (S.project.transient) { t.kind = 'template'; t.projectId = null; t.templateId = S.project.templateId || t.templateId; }
    else { t.kind = 'project'; t.projectId = S.project.id; t.templateId = null; }
    t.title = S.project.name;
  }
  function templateProject(sc) {
    const p = SB.project.newProject({ name: sc.name, customer: sc.group === 'Challenges' ? 'Challenge' : 'Template', description: sc.description, blueprint: sc.id, notation: sc.notation });
    p.transient = true; p.templateId = sc.id;
    return p;
  }

  // changed = differs from the template as it was opened (line filters, KPI actuals and the simulation log do not count)
  function key(project, model) {
    const m = Object.assign({}, model); delete m.view;
    let p = null;
    if (project) {
      p = Object.assign({}, project); delete p.updatedAt; delete p.simulations;
      p.kpis = (p.kpis || []).map(k => Object.assign({}, k, { actual: null, status: null }));
    }
    return JSON.stringify([m, p]);
  }
  function isDirty(t) {
    if (!t || t.kind !== 'template') return false;
    if (t.forceDirty) return true;
    if (!t.loaded || t.base == null) return false;
    const st = t.uid === active ? { project: S.project, model: S.model } : t.state;
    return !!st && key(st.project, st.model) !== t.base;
  }

  async function ensureLoaded(t) {
    if (t.loaded) return true;
    if (t.kind === 'project') {
      try {
        const d = await SB.host.projectsLoad(t.projectId);
        if (!d || !d.project) return false;
        SB.project.ensureShape(d.project);
        t.state = { project: d.project, model: core.normalizeModel(d.model || d), history: [], future: [], view: null, scenario: scenOf(d.project), chat: [] };
      } catch (e) { return false; }
    } else {
      const sc = SC().find(x => x.id === t.templateId); if (!sc) return false;
      if (t.snap && t.snap.model && t.snap.project) {
        const p = Object.assign(t.snap.project, { transient: true, templateId: sc.id });
        t.state = { project: p, model: core.normalizeModel(t.snap.model), history: [], future: [], view: null, scenario: sc, chat: [] };
      } else {
        t.state = { project: templateProject(sc), model: window.Scenarios.get(sc.id), history: [], future: [], view: null, scenario: sc, chat: [] };
      }
      t.snap = null;
    }
    t.loaded = true;
    return true;
  }

  function blocked() {
    if (S.tweening) return true;
    if (S.busy) { toast('A simulation is running in this tab. Stop it first (Esc), then switch tabs.', 'err'); return true; }
    if (SB.agent && SB.agent.isBusy && SB.agent.isBusy()) { toast('The agent is still working in this tab. Switch when it has finished.', 'err'); return true; }
    return false;
  }

  // --------------------------------------------------------------- switching
  async function activate(uid, o) {
    o = o || {};
    const t = byUid(uid); if (!t) return false;
    if (uid === active && !o.again) return true;
    if (switching) return false;
    if (!o.force && blocked()) return false;
    switching = true;
    try {
      if (!(await ensureLoaded(t))) {
        tabs = tabs.filter(x => x !== t);
        if (!o.quiet) toast(`Could not open "${t.title}". The project may have been deleted.`, 'err');
        render(); persist();
        return false;
      }
      const c = cur();
      if (c && c !== t) {
        if (o.discardCurrent) { SB.project.cancelAutosave(); capture(); }
        else { if (c.kind === 'project') await SB.project.saveNow(); c.state = capture(); }
      }
      const st = t.state; t.state = null;
      active = uid;
      restore(st);
      if (t.kind === 'template' && t.base == null && !t.forceDirty) t.base = key(S.project, S.model);
      syncActive(); render(); persist();
      bus.emit('project:switched', S.project && S.project.id);
      bus.emit('tab:switched', uid);
      return true;
    } finally { switching = false; }
  }

  // opens a new tab and lets fill() put a model and project into S
  async function openNew(fill) {
    if (switching) return false;
    const c = cur();
    if (c && blocked()) return false;
    switching = true;
    const t = rec({ loaded: true });
    try {
      if (c) { if (c.kind === 'project') await SB.project.saveNow(); c.state = capture(); }
      tabs.push(t); active = t.uid;
      resetFocus();
      try { await fill(); }
      catch (err) {
        tabs = tabs.filter(x => x !== t); active = c ? c.uid : null;
        if (c) { const st = c.state; c.state = null; restore(st); }
        render(); toast('Could not open: ' + err.message, 'err');
        return false;
      }
      SB.project.renderTab(); bus.emit('project:changed');
      syncActive();
      if (t.kind === 'template') t.base = key(S.project, S.model);
      render(); persist();
      bus.emit('project:switched', S.project && S.project.id);
      bus.emit('tab:switched', t.uid);
      return true;
    } finally { switching = false; }
  }

  // a template starts a new project: the (empty) wizard opens with it as blueprint
  async function openTemplate(id) {
    const sc = SC().find(x => x.id === id); if (!sc) return false;
    core.closeMenus();
    SB.project.wizard({ blueprint: id });
    return true;
  }
  async function openProject(id) {
    const ex = tabs.find(t => t.kind === 'project' && t.projectId === id);
    if (ex) return activate(ex.uid);
    const t = rec({ kind: 'project', projectId: id });
    tabs.push(t);
    const ok = await activate(t.uid);
    if (!ok && !t.loaded) { tabs = tabs.filter(x => x !== t); render(); }
    return ok;
  }
  // an imported file opens in a new tab; a project that is already open in a tab is imported as a copy
  async function openBundle(d, label) {
    const pid = d && d.project && d.project.id;
    if (pid && tabs.some(t => t.kind === 'project' && t.projectId === pid)) {
      d = Object.assign({}, d, { project: Object.assign({}, d.project, { id: Math.random().toString(36).slice(2, 10), name: (d.project.name || 'Project') + ' (imported)' }) });
    }
    return openNew(() => SB.project.applyBundle(d, label));
  }

  // --------------------------------------------------------------- closing
  function ask(title, text, buttons) {
    return new Promise(resolve => {
      $('#modalCard').className = 'modal-card';
      $('#modalCard').innerHTML = `<h2>${esc(title)}</h2><div class="muted" style="line-height:1.5">${text}</div>
        <div class="actions">${buttons.map(b => `<button data-ans="${b.id}" class="${b.cls || ''}">${esc(b.label)}</button>`).join('')}</div>`;
      $('#modal').classList.remove('hidden');
      const done = v => { core.closeModal(); resolve(v); };
      $$('#modalCard [data-ans]').forEach(b => b.onclick = () => done(b.dataset.ans));
      const obs = new MutationObserver(() => { if ($('#modal').classList.contains('hidden')) { obs.disconnect(); resolve('cancel'); } });
      obs.observe($('#modal'), { attributes: true, attributeFilter: ['class'] });
    });
  }
  function askDiscard(t) {
    return ask('Unsaved template changes', `<b>${esc(t.title)}</b> is a template you have changed. Save the changes as a project, or discard them?`,
      [{ id: 'cancel', label: 'Cancel' }, { id: 'discard', label: 'Discard changes', cls: 'danger' }, { id: 'save', label: 'Save as project…', cls: 'primary' }]);
  }

  async function close(uid, o) {
    o = o || {};
    const t = byUid(uid || active); if (!t || switching) return false;
    if (!o.force && isDirty(t)) {
      if (t.uid !== active && !(await activate(t.uid))) return false;
      const ans = await askDiscard(t);
      if (ans === 'cancel') return false;
      if (ans === 'save') { saveAsProject(); return false; }
    }
    if (t.uid !== active) { tabs = tabs.filter(x => x !== t); render(); persist(); return true; }
    if (!o.force && blocked()) return false;
    if (t.kind === 'project' && !o.noSave) await SB.project.saveNow();
    else SB.project.cancelAutosave();
    let i = tabs.indexOf(t);
    tabs = tabs.filter(x => x !== t);
    for (let guard = 0; tabs.length && guard < 50; guard++) {
      const next = tabs[Math.min(i, tabs.length - 1)];
      if (await activate(next.uid, { discardCurrent: true, force: true, quiet: true })) { persist(); return true; }
      i = Math.min(i, tabs.length);   // activate() removed a tab it could not load
    }
    // the last tab was closed: no project, no map, the start page shows
    showStart();
    return true;
  }
  // --------------------------------------------------------------- start page (no project open)
  function showStart() {
    SB.project.cancelAutosave();
    tabs = []; active = null;
    if (SB.agent) SB.agent.chat.splice(0);
    resetFocus();
    core.loadScenario('blank');   // an empty model, so nothing stale can be edited or saved
    S.project = null;
    S.scenario = { name: '', description: '' };
    SB.project.renderTab();
    bus.emit('project:changed');
    render(); persist();
  }
  async function renderStart() {
    const el = $('#startPage'); if (!el) return;
    const T = (x, v) => (SB.i18n ? SB.i18n.t(x, v) : x);
    const bps = SC().filter(sc => sc.group !== 'Challenges' && sc.id !== 'blank');
    el.innerHTML = `<div class="start-inner">
        <div class="start-head"><span class="brand-mark">🧠</span><div><h1>${esc(SB.appName ? SB.appName() : 'BreachLab')}</h1><div class="muted">${esc(T('Every map belongs to a project. Create one or open one from the library.'))}</div></div></div>
        <div class="start-actions"><button class="primary" id="startNew">${esc(T('New project…'))}</button><button id="startOpen">${esc(T('Open project…'))}</button></div>
        <div class="start-cols">
          <div><div class="section-title">${esc(T('Recent projects'))}</div><div id="startRecent" class="start-list"><div class="muted">…</div></div></div>
          <div><div class="section-title">${esc(T('New project from a template'))}</div><div class="start-list">${bps.map(sc => `<button class="start-item" data-start-tpl="${esc(sc.id)}"><b>${esc(T(sc.name))}</b><small>${esc(T(sc.description))}</small></button>`).join('')}</div></div>
        </div>
      </div>`;
    $('#startNew').onclick = () => SB.project.wizard();
    $('#startOpen').onclick = () => SB.project.libraryDialog();
    el.querySelectorAll('[data-start-tpl]').forEach(b => b.onclick = () => openTemplate(b.dataset.startTpl));
    let list = [];
    try { list = (await SB.host.projectsList()).slice(0, 8); } catch (e) { list = []; }
    const box = $('#startRecent'); if (!box || tabs.length) return;
    box.innerHTML = list.length
      ? list.map(p => `<button class="start-item" data-start-open="${esc(p.id)}"><b>${esc(p.name)}</b><small>${esc([p.customer, p.updatedAt ? new Date(p.updatedAt).toLocaleDateString() : ''].filter(Boolean).join(' · '))}</small></button>`).join('')
      : `<div class="muted">${esc(T('No projects yet.'))}</div>`;
    box.querySelectorAll('[data-start-open]').forEach(b => b.onclick = () => openProject(b.dataset.startOpen));
  }
  async function closeOthers(uid) {
    if (!(await activate(uid))) return;
    const others = tabs.filter(t => t.uid !== uid);
    const dirty = others.filter(isDirty);
    if (dirty.length) {
      const ans = await ask('Close other tabs', `${dirty.length === 1 ? 'One template has' : dirty.length + ' templates have'} unsaved changes (${dirty.map(t => '<b>' + esc(t.title) + '</b>').join(', ')}). They will be lost.`,
        [{ id: 'cancel', label: 'Cancel' }, { id: 'discard', label: 'Close and discard', cls: 'danger' }]);
      if (ans !== 'discard') return;
    }
    tabs = tabs.filter(t => t.uid === uid);
    render(); persist();
  }
  // a deleted project's tab closes without being saved again
  async function forgetProject(id) {
    const t = tabs.find(x => x.kind === 'project' && x.projectId === id); if (!t) return;
    if (t.uid === active) { SB.project.cancelAutosave(); await close(t.uid, { force: true, noSave: true }); }
    else { tabs = tabs.filter(x => x !== t); render(); persist(); }
  }
  function step(dir) {
    if (tabs.length < 2) return;
    const i = tabs.findIndex(t => t.uid === active);
    activate(tabs[(i + dir + tabs.length) % tabs.length].uid);
  }

  // --------------------------------------------------------------- template -> project
  async function saveAsProject(note) {
    const t = cur(), p = S.project;
    if (!t || !p || !p.transient) return;
    const defName = p.name.replace(/^Challenge:\s*/i, '');
    $('#modalCard').className = 'modal-card';
    $('#modalCard').innerHTML = `<h2>Save as project</h2><div class="muted" style="margin-bottom:12px;line-height:1.5">${note ? esc(note) + ' ' : ''}The project gets its own entry in the project library and is saved automatically from now on. The template itself stays unchanged and can be opened again from Templates.</div>
      <div class="field"><label>Project name</label><input id="sa-name" type="text" value="${esc(defName)}"></div>
      <div class="field"><label>Customer / department</label><input id="sa-cust" type="text" value="${esc(p.customer === 'Template' || p.customer === 'Challenge' ? 'Contoso AG' : p.customer)}"></div>
      <div class="field"><label>Description</label><textarea id="sa-desc" rows="3">${esc(p.description || '')}</textarea></div>
      <div class="actions"><button id="sa-cancel">Cancel</button><button id="sa-go" class="primary">Save as project</button></div>`;
    $('#modal').classList.remove('hidden');
    $('#sa-name').focus(); $('#sa-name').select();
    $('#sa-cancel').onclick = core.closeModal;
    $('#sa-go').onclick = async () => {
      const name = $('#sa-name').value.trim() || defName;
      delete p.transient; delete p.templateId;
      p.name = name; p.customer = $('#sa-cust').value.trim() || 'Contoso AG'; p.description = $('#sa-desc').value.trim();
      p.repo = Object.assign({}, p.repo, { name: SB.project.slug(name) });
      p.createdAt = new Date().toISOString();
      S.scenario = scenOf(p);
      $('#scenarioCard').innerHTML = `<b>${esc(p.name)}</b>${esc(S.scenario.description)}`;
      Object.assign(t, { kind: 'project', projectId: p.id, templateId: null, base: null, forceDirty: false, title: name });
      core.closeModal();
      SB.project.touch();
      await SB.project.saveNow();
      render(); persist();
      toast(`Saved as project "${name}". It is in the project library now.`, 'good');
    };
  }
  async function resetTemplate(uid) {
    const t = byUid(uid); if (!t || t.kind !== 'template') return;
    if (isDirty(t)) {
      const ans = await ask('Reset template', `Discard your changes to <b>${esc(t.title)}</b> and load the original template again?`, [{ id: 'cancel', label: 'Cancel' }, { id: 'reset', label: 'Reset', cls: 'danger' }]);
      if (ans !== 'reset') return;
    }
    if (t.uid === active) {
      const sc = SC().find(x => x.id === t.templateId); if (!sc) return;
      resetFocus();
      S.project = templateProject(sc); core.loadScenario(sc.id);
      t.forceDirty = false; t.base = key(S.project, S.model);
      SB.project.renderTab(); bus.emit('project:changed');
    } else Object.assign(t, { state: null, loaded: false, snap: null, forceDirty: false, base: null });
    render(); persist();
  }

  // --------------------------------------------------------------- tab strip
  function render() {
    const host = $('#tabList'); if (!host) return;
    const none = !tabs.length;
    if (document.body.classList.contains('no-project') !== none) { document.body.classList.toggle('no-project', none); if (none) renderStart(); }
    host.innerHTML = tabs.map(t => {
      const on = t.uid === active, d = isDirty(t), tpl = t.kind === 'template';
      const title = on && S.project ? S.project.name : t.title;
      const T = (x, v) => (SB.i18n ? SB.i18n.t(x, v) : x);
      const tip = tpl ? T('Template: {x}\nChanges stay in this tab until you save it as a project.', { x: T(title) }) : T('Project: {x}\nSaved automatically.', { x: title });
      return `<div class="dtab ${tpl ? 'tpl' : 'proj'}${on ? ' on' : ''}${d ? ' dirty' : ''}" role="tab" aria-selected="${on}" data-tab="${t.uid}" title="${esc(tip)}">`
        + `<span class="dtab-ico">${tpl ? ICON_TPL : ICON_PROJ}</span><span class="dtab-name">${esc(tpl ? T(title) : title)}</span>${tpl ? '<span class="dtab-tag">Template</span>' : ''}`
        + `<button class="dtab-x" data-tab-close="${t.uid}" title="${d ? 'Unsaved changes · close (Ctrl+W)' : 'Close (Ctrl+W)'}"><span class="x">×</span><span class="dot">●</span></button></div>`;
    }).join('');
    const on = host.querySelector('.dtab.on'); if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    menus();
  }
  function menuHtml(withProjects) {
    const groups = {};
    SC().forEach(sc => { const g = sc.group || 'Blueprints'; (groups[g] = groups[g] || []).push(sc); });
    const short = s => { s = SB.i18n ? SB.i18n.t(s) : s; return s.length > 100 ? s.slice(0, 98).replace(/\s+\S*$/, '') + '…' : s; };
    let h = withProjects ? `<button data-act="new">New project…<small>your own project, saved automatically</small></button><button data-act="projects">Open project…<small>from the project library</small></button><hr>` : '';
    h += `<div class="menu-note">A template is the starting point of a new project.</div>`;
    ['Start', 'Blueprints', 'Layer demos', 'Challenges'].concat(Object.keys(groups).filter(g => !['Start', 'Blueprints', 'Layer demos', 'Challenges'].includes(g))).forEach(g => {
      if (!groups[g]) return;
      h += `<div class="menu-group">${esc(g)}</div>` + groups[g].map(sc => `<button data-tpl="${esc(sc.id)}"><span>${esc(sc.name)}</span><small>${esc(short(sc.description))}</small></button>`).join('');
    });
    return h;
  }
  function menus() { const a = $('#menu-tpl'), b = $('#menu-newtab'); if (a) a.innerHTML = menuHtml(false); if (b) b.innerHTML = menuHtml(true); }
  function openMenu(id) { core.closeMenus(); menus(); const m = $('#menu-' + id); if (m) m.classList.add('open'); }

  function tabMenu(t, x, y) {
    closeTabMenu();
    const items = t.kind === 'template'
      ? [['saveas', 'Save as project…'], ['reset', 'Reset to original…']]
      : [['edit', 'Edit project…'], ['library', 'Project library…']];
    items.push(null, ['close', 'Close', 'Ctrl+W'], ['others', 'Close other tabs']);
    const m = document.createElement('div');
    m.className = 'ctxmenu'; m.id = 'tabCtx';
    m.innerHTML = items.map(i => i ? `<button data-tm="${i[0]}" ${i[0] === 'others' && tabs.length < 2 ? 'disabled' : ''}><span>${esc(i[1])}</span>${i[2] ? `<small class="muted">${i[2]}</small>` : ''}</button>` : '<div class="sep"></div>').join('');
    document.body.appendChild(m);
    const r = m.getBoundingClientRect();
    m.style.left = Math.min(x, window.innerWidth - r.width - 8) + 'px';
    m.style.top = Math.min(y, window.innerHeight - r.height - 8) + 'px';
    m.addEventListener('click', async ev => {
      const b = ev.target.closest('[data-tm]'); if (!b || b.disabled) return;
      closeTabMenu();
      const a = b.dataset.tm;
      if (a === 'close') return close(t.uid);
      if (a === 'others') return closeOthers(t.uid);
      if (a === 'reset') return resetTemplate(t.uid);
      if (a === 'library') return SB.project.libraryDialog();
      if (!(await activate(t.uid))) return;
      if (a === 'saveas') saveAsProject();
      if (a === 'edit') { core.showTab('project'); SB.project.editor('general'); }
    });
  }
  function closeTabMenu() { const m = $('#tabCtx'); if (m) m.remove(); }
  window.addEventListener('pointerdown', ev => { if (!ev.target.closest('#tabCtx')) closeTabMenu(); }, true);

  const list = $('#tabList');
  list.addEventListener('click', ev => {
    const x = ev.target.closest('[data-tab-close]');
    if (x) { ev.stopPropagation(); close(x.dataset.tabClose); return; }
    const t = ev.target.closest('[data-tab]'); if (t) activate(t.dataset.tab);
  });
  list.addEventListener('auxclick', ev => { const t = ev.target.closest('[data-tab]'); if (t && ev.button === 1) { ev.preventDefault(); close(t.dataset.tab); } });
  list.addEventListener('mousedown', ev => { if (ev.button === 1) ev.preventDefault(); });   // no autoscroll on middle click
  list.addEventListener('contextmenu', ev => { const el = ev.target.closest('[data-tab]'); if (!el) return; ev.preventDefault(); const t = byUid(el.dataset.tab); if (t) tabMenu(t, ev.clientX, ev.clientY); });
  list.addEventListener('wheel', ev => { if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) { list.scrollLeft += ev.deltaY; ev.preventDefault(); } }, { passive: false });
  ['#menu-tpl', '#menu-newtab'].forEach(id => $(id).addEventListener('click', ev => {
    const b = ev.target.closest('[data-tpl]'); if (!b) return;
    core.closeMenus(); openTemplate(b.dataset.tpl);
  }));

  window.addEventListener('keydown', ev => {
    closeTabMenu();
    if (!ev.ctrlKey || ev.altKey || ev.metaKey || modalOpen()) return;
    const k = ev.key.toLowerCase();
    if (k === 'w') { ev.preventDefault(); close(active); }
    else if (ev.key === 'Tab') { ev.preventDefault(); step(ev.shiftKey ? -1 : 1); }
    else if (ev.key === 'PageDown') { ev.preventDefault(); step(1); }
    else if (ev.key === 'PageUp') { ev.preventDefault(); step(-1); }
    else if (k === 't' && !ev.shiftKey) { ev.preventDefault(); openMenu('tpl'); }
  }, true);

  // --------------------------------------------------------------- session (open tabs survive a restart)
  let persistTimer = null;
  function persist() { clearTimeout(persistTimer); persistTimer = setTimeout(persistNow, 300); }
  function persistNow() {
    clearTimeout(persistTimer); persistTimer = null;
    const out = {
      v: 1, active: tabs.findIndex(t => t.uid === active),
      tabs: tabs.map(t => {
        const o = { kind: t.kind, title: t.uid === active && S.project ? S.project.name : t.title };
        if (t.kind === 'project') o.projectId = t.projectId;
        else {
          o.templateId = t.templateId;
          if (isDirty(t)) {   // changed templates keep their changes across a restart
            const st = t.uid === active ? { project: S.project, model: S.model } : (t.state || t.snap);
            if (st) { o.snap = { project: st.project, model: st.model }; o.dirty = true; }
          }
        }
        return o;
      })
    };
    try { localStorage.setItem(KEY, JSON.stringify(out)); }
    catch (e) { try { out.tabs.forEach(o => { delete o.snap; delete o.dirty; }); localStorage.setItem(KEY, JSON.stringify(out)); } catch (e2) { /* ignore */ } }
    if (S.project && !S.project.transient) { try { localStorage.setItem('sbsim.lastProjectId', S.project.id); } catch (e) { /* ignore */ } }
  }
  window.addEventListener('beforeunload', persistNow);

  async function restoreSession() {
    let sess = null;
    try { sess = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { sess = null; }
    if (sess && Array.isArray(sess.tabs)) {
      // template tabs of earlier versions: changed ones are kept as projects, unchanged ones are dropped
      for (const o of sess.tabs) {
        if (!o || o.kind === 'project') continue;
        if (o.dirty && o.snap && o.snap.project && o.snap.model) {
          const p = Object.assign({}, o.snap.project); delete p.transient; delete p.templateId;
          p.updatedAt = p.updatedAt || new Date().toISOString(); p.createdAt = p.createdAt || p.updatedAt;
          try { await SB.host.projectsSave({ project: p, model: o.snap.model }); Object.assign(o, { kind: 'project', projectId: p.id }); } catch (e) { /* dropped */ }
        }
      }
      sess.tabs = sess.tabs.filter(o => o && o.kind === 'project' && o.projectId);
      if (!sess.tabs.length) return false;   // all tabs were closed last time: start page
    }
    if (sess && Array.isArray(sess.tabs) && sess.tabs.length) {
      const seen = new Set();
      tabs = sess.tabs.filter(o => {
        if (!o) return false;
        const id = o.kind === 'project' ? o.projectId : o.templateId;
        if (!id || seen.has(o.kind + id)) return false;
        seen.add(o.kind + id);
        return o.kind === 'project' || SC().some(s => s.id === o.templateId);
      }).map(o => rec({ kind: o.kind === 'project' ? 'project' : 'template', projectId: o.projectId || null, templateId: o.templateId || null, title: o.title || '…', snap: o.snap || null, forceDirty: !!(o.dirty && o.snap) }));
      const first = tabs[Math.max(0, Math.min(tabs.length - 1, sess.active | 0))];
      const order = first ? [first].concat(tabs.filter(t => t !== first)) : [];
      for (const t of order) { if (tabs.includes(t) && await activate(t.uid, { force: true, quiet: true })) return true; }
      tabs = []; active = null;
    }
    // first start with tabs: open the last project in one tab, as before
    const t = rec({ kind: 'project', loaded: true });
    tabs = [t]; active = t.uid;
    if (await SB.project.restoreLast()) { syncActive(); render(); persist(); return true; }
    tabs = []; active = null;
    return false;
  }

  // --------------------------------------------------------------- wiring
  bus.on('project:changed', () => { syncActive(); render(); persist(); });
  bus.on('model:changed', () => { render(); persist(); });
  Object.assign(core.ACTIONS, {
    'tab-close': () => close(active), 'tab-next': () => step(1), 'tab-prev': () => step(-1),
    templates: () => openMenu('tpl'), 'save-as-project': () => saveAsProject()
  });
  menus();

  SB.tabs = {
    list: () => tabs.map(t => ({ uid: t.uid, kind: t.kind, projectId: t.projectId, templateId: t.templateId, title: t.uid === active && S.project ? S.project.name : t.title, active: t.uid === active, dirty: isDirty(t), loaded: t.loaded || t.uid === active })),
    active: () => active, current: () => cur(),
    openProjectIds: () => tabs.filter(t => t.kind === 'project' && t.projectId).map(t => t.projectId),
    activate, openNew, openTemplate, openProject, openBundle, close, closeOthers, forgetProject, saveAsProject, resetTemplate, restore: restoreSession, showStart, persistNow, isDirty, step
  };
})();
