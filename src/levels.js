// Three connected levels: Architecture (arc42) -> Logical (map) -> Technical (service internals).
// Drill-down and drill-up travel as events on SB.bus; the level map shows where you are.
'use strict';

(function () {
  const core = window.SB.core;
  const { S, C, I, EN, $, $$, esc, toast } = core;
  const K = window.Knowledge;
  const bus = window.SB.bus;
  const LEVELS = ['architecture', 'logical', 'technical'];
  const NAMES = { architecture: 'Architecture (arc42)', logical: 'Logical (map)', technical: 'Technical (services)' };
  let focus = { blockId: null, nodeId: null };
  let mapOn = false;

  // ------------------------------------------------------------------ helpers
  const inside = (z, n) => n.x >= z.x && n.x <= z.x + z.w && n.y >= z.y && n.y <= z.y + z.h;
  function blocks() {
    // building blocks = scopes that structure the solution (not the region, which is the deployment)
    const zs = S.model.zones.filter(z => z.kind !== 'region' && z.kind !== 'subnet' && z.kind !== 'rg');
    const out = zs.map(z => {
      // a node belongs to the smallest scope that contains it
      const nodes = S.model.nodes.filter(n => inside(z, n) && !zs.some(o => o !== z && inside(o, n) && o.w * o.h < z.w * z.h));
      return { id: z.id, title: z.label, kind: (C.ZONE_BY_KIND[z.kind] || {}).label || z.kind, zone: z, nodes };
    }).filter(b => b.nodes.length);
    const assigned = new Set(out.flatMap(b => b.nodes.map(n => n.id)));
    const rest = S.model.nodes.filter(n => !assigned.has(n.id));
    if (rest.length) out.push({ id: '_external', title: 'External systems and services', kind: 'outside the scopes', zone: null, nodes: rest });
    return out;
  }
  function blockOfNode(id) { return blocks().find(b => b.nodes.some(n => n.id === id)); }
  function findingsOf(id) { return S.findings.concat(S.aiFindings).filter(f => (f.nodes || []).includes(id)); }
  function firstSentence(t) { return (t || '').split(/(?<=\.)\s/)[0]; }

  // ------------------------------------------------------------------ navigation
  async function go(level, opts) {
    opts = opts || {};
    if (!LEVELS.includes(level)) return;
    const from = S.level;
    if (from === 'logical' && level !== 'logical') { core.stopAnimations(); }
    S.level = level;
    $$('#levelSeg button').forEach(b => b.classList.toggle('on', b.dataset.level === level));
    $('#viewSeg').classList.toggle('disabled', level !== 'logical');
    const deeper = LEVELS.indexOf(level) > LEVELS.indexOf(from);
    const anim = deeper ? 'drill-in' : 'drill-out';
    $('#canvas').classList.toggle('hidden', level !== 'logical');
    $('#zoomCtl').style.display = level === 'logical' ? '' : 'none';
    $('#scenarioCard').style.display = level === 'logical' ? '' : 'none';
    $('#archView').classList.toggle('hidden', level !== 'architecture');
    $('#techView').classList.toggle('hidden', level !== 'technical');
    const target = level === 'architecture' ? $('#archView') : level === 'technical' ? $('#techView') : $('#canvas');
    if (level === 'architecture') renderArch();
    if (level === 'technical') renderTech();
    target.classList.remove('drill-in', 'drill-out'); void target.offsetWidth; target.classList.add(anim);
    if (level === 'logical') { core.renderAll(); if (!opts.keepView) requestAnimationFrame(() => core.fit()); }
    crumbs(); drawMap();
    bus.emit('level', level);
  }

  bus.on('drill', async d => {
    if (d.to === 'technical') { if (d.nodeId) focus.nodeId = d.nodeId; await go('technical'); }
    else if (d.to === 'logical') {
      await go('logical', { keepView: true });
      if (d.blockId) focusBlock(d.blockId);
      else if (d.nodeId) focusNode(d.nodeId);
      else core.fit();
    } else if (d.to === 'architecture') {
      if (d.nodeId) { const b = blockOfNode(d.nodeId); focus.blockId = b && b.id; focus.nodeId = d.nodeId; }
      await go('architecture');
      const el = focus.blockId && $(`#archView [data-block="${focus.blockId}"]`);
      if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.style.borderColor = 'var(--primary)'; setTimeout(() => { el.style.borderColor = ''; }, 2200); }
    }
    crumbs(); drawMap();
  });

  function focusNode(id) {
    const n = core.nodeById(id); if (!n) return;
    core.select({ type: 'node', id });
    const r = core.svg.getBoundingClientRect();
    const k = Math.max(S.view.k, 0.9);
    S.view.k = k; S.view.x = r.width / 2 - core.pos(id).x * k; S.view.y = r.height / 2 - core.pos(id).y * k;
    core.applyView(); core.flashNode(id);
    focus.nodeId = id; const b = blockOfNode(id); focus.blockId = b && b.id;
  }
  function focusBlock(blockId) {
    const b = blocks().find(x => x.id === blockId); if (!b) return;
    focus.blockId = blockId;
    if (S.mode !== 'topology') core.setMode('topology');
    if (b.zone) {
      const r = core.svg.getBoundingClientRect(), z = b.zone;
      const k = Math.min(1.4, Math.max(0.3, Math.min((r.width - 80) / z.w, (r.height - 80) / z.h)));
      S.view.k = k; S.view.x = r.width / 2 - (z.x + z.w / 2) * k; S.view.y = r.height / 2 - (z.y + z.h / 2) * k; core.applyView();
      core.select({ type: 'zone', id: z.id });
    }
    const ids = new Set(b.nodes.map(n => n.id));
    core.els.nodes.forEach((g, id) => g.classList.toggle('dim', !ids.has(id)));
    core.els.edges.forEach(g => g.classList.add('dim'));
    setTimeout(() => { core.els.nodes.forEach(g => g.classList.remove('dim')); core.els.edges.forEach(g => g.classList.remove('dim')); }, 2600);
    core.banner('info', `Building block: ${b.title}`, b.nodes.map(n => n.label).join(' · '));
    setTimeout(() => core.banner(null), 3200);
  }

  function crumbs() {
    const parts = [];
    const b = focus.blockId && blocks().find(x => x.id === focus.blockId);
    const n = focus.nodeId && core.nodeById(focus.nodeId);
    parts.push(S.level === 'architecture' ? '<b>Architecture</b>' : 'Architecture');
    if (b) parts.push(esc(b.title));
    parts.push(S.level === 'logical' ? '<b>Logical</b>' : 'Logical');
    if (n) parts.push(esc(n.label));
    parts.push(S.level === 'technical' ? '<b>Technical</b>' : 'Technical');
    $('#crumbs').innerHTML = parts.join(' › ');
  }
  bus.on('model:changed', () => { if (S.level === 'architecture') renderArch(true); if (S.level === 'technical') renderTech(true); drawMap(); });
  bus.on('project:changed', () => { if (S.level === 'architecture') renderArch(true); });
  // keep focus in sync with selection on the map
  bus.on('selection', sel => { if (sel && sel.type === 'node') { focus.nodeId = sel.id; const b = blockOfNode(sel.id); focus.blockId = b && b.id; } else if (sel && sel.type === 'zone') focus.blockId = sel.id; crumbs(); drawMap(); });

  // ------------------------------------------------------------------ architecture level (arc42)
  const SECTIONS = [
    ['goals', '1', 'Introduction and goals'], ['stakeholders', '1.3', 'Stakeholder analysis'], ['constraints', '2', 'Constraints'],
    ['context', '3', 'Context and scope'], ['strategy', '4', 'Solution strategy'], ['blocks', '5', 'Building block view'],
    ['runtime', '6', 'Runtime view'], ['deployment', '7', 'Deployment view'], ['concepts', '8', 'Crosscutting concepts'],
    ['decisions', '9', 'Architecture decisions'], ['quality', '10', 'Quality requirements'], ['risks', '11', 'Risks and technical debt'], ['glossary', '12', 'Glossary']
  ];
  function proj() { return S.project || window.SB.project.newProject({ name: (S.scenario && S.scenario.name) || 'Architecture', description: (S.scenario && S.scenario.description) || '' }); }

  function renderArch(keepScroll) {
    const el = $('#archView'); const top = keepScroll ? el.scrollTop : 0;
    const p = proj();
    const bl = blocks();
    const findings = S.aiFindings.concat(S.findings);
    const used = [...new Set(S.model.nodes.map(n => n.kind))];
    const kStatus = k => { const st = k.status || window.SB.project.evalKpi(k); return `<span class="status ${st}">${st === 'pass' ? 'met' : st === 'fail' ? 'missed' : 'not measured'}</span>`; };
    const sec = (id, num, title, body) => `<section id="arc-${id}"><h2><span class="num">${num}</span>${esc(title)}</h2>${body}</section>`;
    const req = EN.requestPath(S.model);
    const regions = S.model.zones.filter(z => z.kind === 'region');
    const subs = S.model.zones.filter(z => z.kind === 'subscription' || z.kind === 'mg' || z.kind === 'vnet');
    const strategy = [];
    const has = k => S.model.nodes.some(n => n.kind === k);
    if (has('firewall')) strategy.push('Hub-and-spoke network: all egress through Azure Firewall with an FQDN allow-list.');
    if (has('privateendpoint')) strategy.push('PaaS services only via private endpoints; public network access disabled.');
    if (has('entra')) strategy.push('Microsoft Entra ID as the single identity provider' + (has('ca') ? ' with Conditional Access and phishing-resistant MFA.' : '.'));
    if (has('apim')) strategy.push('API Management as AI gateway for authentication, token limits and chargeback.');
    if (has('foundry')) strategy.push('Microsoft Foundry models as Data Zone EU deployments; keyless calls with managed identities.');
    if (has('aml')) strategy.push('Azure Machine Learning for training with scale-to-zero GPU clusters and quality gates before registration.');
    if (has('arc')) strategy.push('Azure Arc extends policy, Defender and monitoring to campus systems (hybrid).');
    if (has('pipeline')) strategy.push('Everything as code: Bicep deployment stacks from Git, deployed by a pipeline with OIDC.');
    if (has('expressroute')) strategy.push('Campus connectivity over ExpressRoute private peering with VPN backup.');

    el.innerHTML = `<div class="doc">
      <nav class="toc">${SECTIONS.map(([id, num, t]) => `<button data-toc="${id}">${num} ${esc(t)}</button>`).join('')}<hr><button data-goto="logical">↓ Logical level</button><button data-goto="technical">↓↓ Technical level</button></nav>
      <div>
        <div class="muted" style="font-size:12px;text-transform:uppercase;letter-spacing:.8px">Architecture level · arc42</div>
        <h1>${esc(p.name)}</h1>
        <div class="muted">${esc(p.customer || '')}${S.project ? '' : ' · <button class="linkbtn" data-act="new">create a project</button> to edit goals, KPIs and decisions'}</div>
        ${sec('goals', '1', 'Introduction and goals', `<p>${esc(p.description || 'No description yet.')}</p>
          <h3>Requirements overview</h3><ul>${p.goals.map(g => `<li>${esc(g)}</li>`).join('')}</ul>
          ${window.SB.usecases ? window.SB.usecases.arc42Html() : ''}
          <h3>Quality goals (KPIs)</h3><table class="t"><tr><th>KPI</th><th>Category</th><th>Target</th><th>Actual</th><th>Status</th></tr>${p.kpis.map(k => `<tr><td>${esc(k.name)}</td><td>${esc(k.category || '')}</td><td>${esc(k.target)} ${esc(k.unit || '')}</td><td>${k.actual == null ? '–' : esc(k.actual)}</td><td>${kStatus(k)}</td></tr>`).join('')}</table>`)}
        ${sec('stakeholders', '1.3', 'Stakeholder analysis', `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:18px;align-items:start"><div class="card" style="max-width:480px">${stakeholderGrid(p.stakeholders)}</div>
          <table class="t"><tr><th>#</th><th>Stakeholder</th><th>Role</th><th>Expectations</th></tr>${p.stakeholders.map((s, i) => `<tr><td class="muted">${i + 1}</td><td>${esc(s.name)}</td><td>${esc(s.role)}</td><td>${esc(s.expectations)}</td></tr>`).join('')}</table></div>`)}
        ${sec('constraints', '2', 'Constraints', `<ul>${p.constraints.map(c => `<li>${esc(c)}</li>`).join('')}</ul>`)}
        ${sec('context', '3', 'Context and scope', `<p class="muted">Business and technical context: who and what interacts with the system. Click an actor to see it on the logical level.</p><div class="card">${contextDiagram(p)}</div>`)}
        ${sec('strategy', '4', 'Solution strategy', `<ul>${strategy.map(x => `<li>${esc(x)}</li>`).join('') || '<li>Add components to derive the strategy.</li>'}</ul>`)}
        ${sec('blocks', '5', 'Building block view (level 1)', `<p class="muted">Click a building block to drill down to the logical level; click a component to jump straight to its technical sheet.</p><div class="cards">${bl.map(b => `<div class="card bb" data-block="${b.id}"><div class="bb-title">${esc(b.title)}</div><div class="muted" style="font-size:11px;margin-bottom:8px">${esc(b.kind)} · ${b.nodes.length} components</div><div class="bb-items">${b.nodes.map(n => `<span class="pill clickable" data-tech="${n.id}">${esc(n.label)}</span>`).join('')}</div></div>`).join('')}</div>`)}
        ${sec('runtime', '6', 'Runtime view', `${window.SB.usecases ? window.SB.usecases.runtimeHtml() : ''}<h3>Scenario: employee request (shortest network path)</h3>${req ? `<p>${req.map(id => `<span class="pill clickable" data-node="${id}">${esc(core.nodeById(id).label)}</span>`).join(' → ')}</p>` : '<p class="muted">No request path from employees to a service yet.</p>'}
          <div class="cards"><div class="card bb" data-run="simulate"><div class="bb-title">Security simulation</div><div class="muted">Request flow, attack paths, breach animation</div></div><div class="card bb" data-run="order-gpu"><div class="bb-title">Order a GPU instance</div><div class="muted">Catalog order → policy → quota → approval → Bicep → handover</div></div><div class="card bb" data-run="order-chatbot"><div class="bb-title">Chatbot with company data</div><div class="muted">Onboarding, indexing, evaluation, load test, live chat</div></div><div class="card bb" data-run="order-ml"><div class="bb-title">ML training with quality gates</div><div class="muted">Loss curves, evaluation, fairness, canary</div></div></div>`)}
        ${sec('deployment', '7', 'Deployment view', `<table class="t"><tr><th>Scope</th><th>Type</th><th>Components</th></tr>${regions.concat(subs).map(z => `<tr><td>${esc(z.label)}</td><td>${esc((C.ZONE_BY_KIND[z.kind] || {}).label)}</td><td>${S.model.nodes.filter(n => inside(z, n)).length}</td></tr>`).join('')}</table>
          <div class="row"><button data-act="bicep">Show Bicep + scripts</button><button data-act="deploy-sim">Simulate deployment</button><button data-act="rebuild-sim">Destroy + rebuild</button></div>`)}
        ${sec('concepts', '8', 'Crosscutting concepts', `<div class="cards">${C.PILLARS.map(pl => { const comps = S.model.nodes.filter(n => (core.compOf(n).pillars || []).includes(pl.id)); const fs = findings.filter(f => f.pillar === pl.id); return `<div class="card" style="border-top:3px solid ${pl.color}"><div class="bb-title" style="font-family:var(--serif);font-size:15px">${esc(pl.name)}</div><div class="muted" style="margin:4px 0 8px">${comps.length} components · ${fs.length} open findings</div><div class="bb-items">${comps.slice(0, 12).map(n => `<span class="pill clickable" data-tech="${n.id}">${esc(n.label)}</span>`).join('')}</div></div>`; }).join('')}</div>`)}
        ${sec('decisions', '9', 'Architecture decisions', p.adrs.map(a => `<div class="card" style="margin-bottom:10px"><div style="display:flex;gap:10px;align-items:baseline"><b>${esc(a.id)}</b><span style="font-family:var(--serif);font-size:15px">${esc(a.title)}</span><span class="status open">${esc(a.status)}</span><span class="muted">${esc(a.date || '')}</span></div><div class="grid3" style="margin-top:8px"><div><div class="muted">Context</div>${esc(a.context)}</div><div><div class="muted">Decision</div>${esc(a.decision)}</div><div><div class="muted">Consequences</div>${esc(a.consequences)}</div></div></div>`).join('') + (S.project ? '<button data-act="project">Edit decisions…</button>' : ''))}
        ${sec('quality', '10', 'Quality requirements', `<table class="t"><tr><th>Quality scenario</th><th>Measured by</th><th>Target</th><th>Actual</th><th>Status</th></tr>${p.kpis.map(k => `<tr><td>${esc(k.name)}</td><td>${esc(k.metric ? (window.SB.project.METRICS[k.metric] || {}).label || k.metric : 'manual')}</td><td>${esc(k.target)} ${esc(k.unit || '')}</td><td>${k.actual == null ? '–' : esc(k.actual)}</td><td>${kStatus(k)}</td></tr>`).join('')}</table>`)}
        ${sec('risks', '11', 'Risks and technical debt', findings.length ? `<table class="t"><tr><th>Severity</th><th>Risk</th><th>Component</th></tr>${findings.map(f => `<tr><td><span class="sev ${f.severity}">${f.severity}</span></td><td>${esc(f.title)}</td><td>${(f.nodes || []).map(id => core.nodeById(id) ? `<span class="pill clickable" data-node="${id}">${esc(core.nodeById(id).label)}</span>` : '').join(' ')}</td></tr>`).join('')}</table>` : '<p class="muted">No open risks from the rule engine. Run the simulations and the AI validation for a deeper review.</p>')}
        ${sec('glossary', '12', 'Glossary', `<table class="t"><tr><th>Term</th><th>Meaning in this architecture</th></tr>${used.map(k => { const c = C.COMP_BY_KIND[k], kb = K.get(k); return `<tr><td>${esc(c.label)}</td><td>${esc(firstSentence(kb && kb.how))}</td></tr>`; }).join('')}</table>`)}
      </div></div>`;
    el.scrollTop = top;
    el.querySelectorAll('[data-toc]').forEach(b => b.onclick = () => { const t = $('#arc-' + b.dataset.toc); if (t) t.scrollIntoView({ behavior: 'smooth' }); });
    el.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => go(b.dataset.goto));
    el.querySelectorAll('[data-block]').forEach(b => b.onclick = ev => { if (ev.target.closest('[data-tech]')) return; bus.emit('drill', { to: 'logical', blockId: b.dataset.block }); });
    el.querySelectorAll('[data-tech]').forEach(b => b.onclick = ev => { ev.stopPropagation(); bus.emit('drill', { to: 'technical', nodeId: b.dataset.tech }); });
    el.querySelectorAll('[data-node]').forEach(b => b.onclick = () => bus.emit('drill', { to: 'logical', nodeId: b.dataset.node }));
    el.querySelectorAll('[data-run]').forEach(b => b.onclick = () => core.runAct(b.dataset.run));
    el.querySelectorAll('[data-uc-play]').forEach(b => b.onclick = () => window.SB.usecases.play(b.dataset.ucPlay));
  }

  function stakeholderGrid(list) {
    const W = 420, H = 300, x0 = 40, y0 = 14, x1 = W - 14, y1 = H - 34;
    const X = v => x0 + (x1 - x0) * (v - 0.5) / 5, Y = v => y1 - (y1 - y0) * (v - 0.5) / 5;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    let s = `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" fill="none" stroke="#2b2c30"/><line x1="${mx}" x2="${mx}" y1="${y0}" y2="${y1}" stroke="#2b2c30"/><line x1="${x0}" x2="${x1}" y1="${my}" y2="${my}" stroke="#2b2c30"/>`;
    [['Keep satisfied', x0 + 6, y0 + 14], ['Manage closely', mx + 6, y0 + 14], ['Monitor', x0 + 6, my + 14], ['Keep informed', mx + 6, my + 14]].forEach(([t, x, y]) => { s += `<text x="${x}" y="${y}" font-size="11" fill="#8e9198">${t}</text>`; });
    s += `<text x="${(x0 + x1) / 2}" y="${H - 8}" text-anchor="middle" font-size="11" fill="#8e9198">interest →</text><text x="12" y="${my}" transform="rotate(-90 12 ${my})" text-anchor="middle" font-size="11" fill="#8e9198">power →</text>`;
    const seen = {};
    list.forEach((st, i) => {
      const key = st.power + '-' + st.interest, k = seen[key] = (seen[key] || 0) + 1;
      // markers that share a cell are spread horizontally
      const x = X(st.interest) + (k - 1) * 20, y = Y(st.power);
      const c = st.power >= 3 && st.interest >= 3 ? '#2ad8ca' : st.power >= 3 ? '#ffa94d' : st.interest >= 3 ? '#7fa3e6' : '#8e9198';
      s += `<g><title>${esc(st.name)}</title><circle cx="${x}" cy="${y}" r="9" fill="${c}"/><text x="${x}" y="${y + 3.8}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#0b0b0c">${i + 1}</text></g>`;
    });
    const rows = Math.ceil(list.length / 2), lh = 16, Hl = H + 8 + rows * lh;
    list.forEach((st, i) => {
      const col = i % 2, row = Math.floor(i / 2), lx = x0 + col * ((x1 - x0) / 2), ly = H + 8 + row * lh + 10;
      s += `<text x="${lx}" y="${ly}" font-size="11" fill="#ecebe7"><tspan font-weight="700" fill="#8e9198">${i + 1}</tspan>  ${esc(st.name.length > 26 ? st.name.slice(0, 25) + '…' : st.name)}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${Hl}" width="100%">${s}</svg>`;
  }

  function contextDiagram(p) {
    const actors = S.model.nodes.filter(n => core.compOf(n).layer === 0 && n.kind !== 'attacker');
    const W = 900, H = Math.max(300, 120 + Math.ceil(actors.length / 2) * 64), cx = W / 2, cy = H / 2;
    const left = actors.filter((_, i) => i % 2 === 0), right = actors.filter((_, i) => i % 2 === 1);
    let s = `<defs><marker id="ctxa" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#8e9198"/></marker></defs>`;
    s += `<rect x="${cx - 140}" y="${cy - 60}" width="280" height="120" rx="6" fill="rgba(42,216,202,.08)" stroke="#2ad8ca" stroke-width="2"/><text x="${cx}" y="${cy - 10}" text-anchor="middle" font-family="Literata, Georgia, serif" font-size="17" fill="#ecebe7">${esc(p.name.length > 30 ? p.name.slice(0, 29) + '…' : p.name)}</text><text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="11.5" fill="#8e9198">system on Azure · ${S.model.nodes.filter(n => core.compOf(n).layer > 0).length} components</text>`;
    const place = (arr, side) => arr.forEach((n, i) => {
      const y = 60 + i * ((H - 120) / Math.max(1, arr.length - 1 || 1));
      const yy = arr.length === 1 ? cy : y, x = side < 0 ? 40 : W - 240;
      const c = C.CATEGORIES[core.compOf(n).cat].color;
      const kinds = [...new Set(S.model.edges.filter(e => e.from === n.id || e.to === n.id).map(e => e.kind))].join(', ') || 'no interface yet';
      s += `<g class="clickable" data-node="${n.id}" style="cursor:pointer"><rect x="${x}" y="${yy - 22}" width="200" height="44" rx="5" fill="#141518" stroke="${c}"/><g transform="translate(${x + 10},${yy - 12}) scale(1)" fill="none" stroke="${c}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${I.GLYPHS[core.compOf(n).icon]}</g><text x="${x + 42}" y="${yy - 2}" font-size="12.5" fill="#ecebe7">${esc(n.label.length > 22 ? n.label.slice(0, 21) + '…' : n.label)}</text><text x="${x + 42}" y="${yy + 13}" font-size="10.5" fill="#8e9198">${esc(kinds)}</text></g>`;
      const ex = side < 0 ? x + 200 : x, tx = side < 0 ? cx - 140 : cx + 140;
      s += `<path d="M${ex} ${yy}C${(ex + tx) / 2} ${yy} ${(ex + tx) / 2} ${cy} ${tx} ${cy}" fill="none" stroke="#55575d" stroke-width="1.3" marker-end="url(#ctxa)"/>`;
    });
    place(left, -1); place(right, 1);
    if (!actors.length) s += `<text x="${cx}" y="${cy + 90}" text-anchor="middle" font-size="12" fill="#8e9198">Add users, campus systems or SaaS from the palette to populate the context.</text>`;
    return `<svg viewBox="0 0 ${W} ${H}" width="100%">${s}</svg>`;
  }

  // ------------------------------------------------------------------ technical level
  function renderTech(keep) {
    const el = $('#techView');
    const top = keep ? el.scrollTop : 0;
    let n = focus.nodeId && core.nodeById(focus.nodeId);
    const byLayer = {};
    S.model.nodes.forEach(x => { const l = core.compOf(x).layer; (byLayer[l] = byLayer[l] || []).push(x); });
    const list = Object.keys(byLayer).sort((a, b) => b - a).map(l => `<div class="grp">L${l} · ${esc(C.LAYERS[l].short)}</div>` + byLayer[l].map(x => `<button data-sel="${x.id}" class="${n && n.id === x.id ? 'on' : ''}">${I.tileHtml(core.compOf(x), 20)}<span>${esc(x.label)}</span></button>`).join('')).join('');
    el.innerHTML = `<div class="tech"><div class="tech-list"><div class="muted" style="font-size:12px;text-transform:uppercase;letter-spacing:.8px;margin-bottom:6px">Technical level</div>${list || '<div class="muted">No components.</div>'}</div><div class="sheet" id="sheet">${n ? sheet(n) : overview()}</div></div>`;
    el.scrollTop = top;
    el.querySelectorAll('[data-sel]').forEach(b => b.onclick = () => { focus.nodeId = b.dataset.sel; renderTech(); crumbs(); drawMap(); });
    el.querySelectorAll('[data-up]').forEach(b => b.onclick = () => bus.emit('drill', { to: b.dataset.up, nodeId: n && n.id }));
    el.querySelectorAll('[data-nb]').forEach(b => b.onclick = () => { focus.nodeId = b.dataset.nb; renderTech(); crumbs(); drawMap(); });
    el.querySelectorAll('[data-docs]').forEach(b => b.onclick = () => window.host.openExternal(b.dataset.docs));
    el.querySelectorAll('[data-notes]').forEach(b => b.onclick = () => window.SB.notes.open(b.dataset.notes));
    if (window.SB.notes) window.SB.notes.bindLinks(el);
    el.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => { navigator.clipboard.writeText($('#bicepSnippet').textContent).then(() => toast('Bicep copied.', 'good')); });
    core.bindFindingButtons(el);
  }
  function overview() {
    return `<h1>Technical level</h1><p class="muted">Select a component on the left, or double-click one on the logical map, to see how it works, how it is built, how it is configured in this design and its Bicep definition.</p>
      <div class="cards">${S.model.nodes.slice(0, 60).map(n => { const kb = K.get(n.kind); return `<div class="card bb" data-nb="${n.id}"><div style="display:flex;gap:8px;align-items:center">${I.tileHtml(core.compOf(n), 26)}<div class="bb-title" style="margin:0">${esc(n.label)}</div></div><div class="muted" style="margin-top:6px;font-size:11.5px;line-height:1.4">${esc(firstSentence(kb && kb.how))}</div></div>`; }).join('')}</div>`;
  }
  function sheet(n) {
    const c = core.compOf(n), kb = n.kind === 'custom' ? { how: (n.look && n.look.desc) || 'Custom building block defined in this project. Add a description in Properties.', parts: [], security: [], cost: [] } : (K.get(n.kind) || { how: 'No technical description available.', parts: [], security: [], cost: [] });
    const b = blockOfNode(n.id);
    const fs = findingsOf(n.id);
    const flagged = new Set(fs.flatMap(f => f.fix && f.fix.type === 'props' ? Object.keys(f.fix.props) : []));
    const nbs = S.model.edges.filter(e => e.from === n.id || e.to === n.id).map(e => ({ id: e.from === n.id ? e.to : e.from, kind: e.kind, label: e.label })).filter(x => core.nodeById(x.id));
    const snippet = window.SB.bicep ? window.SB.bicep.snippet(n) : '';
    return `<div class="crumbbar"><button data-up="architecture">↑↑ Architecture${b ? ': ' + esc(b.title) : ''}</button><button data-up="logical">↑ Logical: show on map</button><span>›</span><b style="color:var(--primary)">${esc(n.label)}</b></div>
      <div style="display:flex;gap:14px;align-items:center;margin-bottom:6px">${I.tileHtml(c, 54)}<div><h1>${esc(n.label)}</h1><div class="muted">${esc(c.label)} · ${esc(C.CATEGORIES[c.cat].name)} · Layer ${c.layer}: ${esc(C.LAYERS[c.layer].name)}${kb.bicep ? ' · <code>' + esc(kb.bicep) + '</code>' : ''}</div></div></div>
      <div class="chips">${(c.pillars || []).map(id => { const p = C.PILLARS.find(x => x.id === id); return `<span class="chip" style="border-color:${p.color};color:${p.color}">${p.name}</span>`; }).join('')}</div>
      ${window.SB.notes ? `<h3 style="display:flex;align-items:center;gap:10px">My notes <button data-notes="${esc(n.id)}" style="font-size:11.5px;padding:2px 8px">${n.notes && n.notes.trim() ? 'Edit' : 'Add'}</button></h3>${n.notes && n.notes.trim() ? `<div class="notes-preview" style="max-height:none">${window.SB.notes.render(n.notes)}</div>` : '<p class="muted">No notes yet.</p>'}` : ''}
      <h3>How it works</h3><p>${esc(kb.how)}</p>
      ${(n.extra || []).filter(r => r.key || r.value).length ? `<h3>Own properties</h3><div class="kv card" style="padding:0">${n.extra.filter(r => r.key || r.value).map(r => `<div>${esc(r.key)}</div><div>${esc(r.value)}</div>`).join('')}</div>` : ''}
      <h3>How it is built</h3><div class="card">${structure(n, kb, nbs)}</div>
      <h3>Configuration in this design</h3>${c.props.length ? `<div class="kv card" style="padding:0">${c.props.map(pd => `<div>${esc(pd.label)}</div><div class="${flagged.has(pd.key) ? 'warn' : ''}">${esc(String(n.props[pd.key]))}${flagged.has(pd.key) ? ' ⚠ see finding' : ''}</div>`).join('')}</div>` : '<p class="muted">No configurable settings in the simulator.</p>'}
      <h3>Security and compliance</h3><ul>${(kb.security || []).map(x => `<li>${esc(x)}</li>`).join('')}</ul>${fs.map(core.findingHtml).join('')}
      <h3>Cost drivers</h3><ul>${(kb.cost || []).map(x => `<li>${esc(x)}</li>`).join('') || '<li>None in the simulator.</li>'}</ul>
      <h3>Connections</h3><div class="chips">${nbs.map(x => `<button class="chipbtn" data-nb="${x.id}">${esc(core.nodeById(x.id).label)} <span class="muted">(${esc(x.kind)}${x.label ? ': ' + esc(x.label) : ''})</span></button>`).join('') || '<span class="muted">none</span>'}</div>
      ${snippet ? `<h3 style="display:flex;align-items:center;gap:10px">Bicep (generated) <button data-copy="1" style="font-size:11.5px;padding:2px 8px">Copy</button></h3><pre class="code" id="bicepSnippet">${esc(snippet)}</pre>` : ''}
      <div class="row"><button data-docs="${esc(K.docsUrl(c.label))}">Microsoft Learn documentation ↗</button></div>`;
  }
  function structure(n, kb, nbs) {
    const parts = kb.parts || [];
    const cols = 2, bw = 300, bh = 34, gap = 10, pad = 16;
    const rows = Math.ceil(parts.length / cols);
    const innerH = rows * (bh + gap) - gap;
    const H = Math.max(140, innerH + pad * 2 + 30);
    const cat = C.CATEGORIES[core.compOf(n).cat].color;
    let s = `<rect x="10" y="10" width="${cols * (bw + gap) - gap + pad * 2}" height="${H - 20}" rx="6" fill="none" stroke="${cat}" stroke-dasharray="5 4"/><text x="${10 + pad}" y="${10 + 20}" font-size="12" fill="${cat}" font-weight="600">${esc(n.label)}</text>`;
    parts.forEach((pt, i) => {
      const x = 10 + pad + (i % cols) * (bw + gap), y = 10 + 30 + Math.floor(i / cols) * (bh + gap);
      s += `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="4" fill="#1b1c20" stroke="#2b2c30"/><text x="${x + 10}" y="${y + 21}" font-size="11.5" fill="#ecebe7">${esc(pt.length > 46 ? pt.slice(0, 45) + '…' : pt)}</text>`;
    });
    const X = cols * (bw + gap) - gap + pad * 2 + 40;
    nbs.slice(0, 8).forEach((nb, i) => {
      const y = 22 + i * 30, nn = core.nodeById(nb.id);
      s += `<line x1="${X - 30}" x2="${X}" y1="${H / 2}" y2="${y + 10}" stroke="#55575d"/><text x="${X + 6}" y="${y + 14}" font-size="11" fill="#a9a7a0">${esc(nn.label.length > 22 ? nn.label.slice(0, 21) + '…' : nn.label)}</text>`;
    });
    return `<svg viewBox="0 0 ${X + 180} ${Math.max(H, 30 + nbs.slice(0, 8).length * 30)}" width="100%">${s}</svg>`;
  }

  // ------------------------------------------------------------------ level map
  function drawMap() {
    const el = $('#levelMap');
    el.classList.toggle('hidden', !mapOn);
    $('#stage').classList.toggle('map-on', mapOn);
    $('#mapBtn').classList.toggle('on', mapOn);
    if (!mapOn) return;
    const W = 280, H = 236;
    const plane = (i, lvl) => {
      const y = 18 + i * 70, on = S.level === lvl;
      const pts = `${30},${y + 22} ${150},${y} ${270},${y + 22} ${150},${y + 44}`;
      return `<g class="plane" data-plane="${lvl}"><polygon points="${pts}" fill="${on ? 'rgba(42,216,202,.16)' : 'rgba(255,255,255,.03)'}" stroke="${on ? '#2ad8ca' : '#3a3c42'}" stroke-width="${on ? 2 : 1.2}"/><text x="10" y="${y + 26}" font-size="11" fill="${on ? '#2ad8ca' : '#8e9198'}" text-anchor="start">${i + 1}</text></g>`;
    };
    let s = plane(0, 'architecture') + plane(1, 'logical') + plane(2, 'technical');
    // building blocks on the architecture plane
    const bl = blocks().slice(0, 8);
    bl.forEach((b, i) => { const x = 82 + i * 18, y = 36 - (i % 2) * 5; s += `<rect x="${x}" y="${y}" width="13" height="8" rx="1.5" fill="${focus.blockId === b.id ? '#ffa94d' : '#7fa3e6'}" opacity=".9" pointer-events="none"/>`; });
    // minimap of the logical canvas on the middle plane
    const ns = S.model.nodes;
    if (ns.length) {
      const xs = ns.map(n => n.x), ys = ns.map(n => n.y);
      const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
      ns.forEach(n => {
        const u = (n.x - minx) / ((maxx - minx) || 1), v = (n.y - miny) / ((maxy - miny) || 1);
        const px = 150 + (u - v) * 102, py = 88 + 3 + (u + v) * 19;
        const f = focus.nodeId === n.id;
        s += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${f ? 3.6 : 1.8}" fill="${f ? '#ffa94d' : C.CATEGORIES[core.compOf(n).cat].color}" pointer-events="none"/>`;
      });
    }
    const n = focus.nodeId && core.nodeById(focus.nodeId);
    if (n) s += `<line x1="150" x2="150" y1="40" y2="180" stroke="#ffa94d" stroke-dasharray="3 3" pointer-events="none"/><text x="150" y="${18 + 140 + 26}" text-anchor="middle" font-size="11" fill="#ffa94d" pointer-events="none">${esc(n.label.length > 26 ? n.label.slice(0, 25) + '…' : n.label)}</text>`;
    const b = focus.blockId && blocks().find(x => x.id === focus.blockId);
    el.innerHTML = `<div class="lm-head"><span>Level map</span><button class="icon" id="lmClose" title="Hide (M)">✕</button></div>
      <svg viewBox="0 0 ${W} ${H}" width="100%">${s}</svg>
      <div class="muted" style="font-size:11px;line-height:1.5">1 ${esc(NAMES.architecture)}${b ? ': <b style="color:#ffa94d">' + esc(b.title) + '</b>' : ''}<br>2 ${esc(NAMES.logical)} · ${S.model.nodes.length} components<br>3 ${esc(NAMES.technical)}${n ? ': <b style="color:#ffa94d">' + esc(n.label) + '</b>' : ''}<br>Click a plane to switch level.</div>`;
    el.querySelectorAll('[data-plane]').forEach(p => p.onclick = () => go(p.dataset.plane));
    $('#lmClose').onclick = () => { mapOn = false; drawMap(); };
  }

  $$('#levelSeg button').forEach(b => b.addEventListener('click', () => go(b.dataset.level)));
  core.ACTIONS.levelmap = () => { mapOn = !mapOn; try { localStorage.setItem('sbsim.map', mapOn ? '1' : '0'); } catch (e) { /* ignore */ } drawMap(); };
  try { mapOn = localStorage.getItem('sbsim.map') === '1'; } catch (e) { /* ignore */ }

  window.SB.levels = { go, renderArch, renderTech, blocks, blockOfNode, focus, drawMap, focusNode, focusBlock, contextDiagram, stakeholderGrid, setMap: v => { mapOn = v; drawMap(); } };
})();
