// Second window (dual screen): one ArchiMate / C4 layer, or the Azure map read-only.
// The main window owns the model and the undo history; this window keeps a copy,
// sends every edit back ({ t: 'edit', lx }) and receives the new state ({ t: 'state', ... }).
'use strict';

(function () {
  const N = window.SB.notation, UI = window.SB.layerUI;
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = (s, v) => (window.SB.i18n ? window.SB.i18n.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m)));
  const link = window.host && window.host.lxwin;
  const st = { model: { nodes: [], zones: [], edges: [], lx: { nodes: [], edges: [], links: [] } }, notation: 'none', project: '', mainLevel: 'logical', aiFindings: [], attackPaths: [], layer: null, follow: false, hint: new Set(), got: false, three: false };

  function toast(msg, kind) {
    const t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.textContent = msg;
    $('#toasts').appendChild(t); setTimeout(() => { t.style.transition = 'opacity .4s'; t.style.opacity = 0; setTimeout(() => t.remove(), 400); }, 3600);
  }
  const send = msg => { if (link) link.send(msg); };
  // edits change the local copy and go to the main window, which records them for undo
  function edit(fn) { N.ensure(st.model); fn(st.model); pushEdit(); }
  function pushEdit() { send({ t: 'edit', lx: st.model.lx }); refresh(); }

  const layers = () => (N.NOTATIONS[st.notation] || N.NOTATIONS.none).layers.concat(st.notation === 'none' ? [] : ['logical']);
  const cv = new window.SB.LayerCanvas($('#lxwView'), {
    model: () => st.model,
    notation: () => st.notation,
    edit,
    begin: () => {},
    end: () => pushEdit(),
    onSelect: sel => { renderInspector(); send({ t: 'select', id: sel ? sel.id : null }); },
    onDrill: (dir, id, layer) => drill(dir, id, layer),
    onNav: dir => step(dir === 'up' ? -1 : 1),
    hint: () => st.hint,
    repoBase: () => st.repoBase || '',
    toast
  });

  // the 3D view of all layers (like in the main window): on the second screen while you edit on the first
  const v3 = new window.SB.Layer3D($('#lxw3d'), {
    model: () => st.model, notation: () => st.notation,
    startLayer: () => st.layer || 'logical',
    findings: () => st.attackPaths || [],
    onOpen: (level, id) => { show3d(false); gotoEl(level, id); },
    // the properties of an element right-clicked here appear in the main window (the Properties panel there)
    onInspect: id => { send({ t: 'inspect', id }); toast(T('Properties: see the main window')); },
    toast
  });
  function show3d(on) {
    st.three = !!on;
    $('#lxw3d').classList.toggle('hidden', !on); $('#lxwView').classList.toggle('hidden', on);
    $('#palette').classList.toggle('hidden', on); $('#inspector').classList.toggle('hidden', on);
    v3.setActive(on);
    renderSeg();
  }

  // ------------------------------------------------------------------ layers
  function setLayer(layer) {
    if (!layers().includes(layer)) return;
    if (st.three) show3d(false);
    st.layer = layer;
    $('#lxwSearch').value = '';
    renderSeg(); renderPalette();
    cv.setLayer(layer);
    renderInspector();
  }
  function step(delta) {
    const ls = layers(), i = ls.indexOf(st.layer), j = i + delta;
    if (i < 0 || j < 0 || j >= ls.length) { toast(T(delta < 0 ? 'This is the top layer.' : 'This is the bottom layer.')); return; }
    if (cv.sel && (cv.sel.kind === 'el' || cv.sel.kind === 'az')) {
      const el = N.elById(st.model, cv.sel.id), target = ls[j];
      if (el && delta > 0 && N.downLayers(el).includes(target)) return drill('down', el.id, target);
      if (delta < 0 && N.LAYERS[target] && N.LAYERS[target].down.includes(el ? el.layer : 'logical')) return drill('up', cv.sel.id, target);
    }
    setLayer(ls[j]);
  }
  function drill(dir, id, layer) {
    const m = st.model;
    const label = UI.elLabel(m, id);
    const ids = new Set(dir === 'down' ? N.linksDown(m, id, layer).map(l => l.to) : N.linksUp(m, id).filter(l => N.layerOfId(m, l.from) === layer).map(l => l.from));
    setLayer(layer);
    if (dir === 'up' && !ids.size) { toast(T('Nothing in the {layer} uses {name} yet.', { layer: UI.layerName(st.notation, layer), name: label })); return; }
    cv.setFocus({ from: dir === 'down' && layer !== 'logical' ? id : null, ids, label: dir === 'down' ? T('Inside {name} · {n}', { name: label, n: ids.size }) : T('Uses {name} · {n}', { name: label, n: ids.size }) });
  }
  function gotoEl(level, id) {
    const layer = level === 'logical' ? 'logical' : N.layerOfLevel(level);
    if (!layers().includes(layer)) { send({ t: 'goto', level, id }); return; }
    setLayer(layer);
    if (id) { cv.select(layer === 'logical' ? { kind: 'az', id } : { kind: 'el', id }); cv.reveal(id); }
  }

  // ------------------------------------------------------------------ render
  function renderSeg() {
    const ls = layers();
    $('#lxwSeg').innerHTML = ls.map(l => `<button data-l="${esc(l)}" class="${l === st.layer && !st.three ? 'on' : ''}" title="${esc(T(UI.layerName(st.notation, l)))}">${esc(T(UI.layerShort(st.notation, l)))}</button>`).join('') +
      (ls.length ? `<button data-3d="1" class="${st.three ? 'on' : ''}" title="${esc(T('3D view of all layers and their connections (3)'))}">◈ 3D</button>` : '');
    $('#lxwSeg').querySelectorAll('[data-l]').forEach(b => b.onclick = () => { st.follow = false; $('#lxwFollow').classList.remove('on'); setLayer(b.dataset.l); });
    $('#lxwSeg').querySelectorAll('[data-3d]').forEach(b => b.onclick = () => show3d(!st.three));
  }
  function renderPalette() {
    if (!st.layer) { $('#lxwPalette').innerHTML = ''; return; }
    UI.renderPalette($('#lxwPalette'), st.notation, st.layer, $('#lxwSearch').value, type => { const r = cv.svg.getBoundingClientRect(); const w = cv.toWorld(r.left + r.width / 2, r.top + r.height / 2); cv.addElement(type, w.x, w.y); });
  }
  function renderInspector() {
    if (!st.layer) return;
    UI.renderInspector($('#lxwInspector'), {
      model: st.model, notation: st.notation, layer: st.layer, sel: cv.sel, edit, repoBase: st.repoBase || '', toast,
      findings: N.analyze(st.model, st.notation).concat(st.aiFindings || []),
      select: sel => { cv.select(sel); if (sel) cv.reveal(sel.id); }, drill, goto: gotoEl
    });
  }
  function refresh() { cv.render(); renderInspector(); }
  $('#lxwSearch').addEventListener('input', renderPalette);
  $('#lxwFollow').onclick = () => { st.follow = !st.follow; $('#lxwFollow').classList.toggle('on', st.follow); if (st.follow) follow(); };
  $('#lxwAi').onclick = () => { send({ t: 'aivalidate' }); toast(T('The AI judge is checking the layers in the main window…')); };

  // the layer below the main window's level (when following)
  function follow() {
    const ls = layers(); if (!ls.length) return;
    const ml = st.mainLevel === 'logical' ? 'logical' : N.layerOfLevel(st.mainLevel);
    const i = ls.indexOf(ml);
    const want = i >= 0 ? ls[Math.min(ls.length - 1, i + 1)] : ls[0];
    if (want !== st.layer) setLayer(want);
  }

  // ------------------------------------------------------------------ messages from the main window
  if (link) link.onMessage(msg => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'state') {
      const first = !st.got; st.got = true;
      st.model = msg.model || st.model; N.ensure(st.model);
      const ntChanged = st.notation !== msg.notation;
      st.notation = N.NOTATIONS[msg.notation] ? msg.notation : 'none';
      st.project = msg.project || ''; st.mainLevel = msg.mainLevel || 'logical'; st.aiFindings = Array.isArray(msg.aiFindings) ? msg.aiFindings : [];
      st.attackPaths = Array.isArray(msg.attackPaths) ? msg.attackPaths : [];
      st.repoBase = typeof msg.repoBase === 'string' ? msg.repoBase : '';
      $('#lxwProject').textContent = st.project ? `${st.project} · ${(N.NOTATIONS[st.notation] || {}).name || ''}` : T('no project');
      document.title = `Layers · ${st.project || 'BreachLab'}`;
      if (cv.sel && !(N.elById(st.model, cv.sel.id) || N.azById(st.model, cv.sel.id) || (st.model.lx.edges || []).some(e => e.id === cv.sel.id))) cv.sel = null;
      if (st.three) v3.refresh();
      if (st.notation === 'none') {
        if (st.three) show3d(false);
        st.layer = null; renderSeg(); $('#lxwPalette').innerHTML = '';
        $('#lxwInspector').innerHTML = `<div class="empty">${esc(T('This project has no layer notation. Choose ArchiMate or C4 in the Project tab of the main window.'))}</div>`;
        cv.host.querySelector('.lx-empty').classList.remove('hidden');
        cv.host.querySelector('.lx-empty').innerHTML = `<div class="lx-empty-card"><b>${esc(T('No layers in this project'))}</b><p>${esc(T('Choose ArchiMate or C4 in the Project tab of the main window.'))}</p></div>`;
        return;
      }
      if (first || ntChanged || !layers().includes(st.layer)) {
        // start one layer below the main window, so both screens show neighbouring layers
        st.follow = st.follow || false; cv.views = {};
        const ls = layers(), ml = st.mainLevel === 'logical' ? 'logical' : N.layerOfLevel(st.mainLevel), i = ls.indexOf(ml);
        setLayer(i >= 0 ? ls[Math.min(ls.length - 1, i + 1)] : ls[0]);
      } else if (st.three) { /* the 3D view stays open */ }
      else if (st.follow) { follow(); refresh(); }
      else { renderSeg(); renderPalette(); refresh(); }
    } else if (msg.t === 'select') {
      st.hint = msg.id ? UI.related(st.model, msg.id) : new Set();
      cv.render();
    }
  });

  // ------------------------------------------------------------------ keyboard
  window.addEventListener('keydown', ev => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (ev.ctrlKey && !typing && ev.key.toLowerCase() === 'z') { ev.preventDefault(); send({ t: ev.shiftKey ? 'redo' : 'undo' }); return; }
    if (ev.ctrlKey && !typing && ev.key.toLowerCase() === 'y') { ev.preventDefault(); send({ t: 'redo' }); return; }
    if (typing) return;
    if (st.three) { if (ev.key === 'Escape') { if (v3.sim) v3.stop(); else show3d(false); } else if (ev.key === '3') show3d(false); return; }
    if (ev.key === '3' && !ev.ctrlKey && !ev.altKey && st.layer) { show3d(true); return; }
    if (ev.altKey && (ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) { ev.preventDefault(); step(ev.key === 'ArrowUp' ? -1 : 1); return; }
    if (st.layer && cv.key(ev)) ev.preventDefault();
  });

  if (!link) { $('#lxwProject').textContent = T('The second window works only in the desktop app.'); return; }
  send({ t: 'hello' });
})();
