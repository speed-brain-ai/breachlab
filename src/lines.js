// Connection types for presentations: show/hide per type, solo, play a type from start to end,
// continuous flow, project-defined line types and a presentation mode without side panels.
'use strict';

(function () {
  const core = window.SB.core;
  const { S, C, $, $$, esc, toast } = core;
  const bus = window.SB.bus;

  const view = () => (S.model.view = S.model.view || {});
  const hidden = () => new Set(view().hiddenKinds || []);
  const countOf = k => S.model.edges.filter(e => (e.kind || 'traffic') === k).length;
  const sample = st => `<svg width="46" height="12"><line x1="2" y1="6" x2="40" y2="6" stroke="${st.color}" stroke-width="${st.w}" stroke-dasharray="${st.dash}"/>${st.arrow === 'none' ? '' : `<path d="M38 2L45 6L38 10z" fill="${st.color}"/>`}</svg>`;

  // ------------------------------------------------------------------ legend (inspector + floating panel)
  function legendHtml(compact) {
    const h = hidden();
    const rows = core.allKinds().map(k => {
      const st = core.styleOf(k), n = countOf(k), off = h.has(k);
      return `<div class="lg-row ${off ? 'off' : ''}" data-kind="${esc(k)}">
        <label class="lg-eye" title="Show / hide"><input type="checkbox" data-lg-toggle="${esc(k)}" ${off ? '' : 'checked'}></label>
        <button class="lg-name" data-lg-solo="${esc(k)}" title="Show only this type (click again for all)">${sample(st)}<span>${esc(st.name)}</span>${st.builtin ? '' : '<span class="muted" style="font-size:10.5px"> custom</span>'}</button>
        <span class="muted lg-count">${n}</span>
        <button class="icon lg-play" data-lg-play="${esc(k)}" title="Play: draw every ${esc(st.name)} line from start to end" ${n ? '' : 'disabled'}>▶</button></div>`;
    }).join('');
    return `<div class="legend ${compact ? 'compact' : ''}">${rows}
      <div class="row lg-actions"><button data-lg-all>All</button><button data-lg-none>None</button><button data-lg-flow class="${S.flowAll ? 'on' : ''}" title="Animate all visible lines from start to end">${S.flowAll ? '■ Stop flow' : '≋ Flow'}</button><button data-lg-types>Line types…</button></div></div>`;
  }
  function bindLegend(root) {
    if (!root) return;
    root.querySelectorAll('[data-lg-toggle]').forEach(cb => cb.onchange = () => setHidden(cb.dataset.lgToggle, !cb.checked));
    root.querySelectorAll('[data-lg-solo]').forEach(b => b.onclick = () => solo(b.dataset.lgSolo));
    root.querySelectorAll('[data-lg-play]').forEach(b => b.onclick = () => playKind(b.dataset.lgPlay));
    const q = s => root.querySelector(s);
    if (q('[data-lg-all]')) q('[data-lg-all]').onclick = () => setAll(false);
    if (q('[data-lg-none]')) q('[data-lg-none]').onclick = () => setAll(true);
    if (q('[data-lg-flow]')) q('[data-lg-flow]').onclick = toggleFlowAll;
    if (q('[data-lg-types]')) q('[data-lg-types]').onclick = typesDialog;
  }
  function refresh() {
    const host = $('#legendHost'); if (host) { host.innerHTML = legendHtml(); bindLegend(host); }
    const p = $('#linesPanel'); if (p && !p.classList.contains('hidden')) { p.querySelector('.lp-body').innerHTML = legendHtml(true); bindLegend(p); }
  }
  // the filter is part of the map, so a presentation looks the same next time; it is not an undo step
  function setHidden(kind, off) {
    const h = hidden(); if (off) h.add(kind); else h.delete(kind);
    view().hiddenKinds = [...h];
    core.renderEdges(); refresh(); bus.emit('model:changed');
  }
  function setAll(off) { view().hiddenKinds = off ? core.allKinds() : []; core.renderEdges(); refresh(); bus.emit('model:changed'); }
  function solo(kind) {
    const others = core.allKinds().filter(k => k !== kind), h = hidden();
    const isSolo = !h.has(kind) && others.every(k => h.has(k));
    view().hiddenKinds = isSolo ? [] : others;
    core.renderEdges(); refresh(); bus.emit('model:changed');
  }
  function playKind(kind) {
    if (hidden().has(kind)) setHidden(kind, false);
    const ids = S.model.edges.filter(e => (e.kind || 'traffic') === kind).map(e => e.id);
    core.playEdges(ids, Math.max(60, Math.min(220, 2400 / Math.max(1, ids.length))));
  }
  function toggleFlowAll() { S.flowAll = !S.flowAll; core.svg.classList.toggle('flow-all', S.flowAll); refresh(); }

  // floating panel on the canvas (for presentations)
  function togglePanel(force) {
    const p = $('#linesPanel');
    const show = force != null ? force : p.classList.contains('hidden');
    p.classList.toggle('hidden', !show);
    $('#linesBtn').classList.toggle('on', show);
    if (show) refresh();
  }

  // ------------------------------------------------------------------ line types editor
  const BEHAVES = [['traffic', 'Network traffic (carries packets)'], ['private link', 'Private link (carries packets)'], ['peering', 'VNet peering (carries packets)'], ['identity', 'Identity relationship'], ['logs', 'Logs / telemetry'], ['sync', 'Synchronisation'], ['none', 'No meaning for the simulation (drawing only)']];
  const DASHES = [['solid', 'Solid'], ['dashed', 'Dashed'], ['dotted', 'Dotted'], ['dashdot', 'Dash-dot'], ['long', 'Long dashes']];
  function typesDialog() {
    const types = JSON.parse(JSON.stringify(S.model.edgeTypes || []));
    const draw = () => {
      $('#modalCard').className = 'modal-card wide';
      $('#modalCard').innerHTML = `<h2>Line types</h2><div class="muted" style="margin-bottom:10px">The six built-in types drive the security simulation. Your own types look the way you define them and behave like the kind you choose.</div>
        <table class="t lt"><tr><th>Preview</th><th>Name</th><th>Colour</th><th>Width</th><th>Style</th><th>Arrow</th><th>Animate</th><th>Simulation treats it as</th><th>Used</th><th></th></tr>
        ${C.EDGE_KINDS.map(k => { const st = core.styleOf(k); return `<tr class="muted"><td>${sample(st)}</td><td>${esc(k)}</td><td colspan="5">built-in</td><td>${esc(k)}</td><td>${countOf(k)}</td><td></td></tr>`; }).join('')}
        ${types.map((t, i) => `<tr data-i="${i}"><td class="lt-prev"></td>
          <td><input data-f="name" type="text" value="${esc(t.name)}" style="width:150px"></td>
          <td><input data-f="color" type="color" value="${esc(/^#[0-9a-f]{6}$/i.test(t.color || '') ? t.color : '#94a3b8')}"></td>
          <td><input data-f="width" type="number" min="0.5" max="8" step="0.5" value="${esc(t.width || 2)}" style="width:62px"></td>
          <td><select data-f="dash">${DASHES.map(([v, l]) => `<option value="${v}" ${t.dash === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
          <td><select data-f="arrow">${[['end', '→'], ['both', '↔'], ['none', '—']].map(([v, l]) => `<option value="${v}" ${(t.arrow || 'end') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></td>
          <td><input data-f="flow" type="checkbox" ${t.flow ? 'checked' : ''} title="Flow animation by default"></td>
          <td><select data-f="behaves">${BEHAVES.map(([v, l]) => `<option value="${v}" ${(t.behaves || 'none') === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></td>
          <td>${countOf(t.id)}</td><td><button class="icon danger" data-del="${i}" title="Delete type">✕</button></td></tr>`).join('')}
        </table>
        <div class="row" style="margin-top:8px"><button id="lt-add">+ New line type</button></div>
        <div class="actions"><button id="lt-cancel">Cancel</button><button id="lt-save" class="primary">Save</button></div>`;
      $('#modal').classList.remove('hidden');
      const prev = () => $$('#modalCard tr[data-i]').forEach(tr => { const t = types[Number(tr.dataset.i)]; const st = { color: /^#[0-9a-f]{6}$/i.test(t.color || '') ? t.color : '#94a3b8', w: Number(t.width) || 2, dash: core.DASH[t.dash] || '', arrow: t.arrow || 'end' }; tr.querySelector('.lt-prev').innerHTML = sample(st); });
      prev();
      $$('#modalCard tr[data-i] [data-f]').forEach(inp => inp.addEventListener('input', () => {
        const t = types[Number(inp.closest('tr').dataset.i)], f = inp.dataset.f;
        t[f] = inp.type === 'checkbox' ? inp.checked : f === 'width' ? Number(inp.value) : inp.value;
        prev();
      }));
      $$('#modalCard [data-del]').forEach(b => b.onclick = () => { types.splice(Number(b.dataset.del), 1); draw(); });
      $('#lt-add').onclick = () => { types.push({ id: 'lt-' + Math.random().toString(36).slice(2, 8), name: 'New type ' + (types.length + 1), color: ['#f472b6', '#facc15', '#34d399', '#60a5fa', '#f97316'][types.length % 5], width: 2, dash: 'solid', arrow: 'end', behaves: 'none', flow: false }); draw(); };
      $('#lt-cancel').onclick = core.closeModal;
      $('#lt-save').onclick = () => {
        const names = types.map(t => (t.name || '').trim());
        if (names.some(n => !n)) { toast('Every line type needs a name.', 'err'); return; }
        core.commit();
        const keep = new Set(types.map(t => t.id));
        // connections of a deleted type fall back to the kind it behaved like (or traffic)
        (S.model.edgeTypes || []).filter(t => !keep.has(t.id)).forEach(t => S.model.edges.filter(e => e.kind === t.id).forEach(e => { e.kind = t.behaves && t.behaves !== 'none' ? t.behaves : 'traffic'; }));
        S.model.edgeTypes = types.map(t => Object.assign(t, { name: t.name.trim() }));
        view().hiddenKinds = (view().hiddenKinds || []).filter(k => C.EDGE_KINDS.includes(k) || keep.has(k));
        core.afterModelChange(); core.closeModal(); refresh(); toast('Line types saved.', 'good');
      };
    };
    draw();
  }

  // ------------------------------------------------------------------ presentation mode (P)
  function togglePresent(force) {
    const on = force != null ? force : !document.body.classList.contains('present');
    document.body.classList.toggle('present', on);
    if (on) { if (S.level !== 'logical' && window.SB.levels) window.SB.levels.go('logical'); togglePanel(true); toast('Presentation mode: P or Esc to leave'); }
    setTimeout(() => core.fit(), 60);
  }
  window.addEventListener('keydown', ev => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (typing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key.toLowerCase() === 'p' && $('#modal').classList.contains('hidden')) togglePresent();
    else if (ev.key === 'Escape' && document.body.classList.contains('present')) togglePresent(false);
  });

  // ------------------------------------------------------------------ wiring
  const btn = document.createElement('button');
  btn.id = 'linesBtn'; btn.title = 'Lines: show, hide and play connection types'; btn.textContent = 'Lines';
  $('#zoomCtl').insertBefore(btn, $('#zoomCtl').firstChild);
  btn.onclick = () => togglePanel();
  const panel = document.createElement('div');
  panel.id = 'linesPanel'; panel.className = 'lines-panel hidden';
  panel.innerHTML = '<div class="lp-head"><span>Lines</span><button class="icon" id="lpClose" title="Close">✕</button></div><div class="lp-body"></div>';
  $('#stage').appendChild(panel);
  $('#lpClose').onclick = () => togglePanel(false);
  bus.on('model:changed', () => refresh());
  bus.on('model:loaded', () => { S.flowAll = false; core.svg.classList.remove('flow-all'); refresh(); });
  bus.on('selection', () => setTimeout(() => bindLegend($('#legendHost')), 0));
  Object.assign(core.ACTIONS, { lines: () => togglePanel(), 'line-types': typesDialog, present: () => togglePresent() });

  window.SB.lines = { legendHtml, bindLegend, refresh, setHidden, solo, playKind, typesDialog, togglePanel, togglePresent, toggleFlowAll };
})();
