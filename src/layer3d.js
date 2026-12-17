// 3D view of all layers: the ArchiMate / C4 layers and the Azure map as stacked planes, with the
// relationships inside each layer, the cross-layer links between them and the network on the map.
// Canvas 2D with a small perspective camera (no 3D engine needed); orbit, zoom, pan, pick.
// Simulations: a request starts in the visible layer, goes down to Azure and comes back up;
// a breach runs along an attack path on the Azure map and its damage rises through the layers.
'use strict';

(function (root) {
  const N = root.SB.notation;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const T = (s, v) => (root.SB.i18n ? root.SB.i18n.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m)));
  const W = 1300, D = 820;   // plane size in world units
  // line styles of the 3D view; the legend draws the same ones
  const LINE = {
    rel: { col: '#7f8696', a: 0.5, dash: [] },
    link: { col: '#9aa3b2', a: 0.35, dash: [5, 5] },
    net: { col: '#5b7bb6', a: 0.5, dash: [] },
    aux: { col: '#55575d', a: 0.5, dash: [2, 5] }
  };
  const COL = { rel: '#7fa3e6', down: '#2ad8ca', up: '#3ddc84', net: '#5cc8f2', blocked: '#ff3b30', attack: '#ff3b30', impact: '#ff8a3d' };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };

  class Layer3D {
    // o: model(), notation(), startLayer(), findings() -> [{ title, severity, path }], onOpen(level, id), onInspect(id), onClose(), toast(msg)
    constructor(host, o) {
      this.host = host; this.o = o;
      this.cam = { yaw: -0.55, pitch: 0.42, dist: 2600, target: [0, 0, 0] };
      this.gap = 300; this.labels = true; this.spin = false; this.speed = 1;
      this.sel = null; this.chainSet = null; this.sim = null; this.hover = null; this.hoverHop = null; this.active = false; this.raf = 0;
      try { this.legendFolded = localStorage.getItem('sb.l3legend') === '0'; } catch (e) { this.legendFolded = false; }
      host.classList.add('l3-host');
      host.innerHTML = `<div class="l3-bar"><span class="lx-title">${esc(T('3D: all layers'))}</span><span class="lx-badge l3-nt"></span><span class="spacer"></span>
          <select data-l3="start" title="Where the request starts (or click an element in the 3D view)"></select>
          <button data-l3="request" class="primary" title="A request starts in the visible layer (or at the selected element), runs down to the Azure map and the answer comes back up">▶ ${esc(T('Request flow'))}</button>
          <select data-l3="finding" title="Attack path for the breach simulation (from the security findings). Or click a resource on the Azure plane: Breach then simulates its compromise."></select>
          <button data-l3="breach" class="danger" title="An attacker runs along the attack path on the Azure map; the damage rises through the layers above">☠ ${esc(T('Breach'))}</button>
          <button data-l3="stop" title="Stop the simulation (Esc)">■</button>
          <select data-l3="speed" title="Speed"><option value="0.5">0.5×</option><option value="1" selected>1×</option><option value="2">2×</option></select>
          <span class="l3-sep"></span>
          <button data-l3="labels" class="on" title="Labels on / off">Aa</button>
          <button data-l3="spin" title="Rotate automatically">⟳</button>
          <input data-l3="gap" type="range" min="140" max="520" value="300" title="Distance between the layers">
          <button data-l3="reset" title="Back to the start: camera, selection and simulation">${esc(T('Reset view'))}</button>
          ${o.onClose ? '<button data-l3="close" class="icon" title="Back to the layer (Esc)">✕</button>' : ''}</div>
        <canvas class="l3-canvas"></canvas>
        <div class="l3-legend"></div><div class="l3-log hidden"></div><div class="l3-tip hidden"></div>
        <div class="l3-help">${esc(T('Drag: rotate · right-drag or Shift+drag: pan · wheel: zoom · click: chain through all layers · right-click: properties · double-click: open in 2D'))}</div>`;
      this.cv = host.querySelector('canvas'); this.ctx = this.cv.getContext('2d');
      host.querySelector('.l3-bar').addEventListener('click', ev => this.onBar(ev));
      this.bindLog();
      host.querySelector('[data-l3="speed"]').onchange = ev => { this.speed = Number(ev.target.value) || 1; };
      host.querySelector('[data-l3="gap"]').oninput = ev => { this.gap = Number(ev.target.value); this.build(); this.kick(); };
      this.bindPointer();
      new ResizeObserver(() => this.kick()).observe(host);
    }
    toast(m) { if (this.o.toast) this.o.toast(m); }
    // back to the starting position: camera, no selection, no simulation traces
    reset() {
      this.sim = null; this.sel = null; this.chainSet = null; this.hover = null; this.hoverHop = null;
      const log = this.host.querySelector('.l3-log'); log.innerHTML = ''; log.classList.add('hidden');
      this.tip(null); this.fitCam(); this.kick();
    }
    setActive(on) { this.active = on; if (on) { this.refresh(); this.kick(); } else { cancelAnimationFrame(this.raf); this.raf = 0; } }
    onBar(ev) {
      const b = ev.target.closest('[data-l3]'); if (!b || b.tagName === 'SELECT' || b.tagName === 'INPUT') return;
      const a = b.dataset.l3;
      if (a === 'request') this.runRequest();
      else if (a === 'breach') this.runBreach();
      else if (a === 'stop') this.stop();
      else if (a === 'labels') { this.labels = !this.labels; b.classList.toggle('on', this.labels); this.kick(); }
      else if (a === 'spin') { this.spin = !this.spin; b.classList.toggle('on', this.spin); this.kick(); }
      else if (a === 'reset') this.reset();
      else if (a === 'close' && this.o.onClose) this.o.onClose();
    }

    // ---------------------------------------------------------------- scene
    refresh() {
      const nt = this.o.notation();
      this.host.querySelector('.l3-nt').textContent = (N.NOTATIONS[nt] || {}).short || '';
      const fs = (this.o.findings && this.o.findings()) || [];
      const sel = this.host.querySelector('[data-l3="finding"]');
      const keep = sel.value;
      sel.innerHTML = fs.length ? fs.map((f, i) => `<option value="${i}">${esc((f.severity || '').toUpperCase() + ' · ' + (f.title.length > 60 ? f.title.slice(0, 59) + '…' : f.title))}</option>`).join('') : `<option value="">${esc(T('No attack path on the map'))}</option>`;
      if (keep && Number(keep) < fs.length) sel.value = keep;
      this.findingsList = fs;
      // where a request can start: the elements of the visible layer, best first
      const m = this.o.model(), sl = this.o.startLayer && this.o.startLayer();
      const layer = N.LAYERS[sl] ? sl : ((N.NOTATIONS[nt] || {}).layers || [])[0];
      const starts = layer ? N.requestStarts(m, nt, layer) : [];
      const ss = this.host.querySelector('[data-l3="start"]'), keepS = ss.value;
      ss.innerHTML = starts.length ? starts.map(id => `<option value="${esc(id)}">${esc(T('Start: {name}', { name: (N.elById(m, id) || {}).name || id }))}</option>`).join('') : `<option value="">${esc(T('Start: automatic'))}</option>`;
      if (keepS && starts.includes(keepS)) ss.value = keepS;
      const had = !!this.planes;
      this.build();
      if (!had) this.fitCam();
      this.kick();
    }
    build() {
      const m = this.o.model(), nt = this.o.notation();
      const names = (N.NOTATIONS[nt] || N.NOTATIONS.none).layers.concat(['logical']);
      const C = root.Catalog;
      this.planes = names.map((l, i) => ({ id: l, i, y: (names.length - 1 - i) * this.gap - (names.length - 1) * this.gap / 2, name: l === 'logical' ? (N.LOGICAL[nt] || { name: 'Azure map' }).name : N.LAYERS[l].name, color: l === 'logical' ? '#7fa3e6' : N.LAYERS[l].color }));
      const byLayer = {};
      this.planes.forEach(p => { byLayer[p.id] = p; });
      this.nodes = {};
      // each layer is fitted onto its plane, keeping its own 2D layout
      this.planes.forEach(p => {
        const pts = p.id === 'logical' ? (m.nodes || []).map(n => ({ id: n.id, x: n.x, y: n.y, label: n.label, color: (C && C.CATEGORIES[(C.COMP_BY_KIND[n.kind] || { cat: 'custom' }).cat] || { color: '#64748b' }).color, az: true }))
          : N.elementsOf(m, p.id).map(e => ({ id: e.id, x: e.x, y: e.y, label: e.name || N.TYPES[e.type].label, color: N.TYPES[e.type].color, type: e.type }));
        if (!pts.length) return;
        const xs = pts.map(q => q.x), ys = pts.map(q => q.y);
        const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
        const k = Math.min((W * 0.86) / ((maxx - minx) || 1), (D * 0.82) / ((maxy - miny) || 1), 1.6);
        const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
        pts.forEach(q => { this.nodes[q.id] = Object.assign(q, { layer: p.id, p: [(q.x - cx) * k, p.y, (q.y - cy) * k] }); });
      });
      const lx = N.lxOf(m);
      this.segs = [];
      lx.edges.forEach(e => { if (this.nodes[e.from] && this.nodes[e.to]) this.segs.push({ a: e.from, b: e.to, kind: 'rel' }); });
      lx.links.forEach(k => { if (this.nodes[k.from] && this.nodes[k.to]) this.segs.push({ a: k.from, b: k.to, kind: 'link' }); });
      const TRAFFIC = ['traffic', 'private link', 'peering'];
      (m.edges || []).forEach(e => { if (this.nodes[e.from] && this.nodes[e.to]) this.segs.push({ a: e.from, b: e.to, kind: TRAFFIC.includes(e.kind || 'traffic') ? 'net' : 'aux' }); });
      this.renderLegend();
    }
    renderLegend() {
      const start = this.o.startLayer && this.o.startLayer();
      const sample = (col, a, dash, w) => `<svg width="34" height="10" aria-hidden="true"><line x1="1" y1="5" x2="33" y2="5" stroke="${rgba(col, Math.max(a, 0.75))}" stroke-width="${w || 1.6}" ${dash && dash.length ? `stroke-dasharray="${dash.join(' ')}"` : ''}/></svg>`;
      const count = k => this.segs.filter(x => x.kind === k).length;
      const lines = [
        ['rel', T('Relationship inside a layer'), T('uses, calls, flow, serves … between elements of the same layer')],
        ['link', T('Link between layers'), T('realizes, runs on, is deployed on: an element and what it is built from one layer below')],
        ['net', T('Network on the Azure map'), T('traffic, private link, peering: the path a request can take')],
        ['aux', T('Other map connection'), T('identity, logs, sync and your own line types: no request path')]
      ].map(([k, name, tip]) => `<div class="l3-line" title="${esc(tip)}">${sample(LINE[k].col, LINE[k].a, LINE[k].dash)}<span>${esc(name)}</span><span class="muted">${count(k)}</span></div>`).join('');
      const sim = [['down', T('request down')], ['rel', T('call in a layer')], ['net', T('network hop')], ['up', T('answer up')], ['attack', T('attack / blocked')], ['impact', T('impact')]]
        .map(([k, name]) => `<span>${sample(COL[k], 1, [], 2.6)}${esc(name)}</span>`).join('');
      const el = this.host.querySelector('.l3-legend');
      el.classList.toggle('folded', !!this.legendFolded);
      el.innerHTML = `<button class="l3-lhead" data-leg="fold" title="${esc(T('Show or hide the legend'))}">${esc(T('Legend'))}<span>${this.legendFolded ? '▸' : '▾'}</span></button>
        <div class="l3-lbody"><div class="l3-lsec">${esc(T('Layers'))}</div>` +
        this.planes.map(p => `<div class="${p.id === start ? 'on' : ''}"><span class="dot" style="background:${p.color}"></span>${esc(T(p.name))}<span class="muted">${Object.values(this.nodes).filter(n => n.layer === p.id).length}</span></div>`).join('') +
        `<div class="l3-lsec">${esc(T('Lines'))}</div>${lines}
        <div class="l3-lsec">${esc(T('Simulation'))}</div><div class="l3-keys">${sim}</div>
        <div class="l3-lnote">${esc(T('Click an element: its chain through all layers lights up in turquoise.'))}</div></div>`;
      el.querySelector('[data-leg="fold"]').onclick = () => { this.legendFolded = !this.legendFolded; try { localStorage.setItem('sb.l3legend', this.legendFolded ? '0' : '1'); } catch (e) { /* storage off */ } this.renderLegend(); };
    }
    fitCam() {
      const n = this.planes ? this.planes.length : 4;
      this.cam = { yaw: -0.55, pitch: 0.42, dist: Math.max(2300, 1500 + n * this.gap * 0.9), target: [0, 0, 0] };
    }

    // ---------------------------------------------------------------- camera
    basis() {
      const c = this.cam, cp = Math.cos(c.pitch);
      const eye = [c.target[0] + c.dist * Math.sin(c.yaw) * cp, c.target[1] + c.dist * Math.sin(c.pitch), c.target[2] + c.dist * Math.cos(c.yaw) * cp];
      const f = norm(sub(c.target, eye)), r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
      return { eye, f, r, u };
    }
    proj(p, B) {
      const d = sub(p, B.eye), z = dot(d, B.f);
      if (z < 20) return null;
      const s = this.F / z;
      return { x: this.cx + dot(d, B.r) * s, y: this.cy - dot(d, B.u) * s, z, s };
    }

    // ---------------------------------------------------------------- loop
    kick() { if (!this.active || this.raf) return; this.raf = requestAnimationFrame(t => { this.raf = 0; this.frame(t); }); }
    frame(t) {
      if (!this.active) return;
      const r = this.host.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
      const w = Math.max(10, Math.round(r.width)), h = Math.max(10, Math.round(r.height));
      if (this.cv.width !== w * dpr || this.cv.height !== h * dpr) { this.cv.width = w * dpr; this.cv.height = h * dpr; this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px'; }
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      this.cx = w / 2; this.cy = h / 2 + 20; this.F = h * 1.25;
      const dt = this.lastT ? Math.min(60, t - this.lastT) : 16; this.lastT = t;
      if (this.spin && !this.dragging) this.cam.yaw += dt * 0.00012;
      if (this.sim) this.advance(dt);
      this.draw(w, h);
      if (this.spin || this.sim || this.dragging) this.kick();
    }
    draw(w, h) {
      const g = this.ctx, B = this.basis();
      const cs = getComputedStyle(document.documentElement);
      const bg = cs.getPropertyValue('--bg').trim() || '#0b0b0c', fg = cs.getPropertyValue('--text').trim() || '#ecebe7', muted = cs.getPropertyValue('--mutedfg').trim() || '#8e9198';
      g.clearRect(0, 0, w, h);
      const start = this.o.startLayer && this.o.startLayer();
      // planes, far to near
      const pl = this.planes.map(p => { const hw = W / 2 + 60, hd = D / 2 + 50; const cs4 = [[-hw, p.y, -hd], [hw, p.y, -hd], [hw, p.y, hd], [-hw, p.y, hd]].map(q => this.proj(q, B)); const c = this.proj([0, p.y, 0], B); return { p, cs4, z: c ? c.z : 0 }; }).filter(x => x.cs4.every(Boolean)).sort((a, b) => b.z - a.z);
      pl.forEach(({ p, cs4 }) => {
        g.beginPath(); cs4.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y))); g.closePath();
        g.fillStyle = rgba(p.color, p.id === start ? 0.10 : 0.05); g.fill();
        g.lineWidth = p.id === start ? 2 : 1; g.strokeStyle = rgba(p.color, p.id === start ? 0.9 : 0.45); g.stroke();
        const lab = cs4.reduce((m, q) => (q.x < m.x ? q : m), cs4[0]);   // the left corner keeps the name clear of the other planes
        g.font = '600 13px ' + (cs.getPropertyValue('--sans') || 'sans-serif'); g.fillStyle = rgba(p.color, 0.95); g.textAlign = 'left';
        g.fillText(T(p.name), lab.x + 6, lab.y - 6);
      });
      const chainOn = this.chainSet && this.chainSet.size > 1;
      const lit = this.sim ? this.sim.lit : null;
      // lines
      const segs = this.segs.map(s => { const a = this.nodes[s.a], b = this.nodes[s.b]; const pa = this.proj(a.p, B), pb = this.proj(b.p, B); return pa && pb ? { s, pa, pb, z: (pa.z + pb.z) / 2 } : null; }).filter(Boolean).sort((a, b) => b.z - a.z);
      segs.forEach(({ s, pa, pb }) => {
        const inChain = chainOn && this.chainSet.has(s.a) && this.chainSet.has(s.b);
        const key = s.a + '>' + s.b, rkey = s.b + '>' + s.a;
        const hot = lit && (lit[key] || lit[rkey]);
        const ls = LINE[s.kind] || LINE.rel;
        let col = ls.col, a = ls.a, lw = 1;
        if (chainOn) { a = inChain ? 0.95 : 0.08; if (inChain) { col = s.kind === 'link' ? '#2ad8ca' : '#c9d4e8'; lw = 1.8; } }
        if (hot) { col = COL[hot] || col; a = 0.95; lw = 2.4; }
        g.strokeStyle = rgba(col, a); g.lineWidth = lw; g.setLineDash(ls.dash);
        g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y); g.stroke();
      });
      g.setLineDash([]);
      // the step under the mouse in the step list
      if (this.hoverHop) {
        this.hoverHop.forEach(h => {
          const a = this.nodes[h.a], b = this.nodes[h.b]; if (!a || !b) return;
          const pa = this.proj(a.p, B), pb = this.proj(b.p, B); if (!pa || !pb) return;
          g.strokeStyle = rgba('#ffd166', 0.95); g.lineWidth = 3.4; g.beginPath(); g.moveTo(pa.x, pa.y); g.lineTo(pb.x, pb.y); g.stroke();
        });
      }
      // nodes, far to near
      const ns = Object.values(this.nodes).map(n => ({ n, q: this.proj(n.p, B) })).filter(x => x.q).sort((a, b) => b.q.z - a.q.z);
      this.screen = ns;
      ns.forEach(({ n, q }) => {
        const size = Math.max(5, Math.min(30, q.s * (n.az ? 34 : 40)));
        let alpha = chainOn ? (this.chainSet.has(n.id) ? 1 : 0.18) : 1;
        const st = this.sim && this.sim.state[n.id];
        if (this.sim && !st && !chainOn) alpha = 0.55;
        g.globalAlpha = alpha;
        if (n.az) { g.beginPath(); g.arc(q.x, q.y, size / 2, 0, Math.PI * 2); g.fillStyle = n.color; g.fill(); }
        else {
          const hw = size * 0.75, hh = size * 0.45;
          g.beginPath(); g.roundRect ? g.roundRect(q.x - hw, q.y - hh, hw * 2, hh * 2, Math.max(2, size * 0.15)) : g.rect(q.x - hw, q.y - hh, hw * 2, hh * 2);
          g.fillStyle = rgba(n.color, 0.35); g.fill(); g.strokeStyle = n.color; g.lineWidth = 1.4; g.stroke();
        }
        if (st) { g.beginPath(); g.arc(q.x, q.y, size * 0.85, 0, Math.PI * 2); g.strokeStyle = COL[st] || '#2ad8ca'; g.lineWidth = 2.5; g.stroke(); }
        if (this.hoverHop && this.hoverHop.some(h => h.a === n.id || h.b === n.id)) { g.beginPath(); g.arc(q.x, q.y, size * 1.05, 0, Math.PI * 2); g.strokeStyle = '#ffd166'; g.lineWidth = 2.5; g.stroke(); }
        if (this.sel === n.id || this.hover === n.id) { g.beginPath(); g.arc(q.x, q.y, size * 0.95, 0, Math.PI * 2); g.strokeStyle = this.sel === n.id ? '#ffa94d' : fg; g.lineWidth = 2; g.stroke(); }
        if (this.labels || this.sel === n.id || this.hover === n.id || st) {
          const fsz = Math.max(0, Math.min(13, q.s * 15));
          if (fsz >= 8 || this.sel === n.id || this.hover === n.id) {
            g.font = `${Math.max(fsz, 10)}px ` + (cs.getPropertyValue('--sans') || 'sans-serif'); g.textAlign = 'center';
            const txt = n.label.length > 28 ? n.label.slice(0, 27) + '…' : n.label;
            g.lineWidth = 3; g.strokeStyle = bg; g.strokeText(txt, q.x, q.y + size * 0.6 + Math.max(fsz, 10));
            g.fillStyle = chainOn && !this.chainSet.has(n.id) ? muted : fg; g.fillText(txt, q.x, q.y + size * 0.6 + Math.max(fsz, 10));
          }
        }
        g.globalAlpha = 1;
      });
      // moving packets
      if (this.sim && this.sim.step) {
        const k = Math.min(1, this.sim.t / this.sim.dur);
        this.sim.step.forEach(hp => {
          const a = this.nodes[hp.a], b = this.nodes[hp.b]; if (!a || !b) return;
          const pa = this.proj(a.p, B), pb = this.proj(b.p, B); if (!pa || !pb) return;
          const col = COL[hp.type] || '#2ad8ca';
          g.strokeStyle = rgba(col, 0.9); g.lineWidth = 2.6; g.beginPath(); g.moveTo(pa.x, pa.y);
          if (hp.type === 'blocked') {
            const mx = pa.x + (pb.x - pa.x) * Math.min(k, 0.5), my = pa.y + (pb.y - pa.y) * Math.min(k, 0.5);
            g.lineTo(mx, my); g.stroke();
            if (k >= 0.5) { g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.moveTo(mx - 7, my - 7); g.lineTo(mx + 7, my + 7); g.moveTo(mx + 7, my - 7); g.lineTo(mx - 7, my + 7); g.stroke(); }
            return;
          }
          const x = pa.x + (pb.x - pa.x) * k, y = pa.y + (pb.y - pa.y) * k;
          g.lineTo(x, y); g.stroke();
          const grd = g.createRadialGradient(x, y, 0, x, y, 12); grd.addColorStop(0, rgba(col, 1)); grd.addColorStop(1, rgba(col, 0));
          g.fillStyle = grd; g.beginPath(); g.arc(x, y, 12, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, 2.6, 0, Math.PI * 2); g.fill();
        });
      }
      if (!Object.keys(this.nodes).length) {
        g.fillStyle = muted; g.font = '14px sans-serif'; g.textAlign = 'center';
        g.fillText(T('Nothing to show yet: add elements to the layers or open Templates › Layer demos.'), w / 2, h / 2);
      }
    }

    // ---------------------------------------------------------------- picking and pointer
    pick(x, y) {
      let best = null, bd = 16;
      (this.screen || []).forEach(({ n, q }) => { const d = Math.hypot(q.x - x, q.y - y); if (d < bd) { bd = d; best = n; } });
      return best;
    }
    select(id) {
      this.sel = id || null;
      this.chainSet = id ? N.chain(this.o.model(), id) : null;
      this.kick();
    }
    bindPointer() {
      const cv = this.cv; let drag = null;
      cv.addEventListener('contextmenu', ev => ev.preventDefault());
      cv.addEventListener('pointerdown', ev => {
        drag = { x: ev.clientX, y: ev.clientY, yaw: this.cam.yaw, pitch: this.cam.pitch, t: this.cam.target.slice(), pan: ev.button === 2 || ev.button === 1 || ev.shiftKey, moved: false };
        cv.setPointerCapture(ev.pointerId); this.dragging = true; this.kick();
      });
      cv.addEventListener('pointermove', ev => {
        const r = cv.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top;
        if (!drag) {
          const n = this.pick(x, y), id = n ? n.id : null;
          if (id !== this.hover) { this.hover = id; this.tip(n, x, y); this.kick(); }
          return;
        }
        const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true;
        if (drag.pan) {
          const B = this.basis(), k = this.cam.dist / this.F;
          this.cam.target = [drag.t[0] - (B.r[0] * dx - B.u[0] * dy) * k, drag.t[1] - (B.r[1] * dx - B.u[1] * dy) * k, drag.t[2] - (B.r[2] * dx - B.u[2] * dy) * k];
        } else {
          this.cam.yaw = drag.yaw - dx * 0.006;
          this.cam.pitch = Math.max(-0.2, Math.min(1.45, drag.pitch + dy * 0.005));
        }
        this.kick();
      });
      const up = ev => {
        if (!drag) return;
        const d = drag; drag = null; this.dragging = false;
        if (!d.moved && ev.button === 0) { const r = cv.getBoundingClientRect(); const n = this.pick(ev.clientX - r.left, ev.clientY - r.top); this.select(n ? n.id : null); }
        // right-click without dragging: the properties of the element (right-drag still pans)
        if (!d.moved && ev.button === 2) { const r = cv.getBoundingClientRect(); const n = this.pick(ev.clientX - r.left, ev.clientY - r.top); if (n) { this.select(n.id); if (this.o.onInspect) this.o.onInspect(n.id); } }
        this.kick();
      };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      cv.addEventListener('dblclick', ev => {
        const r = cv.getBoundingClientRect(); const n = this.pick(ev.clientX - r.left, ev.clientY - r.top);
        if (n && this.o.onOpen) this.o.onOpen(n.layer === 'logical' ? 'logical' : 'lx:' + n.layer, n.id);
      });
      cv.addEventListener('wheel', ev => {
        if (ev.ctrlKey) return;
        ev.preventDefault();
        this.cam.dist = Math.max(500, Math.min(9000, this.cam.dist * Math.pow(1.0015, ev.deltaY)));
        this.kick();
      }, { passive: false });
      cv.addEventListener('pointerleave', () => { this.hover = null; this.tip(null); this.kick(); });
    }
    tip(n, x, y) {
      const el = this.host.querySelector('.l3-tip');
      if (!n) { el.classList.add('hidden'); return; }
      const m = this.o.model();
      const kind = n.az ? ((N.azById(m, n.id) || {}).kind || '') : N.TYPES[n.type].label;
      const down = N.linksDown(m, n.id).length, up = N.linksUp(m, n.id).length;
      el.innerHTML = `<b>${esc(n.label)}</b><span>${esc(kind)} · ${esc(T(n.layer === 'logical' ? (N.LOGICAL[this.o.notation()] || {}).short || 'Azure' : N.LAYERS[n.layer].short))}</span><span class="muted">↑${up} ↓${down}</span>`;
      el.style.left = (x + 14) + 'px'; el.style.top = (y + 14) + 'px';
      el.classList.remove('hidden');
    }

    // ---------------------------------------------------------------- simulations
    runRequest() {
      const m = this.o.model(), nt = this.o.notation();
      const startId = this.sel && N.elById(m, this.sel) ? this.sel : (this.host.querySelector('[data-l3="start"]').value || null);
      const tr = N.requestTrace(m, nt, (this.o.startLayer && this.o.startLayer()) || null, startId);
      if (!tr.steps.length) { this.toast(T('Nothing to simulate: the layers need elements with relationships and links.')); return; }
      this.start('request', tr.steps, tr.start, T('Request starts at {names}.', { names: tr.start.map(id => (this.nodes[id] || {}).label || id).join(', ') }));
    }
    runBreach() {
      const m = this.o.model();
      const fs = this.findingsList || [];
      const i = Number(this.host.querySelector('[data-l3="finding"]').value);
      let f = fs[i] || fs[0];
      // a resource selected on the Azure plane: what if it is compromised? The attacker comes from the nearest entry point.
      if (this.sel && N.azById(m, this.sel)) {
        const adj = N.azureAdjacency(m), ENTRY = ['attacker', 'internet', 'frontdoor', 'appgw', 'users', 'router', 'mcpserver'];
        const entries = (m.nodes || []).filter(n => ENTRY.includes(n.kind)).sort((a, b) => ENTRY.indexOf(a.kind) - ENTRY.indexOf(b.kind));
        let path = null;
        for (const e of entries) { path = N.shortestNet(adj, e.id, this.sel); if (path) break; }
        f = { title: T('What if {name} is compromised?', { name: (N.azById(m, this.sel) || {}).label || this.sel }), path: path || [this.sel] };
      }
      if (!f) { this.toast(T('No attack path on the map: click a resource on the Azure plane to simulate its compromise, or run the security simulation first.')); return; }
      const tr = N.breachTrace(this.o.model(), this.o.notation(), f.path);
      if (!tr.steps.length) { this.toast(T('This attack path touches nothing in the layers.')); return; }
      const first = (f.path || []).find(id => this.nodes[id]);
      this.start('breach', tr.steps, first ? [first] : [], T('Breach: {title}', { title: f.title }));
    }
    start(kind, steps, start, intro) {
      this.select(null);
      const state = {}; start.forEach(id => { state[id] = kind === 'breach' ? 'attack' : 'down'; });
      this.sim = { kind, steps, i: -1, t: 0, dur: 1, step: null, state, lit: {}, blocked: 0, layers: new Set(start.map(id => (this.nodes[id] || {}).layer)) };
      this.renderLog(kind, steps, start, intro);
      this.nextStep(); this.kick();
    }
    stop() { if (!this.sim) return; this.sim = null; this.kick(); }
    nextStep() {
      const s = this.sim; s.i++;
      if (s.i >= s.steps.length) { this.finish(); return; }
      s.step = s.steps[s.i]; s.t = 0;
      const t0 = s.step[0].type;
      s.dur = (t0 === 'net' || t0 === 'attack' ? 700 : t0 === 'impact' ? 1000 : 850) / this.speed;
      this.markStep(s.i);
    }
    advance(dt) {
      const s = this.sim; s.t += dt;
      if (s.t < s.dur) return;
      s.step.forEach(h => {
        s.lit[h.a + '>' + h.b] = h.type;
        if (h.type === 'blocked') { s.blocked++; return; }
        s.state[h.b] = h.type === 'rel' ? (s.kind === 'breach' ? 'impact' : 'down') : h.type;
        if (h.type === 'attack' || h.type === 'impact') s.state[h.a] = s.state[h.a] || h.type;
        const n = this.nodes[h.b]; if (n) s.layers.add(n.layer);
      });
      this.nextStep();
    }
    finish() {
      const s = this.sim; if (!s) return;
      s.step = null;
      const reached = Object.keys(s.state).length;
      this.markStep(s.steps.length);
      if (s.kind === 'request') this.log(s.blocked ? T('Done: the request reached {l} layers, but the answer has no network path back ({n} hops).', { l: s.layers.size, n: s.steps.length }) : T('Done: request and answer through {l} layers ({n} hops).', { l: s.layers.size, n: s.steps.length }), s.blocked ? 'blocked' : 'up');
      else this.log(T('Done: {n} elements are affected, up to the {layer}.', { n: reached, layer: T(this.topHit()) }), 'impact');
      // keep the result on screen until the next run or Stop
      this.sim = Object.assign(s, { rows: s.steps, steps: [], i: 0, t: 0, dur: 1e12 });
      this.kick();
    }
    topHit() {
      const st = this.sim ? this.sim.state : {};
      const hit = this.planes.find(p => Object.keys(st).some(id => (this.nodes[id] || {}).layer === p.id));
      return hit ? hit.name : '';
    }
    // ---------------------------------------------------------------- step list
    layerShort(id) {
      const n = this.nodes[id]; if (!n) return '';
      return T(n.layer === 'logical' ? ((N.LOGICAL[this.o.notation()] || {}).short || 'Azure') : N.LAYERS[n.layer].short);
    }
    nodeName(id) {
      if (this.nodes[id]) return this.nodes[id].label;
      if (String(id).startsWith('ghost:')) return T(/internet/i.test(id) ? 'Internet' : 'Attacker');
      return id;
    }
    chip(id) {
      const n = this.nodes[id];
      if (!n) return `<span class="l3-chip ghost">${esc(this.nodeName(id))}</span>`;
      return `<button class="l3-chip" data-id="${esc(id)}" title="${esc(T('Click: show in 3D · double-click: open in 2D'))} · ${esc(this.layerShort(id))}"><span class="dot" style="background:${n.color}${n.az ? ';border-radius:50%' : ''}"></span><span class="l3-cn">${esc(n.label)}</span><span class="l3-go" data-open="${esc(id)}" title="${esc(T('Open in 2D'))}">↗</span></button>`;
    }
    describe(step) {
      const h = step[0], t = h.type;
      const TYPE = {
        rel: ['→', this.sim && this.sim.kind === 'breach' ? T('Spreads') : T('Call')],
        down: ['↓', T('Down')], up: ['↑', T('Answer up')], net: ['⇢', T('Network')],
        blocked: ['✕', T('Blocked')], attack: ['☠', T('Attack')], impact: ['⚠', T('Impact')]
      }[t] || ['•', t];
      const where = t === 'down' || t === 'impact' ? T('to {layer}', { layer: this.layerShort(h.b) })
        : t === 'up' ? (this.layerShort(h.a) === this.layerShort(h.b) ? T('in {layer}', { layer: this.layerShort(h.b) }) : T('to {layer}', { layer: this.layerShort(h.b) }))
        : T('in {layer}', { layer: this.layerShort(this.nodes[h.a] ? h.a : h.b) });
      let path;
      if (step.length > 1) {
        const from = [...new Set(step.map(x => x.a))], to = step.map(x => x.b);
        path = `${from.slice(0, 3).map(id => this.chip(id)).join('')}${from.length > 3 ? `<span class="muted">+${from.length - 3}</span>` : ''}<span class="l3-arrow">→</span>${to.slice(0, 6).map(id => this.chip(id)).join('')}${to.length > 6 ? `<span class="muted">+${to.length - 6}</span>` : ''}`;
      } else path = `${this.chip(h.a)}<span class="l3-arrow">${t === 'blocked' ? '✕' : '→'}</span>${this.chip(h.b)}`;
      const note = t === 'blocked' ? `<div class="l3-note">${esc(T('No network path on the Azure map between the two resources: the answer cannot come back this way.'))}</div>` : '';
      return { t, icon: TYPE[0], name: TYPE[1], where, path, note };
    }
    renderLog(kind, steps, start, intro) {
      const el = this.host.querySelector('.l3-log');
      el.classList.remove('hidden', 'folded');
      const title = kind === 'breach' ? '☠ ' + T('Breach') : '▶ ' + T('Request flow');
      const rows = steps.map((st, i) => {
        const d = this.describe(st);
        return `<li class="l3-step pending" data-i="${i}" style="--c:${COL[d.t] || '#2ad8ca'}"><span class="l3-n">${i + 1}</span><div class="l3-sb"><div class="l3-sh"><span class="l3-type">${d.icon} ${esc(d.name)}</span><span class="l3-where">${esc(d.where)}</span></div><div class="l3-path">${d.path}</div>${d.note}</div></li>`;
      }).join('');
      el.innerHTML = `<div class="l3-lh"><b>${esc(title)}</b><span class="l3-prog">0 / ${steps.length}</span><span class="spacer"></span><button class="icon" data-log="fold" title="${esc(T('Collapse or expand the steps'))}">▾</button><button class="icon" data-log="hide" title="${esc(T('Hide the step list (the simulation keeps running)'))}">✕</button></div>
        <div class="l3-intro">${esc(intro || '')}${start.length && kind !== 'breach' ? ` <span class="l3-startc">${this.chip(start[0])}</span>` : ''}</div>
        <div class="l3-pbar"><i style="width:0%"></i></div>
        <ol class="l3-steps">${rows}</ol><div class="l3-sum hidden"></div>`;
    }
    markStep(i) {
      const el = this.host.querySelector('.l3-log'), n = this.sim ? this.sim.steps.length : 0;
      el.querySelectorAll('.l3-step').forEach(li => { const k = Number(li.dataset.i); li.classList.toggle('done', k < i); li.classList.toggle('active', k === i); li.classList.toggle('pending', k > i); });
      const p = el.querySelector('.l3-prog'); if (p) p.textContent = `${Math.min(i + 1, n)} / ${n}`;
      const bar = el.querySelector('.l3-pbar i'); if (bar) bar.style.width = (n ? Math.min(100, ((i + (i < n ? 0.5 : 0)) / n) * 100) : 100) + '%';
      const act = el.querySelector('.l3-step.active');
      if (act && !el.classList.contains('folded')) { const box = el.querySelector('.l3-steps'); const top = act.offsetTop - box.offsetTop; if (top < box.scrollTop || top + act.offsetHeight > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, top - 40); }
    }
    log(text, type) {
      const el = this.host.querySelector('.l3-log');
      const sum = el.querySelector('.l3-sum');
      if (!sum) { el.classList.remove('hidden'); el.insertAdjacentHTML('beforeend', `<div class="l3-sum" style="--c:${COL[type] || '#2ad8ca'}">${esc(text)}</div>`); return; }
      sum.classList.remove('hidden'); sum.style.setProperty('--c', COL[type] || '#2ad8ca'); sum.textContent = text;
    }
    bindLog() {
      const el = this.host.querySelector('.l3-log');
      el.addEventListener('click', ev => {
        const b = ev.target.closest('[data-log]');
        if (b) { if (b.dataset.log === 'hide') el.classList.add('hidden'); else { el.classList.toggle('folded'); b.textContent = el.classList.contains('folded') ? '▸' : '▾'; } return; }
        const go = ev.target.closest('[data-open]');
        if (go) { ev.stopPropagation(); this.open2d(go.dataset.open); return; }
        const c = ev.target.closest('.l3-chip[data-id]');
        if (c) { this.select(c.dataset.id); this.focusOn(c.dataset.id); return; }
        const li = ev.target.closest('.l3-step');
        if (li && this.sim) { const st = this.sim.steps[Number(li.dataset.i)] || (this.sim.rows || [])[Number(li.dataset.i)]; const id = st ? st[0].b : null; if (id && this.nodes[id]) { this.select(id); this.focusOn(id); } }
      });
      el.addEventListener('dblclick', ev => { const c = ev.target.closest('.l3-chip[data-id]'); if (c) this.open2d(c.dataset.id); });
      el.addEventListener('mouseover', ev => {
        const li = ev.target.closest('.l3-step'); const steps = this.sim && (this.sim.steps.length ? this.sim.steps : this.sim.rows);
        const hop = li && steps ? steps[Number(li.dataset.i)] : null;
        if (hop !== this.hoverHop) { this.hoverHop = hop || null; this.kick(); }
      });
      el.addEventListener('mouseleave', () => { this.hoverHop = null; this.kick(); });
    }
    open2d(id) { const n = this.nodes[id]; if (n && this.o.onOpen) this.o.onOpen(n.layer === 'logical' ? 'logical' : 'lx:' + n.layer, n.id); }
    // move the camera so the element is in the middle (smoothly)
    focusOn(id) {
      const n = this.nodes[id]; if (!n) return;
      const from = this.cam.target.slice(), to = n.p.slice(), t0 = performance.now();
      const stepT = () => { const k = Math.min(1, (performance.now() - t0) / 350), e = k * (2 - k); this.cam.target = from.map((v, i) => v + (to[i] - v) * e); this.kick(); if (k < 1) requestAnimationFrame(stepT); };
      requestAnimationFrame(stepT);
    }
  }
  root.SB.Layer3D = Layer3D;
})(window);
