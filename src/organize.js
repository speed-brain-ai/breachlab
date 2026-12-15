// Organize view: sorts the map into a logical flow so connections do not turn into spaghetti.
// 1. Every component gets a stage in the request flow (users → campus → edge → app → AI → endpoints → data)
//    or a cross-cutting band (identity, operations, governance, DevOps). Local rules use the catalog;
//    with an AI provider the agent decides (it also understands custom boxes and their labels).
// 2. A nested grid layout keeps every container: inside each container the stages become columns,
//    cross-cutting parts a row below; containers grow or shrink to their content.
// 3. Inside a column the order is chosen to reduce crossings (several barycenter passes, best one wins).
(function () {
  'use strict';
  const W = typeof window !== 'undefined' ? window : globalThis;

  const STAGES = [
    { id: 'users', n: 0, label: 'Users and clients' },
    { id: 'onprem', n: 1, label: 'Campus, on-premises and SaaS sources' },
    { id: 'edge', n: 2, label: 'Connectivity and edge' },
    { id: 'app', n: 3, label: 'Application and integration' },
    { id: 'ai', n: 4, label: 'AI and machine learning' },
    { id: 'endpoints', n: 5, label: 'Private endpoints' },
    { id: 'data', n: 6, label: 'Data and secrets' }
  ];
  const BANDS = [
    { id: 'identity', n: 0, label: 'Identity' },
    { id: 'operations', n: 1, label: 'Security and operations' },
    { id: 'governance', n: 2, label: 'Governance and cost' },
    { id: 'devops', n: 3, label: 'People and DevOps' }
  ];
  const STAGE_BY = Object.fromEntries(STAGES.map(s => [s.id, s])), BAND_BY = Object.fromEntries(BANDS.map(b => [b.id, b]));

  // local rules by component kind (catalog category as fallback)
  const KIND = {
    users: 'users', attacker: 'users', teams: 'users',
    adds: 'onprem', campusdns: 'onprem', router: 'onprem', onpremsql: 'onprem', fileshare: 'onprem', datagateway: 'onprem', azurelocal: 'onprem', arc: 'onprem', sharepoint: 'onprem', servicenow: 'onprem', mcpserver: 'onprem',
    expressroute: 'edge', vpngw: 'edge', vwan: 'edge', firewall: 'edge', dnsresolver: 'edge', privatedns: 'edge', bastion: 'edge', appgw: 'edge', frontdoor: 'edge', lb: 'edge', natgw: 'edge', ddos: 'edge', nsg: 'edge', internet: 'edge',
    appservice: 'app', containerapps: 'app', functions: 'app', vm: 'app', vmss: 'app', aks: 'app', aci: 'app', staticweb: 'app', acr: 'app', batch: 'app', apim: 'app', logicapps: 'app', eventhub: 'app', servicebus: 'app', eventgrid: 'app',
    foundry: 'ai', agentservice: 'ai', aisearch: 'ai', contentsafety: 'ai', docintel: 'ai', speech: 'ai', aml: 'ai', amlcompute: 'ai', amlendpoint: 'ai', vmgpu: 'ai',
    privateendpoint: 'endpoints',
    storage: 'data', cosmos: 'data', sql: 'data', postgres: 'data', redis: 'data', fabric: 'data', databricks: 'data', datafactory: 'data', keyvault: 'data',
    entra: 'identity', ca: 'identity', pim: 'identity', managedid: 'identity',
    defender: 'operations', sentinel: 'operations', loganalytics: 'operations', appinsights: 'operations', monitor: 'operations', backup: 'operations',
    policy: 'governance', budget: 'governance', purview: 'governance', aiact: 'governance',
    pipeline: 'devops', github: 'devops', platformteam: 'devops', workloadteam: 'devops'
  };
  const CAT = { external: 'onprem', hybrid: 'onprem', identity: 'identity', governance: 'governance', security: 'operations', network: 'edge', compute: 'app', integration: 'app', data: 'data', ai: 'ai', devops: 'devops' };

  // ------------------------------------------------------------------ geometry helpers
  const area = z => z.w * z.h;
  const inside = (z, p) => p.x >= z.x && p.x <= z.x + z.w && p.y >= z.y && p.y <= z.y + z.h;
  const zin = (o, z) => o !== z && o.x >= z.x && o.y >= z.y && o.x + o.w <= z.x + z.w && o.y + o.h <= z.y + z.h;
  function hierarchy(m) {
    const zp = {}, np = {};
    for (const z of m.zones) { const c = m.zones.filter(o => zin(z, o)).sort((a, b) => area(a) - area(b)); zp[z.id] = c.length ? c[0].id : null; }
    for (const n of m.nodes) { const c = m.zones.filter(z => inside(z, n)).sort((a, b) => area(a) - area(b)); np[n.id] = c.length ? c[0].id : null; }
    return { zp, np };
  }

  // the app's edge curve, sampled, to count crossings and edges running over components
  function curvePts(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y; let c1, c2;
    if (Math.abs(dx) > Math.abs(dy)) { c1 = { x: a.x + dx * 0.5, y: a.y }; c2 = { x: b.x - dx * 0.5, y: b.y }; } else { c1 = { x: a.x, y: a.y + dy * 0.5 }; c2 = { x: b.x, y: b.y - dy * 0.5 }; }
    const r = 38, trim = (p, t) => { const vx = t.x - p.x, vy = t.y - p.y, l = Math.hypot(vx, vy) || 1; return { x: p.x + vx / l * r, y: p.y + vy / l * r }; };
    const p0 = trim(a, c1), p3 = trim(b, c2), pts = [];
    for (let i = 0; i <= 14; i++) { const t = i / 14, u = 1 - t; pts.push({ x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p3.x, y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p3.y }); }
    return pts;
  }
  const orient = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const segX = (a, b, c, d) => orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;
  // crossings between connections, connections running over other components, total length
  function metrics(m, pos) {
    const P = pos || Object.fromEntries(m.nodes.map(n => [n.id, n]));
    const E = m.edges.filter(e => P[e.from] && P[e.to] && e.from !== e.to).map(e => ({ e, pts: curvePts(P[e.from], P[e.to]) }));
    E.forEach(x => { const xs = x.pts.map(p => p.x), ys = x.pts.map(p => p.y); x.bb = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]; });
    let cross = 0, over = 0, len = 0;
    for (let i = 0; i < E.length; i++) {
      const a = E[i];
      for (let k = 1; k < a.pts.length; k++) len += Math.hypot(a.pts[k].x - a.pts[k - 1].x, a.pts[k].y - a.pts[k - 1].y);
      for (let j = i + 1; j < E.length; j++) {
        const b = E[j];
        if (a.e.from === b.e.from || a.e.from === b.e.to || a.e.to === b.e.from || a.e.to === b.e.to) continue;
        if (a.bb[2] < b.bb[0] || b.bb[2] < a.bb[0] || a.bb[3] < b.bb[1] || b.bb[3] < a.bb[1]) continue;
        let hit = false;
        for (let p = 1; p < a.pts.length && !hit; p++) for (let q = 1; q < b.pts.length && !hit; q++) if (segX(a.pts[p - 1], a.pts[p], b.pts[q - 1], b.pts[q])) hit = true;
        if (hit) cross++;
      }
      for (const n of m.nodes) {
        if (n.id === a.e.from || n.id === a.e.to) continue;
        const c = P[n.id]; if (!c || c.x < a.bb[0] - 34 || c.x > a.bb[2] + 34 || c.y < a.bb[1] - 34 || c.y > a.bb[3] + 34) continue;
        if (a.pts.some(p => Math.abs(p.x - c.x) < 32 && Math.abs(p.y - c.y) < 32)) over++;
      }
    }
    return { crossings: cross, overComponents: over, length: Math.round(len) };
  }
  const score = mt => mt.crossings * 3 + mt.overComponents * 2 + mt.length / 400;

  // ------------------------------------------------------------------ stages
  function localStages(m) {
    const C = W.Catalog || (W.SB && W.SB.core && W.SB.core.C) || { COMP_BY_KIND: {} };
    const st = {};
    for (const n of m.nodes) {
      if (KIND[n.kind]) { st[n.id] = KIND[n.kind]; continue; }
      const c = C.COMP_BY_KIND[n.kind];
      if (c && CAT[c.cat]) st[n.id] = CAT[c.cat];
    }
    // custom boxes and unknown kinds: the median stage of their flow neighbours, else application
    for (const n of m.nodes) {
      if (st[n.id]) continue;
      const nb = m.edges.filter(e => e.from === n.id || e.to === n.id).map(e => st[e.from === n.id ? e.to : e.from]).filter(s => s && STAGE_BY[s]).map(s => STAGE_BY[s].n).sort((a, b) => a - b);
      st[n.id] = nb.length ? STAGES[nb[Math.floor(nb.length / 2)]].id : 'app';
    }
    return st;
  }
  function validStages(m, raw) {
    const out = {};
    for (const n of m.nodes) { const s = raw && raw[n.id]; if (s && (STAGE_BY[s] || BAND_BY[s])) out[n.id] = s; }
    return out;
  }

  // ------------------------------------------------------------------ nested grid layout
  const NODE_W = 150, NODE_H = 132, NODE_CY = 42;          // cell of one component (icon + two label lines + category)
  const PAD = { top: 56, left: 26, right: 26, bottom: 22 }, MIN_ZW = 240, MIN_ZH = 150;
  const GAP_X = 46, GAP_Y = 18, GAP_BAND = 40, MAX_ROWS = 4;

  function build(m, stages, scope) {
    const { zp, np } = hierarchy(m);
    const kids = { root: [] };
    const zoneSet = new Set(scope ? scope.zones : m.zones.map(z => z.id));
    const nodeSet = new Set(scope ? scope.nodes : m.nodes.map(n => n.id));
    const up = (pid, set) => { while (pid && !set.has(pid)) pid = zp[pid]; return pid; };   // nearest ancestor inside the scope
    m.zones.forEach(z => { kids[z.id] = []; });
    for (const z of m.zones) { if (!zoneSet.has(z.id)) continue; const p = up(zp[z.id], zoneSet); (kids[p || 'root']).push({ t: 'zone', id: z.id }); }
    for (const n of m.nodes) { if (!nodeSet.has(n.id)) continue; const p = up(np[n.id], zoneSet); (kids[p || 'root']).push({ t: 'node', id: n.id }); }
    // stage of every item: nodes directly, containers by their content
    const N = Object.fromEntries(m.nodes.map(n => [n.id, n])), Z = Object.fromEntries(m.zones.map(z => [z.id, z]));
    const memo = {};
    function content(it) {
      if (it.t === 'node') return [it.id];
      if (memo[it.id]) return memo[it.id];
      return (memo[it.id] = kids[it.id].flatMap(content));
    }
    function classify(it) {
      if (it.t === 'node') { const s = stages[it.id] || 'app'; return BAND_BY[s] ? { band: s } : { stage: STAGE_BY[s].n }; }
      const ids = content(it);
      const flow = ids.map(id => stages[id]).filter(s => STAGE_BY[s]).map(s => STAGE_BY[s].n).sort((a, b) => a - b);
      const band = ids.map(id => stages[id]).filter(s => BAND_BY[s]);
      if (band.length > flow.length) {
        const cnt = {}; band.forEach(b => { cnt[b] = (cnt[b] || 0) + 1; });
        return { band: Object.entries(cnt).sort((a, b) => b[1] - a[1] || BAND_BY[a[0]].n - BAND_BY[b[0]].n)[0][0] };
      }
      return { stage: flow.length ? flow[Math.floor(flow.length / 2)] : 3 };
    }
    const all = []; Object.values(kids).forEach(list => list.forEach(it => { Object.assign(it, classify(it)); all.push(it); }));
    return { kids, N, Z, content, all };
  }

  // order: item id → sort key inside its column (smaller = higher up)
  function measure(tree, it, order) {
    if (it.t === 'node') return { w: NODE_W, h: NODE_H };
    const inner = arrange(tree, tree.kids[it.id], order);
    return { w: Math.max(MIN_ZW, inner.w + PAD.left + PAD.right), h: Math.max(MIN_ZH, inner.h + PAD.top + PAD.bottom), inner };
  }
  function arrange(tree, list, order) {
    const sized = list.map(it => Object.assign({ it }, measure(tree, it, order)));
    const key = s => (order[s.it.id] != null ? order[s.it.id] : 0);
    // flow: one column per stage (long columns wrap into neighbours)
    const byStage = {};
    sized.filter(s => s.it.band == null).forEach(s => { (byStage[s.it.stage] = byStage[s.it.stage] || []).push(s); });
    const cols = [];
    Object.keys(byStage).map(Number).sort((a, b) => a - b).forEach(st => {
      const items = byStage[st].sort((a, b) => key(a) - key(b));
      const nodesOnly = items.every(s => s.it.t === 'node');
      const per = nodesOnly && items.length > MAX_ROWS ? Math.ceil(items.length / Math.ceil(items.length / MAX_ROWS)) : items.length;
      for (let i = 0; i < items.length; i += per) cols.push(items.slice(i, i + per));
    });
    const colDims = cols.map(c => ({ w: Math.max(...c.map(s => s.w)), h: c.reduce((a, s) => a + s.h, 0) + GAP_Y * (c.length - 1) }));
    const flowW = colDims.reduce((a, d) => a + d.w, 0) + GAP_X * Math.max(0, cols.length - 1);
    const flowH = colDims.length ? Math.max(...colDims.map(d => d.h)) : 0;
    // cross-cutting band: grouped by band, in a row (wraps when much wider than the flow)
    // identity sits above the flow (like Entra ID on top of an Azure diagram), operations, governance and DevOps below it
    const bandItems = sized.filter(s => s.it.band != null).sort((a, b) => BAND_BY[a.it.band].n - BAND_BY[b.it.band].n || (a.it.t === 'zone') - (b.it.t === 'zone') || key(a) - key(b));
    const maxRow = Math.max(flowW, 900, ...bandItems.map(s => s.w));
    const rowsOf = items => {
      // a container with several kinds of cross-cutting parts gets one row per kind; long rows wrap
      const rows = []; let row = [], rw = 0, kind = null;
      const containerOnlyBands = !sized.some(s => s.it.band == null);
      items.forEach(s => {
        const brk = row.length && (rw + GAP_X + s.w > maxRow || (containerOnlyBands && s.it.t === 'node' && kind !== s.it.band));
        if (brk) { rows.push(row); row = []; rw = 0; }
        rw += (row.length ? GAP_X : 0) + s.w; row.push(s); kind = s.it.band;
      });
      if (row.length) rows.push(row);
      return rows;
    };
    const topRows = rowsOf(bandItems.filter(s => s.it.band === 'identity')), rows = rowsOf(bandItems.filter(s => s.it.band !== 'identity'));
    const dims = rs => rs.map(r => ({ w: r.reduce((a, s) => a + s.w, 0) + GAP_X * (r.length - 1), h: Math.max(...r.map(s => s.h)) }));
    const topDims = dims(topRows), rowDims = dims(rows);
    const hOf = ds => ds.reduce((a, d) => a + d.h, 0) + GAP_Y * Math.max(0, ds.length - 1);
    const topH = hOf(topDims), bandH = hOf(rowDims);
    const bandW = Math.max(0, ...topDims.map(d => d.w), ...rowDims.map(d => d.w));
    const parts = [topH, flowH, bandH].filter(Boolean).length;
    const w = Math.max(flowW, bandW), h = topH + flowH + bandH + GAP_BAND * Math.max(0, parts - 1);
    return {
      w, h,
      place(x0, y0, out) {
        let ty = y0;
        topRows.forEach((r, i) => {
          let xx = x0 + (w - topDims[i].w) / 2;
          r.forEach(s => { put(s, xx, ty, out); xx += s.w + GAP_X; });
          ty += topDims[i].h + GAP_Y;
        });
        const fy = y0 + (topH ? topH + GAP_BAND : 0);
        let x = x0 + (w - flowW) / 2;
        cols.forEach((c, i) => {
          let y = fy + (flowH - colDims[i].h) / 2;
          c.forEach(s => { put(s, x + (colDims[i].w - s.w) / 2, y, out); y += s.h + GAP_Y; });
          x += colDims[i].w + GAP_X;
        });
        let y = fy + flowH + (flowH && bandH ? GAP_BAND : 0);
        rows.forEach((r, i) => {
          let xx = x0 + (w - rowDims[i].w) / 2;
          r.forEach(s => { put(s, xx, y, out); xx += s.w + GAP_X; });
          y += rowDims[i].h + GAP_Y;
        });
      }
    };
  }
  function put(s, x, y, out) {
    if (s.it.t === 'node') { out.nodes[s.it.id] = { x: Math.round((x + NODE_W / 2) / 10) * 10, y: Math.round((y + NODE_CY) / 10) * 10 }; return; }
    const zx = Math.round(x / 10) * 10, zy = Math.round(y / 10) * 10;
    out.zones[s.it.id] = { x: zx, y: zy, w: Math.round(s.w / 10) * 10, h: Math.round(s.h / 10) * 10 };
    s.inner.place(zx + PAD.left + (s.w - PAD.left - PAD.right - s.inner.w) / 2, zy + PAD.top, out);
  }

  // positions of every item from a layout result, to compute barycenters
  function centers(tree, out) {
    const c = {};
    Object.entries(out.nodes).forEach(([id, p]) => { c[id] = p; });
    Object.entries(out.zones).forEach(([id, z]) => { c[id] = { x: z.x + z.w / 2, y: z.y + z.h / 2 }; });
    return c;
  }

  // ------------------------------------------------------------------ plan
  // returns { nodes: {id: {x,y}}, zones: {id: {x,y,w,h}}, before, after } without touching the model
  function plan(m, stages, scope) {
    const tree = build(m, stages, scope);
    const P0 = Object.fromEntries(m.nodes.map(n => [n.id, { x: n.x, y: n.y }]));
    const ids = scope ? new Set(scope.nodes) : null;
    const origin = (() => {
      const xs = [], ys = [];
      m.nodes.forEach(n => { if (!ids || ids.has(n.id)) { xs.push(n.x - 70); ys.push(n.y - 40); } });
      m.zones.forEach(z => { if (!scope || scope.zones.includes(z.id)) { xs.push(z.x); ys.push(z.y); } });
      return xs.length ? { x: Math.round(Math.min(...xs) / 10) * 10, y: Math.round(Math.min(...ys) / 10) * 10 } : { x: 40, y: 40 };
    })();
    const neighbours = {};
    m.edges.forEach(e => { (neighbours[e.from] = neighbours[e.from] || []).push(e.to); (neighbours[e.to] = neighbours[e.to] || []).push(e.from); });
    const run = order => {
      const root = arrange(tree, tree.kids.root, order);
      const out = { nodes: {}, zones: {} };
      root.place(origin.x, origin.y, out);
      return out;
    };
    const full = out => { const p = Object.assign({}, P0, out.nodes); return p; };
    const evalOut = out => metrics(m, full(out));
    // pass 0: keep the current vertical order
    let order = {};
    tree.all.forEach(it => { if (it.t === 'node') order[it.id] = tree.N[it.id].y; else { const z = tree.Z[it.id]; order[it.id] = z.y + z.h / 2; } });
    let best = run(order), bestM = evalOut(best), cur = best;
    for (let pass = 0; pass < 8; pass++) {
      const c = centers(tree, cur), P = full(cur);
      const next = {};
      tree.all.forEach(it => {
        const members = tree.content(it);
        const ys = [];
        members.forEach(id => (neighbours[id] || []).forEach(o => { if (!members.includes(o) && P[o]) ys.push(P[o].y); }));
        next[it.id] = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : (c[it.id] ? c[it.id].y : order[it.id]);
      });
      order = next;
      cur = run(order);
      const mt = evalOut(cur);
      if (score(mt) < score(bestM)) { best = cur; bestM = mt; }
    }
    return { nodes: best.nodes, zones: best.zones, before: metrics(m), after: bestM };
  }

  // writes a plan into the model (the caller commits for undo first)
  function apply(m, p) {
    for (const n of m.nodes) if (p.nodes[n.id]) { n.x = p.nodes[n.id].x; n.y = p.nodes[n.id].y; }
    for (const z of m.zones) if (p.zones[z.id]) Object.assign(z, p.zones[z.id]);
  }

  // ------------------------------------------------------------------ the agent
  const SYSTEM = `You arrange Azure and hybrid architecture diagrams so they read as a logical flow.
Assign every component exactly one of these stages:
- users: people and client channels (employees, Teams, browsers, attackers)
- onprem: campus, on-premises systems and external SaaS data sources (AD DS, SQL Server on campus, file servers, SharePoint, ServiceNow)
- edge: connectivity and network edge (ExpressRoute, VPN, firewall, Front Door, Application Gateway, DNS, internet)
- app: application, API and integration services (App Service, Functions, AKS, API Management, Logic Apps, Service Bus)
- ai: AI and machine learning (Foundry, Azure OpenAI, AI Search, Document Intelligence, Azure ML, GPU compute)
- endpoints: private endpoints
- data: data stores, ingestion and secrets (Storage, Cosmos DB, SQL Database, Data Factory, Key Vault)
- identity: Entra ID, Conditional Access, PIM, managed identities
- operations: monitoring, security operations and backup (Log Analytics, Sentinel, Defender, Monitor, Backup)
- governance: policy, budgets, Purview, EU AI Act register
- devops: repositories, pipelines and teams
Use the label and the connections for custom or unclear boxes. Answer only with JSON:
{"stages": {"<component id>": "<stage>", ...}, "flow": "<one sentence in the user's language that describes the request flow from left to right>"}`;

  async function agentStages(m) {
    const host = W.SB && W.SB.host;
    if (!host || !host.llmChat) throw new Error('no AI provider');
    const zl = {}; const hier = hierarchy(m); m.zones.forEach(z => { zl[z.id] = z.label; });
    const comps = m.nodes.map(n => ({ id: n.id, kind: n.kind, label: n.label, container: hier.np[n.id] ? zl[hier.np[n.id]] : null }));
    const edges = m.edges.map(e => ({ from: e.from, to: e.to, kind: e.kind || 'traffic', label: e.label || undefined }));
    const lang = W.SB.i18n && W.SB.i18n.lang === 'de' ? 'German' : 'English';
    const user = `Language for "flow": ${lang}.\nComponents:\n${JSON.stringify(comps)}\nConnections:\n${JSON.stringify(edges)}`;
    const raw = await host.llmChat(SYSTEM, [{ role: 'user', content: user }], 2500);
    const text = typeof raw === 'string' ? raw : (raw && (raw.text || raw.content)) || '';
    const j = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
    return { stages: validStages(m, j.stages || {}), flow: String(j.flow || '').slice(0, 300) };
  }

  // ------------------------------------------------------------------ app glue
  async function run(opts) {
    opts = opts || {};
    const core = W.SB.core, S = core.S;
    const L = (x, v) => (W.SB.i18n ? W.SB.i18n.t(x, v) : x.replace(/\{(\w+)\}/g, (a, k) => (v && v[k] != null ? v[k] : a)));
    if (S.level !== 'logical' || S.mode !== 'topology') { core.toast(L('Organize works on the logical map in the Topology view.')); return null; }
    if (S.busy) { core.toast(L('A simulation is already running.')); return null; }
    const m = S.model;
    if (m.nodes.length < 2) { core.toast(L('Nothing to organize yet.')); return null; }
    let stages = localStages(m), flow = '', by = 'rules';
    let useAgent = false;
    if (opts.agent !== false && W.SB.settings && W.SB.settings.aiState && W.SB.host && W.SB.host.getSettings) {
      try { useAgent = W.SB.settings.aiState(await W.SB.host.getSettings()).cls !== 'off'; } catch (e) { useAgent = false; }
    }
    if (useAgent) {
      core.toast(L('The agent sorts {n} components into a logical flow…', { n: m.nodes.length }));
      try {
        const a = await agentStages(m);
        stages = Object.assign(stages, a.stages); flow = a.flow; by = 'agent';
      } catch (e) {
        core.toast(L('The agent could not help ({msg}); the local rules sort the map.', { msg: String(e.message || e).slice(0, 80) }));
      }
    }
    const p = plan(m, stages);
    core.commit();
    const from = {};
    m.nodes.forEach(n => { from[n.id] = { x: n.x, y: n.y }; });
    const zfrom = {};
    m.zones.forEach(z => { zfrom[z.id] = { x: z.x, y: z.y, w: z.w, h: z.h }; });
    apply(m, p);
    await animate(core, m, from, zfrom);
    core.afterModelChange(true);
    core.fit();
    const msg = L('Organized: {c0} → {c1} crossings, {o0} → {o1} connections over other components. Ctrl+Z restores the previous layout.', { c0: p.before.crossings, c1: p.after.crossings, o0: p.before.overComponents, o1: p.after.overComponents });
    core.toast(flow ? msg + ' ' + flow : msg);
    if (W.SB.bus) W.SB.bus.emit('organized', { by, flow, before: p.before, after: p.after });
    return { by, flow, before: p.before, after: p.after, stages };
  }
  // short move animation from the old to the new layout
  async function animate(core, m, from, zfrom) {
    const to = {}, zto = {};
    m.nodes.forEach(n => { to[n.id] = { x: n.x, y: n.y }; });
    m.zones.forEach(z => { zto[z.id] = { x: z.x, y: z.y, w: z.w, h: z.h }; });
    const reduce = W.matchMedia && W.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || typeof requestAnimationFrame === 'undefined') return;
    const t0 = performance.now(), dur = 650, ease = t => 1 - Math.pow(1 - t, 3);
    await new Promise(res => {
      const step = now => {
        const k = ease(Math.min(1, (now - t0) / dur));
        m.nodes.forEach(n => { const a = from[n.id], b = to[n.id]; if (a && b) { n.x = a.x + (b.x - a.x) * k; n.y = a.y + (b.y - a.y) * k; } });
        m.zones.forEach(z => { const a = zfrom[z.id], b = zto[z.id]; if (a && b) { z.x = a.x + (b.x - a.x) * k; z.y = a.y + (b.y - a.y) * k; z.w = a.w + (b.w - a.w) * k; z.h = a.h + (b.h - a.h) * k; } });
        core.renderZones ? core.renderZones() : null; core.renderEdges(); core.renderNodes();
        if (k < 1) requestAnimationFrame(step); else res();
      };
      requestAnimationFrame(step);
    });
    m.nodes.forEach(n => Object.assign(n, to[n.id]));
    m.zones.forEach(z => Object.assign(z, zto[z.id]));
  }

  W.SB = W.SB || {};
  W.SB.organize = { run, plan, apply, metrics, localStages, agentStages, hierarchy, STAGES, BANDS, SYSTEM };
})();
