// BreachLab - renderer (UI, canvas, animations)
'use strict';

// Release info: defaults here, replaced at start-up from build/release.json (via the main process).
window.SB = window.SB || {};
window.SB.release = window.SB.release || { productName: 'BreachLab', version: '2.0.0', email: 'mail@johnloschnig.de', website: 'https://speedbrain.ai', repository: 'https://github.com/speed-brain-ai/breachlab', license: '', releaseNotes: [] };
window.SB.appName = () => window.SB.release.productName || 'BreachLab';
window.SB.appSlug = () => window.SB.appName().trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
// Splits a name into the speedbrain wordmark parts: { speed, brain, rest } or { plain }.
window.SB.nameParts = (name = window.SB.appName()) => { const m = /^speed(brain)(.*)$/i.exec(name); return m ? { speed: name.slice(0, 5), brain: name.slice(5, 10), rest: m[2].trim() } : { plain: name }; };

(function () {
  const C = window.Catalog, I = window.Icons, EN = window.Engine;
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const SVGNS = 'http://www.w3.org/2000/svg';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // ---------------------------------------------------------------- host shim (browser preview)
  if (!window.host) {
    window.host = {
      isElectron: false,
      getSettings: async () => Object.assign({ provider: 'anthropic', hasKey: false }, JSON.parse(localStorage.getItem('azsim.settings') || '{}')),
      setSettings: async p => { const s = JSON.parse(localStorage.getItem('azsim.settings') || '{}'); delete p.apiKey; localStorage.setItem('azsim.settings', JSON.stringify(Object.assign(s, p))); return true; },
      saveFile: async (content, name) => { const a = document.createElement('a'); a.href = content.startsWith('data:') ? content : URL.createObjectURL(new Blob([content])); a.download = name; a.click(); return name; },
      openFile: () => new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.onchange = () => { const f = i.files[0]; if (!f) return res(null); f.text().then(t => res({ path: f.name, content: t })); }; i.click(); }),
      pickIconFolder: async () => null, loadIcons: async () => [],
      llm: async () => { throw new Error('AI features need the desktop app (the API key is kept in the main process).'); },
      aboutInfo: async () => ({ ...window.SB.release, licenseText: '', version: window.SB.release.version + ' (browser preview)', electron: '-', chrome: navigator.userAgent.match(/Chrome\/([\d.]+)/)?.[1] || '-', node: '-', platform: navigator.platform }),
      qr: async () => null,
      openExternal: async url => { window.open(url, '_blank'); },
      pickFolder: async () => null,
      writeRepo: async () => { throw new Error('Repositories need the desktop app.'); },
      githubCreate: async () => { throw new Error('GitHub needs the desktop app.'); },
      openPath: async () => null,
      azCheck: async () => ({ ok: false, message: 'Azure CLI runs only in the desktop app.' }),
      azRun: async () => { throw new Error('Azure CLI runs only in the desktop app.'); },
      onAzOutput: () => {}, onMenu: () => {}
    };
  }
  // Newer host functions with browser fallbacks; modules call window.SB.host.
  {
    const lib = () => { try { return JSON.parse(localStorage.getItem('sbsim.library') || '{}'); } catch (e) { return {}; } };
    const setLib = l => { try { localStorage.setItem('sbsim.library', JSON.stringify(l)); } catch (e) { /* quota */ } };
    const FALLBACK = {
      uiZoom: async op => { const cur = Number(document.documentElement.style.zoom || 1); const f = op === 'in' ? cur * 1.1 : op === 'out' ? cur / 1.1 : op === 'reset' ? 1 : Number(op) || cur; const v = Math.min(3, Math.max(0.5, Math.round(f * 100) / 100)); document.documentElement.style.zoom = v; return v; },
      onZoom: () => {},
      projectsList: async () => Object.values(lib()).map(d => ({ id: d.project.id, name: d.project.name, customer: d.project.customer, blueprint: d.project.blueprint, updatedAt: d.project.updatedAt, nodes: (d.model.nodes || []).length })).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))),
      projectsLoad: async id => { const d = lib()[id]; if (!d) throw new Error('Project not found'); return d; },
      projectsReadAll: async () => Object.values(lib()),
      projectsSave: async b => { const l = lib(); l[b.project.id] = b; setLib(l); return true; },
      projectsDelete: async id => { const l = lib(); const had = !!l[id]; delete l[id]; setLib(l); return { ok: had }; },
      projectsOpenTrash: async () => null,
      searchStatus: async () => ({ state: 'off', enabled: false, cached: 0, message: 'Semantic search needs the desktop app.' }),
      searchPrepare: async () => { throw new Error('Semantic search needs the desktop app.'); },
      searchIndex: async () => ({ hashes: [], indexed: 0, total: 0 }),
      searchQuery: async () => [],
      onSearchState: () => {}
    };
    window.SB = window.SB || {};
    window.SB.host = Object.assign({}, FALLBACK, window.host);
  }
  // tiny event bus shared by all modules
  window.SB = window.SB || {};
  if (!window.SB.bus) {
    const handlers = {};
    window.SB.bus = { on: (ev, fn) => { (handlers[ev] = handlers[ev] || []).push(fn); }, emit: (ev, data) => (handlers[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error('bus handler', ev, e); } }) };
  }

  // ---------------------------------------------------------------- state
  const S = {
    model: { nodes: [], zones: [], edges: [] },
    view: { x: 0, y: 0, k: 1 },
    sel: null,                 // {type:'node'|'zone'|'edge', id}
    mode: 'topology',          // 'topology' | 'layered'
    disp: {},                  // display position overrides (layered view, tweens)
    findings: [], aiFindings: [], aiResult: null, simulated: false,
    history: [], future: [], token: 0, busy: false, scenario: null, lastChaos: null,
    settings: {}
  };
  let idSeq = 1;
  const newId = p => { let id; do { id = p + (idSeq++); } while (S.model.nodes.some(n => n.id === id) || S.model.zones.some(z => z.id === id) || S.model.edges.some(e => e.id === id)); return id; };
  const nodeById = id => S.model.nodes.find(n => n.id === id);
  const zoneById = id => S.model.zones.find(z => z.id === id);
  // custom boxes take type name, icon, colour and layer from the node itself
  const compOf = n => {
    const base = C.COMP_BY_KIND[n.kind] || C.COMPONENTS[0];
    if (n.kind !== 'custom') return base;
    const lk = n.look || {};
    return Object.assign({}, base, { label: lk.type || 'Custom box', icon: I.GLYPHS[lk.icon] ? lk.icon : 'cube', color: lk.color || '#64748b', layer: Number.isInteger(lk.layer) ? lk.layer : 4 });
  };

  function commit() {
    S.history.push(JSON.stringify(S.model));
    if (S.history.length > 80) S.history.shift();
    S.future = [];
  }
  function undo() { if (!S.history.length) return; S.future.push(JSON.stringify(S.model)); S.model = JSON.parse(S.history.pop()); afterModelChange(); }
  function redo() { if (!S.future.length) return; S.history.push(JSON.stringify(S.model)); S.model = JSON.parse(S.future.pop()); afterModelChange(); }
  function afterModelChange(keepFindings) {
    if (S.multi) {
      S.multi.nodes = S.multi.nodes.filter(id => nodeById(id)); S.multi.zones = S.multi.zones.filter(id => zoneById(id));
      if (S.multi.nodes.length + S.multi.zones.length < 2) S.multi = null;
    }
    if (S.sel && !(S.sel.type === 'node' ? nodeById(S.sel.id) : S.sel.type === 'zone' ? zoneById(S.sel.id) : S.model.edges.find(e => e.id === S.sel.id))) S.sel = null;
    if (!keepFindings) { S.simulated = false; S.aiResult = null; }
    S.findings = EN.analyze(S.model).findings;   // live findings for the badges
    if (S.mode === 'layered') computeLayered(true);
    renderAll(); renderInspector();
    window.SB.bus.emit('model:changed');
  }

  // ---------------------------------------------------------------- svg setup
  const svg = $('#canvas'), vp = $('#viewport');
  const L = { bands: $('#layerBands'), zones: $('#zonesLayer'), edges: $('#edgesLayer'), temp: $('#tempLayer'), nodes: $('#nodesLayer'), fx: $('#fxLayer') };
  const EDGE_STYLE = {
    'traffic': { color: '#7fa3e6', dash: '', w: 2 },
    'private link': { color: '#b48be8', dash: '7 5', w: 2 },
    'peering': { color: '#2ad8ca', dash: '', w: 3.2 },
    'identity': { color: '#5cc8f2', dash: '2 6', w: 1.8 },
    'logs': { color: '#ffa94d', dash: '1 6', w: 1.6 },
    'sync': { color: '#8e9198', dash: '5 5', w: 1.6 }
  };
  // line types: six built-in kinds plus project-defined ones (model.edgeTypes)
  const DASH = { solid: '', dashed: '8 6', dotted: '1.5 6', dashdot: '10 5 2 5', long: '16 8' };
  const edgeTypes = () => (S.model && Array.isArray(S.model.edgeTypes) ? S.model.edgeTypes : []);
  function styleOf(kind) {
    kind = kind || 'traffic';
    if (EDGE_STYLE[kind]) return Object.assign({ arrow: 'end', name: kind, builtin: true, behaves: kind }, EDGE_STYLE[kind]);
    const t = edgeTypes().find(x => x.id === kind);
    if (t) return { color: /^#[0-9a-f]{6}$/i.test(t.color || '') ? t.color : '#94a3b8', w: Math.min(8, Math.max(0.5, Number(t.width) || 2)), dash: DASH[t.dash] != null ? DASH[t.dash] : '', arrow: t.arrow || 'end', name: t.name || 'custom', behaves: t.behaves || 'none', flow: !!t.flow };
    return Object.assign({ arrow: 'end', name: kind, behaves: 'traffic' }, EDGE_STYLE.traffic);
  }
  const markerId = kind => 'm-' + String(kind || 'traffic').replace(/[^A-Za-z0-9_-]/g, '-');
  const allKinds = () => C.EDGE_KINDS.concat(edgeTypes().map(t => t.id));
  let customDefsSig = null;
  function refreshCustomMarkers() {
    const sig = JSON.stringify(edgeTypes().map(t => [t.id, styleOf(t.id).color]));
    if (sig === customDefsSig) return;
    customDefsSig = sig;
    let d = svg.querySelector('#defsCustom'); if (!d) d = mk('defs', { id: 'defsCustom' }, svg);
    d.innerHTML = edgeTypes().map(t => `<marker id="${markerId(t.id)}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${styleOf(t.id).color}"/></marker>`).join('');
  }
  const SVG_CSS = `
    .node { cursor: pointer; }
    .node .inner { transition: opacity .45s ease, transform .55s cubic-bezier(.2,.9,.25,1.3); transform-box: fill-box; transform-origin: center; }
    .node.veiled .inner { opacity: 0; transform: scale(.35); }
    .node .hit { fill: transparent; }
    .node .sel-ring { fill: none; stroke: var(--primary, #2ad8ca); stroke-width: 2.5; opacity: 0; transition: opacity .15s; }
    .node.selected .sel-ring { opacity: 1; }
    .node .handle { fill: var(--primary, #2ad8ca); stroke: var(--halo, #0b0b0c); stroke-width: 2; opacity: 0; cursor: crosshair; transition: opacity .15s; }
    .node:hover .handle, .node.selected .handle { opacity: 1; }
    .layered .node .handle { display: none; }
    .node-sub { display: none; text-anchor: middle; font: 500 9.5px var(--sans, "IBM Plex Sans", "Segoe UI", sans-serif); fill: var(--mutedfg, #8e9198); paint-order: stroke; stroke: var(--halo, #0b0b0c); stroke-width: 3px; pointer-events: none; }
    .lod-hi .node-sub { display: block; }
    .node-label { font: 600 12px var(--sans, "IBM Plex Sans", "Segoe UI", sans-serif); fill: var(--text, #ecebe7); paint-order: stroke; stroke: var(--halo, #0b0b0c); stroke-width: 4px; stroke-linejoin: round; text-anchor: middle; pointer-events: none; }
    .node .pdots { opacity: 0; transition: opacity .4s; }
    .layered .node .pdots { opacity: 1; }
    .node .breach-ring { fill: none; stroke: #ef4444; stroke-width: 3; opacity: 0; }
    .node.breached .breach-ring { opacity: 1; animation: pulse 1.1s ease-out infinite; transform-box: fill-box; transform-origin: center; }
    .node.breached .tile-bg { filter: url(#redGlow); }
    .node.hop .tile-bg { filter: url(#blueGlow); }
    .node.okglow .tile-bg { filter: url(#greenGlow); }
    .node.flash .inner { animation: flash .9s ease; }
    @keyframes pulse { 0% { transform: scale(.9); opacity: 1; } 100% { transform: scale(1.45); opacity: 0; } }
    @keyframes flash { 0%,100% { transform: scale(1); } 35% { transform: scale(1.18); } }
    .zone .zrect { transition: opacity .5s; }
    .zone .zhead { cursor: move; }
    .zone .zresize { cursor: nwse-resize; fill: #94a3b8; opacity: .0; }
    .zone:hover .zresize, .zone.selected .zresize { opacity: .8; }
    .zone.selected .zrect { stroke-width: 2.4; }
    .zone-label { font: 600 12.5px var(--sans, "IBM Plex Sans", "Segoe UI", sans-serif); pointer-events: none; }
    .zone-kind { font: 600 9.5px var(--sans, "IBM Plex Sans", "Segoe UI", sans-serif); letter-spacing: .8px; pointer-events: none; opacity: .75; }
    .layered .zone { opacity: 0; pointer-events: none; transition: opacity .4s; }
    .zone { transition: opacity .4s; }
    .edge path.vis { fill: none; transition: opacity .45s; }
    .edge path.hit { fill: none; stroke: transparent; stroke-width: 14; cursor: pointer; }
    .edge.selected path.vis { filter: url(#blueGlow); stroke-width: 3.5; }
    .edge.veiled path.vis, .edge.veiled .edge-label { opacity: 0; }
    .layered .edge-label { opacity: 0; }
    .edge-label { transition: opacity .4s; }
    .edge.draw path.vis { animation: draw .9s ease forwards; }
    @keyframes draw { from { stroke-dashoffset: var(--len); } to { stroke-dashoffset: 0; } }
    .flowing .edge path.vis.k-traffic, .flowing .edge path.vis.k-peering { stroke-dasharray: 10 8; animation: flow 1s linear infinite; }
    @keyframes flow { to { stroke-dashoffset: -18; } }
    .edge.kind-hidden { display: none; }
    .edge[data-flow="forward"] path.vis, .flow-all .edge path.vis { stroke-dasharray: 9 7; animation: sbflow .9s linear infinite; }
    .edge[data-flow="backward"] path.vis { stroke-dasharray: 9 7; animation: sbflow .9s linear infinite reverse; }
    .edge.draw path.vis { animation: draw .9s ease forwards !important; }
    @keyframes sbflow { to { stroke-dashoffset: -32; } }
    .uc-dim .node:not(.uc-on), .uc-dim .edge:not(.uc-on) { opacity: .16; transition: opacity .35s; }
    .uc-dim .zone { opacity: .55; }
    .edge.uc-on path.vis { stroke-width: 3.2; }
    .uc-step text { font: 700 11px var(--sans, "IBM Plex Sans", "Segoe UI", sans-serif); fill: #0b0b0c; text-anchor: middle; pointer-events: none; }
    .edge-label { font: 11px var(--sans, "IBM Plex Sans", "Segoe UI", sans-serif); fill: var(--mutedfg, #a9a7a0); paint-order: stroke; stroke: var(--halo, #0b0b0c); stroke-width: 4px; text-anchor: middle; pointer-events: none; }
    .implicit { fill: none; stroke: #ef4444; stroke-width: 2.4; stroke-dasharray: 8 6; animation: flow .6s linear infinite; }
    .band { transition: opacity .6s; }
    .band.active rect.bandbg { fill: rgba(59,158,255,.13); stroke: rgba(59,158,255,.6); }
    .band-label { font: 400 19px var(--serif, "Literata", Georgia, serif); } .band-label-x { font: 700 17px var(--sans, "IBM Plex Sans", "Segoe UI", sans-serif); fill: var(--text, #ecebe7); }
    .band-num { font: 800 34px var(--sans, "IBM Plex Sans", "Segoe UI", sans-serif); fill: rgba(148,163,184,.35); }
    .pillar rect { transition: fill-opacity .3s, stroke-width .3s; }
    .pillar.hot rect { fill-opacity: .32; stroke-width: 3; }
    .pillar-label { font: 600 16px var(--sans, "IBM Plex Sans", "Segoe UI", sans-serif); fill: var(--text, #ecebe7); }
    .node.dim { opacity: .22; } .edge.dim { opacity: .15; }
    .node.focus .tile-bg { filter: url(#blueGlow); }
    .zpill text { font: 600 11.5px var(--sans, "IBM Plex Sans", "Segoe UI", sans-serif); fill: var(--text, #ecebe7); pointer-events: none; }
    .ghost { transition: opacity .4s; }
  `;
  function buildDefs() {
    let d = `<style>${SVG_CSS}</style>
      <pattern id="gridPattern" width="28" height="28" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r="1.1" style="fill: var(--dot, #34363b)"/></pattern>
      <filter id="redGlow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0" stdDeviation="6" flood-color="#ef4444" flood-opacity=".95"/></filter>
      <filter id="blueGlow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0" stdDeviation="5" flood-color="#2ad8ca" flood-opacity=".9"/></filter>
      <filter id="greenGlow" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="0" stdDeviation="6" flood-color="#22c55e" flood-opacity=".95"/></filter>
      <filter id="shadow" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#000" flood-opacity=".45"/></filter>
      <radialGradient id="packetGlow"><stop offset="0" stop-color="#fff" stop-opacity="1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>`;
    for (const [k, c] of Object.entries(C.CATEGORIES)) {
      d += `<linearGradient id="g-${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.color}"/><stop offset="1" stop-color="${I.shade(c.color, -32)}"/></linearGradient>`;
    }
    for (const [k, st] of Object.entries(EDGE_STYLE)) {
      d += `<marker id="m-${k.replace(' ', '-')}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${st.color}"/></marker>`;
    }
    d += `<marker id="m-implicit" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#ef4444"/></marker>`;
    $('#defs').innerHTML = d;
  }

  // ---------------------------------------------------------------- geometry
  const pos = id => {
    if (S.disp[id]) return S.disp[id];
    if (id === 'ghost:attacker') return S.ghostPos || { x: 0, y: 0 };
    const n = nodeById(id); return n ? { x: n.x, y: n.y } : { x: 0, y: 0 };
  };
  function curve(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    let c1, c2;
    if (Math.abs(dx) > Math.abs(dy)) { c1 = { x: a.x + dx * 0.5, y: a.y }; c2 = { x: b.x - dx * 0.5, y: b.y }; }
    else { c1 = { x: a.x, y: a.y + dy * 0.5 }; c2 = { x: b.x, y: b.y - dy * 0.5 }; }
    const r = 38;
    const trim = (p, toward) => { const vx = toward.x - p.x, vy = toward.y - p.y, l = Math.hypot(vx, vy) || 1; return { x: p.x + vx / l * r, y: p.y + vy / l * r }; };
    const p0 = trim(a, c1), p3 = trim(b, c2);
    return { p0, c1, c2, p3 };
  }
  const bez = (g, t) => {
    const u = 1 - t;
    return { x: u * u * u * g.p0.x + 3 * u * u * t * g.c1.x + 3 * u * t * t * g.c2.x + t * t * t * g.p3.x, y: u * u * u * g.p0.y + 3 * u * u * t * g.c1.y + 3 * u * t * t * g.c2.y + t * t * t * g.p3.y };
  };
  const pathD = g => `M${g.p0.x.toFixed(1)} ${g.p0.y.toFixed(1)}C${g.c1.x.toFixed(1)} ${g.c1.y.toFixed(1)} ${g.c2.x.toFixed(1)} ${g.c2.y.toFixed(1)} ${g.p3.x.toFixed(1)} ${g.p3.y.toFixed(1)}`;
  const toWorld = (cx, cy) => { const r = svg.getBoundingClientRect(); return { x: (cx - r.left - S.view.x) / S.view.k, y: (cy - r.top - S.view.y) / S.view.k }; };
  const zoneContains = (z, p) => p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h;
  function applyView() {
    vp.setAttribute('transform', `translate(${S.view.x},${S.view.y}) scale(${S.view.k})`);
    $('#zoomVal').textContent = Math.round(S.view.k * 100) + '%';
    // dynamic zoom: zoomed in shows the service type under each label
    svg.classList.toggle('lod-hi', S.view.k >= 1.3);
  }

  // ---------------------------------------------------------------- rendering
  const els = { nodes: new Map(), zones: new Map(), edges: new Map() };
  function mk(tag, attrs, parent) { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; }

  // Wraps a label onto up to `max` lines of about `width` characters (no more cut-off names).
  function wrapLabel(text, width, max) {
    const words = String(text).split(/\s+/).filter(Boolean), lines = [];
    let cur = '';
    for (const w of words) {
      if (!cur) cur = w;
      else if ((cur + ' ' + w).length <= width) cur += ' ' + w;
      else { lines.push(cur); cur = w; }
    }
    if (cur) lines.push(cur);
    if (lines.length > max) { const rest = lines.slice(max - 1).join(' '); lines.length = max - 1; lines.push(rest.length > width ? rest.slice(0, width - 1) + '…' : rest); }
    return lines.map(l => (l.length > width + 6 ? l.slice(0, width + 5) + '…' : l));
  }
  function nodeInner(n) {
    const c = compOf(n), cat = C.CATEGORIES[c.cat];
    const lines = wrapLabel(n.label, 18, 2);
    const yDots = 47 + (lines.length - 1) * 12 + 17;
    const hasNotes = !!(n.notes && n.notes.trim());
    const tile = I.ICON_OVERRIDES[n.kind] && n.kind !== 'custom'
      ? `<rect class="tile-bg" x="-28" y="-28" width="56" height="56" rx="13" fill="#f1f5f9" filter="url(#shadow)"/><image href="${I.ICON_OVERRIDES[n.kind]}" x="-22" y="-22" width="44" height="44"/>`
      : `<rect class="tile-bg" x="-28" y="-28" width="56" height="56" rx="13" fill="${c.color ? c.color : `url(#g-${c.cat})`}" filter="url(#shadow)"/><rect x="-28" y="-28" width="56" height="56" rx="13" fill="none" stroke="rgba(255,255,255,.22)"/><g transform="translate(-17,-17) scale(1.4167)" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${I.GLYPHS[c.icon] || I.GLYPHS.cube}</g>`;
    const dots = (c.pillars || []).map((p, i, arr) => { const pl = C.PILLARS.find(x => x.id === p); return `<circle cx="${(i - (arr.length - 1) / 2) * 11}" cy="${yDots}" r="4" fill="${pl.color}"/>`; }).join('');
    return `<g class="inner"><rect class="hit" x="-44" y="-36" width="88" height="96"/>
      <circle class="breach-ring" r="40"/>
      <rect class="sel-ring" x="-34" y="-34" width="68" height="68" rx="17"/>
      ${tile}
      <title>${esc(n.label)} (${esc(c.label)})${hasNotes ? ' - has notes' : ''}</title>
      <text class="node-label" y="47">${lines.map((l, i) => `<tspan x="0" dy="${i ? 12 : 0}">${esc(l)}</tspan>`).join('')}</text>
      <g class="pdots">${dots}</g>
      <text class="node-sub" y="${yDots + 16}">${esc(c.label === n.label ? C.CATEGORIES[c.cat].name : c.label)}</text>
      ${hasNotes ? '<g class="note-badge" transform="translate(-27,-27)"><circle r="9" fill="#7fa3e6" style="stroke: var(--halo, #0b0b0c)" stroke-width="2"/><path d="M-3.5 -4h7M-3.5 0h7M-3.5 4h4" stroke="#0b0b0c" stroke-width="1.6" stroke-linecap="round"/></g>' : ''}
      <g class="badge"></g>
      <circle class="handle" data-role="handle" cx="36" cy="0" r="6"/></g>`;
  }

  function renderNodes() {
    const sevOf = {};
    const all = S.findings.concat(S.aiFindings);
    all.forEach(f => (f.nodes || []).forEach(id => {
      const o = EN.SEV_ORDER; if (!sevOf[id] || o.indexOf(f.severity) < o.indexOf(sevOf[id])) sevOf[id] = f.severity;
    }));
    const seen = new Set();
    for (const n of S.model.nodes) {
      seen.add(n.id);
      let g = els.nodes.get(n.id);
      const sig = n.kind + '|' + n.label + '|' + (I.ICON_OVERRIDES[n.kind] ? 1 : 0) + '|' + (n.notes && n.notes.trim() ? 1 : 0) + '|' + JSON.stringify(n.look || '');
      if (!g) { g = mk('g', { class: 'node', 'data-id': n.id, 'data-role': 'node' }, L.nodes); els.nodes.set(n.id, g); }
      if (g._sig !== sig) { g.innerHTML = nodeInner(n); g._sig = sig; }
      const p = pos(n.id);
      g.setAttribute('transform', `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
      g.classList.toggle('selected', isSel('node', n.id));
      const b = g.querySelector('.badge');
      const sev = sevOf[n.id];
      const col = { critical: '#ef4444', high: '#f97316', medium: '#eab308', low: '#60a5fa' }[sev];
      const want = sev && (sev === 'critical' || sev === 'high' || S.simulated) ? sev : '';
      if (b._sev !== want) { b._sev = want; b.innerHTML = want ? `<circle cx="27" cy="-27" r="9" fill="${col}" style="stroke: var(--halo, #0b0b0c)" stroke-width="2"/><text x="27" y="-23" text-anchor="middle" font-size="12" font-weight="800" fill="#0b0b0c">!</text>` : ''; }
    }
    for (const [id, g] of els.nodes) if (!seen.has(id)) { g.remove(); els.nodes.delete(id); }
  }

  function renderZones() {
    const seen = new Set();
    const sorted = S.model.zones.slice().sort((a, b) => b.w * b.h - a.w * a.h);
    for (const z of sorted) {
      seen.add(z.id);
      const zc = C.ZONE_BY_KIND[z.kind] || C.ZONES[0];
      let g = els.zones.get(z.id);
      if (!g) {
        g = mk('g', { class: 'zone', 'data-id': z.id, 'data-role': 'zone' });
        g.innerHTML = `<rect class="zrect" rx="16"/><rect class="zhead" data-role="zone-head" rx="10" height="30"/><text class="zone-kind"></text><text class="zone-label"></text><rect class="zresize" data-role="resize" width="14" height="14" rx="3"/>`;
        els.zones.set(z.id, g);
      }
      L.zones.appendChild(g); // keeps draw order: big zones first
      const r = g.querySelector('.zrect'), h = g.querySelector('.zhead');
      r.setAttribute('x', z.x); r.setAttribute('y', z.y); r.setAttribute('width', z.w); r.setAttribute('height', z.h);
      r.setAttribute('fill', zc.color); r.setAttribute('fill-opacity', z.kind === 'region' ? .03 : .06);
      r.setAttribute('stroke', zc.color); r.setAttribute('stroke-opacity', .55); r.setAttribute('stroke-dasharray', z.kind === 'subnet' || z.kind === 'rg' ? '4 4' : z.kind === 'region' ? '10 6' : '');
      h.setAttribute('x', z.x + 6); h.setAttribute('y', z.y + 6); h.setAttribute('width', Math.max(60, z.w - 12)); h.setAttribute('fill', zc.color); h.setAttribute('fill-opacity', .0);
      const kt = g.querySelector('.zone-kind'), lt = g.querySelector('.zone-label');
      kt.setAttribute('x', z.x + 16); kt.setAttribute('y', z.y + 19); kt.setAttribute('fill', zc.color); kt.textContent = zc.label.toUpperCase();
      lt.setAttribute('x', z.x + 16); lt.setAttribute('y', z.y + 34); lt.setAttribute('style', 'fill: var(--text, #ecebe7)'); lt.textContent = z.label;
      const rs = g.querySelector('.zresize'); rs.setAttribute('x', z.x + z.w - 16); rs.setAttribute('y', z.y + z.h - 16);
      g.classList.toggle('selected', isSel('zone', z.id));
    }
    for (const [id, g] of els.zones) if (!seen.has(id)) { g.remove(); els.zones.delete(id); }
  }

  function renderEdges() {
    refreshCustomMarkers();
    const hidden = new Set((S.model.view && S.model.view.hiddenKinds) || []);
    const seen = new Set();
    for (const e of S.model.edges) {
      if (!nodeById(e.from) || !nodeById(e.to)) continue;
      seen.add(e.id);
      let g = els.edges.get(e.id);
      if (!g) {
        g = mk('g', { class: 'edge', 'data-id': e.id, 'data-role': 'edge' }, L.edges);
        g.innerHTML = '<path class="hit" data-role="edge"/><path class="vis"/><text class="edge-label"></text>';
        els.edges.set(e.id, g);
      }
      const st = styleOf(e.kind);
      const geo = curve(pos(e.from), pos(e.to));
      const d = pathD(geo);
      const vis = g.querySelector('.vis');
      g.querySelector('.hit').setAttribute('d', d);
      vis.setAttribute('d', d); vis.setAttribute('stroke', st.color); vis.setAttribute('stroke-width', st.w);
      vis.setAttribute('class', 'vis k-' + markerId(e.kind).slice(2) + (st.builtin ? '' : ' k-' + st.behaves.replace(' ', '-')));
      if (!g.classList.contains('draw')) vis.setAttribute('stroke-dasharray', st.dash);
      if (st.arrow === 'none') vis.removeAttribute('marker-end'); else vis.setAttribute('marker-end', `url(#${markerId(e.kind)})`);
      if (st.arrow === 'both') vis.setAttribute('marker-start', `url(#${markerId(e.kind)})`); else vis.removeAttribute('marker-start');
      g.classList.toggle('kind-hidden', hidden.has(e.kind || 'traffic'));
      const fl = e.flow || (st.flow ? 'forward' : '');
      if (fl && fl !== 'off') g.dataset.flow = fl; else delete g.dataset.flow;
      const lbl = g.querySelector('.edge-label');
      const mid = bez(geo, 0.5);
      lbl.setAttribute('x', mid.x); lbl.setAttribute('y', mid.y - 6); lbl.textContent = e.label || '';
      g.classList.toggle('selected', isSel('edge', e.id) || (!!S.multi && S.multi.nodes.includes(e.from) && S.multi.nodes.includes(e.to)));
    }
    for (const [id, g] of els.edges) if (!seen.has(id)) { g.remove(); els.edges.delete(id); }
  }

  function renderAll() {
    renderZones(); renderEdges(); renderNodes(); renderZonePills(); updateStatus();
  }

  // ---------------------------------------------------------------- layered view
  const BAND_H = 132, BAND_X0 = -280, STEP_X = 150;
  let layout = null;
  function computeLayered(immediate) {
    const byLayer = {};
    for (let l = 0; l <= 8; l++) byLayer[l] = [];
    S.model.nodes.slice().sort((a, b) => a.x - b.x).forEach(n => byLayer[compOf(n).layer].push(n));
    const zoneByLayer = {};
    for (let l = 0; l <= 8; l++) zoneByLayer[l] = S.model.zones.filter(z => (C.ZONE_BY_KIND[z.kind] || {}).layer === l);
    let maxRight = 600;
    const targets = {};
    for (let l = 0; l <= 8; l++) {
      const y = (8 - l) * BAND_H + BAND_H / 2;
      let x = 60;
      byLayer[l].forEach(n => { targets[n.id] = { x, y: y - 8 }; x += STEP_X; });
      zoneByLayer[l].forEach(z => { targets['zp:' + z.id] = { x: x + 40, y: y - 8 }; x += 200; });
      maxRight = Math.max(maxRight, x);
    }
    layout = { targets, maxRight, pillarX: maxRight + 60 };
    if (immediate) { for (const k in targets) S.disp[k] = targets[k]; renderBands(true); }
    return layout;
  }
  function renderBands(show) {
    L.bands.innerHTML = '';
    if (!layout) return;
    const totalW = layout.pillarX + C.PILLARS.length * 82 + 40 - BAND_X0;
    for (let l = 0; l <= 8; l++) {
      const y = (8 - l) * BAND_H;
      const info = C.LAYERS[l];
      const g = mk('g', { class: 'band', 'data-layer': l, opacity: show ? 1 : 0 }, L.bands);
      mk('rect', { class: 'bandbg', x: BAND_X0, y: y + 6, width: totalW, height: BAND_H - 12, rx: 14, fill: l % 2 ? 'rgba(148,163,184,.045)' : 'rgba(148,163,184,.075)', stroke: 'rgba(148,163,184,.12)' }, g);
      const num = mk('text', { class: 'band-num', x: BAND_X0 + 20, y: y + 52 }, g); num.textContent = l === 0 ? '0' : String(l);
      const t = mk('text', { class: 'band-label', x: BAND_X0 + 20, y: y + 78 }, g); t.textContent = info.short;
      const t2 = mk('text', { x: BAND_X0 + 20, y: y + 100, fill: '#7f8fb0', 'font-size': 13 }, g); t2.textContent = l === 0 ? 'outside Azure' : (l <= 4 ? 'technology' : l <= 6 ? 'landing zones' : 'tenant level');
    }
    C.PILLARS.forEach((p, i) => {
      const x = layout.pillarX + i * 82;
      const g = mk('g', { class: 'pillar', 'data-pillar': p.id, opacity: show ? 1 : 0 }, L.bands);
      mk('rect', { x, y: 6, width: 66, height: 9 * BAND_H - 12, rx: 14, fill: p.color, 'fill-opacity': .13, stroke: p.color, 'stroke-width': 1.5 }, g);
      const t = mk('text', { class: 'pillar-label', x: x + 38, y: 9 * BAND_H / 2, transform: `rotate(-90 ${x + 38} ${9 * BAND_H / 2})`, 'text-anchor': 'middle' }, g); t.textContent = p.name;
    });
    const arrow = mk('g', { opacity: show ? 1 : 0, class: 'band' }, L.bands);
    mk('path', { d: `M${BAND_X0 - 24} ${9 * BAND_H - 10}V20`, stroke: '#64748b', 'stroke-width': 2, fill: 'none', 'marker-end': 'url(#m-sync)' }, arrow);
    if (!show) requestAnimationFrame(() => $$('#layerBands > g').forEach((g, i) => { g.style.transition = 'opacity .6s'; setTimeout(() => g.setAttribute('opacity', 1), i * 40); }));
  }
  function renderZonePills() {
    $$('#layerBands .zpill').forEach(e => e.remove());
    if (S.mode !== 'layered' || S.tweening) return;
    S.model.zones.forEach(z => {
      const p = S.disp['zp:' + z.id]; if (!p) return;
      const zc = C.ZONE_BY_KIND[z.kind];
      const g = mk('g', { class: 'zpill', 'data-id': z.id, 'data-role': 'zone' }, L.bands);
      const txt = z.label.length > 24 ? z.label.slice(0, 23) + '…' : z.label;
      mk('rect', { x: p.x - 90, y: p.y - 20, width: 180, height: 40, rx: 20, fill: zc.color, 'fill-opacity': .14, stroke: zc.color, 'stroke-dasharray': '5 4' }, g);
      const t = mk('text', { x: p.x, y: p.y - 2, 'text-anchor': 'middle' }, g); t.textContent = txt;
      const t2 = mk('text', { x: p.x, y: p.y + 12, 'text-anchor': 'middle', fill: zc.color, 'font-size': 9.5 }, g); t2.textContent = zc.label.toUpperCase(); t2.style.fill = zc.color;
    });
  }
  const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  function tweenTo(targets, ms) {
    const from = {};
    S.model.nodes.forEach(n => { from[n.id] = Object.assign({}, pos(n.id)); });
    const t0 = performance.now();
    S.tweening = true;
    return new Promise(res => {
      const step = now => {
        const t = Math.min(1, (now - t0) / ms), e = ease(t);
        S.model.nodes.forEach((n, i) => {
          const a = from[n.id], b = targets[n.id] || { x: n.x, y: n.y };
          const lag = Math.min(1, Math.max(0, e * 1.15 - (i % 7) * 0.02));
          S.disp[n.id] = { x: a.x + (b.x - a.x) * lag, y: a.y + (b.y - a.y) * lag };
        });
        renderEdges(); renderNodes();
        if (t < 1) requestAnimationFrame(step); else { S.tweening = false; res(); }
      };
      requestAnimationFrame(step);
    });
  }
  async function setMode(mode) {
    if (mode === S.mode || S.tweening) return;
    $$('#viewSeg button').forEach(b => b.classList.toggle('on', b.dataset.view === mode));
    if (mode === 'layered') {
      S.mode = 'layered';
      svg.classList.add('layered');
      computeLayered(false);
      renderBands(false);
      await tweenTo(layout.targets, 1100);
      for (const k in layout.targets) S.disp[k] = layout.targets[k];
      renderAll(); fit();
    } else {
      S.mode = 'topology';
      renderZonePills();
      $$('#layerBands > g').forEach(g => g.setAttribute('opacity', 0));
      svg.classList.remove('layered');
      await tweenTo({}, 1000);
      S.disp = {}; L.bands.innerHTML = ''; layout = null;
      renderAll(); fit();
    }
    $('#modeInfo').textContent = S.mode === 'layered' ? 'Layered view (read-only layout)' : 'Topology view';
  }

  // ---------------------------------------------------------------- interaction
  let drag = null, spaceDown = false;
  // multi-selection: S.sel stays the single (primary) selection; S.multi holds a group of nodes and containers
  function isSel(type, id) {
    if (S.sel && S.sel.type === type && S.sel.id === id) return true;
    return !!S.multi && ((type === 'node' && S.multi.nodes.includes(id)) || (type === 'zone' && S.multi.zones.includes(id)));
  }
  function setMulti(nodes, zones) {
    nodes = [...new Set(nodes)].filter(id => nodeById(id)); zones = [...new Set(zones)].filter(id => zoneById(id));
    const total = nodes.length + zones.length;
    if (total === 0) { S.multi = null; select(null); return; }
    if (total === 1) { S.multi = null; select(nodes.length ? { type: 'node', id: nodes[0] } : { type: 'zone', id: zones[0] }); return; }
    S.sel = null; S.multi = { nodes, zones };
    renderNodes(); renderEdges(); renderZones(); renderInspector(); showTab('props');
    window.SB.bus.emit('selection', null);
  }
  function selectedSets() {
    // what a group move or delete touches: selected nodes and containers plus everything inside selected containers
    const m = S.multi || { nodes: S.sel && S.sel.type === 'node' ? [S.sel.id] : [], zones: S.sel && S.sel.type === 'zone' ? [S.sel.id] : [] };
    const zones = new Set(m.zones), nodes = new Set(m.nodes);
    for (const zid of m.zones) {
      const z = zoneById(zid); if (!z) continue;
      S.model.nodes.forEach(n => { if (zoneContains(z, n)) nodes.add(n.id); });
      S.model.zones.forEach(o => { if (o !== z && o.x >= z.x && o.y >= z.y && o.x + o.w <= z.x + z.w && o.y + o.h <= z.y + z.h) zones.add(o.id); });
    }
    return { nodes: [...nodes], zones: [...zones] };
  }
  function selectAll() {
    if (S.level !== 'logical' || S.mode !== 'topology') return;
    setMulti(S.model.nodes.map(n => n.id), S.model.zones.map(z => z.id));
    toast(`${S.model.nodes.length} components and ${S.model.zones.length} containers selected. Drag one to move all, Del deletes.`);
  }
  function startGroupDrag(w) {
    const g = selectedSets();
    return { type: 'group', sx: w.x, sy: w.y, moved: false, kpos: g.nodes.map(id => ({ id, x: nodeById(id).x, y: nodeById(id).y })), zpos: g.zones.map(id => ({ id, x: zoneById(id).x, y: zoneById(id).y })) };
  }
  svg.addEventListener('pointerdown', ev => {
    if (ev.button === 2) return;
    const roleEl = ev.target.closest('[data-role]');
    const role = roleEl ? roleEl.dataset.role : null;
    const host = ev.target.closest('[data-id]');
    const id = host ? host.dataset.id : null;
    const w = toWorld(ev.clientX, ev.clientY);
    const additive = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    svg.setPointerCapture(ev.pointerId);
    const onEmpty = !role || (role === 'zone' && S.mode !== 'layered' && !ev.target.closest('.zhead'));
    if (ev.button === 1 || spaceDown || (onEmpty && (S.mode !== 'topology' || S.level !== 'logical'))) {
      // middle mouse, Space + drag, or the read-only layered view: pan
      if (onEmpty && ev.button === 0 && !spaceDown) { if (role === 'zone' && host) select({ type: 'zone', id }); else if (!role) select(null); }
      drag = { type: 'pan', sx: ev.clientX, sy: ev.clientY, vx: S.view.x, vy: S.view.y, moved: false };
      svg.classList.add('panning');
      return;
    }
    if (onEmpty) {
      // left drag on empty space or a container body: draw a selection frame
      drag = { type: 'band', x0: w.x, y0: w.y, additive, zoneId: role === 'zone' && host ? id : null, moved: false, rect: mk('rect', { class: 'sel-band', x: w.x, y: w.y, width: 0, height: 0 }, L.temp), base: S.multi ? { nodes: S.multi.nodes.slice(), zones: S.multi.zones.slice() } : S.sel && S.sel.type !== 'edge' ? { nodes: S.sel.type === 'node' ? [S.sel.id] : [], zones: S.sel.type === 'zone' ? [S.sel.id] : [] } : { nodes: [], zones: [] } };
      return;
    }
    if (role === 'handle' && S.mode === 'topology') {
      drag = { type: 'connect', from: id, line: mk('path', { class: 'implicit', d: '', style: 'stroke:#2ad8ca' }, L.temp) };
      return;
    }
    if ((role === 'node' || role === 'zone-head') && additive && S.mode === 'topology') {
      // Ctrl/Shift + click adds or removes one object
      const cur = S.multi ? { nodes: S.multi.nodes.slice(), zones: S.multi.zones.slice() } : { nodes: S.sel && S.sel.type === 'node' ? [S.sel.id] : [], zones: S.sel && S.sel.type === 'zone' ? [S.sel.id] : [] };
      const list = role === 'node' ? cur.nodes : cur.zones;
      const i = list.indexOf(id); if (i >= 0) list.splice(i, 1); else list.push(id);
      setMulti(cur.nodes, cur.zones);
      return;
    }
    if ((role === 'node' || role === 'zone-head') && S.multi && isSel(role === 'node' ? 'node' : 'zone', id) && S.mode === 'topology' && !S.busy) {
      drag = startGroupDrag(w);   // drag one of the selected objects: all of them move
      return;
    }
    if (role === 'node' || role === 'handle') {
      S.multi = null;
      select({ type: 'node', id });
      if (S.mode !== 'topology' || S.busy) return;
      const n = nodeById(id);
      drag = { type: 'node', id, dx: w.x - n.x, dy: w.y - n.y, moved: false };
      return;
    }
    if (role === 'edge') { S.multi = null; select({ type: 'edge', id }); return; }
    if (role === 'zone') { S.multi = null; select({ type: 'zone', id }); return; }
    if (role === 'zone-head' && S.mode === 'topology') {
      S.multi = null;
      select({ type: 'zone', id });
      const z = zoneById(id);
      const kids = S.model.nodes.filter(n => zoneContains(z, n)).map(n => n.id);
      const subz = S.model.zones.filter(o => o !== z && o.x >= z.x && o.y >= z.y && o.x + o.w <= z.x + z.w && o.y + o.h <= z.y + z.h).map(o => o.id);
      drag = { type: 'zone', id, sx: w.x, sy: w.y, kids, subz, orig: JSON.stringify(S.model), moved: false, start: { x: z.x, y: z.y }, kpos: kids.map(k => ({ id: k, x: nodeById(k).x, y: nodeById(k).y })), zpos: subz.map(k => ({ id: k, x: zoneById(k).x, y: zoneById(k).y })) };
      return;
    }
    if (role === 'resize' && S.mode === 'topology') {
      const z = zoneById(id);
      drag = { type: 'resize', id, sx: w.x, sy: w.y, w0: z.w, h0: z.h, moved: false };
    }
  });
  svg.addEventListener('pointermove', ev => {
    if (!drag) return;
    const w = toWorld(ev.clientX, ev.clientY);
    if (drag.type === 'pan') {
      S.view.x = drag.vx + ev.clientX - drag.sx; S.view.y = drag.vy + ev.clientY - drag.sy; drag.moved = true; applyView();
    } else if (drag.type === 'node') {
      const n = nodeById(drag.id);
      if (!drag.moved) { commit(); drag.moved = true; }
      n.x = Math.round((w.x - drag.dx) / 10) * 10; n.y = Math.round((w.y - drag.dy) / 10) * 10;
      renderEdges(); renderNodes();
    } else if (drag.type === 'zone') {
      if (!drag.moved) { commit(); drag.moved = true; }
      const dx = Math.round((w.x - drag.sx) / 10) * 10, dy = Math.round((w.y - drag.sy) / 10) * 10;
      const z = zoneById(drag.id); z.x = drag.start.x + dx; z.y = drag.start.y + dy;
      drag.kpos.forEach(k => { const n = nodeById(k.id); n.x = k.x + dx; n.y = k.y + dy; });
      drag.zpos.forEach(k => { const o = zoneById(k.id); o.x = k.x + dx; o.y = k.y + dy; });
      renderZones(); renderEdges(); renderNodes();
    } else if (drag.type === 'resize') {
      if (!drag.moved) { commit(); drag.moved = true; }
      const z = zoneById(drag.id);
      z.w = Math.max(160, Math.round((drag.w0 + w.x - drag.sx) / 10) * 10); z.h = Math.max(100, Math.round((drag.h0 + w.y - drag.sy) / 10) * 10);
      renderZones();
    } else if (drag.type === 'band') {
      const x = Math.min(drag.x0, w.x), y = Math.min(drag.y0, w.y), bw = Math.abs(w.x - drag.x0), bh = Math.abs(w.y - drag.y0);
      if (bw + bh > 6 / S.view.k) drag.moved = true;
      drag.box = { x, y, w: bw, h: bh };
      drag.rect.setAttribute('x', x); drag.rect.setAttribute('y', y); drag.rect.setAttribute('width', bw); drag.rect.setAttribute('height', bh);
    } else if (drag.type === 'group') {
      if (!drag.moved) { commit(); drag.moved = true; }
      const dx = Math.round((w.x - drag.sx) / 10) * 10, dy = Math.round((w.y - drag.sy) / 10) * 10;
      drag.kpos.forEach(k => { const n = nodeById(k.id); n.x = k.x + dx; n.y = k.y + dy; });
      drag.zpos.forEach(k => { const o = zoneById(k.id); o.x = k.x + dx; o.y = k.y + dy; });
      renderZones(); renderEdges(); renderNodes();
    } else if (drag.type === 'connect') {
      const a = pos(drag.from);
      drag.line.setAttribute('d', `M${a.x} ${a.y}L${w.x} ${w.y}`);
    }
  });
  svg.addEventListener('pointerup', ev => {
    if (!drag) return;
    svg.classList.remove('panning');
    if (drag.type === 'band') {
      drag.rect.remove();
      if (!drag.moved) {
        // a plain click on empty space or a container body
        if (!drag.additive) { S.multi = null; if (drag.zoneId) select({ type: 'zone', id: drag.zoneId }); else select(null); }
      } else {
        const b = drag.box, inBox = (x, y) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
        const nodes = S.model.nodes.filter(n => { const p = pos(n.id); return inBox(p.x, p.y); }).map(n => n.id);
        const zones = S.model.zones.filter(z => inBox(z.x, z.y) && inBox(z.x + z.w, z.y + z.h)).map(z => z.id);
        if (drag.additive) setMulti(drag.base.nodes.concat(nodes), drag.base.zones.concat(zones));
        else setMulti(nodes, zones);
      }
      drag = null;
      return;
    }
    if (drag.type === 'connect') {
      drag.line.remove();
      const t = document.elementFromPoint(ev.clientX, ev.clientY);
      const host = t && t.closest('.node');
      if (host && host.dataset.id !== drag.from) {
        const to = host.dataset.id;
        if (!S.model.edges.some(e => (e.from === drag.from && e.to === to) || (e.from === to && e.to === drag.from))) {
          commit();
          const e = { id: newId('e'), from: drag.from, to, kind: guessEdgeKind(nodeById(drag.from), nodeById(to)), label: '' };
          S.model.edges.push(e);
          S.sel = { type: 'edge', id: e.id };
          afterModelChange();
          animateDraw(e.id);
        }
      }
    } else if (drag.moved && drag.type !== 'pan') {
      afterModelChange();
    }
    drag = null;
  });
  // right-click on an icon: technical view, architecture view, notes
  function ctxMenu(x, y, items) {
    closeCtx();
    const m = document.createElement('div');
    m.id = 'ctxMenu'; m.className = 'ctxmenu';
    m.innerHTML = items.map((it, i) => it === '-' ? '<div class="sep"></div>' : `<button data-i="${i}" ${it.disabled ? 'disabled' : ''}><span>${esc(it.label)}</span>${it.hint ? `<span class="muted">${esc(it.hint)}</span>` : ''}</button>`).join('');
    document.body.appendChild(m);
    const r = m.getBoundingClientRect(), z = Number(document.documentElement.style.zoom || 1);
    m.style.left = Math.min(x / z, window.innerWidth / z - r.width - 6) + 'px';
    m.style.top = Math.min(y / z, window.innerHeight / z - r.height - 6) + 'px';
    m.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { closeCtx(); items[Number(b.dataset.i)].run(); });
  }
  function closeCtx() { const m = $('#ctxMenu'); if (m) m.remove(); }
  window.addEventListener('pointerdown', ev => { if (!ev.target.closest('#ctxMenu')) closeCtx(); }, true);
  window.addEventListener('keydown', ev => { if (ev.key === 'Escape') closeCtx(); });
  svg.addEventListener('contextmenu', ev => {
    ev.preventDefault();
    const host = ev.target.closest('.node');
    if (!host) return;
    const id = host.dataset.id, n = nodeById(id); if (!n) return;
    const inGroup = !!S.multi && S.multi.nodes.includes(id);
    if (!inGroup) select({ type: 'node', id });
    const groupSize = inGroup ? S.multi.nodes.length + S.multi.zones.length : 0;
    const notes = n.notes && n.notes.trim();
    ctxMenu(ev.clientX, ev.clientY, [
      { label: 'Technical view', hint: 'double-click', run: () => window.SB.bus.emit('drill', { to: 'technical', nodeId: id }) },
      { label: 'Architecture view', hint: 'arc42', run: () => window.SB.bus.emit('drill', { to: 'architecture', nodeId: id }) },
      ...(window.SB.layers ? window.SB.layers.azureMenu(id) : []),
      { label: notes ? 'Notes… ✎' : 'Notes… (new)', run: () => window.SB.notes && window.SB.notes.open(id) },
      { label: 'Ask the agent about it', hint: 'Ctrl+J', run: () => window.SB.agent && window.SB.agent.explain(id) },
      '-',
      { label: inGroup ? `Delete ${groupSize} selected objects` : 'Delete', hint: 'Del', disabled: S.mode !== 'topology', run: () => deleteSelection() }
    ]);
  });
  // Ctrl + mouse wheel anywhere: zoom the whole UI (for 4K screens); the level is remembered
  let zoomWheelAt = 0;
  window.addEventListener('wheel', ev => {
    if (!ev.ctrlKey) return;
    ev.preventDefault();
    const now = performance.now(); if (now - zoomWheelAt < 90) return; zoomWheelAt = now;
    window.SB.host.uiZoom(ev.deltaY < 0 ? 'in' : 'out');
  }, { passive: false });
  let zoomToasts = 0;
  window.SB.host.onZoom(f => { if (zoomToasts++ > 0) toast(`UI zoom ${Math.round(f * 100)} %`); setTimeout(() => fit(), 50); });

  // resizable side panels (widths remembered)
  (function panels() {
    const saved = (() => { try { return JSON.parse(localStorage.getItem('sbsim.panels') || '{}'); } catch (e) { return {}; } })();
    const root = document.documentElement;
    // the map and the documents keep at least STAGE_MIN pixels, whatever the panels or the UI zoom do
    const STAGE_MIN = 560;
    const zoomOf = () => Number(root.style.zoom || 1);
    function maxWidth(which) {
      const other = which === 'pal' ? $('#inspector') : $('#palette');
      const avail = window.innerWidth / zoomOf() - (other ? other.getBoundingClientRect().width / zoomOf() : 0) - STAGE_MIN;
      return Math.max(180, Math.min(900, Math.floor(avail)));
    }
    function clampPanels() {
      let changed = false;
      ['insp', 'pal'].forEach(which => {
        const el = which === 'pal' ? $('#palette') : $('#inspector'); if (!el) return;
        const w = el.getBoundingClientRect().width / zoomOf(), max = maxWidth(which);
        if (w > max + 1) { root.style.setProperty(which === 'pal' ? '--pal-w' : '--insp-w', max + 'px'); saved[which] = max; changed = true; }
      });
      if (changed) { try { localStorage.setItem('sbsim.panels', JSON.stringify(saved)); } catch (e) { /* ignore */ } fit(); }
    }
    window.addEventListener('resize', () => requestAnimationFrame(clampPanels));
    setTimeout(clampPanels, 0);
    window.SB.bus.on('appearance:changed', () => setTimeout(clampPanels, 50));
    if (saved.pal) root.style.setProperty('--pal-w', saved.pal + 'px');
    if (saved.insp) root.style.setProperty('--insp-w', saved.insp + 'px');
    $$('.resizer').forEach(h => {
      h.addEventListener('pointerdown', ev => {
        ev.preventDefault(); h.setPointerCapture(ev.pointerId); h.classList.add('on');
        const which = h.dataset.panel, el = which === 'pal' ? $('#palette') : $('#inspector');
        const startX = ev.clientX, startW = el.getBoundingClientRect().width / (Number(root.style.zoom || 1));
        const move = e => {
          const dx = (e.clientX - startX) / (Number(root.style.zoom || 1));
          const w = Math.round(Math.min(maxWidth(which), Math.max(180, which === 'pal' ? startW + dx : startW - dx)));
          root.style.setProperty(which === 'pal' ? '--pal-w' : '--insp-w', w + 'px'); saved[which] = w;
        };
        const up = () => { h.classList.remove('on'); h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); try { localStorage.setItem('sbsim.panels', JSON.stringify(saved)); } catch (e) { /* ignore */ } fit(); };
        h.addEventListener('pointermove', move); h.addEventListener('pointerup', up);
      });
      h.addEventListener('dblclick', () => { const w = h.dataset.panel; delete saved[w]; root.style.removeProperty(w === 'pal' ? '--pal-w' : '--insp-w'); try { localStorage.setItem('sbsim.panels', JSON.stringify(saved)); } catch (e) { /* ignore */ } fit(); });
    });
  })();

  svg.addEventListener('dblclick', ev => {
    const host = ev.target.closest('.node');
    if (host) { select({ type: 'node', id: host.dataset.id }); window.SB.bus.emit('drill', { to: 'technical', nodeId: host.dataset.id }); }
  });
  svg.addEventListener('wheel', ev => {
    if (ev.ctrlKey) return; // Ctrl + wheel zooms the whole UI (handled on window)
    ev.preventDefault();
    if (ev.shiftKey) { S.view.x -= (ev.deltaY || ev.deltaX); applyView(); return; }
    const r = svg.getBoundingClientRect();
    const mx = ev.clientX - r.left, my = ev.clientY - r.top;
    const dy = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaY;
    const k = Math.min(4, Math.max(0.15, S.view.k * Math.pow(1.0018, -dy)));
    S.view.x = mx - (mx - S.view.x) * (k / S.view.k); S.view.y = my - (my - S.view.y) * (k / S.view.k); S.view.k = k;
    applyView();
  }, { passive: false });
  svg.addEventListener('mouseover', ev => {
    if (S.mode !== 'layered') return;
    const host = ev.target.closest('.node');
    $$('.pillar').forEach(p => p.classList.remove('hot'));
    if (host) { const n = nodeById(host.dataset.id); (compOf(n).pillars || []).forEach(pid => { const p = $(`.pillar[data-pillar="${pid}"]`); if (p) p.classList.add('hot'); }); }
  });

  function guessEdgeKind(a, b) {
    const ks = [a.kind, b.kind];
    if (ks.includes('privateendpoint') && ks.some(k => ['foundry', 'aisearch', 'storage', 'cosmos', 'sql', 'keyvault'].includes(k))) return 'private link';
    if (ks.includes('loganalytics') || ks.includes('sentinel')) return 'logs';
    if (ks.includes('entra') || ks.includes('ca') || ks.includes('pim') || ks.includes('managedid')) return ks.includes('adds') ? 'sync' : 'identity';
    return 'traffic';
  }

  function select(sel) {
    S.sel = sel;
    if (sel) S.multi = null;
    renderNodes(); renderEdges(); renderZones();
    renderInspector();
    if (sel) showTab('props');
    window.SB.bus.emit('selection', sel);
  }

  // drop from palette
  const stage = $('#stage');
  stage.addEventListener('dragover', ev => { ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; });
  stage.addEventListener('drop', ev => {
    ev.preventDefault();
    const data = ev.dataTransfer.getData('text/plain');
    if (!data) return;
    if (S.mode !== 'topology') { toast('Switch to Topology view to add components.'); return; }
    const w = toWorld(ev.clientX, ev.clientY);
    const [type, kind] = data.split(':');
    commit();
    if (type === 'zone') {
      const zc = C.ZONE_BY_KIND[kind];
      const z = { id: newId('z'), kind, x: Math.round((w.x - 180) / 10) * 10, y: Math.round((w.y - 20) / 10) * 10, w: 380, h: 250, label: zc.label, props: C.defaultProps(zc.props) };
      S.model.zones.push(z); S.sel = { type: 'zone', id: z.id };
    } else {
      const n = addNode(kind, Math.round(w.x / 10) * 10, Math.round(w.y / 10) * 10);
      S.sel = { type: 'node', id: n.id };
      popNode(n.id);
    }
    afterModelChange();
  });
  function addNode(kind, x, y, label, props, id) {
    const c = C.COMP_BY_KIND[kind];
    const n = { id: id && !nodeById(id) ? id : newId(kind + '-'), kind, x, y, label: label || c.label, props: Object.assign(C.defaultProps(c.props), props || {}) };
    S.model.nodes.push(n);
    return n;
  }
  function freeSpot(x, y) {
    const ok = (px, py) => !S.model.nodes.some(n => Math.abs(n.x - px) < 110 && Math.abs(n.y - py) < 100);
    if (ok(x, y)) return { x, y };
    for (let r = 1; r < 12; r++) for (let a = 0; a < 8; a++) {
      const px = Math.round((x + Math.cos(a * Math.PI / 4) * r * 130) / 10) * 10, py = Math.round((y + Math.sin(a * Math.PI / 4) * r * 110) / 10) * 10;
      if (ok(px, py)) return { x: px, y: py };
    }
    return { x: x + 140, y };
  }

  // keyboard
  window.addEventListener('keydown', ev => {
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName);
    if (ev.ctrlKey && ev.key.toLowerCase() === 's') { ev.preventDefault(); runAct('save'); return; }
    if (ev.ctrlKey && ev.key.toLowerCase() === 'o') { ev.preventDefault(); runAct('open'); return; }
    if (ev.ctrlKey && ev.key.toLowerCase() === 'k') { ev.preventDefault(); runAct('search'); return; }
    if (!window.host.isElectron && ev.ctrlKey && ['+', '=', '-', '0'].includes(ev.key)) { ev.preventDefault(); window.SB.host.uiZoom(ev.key === '-' ? 'out' : ev.key === '0' ? 'reset' : 'in'); return; }
    if (typing) return;
    if (ev.key === ' ' && S.level === 'logical' && (document.activeElement === document.body || svg.contains(document.activeElement))) { ev.preventDefault(); if (!spaceDown) { spaceDown = true; svg.classList.add('space-pan'); } return; }
    if (ev.ctrlKey && ev.key.toLowerCase() === 'a') { if (S.level === 'logical' && S.mode === 'topology') { ev.preventDefault(); selectAll(); } return; }
    if (ev.key.startsWith('Arrow') && (S.multi || (S.sel && S.sel.type !== 'edge')) && S.level === 'logical' && S.mode === 'topology' && !S.busy) {
      ev.preventDefault();
      const step = ev.shiftKey ? 50 : 10, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[ev.key];
      const g = selectedSets();
      if (!ev.repeat || !S._nudging) commit();
      S._nudging = true; clearTimeout(S._nudgeT); S._nudgeT = setTimeout(() => { S._nudging = false; }, 600);
      g.nodes.forEach(id => { const n = nodeById(id); n.x += d[0]; n.y += d[1]; });
      g.zones.forEach(id => { const z = zoneById(id); z.x += d[0]; z.y += d[1]; });
      afterModelChange(true);
      return;
    }
    if (ev.key === 'Escape') { stopAnimations(); S.multi = null; select(null); }
    else if ((ev.key === 'Delete' || ev.key === 'Backspace') && (S.sel || S.multi)) deleteSelection();
    else if (ev.ctrlKey && ev.key.toLowerCase() === 'z') undo();
    else if (ev.ctrlKey && ev.key.toLowerCase() === 'y') redo();
    else if (ev.key.toLowerCase() === 'f') fit();
    else if (ev.key.toLowerCase() === 'l' && S.level === 'logical') setMode(S.mode === 'layered' ? 'topology' : 'layered');
    else if (ev.key.toLowerCase() === 'm') runAct('levelmap');
    else if (ev.key.toLowerCase() === 'o' && !ev.ctrlKey && !ev.altKey && S.level === 'logical') runAct('organize');
  });
  window.addEventListener('keyup', ev => { if (ev.key === ' ') { spaceDown = false; svg.classList.remove('space-pan'); } });
  window.addEventListener('blur', () => { spaceDown = false; svg.classList.remove('space-pan'); });
  function deleteSelection() {
    if (S.mode !== 'topology') return;
    if (S.multi) {
      // one undo step for the whole group; containers are removed, their contents only if selected too
      commit();
      const nodes = new Set(S.multi.nodes), zones = new Set(S.multi.zones);
      S.model.nodes = S.model.nodes.filter(n => !nodes.has(n.id));
      S.model.edges = S.model.edges.filter(e => !nodes.has(e.from) && !nodes.has(e.to));
      S.model.zones = S.model.zones.filter(z => !zones.has(z.id));
      toast(`Deleted ${nodes.size} components and ${zones.size} containers. Ctrl+Z restores them.`);
      S.multi = null; S.sel = null; afterModelChange();
      return;
    }
    if (!S.sel) return;
    commit();
    const { type, id } = S.sel;
    if (type === 'node') { S.model.nodes = S.model.nodes.filter(n => n.id !== id); S.model.edges = S.model.edges.filter(e => e.from !== id && e.to !== id); }
    if (type === 'zone') S.model.zones = S.model.zones.filter(z => z.id !== id);
    if (type === 'edge') S.model.edges = S.model.edges.filter(e => e.id !== id);
    S.sel = null; afterModelChange();
  }

  function fit() {
    const pts = [];
    S.model.nodes.forEach(n => { const p = pos(n.id); pts.push([p.x - 70, p.y - 50], [p.x + 70, p.y + 70]); });
    if (S.mode === 'topology') S.model.zones.forEach(z => pts.push([z.x, z.y], [z.x + z.w, z.y + z.h]));
    else if (layout) { pts.push([BAND_X0 - 40, 0], [layout.pillarX + C.PILLARS.length * 82 + 20, 9 * BAND_H]); }
    if (!pts.length) { S.view = { x: 300, y: 120, k: 1 }; applyView(); return; }
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
    const r = svg.getBoundingClientRect();
    const k = Math.min(1.4, Math.max(0.2, Math.min((r.width - 60) / (maxx - minx), (r.height - 60) / (maxy - miny))));
    S.view.k = k; S.view.x = (r.width - (maxx - minx) * k) / 2 - minx * k; S.view.y = (r.height - (maxy - miny) * k) / 2 - miny * k;
    applyView();
  }
  function zoomBy(f) { const r = svg.getBoundingClientRect(); const mx = r.width / 2, my = r.height / 2; const k = Math.min(4, Math.max(0.15, S.view.k * f)); S.view.x = mx - (mx - S.view.x) * (k / S.view.k); S.view.y = my - (my - S.view.y) * (k / S.view.k); S.view.k = k; applyView(); }

  // ---------------------------------------------------------------- palette
  function buildPalette(filter) {
    const f = (filter || '').toLowerCase();
    let html = '';
    for (const [catId, cat] of Object.entries(C.CATEGORIES)) {
      if (catId === 'zone') continue;
      const items = C.COMPONENTS.filter(c => c.cat === catId && (!f || c.label.toLowerCase().includes(f) || c.kind.includes(f)));
      if (!items.length) continue;
      html += `<div class="cat-head"><span class="dot" style="background:${cat.color}"></span>${cat.name}</div><div class="cat-items">`;
      html += items.map(c => `<div class="pal-item" draggable="true" data-drag="node:${c.kind}" title="Layer ${c.layer}: ${esc(C.LAYERS[c.layer].name)}">${I.tileHtml(c, 30)}<span class="name">${esc(c.label)}</span><span class="layer">L${c.layer}</span></div>`).join('');
      html += '</div>';
    }
    const zs = C.ZONES.filter(z => !f || z.label.toLowerCase().includes(f));
    if (zs.length) {
      html += `<div class="cat-head"><span class="dot" style="background:#475569"></span>Containers (scopes)</div><div class="cat-items">`;
      html += zs.map(z => `<div class="pal-item" draggable="true" data-drag="zone:${z.kind}"><span class="zone-swatch" style="border-color:${z.color};background:${z.color}22"></span><span class="name">${esc(z.label)}</span><span class="layer">L${z.layer}</span></div>`).join('');
      html += '</div>';
    }
    $('#paletteList').innerHTML = html;
  }
  $('#paletteList').addEventListener('dragstart', ev => { const it = ev.target.closest('[data-drag]'); if (it) ev.dataTransfer.setData('text/plain', it.dataset.drag); });
  $('#paletteList').addEventListener('click', ev => { const h = ev.target.closest('.cat-head'); if (h) h.classList.toggle('collapsed'); });
  $('#paletteSearch').addEventListener('input', ev => buildPalette(ev.target.value));

  // ---------------------------------------------------------------- inspector
  function showTab(t) {
    $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    $$('.tabpane').forEach(p => p.classList.toggle('on', p.id === 'tab-' + t));
  }
  $$('.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

  function propControl(def, val, scope) {
    const id = `pp-${scope}-${def.key}`;
    if (def.type === 'bool') return `<div class="check"><span>${esc(def.label)}</span><label class="switch"><input type="checkbox" data-prop="${def.key}" data-ptype="bool" ${val ? 'checked' : ''}><span></span></label></div>`;
    if (def.type === 'select') return `<div class="field"><label for="${id}">${esc(def.label)}</label><select id="${id}" data-prop="${def.key}" data-ptype="select">${def.options.map(o => `<option ${o === val ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></div>`;
    if (def.type === 'number') return `<div class="field"><label for="${id}">${esc(def.label)}</label><input id="${id}" type="number" data-prop="${def.key}" data-ptype="number" value="${esc(val)}"></div>`;
    return `<div class="field"><label for="${id}">${esc(def.label)}</label><input id="${id}" type="text" data-prop="${def.key}" data-ptype="text" value="${esc(val)}"></div>`;
  }
  function pillarChips(ids) {
    return (ids || []).map(id => { const p = C.PILLARS.find(x => x.id === id); return `<span class="chip" style="border-color:${p.color};color:${p.color}">${p.name}</span>`; }).join('');
  }
  function renderInspector() {
    const el = $('#tab-props');
    const sel = S.sel;
    if (S.multi) {
      const nn = S.multi.nodes.length, zz = S.multi.zones.length;
      const inner = S.model.edges.filter(e => S.multi.nodes.includes(e.from) && S.multi.nodes.includes(e.to)).length;
      const kinds = {};
      S.multi.nodes.forEach(id => { const c = compOf(nodeById(id)); kinds[c.label] = (kinds[c.label] || 0) + 1; });
      el.innerHTML = `<div class="p-title">${nn + zz} objects selected</div>
        <div class="p-sub" style="margin:4px 0 12px">${nn} components · ${zz} containers · ${inner} connections between them</div>
        <div class="row node-actions"><button id="m-del" class="danger">Delete selection</button><button id="m-clear">Clear selection</button></div>
        <div class="section-title">Selected components</div>
        <div class="muted" style="line-height:1.7">${Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${esc(k)}${v > 1 ? ` <b>×${v}</b>` : ''}`).join(' · ') || '–'}</div>
        <div class="section-title">Selection</div>
        <div class="muted" style="line-height:1.8">Drag one of the selected objects to move all of them · <span class="kbd">←</span><span class="kbd">→</span><span class="kbd">↑</span><span class="kbd">↓</span> nudge (Shift: larger steps) · <span class="kbd">Del</span> delete · <span class="kbd">Ctrl</span>/<span class="kbd">Shift</span> + click adds or removes one · <span class="kbd">Esc</span> clears</div>`;
      $('#m-del').onclick = () => deleteSelection();
      $('#m-clear').onclick = () => { S.multi = null; select(null); };
      if (window.SB.econUI && S.multi.nodes.length) window.SB.econUI.inspectorMulti(el, S.multi.nodes.slice());
      return;
    }
    if (!sel) {
      const n = S.model.nodes.length, z = S.model.zones.length, e = S.model.edges.length;
      el.innerHTML = `<div class="p-title">${esc(S.scenario ? S.scenario.name : 'Architecture')}</div>
        <div class="p-sub" style="margin:4px 0 12px">${n} components · ${z} containers · ${e} connections</div>
        <div class="muted" style="line-height:1.5">${esc(S.scenario ? S.scenario.description : '')}</div>
        <div class="section-title">How to use</div>
        <div class="muted" style="line-height:1.6">1. Drag components or containers from the left.<br>2. Hover a component and drag its <b style="color:#2ad8ca">●</b> handle onto another to connect.<br>3. Change settings here (public access, MFA, region…).<br>4. <b>Simulate</b> runs traffic and attacks; <b>AI validate</b> lets the LLM judge.<br>5. <b>Layered</b> shows the bottom-up view with the five pillars.<br>6. Double-click a component to drill down to its technical sheet; the <b>Architecture</b> level shows the arc42 view.<br>7. Drag on empty space to select several objects; <b>Space</b> + drag or the middle mouse button pans.</div>
        <div class="section-title">Connection types</div>
        <div id="legendHost">${window.SB.lines ? window.SB.lines.legendHtml() : ''}</div>
        <div class="section-title">Shortcuts</div>
        <div class="muted" style="line-height:1.9"><span class="kbd">Ctrl+A</span> select all · <span class="kbd">L</span> layered view · <span class="kbd">P</span> presentation · <span class="kbd">F</span> fit · <span class="kbd">Del</span> delete · <span class="kbd">Ctrl+Z</span>/<span class="kbd">Ctrl+Y</span> undo/redo · <span class="kbd">Esc</span> stop animation</div>`;
      if (window.SB.lines) window.SB.lines.bindLegend($('#legendHost'));
      return;
    }
    if (sel.type === 'node') {
      const n = nodeById(sel.id); if (!n) return;
      const c = compOf(n);
      const related = S.findings.concat(S.aiFindings).filter(f => (f.nodes || []).includes(n.id));
      el.innerHTML = `<div class="p-head">${I.tileHtml(c, 46)}<div><div class="p-title">${esc(n.label)}</div><div class="p-sub">${esc(c.label)} · Layer ${c.layer}: ${esc(C.LAYERS[c.layer].name)}</div></div></div>
        <div class="row node-actions"><button id="p-tech2">Technical view</button><button id="p-arch2">Architecture view</button><button id="p-notes">${n.notes && n.notes.trim() ? 'Notes ✎' : 'Notes +'}</button></div>
        <div class="chips">${pillarChips(c.pillars)}</div>
        ${n.notes && n.notes.trim() && window.SB.notes ? `<div class="notes-preview">${window.SB.notes.render(n.notes)}</div>` : ''}
        <div class="field"><label for="p-label">Label</label><input id="p-label" type="text" value="${esc(n.label)}"></div>
        ${n.kind === 'custom' ? customBoxFields(n) : ''}
        ${c.props.map(p => propControl(p, n.props[p.key], n.id)).join('') || (n.kind === 'custom' ? '' : '<div class="muted">No settings for this component.</div>')}
        ${extraPropsHtml(n)}
        ${related.length ? `<div class="section-title">Findings on this component</div>${related.map(findingHtml).join('')}` : ''}
        <div class="row" style="margin-top:14px"><button class="danger" id="p-del">Delete</button></div>`;
      bindProps(el, n);
      bindCustom(el, n);
      $('#p-tech2').onclick = () => window.SB.bus.emit('drill', { to: 'technical', nodeId: n.id });
      $('#p-arch2').onclick = () => window.SB.bus.emit('drill', { to: 'architecture', nodeId: n.id });
      $('#p-notes').onclick = () => window.SB.notes && window.SB.notes.open(n.id);
      if (window.SB.notes) window.SB.notes.bindLinks(el);
      if (window.SB.econUI) window.SB.econUI.inspectorExtra(el, n.id);
    } else if (sel.type === 'zone') {
      const z = zoneById(sel.id); if (!z) return;
      const zc = C.ZONE_BY_KIND[z.kind];
      el.innerHTML = `<div class="p-head"><span class="zone-swatch" style="width:46px;height:36px;border-color:${zc.color};background:${zc.color}22"></span><div><div class="p-title">${esc(z.label)}</div><div class="p-sub">${esc(zc.label)} · Layer ${zc.layer}</div></div></div>
        <div class="field"><label for="p-label">Label</label><input id="p-label" type="text" value="${esc(z.label)}"></div>
        ${zc.props.map(p => propControl(p, z.props[p.key], z.id)).join('')}
        <div class="muted" style="margin:8px 0">Components inside this rectangle belong to it. Drag the header to move it with its content; drag the corner to resize.</div>
        <div class="row"><button class="danger" id="p-del">Delete container</button></div>`;
      bindProps(el, z);
    } else if (sel.type === 'edge') {
      const e = S.model.edges.find(x => x.id === sel.id); if (!e) return;
      el.innerHTML = `<div class="p-title">Connection</div><div class="p-sub" style="margin-bottom:12px">${esc(nodeById(e.from)?.label)} → ${esc(nodeById(e.to)?.label)}</div>
        <div class="field"><label for="p-ekind">Type</label><select id="p-ekind">${allKinds().map(k => `<option value="${esc(k)}" ${k === (e.kind || 'traffic') ? 'selected' : ''}>${esc(styleOf(k).name)}${styleOf(k).builtin ? '' : ' (custom)'}</option>`).join('')}</select></div>
        <div class="field"><label for="p-label">Label</label><input id="p-label" type="text" value="${esc(e.label)}"></div>
        <div class="field"><label for="p-eflow">Animation (start → end)</label><select id="p-eflow"><option value="">${styleOf(e.kind).flow ? 'Line type default (flow)' : 'Off'}</option><option value="forward">Flow from start to end</option><option value="backward">Flow from end to start</option><option value="off">Always off</option></select></div>
        <div class="row" style="margin-top:6px"><button id="p-eplay">▶ Play start → end</button><button id="p-eswap" title="Swap start and end">⇄ Swap direction</button><button id="p-etypes">Line types…</button></div>
        <div class="muted" style="margin:8px 0">Traffic, private link and peering carry packets in the simulation; identity, logs and sync are relationships. Custom types behave like the kind chosen in their definition.</div>
        <div class="row"><button class="danger" id="p-del">Delete connection</button></div>`;
      $('#p-eflow').value = e.flow || '';
      $('#p-eflow').addEventListener('change', ev => { commit(); if (ev.target.value) e.flow = ev.target.value; else delete e.flow; afterModelChange(); });
      $('#p-eplay').onclick = () => playEdges([e.id]);
      $('#p-eswap').onclick = () => { commit(); const f = e.from; e.from = e.to; e.to = f; afterModelChange(); renderInspector(); };
      $('#p-etypes').onclick = () => window.SB.lines && window.SB.lines.typesDialog();
      $('#p-ekind').addEventListener('change', ev => { commit(); e.kind = ev.target.value; afterModelChange(); });
      $('#p-label').addEventListener('change', ev => { commit(); e.label = ev.target.value; afterModelChange(); });
      $('#p-del').addEventListener('click', deleteSelection);
    }
  }
  // ---------------------------------------------------------------- custom boxes and free properties
  const LAYER_OPTS = () => C.LAYERS.map((l, i) => `<option value="${i}">L${i} · ${esc(l.name)}</option>`).join('');
  function customBoxFields(n) {
    const lk = n.look || {};
    const icons = Object.keys(I.GLYPHS).sort();
    return `<div class="grid2"><div class="field"><label for="cb-type">Type name</label><input id="cb-type" type="text" placeholder="e.g. Website, ERP, Partner API" value="${esc(lk.type || '')}"></div>
      <div class="field"><label for="cb-layer">Layer</label><select id="cb-layer">${LAYER_OPTS()}</select></div>
      <div class="field"><label for="cb-icon">Icon</label><select id="cb-icon">${icons.map(k => `<option ${k === (lk.icon || 'cube') ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
      <div class="field"><label for="cb-color">Colour</label><input id="cb-color" type="color" value="${esc(/^#[0-9a-f]{6}$/i.test(lk.color || '') ? lk.color : '#64748b')}"></div></div>
      <div class="field"><label for="cb-desc">Description (shown on the technical sheet)</label><textarea id="cb-desc" rows="3" placeholder="What is this box, what does it do?">${esc(lk.desc || '')}</textarea></div>`;
  }
  function extraPropsHtml(n) {
    const rows = Array.isArray(n.extra) ? n.extra : [];
    return `<div class="section-title">Own properties <span class="spacer"></span><button class="linkbtn" id="xp-add">+ add</button></div>
      <div id="xp-rows">${rows.map((r, i) => `<div class="xp-row"><input type="text" data-xk="${i}" value="${esc(r.key)}" placeholder="Property"><input type="text" data-xv="${i}" value="${esc(r.value)}" placeholder="Value"><button class="icon" data-xdel="${i}" title="Remove">✕</button></div>`).join('') || '<div class="muted" style="font-size:12px">Free key/value pairs, e.g. Owner, SLA, URL, cost centre.</div>'}</div>`;
  }
  function bindCustom(el, n) {
    if (n.kind === 'custom') {
      const lk = n.look = n.look || {};
      const set = (k, v) => { commit(); lk[k] = v; afterModelChange(); };
      const ly = el.querySelector('#cb-layer'); if (ly) ly.value = String(Number.isInteger(lk.layer) ? lk.layer : 4);
      el.querySelector('#cb-type').addEventListener('change', ev => set('type', ev.target.value.trim()));
      ly.addEventListener('change', ev => set('layer', Number(ev.target.value)));
      el.querySelector('#cb-icon').addEventListener('change', ev => set('icon', ev.target.value));
      el.querySelector('#cb-color').addEventListener('change', ev => set('color', ev.target.value));
      el.querySelector('#cb-desc').addEventListener('change', ev => set('desc', ev.target.value));
    }
    const rows = () => (n.extra = Array.isArray(n.extra) ? n.extra : []);
    el.querySelector('#xp-add').onclick = () => { commit(); rows().push({ key: '', value: '' }); afterModelChange(); renderInspector(); const k = el.querySelector(`[data-xk="${rows().length - 1}"]`); if (k) k.focus(); };
    el.querySelectorAll('[data-xk]').forEach(inp => inp.addEventListener('change', () => { commit(); rows()[Number(inp.dataset.xk)].key = inp.value.trim(); afterModelChange(); }));
    el.querySelectorAll('[data-xv]').forEach(inp => inp.addEventListener('change', () => { commit(); rows()[Number(inp.dataset.xv)].value = inp.value; afterModelChange(); }));
    el.querySelectorAll('[data-xdel]').forEach(b => b.onclick = () => { commit(); rows().splice(Number(b.dataset.xdel), 1); afterModelChange(); renderInspector(); });
  }
  function bindProps(el, obj) {
    const lbl = el.querySelector('#p-label');
    lbl.addEventListener('change', () => { commit(); obj.label = lbl.value || obj.label; afterModelChange(); });
    el.querySelectorAll('[data-prop]').forEach(inp => inp.addEventListener('change', () => {
      commit();
      const t = inp.dataset.ptype;
      obj.props[inp.dataset.prop] = t === 'bool' ? inp.checked : t === 'number' ? Number(inp.value) : inp.value;
      afterModelChange();
      if (obj.kind && nodeById(obj.id)) flashNode(obj.id);
    }));
    el.querySelector('#p-del').addEventListener('click', deleteSelection);
    bindFindingButtons(el);
  }

  function findingHtml(f) {
    const pil = C.PILLARS.find(p => p.id === f.pillar);
    return `<div class="finding ${f.severity}" data-fid="${f.id}">
      <div class="f-top"><span class="sev ${f.severity}">${f.severity}</span><span class="src ${f.source === 'ai' ? 'ai' : ''}">${f.source === 'ai' ? 'AI judge' : 'Rule engine'}</span>${pil ? `<span class="chip" style="border-color:${pil.color};color:${pil.color};padding:0 6px">${pil.name}</span>` : ''}</div>
      <div class="f-title">${esc(f.title)}</div><div class="f-detail">${esc(f.detail)}</div>
      <div class="f-actions">${(f.path && f.path.length > 1) ? '<button data-fact="show">▶ Replay attack</button>' : (f.nodes && f.nodes.length ? '<button data-fact="locate">Locate</button>' : '')}${f.fix ? '<button data-fact="fix" class="primary">Fix it</button>' : ''}</div></div>`;
  }
  function bindFindingButtons(root) {
    root.querySelectorAll('.finding button').forEach(b => b.addEventListener('click', async ev => {
      ev.stopPropagation();
      const fid = b.closest('.finding').dataset.fid;
      const f = S.findings.concat(S.aiFindings).find(x => x.id === fid);
      if (!f) return;
      if (b.dataset.fact === 'fix') await applyFix(f);
      else if (b.dataset.fact === 'show') { stopAnimations(); const tok = S.token; await playAttack(f, tok); }
      else if (b.dataset.fact === 'locate') f.nodes.forEach(id => flashNode(id));
    }));
  }
  function renderFindings() {
    const el = $('#tab-findings');
    const all = S.aiFindings.concat(S.findings);
    const lxf = window.SB.layers ? window.SB.layers.findings() : [];
    const bad = all.concat(lxf).filter(f => f.severity === 'critical' || f.severity === 'high').length;
    $('#findCount').textContent = all.length + lxf.length; $('#findCount').classList.toggle('bad', bad > 0);
    if (!all.length && lxf.length) { el.innerHTML = window.SB.layers.findingsHtml(); window.SB.layers.bindFindings(el); return; }
    if (!all.length) { el.innerHTML = `<div class="empty">No findings. ${S.model.nodes.length ? 'Run <b>Simulate</b> to animate traffic, or <b>AI validate</b> for an independent judgement.' : 'Add components to start.'}</div>`; return; }
    let html = '';
    if (S.aiResult) html += `<div class="ai-box" style="margin-bottom:12px"><div class="verdict-big ${S.aiResult.verdict}">AI VERDICT: ${S.aiResult.verdict === 'pass' ? 'SIMULATION PASSED' : 'SIMULATION FAILED'}</div><div class="muted" style="margin-top:4px">Score ${S.aiResult.score}/100 · ${esc(S.aiResult.summary || '')}</div></div>`;
    if (S.aiFindings.length) html += `<div class="section-title">AI judge</div>` + S.aiFindings.map(findingHtml).join('');
    if (S.findings.length) html += `<div class="section-title">Rule engine (live)</div>` + S.findings.map(findingHtml).join('');
    html += `<div class="row" style="margin-top:6px"><button id="fixAll">Fix all rule-engine findings</button></div>`;
    if (lxf.length) html += window.SB.layers.findingsHtml();
    el.innerHTML = html;
    bindFindingButtons(el);
    if (lxf.length) window.SB.layers.bindFindings(el);
    $('#fixAll').addEventListener('click', async () => {
      for (let guard = 0; guard < 40; guard++) {
        const f = EN.analyze(S.model).findings.find(x => x.fix && !(x.fix.type === 'add' && x._skip));
        if (!f) break;
        const before = JSON.stringify(S.model);
        await applyFix(f, true); await sleep(260);
        if (JSON.stringify(S.model) === before) break;
      }
      toast('All fixable findings applied.', 'good');
    });
  }

  function updateStatus() {
    const r = EN.analyze(S.model);
    const ai = S.aiResult;
    const score = ai ? ai.score : r.score;
    const ring = $('#scoreRing');
    ring.style.strokeDashoffset = (94.2 * (1 - score / 100)).toFixed(1);
    ring.style.stroke = score >= 85 ? '#22c55e' : score >= 60 ? '#f59e0b' : '#ef4444';
    $('#scoreVal').textContent = S.model.nodes.length ? score : '–';
    const v = $('#verdict');
    if (ai) { v.textContent = 'AI: ' + (ai.verdict === 'pass' ? 'PASSED' : 'FAILED'); v.className = 'verdict ' + ai.verdict; }
    else if (S.simulated) { v.textContent = r.passed ? 'Simulation passed' : 'Simulation failed'; v.className = 'verdict ' + (r.passed ? 'pass' : 'fail'); }
    else { v.textContent = 'not simulated'; v.className = 'verdict'; }
    const cnt = s => r.findings.filter(f => f.severity === s).length;
    $('#sevCounts').innerHTML = `<span style="color:#ef4444">● ${cnt('critical')} critical</span><span style="color:#f97316">● ${cnt('high')} high</span><span style="color:#eab308">● ${cnt('medium')} medium</span><span style="color:#60a5fa">● ${cnt('low')} low</span>`;
    renderFindings();
  }

  // ---------------------------------------------------------------- effects & animation
  function toast(msg, kind) {
    const t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.textContent = msg;
    $('#toasts').appendChild(t); setTimeout(() => { t.style.transition = 'opacity .4s'; t.style.opacity = 0; setTimeout(() => t.remove(), 400); }, 3600);
  }
  // banners: results hide themselves (longer text stays longer, the mouse over the banner keeps it);
  // progress messages ({ sticky: true }) stay until the next banner replaces them. ✕ or Esc close any banner.
  let bannerT = null;
  function banner(kind, title, text, opts) {
    const b = $('#banner');
    clearTimeout(bannerT); bannerT = null;
    if (!kind) { b.classList.add('hidden'); return; }
    b.className = 'banner ' + kind;
    const icon = kind === 'breach' ? '⚠' : kind === 'ok' ? '✔' : '◆';
    b.innerHTML = `<button class="b-close" title="Close (Esc)" aria-label="Close">✕</button><div class="b-title"><span>${icon}</span>${esc(title)}</div>${text ? `<div class="b-text">${esc(text)}</div>` : ''}`;
    b.querySelector('.b-close').onclick = () => banner(null);
    if (opts && opts.sticky) return;
    const ms = Math.min(16000, 6000 + String(title || '').length * 40 + String(text || '').length * 35);
    const arm = wait => { bannerT = setTimeout(() => { if (b.matches(':hover')) arm(1500); else banner(null); }, wait); };
    arm(ms);
  }
  function nodeEl(id) { return els.nodes.get(id); }
  function flashNode(id) { const g = nodeEl(id); if (!g) return; g.classList.remove('flash'); void g.getBBox(); g.classList.add('flash'); setTimeout(() => g.classList.remove('flash'), 950); }
  function popNode(id) { requestAnimationFrame(() => { const g = nodeEl(id); if (!g) return; g.classList.add('veiled'); requestAnimationFrame(() => requestAnimationFrame(() => g.classList.remove('veiled'))); }); }
  // draws each connection from its start to its end and sends a packet along it
  async function playEdges(ids, gap) {
    const tok = S.token;
    ids.forEach((id, i) => setTimeout(() => {
      if (tok !== S.token) return;
      const e = S.model.edges.find(x => x.id === id); if (!e || !nodeById(e.from) || !nodeById(e.to)) return;
      animateDraw(id);
      const g = curve(pos(e.from), pos(e.to));
      setTimeout(() => { travel(t => bez(g, t), 900, styleOf(e.kind).color, 4.5, tok).then(ok => { const n = ok && nodeEl(e.to); if (n) { n.classList.add('hop'); setTimeout(() => n.classList.remove('hop'), 500); } }); }, 250);
    }, i * (gap == null ? 140 : gap)));
  }
  function animateDraw(edgeId) {
    requestAnimationFrame(() => {
      const g = els.edges.get(edgeId); if (!g) return;
      const vis = g.querySelector('.vis'); const len = Math.ceil(vis.getTotalLength());
      vis.style.setProperty('--len', len); vis.setAttribute('stroke-dasharray', `${len} ${len}`); vis.style.strokeDashoffset = len;
      g.classList.add('draw');
      setTimeout(() => { g.classList.remove('draw'); vis.style.strokeDashoffset = ''; renderEdges(); }, 950);
    });
  }
  function clearEffects() {
    els.nodes.forEach(g => g.classList.remove('breached', 'hop', 'okglow', 'veiled'));
    els.edges.forEach(g => g.classList.remove('veiled'));
    L.fx.innerHTML = ''; L.temp.innerHTML = '';
    S.ghostPos = null;
    svg.classList.remove('flowing');
    $$('.band').forEach(b => b.classList.remove('active'));
  }
  function stopAnimations() { S.token++; S.busy = false; clearEffects(); banner(null); setButtons(); }
  function setButtons() { $$('#topbar button[data-act="simulate"], #topbar button[data-act="buildup"], #topbar button[data-act="chaos"], #topbar button[data-act="aivalidate"]').forEach(b => { b.disabled = S.busy; }); }

  function segmentGeo(a, b) {
    const pa = pos(a), pb = pos(b);
    const e = S.model.edges.find(x => (x.from === a && x.to === b) || (x.from === b && x.to === a));
    if (e) { const g = curve(pos(e.from), pos(e.to)); return e.from === a ? t => bez(g, t) : t => bez(g, 1 - t); }
    // implicit hop: draw a red dashed path first
    const g = curve(pa, pb);
    mk('path', { class: 'implicit', d: pathD(g), 'marker-end': 'url(#m-implicit)' }, L.temp);
    return t => bez(g, t);
  }
  function spawnPacket(color, r) {
    const g = mk('g', {}, L.fx);
    mk('circle', { r: r * 3, fill: color, 'fill-opacity': .18 }, g);
    mk('circle', { r, fill: color, stroke: '#fff', 'stroke-width': 1.2 }, g);
    return g;
  }
  function travel(fn, ms, color, r, tok) {
    const p = spawnPacket(color, r);
    const t0 = performance.now();
    return new Promise(res => {
      const step = now => {
        if (tok !== S.token) { p.remove(); return res(false); }
        const t = Math.min(1, (now - t0) / ms), q = fn(ease(t));
        p.setAttribute('transform', `translate(${q.x},${q.y})`);
        if (t < 1) requestAnimationFrame(step); else { p.remove(); res(true); }
      };
      requestAnimationFrame(step);
    });
  }
  async function runPath(path, color, tok, perHop) {
    for (let i = 0; i < path.length - 1; i++) {
      if (tok !== S.token) return false;
      const fn = segmentGeo(path[i], path[i + 1]);
      const d = Math.hypot(pos(path[i]).x - pos(path[i + 1]).x, pos(path[i]).y - pos(path[i + 1]).y);
      const ms = Math.max(380, Math.min(900, d * 2.2)) * (perHop || 1);
      travel(fn, ms, color, 3, tok); setTimeout(() => travel(fn, ms, color, 2.2, tok), 110);
      const ok = await travel(fn, ms, color, 5, tok);
      if (!ok) return false;
      const g = nodeEl(path[i + 1]);
      if (g) { g.classList.add('hop'); setTimeout(() => g.classList.remove('hop'), 500); }
    }
    return true;
  }
  function showGhost(near) {
    // the attacker appears outside the architecture, level with its target
    const p = pos(near);
    const xs = S.model.nodes.map(n => pos(n.id).x).concat(S.mode === 'topology' ? S.model.zones.map(z => z.x + z.w) : []);
    S.ghostPos = { x: Math.max(...xs, p.x) + 190, y: p.y };
    const g = mk('g', { class: 'ghost', transform: `translate(${S.ghostPos.x},${S.ghostPos.y})`, opacity: 0 }, L.fx);
    g.innerHTML = `<rect x="-28" y="-28" width="56" height="56" rx="13" fill="#7f1d1d" stroke="#ef4444" stroke-width="2" filter="url(#redGlow)"/><g transform="translate(-17,-17) scale(1.4167)" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${I.GLYPHS.skull}</g><text class="node-label" y="47">Threat actor</text>`;
    requestAnimationFrame(() => g.setAttribute('opacity', 1));
  }
  async function breachEffect(targetId, path, tok) {
    const g = nodeEl(targetId);
    if (g) g.classList.add('breached');
    svg.classList.remove('shake'); void svg.getBBox(); svg.classList.add('shake');
    setTimeout(() => svg.classList.remove('shake'), 500);
    // exfiltration: data packets flow back to the attacker
    const back = path.slice().reverse();
    for (let w = 0; w < 3; w++) {
      if (tok !== S.token) return;
      const fns = []; for (let i = 0; i < back.length - 1; i++) fns.push([back[i], back[i + 1]]);
      (async () => { for (const [a, b] of fns) { const fn = segmentGeo(a, b); if (!(await travel(fn, 420, '#fb923c', 3.5, tok))) return; } })();
      await sleep(260);
    }
    await sleep(600);
  }
  async function playAttack(f, tok) {
    S.busy = true; setButtons();
    let path = f.path.slice();
    if (path[0] === 'ghost:attacker') showGhost(path[1]);
    await sleep(path[0] === 'ghost:attacker' ? 450 : 50);
    banner('breach', 'Attack simulation: ' + f.title, f.detail);
    const ok = await runPath(path, '#ef4444', tok, 1);
    if (ok && tok === S.token) await breachEffect(path[path.length - 1], path, tok);
    if (tok === S.token) { S.busy = false; setButtons(); }
    return ok;
  }

  async function simulate(opts) {
    stopAnimations();
    const tok = S.token;
    S.busy = true; setButtons();
    const r = EN.analyze(S.model);
    S.findings = r.findings; S.simulated = true; S.aiResult = null; S.aiFindings = [];
    renderAll();
    svg.classList.add('flowing');
    const ucReq = window.SB.usecases && window.SB.usecases.requestPath();
    const req = ucReq ? ucReq.path : EN.requestPath(S.model);
    if (req) {
      banner('info', ucReq ? 'Use case: ' + ucReq.name : 'Simulating an employee request', ucReq ? 'The request follows the steps of the focused use case…' : 'Prompt travels from the campus to the model…', { sticky: true });
      await runPath(req, '#38bdf8', tok, 0.9);
      if (tok !== S.token) return;
      const last = nodeEl(req[req.length - 1]); if (last) { last.classList.add('okglow'); setTimeout(() => last.classList.remove('okglow'), 1400); }
      await sleep(500);
    } else if (S.model.nodes.some(n => n.kind === 'users')) {
      banner('breach', 'Employees cannot reach the model', 'No traffic path from Employees to Microsoft Foundry. Check the connections.');
      await sleep(1800);
    }
    const attacks = r.findings.filter(f => (f.severity === 'critical' || f.severity === 'high') && f.path && f.path.length > 1);
    const seenT = new Set();
    let n = 0;
    for (const f of attacks) {
      const t = f.path[f.path.length - 1];
      if (seenT.has(t) || n >= 3) continue;
      seenT.add(t); n++;
      if (tok !== S.token) return;
      await playAttack(f, tok);
      S.busy = true; setButtons();
      await sleep(700);
      L.temp.innerHTML = ''; $$('#fxLayer .ghost').forEach(g => g.remove());
    }
    if (tok !== S.token) return;
    svg.classList.remove('flowing');
    const chaosNote = S.lastChaos ? ` Root cause: ${S.lastChaos}.` : '';
    if (r.passed) banner('ok', `Simulation passed · score ${r.score}/100`, (r.findings.length ? `${r.findings.length} lower-risk findings remain (see Findings).` : 'No breach path found. Requests stay on private paths.') + chaosNote);
    else banner('breach', `Simulation failed · ${r.findings.filter(f => f.severity === 'critical' || f.severity === 'high').length} serious findings · score ${r.score}/100`, 'Open the Findings tab: replay each attack or apply the fix.' + chaosNote);
    S.lastChaos = null;
    if (window.SB.project) window.SB.project.recordSim('Security simulation', { 'security.score': r.score }, r.passed, `${r.findings.length} findings`);
    S.busy = false; setButtons();
    showTab('findings'); renderAll();
    if (opts && opts.keepBanner) return;
    setTimeout(() => { if (tok === S.token && !S.busy) banner(null); }, 9000);
  }

  // human error mode
  const CHAOS = [
    { desc: 'Azure Firewall was deleted to save cost', ok: m => m.nodes.some(n => n.kind === 'firewall'), run: m => { const f = m.nodes.find(n => n.kind === 'firewall'); const nb = m.edges.filter(e => e.from === f.id || e.to === f.id).map(e => e.from === f.id ? e.to : e.from); m.nodes = m.nodes.filter(n => n !== f); m.edges = m.edges.filter(e => e.from !== f.id && e.to !== f.id); for (let i = 0; i < nb.length - 1; i++) m.edges.push({ id: newId('e'), from: nb[i], to: nb[i + 1], kind: 'traffic', label: '' }); } },
    { desc: 'A developer opened the storage account to the internet and re-enabled shared keys', ok: m => m.nodes.some(n => n.kind === 'storage'), run: m => Object.assign(m.nodes.find(n => n.kind === 'storage').props, { publicNetworkAccess: 'Enabled', disableLocalAuth: false }) },
    { desc: 'Conditional Access was switched off during a migration', ok: m => m.nodes.some(n => n.kind === 'ca'), run: m => { m.nodes.find(n => n.kind === 'ca').props.mfa = 'Off'; } },
    { desc: 'The model was redeployed as a Global deployment in East US', ok: m => m.nodes.some(n => n.kind === 'foundry'), run: m => Object.assign(m.nodes.find(n => n.kind === 'foundry').props, { deploymentType: 'Global', region: 'eastus' }) },
    { desc: 'The Deny policies were switched to Audit and Foundry got a public endpoint', ok: m => m.nodes.some(n => n.kind === 'policy') && m.nodes.some(n => n.kind === 'foundry'), run: m => { m.nodes.find(n => n.kind === 'policy').props.effect = 'Audit'; m.nodes.find(n => n.kind === 'foundry').props.publicNetworkAccess = 'Enabled'; } },
    { desc: 'Diagnostic settings and Log Analytics were removed', ok: m => m.nodes.some(n => n.kind === 'loganalytics'), run: m => { const l = m.nodes.find(n => n.kind === 'loganalytics'); m.nodes = m.nodes.filter(n => n !== l); m.edges = m.edges.filter(e => e.from !== l.id && e.to !== l.id); } },
    { desc: 'The agent was given a direct internet route around the firewall', ok: m => m.nodes.some(n => n.kind === 'agentservice') && m.nodes.some(n => n.kind === 'internet'), run: m => m.edges.push({ id: newId('e'), from: m.nodes.find(n => n.kind === 'agentservice').id, to: m.nodes.find(n => n.kind === 'internet').id, kind: 'traffic', label: '' }) }
  ];
  async function chaos() {
    if (S.mode !== 'topology') await setMode('topology');
    const opts = CHAOS.filter(c => c.ok(S.model));
    if (!opts.length) { toast('Nothing to break here: load the baseline scenario first.'); return; }
    const c = opts[Math.floor(Math.random() * opts.length)];
    commit(); c.run(S.model); S.lastChaos = c.desc;
    afterModelChange();
    banner('info', 'Human error injected', 'Someone changed one setting without telling you. Simulation starts in 3 seconds… can you spot it first? (Ctrl+Z undoes it)');
    await sleep(3000);
    simulate();
  }

  // presentation: build the architecture bottom-up
  async function buildUp() {
    stopAnimations();
    const tok = S.token;
    S.busy = true; setButtons();
    if (S.mode !== 'layered') await setMode('layered');
    if (tok !== S.token) return;
    els.nodes.forEach(g => g.classList.add('veiled'));
    els.edges.forEach(g => g.classList.add('veiled'));
    $$('.zpill').forEach(p => p.setAttribute('opacity', 0));
    await sleep(500);
    for (let l = 0; l <= 8; l++) {
      if (tok !== S.token) return;
      const band = $(`.band[data-layer="${l}"]`);
      $$('.band').forEach(b => b.classList.remove('active')); if (band) band.classList.add('active');
      const info = C.LAYERS[l];
      const nodes = S.model.nodes.filter(n => compOf(n).layer === l).sort((a, b) => pos(a.id).x - pos(b.id).x);
      const pills = $$('.zpill').filter(p => { const z = zoneById(p.dataset.id); return z && C.ZONE_BY_KIND[z.kind].layer === l; });
      banner('info', `Layer ${l}: ${info.name}`, nodes.map(n => n.label).concat(pills.map(p => zoneById(p.dataset.id).label)).join(' · ') || 'nothing on this layer yet');
      for (const n of nodes) { const g = nodeEl(n.id); if (g) g.classList.remove('veiled'); await sleep(110); }
      pills.forEach(p => { p.style.transition = 'opacity .5s'; p.setAttribute('opacity', 1); });
      await sleep(nodes.length || pills.length ? 650 : 250);
    }
    $$('.band').forEach(b => b.classList.remove('active'));
    banner('info', 'Connections', 'Traffic, private links, identity and logging tie the layers together.');
    for (const [id, g] of els.edges) { if (tok !== S.token) return; g.classList.remove('veiled'); animateDraw(id); await sleep(45); }
    await sleep(900);
    banner('info', 'Five concerns cut across every layer', 'Cost, governance, security, EU data protection, people and DevOps: hover a component to see which it serves.');
    for (const p of $$('.pillar')) { p.classList.add('hot'); await sleep(260); p.classList.remove('hot'); }
    S.busy = false; setButtons();
    setTimeout(() => { if (tok === S.token) banner(null); }, 5000);
  }

  // ---------------------------------------------------------------- fixes & AI actions
  async function applyFix(f, silent) {
    const fx = f.fix; if (!fx) return;
    if (S.mode !== 'topology') await setMode('topology');
    commit();
    if (fx.type === 'props') {
      const n = nodeById(fx.id); if (n) { Object.assign(n.props, fx.props); afterModelChange(true); flashNode(n.id); }
    } else if (fx.type === 'add') {
      const SINGLETON = ['loganalytics', 'sentinel', 'defender', 'policy', 'budget', 'pipeline', 'aiact', 'privatedns', 'entra', 'ca', 'pim', 'backup', 'github'];
      if ((SINGLETON.includes(fx.kind) || (fx.kind === 'firewall' && !fx.between)) && S.model.nodes.some(m => m.kind === fx.kind)) {
        S.history.pop(); if (!silent) toast('Already present: ' + C.COMP_BY_KIND[fx.kind].label); return;
      }
      const near = fx.near && nodeById(fx.near);
      const hubAnchor = fx.kind === 'firewall' ? S.model.nodes.find(m => m.kind === 'vpngw' || m.kind === 'expressroute') : null;
      let x, y;
      if (hubAnchor) ({ x, y } = freeSpot(hubAnchor.x + 160, hubAnchor.y));
      else if (fx.between && fx.between.length === 2 && nodeById(fx.between[0]) && nodeById(fx.between[1])) {
        const a = nodeById(fx.between[0]), b = nodeById(fx.between[1]);
        ({ x, y } = freeSpot(Math.round((a.x + b.x) / 20) * 10, Math.round((a.y + b.y) / 20) * 10));
      } else if (near) ({ x, y } = freeSpot(near.x + 140, near.y));
      else { const sec = S.model.nodes.find(n => ['loganalytics', 'sentinel', 'defender', 'policy', 'budget', 'backup'].includes(n.kind)); ({ x, y } = sec ? freeSpot(sec.x + 140, sec.y) : freeSpot(...centerWorld())); }
      const existingFw = fx.kind === 'firewall' && fx.between ? S.model.nodes.find(m => m.kind === 'firewall') : null;
      const n = existingFw || addNode(fx.kind, x, y);
      const newEdges = [];
      if (fx.between && fx.between.length === 2) {
        const [a, b] = fx.between;
        S.model.edges = S.model.edges.filter(e => !((e.from === a && e.to === b) || (e.from === b && e.to === a)));
        const linked = (p, q) => S.model.edges.concat(newEdges).some(e => (e.from === p && e.to === q) || (e.from === q && e.to === p));
        if (!linked(a, n.id)) newEdges.push({ id: newId('e'), from: a, to: n.id, kind: 'traffic', label: '' });
        if (!linked(n.id, b)) newEdges.push({ id: newId('e'), from: n.id, to: b, kind: 'traffic', label: fx.kind === 'firewall' ? 'FQDN allow-list' : '' });
        if (fx.kind === 'firewall') {
          // traffic from the agent's other paths must also go through the new firewall
          const out = nodeById(b);
          if (out && (out.kind === 'internet' || out.kind === 'mcpserver')) S.model.edges = S.model.edges.filter(e => !((e.to === b || e.from === b) && e.from !== n.id && e.to !== n.id && ['containerapps', 'agentservice', 'appservice', 'functions'].includes(nodeById(e.from === b ? e.to : e.from)?.kind)));
        }
      }
      (fx.connect || []).forEach(id => newEdges.push({ id: newId('e'), from: n.id, to: id, kind: guessEdgeKind(n, nodeById(id)), label: '' }));
      if (['loganalytics'].includes(fx.kind)) S.model.nodes.filter(m => ['firewall', 'foundry', 'apim', 'sentinel', 'defender'].includes(m.kind)).forEach(m => newEdges.push({ id: newId('e'), from: m.id, to: n.id, kind: 'logs', label: '' }));
      S.model.edges.push(...newEdges);
      afterModelChange(true);
      if (!existingFw) popNode(n.id); else flashNode(n.id);
      newEdges.forEach(e => animateDraw(e.id));
    }
    S.findings = EN.analyze(S.model).findings;
    S.aiFindings = S.aiFindings.filter(x => x !== f);
    renderAll(); renderInspector();
    if (!silent) toast('Fixed: ' + f.title, 'good');
  }
  function centerWorld() { const r = svg.getBoundingClientRect(); const w = toWorld(r.left + r.width / 2, r.top + r.height / 2); return [Math.round(w.x / 10) * 10, Math.round(w.y / 10) * 10]; }

  async function applyActions(actions) {
    if (S.mode !== 'topology') await setMode('topology');
    commit();
    const idMap = {};
    const ref = id => idMap[id] || id;
    for (const a of actions) {
      try {
        if (a.op === 'add' && C.COMP_BY_KIND[a.kind]) {
          const near = a.near && nodeById(ref(a.near));
          const spot = near ? freeSpot(near.x + 140, near.y) : freeSpot(...centerWorld());
          const n = addNode(a.kind, spot.x, spot.y, a.label, a.props, a.id);
          if (a.id) idMap[a.id] = n.id;
          afterModelChange(true); popNode(n.id);
        } else if (a.op === 'connect') {
          const from = ref(a.from), to = ref(a.to);
          if (nodeById(from) && nodeById(to) && !S.model.edges.some(e => (e.from === from && e.to === to) || (e.from === to && e.to === from))) {
            const e = { id: newId('e'), from, to, kind: C.EDGE_KINDS.includes(a.kind) ? a.kind : guessEdgeKind(nodeById(from), nodeById(to)), label: a.label || '' };
            S.model.edges.push(e); afterModelChange(true); animateDraw(e.id);
          }
        } else if (a.op === 'disconnect') {
          const from = ref(a.from), to = ref(a.to);
          S.model.edges = S.model.edges.filter(e => !((e.from === from && e.to === to) || (e.from === to && e.to === from)));
          afterModelChange(true);
        } else if (a.op === 'set') {
          const n = nodeById(ref(a.id)) || zoneById(ref(a.id));
          if (n) { Object.assign(n.props, a.props || {}); if (a.label) n.label = a.label; afterModelChange(true); if (nodeById(n.id)) flashNode(n.id); }
        } else if (a.op === 'remove') {
          const id = ref(a.id); const g = nodeEl(id);
          if (g) { g.classList.add('veiled'); await sleep(350); }
          S.model.nodes = S.model.nodes.filter(n => n.id !== id); S.model.edges = S.model.edges.filter(e => e.from !== id && e.to !== id);
          S.model.zones = S.model.zones.filter(z => z.id !== id);
          afterModelChange(true);
        } else if (a.op === 'addZone' && C.ZONE_BY_KIND[a.kind]) {
          const ns = (a.around || []).map(ref).map(nodeById).filter(Boolean);
          let x, y, w, h;
          if (ns.length) { const xs = ns.map(n => n.x), ys = ns.map(n => n.y); x = Math.min(...xs) - 90; y = Math.min(...ys) - 80; w = Math.max(...xs) - x + 90; h = Math.max(...ys) - y + 90; }
          else { const [cx, cy] = centerWorld(); x = cx - 190; y = cy - 120; w = 380; h = 250; }
          const z = { id: a.id && !zoneById(a.id) ? a.id : newId('z'), kind: a.kind, x, y, w, h, label: a.label || C.ZONE_BY_KIND[a.kind].label, props: C.defaultProps(C.ZONE_BY_KIND[a.kind].props) };
          S.model.zones.push(z); afterModelChange(true);
        }
      } catch (err) { console.warn('action failed', a, err); }
      await sleep(320);
    }
    afterModelChange();
  }

  // ---------------------------------------------------------------- AI
  // the AI validation reports into the AI desk (simulation judge)
  function aiLog(cls, html) {
    const h = window.SB.agent ? window.SB.agent.post(html, 'judge') : null;
    return { set innerHTML(v) { if (h) h.update(v); }, set className(v) { /* style comes from the desk */ }, set textContent(v) { if (h) h.update(esc(v)); } };
  }
  async function ensureKey() {
    S.settings = await window.host.getSettings();
    if (!window.host.isElectron) { toast('AI needs the desktop app build (key stays in the main process).', 'err'); return false; }
    if (!S.settings.hasKey) { toast('Add an API key in Settings first.', 'err'); openSettings('ai'); return false; }
    return true;
  }
  async function aiValidate() {
    const LX = window.SB.layers, lxOn = !!(LX && LX.hasElements());
    if (!S.model.nodes.length && !lxOn) { toast('Nothing to validate yet.'); return; }
    if (!(await ensureKey())) return;
    // on a layer level, or without an Azure map: the AI judge checks the layers for missing connections
    if (lxOn && (LX.isActive() || !S.model.nodes.length)) { try { await LX.aiValidate(); } catch (e) { /* reported */ } return; }
    stopAnimations();
    const tok = S.token;
    S.busy = true; setButtons();
    const pending = aiLog('bot', '<span class="spinner"></span>AI red team is analysing the architecture…');
    banner('info', 'AI judge is validating the simulation…', 'The LLM receives the map as JSON and simulates attacks.', { sticky: true });
    try {
      const local = EN.analyze(S.model);
      S.findings = local.findings;
      const lxP = lxOn ? LX.aiValidate({ quiet: true }).catch(() => null) : null;
      const r = await window.AI.validate(S.model, local.findings);
      if (lxP) await lxP;
      if (tok !== S.token) return;
      S.aiResult = r; S.aiFindings = r.findings; S.simulated = true;
      if (window.SB.project) window.SB.project.recordSim('AI validation', { 'security.score': r.score }, r.verdict === 'pass', r.summary || '');
      pending.innerHTML = `<div class="verdict-big ${r.verdict}">${r.verdict === 'pass' ? 'PASSED' : 'FAILED'} · ${r.score}/100</div><div style="margin-top:6px">${esc(r.summary || '')}</div><div class="muted" style="margin-top:6px">${r.findings.length} findings from the AI judge (see Findings).</div>`;
      renderAll(); renderInspector();
      const attacks = r.findings.filter(f => (f.severity === 'critical' || f.severity === 'high') && f.path && f.path.length > 1).slice(0, 3);
      if (r.verdict === 'fail') {
        banner('breach', 'AI verdict: simulation FAILED', r.summary, { sticky: true });
        await sleep(1600);
        for (const f of attacks) { if (tok !== S.token) return; await playAttack(f, tok); S.busy = true; await sleep(700); L.temp.innerHTML = ''; $$('#fxLayer .ghost').forEach(g => g.remove()); }
        banner('breach', `AI verdict: FAILED · ${r.score}/100`, 'Replay or fix each finding in the Findings tab.');
      } else {
        svg.classList.add('flowing');
        const req = EN.requestPath(S.model);
        if (req) await runPath(req, '#22c55e', tok, 0.9);
        svg.classList.remove('flowing');
        banner('ok', `AI verdict: PASSED · ${r.score}/100`, r.summary);
      }
      showTab('findings');
    } catch (err) {
      pending.className = 'msg err'; pending.textContent = 'AI validation failed: ' + err.message;
      banner(null);
    } finally { if (tok === S.token) { S.busy = false; setButtons(); } }
  }
  // map changes by instruction now go through the AI desk (app guide)


  // ---------------------------------------------------------------- settings
  // the settings dialog lives in settings.js
  function openSettings(section) { return window.SB.settings ? window.SB.settings.open(section) : null; }
  // focus must not stay in a hidden field, or the keyboard shortcuts (Ctrl+Z, Del …) stop working
  function closeModal() { const m = $('#modal'); m.classList.add('hidden'); if (m.contains(document.activeElement)) document.activeElement.blur(); }
  $('#modal').addEventListener('click', ev => { if (ev.target.id === 'modal') closeModal(); });
  function rebuildIcons() { els.nodes.forEach(g => { g._sig = null; }); buildPalette($('#paletteSearch').value); renderAll(); renderInspector(); }

  // ---------------------------------------------------------------- files
  function normalizeModel(m) {
    if (!m || !Array.isArray(m.nodes)) throw new Error('not an architecture file');
    m.zones = m.zones || []; m.edges = m.edges || [];
    m.nodes = m.nodes.filter(n => C.COMP_BY_KIND[n.kind]).map(n => Object.assign({ props: {} }, n, { props: Object.assign(C.defaultProps(C.COMP_BY_KIND[n.kind].props), n.props || {}) }));
    m.zones = m.zones.filter(z => C.ZONE_BY_KIND[z.kind]).map(z => Object.assign({ props: {} }, z, { props: Object.assign(C.defaultProps(C.ZONE_BY_KIND[z.kind].props), z.props || {}) }));
    return m;
  }
  async function renderPng(opts) {
    opts = opts || {};
    const pts = [];
    S.model.nodes.forEach(n => { const p = pos(n.id); pts.push([p.x - 80, p.y - 60], [p.x + 80, p.y + 80]); });
    if (S.mode === 'topology') S.model.zones.forEach(z => pts.push([z.x - 10, z.y - 10], [z.x + z.w + 10, z.y + z.h + 10]));
    else if (layout) pts.push([BAND_X0 - 50, -10], [layout.pillarX + C.PILLARS.length * 82 + 30, 9 * BAND_H + 10]);
    if (!pts.length) return null;
    const minx = Math.min(...pts.map(p => p[0])), maxx = Math.max(...pts.map(p => p[0])), miny = Math.min(...pts.map(p => p[1])), maxy = Math.max(...pts.map(p => p[1]));
    const w = maxx - minx, h = maxy - miny;
    const clone = svg.cloneNode(true);
    clone.setAttribute('width', w); clone.setAttribute('height', h); clone.setAttribute('viewBox', `0 0 ${w} ${h}`);
    clone.querySelector('#viewport').setAttribute('transform', `translate(${-minx},${-miny})`);
    clone.querySelector('#fxLayer').innerHTML = '';
    const bg = clone.querySelector('#bg'); bg.setAttribute('x', 0); bg.setAttribute('y', 0); bg.setAttribute('width', w); bg.setAttribute('height', h);
    const solid = document.createElementNS(SVGNS, 'rect'); solid.setAttribute('width', w); solid.setAttribute('height', h); const cs = getComputedStyle(document.documentElement);
    const bgCol = cs.getPropertyValue('--bg').trim();
    solid.setAttribute('fill', !bgCol || bgCol === 'transparent' ? '#f3f4f6' : bgCol);
    clone.insertBefore(solid, bg);
    // the exported image is a standalone SVG: resolve the theme variables to the current colours and fonts
    const xml = new XMLSerializer().serializeToString(clone).replace(/var\((--[\w-]+)(?:\s*,\s*((?:[^()]|\([^()]*\))*))?\)/g, (m, n, fb) => cs.getPropertyValue(n).trim() || (fb || '').trim());
    const img = new Image();
    const url = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(xml)));
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const cv = document.createElement('canvas'); const scale = opts.scale || 2;
    cv.width = Math.min(8000, w * scale); cv.height = Math.min(8000, h * scale);
    const ctx = cv.getContext('2d'); ctx.scale(cv.width / w, cv.height / h); ctx.drawImage(img, 0, 0);
    return { dataUrl: cv.toDataURL('image/png'), w: cv.width, h: cv.height };
  }
  async function exportPng() {
    if (S.level !== 'logical') await window.SB.levels.go('logical');
    const r = await renderPng();
    if (!r) { toast('Nothing to export.'); return; }
    const p = await window.host.saveFile(r.dataUrl, 'architecture.png', [{ name: 'PNG image', extensions: ['png'] }]);
    if (p) toast('Exported: ' + p, 'good');
  }

  // ---------------------------------------------------------------- scenarios & init
  // opts (used by tabs): { history, future, view } restore a tab's undo stack and viewport instead of fitting
  function loadModel(m, scen, opts) {
    opts = opts || {};
    stopAnimations();
    S.model = m; S.history = opts.history || []; S.future = opts.future || []; S.sel = null; S.aiFindings = []; S.aiResult = null; S.simulated = false;
    S.scenario = scen || null;
    S.disp = {}; layout = null; L.bands.innerHTML = '';
    els.nodes.forEach(g => g.remove()); els.nodes.clear(); els.edges.forEach(g => g.remove()); els.edges.clear(); els.zones.forEach(g => g.remove()); els.zones.clear();
    if (S.mode === 'layered') computeLayered(true);
    afterModelChange();
    $('#scenarioCard').innerHTML = scen ? `<b>${esc(scen.name)}</b>${esc(scen.description)}` : '';
    if (opts.view) { S.view = Object.assign({}, opts.view); applyView(); } else requestAnimationFrame(fit);
    window.SB.bus.emit('model:loaded');
  }
  // loads a template into the CURRENT tab (internal use: new project wizard, tabs); users open templates in a new tab (tabs.js)
  function loadScenario(id) {
    const sc = window.Scenarios.SCENARIOS.find(s => s.id === id);
    loadModel(window.Scenarios.get(id), sc);
  }
  $$('#viewSeg button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.view)));
  const ACTIONS = {
    export: exportPng,
    organize: async () => { if (S.level !== 'logical') await window.SB.levels.go('logical'); if (S.mode !== 'topology') setMode('topology'); return window.SB.organize && window.SB.organize.run({}); },
    'organize-local': async () => { if (S.level !== 'logical') await window.SB.levels.go('logical'); if (S.mode !== 'topology') setMode('topology'); return window.SB.organize && window.SB.organize.run({ agent: false }); },
    'select-all': () => selectAll(),
    buildup: async () => { if (S.level !== 'logical') await window.SB.levels.go('logical'); buildUp(); },
    simulate: async () => { if (S.level !== 'logical') await window.SB.levels.go('logical'); simulate(); },
    chaos: async () => { if (S.level !== 'logical') await window.SB.levels.go('logical'); chaos(); },
    aivalidate: async () => { if (S.level !== 'logical' && !String(S.level).startsWith('lx:')) await window.SB.levels.go('logical'); aiValidate(); },
    settings: openSettings,
    zoomIn: () => zoomBy(1.2), zoomOut: () => zoomBy(1 / 1.2), fit
  };
  function runAct(act, arg) { closeMenus(); const fn = ACTIONS[act]; if (fn) return fn(arg); console.warn('unknown action', act); }
  function closeMenus() { $$('.menu.open').forEach(m => m.classList.remove('open')); }
  document.addEventListener('click', ev => {
    const m = ev.target.closest('[data-menu]');
    if (m) { const menu = $('#menu-' + m.dataset.menu); const was = menu.classList.contains('open'); closeMenus(); if (!was) menu.classList.add('open'); return; }
    if (!ev.target.closest('.menu')) closeMenus();
    const b = ev.target.closest('[data-act]'); if (!b || b.disabled) return;
    runAct(b.dataset.act);
  });
  window.addEventListener('resize', () => applyView());

  buildDefs();
  buildPalette();

  // ---------------------------------------------------------------- public core API for the other modules
  S.level = 'logical';
  window.SB = window.SB || {};
  window.SB.core = {
    S, C, I, EN, $, $$, esc, sleep, mk, svg, L, els, EDGE_STYLE, styleOf, markerId, allKinds, playEdges, curve, bez, pathD, DASH,
    nodeById, zoneById, compOf, newId, addNode, freeSpot, guessEdgeKind, pos,
    commit, afterModelChange, renderAll, renderNodes, renderEdges, renderZones, renderInspector, updateStatus, select, showTab, isSel, setMulti, selectAll,
    setMode, fit, applyView, loadModel, loadScenario, normalizeModel, renderPng, exportPng,
    toast, banner, flashNode, popNode, animateDraw, runPath, travel, segmentGeo, stopAnimations, setButtons, clearEffects, nodeEl,
    simulate, chaos, buildUp, applyFix, applyActions, aiValidate, openSettings, closeModal, findingHtml, bindFindingButtons, rebuildIcons,
    ACTIONS, runAct, closeMenus, undo, redo, ctxMenu, closeCtx
  };
  // test hook (used by the automated smoke test only)
  window.__azsim = { S, simulate, setMode, applyFix, loadScenario, applyActions, buildUp, chaos };
})();
