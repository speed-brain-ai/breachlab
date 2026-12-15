// BreachLab - whiteboard: draw boxes, ellipses, decisions, sticky notes, frames, text, arrows that connect shapes
// and freehand. A board is saved as <name>.board.json (the drawing), <name>.svg and <name>.png in the project folder.
// The AI agents get a description of the shapes and connections (extract.js) and, for models that read images, the PNG.
(function () {
  'use strict';
  const SB = window.SB;
  const L = (x, v) => (SB.i18n ? SB.i18n.t(x, v) : x.replace(/\{(\w+)\}/g, (a, k) => (v && v[k] != null ? v[k] : a)));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  const COLORS = [['#1e1e1e', 'black'], ['#1971c2', 'blue'], ['#e03131', 'red'], ['#2f9e44', 'green'], ['#f08c00', 'orange'], ['#7048e8', 'violet'], ['#0c8599', 'teal'], ['#868e96', 'grey']];
  const STICKY = { '#1e1e1e': '#fff3bf', '#1971c2': '#d0ebff', '#e03131': '#ffe3e3', '#2f9e44': '#d3f9d8', '#f08c00': '#ffe8cc', '#7048e8': '#e5dbff', '#0c8599': '#c5f6fa', '#868e96': '#f1f3f5' };
  const WIDTHS = [1.5, 2.5, 4.5];
  const FONT = '"Segoe UI", "IBM Plex Sans", Arial, sans-serif';
  const SHAPES = ['rect', 'ellipse', 'diamond', 'sticky', 'frame', 'text'];
  const LINKS = ['arrow', 'line'];
  const TOOLS = [
    ['select', 'V', 'Select and move (V)', '<path d="M5 3l14 8-6.5 1.5L10 19z"/>'],
    ['hand', 'H', 'Move the board (H, or hold the space bar)', '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11m0-1V4.5a1.5 1.5 0 0 1 3 0V11m0-5.5a1.5 1.5 0 0 1 3 0V12m0-4a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-2.7L4 15a1.6 1.6 0 0 1 2.6-1.8L8 15"/>'],
    ['pen', 'P', 'Pen: draw freehand (P)', '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>'],
    ['rect', 'R', 'Box (R)', '<rect x="4" y="6" width="16" height="12" rx="1.5"/>'],
    ['ellipse', 'O', 'Ellipse (O)', '<ellipse cx="12" cy="12" rx="8.5" ry="6.5"/>'],
    ['diamond', 'D', 'Decision (D)', '<path d="M12 3.5l8.5 8.5-8.5 8.5L3.5 12z"/>'],
    ['arrow', 'A', 'Arrow: drag from one shape to another to connect them (A)', '<path d="M4 20L19 5M11 5h8v8"/>'],
    ['line', 'L', 'Line (L)', '<path d="M4 20L20 4"/>'],
    ['text', 'T', 'Text (T)', '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'],
    ['sticky', 'N', 'Sticky note (N)', '<path d="M4 4h16v10l-6 6H4z"/><path d="M14 20v-6h6"/>'],
    ['frame', 'F', 'Frame: group an area, for example a zone or a system (F)', '<path d="M7 3v18M17 3v18M3 7h18M3 17h18"/>'],
    ['eraser', 'E', 'Eraser: remove what you drag over (E)', '<path d="M4 16l9-9 7 7-6 6H8z"/><path d="M8 20h12"/>']
  ];

  let measureCtx = null;
  function measure(text, size, weight) {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = `${weight || 400} ${size}px ${FONT}`;
    return measureCtx.measureText(text).width;
  }
  // wrap text to a width; explicit line breaks stay
  function wrap(text, width, size) {
    const out = [];
    String(text || '').split('\n').forEach(par => {
      const words = par.split(/(\s+)/); let line = '';
      words.forEach(w => {
        const next = line + w;
        if (line && measure(next.trimEnd(), size) > width) { out.push(line.trimEnd()); line = w.trimStart(); }
        else line = next;
        while (measure(line, size) > width && line.length > 1) {
          let k = line.length - 1; while (k > 1 && measure(line.slice(0, k), size) > width) k--;
          out.push(line.slice(0, k)); line = line.slice(k);
        }
      });
      out.push(line.trimEnd());
    });
    return out;
  }
  const uid = () => Math.random().toString(36).slice(2, 9);
  const clone = o => JSON.parse(JSON.stringify(o));
  const r2 = n => Math.round(n * 10) / 10;

  // ------------------------------------------------------------------ geometry
  const center = s => [s.x + s.w / 2, s.y + s.h / 2];
  function anchor(s, to, gap) {
    const [cx, cy] = center(s), dx = to[0] - cx, dy = to[1] - cy;
    if (!dx && !dy) return [cx, cy];
    const a = s.w / 2 + (gap || 0), b = s.h / 2 + (gap || 0);
    let t;
    if (s.type === 'ellipse') t = 1 / Math.sqrt((dx * dx) / (a * a) + (dy * dy) / (b * b));
    else if (s.type === 'diamond') t = 1 / (Math.abs(dx) / a + Math.abs(dy) / b);
    else t = Math.min(a / Math.abs(dx || 1e-9), b / Math.abs(dy || 1e-9));
    return [cx + dx * t, cy + dy * t];
  }
  function inside(s, p, margin) {
    const m = margin || 0;
    if (s.type === 'frame') {   // a frame is picked by its border or title only
      const onEdge = p[0] >= s.x - m && p[0] <= s.x + s.w + m && p[1] >= s.y - 26 - m && p[1] <= s.y + s.h + m && !(p[0] > s.x + m && p[0] < s.x + s.w - m && p[1] > s.y + m && p[1] < s.y + s.h - m);
      return onEdge;
    }
    return p[0] >= s.x - m && p[0] <= s.x + s.w + m && p[1] >= s.y - m && p[1] <= s.y + s.h + m;
  }
  function segDist(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
    let t = l ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l : 0; t = Math.max(0, Math.min(1, t));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  }
  function smoothPath(pts) {
    if (!pts.length) return '';
    if (pts.length < 3) return `M${pts.map(p => p.join(' ')).join(' L')}`;
    let d = `M${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) { const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2; d += ` Q${pts[i][0]} ${pts[i][1]} ${r2(mx)} ${r2(my)}`; }
    const last = pts[pts.length - 1];
    return d + ` L${last[0]} ${last[1]}`;
  }
  function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) if (Math.hypot(pts[i][0] - keep[keep.length - 1][0], pts[i][1] - keep[keep.length - 1][1]) >= tol) keep.push(pts[i]);
    keep.push(pts[pts.length - 1]);
    return keep.map(p => [r2(p[0]), r2(p[1])]);
  }

  // ------------------------------------------------------------------ the board
  function create(root, data, opts) {
    opts = opts || {};
    const b = normalize(data);
    let view = Object.assign({ x: 0, y: 0, z: 1 }, b.view || {});
    let sel = new Set(), tool = 'select', color = '#1e1e1e', width = 1, fill = false, dash = false, both = false;
    let undo = [], redo = [], dirty = false, saveT = null, saving = null, drag = null, spaceDown = false, editing = null, hover = null, clip = null, lastDown = null;

    root.classList.add('wb-root'); root.tabIndex = 0;
    root.innerHTML = `<div class="wb-bar">
        <div class="wb-group">${TOOLS.map(t => `<button class="wb-tool" data-tool="${t[0]}" title="${esc(L(t[2]))}"><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${t[3]}</svg></button>`).join('')}</div>
        <div class="wb-group wb-colors">${COLORS.map(c => `<button class="wb-color" data-color="${c[0]}" title="${esc(L(c[1]))}" style="--c:${c[0]}"></button>`).join('')}</div>
        <div class="wb-group">${WIDTHS.map((w, i) => `<button class="wb-w" data-w="${i}" title="${esc(L(['Thin', 'Medium', 'Thick'][i]))}"><span style="height:${Math.round(w + 0.5)}px"></span></button>`).join('')}
          <button class="wb-opt" data-opt="fill" title="${esc(L('Filled shapes'))}">${esc(L('Fill'))}</button><button class="wb-opt" data-opt="dash" title="${esc(L('Dashed lines'))}">- - -</button><button class="wb-opt" data-opt="both" title="${esc(L('Arrow heads on both ends'))}">⟷</button></div>
        <div class="wb-group"><button data-act="undo" title="${esc(L('Undo (Ctrl+Z)'))}">↶</button><button data-act="redo" title="${esc(L('Redo (Ctrl+Y)'))}">↷</button><button data-act="delete" title="${esc(L('Delete the selection (Del)'))}">🗑</button></div>
        <span class="spacer"></span>
        <div class="wb-group"><button data-act="zoomout" title="${esc(L('Zoom out'))}">−</button><button data-act="zoom100" class="wb-zoom" title="${esc(L('Actual size'))}">100%</button><button data-act="zoomin" title="${esc(L('Zoom in'))}">+</button><button data-act="fit" title="${esc(L('Fit to screen (Shift+1)'))}">${esc(L('Fit'))}</button></div>
        <div class="wb-group"><button data-act="png" title="${esc(L('Export as PNG'))}">PNG</button><button data-act="ask" class="wb-ask" title="${esc(L('Ask the AI about this whiteboard'))}">${esc(L('Ask AI'))}</button><span class="wb-state muted"></span></div>
      </div>
      <div class="wb-canvas"><svg class="wb-svg" xmlns="http://www.w3.org/2000/svg"><g class="wb-world"><g class="wb-items"></g><g class="wb-over"></g></g></svg><textarea class="wb-edit hidden" spellcheck="true"></textarea><div class="wb-hint muted"></div></div>`;
    const $ = s => root.querySelector(s);
    const canvas = $('.wb-canvas'), svg = $('.wb-svg'), world = $('.wb-world'), itemsG = $('.wb-items'), over = $('.wb-over'), ta = $('.wb-edit');
    const byId = id => b.items.find(i => i.id === id);

    // ------------------------------------------------ state helpers
    function setDirty(d) { if (dirty !== d) { dirty = d; if (opts.onDirty) opts.onDirty(d); } stateText(); }
    function stateText(t) { $('.wb-state').textContent = t || (saving ? L('Saving…') : dirty ? L('Unsaved') : L('Saved')); }
    function commit() { undo.push(JSON.stringify(b.items)); if (undo.length > 150) undo.shift(); redo = []; }
    function changed() { render(); setDirty(true); clearTimeout(saveT); saveT = setTimeout(() => flush(), 1500); }
    function doUndo() { if (!undo.length) return; redo.push(JSON.stringify(b.items)); b.items = JSON.parse(undo.pop()); sel = new Set([...sel].filter(byId)); changed(); }
    function doRedo() { if (!redo.length) return; undo.push(JSON.stringify(b.items)); b.items = JSON.parse(redo.pop()); sel = new Set([...sel].filter(byId)); changed(); }

    // ------------------------------------------------ view
    function applyView() {
      world.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.z})`);
      const g = 24 * view.z;
      canvas.style.backgroundSize = `${g}px ${g}px`;
      canvas.style.backgroundPosition = `${view.x}px ${view.y}px`;
      $('.wb-zoom').textContent = Math.round(view.z * 100) + '%';
      if (editing) placeEditor();
      drawOverlay();
    }
    const toWorld = (cx, cy) => { const r = svg.getBoundingClientRect(); return [(cx - r.left - view.x) / view.z, (cy - r.top - view.y) / view.z]; };
    function zoomAt(f, cx, cy) {
      const r = svg.getBoundingClientRect();
      const px = cx == null ? r.width / 2 : cx - r.left, py = cy == null ? r.height / 2 : cy - r.top;
      const z = Math.max(0.1, Math.min(5, view.z * f));
      view.x = px - (px - view.x) * (z / view.z); view.y = py - (py - view.y) * (z / view.z); view.z = z;
      applyView(); b.view = Object.assign({}, view);
    }
    function bounds(items) {
      let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
      items.forEach(i => { const bb = box(i); if (!bb) return; x1 = Math.min(x1, bb.x); y1 = Math.min(y1, bb.y - (i.type === 'frame' ? 26 : 0)); x2 = Math.max(x2, bb.x + bb.w); y2 = Math.max(y2, bb.y + bb.h); });
      return isFinite(x1) ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null;
    }
    function fit() {
      const bb = bounds(b.items), r = svg.getBoundingClientRect();
      if (!bb || !r.width) { view = { x: r.width / 2 || 400, y: r.height / 2 || 300, z: 1 }; applyView(); return; }
      const z = Math.max(0.15, Math.min(2, Math.min((r.width - 80) / (bb.w || 1), (r.height - 80) / (bb.h || 1))));
      view = { z, x: (r.width - bb.w * z) / 2 - bb.x * z, y: (r.height - bb.h * z) / 2 - bb.y * z };
      applyView(); b.view = Object.assign({}, view);
    }

    // ------------------------------------------------ geometry of items
    function ends(c) {
      const A = c.from && byId(c.from.id), B = c.to && byId(c.to.id);
      const p = c.points && c.points.length === 2 ? c.points : [[0, 0], [100, 0]];
      const ca = A ? center(A) : p[0], cb = B ? center(B) : p[1];
      return [A ? anchor(A, cb, 5) : p[0], B ? anchor(B, ca, 5) : p[1]];
    }
    function box(i) {
      if (SHAPES.includes(i.type)) return { x: i.x, y: i.y, w: i.w, h: i.h };
      if (i.type === 'pen') { const xs = i.points.map(p => p[0]), ys = i.points.map(p => p[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; }
      if (LINKS.includes(i.type)) { const [a, c] = ends(i); return { x: Math.min(a[0], c[0]), y: Math.min(a[1], c[1]), w: Math.abs(a[0] - c[0]), h: Math.abs(a[1] - c[1]) }; }
      return null;
    }
    function hitShape(p, exclude) {
      for (let k = b.items.length - 1; k >= 0; k--) { const i = b.items[k]; if (SHAPES.includes(i.type) && i.type !== 'text' && i !== exclude && inside(i, p, 6 / view.z)) return i; }
      for (let k = b.items.length - 1; k >= 0; k--) { const i = b.items[k]; if (i.type === 'frame' && i !== exclude && p[0] > i.x && p[0] < i.x + i.w && p[1] > i.y && p[1] < i.y + i.h) return i; }
      return null;
    }
    function hitAny(p) {
      const tol = 8 / view.z;
      for (let k = b.items.length - 1; k >= 0; k--) {
        const i = b.items[k];
        if (SHAPES.includes(i.type) && inside(i, p, tol / 2)) return i;
        if (LINKS.includes(i.type)) { const [a, c] = ends(i); if (segDist(p, a, c) <= tol) return i; }
        if (i.type === 'pen') for (let j = 1; j < i.points.length; j++) if (segDist(p, i.points[j - 1], i.points[j]) <= tol + (i.width || 2)) return i;
      }
      return null;
    }

    // ------------------------------------------------ rendering
    function textSvg(i, cx, cy, maxW, size, color, anchorStart) {
      if (!i.text) return '';
      const lines = wrap(i.text, Math.max(20, maxW), size), lh = size * 1.3;
      const top = cy - ((lines.length - 1) * lh) / 2;
      return `<text x="${r2(cx)}" y="${r2(top)}" font-family='${FONT}' font-size="${size}" fill="${color}" text-anchor="${anchorStart ? 'start' : 'middle'}" dominant-baseline="middle"${i.bold ? ' font-weight="600"' : ''}>${lines.map((l, k) => `<tspan x="${r2(cx)}" y="${r2(top + k * lh)}">${esc(l) || ' '}</tspan>`).join('')}</text>`;
    }
    function arrowHead(a, c, sw, col) {
      const ang = Math.atan2(c[1] - a[1], c[0] - a[0]), l = 9 + sw * 2.2, w = 4.5 + sw * 1.2;
      const p1 = [c[0] - l * Math.cos(ang) + w * Math.sin(ang), c[1] - l * Math.sin(ang) - w * Math.cos(ang)];
      const p2 = [c[0] - l * Math.cos(ang) - w * Math.sin(ang), c[1] - l * Math.sin(ang) + w * Math.cos(ang)];
      return `<path d="M${r2(p1[0])} ${r2(p1[1])} L${r2(c[0])} ${r2(c[1])} L${r2(p2[0])} ${r2(p2[1])} Z" fill="${col}" stroke="${col}" stroke-width="${sw}" stroke-linejoin="round"/>`;
    }
    function itemSvg(i, exp) {
      const col = i.color || '#1e1e1e', sw = WIDTHS[i.width == null ? 1 : i.width] || 2.5, da = i.dash ? ` stroke-dasharray="${sw * 3} ${sw * 2.5}"` : '';
      const hit = exp ? '' : ` data-id="${i.id}" class="wb-it${sel.has(i.id) ? ' sel' : ''}${hover === i.id ? ' hover' : ''}"`;
      const f = i.fill ? col + '22' : (exp ? 'none' : 'transparent');
      switch (i.type) {
        case 'rect': return `<g${hit}><rect x="${i.x}" y="${i.y}" width="${i.w}" height="${i.h}" rx="8" fill="${f}" stroke="${col}" stroke-width="${sw}"${da}/>${textSvg(i, i.x + i.w / 2, i.y + i.h / 2, i.w - 16, i.size || 16, col)}</g>`;
        case 'ellipse': return `<g${hit}><ellipse cx="${i.x + i.w / 2}" cy="${i.y + i.h / 2}" rx="${i.w / 2}" ry="${i.h / 2}" fill="${f}" stroke="${col}" stroke-width="${sw}"${da}/>${textSvg(i, i.x + i.w / 2, i.y + i.h / 2, i.w * 0.72, i.size || 16, col)}</g>`;
        case 'diamond': return `<g${hit}><path d="M${i.x + i.w / 2} ${i.y} L${i.x + i.w} ${i.y + i.h / 2} L${i.x + i.w / 2} ${i.y + i.h} L${i.x} ${i.y + i.h / 2} Z" fill="${f}" stroke="${col}" stroke-width="${sw}" stroke-linejoin="round"${da}/>${textSvg(i, i.x + i.w / 2, i.y + i.h / 2, i.w * 0.55, i.size || 15, col)}</g>`;
        case 'sticky': return `<g${hit}><rect x="${i.x + 3}" y="${i.y + 4}" width="${i.w}" height="${i.h}" rx="3" fill="rgba(0,0,0,.10)"/><rect x="${i.x}" y="${i.y}" width="${i.w}" height="${i.h}" rx="3" fill="${STICKY[col] || '#fff3bf'}" stroke="rgba(0,0,0,.08)"/>${textSvg(i, i.x + i.w / 2, i.y + i.h / 2, i.w - 22, i.size || 15, '#1e1e1e')}</g>`;
        case 'frame': return `<g${hit}><rect x="${i.x}" y="${i.y}" width="${i.w}" height="${i.h}" rx="10" fill="${i.fill ? col + '0d' : 'none'}" stroke="${col}" stroke-width="${Math.max(1.2, sw * 0.7)}" stroke-dasharray="${i.dash === false ? '0' : '8 6'}" pointer-events="${exp ? 'none' : 'stroke'}"/><text x="${i.x + 4}" y="${i.y - 9}" font-family='${FONT}' font-size="${i.size || 15}" font-weight="600" fill="${col}">${esc(i.text || L('Frame'))}</text>${exp ? '' : `<rect x="${i.x}" y="${i.y - 26}" width="${Math.max(80, measure(i.text || L('Frame'), i.size || 15, 600) + 12)}" height="24" fill="transparent"/>`}</g>`;
        case 'text': return `<g${hit}>${exp ? '' : `<rect x="${i.x}" y="${i.y}" width="${i.w}" height="${i.h}" fill="transparent"/>`}${textSvg(i, i.x, i.y + i.h / 2, 4000, i.size || 20, col, true)}</g>`;
        case 'pen': return `<g${hit}><path d="${smoothPath(i.points)}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"${da}/>${exp ? '' : `<path d="${smoothPath(i.points)}" fill="none" stroke="transparent" stroke-width="${sw + 12}"/>`}</g>`;
        case 'arrow': case 'line': {
          const [a, c] = ends(i);
          const lab = i.text ? (() => { const mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2, sz = i.size || 14, lines = wrap(i.text, 220, sz), w = Math.max(...lines.map(l => measure(l, sz))) + 12, h = lines.length * sz * 1.3 + 6; return `<rect x="${r2(mx - w / 2)}" y="${r2(my - h / 2)}" width="${r2(w)}" height="${r2(h)}" rx="4" fill="#ffffff" opacity=".92"/>${textSvg(i, mx, my, 220, sz, col)}`; })() : '';
          return `<g${hit}><path d="M${r2(a[0])} ${r2(a[1])} L${r2(c[0])} ${r2(c[1])}" stroke="${col}" stroke-width="${sw}" stroke-linecap="round"${da}/>${i.type === 'arrow' ? arrowHead(a, c, sw, col) + (i.both ? arrowHead(c, a, sw, col) : '') : ''}${exp ? '' : `<path d="M${r2(a[0])} ${r2(a[1])} L${r2(c[0])} ${r2(c[1])}" stroke="transparent" stroke-width="${sw + 14}"/>`}${lab}</g>`;
        }
        default: return '';
      }
    }
    function render() {
      // frames under everything else, then the order of drawing
      const order = b.items.filter(i => i.type === 'frame').concat(b.items.filter(i => i.type !== 'frame'));
      itemsG.innerHTML = order.map(i => itemSvg(i)).join('');
      drawOverlay();
      $('.wb-hint').textContent = b.items.length ? '' : L('Pick a tool above: boxes, arrows that connect boxes, sticky notes, text or the pen. Double-click a shape, or select it and type, to write into it. The AI agents understand the drawing.');
      root.querySelectorAll('[data-act="undo"]').forEach(x => { x.disabled = !undo.length; });
      root.querySelectorAll('[data-act="redo"]').forEach(x => { x.disabled = !redo.length; });
      root.querySelectorAll('[data-act="delete"]').forEach(x => { x.disabled = !sel.size; });
    }
    function drawOverlay() {
      const z = view.z, h = 8 / z, sw = 1.2 / z;
      let s = '';
      const list = [...sel].map(byId).filter(Boolean);
      list.forEach(i => {
        if (LINKS.includes(i.type)) {
          const [a, c] = ends(i);
          s += [a, c].map((p, k) => `<circle class="wb-hnd" data-end="${k}" data-hid="${i.id}" cx="${r2(p[0])}" cy="${r2(p[1])}" r="${6 / z}" fill="#fff" stroke="#1971c2" stroke-width="${sw * 1.4}"/>`).join('');
          return;
        }
        const bb = box(i); if (!bb) return;
        const y0 = i.type === 'frame' ? bb.y - 26 : bb.y, hh = i.type === 'frame' ? bb.h + 26 : bb.h;
        s += `<rect x="${bb.x - 4 / z}" y="${y0 - 4 / z}" width="${bb.w + 8 / z}" height="${hh + 8 / z}" fill="none" stroke="#1971c2" stroke-width="${sw}" stroke-dasharray="${4 / z} ${3 / z}" pointer-events="none"/>`;
        if (list.length === 1 && SHAPES.includes(i.type)) {
          [[0, 0], [1, 0], [0, 1], [1, 1]].forEach(([u, v]) => { s += `<rect class="wb-hnd" data-corner="${u}${v}" data-hid="${i.id}" x="${bb.x + u * bb.w - h / 2}" y="${bb.y + v * bb.h - h / 2}" width="${h}" height="${h}" fill="#fff" stroke="#1971c2" stroke-width="${sw * 1.4}"/>`; });
        }
      });
      if (drag && drag.kind === 'marquee') { const r = rectOf(drag.a, drag.b); s += `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="rgba(25,113,194,.08)" stroke="#1971c2" stroke-width="${sw}" pointer-events="none"/>`; }
      if (drag && (drag.kind === 'link' || drag.kind === 'end') && drag.snap) { const t = drag.snap; s += `<rect x="${t.x - 5 / z}" y="${t.y - 5 / z}" width="${t.w + 10 / z}" height="${t.h + 10 / z}" rx="10" fill="none" stroke="#2f9e44" stroke-width="${2 / z}" pointer-events="none"/>`; }
      over.innerHTML = s;
    }
    const rectOf = (a, c) => ({ x: Math.min(a[0], c[0]), y: Math.min(a[1], c[1]), w: Math.abs(a[0] - c[0]), h: Math.abs(a[1] - c[1]) });

    // ------------------------------------------------ toolbar
    function setTool(t) {
      if (editing) commitEdit();
      tool = t;
      root.querySelectorAll('.wb-tool').forEach(x => x.classList.toggle('on', x.dataset.tool === t));
      canvas.dataset.tool = t;
      if (t !== 'select') { sel.clear(); render(); }
    }
    function syncStyleButtons() {
      root.querySelectorAll('.wb-color').forEach(x => x.classList.toggle('on', x.dataset.color === color));
      root.querySelectorAll('.wb-w').forEach(x => x.classList.toggle('on', +x.dataset.w === width));
      root.querySelector('[data-opt="fill"]').classList.toggle('on', fill);
      root.querySelector('[data-opt="dash"]').classList.toggle('on', dash);
      root.querySelector('[data-opt="both"]').classList.toggle('on', both);
    }
    // a style button changes the selected items too
    function styleSel(fn) { const list = [...sel].map(byId).filter(Boolean); if (!list.length) return; commit(); list.forEach(fn); changed(); }
    root.querySelector('.wb-bar').addEventListener('click', ev => {
      const t = ev.target.closest('[data-tool]'); if (t) { setTool(t.dataset.tool); root.focus(); return; }
      const c = ev.target.closest('[data-color]'); if (c) { color = c.dataset.color; syncStyleButtons(); styleSel(i => { i.color = color; }); return; }
      const w = ev.target.closest('[data-w]'); if (w) { width = +w.dataset.w; syncStyleButtons(); styleSel(i => { i.width = width; }); return; }
      const o = ev.target.closest('[data-opt]');
      if (o) {
        const k = o.dataset.opt;
        if (k === 'fill') { fill = !fill; styleSel(i => { if (['rect', 'ellipse', 'diamond', 'frame'].includes(i.type)) i.fill = fill; }); }
        if (k === 'dash') { dash = !dash; styleSel(i => { if (i.type !== 'sticky' && i.type !== 'text') i.dash = dash; }); }
        if (k === 'both') { both = !both; styleSel(i => { if (i.type === 'arrow') i.both = both; }); }
        syncStyleButtons(); return;
      }
      const a = ev.target.closest('[data-act]'); if (!a) return;
      ({ undo: doUndo, redo: doRedo, delete: del, zoomin: () => zoomAt(1.2), zoomout: () => zoomAt(1 / 1.2), zoom100: () => zoomAt(1 / view.z), fit, png: exportPng, ask: () => opts.ask && opts.ask() })[a.dataset.act]();
    });

    // ------------------------------------------------ pointer
    svg.addEventListener('pointerdown', ev => {
      root.focus({ preventScroll: true });
      if (editing) { commitEdit(); if (tool !== 'select') return; }
      const p = toWorld(ev.clientX, ev.clientY);
      svg.setPointerCapture(ev.pointerId);
      if (ev.button === 1 || tool === 'hand' || spaceDown) { drag = { kind: 'pan', sx: ev.clientX, sy: ev.clientY, vx: view.x, vy: view.y }; canvas.classList.add('panning'); return; }
      if (ev.button !== 0) return;
      const hnd = ev.target.closest('.wb-hnd');
      if (hnd && tool === 'select') {
        const it = byId(hnd.dataset.hid); commit();
        if (hnd.dataset.corner) drag = { kind: 'resize', it, corner: hnd.dataset.corner, orig: { x: it.x, y: it.y, w: it.w, h: it.h } };
        else drag = { kind: 'end', it, end: +hnd.dataset.end };
        return;
      }
      if (tool === 'select') {
        const it = ev.target.closest('[data-id]') ? byId(ev.target.closest('[data-id]').dataset.id) : hitAny(p);
        // double-click: detected here, because the shapes are drawn anew after each click and the browser's dblclick gets lost
        const now = Date.now(), last = lastDown; lastDown = { t: now, x: ev.clientX, y: ev.clientY, id: it ? it.id : null };
        if (last && now - last.t < 450 && Math.hypot(ev.clientX - last.x, ev.clientY - last.y) < 8) {
          lastDown = null;
          try { svg.releasePointerCapture(ev.pointerId); } catch (e) { /* not captured */ }
          // writing starts when the button is released: pressing it moves the focus, which would end the writing at once
          if (it && it.id === last.id && it.type !== 'pen') { sel = new Set([it.id]); render(); drag = { kind: 'dbl', it }; return; }
          if (!it && !last.id) { drag = { kind: 'dbl', p }; return; }
        }
        if (it) {
          if (ev.shiftKey) { if (sel.has(it.id)) sel.delete(it.id); else sel.add(it.id); render(); return; }
          if (!sel.has(it.id)) { sel = new Set([it.id]); render(); }
          // a frame takes what lies inside it along
          const ids = new Set(sel);
          [...sel].map(byId).filter(i => i && i.type === 'frame').forEach(f => b.items.forEach(i => { const bb = box(i); if (bb && i !== f && bb.x >= f.x && bb.y >= f.y && bb.x + bb.w <= f.x + f.w && bb.y + bb.h <= f.y + f.h) ids.add(i.id); }));
          drag = { kind: 'move', start: p, ids, snap: JSON.stringify(b.items), moved: false };
          return;
        }
        if (!ev.shiftKey) sel.clear();
        drag = { kind: 'marquee', a: p, b: p, base: new Set(sel) }; render(); return;
      }
      if (tool === 'eraser') { commit(); drag = { kind: 'erase', removed: 0 }; erase(p); return; }
      if (tool === 'pen') { commit(); const it = { id: uid(), type: 'pen', points: [[r2(p[0]), r2(p[1])]], color, width, dash }; b.items.push(it); drag = { kind: 'pen', it, path: null }; render(); return; }
      if (tool === 'arrow' || tool === 'line') {
        commit();
        const from = hitShape(p);
        const it = { id: uid(), type: tool, from: from ? { id: from.id } : null, to: null, points: [[r2(p[0]), r2(p[1])], [r2(p[0]), r2(p[1])]], color, width, dash, both: tool === 'arrow' && both };
        b.items.push(it); drag = { kind: 'link', it, start: p }; render(); return;
      }
      if (tool === 'text') { setTool('select'); commit(); const it = { id: uid(), type: 'text', x: r2(p[0]), y: r2(p[1] - 14), w: 40, h: 28, text: '', color, size: 20 }; b.items.push(it); sel = new Set([it.id]); render(); edit(it, true); return; }
      if (tool === 'sticky') { setTool('select'); commit(); const it = { id: uid(), type: 'sticky', x: r2(p[0] - 90), y: r2(p[1] - 70), w: 180, h: 140, text: '', color }; b.items.push(it); sel = new Set([it.id]); render(); edit(it, true); return; }
      if (['rect', 'ellipse', 'diamond', 'frame'].includes(tool)) {
        commit();
        const it = { id: uid(), type: tool, x: r2(p[0]), y: r2(p[1]), w: 1, h: 1, text: '', color, width, fill: tool === 'frame' ? false : fill, dash: tool === 'frame' ? true : dash };
        b.items.push(it); drag = { kind: 'create', it, a: p }; render();
      }
    });
    svg.addEventListener('pointermove', ev => {
      const p = toWorld(ev.clientX, ev.clientY);
      if (!drag) {
        if (tool === 'arrow' || tool === 'line') { const s = hitShape(p); const id = s ? s.id : null; if (id !== hover) { hover = id; render(); } }
        return;
      }
      switch (drag.kind) {
        case 'pan': view.x = drag.vx + ev.clientX - drag.sx; view.y = drag.vy + ev.clientY - drag.sy; applyView(); break;
        case 'move': {
          const dx = p[0] - drag.start[0], dy = p[1] - drag.start[1];
          if (!drag.moved && Math.hypot(dx, dy) * view.z < 3) return;
          if (!drag.moved) { undo.push(drag.snap); redo = []; drag.moved = true; }
          const orig = JSON.parse(drag.snap), oi = id => orig.find(i => i.id === id);
          drag.ids.forEach(id => {
            const it = byId(id), o = oi(id); if (!it || !o) return;
            if (SHAPES.includes(it.type)) { it.x = r2(o.x + dx); it.y = r2(o.y + dy); }
            else if (it.points) it.points = o.points.map(q => [r2(q[0] + dx), r2(q[1] + dy)]);
          });
          render(); break;
        }
        case 'marquee': {
          drag.b = p; const r = rectOf(drag.a, drag.b);
          sel = new Set(drag.base);
          b.items.forEach(i => { const bb = box(i); if (bb && bb.x >= r.x && bb.y >= r.y && bb.x + bb.w <= r.x + r.w && bb.y + bb.h <= r.y + r.h) sel.add(i.id); });
          render(); break;
        }
        case 'resize': {
          const o = drag.orig, it = drag.it, [u, v] = drag.corner.split('').map(Number);
          let x1 = u ? o.x : p[0], x2 = u ? p[0] : o.x + o.w, y1 = v ? o.y : p[1], y2 = v ? p[1] : o.y + o.h;
          if (ev.shiftKey) { const s = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1)); if (u) x2 = x1 + s; else x1 = x2 - s; if (v) y2 = y1 + s; else y1 = y2 - s; }
          it.x = r2(Math.min(x1, x2)); it.y = r2(Math.min(y1, y2)); it.w = r2(Math.max(20, Math.abs(x2 - x1))); it.h = r2(Math.max(20, Math.abs(y2 - y1)));
          render(); break;
        }
        case 'create': {
          const it = drag.it; let w = p[0] - drag.a[0], h = p[1] - drag.a[1];
          if (ev.shiftKey) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s; }
          it.x = r2(Math.min(drag.a[0], drag.a[0] + w)); it.y = r2(Math.min(drag.a[1], drag.a[1] + h)); it.w = r2(Math.abs(w)); it.h = r2(Math.abs(h));
          render(); break;
        }
        case 'pen': {
          const pts = drag.it.points, last = pts[pts.length - 1];
          if (Math.hypot(p[0] - last[0], p[1] - last[1]) * view.z < 1.5) return;
          pts.push([r2(p[0]), r2(p[1])]);
          const g = itemsG.querySelector(`[data-id="${drag.it.id}"] path`); if (g) g.setAttribute('d', smoothPath(pts)); else render();
          break;
        }
        case 'link': case 'end': {
          const it = drag.it, k = drag.kind === 'link' ? 1 : drag.end;
          const other = k === 1 ? it.from : it.to;
          const s = hitShape(p);
          const ok = s && (!other || other.id !== s.id);
          drag.snap = ok ? s : null;
          it.points[k] = [r2(p[0]), r2(p[1])];
          if (k === 1) it.to = null; else it.from = null;
          render(); break;
        }
        case 'erase': erase(p); break;
      }
    });
    function endDrag(ev) {
      if (!drag) return;
      const d = drag; drag = null; canvas.classList.remove('panning');
      try { svg.releasePointerCapture(ev.pointerId); } catch (e) { /* released */ }
      switch (d.kind) {
        case 'dbl': {
          commit();
          if (d.it) { edit(d.it); return; }
          const t = { id: uid(), type: 'text', x: r2(d.p[0]), y: r2(d.p[1] - 14), w: 40, h: 28, text: '', color, size: 20 };
          b.items.push(t); sel = new Set([t.id]); render(); edit(t, true); return;
        }
        case 'pan': b.view = Object.assign({}, view); return;
        case 'move': if (d.moved) changed(); else render(); return;
        case 'marquee': render(); return;
        case 'resize': changed(); return;
        case 'create': {
          const it = d.it;
          if (it.w * view.z < 8 && it.h * view.z < 8) { const sz = it.type === 'frame' ? [420, 280] : it.type === 'diamond' ? [150, 110] : [170, 90]; it.w = sz[0]; it.h = sz[1]; it.x = r2(d.a[0] - sz[0] / 2); it.y = r2(d.a[1] - sz[1] / 2); }
          sel = new Set([it.id]); setTool('select'); sel = new Set([it.id]); changed();
          if (it.type !== 'frame') edit(it, true);
          return;
        }
        case 'pen': {
          d.it.points = simplify(d.it.points, 1.2 / view.z);
          if (d.it.points.length < 2) d.it.points.push([d.it.points[0][0] + 0.5, d.it.points[0][1] + 0.5]);
          changed(); return;
        }
        case 'link': case 'end': {
          const it = d.it, k = d.kind === 'link' ? 1 : d.end;
          if (d.snap) { if (k === 1) it.to = { id: d.snap.id }; else it.from = { id: d.snap.id }; }
          const [a, c] = ends(it);
          if (Math.hypot(a[0] - c[0], a[1] - c[1]) * view.z < 6 && d.kind === 'link') { b.items.splice(b.items.indexOf(it), 1); undo.pop(); render(); return; }
          it.points = [[r2(a[0]), r2(a[1])], [r2(c[0]), r2(c[1])]];
          hover = null; sel = new Set([it.id]);
          if (d.kind === 'link') { setTool('select'); sel = new Set([it.id]); }
          changed(); return;
        }
        case 'erase': if (d.removed) changed(); else undo.pop(); return;
      }
    }
    svg.addEventListener('pointerup', endDrag);
    svg.addEventListener('pointercancel', endDrag);
    function erase(p) {
      const it = hitAny(p); if (!it) return;
      detach(new Set([it.id]));
      b.items.splice(b.items.indexOf(it), 1); sel.delete(it.id); drag.removed++; render();
    }
    // connectors of removed shapes keep their position as free ends
    function detach(ids) {
      b.items.forEach(i => {
        if (!LINKS.includes(i.type) || ids.has(i.id)) return;
        const [a, c] = ends(i);
        if (i.from && ids.has(i.from.id)) { i.from = null; i.points[0] = [r2(a[0]), r2(a[1])]; }
        if (i.to && ids.has(i.to.id)) { i.to = null; i.points[1] = [r2(c[0]), r2(c[1])]; }
      });
    }
    function del() {
      if (!sel.size) return;
      commit(); detach(sel);
      b.items = b.items.filter(i => !sel.has(i.id)); sel.clear(); changed();
    }
    svg.addEventListener('wheel', ev => {
      ev.preventDefault();
      if (ev.ctrlKey || !ev.shiftKey) zoomAt(Math.exp(-ev.deltaY * (ev.ctrlKey ? 0.01 : 0.0015)), ev.clientX, ev.clientY);
      else { view.x -= ev.deltaY; applyView(); }
    }, { passive: false });
    svg.addEventListener('dblclick', ev => {
      if (editing || tool !== 'select') return;
      const p = toWorld(ev.clientX, ev.clientY);
      const el = ev.target.closest('[data-id]'); const it = el ? byId(el.dataset.id) : hitAny(p);
      if (it && it.type !== 'pen') { commit(); sel = new Set([it.id]); render(); edit(it); return; }
      if (!it) { commit(); const t = { id: uid(), type: 'text', x: r2(p[0]), y: r2(p[1] - 14), w: 40, h: 28, text: '', color, size: 20 }; b.items.push(t); sel = new Set([t.id]); render(); edit(t, true); }
    });

    // ------------------------------------------------ writing into shapes
    function placeEditor() {
      const it = editing && editing.it; if (!it) return;
      const z = view.z, size = (it.size || (it.type === 'text' ? 20 : it.type === 'sticky' ? 15 : LINKS.includes(it.type) ? 14 : 16)) * z;
      let x, y, w, h;
      if (LINKS.includes(it.type)) { const [a, c] = ends(it); w = 240 * z; h = Math.max(32, size * 2.6); x = (a[0] + c[0]) / 2 * z + view.x - w / 2; y = (a[1] + c[1]) / 2 * z + view.y - h / 2; }
      else if (it.type === 'frame') { x = it.x * z + view.x; y = (it.y - 30) * z + view.y; w = Math.max(200, it.w * z * 0.6); h = 28 * z; }
      else if (it.type === 'text') { x = it.x * z + view.x - 4; y = it.y * z + view.y - 4; w = Math.max(220, (it.w + 40) * z); h = Math.max(it.h * z + 10, size * 1.6); }
      else { x = it.x * z + view.x; y = it.y * z + view.y; w = it.w * z; h = it.h * z; }
      Object.assign(ta.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px', fontSize: size + 'px', lineHeight: '1.3', color: it.type === 'sticky' ? '#1e1e1e' : (it.color || '#1e1e1e'), textAlign: it.type === 'text' || it.type === 'frame' ? 'left' : 'center', paddingTop: ['rect', 'ellipse', 'diamond', 'sticky'].includes(it.type) ? Math.max(4, h / 2 - size * 0.8) + 'px' : '4px', fontWeight: it.type === 'frame' ? '600' : '400' });
    }
    // typed: the first character when writing started by typing on a selected shape (added at the end of the text)
    function edit(it, fresh, typed) {
      editing = { it, fresh, before: it.text || '' };
      ta.value = (it.text || '') + (typed || ''); ta.classList.remove('hidden');
      placeEditor();
      // hide the drawn text while writing
      const g = itemsG.querySelector(`[data-id="${it.id}"] text`); if (g) g.style.visibility = 'hidden';
      ta.focus({ preventScroll: true });
      if (typed) ta.setSelectionRange(ta.value.length, ta.value.length); else ta.select();
      // the pointer events of the click that started writing must not take the focus back
      requestAnimationFrame(() => { if (editing && document.activeElement !== ta) ta.focus({ preventScroll: true }); });
    }
    function commitEdit(cancel) {
      if (!editing) return;
      const { it, before, fresh } = editing; editing = null;
      ta.classList.add('hidden');
      const v = cancel ? before : ta.value.replace(/\s+$/, '');
      it.text = v;
      if (it.type === 'text') {
        if (!v.trim()) { b.items.splice(b.items.indexOf(it), 1); sel.delete(it.id); if (fresh) undo.pop(); render(); return; }
        const lines = v.split('\n'), sz = it.size || 20;
        it.w = r2(Math.max(...lines.map(l => measure(l, sz))) + 4); it.h = r2(lines.length * sz * 1.3);
      }
      if (v === before && !fresh) { undo.pop(); render(); return; }
      changed();
      root.focus({ preventScroll: true });
    }
    ta.addEventListener('keydown', ev => {
      ev.stopPropagation();
      if (ev.key === 'Escape') { ev.preventDefault(); commitEdit(); root.focus({ preventScroll: true }); }
      else if (ev.key === 'Enter' && (ev.ctrlKey || (!ev.shiftKey && editing && LINKS.includes(editing.it.type)) || (!ev.shiftKey && editing && editing.it.type === 'frame'))) { ev.preventDefault(); commitEdit(); }
    });
    ta.addEventListener('input', () => { if (editing && editing.it.type === 'text') { const sz = editing.it.size || 20; ta.style.width = Math.max(220, (Math.max(...ta.value.split('\n').map(l => measure(l, sz))) + 60) * view.z) + 'px'; } });
    ta.addEventListener('blur', () => { if (editing) commitEdit(); });

    // ------------------------------------------------ keyboard
    root.addEventListener('keydown', ev => {
      if (ev.target === ta) return;
      const k = ev.key.toLowerCase(), ctrl = ev.ctrlKey || ev.metaKey;
      if (ev.key === ' ' && !spaceDown) { spaceDown = true; canvas.classList.add('space'); ev.preventDefault(); return; }
      if (ctrl && k === 'z') { ev.preventDefault(); if (ev.shiftKey) doRedo(); else doUndo(); return; }
      if (ctrl && k === 'y') { ev.preventDefault(); doRedo(); return; }
      if (ctrl && k === 'a') { ev.preventDefault(); setTool('select'); sel = new Set(b.items.map(i => i.id)); render(); return; }
      if (ctrl && k === 'd') { ev.preventDefault(); duplicate(); return; }
      if (ctrl && k === 'c') { clip = JSON.stringify([...sel].map(byId).filter(Boolean)); return; }
      if (ctrl && k === 'x') { clip = JSON.stringify([...sel].map(byId).filter(Boolean)); del(); return; }
      if (ctrl && k === 'v') { if (clip) { ev.preventDefault(); paste(JSON.parse(clip)); } return; }
      if (ev.key === 'Delete' || ev.key === 'Backspace') { ev.preventDefault(); del(); return; }
      if (ev.key === 'Escape') { if (sel.size || tool !== 'select') { ev.preventDefault(); sel.clear(); setTool('select'); render(); } return; }
      if (ev.key === 'Enter' && sel.size === 1) { const it = byId([...sel][0]); if (it && it.type !== 'pen') { ev.preventDefault(); commit(); edit(it); } return; }
      if (sel.size === 1 && ev.key.length === 1 && !ctrl && !ev.altKey && ev.key !== ' ') {
        const it = byId([...sel][0]);
        if (it && it.type !== 'pen') { ev.preventDefault(); commit(); edit(it, false, ev.key); return; }
      }
      if (ev.key === '!' || (ev.shiftKey && ev.code === 'Digit1')) { ev.preventDefault(); fit(); return; }
      if (ev.key.startsWith('Arrow') && sel.size) {
        ev.preventDefault(); const s = ev.shiftKey ? 20 : 2, d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[ev.key];
        commit(); [...sel].map(byId).forEach(i => { if (SHAPES.includes(i.type)) { i.x += d[0]; i.y += d[1]; } else if (i.points) i.points = i.points.map(q => [q[0] + d[0], q[1] + d[1]]); }); changed(); return;
      }
      if (ctrl || ev.altKey) return;
      if (k === '+' || k === '=') { zoomAt(1.2); return; }
      if (k === '-') { zoomAt(1 / 1.2); return; }
      if (k === '0') { zoomAt(1 / view.z); return; }
      const t = TOOLS.find(x => x[1].toLowerCase() === k);
      if (t) { ev.preventDefault(); setTool(t[0]); }
    });
    root.addEventListener('keyup', ev => { if (ev.key === ' ') { spaceDown = false; canvas.classList.remove('space'); } });
    root.addEventListener('blur', () => { spaceDown = false; canvas.classList.remove('space'); });
    function duplicate() { const list = [...sel].map(byId).filter(Boolean); if (list.length) paste(list); }
    function paste(list) {
      commit();
      const map = {}; list.forEach(i => { map[i.id] = uid(); });
      const copies = list.map(i => {
        const c = clone(i); c.id = map[i.id];
        if (SHAPES.includes(c.type)) { c.x += 24; c.y += 24; }
        if (c.points) c.points = c.points.map(q => [q[0] + 24, q[1] + 24]);
        if (c.from) c.from = map[c.from.id] ? { id: map[c.from.id] } : c.from;
        if (c.to) c.to = map[c.to.id] ? { id: map[c.to.id] } : c.to;
        return c;
      });
      b.items.push(...copies); sel = new Set(copies.map(c => c.id)); changed();
    }

    // ------------------------------------------------ export and saving
    function exportSvg() {
      const bb = bounds(b.items) || { x: 0, y: 0, w: 400, h: 300 }, m = 40;
      const order = b.items.filter(i => i.type === 'frame').concat(b.items.filter(i => i.type !== 'frame'));
      const W = Math.ceil(bb.w + 2 * m), H = Math.ceil(bb.h + 2 * m);
      return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${Math.floor(bb.x - m)} ${Math.floor(bb.y - m)} ${W} ${H}"><title>${esc(b.name || '')}</title><rect x="${Math.floor(bb.x - m)}" y="${Math.floor(bb.y - m)}" width="${W}" height="${H}" fill="#ffffff"/>${order.map(i => itemSvg(i, true)).join('')}</svg>`;
    }
    function toPng(svgText) {
      return new Promise(resolve => {
        const img = new Image();
        img.onload = () => {
          const s = Math.min(2, 4096 / Math.max(img.width, img.height, 1));
          const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * s)); c.height = Math.max(1, Math.round(img.height * s));
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          try { resolve(c.toDataURL('image/png').split(',')[1]); } catch (e) { resolve(null); }
        };
        img.onerror = () => resolve(null);
        img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
      });
    }
    async function exportPng() {
      const png = await toPng(exportSvg()); if (!png) return;
      if (window.host && window.host.saveFile) window.host.saveFile('data:image/png;base64,' + png, (b.name || 'whiteboard') + '.png', [{ name: 'PNG', extensions: ['png'] }]);
    }
    function json() { b.view = Object.assign({}, view); return JSON.stringify({ type: 'breachlab-whiteboard', version: 1, name: b.name, items: b.items, view: b.view }, null, 1); }
    async function flush() {
      clearTimeout(saveT);
      if (editing) commitEdit();
      if (saving) await saving;
      if (!dirty) return true;
      if (!opts.save) return true;
      saving = (async () => {
        stateText(L('Saving…'));
        try {
          const svgText = exportSvg();
          const ok = await opts.save(json(), svgText, await toPng(svgText));
          if (ok !== false) setDirty(false);
          return ok !== false;
        } catch (e) { stateText(L('Not saved: {msg}', { msg: e.message })); return false; }
        finally { saving = null; stateText(); }
      })();
      return saving;
    }
    function load(data) {
      const n = normalize(data);
      b.items = n.items; b.name = n.name; sel.clear(); undo = []; redo = [];
      if (n.view) view = Object.assign({ x: 0, y: 0, z: 1 }, n.view);
      render(); applyView(); setDirty(false);
    }

    // ------------------------------------------------ start
    setTool('select'); syncStyleButtons(); render();
    requestAnimationFrame(() => { if (b.items.length && !(data && data.view && data.view.z)) fit(); else { if (!b.items.length) { const r = svg.getBoundingClientRect(); view.x = r.width / 2 - 300; view.y = r.height / 2 - 200; } applyView(); } });
    stateText();
    const ro = new ResizeObserver(() => applyView()); ro.observe(canvas);
    return {
      load, flush, json, exportSvg, exportPng,
      focus: () => root.focus({ preventScroll: true }),
      resize: () => applyView(),
      destroy: () => { clearTimeout(saveT); ro.disconnect(); root.innerHTML = ''; },
      items: () => b.items, select: ids => { sel = new Set(ids); render(); }, isDirty: () => dirty,
      // for tests and the agent: add items programmatically
      add: items => { commit(); items.forEach(i => b.items.push(Object.assign({ id: uid() }, i))); changed(); }
    };
  }
  function normalize(data) {
    const d = data && typeof data === 'object' ? data : {};
    const items = (Array.isArray(d.items) ? d.items : []).filter(i => i && typeof i === 'object' && i.type).map(i => {
      const o = Object.assign({}, i);
      if (!o.id) o.id = uid();
      if (SHAPES.includes(o.type)) { ['x', 'y', 'w', 'h'].forEach(k => { o[k] = Number(o[k]) || 0; }); o.w = Math.max(4, o.w); o.h = Math.max(4, o.h); }
      if (o.type === 'pen' && !(Array.isArray(o.points) && o.points.length)) return null;
      if (LINKS.includes(o.type) && !(Array.isArray(o.points) && o.points.length === 2)) o.points = [[0, 0], [100, 0]];
      return o;
    }).filter(Boolean);
    return { name: String(d.name || ''), items, view: d.view && Number(d.view.z) ? { x: Number(d.view.x) || 0, y: Number(d.view.y) || 0, z: Number(d.view.z) } : null };
  }

  SB.whiteboard = { create, normalize, COLORS };
})();
