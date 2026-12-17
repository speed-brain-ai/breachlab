// Layer canvas: the editor for one ArchiMate / C4 layer, plus the layer palette and the layer inspector.
// Used by the main window (layers.js) and by the second window (layerwin.js); the owner supplies
// the model and how edits are applied (undo history in the main window, IPC in the second window).
'use strict';

(function (root) {
  const N = root.SB.notation;
  const SVGNS = 'http://www.w3.org/2000/svg';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = (s, v) => (root.SB.i18n ? root.SB.i18n.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m)));
  const snap = v => Math.round(v / 10) * 10;
  const layerName = (notation, l) => (l === 'logical' ? (N.LOGICAL[notation] || { name: 'Azure map' }).name : (N.LAYERS[l] || { name: l }).name);
  const layerShort = (notation, l) => (l === 'logical' ? (N.LOGICAL[notation] || { short: 'Azure' }).short : (N.LAYERS[l] || { short: l }).short);
  const azLabel = (model, id) => { const n = N.azById(model, id); return n ? n.label : id; };
  const elLabel = (model, id) => { const e = N.elById(model, id); return e ? (e.name || N.TYPES[e.type].label) : azLabel(model, id); };

  // ------------------------------------------------------------------ context menu (same look as the map)
  function ctxMenu(x, y, items) {
    closeCtx();
    const m = document.createElement('div');
    m.id = 'ctxMenu'; m.className = 'ctxmenu';
    m.innerHTML = items.map((it, i) => it === '-' ? '<div class="sep"></div>' : `<button data-i="${i}" ${it.disabled ? 'disabled' : ''}><span>${esc(it.label)}</span>${it.hint ? `<span class="muted">${esc(it.hint)}</span>` : ''}</button>`).join('');
    document.body.appendChild(m);
    const r = m.getBoundingClientRect(), z = Number(document.documentElement.style.zoom || 1);
    m.style.left = Math.max(4, Math.min(x / z, window.innerWidth / z - r.width - 6)) + 'px';
    m.style.top = Math.max(4, Math.min(y / z, window.innerHeight / z - r.height - 6)) + 'px';
    m.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { closeCtx(); items[Number(b.dataset.i)].run(); });
  }
  function closeCtx() { const m = document.getElementById('ctxMenu'); if (m) m.remove(); }
  window.addEventListener('pointerdown', ev => { if (!ev.target.closest('#ctxMenu')) closeCtx(); }, true);

  // opens an element's link (https only; a path is resolved against the project repository)
  function openLink(url, repoBase, toast) {
    const u = N.resolveUrl(url, repoBase);
    if (!u) { if (toast) toast(T('Set a full https:// link, or connect the project repository (Project tab) to use a path.')); return false; }
    if (window.host && window.host.openExternal) window.host.openExternal(u); else window.open(u, '_blank', 'noopener');
    return true;
  }

  // ------------------------------------------------------------------ canvas
  class LayerCanvas {
    // opts: model(), notation(), edit(fn), begin(), end(), onSelect(sel), onDrill(dir, id, layer), onNav(dir),
    //       hint() -> Set of ids, toast(msg), onSecond() (optional button), main (bool)
    constructor(host, opts) {
      this.host = host; this.o = opts; this.layer = null; this.views = {}; this.sel = null; this.focus = null;
      host.classList.add('lx-host');
      host.innerHTML = `<div class="lx-bar"><span class="lx-title"></span><span class="lx-badge"></span><span class="lx-focus hidden"><span class="lx-focus-t"></span><button class="icon" data-lx="unfocus" title="Show all elements (Esc)">✕</button></span></div>
        <div class="lx-zoombar">${opts.on3d ? '<button data-lx="3d" title="3D view of all layers and their connections (3)">◈ 3D</button>' : ''}${opts.onSecond ? '<button data-lx="second" title="Open the layer view in a second window (dual screen)">⧉</button>' : ''}<button data-lx="arrange" class="organize-btn" title="Arrange: sort the elements of this layer into a left-to-right flow along their relationships (O)">⇶ Arrange</button><button data-lx="out" title="Zoom out">−</button><span class="lx-zoom">100%</span><button data-lx="in" title="Zoom in">+</button><button data-lx="fit" title="Fit to screen (F)">Fit</button></div>
        <svg class="lx-svg" xmlns="${SVGNS}">
          <defs>${this.markers()}</defs>
          <g class="lx-vp"><g class="lx-zones"></g><g class="lx-edges"></g><g class="lx-nodes"></g><g class="lx-temp"></g></g>
        </svg>
        <div class="lx-empty hidden"></div>
        <div class="lx-stack"></div>`;
      this.svg = host.querySelector('.lx-svg'); this.vp = host.querySelector('.lx-vp');
      this.g = { zones: host.querySelector('.lx-zones'), edges: host.querySelector('.lx-edges'), nodes: host.querySelector('.lx-nodes'), temp: host.querySelector('.lx-temp') };
      host.addEventListener('click', ev => {
        const b = ev.target.closest('.lx-bar [data-lx], .lx-zoombar [data-lx]'); if (!b) return;
        const a = b.dataset.lx;
        if (a === 'in') this.zoomBy(1.2); else if (a === 'out') this.zoomBy(1 / 1.2); else if (a === 'fit') this.fit();
        else if (a === 'unfocus') this.setFocus(null); else if (a === 'second' && opts.onSecond) opts.onSecond();
        else if (a === 'arrange') this.arrange(); else if (a === '3d' && opts.on3d) opts.on3d();
      });
      // Space + drag pans (like the map)
      this.space = false;
      window.addEventListener('keydown', ev => { if (ev.key === ' ' && this.visible() && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) { ev.preventDefault(); this.space = true; this.svg.classList.add('space-pan'); } });
      window.addEventListener('keyup', ev => { if (ev.key === ' ') { this.space = false; this.svg.classList.remove('space-pan'); } });
      window.addEventListener('blur', () => { this.space = false; this.svg.classList.remove('space-pan'); });
      host.querySelector('.lx-stack').addEventListener('click', ev => { const b = ev.target.closest('[data-nav]'); if (b && opts.onNav) opts.onNav(b.dataset.nav); });
      this.bindPointer();
      // drop from the layer palette
      host.addEventListener('dragover', ev => { ev.preventDefault(); ev.stopPropagation(); ev.dataTransfer.dropEffect = 'copy'; });
      host.addEventListener('drop', ev => {
        ev.preventDefault(); ev.stopPropagation();
        const d = ev.dataTransfer.getData('text/plain') || '';
        if (!d.startsWith('lx:')) { if (d) this.toast(T('Only elements of this layer can be dropped here.')); return; }
        const w = this.toWorld(ev.clientX, ev.clientY);
        this.addElement(d.slice(3), w.x, w.y);
      });
    }
    toast(m) { if (this.o.toast) this.o.toast(m); }
    visible() { return this.host.offsetParent !== null && !this.host.classList.contains('hidden'); }
    // selected element ids: the group selection or the single selected element
    selIds() { return this.multi && this.multi.size ? [...this.multi] : (this.sel && this.sel.kind === 'el' ? [this.sel.id] : []); }
    setMulti(ids) {
      ids = [...new Set(ids)].filter(id => N.elById(this.model(), id));
      if (ids.length === 1) return this.select({ kind: 'el', id: ids[0] });
      if (!ids.length) return this.select(null);
      this.multi = new Set(ids); this.sel = { kind: 'multi', ids };
      this.render();
      if (this.o.onSelect) this.o.onSelect(this.sel);
    }
    selectAll() { if (!this.readOnly()) this.setMulti(N.elementsOf(this.model(), this.layer).map(e => e.id)); }
    // left-to-right flow along the relationships (longest path), one undo step
    arrange() {
      if (this.readOnly()) return;
      const m = this.model(), els = N.elementsOf(m, this.layer); if (els.length < 2) return;
      const ids = new Set(els.map(e => e.id)), edges = (m.lx ? m.lx.edges : []).filter(e => ids.has(e.from) && ids.has(e.to) && e.from !== e.to);
      const col = {}; els.forEach(e => { col[e.id] = 0; });
      for (let i = 0; i < els.length; i++) { let ch = false; edges.forEach(e => { if (col[e.to] < col[e.from] + 1 && col[e.from] + 1 < els.length) { col[e.to] = col[e.from] + 1; ch = true; } }); if (!ch) break; }
      const cols = {}; els.slice().sort((a, b) => a.y - b.y).forEach(e => { (cols[col[e.id]] = cols[col[e.id]] || []).push(e.id); });
      const pos = {};
      Object.keys(cols).forEach(c => { const list = cols[c]; list.forEach((id, i) => { pos[id] = { x: Number(c) * 250, y: Math.round((i - (list.length - 1) / 2) * 150 / 10) * 10 }; }); });
      this.o.edit(mm => { N.elementsOf(mm, this.layer).forEach(e => { if (pos[e.id]) { e.x = pos[e.id].x; e.y = pos[e.id].y; } }); });
      requestAnimationFrame(() => this.fit());
    }
    model() { return this.o.model(); }
    notation() { return this.o.notation(); }
    readOnly() { return this.layer === 'logical' || this.layer === 'technical'; }
    markers() {
      const mk = (id, path, w, h, rx, ry, cls, start) => `<marker id="${id}" viewBox="0 0 ${w} ${h}" refX="${rx}" refY="${ry}" markerWidth="${w}" markerHeight="${h}" markerUnits="userSpaceOnUse" orient="${start ? 'auto-start-reverse' : 'auto'}"><path d="${path}" class="${cls}"/></marker>`;
      return mk('lxm-arrow', 'M0 0L12 5L0 10z', 12, 10, 11, 5, 'lx-mk fill') +
        mk('lxm-open', 'M0 0L11 5L0 10', 12, 10, 11, 5, 'lx-mk line') +
        mk('lxm-tri', 'M0 0L14 6L0 12z', 15, 12, 14, 6, 'lx-mk hollow') +
        mk('lxm-diamond', 'M0 6L8 0L16 6L8 12z', 17, 12, 1, 6, 'lx-mk fill', true) +
        mk('lxm-odiamond', 'M0 6L8 0L16 6L8 12z', 17, 12, 1, 6, 'lx-mk hollow', true) +
        mk('lxm-dot', 'M0 5a4 4 0 1 0 8 0a4 4 0 1 0 -8 0', 9, 10, 4, 5, 'lx-mk fill', true);
    }

    // ---------------------------------------------------------------- layer and view
    setLayer(layer) {
      if (this.layer && this.view) this.views[this.layer] = this.view;
      const changed = this.layer !== layer;
      this.layer = layer;
      if (changed) { this.sel = null; if (this.focus && this.focus.layer !== layer) this.focus = null; }
      this.view = this.views[layer] || null;
      this.render();
      if (!this.view) requestAnimationFrame(() => this.fit());
      else this.applyView();
    }
    applyView() {
      const v = this.view || { x: 0, y: 0, k: 1 };
      this.vp.setAttribute('transform', `translate(${v.x},${v.y}) scale(${v.k})`);
      const z = this.host.querySelector('.lx-zoom'); if (z) z.textContent = Math.round(v.k * 100) + '%';
    }
    toWorld(cx, cy) { const r = this.svg.getBoundingClientRect(), v = this.view || { x: 0, y: 0, k: 1 }; return { x: (cx - r.left - v.x) / v.k, y: (cy - r.top - v.y) / v.k }; }
    zoomBy(f, cx, cy) {
      const r = this.svg.getBoundingClientRect(); const v = this.view || (this.view = { x: 0, y: 0, k: 1 });
      const mx = cx == null ? r.width / 2 : cx - r.left, my = cy == null ? r.height / 2 : cy - r.top;
      const k = Math.min(3, Math.max(0.2, v.k * f));
      v.x = mx - (mx - v.x) * (k / v.k); v.y = my - (my - v.y) * (k / v.k); v.k = k; this.applyView();
    }
    boxes() {
      const m = this.model();
      if (this.layer === 'logical') return (m.nodes || []).map(n => ({ x: n.x - 50, y: n.y - 40, w: 100, h: 90 })).concat((m.zones || []).map(z => ({ x: z.x, y: z.y, w: z.w, h: z.h })));
      return N.elementsOf(m, this.layer).map(e => { const s = N.sizeOf(e.type); return { x: e.x - s.w / 2, y: e.y - s.h / 2, w: s.w, h: s.h }; });
    }
    fit() {
      const bx = this.boxes(); const r = this.svg.getBoundingClientRect();
      if (!r.width) return;
      if (!bx.length) { this.view = { x: r.width / 2, y: r.height / 2, k: 1 }; this.applyView(); return; }
      const minx = Math.min(...bx.map(b => b.x)) - 40, maxx = Math.max(...bx.map(b => b.x + b.w)) + 40, miny = Math.min(...bx.map(b => b.y)) - 40, maxy = Math.max(...bx.map(b => b.y + b.h)) + 40;
      const k = Math.min(1.3, Math.max(0.2, Math.min(r.width / (maxx - minx), (r.height - 40) / (maxy - miny))));
      this.view = { k, x: (r.width - (maxx - minx) * k) / 2 - minx * k, y: 20 + (r.height - 40 - (maxy - miny) * k) / 2 - miny * k };
      this.applyView();
    }
    // free spot near (x, y) in this layer
    freeSpot(x, y) {
      const els = N.elementsOf(this.model(), this.layer);
      const ok = (px, py) => !els.some(e => Math.abs(e.x - px) < 200 && Math.abs(e.y - py) < 110);
      if (ok(x, y)) return { x, y };
      for (let r = 1; r < 14; r++) for (let a = 0; a < 8; a++) { const px = snap(x + Math.cos(a * Math.PI / 4) * r * 210), py = snap(y + Math.sin(a * Math.PI / 4) * r * 120); if (ok(px, py)) return { x: px, y: py }; }
      return { x: x + 220, y };
    }

    // ---------------------------------------------------------------- edits
    addElement(type, x, y) {
      const t = N.TYPES[type];
      if (!t) return null;
      if (t.layer !== this.layer) { this.toast(T('{type} belongs to the {layer}. Switch layers to add it.', { type: t.label, layer: layerName(this.notation(), t.layer) })); return null; }
      let id = null;
      const focus = this.focus;
      this.o.edit(m => {
        const lx = N.ensure(m);
        const p = this.freeSpot(snap(x), snap(y));
        id = N.newId(m, 'lx');
        const el = { id, layer: this.layer, type, name: t.label, desc: '', tech: '', x: p.x, y: p.y };
        lx.nodes.push(el);
        // drilled down from an element above: the new element belongs to it
        const up = focus && focus.from && N.elById(m, focus.from);
        if (up && N.downLayers(up).includes(this.layer)) lx.links.push({ id: N.newId(m, 'lk'), from: up.id, to: id, kind: N.defaultLink(this.notation(), up, this.layer) });
      });
      if (focus && focus.from) focus.ids.add(id);
      this.select({ kind: 'el', id });
      return id;
    }
    deleteSelection() {
      if (!this.sel || this.readOnly()) return;
      const s = this.sel, ids = this.selIds();
      this.o.edit(m => { if (ids.length) ids.forEach(id => N.removeElement(m, id)); else if (s.kind === 'edge') { const lx = N.ensure(m); lx.edges = lx.edges.filter(e => e.id !== s.id); } });
      if (ids.length > 1) this.toast(T('Deleted {n} elements. Ctrl+Z restores them.', { n: ids.length }));
      this.select(null);
    }
    connect(from, to) {
      const m = this.model(); const a = N.elById(m, from), b = N.elById(m, to);
      if (!a || !b || a.id === b.id) return;
      if (a.layer !== b.layer) { this.toast(T('Relationships connect elements of one layer. Use the links in the Properties panel for the layer below.')); return; }
      let id = null;
      this.o.edit(mm => { const lx = N.ensure(mm); id = N.newId(mm, 'lr'); lx.edges.push({ id, from, to, kind: N.defaultRel(this.notation(), a, b), label: '' }); });
      this.select({ kind: 'edge', id });
    }
    rename(id) {
      const m = this.model(); const el = N.elById(m, id); if (!el || this.readOnly()) return;
      const g = this.g.nodes.querySelector(`[data-id="${CSS.escape(id)}"]`); if (!g) return;
      const r = g.getBoundingClientRect(), hr = this.host.getBoundingClientRect(), z = Number(document.documentElement.style.zoom || 1);
      const inp = document.createElement('input');
      inp.type = 'text'; inp.className = 'lx-rename'; inp.value = el.name || '';
      Object.assign(inp.style, { left: (r.left - hr.left) / z + 'px', top: (r.top - hr.top + r.height / 2 - 16) / z + 'px', width: Math.max(160, r.width / z) + 'px' });
      this.host.appendChild(inp); inp.focus(); inp.select();
      let done = false;
      const finish = ok => {
        if (done) return; done = true;
        const v = inp.value.trim(); inp.remove();
        if (ok && v && v !== el.name) this.o.edit(mm => { const e = N.elById(mm, id); if (e) e.name = v; });
      };
      inp.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') finish(true); if (ev.key === 'Escape') finish(false); });
      inp.addEventListener('blur', () => finish(true));
    }
    select(sel) {
      this.sel = sel; this.multi = null;
      this.render();
      if (this.o.onSelect) this.o.onSelect(sel);
    }
    // centre an element that is outside the visible area
    reveal(id) {
      const m = this.model(), e = N.elById(m, id) || (this.layer === 'logical' ? N.azById(m, id) : null);
      if (!e || !this.view) return;
      const r = this.svg.getBoundingClientRect(), v = this.view;
      const sx = e.x * v.k + v.x, sy = e.y * v.k + v.y;
      if (sx > 80 && sx < r.width - 80 && sy > 60 && sy < r.height - 60) return;
      v.x = r.width / 2 - e.x * v.k; v.y = r.height / 2 - e.y * v.k; this.applyView();
    }
    setFocus(f) {
      this.focus = f ? Object.assign({ layer: this.layer }, f) : null;
      this.render();
      if (f && f.ids && f.ids.size) {
        // zoom to the focused elements
        const m = this.model();
        const bx = [...f.ids].map(id => N.elById(m, id) || (this.layer === 'logical' ? N.azById(m, id) : null)).filter(Boolean).map(e => ({ x: e.x - 100, y: e.y - 60, w: 200, h: 120 }));
        if (bx.length) {
          const r = this.svg.getBoundingClientRect();
          const minx = Math.min(...bx.map(b => b.x)), maxx = Math.max(...bx.map(b => b.x + b.w)), miny = Math.min(...bx.map(b => b.y)), maxy = Math.max(...bx.map(b => b.y + b.h));
          const k = Math.min(1.2, Math.max(0.3, Math.min(r.width / (maxx - minx + 160), (r.height - 40) / (maxy - miny + 160))));
          this.view = { k, x: r.width / 2 - (minx + maxx) / 2 * k, y: r.height / 2 - (miny + maxy) / 2 * k }; this.applyView();
        }
      }
    }
    // keyboard (the owner calls this when the layer view is active and no input has the focus)
    key(ev) {
      if (ev.altKey) return false;
      if (ev.key === 'Escape') { if (this.focus) this.setFocus(null); else this.select(null); return true; }
      if (ev.ctrlKey && ev.key.toLowerCase() === 'a') { this.selectAll(); return true; }
      if (!ev.ctrlKey && ev.key.toLowerCase() === 'o') { this.arrange(); return true; }
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && this.sel) { this.deleteSelection(); return true; }
      if (ev.key === 'F2' && this.sel && this.sel.kind === 'el') { this.rename(this.sel.id); return true; }
      if (!ev.ctrlKey && ev.key.toLowerCase() === 'f') { this.fit(); return true; }
      if (ev.key.startsWith('Arrow') && this.selIds().length && !this.readOnly()) {
        const step = ev.shiftKey ? 50 : 10, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
        if (!d) return false;
        const ids = this.selIds();
        this.o.edit(m => { ids.forEach(id => { const e = N.elById(m, id); if (e) { e.x += d[0]; e.y += d[1]; } }); });
        return true;
      }
      return false;
    }

    // ---------------------------------------------------------------- render
    render() {
      if (!this.layer) return;
      const m = this.model(), nt = this.notation();
      const hint = (this.o.hint && this.o.hint()) || new Set();
      this.host.querySelector('.lx-title').textContent = layerName(nt, this.layer);
      this.host.querySelector('.lx-badge').textContent = (N.NOTATIONS[nt] || {}).short || '';
      const fc = this.host.querySelector('.lx-focus');
      fc.classList.toggle('hidden', !this.focus);
      if (this.focus) fc.querySelector('.lx-focus-t').textContent = this.focus.label;
      this.renderStack();
      if (this.layer === 'logical') return this.renderAzure(m, hint);
      this.g.zones.innerHTML = '';
      const els = N.elementsOf(m, this.layer);
      const findings = N.analyze(m, nt);
      const flagged = {};
      findings.forEach(f => f.elements.forEach(id => { const s = flagged[id]; if (!s || ['high', 'medium', 'low'].indexOf(f.severity) < ['high', 'medium', 'low'].indexOf(s)) flagged[id] = f.severity; }));
      const fIds = this.focus && this.focus.ids;
      // edges
      const byId = {}; els.forEach(e => { byId[e.id] = e; });
      let eh = '';
      for (const e of (m.lx ? m.lx.edges : [])) {
        const a = byId[e.from], b = byId[e.to]; if (!a || !b) continue;
        const spec = (N.RELS[N.notationOf(a.layer)] || {})[e.kind] || { dash: '', name: String(e.kind || '') };
        const p1 = this.border(a, b), p2 = this.border(b, a);
        const d = `M${p1.x.toFixed(1)} ${p1.y.toFixed(1)}L${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
        const on = this.sel && this.sel.kind === 'edge' && this.sel.id === e.id;
        const dim = fIds && !(fIds.has(e.from) && fIds.has(e.to));
        const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;
        const lbl = e.label || (N.notationOf(a.layer) === 'c4' ? spec.name.replace(/ \(.*\)/, '') : '');
        eh += `<g class="lx-edge${on ? ' sel' : ''}${dim ? ' dim' : ''}" data-edge="${esc(e.id)}"><path d="${d}" class="lx-ehit"/><path d="${d}" class="lx-eline" stroke-dasharray="${spec.dash}" ${spec.end ? `marker-end="url(#lxm-${spec.end})"` : ''} ${spec.start ? `marker-start="url(#lxm-${spec.start})"` : ''}/>${lbl ? `<text x="${mx.toFixed(1)}" y="${(my - 6).toFixed(1)}" class="lx-elabel" text-anchor="middle">${esc(lbl.length > 30 ? lbl.slice(0, 29) + '…' : lbl)}</text>` : ''}</g>`;
      }
      this.g.edges.innerHTML = eh;
      // nodes
      let nh = '';
      for (const el of els) {
        const s = N.sizeOf(el.type);
        const on = (this.sel && this.sel.kind === 'el' && this.sel.id === el.id) || (this.multi && this.multi.has(el.id));
        const dim = fIds && !fIds.has(el.id);
        const down = N.linksDown(m, el.id).length, up = N.linksUp(m, el.id).length;
        const fl = flagged[el.id];
        nh += `<g class="lx-node${on ? ' sel' : ''}${dim ? ' dim' : ''}${hint.has(el.id) ? ' hint' : ''}" data-id="${esc(el.id)}" transform="translate(${el.x - s.w / 2},${el.y - s.h / 2})">
          <title>${esc((el.name || '') + ' · ' + N.TYPES[el.type].label + (el.desc ? '\n' + el.desc : ''))}</title>
          <rect class="lx-selbox" x="-6" y="-6" width="${s.w + 12}" height="${s.h + 12}" rx="10"/>
          ${N.symbol(el.type, s.w, s.h, { name: el.name, desc: el.desc, tech: el.tech })}
          ${down ? `<g class="lx-badge-down" transform="translate(${s.w / 2 - 16},${s.h - 2})"><rect width="32" height="14" rx="7"/><text x="16" y="10.5" text-anchor="middle">↓${down}</text></g>` : ''}
          ${up ? `<g class="lx-badge-up" transform="translate(${s.w / 2 - 16},-12)"><rect width="32" height="14" rx="7"/><text x="16" y="10.5" text-anchor="middle">↑${up}</text></g>` : ''}
          ${el.url ? `<g class="lx-linkbadge" transform="translate(${s.w - 20},${s.h - 18})"><title>${esc(el.url)}</title><rect width="16" height="14" rx="3"/><path d="M5 9.5l6-6M7 3.5h4v4" /></g>` : ''}
          ${fl ? `<circle class="lx-flag ${fl}" cx="6" cy="6" r="5"><title>${esc(T('Missing connection: see Findings'))}</title></circle>` : ''}
          ${this.readOnly() ? '' : `<circle class="lx-port" data-port="r" cx="${s.w}" cy="${s.h / 2}" r="6"/><circle class="lx-port" data-port="l" cx="0" cy="${s.h / 2}" r="6"/><circle class="lx-port" data-port="b" cx="${s.w / 2}" cy="${s.h}" r="6"/><circle class="lx-port" data-port="t" cx="${s.w / 2}" cy="0" r="6"/>`}
        </g>`;
      }
      this.g.nodes.innerHTML = nh;
      const empty = this.host.querySelector('.lx-empty');
      empty.classList.toggle('hidden', els.length > 0);
      if (!els.length) {
        const L = N.LAYERS[this.layer];
        empty.innerHTML = `<div class="lx-empty-card"><b>${esc(T(layerName(nt, this.layer)))}</b><p>${esc(T(L ? L.hint : ''))}</p><p class="muted">${esc(T('Drag elements from the palette on the left onto the canvas. Connect two elements by dragging from the dot on an edge. Right-click an element to drill down. Alt+↑ / Alt+↓ moves one layer up or down.'))}</p></div>`;
      }
    }
    // read-only Azure map (second window): zones, nodes and traffic lines
    renderAzure(m, hint) {
      const C = root.Catalog, I = root.Icons;
      const fIds = this.focus && this.focus.ids;
      this.g.zones.innerHTML = (m.zones || []).slice().sort((a, b) => b.w * b.h - a.w * a.h).map(z => { const zc = (C && C.ZONE_BY_KIND[z.kind]) || { color: '#475569' }; return `<g class="lx-az-zone"><rect x="${z.x}" y="${z.y}" width="${z.w}" height="${z.h}" rx="8" stroke="${zc.color}" fill="${zc.color}10"/><text x="${z.x + 10}" y="${z.y + 18}" fill="${zc.color}">${esc(z.label)}</text></g>`; }).join('');
      const byId = {}; (m.nodes || []).forEach(n => { byId[n.id] = n; });
      this.g.edges.innerHTML = (m.edges || []).map(e => { const a = byId[e.from], b = byId[e.to]; if (!a || !b) return ''; return `<path class="lx-az-edge k-${esc(String(e.kind || 'traffic').replace(/\s+/g, '-'))}" d="M${a.x} ${a.y}L${b.x} ${b.y}"/>`; }).join('');
      this.g.nodes.innerHTML = (m.nodes || []).map(n => {
        const comp = (C && C.COMP_BY_KIND[n.kind]) || { cat: 'custom', icon: 'cube' };
        const col = (C && C.CATEGORIES[comp.cat] || { color: '#64748b' }).color;
        const on = this.sel && this.sel.kind === 'az' && this.sel.id === n.id;
        const up = N.linksUp(m, n.id).length;
        const g = I && I.GLYPHS ? (I.GLYPHS[comp.icon] || I.GLYPHS.cube) : '';
        return `<g class="lx-az-node${on ? ' sel' : ''}${hint.has(n.id) ? ' hint' : ''}${fIds && !fIds.has(n.id) ? ' dim' : ''}" data-az="${esc(n.id)}" transform="translate(${n.x - 26},${n.y - 26})">
          <rect class="lx-selbox" x="-6" y="-6" width="64" height="64" rx="12"/><rect width="52" height="52" rx="10" fill="${col}"/>
          <g transform="translate(10,10) scale(1.33)" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${g}</g>
          <text x="26" y="70" text-anchor="middle" class="lx-name">${esc(n.label.length > 24 ? n.label.slice(0, 23) + '…' : n.label)}</text>
          ${up ? `<g class="lx-badge-up" transform="translate(10,-14)"><rect width="32" height="14" rx="7"/><text x="16" y="10.5" text-anchor="middle">↑${up}</text></g>` : ''}</g>`;
      }).join('');
      const empty = this.host.querySelector('.lx-empty');
      empty.classList.toggle('hidden', (m.nodes || []).length > 0);
      if (!(m.nodes || []).length) empty.innerHTML = `<div class="lx-empty-card"><b>${esc(T(layerName(this.notation(), 'logical')))}</b><p>${esc(T('The Azure map is still empty. Build it in the main window (Logical level).'))}</p></div>`;
    }
    renderStack() {
      const nt = this.notation(), st = N.stack(nt).filter(l => l !== 'technical' && l !== 'architecture').map(N.layerOfLevel);
      const i = st.indexOf(this.layer);
      const up = i > 0 ? st[i - 1] : null, down = i >= 0 && i < st.length - 1 ? st[i + 1] : null;
      this.host.querySelector('.lx-stack').innerHTML = `${up ? `<button data-nav="up" title="One layer up (Alt+↑)">▲ ${esc(T(layerShort(nt, up)))}</button>` : ''}<div class="lx-stack-dots">${st.map(l => `<span class="${l === this.layer ? 'on' : ''}" title="${esc(T(layerName(nt, l)))}"></span>`).join('')}</div>${down ? `<button data-nav="down" title="One layer down (Alt+↓)">▼ ${esc(T(layerShort(nt, down)))}</button>` : ''}`;
    }
    // where the line from a's centre towards b leaves a's box
    border(a, b) {
      const s = N.sizeOf(a.type), dx = b.x - a.x, dy = b.y - a.y;
      if (!dx && !dy) return { x: a.x, y: a.y };
      const hw = s.w / 2 + 2, hh = s.h / 2 + 2;
      const t = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
      return { x: a.x + dx * t, y: a.y + dy * t };
    }
    refreshEdgesOf() { this.render(); }

    // ---------------------------------------------------------------- pointer
    bindPointer() {
      const svg = this.svg;
      let drag = null, pan = null, link = null, band = null, raf = 0;
      const redraw = () => { if (raf) return; raf = requestAnimationFrame(() => { raf = 0; this.render(); }); };
      svg.addEventListener('pointerdown', ev => {
        closeCtx();
        if (ev.button === 2) return;
        const port = ev.target.closest('.lx-port'), node = ev.target.closest('.lx-node'), edge = ev.target.closest('.lx-edge'), az = ev.target.closest('.lx-az-node');
        const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
        // middle mouse, Space + drag, or empty space in a read-only view: pan
        if (ev.button === 1 || this.space || (!node && !edge && !az && this.readOnly())) {
          pan = { x: ev.clientX, y: ev.clientY, v: Object.assign({}, this.view || { x: 0, y: 0, k: 1 }), moved: false };
          svg.setPointerCapture(ev.pointerId); svg.classList.add('panning'); return;
        }
        // left drag on empty space: selection frame
        if (!node && !edge && !az) {
          const w = this.toWorld(ev.clientX, ev.clientY);
          band = { x0: w.x, y0: w.y, x1: w.x, y1: w.y, additive, base: additive ? this.selIds() : [], moved: false };
          svg.setPointerCapture(ev.pointerId); return;
        }
        if (port && node && !this.readOnly()) {
          const el = N.elById(this.model(), node.dataset.id); if (!el) return;
          link = { from: el.id, x: el.x, y: el.y };
          svg.setPointerCapture(ev.pointerId); ev.stopPropagation(); return;
        }
        if (node) {
          const id = node.dataset.id;
          // Ctrl / Shift + click adds or removes one element
          if (additive && !this.readOnly()) { const cur = this.selIds(); const i = cur.indexOf(id); if (i >= 0) cur.splice(i, 1); else cur.push(id); this.setMulti(cur); return; }
          const group = this.multi && this.multi.has(id) ? [...this.multi] : null;
          if (!group && (!this.sel || this.sel.id !== id)) this.select({ kind: 'el', id });
          if (!this.readOnly()) {
            const w = this.toWorld(ev.clientX, ev.clientY);
            const ids = group || [id];
            const start = {}; ids.forEach(x => { const e = N.elById(this.model(), x); if (e) start[x] = { x: e.x, y: e.y }; });
            drag = { ids, start, wx: w.x, wy: w.y, begun: false, sx: ev.clientX, sy: ev.clientY };
            svg.setPointerCapture(ev.pointerId);
          }
          return;
        }
        if (edge) { this.select({ kind: 'edge', id: edge.dataset.edge }); return; }
        if (az) { this.select({ kind: 'az', id: az.dataset.az }); }
      });
      svg.addEventListener('pointermove', ev => {
        if (pan) {
          const v = this.view || (this.view = { x: 0, y: 0, k: 1 });
          v.x = pan.v.x + ev.clientX - pan.x; v.y = pan.v.y + ev.clientY - pan.y;
          if (Math.abs(ev.clientX - pan.x) + Math.abs(ev.clientY - pan.y) > 3) pan.moved = true;
          this.applyView(); return;
        }
        if (band) {
          const w = this.toWorld(ev.clientX, ev.clientY);
          band.x1 = w.x; band.y1 = w.y; band.moved = true;
          const x = Math.min(band.x0, band.x1), y = Math.min(band.y0, band.y1);
          this.g.temp.innerHTML = `<rect class="sel-band lx-band" x="${x}" y="${y}" width="${Math.abs(band.x1 - band.x0)}" height="${Math.abs(band.y1 - band.y0)}"/>`;
          return;
        }
        if (link) {
          const w = this.toWorld(ev.clientX, ev.clientY);
          this.g.temp.innerHTML = `<path d="M${link.x} ${link.y}L${w.x} ${w.y}" class="lx-temp-line"/>`;
          return;
        }
        if (drag) {
          if (!drag.begun) { if (Math.abs(ev.clientX - drag.sx) + Math.abs(ev.clientY - drag.sy) < 4) return; drag.begun = true; if (this.o.begin) this.o.begin(); }
          const w = this.toWorld(ev.clientX, ev.clientY), dx = w.x - drag.wx, dy = w.y - drag.wy;
          drag.ids.forEach(id => { const el = N.elById(this.model(), id), st = drag.start[id]; if (el && st) { el.x = snap(st.x + dx); el.y = snap(st.y + dy); } });
          redraw();
        }
      });
      const up = ev => {
        if (pan) { svg.classList.remove('panning'); if (!pan.moved && !this.space && ev.button === 0) this.select(null); pan = null; return; }
        if (band) {
          const b = band; band = null; this.g.temp.innerHTML = '';
          if (!b.moved || (Math.abs(b.x1 - b.x0) < 4 && Math.abs(b.y1 - b.y0) < 4)) { if (!b.additive) this.select(null); return; }
          const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
          const hit = N.elementsOf(this.model(), this.layer).filter(e => { const s = N.sizeOf(e.type); return e.x + s.w / 2 >= x0 && e.x - s.w / 2 <= x1 && e.y + s.h / 2 >= y0 && e.y - s.h / 2 <= y1; }).map(e => e.id);
          this.setMulti(b.base.concat(hit));
          return;
        }
        if (link) {
          this.g.temp.innerHTML = '';
          const hit = document.elementFromPoint(ev.clientX, ev.clientY);
          const node = hit && hit.closest && hit.closest('.lx-node');
          const from = link.from; link = null;
          if (node && node.dataset.id !== from) this.connect(from, node.dataset.id);
          return;
        }
        if (drag) { const d = drag; drag = null; if (d.begun && this.o.end) this.o.end(); }
      };
      svg.addEventListener('pointerup', up);
      svg.addEventListener('pointercancel', up);
      svg.addEventListener('wheel', ev => {
        if (ev.ctrlKey) return;   // Ctrl + wheel zooms the whole UI
        ev.preventDefault();
        if (ev.shiftKey) { const v = this.view || (this.view = { x: 0, y: 0, k: 1 }); v.x -= (ev.deltaY || ev.deltaX); this.applyView(); return; }
        const dy = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaY;
        this.zoomBy(Math.pow(1.0018, -dy), ev.clientX, ev.clientY);
      }, { passive: false });
      svg.addEventListener('dblclick', ev => { const node = ev.target.closest('.lx-node'); if (node) this.rename(node.dataset.id); });
      svg.addEventListener('contextmenu', ev => {
        ev.preventDefault();
        const node = ev.target.closest('.lx-node'), az = ev.target.closest('.lx-az-node'), edge = ev.target.closest('.lx-edge');
        if (node) { this.select({ kind: 'el', id: node.dataset.id }); ctxMenu(ev.clientX, ev.clientY, this.menuFor(node.dataset.id)); }
        else if (az) { this.select({ kind: 'az', id: az.dataset.az }); ctxMenu(ev.clientX, ev.clientY, this.menuForAzure(az.dataset.az)); }
        else if (edge) { this.select({ kind: 'edge', id: edge.dataset.edge }); ctxMenu(ev.clientX, ev.clientY, [{ label: T('Delete relationship'), hint: 'Del', disabled: this.readOnly(), run: () => this.deleteSelection() }]); }
      });
    }
    menuFor(id) {
      const m = this.model(), el = N.elById(m, id), nt = this.notation(); if (!el) return [];
      const items = [];
      N.downLayers(el).forEach(l => {
        const n = N.linksDown(m, id, l).length;
        items.push({ label: T('Drill down → {layer}', { layer: T(layerShort(nt, l)) }), hint: n ? `${n} ${T('linked')}` : (l === N.downLayers(el)[0] ? 'Alt+↓' : ''), run: () => this.o.onDrill && this.o.onDrill('down', id, l) });
      });
      const ups = Object.values(N.LAYERS).filter(x => x.notation === nt && x.down.includes(el.layer));
      ups.forEach(L => { const n = N.linksUp(m, id).filter(k => N.layerOfId(m, k.from) === L.id).length; items.push({ label: T('Drill up → {layer}', { layer: T(L.short) }), hint: n ? `${n} ${T('linked')}` : 'Alt+↑', run: () => this.o.onDrill && this.o.onDrill('up', id, L.id) }); });
      if (items.length) items.push('-');
      if (el.url) items.push({ label: T('Open link'), hint: '↗', run: () => openLink(el.url, this.o.repoBase && this.o.repoBase(), m => this.toast(m)) });
      items.push({ label: T('Rename'), hint: 'F2', run: () => this.rename(id) });
      items.push({ label: T('Delete'), hint: 'Del', run: () => this.deleteSelection() });
      return items;
    }
    menuForAzure(id) {
      const m = this.model(), nt = this.notation();
      const above = Object.values(N.LAYERS).filter(x => x.notation === nt && x.down.includes('logical'));
      return above.map(L => { const n = N.linksUp(m, id).filter(k => N.layerOfId(m, k.from) === L.id).length; return { label: T('Drill up → {layer}', { layer: T(L.short) }), hint: n ? `${n} ${T('linked')}` : 'Alt+↑', run: () => this.o.onDrill && this.o.onDrill('up', id, L.id) }; });
    }
  }

  // ------------------------------------------------------------------ palette (only the types of one layer)
  function renderPalette(el, notation, layer, filter, onAdd) {
    const f = (filter || '').trim().toLowerCase();
    if (layer === 'logical' || !N.LAYERS[layer]) {
      el.innerHTML = `<div class="empty">${esc(T('The Azure map is edited in the main window on the Logical level.'))}</div>`;
      return;
    }
    const types = N.TYPE_LIST.filter(t => t.layer === layer && (!f || t.label.toLowerCase().includes(f) || t.keywords.includes(f) || t.group.toLowerCase().includes(f)));
    const groups = [...new Set(types.map(t => t.group))];
    const L = N.LAYERS[layer];
    let h = `<div class="lx-pal-head"><span class="dot" style="background:${L.color}"></span><b>${esc(T(L.name))}</b><span class="muted">${esc((N.NOTATIONS[notation] || {}).short || '')}</span></div>`;
    if (!types.length) h += `<div class="empty">${esc(T('No element of this layer matches.'))}</div>`;
    groups.forEach(g => {
      h += `<div class="cat-head${g === 'Advanced' && !f ? ' collapsed' : ''}"><span class="dot" style="background:${L.color}"></span>${esc(T(g))}</div><div class="cat-items">`;
      h += types.filter(t => t.group === g).map(t => `<div class="pal-item lx-pal-item" draggable="true" data-drag="lx:${t.key}" title="${esc(T('Drag onto the canvas or click to add'))}">${N.tileSvg(t.key, 34)}<span class="name">${esc(t.label)}</span></div>`).join('');
      h += '</div>';
    });
    el.innerHTML = h;
    el.querySelectorAll('[data-drag]').forEach(it => {
      it.addEventListener('dragstart', ev => ev.dataTransfer.setData('text/plain', it.dataset.drag));
      it.addEventListener('click', () => onAdd && onAdd(it.dataset.drag.slice(3)));
    });
    el.querySelectorAll('.cat-head').forEach(hd => hd.addEventListener('click', () => hd.classList.toggle('collapsed')));
  }

  // ------------------------------------------------------------------ inspector
  // ctx: { model, notation, layer, sel, edit(fn), select(sel), drill(dir, id, layer), goto(level, id), findings }
  function renderInspector(el, ctx) {
    const m = ctx.model, nt = ctx.notation, sel = ctx.sel;
    const findings = ctx.findings || N.analyze(m, nt);
    const fHtml = list => list.map(f => `<div class="finding ${f.severity}"><div class="f-top"><span class="sev ${f.severity}">${f.severity}</span><span class="src">${esc(T(f.source === 'ai' ? 'AI judge' : 'Layer check'))}</span></div><div class="f-title">${esc(f.title)}</div><div class="f-detail">${esc(f.detail)}</div>${f.fix ? `<div class="f-actions"><button data-lxfix="${esc(f.id)}" class="primary">${esc(T('Add it'))}</button></div>` : ''}</div>`).join('');
    const bindFix = () => el.querySelectorAll('[data-lxfix]').forEach(b => b.onclick = () => { const f = findings.find(x => x.id === b.dataset.lxfix); if (f) applyFix(ctx, f); });

    if (!sel || (sel.kind === 'az' && ctx.layer !== 'logical')) {
      if (ctx.layer === 'logical') { el.innerHTML = `<div class="empty">${esc(T('Select an Azure resource to see which elements run on it.'))}</div>`; return; }
      const L = N.LAYERS[ctx.layer] || { name: ctx.layer, hint: '' };
      const els = N.elementsOf(m, ctx.layer);
      const mine = findings.filter(f => f.elements.some(id => els.some(e => e.id === id)));
      el.innerHTML = `<div class="p-title">${esc(T(L.name))}</div><div class="p-sub">${esc((N.NOTATIONS[nt] || {}).name || '')} · ${els.length} ${esc(T('elements'))}</div>
        <div class="muted" style="margin:8px 0;line-height:1.5">${esc(T(L.hint))}</div>
        ${ctx.layer === 'c4-code' && ctx.importCode ? `<div class="row" style="margin:4px 0 6px"><button id="lxi-import" class="primary">${esc(T('Import from repository…'))}</button>${ctx.codeSource ? `<button id="lxi-reimport" title="${esc(ctx.codeSource)}">${esc(T('Import again'))}</button>` : ''}</div>
          <div class="muted" style="font-size:12px;line-height:1.5;margin-bottom:6px">${esc(T('Python and JavaScript / TypeScript from a local folder or a Git URL: packages, modules, classes, functions and their imports, each with its repository link. Then assign them to components (select, Properties panel).'))}</div>` : ''}
        ${els.length ? `<div class="section-title">${esc(T('Elements'))}</div><div class="lx-list">${els.map(e => `<button class="lx-li" data-sel="${esc(e.id)}">${N.tileSvg(e.type, 22)}<span>${esc(e.name || N.TYPES[e.type].label)}</span><span class="muted">${esc(N.TYPES[e.type].label)}</span></button>`).join('')}</div>` : ''}
        <div class="section-title">${esc(T('Missing connections'))} <span class="count ${mine.some(f => f.severity === 'high') ? 'bad' : ''}">${mine.length}</span></div>
        ${mine.length ? fHtml(mine) : `<div class="muted">${esc(T(els.length ? 'None found in this layer.' : 'Add elements to start.'))}</div>`}`;
      el.querySelectorAll('[data-sel]').forEach(b => b.onclick = () => ctx.select({ kind: 'el', id: b.dataset.sel }));
      if (el.querySelector('#lxi-import')) el.querySelector('#lxi-import').onclick = () => ctx.importCode();
      if (el.querySelector('#lxi-reimport')) el.querySelector('#lxi-reimport').onclick = () => ctx.importCode(true);
      bindFix();
      return;
    }
    if (sel.kind === 'multi') {
      const els = sel.ids.map(id => N.elById(m, id)).filter(Boolean);
      const types = {}; els.forEach(e => { const l = N.TYPES[e.type].label; types[l] = (types[l] || 0) + 1; });
      const inner = (m.lx ? m.lx.edges : []).filter(e => sel.ids.includes(e.from) && sel.ids.includes(e.to)).length;
      // all of one layer: they can be assigned to one element of the layer above (code -> component, component -> container …)
      const lay = els.length && els.every(e => e.layer === els[0].layer) ? els[0].layer : null;
      const above = lay ? Object.values(N.LAYERS).find(x => x.notation === nt && x.down.includes(lay)) : null;
      const aboveL = above ? above.id : null;
      const parents = aboveL ? N.elementsOf(m, aboveL) : [];
      el.innerHTML = `<div class="p-title">${els.length} ${esc(T('elements selected'))}</div><div class="p-sub" style="margin:4px 0 12px">${inner} ${esc(T('relationships between them'))}</div>
        <div class="row node-actions"><button id="lxi-mdel" class="danger">${esc(T('Delete selection'))}</button><button id="lxi-mclear">${esc(T('Clear selection'))}</button></div>
        <div class="section-title">${esc(T('Selected elements'))}</div><div class="muted" style="line-height:1.7">${Object.entries(types).map(([k, v]) => `${esc(k)}${v > 1 ? ` <b>×${v}</b>` : ''}`).join(' · ')}</div>
        ${parents.length ? `<div class="section-title">${esc(T('Assign to'))} · ${esc(T(N.LAYERS[aboveL].short))}</div><div class="row"><select id="lxi-massign"><option value="">${esc(T('+ choose…'))}</option>${parents.map(p => `<option value="${esc(p.id)}">${esc(p.name || N.TYPES[p.type].label)}</option>`).join('')}</select></div>` : ''}
        <div class="muted" style="margin-top:10px;line-height:1.5">${esc(T('Drag one of them to move the group, arrow keys nudge it, Del deletes it in one undo step.'))}</div>`;
      if (root.SB.econUI) root.SB.econUI.inspectorMulti(el, sel.ids.slice());
      if (el.querySelector('#lxi-massign')) el.querySelector('#lxi-massign').onchange = ev => {
        const pid = ev.target.value; if (!pid) return;
        ctx.edit(mm => { const lx = N.ensure(mm), up = N.elById(mm, pid); sel.ids.forEach(id => { lx.links = lx.links.filter(k => !(k.to === id && N.layerOfId(mm, k.from) === aboveL)); lx.links.push({ id: N.newId(mm, 'lk'), from: pid, to: id, kind: N.defaultLink(nt, up, N.layerOfId(mm, id)) }); }); });
      };
      el.querySelector('#lxi-mdel').onclick = () => { ctx.edit(mm => sel.ids.forEach(id => N.removeElement(mm, id))); ctx.select(null); };
      el.querySelector('#lxi-mclear').onclick = () => ctx.select(null);
      return;
    }
    if (sel.kind === 'az') {
      const n = N.azById(m, sel.id); if (!n) { el.innerHTML = ''; return; }
      const ups = N.linksUp(m, n.id);
      el.innerHTML = `<div class="p-title">${esc(n.label)}</div><div class="p-sub">${esc(T('Azure resource'))} · ${esc(n.kind)}</div>
        <div class="section-title">${esc(T('Used by'))}</div>${ups.length ? `<div class="lx-list">${ups.map(l => { const u = N.elById(m, l.from); return u ? `<button class="lx-li" data-goto="${esc(u.id)}">${N.tileSvg(u.type, 22)}<span>${esc(u.name)}</span><span class="muted">${esc(T(N.LAYERS[u.layer].short))}</span></button>` : ''; }).join('')}</div>` : `<div class="muted">${esc(T('No element of the layers above runs on it yet.'))}</div>`}`;
      el.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => ctx.goto('lx:' + N.layerOfId(m, b.dataset.goto), b.dataset.goto));
      return;
    }
    if (sel.kind === 'edge') {
      const e = (m.lx ? m.lx.edges : []).find(x => x.id === sel.id); if (!e) { el.innerHTML = ''; return; }
      const kinds = N.relsFor(nt, N.layerOfId(m, e.from));
      el.innerHTML = `<div class="p-title">${esc(T('Relationship'))}</div><div class="p-sub">${esc(elLabel(m, e.from))} → ${esc(elLabel(m, e.to))}</div>
        <div class="field" style="margin-top:12px"><label>${esc(T('Kind'))}</label><select id="lxi-kind">${Object.entries(kinds).map(([k, v]) => `<option value="${k}" ${k === e.kind ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></div>
        <div class="field"><label>${esc(T(nt === 'c4' ? 'Description and technology (for example "Reads orders [JDBC]")' : 'Label'))}</label><input id="lxi-label" type="text" value="${esc(e.label || '')}"></div>
        <div class="row node-actions"><button id="lxi-rev">${esc(T('Reverse direction'))}</button><button id="lxi-del" class="danger">${esc(T('Delete'))}</button></div>`;
      el.querySelector('#lxi-kind').onchange = ev => ctx.edit(mm => { const x = mm.lx.edges.find(y => y.id === e.id); if (x) x.kind = ev.target.value; });
      el.querySelector('#lxi-label').onchange = ev => ctx.edit(mm => { const x = mm.lx.edges.find(y => y.id === e.id); if (x) x.label = ev.target.value.trim(); });
      el.querySelector('#lxi-rev').onclick = () => ctx.edit(mm => { const x = mm.lx.edges.find(y => y.id === e.id); if (x) { const t = x.from; x.from = x.to; x.to = t; } });
      el.querySelector('#lxi-del').onclick = () => { ctx.edit(mm => { mm.lx.edges = mm.lx.edges.filter(y => y.id !== e.id); }); ctx.select(null); };
      return;
    }
    // element
    const x = N.elById(m, sel.id); if (!x) { el.innerHTML = ''; return; }
    const t = N.TYPES[x.type], L = N.LAYERS[x.layer];
    const sameLayerTypes = N.TYPE_LIST.filter(y => y.layer === x.layer);
    const rels = (m.lx ? m.lx.edges : []).filter(e => e.from === x.id || e.to === x.id);
    const kinds = N.relsFor(nt, x.layer);
    const mine = findings.filter(f => f.elements.includes(x.id));
    const linkKinds = N.LINK_KINDS[nt] || {};
    const downHtml = N.downLayers(x).map(l => {
      const ls = N.linksDown(m, x.id, l);
      const cands = l === 'logical' ? (m.nodes || []).map(n => ({ id: n.id, label: n.label + ' · ' + n.kind })) : N.elementsOf(m, l).map(e => ({ id: e.id, label: (e.name || N.TYPES[e.type].label) + ' · ' + N.TYPES[e.type].label }));
      const free = cands.filter(c => !ls.some(k => k.to === c.id));
      const verb = nt === 'c4' ? (l === 'logical' ? 'Deployed on' : 'Contains') : (x.layer === 'am-application' ? 'Runs on' : L.linkVerb.charAt(0).toUpperCase() + L.linkVerb.slice(1));
      return `<div class="section-title">${esc(T(verb))} · ${esc(T(layerShort(nt, l)))} <span class="spacer"></span><button class="linkbtn" data-drill="${esc(l)}">${esc(T('drill down'))} ↓</button></div>
        ${ls.length ? `<div class="lx-list">${ls.map(k => `<div class="lx-li static"><span>${esc(elLabel(m, k.to))}</span><select data-lkind="${esc(k.id)}" title="${esc(T('Kind of link'))}">${Object.entries(linkKinds).map(([kk, vv]) => `<option value="${kk}" ${kk === k.kind ? 'selected' : ''}>${esc(vv)}</option>`).join('')}</select><button class="icon" data-goto="${esc(k.to)}" data-gl="${esc(l)}" title="${esc(T('Open'))}">→</button><button class="icon" data-unlink="${esc(k.id)}" title="${esc(T('Remove link'))}">✕</button></div>`).join('')}</div>` : `<div class="muted" style="margin-bottom:6px">${esc(T('Nothing linked yet.'))}</div>`}
        ${free.length ? `<div class="row"><select data-addlink="${esc(l)}"><option value="">${esc(T('+ link an element…'))}</option>${free.map(c => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('')}</select></div>` : (cands.length ? '' : `<div class="muted">${esc(T('The layer below is still empty.'))}</div>`)}`;
    }).join('');
    const ups = N.linksUp(m, x.id);
    el.innerHTML = `<div class="lx-ihead">${N.tileSvg(x.type, 40)}<div><div class="p-title">${esc(x.name || t.label)}</div><div class="p-sub">${esc(t.label)} · ${esc(T(L.name))}</div></div></div>
      <div class="field" style="margin-top:12px"><label>${esc(T('Name'))}</label><input id="lxi-name" type="text" value="${esc(x.name || '')}"></div>
      <div class="field"><label>${esc(T('Type'))}</label><select id="lxi-type">${sameLayerTypes.map(y => `<option value="${y.key}" ${y.key === x.type ? 'selected' : ''}>${esc(y.label)}</option>`).join('')}</select></div>
      ${nt === 'c4' ? `<div class="field"><label>${esc(T('Technology'))}</label><input id="lxi-tech" type="text" value="${esc(x.tech || '')}" placeholder="${esc(T('for example Python / FastAPI'))}"></div>` : ''}
      <div class="field"><label>${esc(T('Description'))}</label><textarea id="lxi-desc" rows="3">${esc(x.desc || '')}</textarea></div>
      <div class="field"><label>${esc(T(x.layer === 'c4-code' ? 'Repository link (GitHub URL or path in the project repository)' : 'Link (repository, documentation, ticket)'))}</label><div class="row" style="margin:0"><input id="lxi-url" type="text" value="${esc(x.url || '')}" placeholder="${esc(x.layer === 'c4-code' ? 'https://github.com/org/repo/blob/main/src/app.py  or  src/app.py' : 'https://…')}" style="flex:1"><button id="lxi-open" title="${esc(T('Open link'))}" ${x.url ? '' : 'disabled'}>↗</button></div></div>
      ${mine.length ? `<div class="section-title">${esc(T('Missing connections'))} <span class="count bad">${mine.length}</span></div>${fHtml(mine)}` : ''}
      ${downHtml}
      ${ups.length ? `<div class="section-title">${esc(T(nt === 'c4' ? 'Part of' : 'Supports'))}</div><div class="lx-list">${ups.map(k => { const u = N.elById(m, k.from); return u ? `<button class="lx-li" data-goto="${esc(u.id)}" data-gl="${esc(u.layer)}">${N.tileSvg(u.type, 22)}<span>${esc(u.name)}</span><span class="muted">${esc(T(N.LAYERS[u.layer].short))}</span></button>` : ''; }).join('')}</div>` : ''}
      <div class="section-title">${esc(T('Relationships'))} (${rels.length})</div>
      ${rels.length ? `<div class="lx-list">${rels.map(e => `<div class="lx-li static"><span>${e.from === x.id ? '→' : '←'} ${esc(elLabel(m, e.from === x.id ? e.to : e.from))}</span><select data-rkind="${esc(e.id)}">${Object.entries(kinds).map(([k, v]) => `<option value="${k}" ${k === e.kind ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select><button class="icon" data-rdel="${esc(e.id)}" title="${esc(T('Delete relationship'))}">✕</button></div>`).join('')}</div>` : `<div class="muted">${esc(T('Drag from a dot on the element edge to another element.'))}</div>`}
      <div class="row node-actions" style="margin-top:12px"><button id="lxi-del" class="danger">${esc(T('Delete element'))}</button></div>`;
    const upd = fn => ctx.edit(mm => { const e = N.elById(mm, x.id); if (e) fn(e, mm); });
    el.querySelector('#lxi-name').onchange = ev => upd(e => { e.name = ev.target.value.trim(); });
    el.querySelector('#lxi-type').onchange = ev => upd(e => { e.type = ev.target.value; });
    if (el.querySelector('#lxi-tech')) el.querySelector('#lxi-tech').onchange = ev => upd(e => { e.tech = ev.target.value.trim(); });
    el.querySelector('#lxi-desc').onchange = ev => upd(e => { e.desc = ev.target.value.trim(); });
    el.querySelector('#lxi-url').onchange = ev => upd(e => { e.url = ev.target.value.trim(); });
    el.querySelector('#lxi-open').onclick = () => openLink(x.url, ctx.repoBase, ctx.toast);
    el.querySelector('#lxi-del').onclick = () => { ctx.edit(mm => N.removeElement(mm, x.id)); ctx.select(null); };
    el.querySelectorAll('[data-addlink]').forEach(s => s.onchange = () => {
      const to = s.value; if (!to) return;
      ctx.edit(mm => { const lx = N.ensure(mm); lx.links.push({ id: N.newId(mm, 'lk'), from: x.id, to, kind: N.defaultLink(nt, x, s.dataset.addlink) }); });
    });
    el.querySelectorAll('[data-unlink]').forEach(b => b.onclick = () => ctx.edit(mm => { mm.lx.links = mm.lx.links.filter(k => k.id !== b.dataset.unlink); }));
    el.querySelectorAll('[data-lkind]').forEach(s => s.onchange = () => ctx.edit(mm => { const k = mm.lx.links.find(y => y.id === s.dataset.lkind); if (k) k.kind = s.value; }));
    el.querySelectorAll('[data-rkind]').forEach(s => s.onchange = () => ctx.edit(mm => { const k = mm.lx.edges.find(y => y.id === s.dataset.rkind); if (k) k.kind = s.value; }));
    el.querySelectorAll('[data-rdel]').forEach(b => b.onclick = () => ctx.edit(mm => { mm.lx.edges = mm.lx.edges.filter(k => k.id !== b.dataset.rdel); }));
    el.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => { const l = b.dataset.gl || N.layerOfId(m, b.dataset.goto); ctx.goto(l === 'logical' ? 'logical' : 'lx:' + l, b.dataset.goto); });
    el.querySelectorAll('[data-drill]').forEach(b => b.onclick = () => ctx.drill('down', x.id, b.dataset.drill));
    el.querySelectorAll('textarea, input').forEach(i => i.addEventListener('keydown', ev => ev.stopPropagation()));
    bindFix();
    if (root.SB.econUI) root.SB.econUI.inspectorExtra(el, x.id);
  }
  // a finding's fix: add the missing relationship or link
  function applyFix(ctx, f) {
    const fx = f.fix; if (!fx) return;
    ctx.edit(mm => {
      const lx = N.ensure(mm);
      if (fx.type === 'relate' && N.elById(mm, fx.from) && N.elById(mm, fx.to) && !lx.edges.some(e => e.from === fx.from && e.to === fx.to)) lx.edges.push({ id: N.newId(mm, 'lr'), from: fx.from, to: fx.to, kind: fx.kind || N.defaultRel(ctx.notation, N.elById(mm, fx.from), N.elById(mm, fx.to)), label: '' });
      if (fx.type === 'link' && N.elById(mm, fx.from) && N.anyById(mm, fx.to) && !lx.links.some(k => k.from === fx.from && k.to === fx.to)) { const up = N.elById(mm, fx.from); lx.links.push({ id: N.newId(mm, 'lk'), from: fx.from, to: fx.to, kind: fx.kind || N.defaultLink(ctx.notation, up, N.layerOfId(mm, fx.to)) }); }
    });
  }
  // elements in another layer related to id (one step up or down), for highlights across windows
  function related(model, id) {
    const s = new Set([id]);
    N.linksDown(model, id).forEach(l => s.add(l.to));
    N.linksUp(model, id).forEach(l => s.add(l.from));
    return s;
  }

  root.SB.LayerCanvas = LayerCanvas;
  root.SB.layerUI = { renderPalette, renderInspector, applyFix, related, ctxMenu, closeCtx, layerName, layerShort, elLabel, openLink };
})(window);
