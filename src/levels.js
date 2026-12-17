// Three connected levels: Architecture (arc42) -> Logical (map) -> Technical (service internals).
// Drill-down and drill-up travel as events on SB.bus; the level map shows where you are.
'use strict';

(function () {
  const core = window.SB.core;
  const { S, C, I, EN, $, $$, esc, toast } = core;
  const K = window.Knowledge;
  const bus = window.SB.bus;
  const LEVELS = ['architecture', 'logical', 'technical'];
  // with an ArchiMate or C4 project the layers (lx:...) sit between the arc42 document and the Azure map (layers.js)
  const allLevels = () => (window.SB.layers ? ['architecture'].concat(window.SB.layers.levels(), ['logical', 'technical']) : LEVELS);
  const levelName = l => (NAMES[l] || (window.SB.layers && window.SB.layers.names(l) ? window.SB.layers.names(l).name : l));
  const NAMES = { architecture: 'Architecture (arc42)', logical: 'Logical (map)', technical: 'Technical (services)' };
  let focus = { blockId: null, nodeId: null, techTab: 'workflow', wf: null };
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
    if (!allLevels().includes(level)) return;
    const from = S.level;
    const isLx = level.startsWith('lx:');
    if (from === 'logical' && level !== 'logical') { core.stopAnimations(); }
    S.level = level;
    $$('#levelSeg button').forEach(b => b.classList.toggle('on', b.dataset.level === level));
    $('#viewSeg').classList.toggle('disabled', level !== 'logical');
    const deeper = allLevels().indexOf(level) > allLevels().indexOf(from);
    const anim = deeper ? 'drill-in' : 'drill-out';
    $('#canvas').classList.toggle('hidden', level !== 'logical');
    $('#zoomCtl').style.display = level === 'logical' ? '' : 'none';
    $('#scenarioCard').style.display = level === 'logical' ? '' : 'none';
    $('#archView').classList.toggle('hidden', level !== 'architecture');
    $('#techView').classList.toggle('hidden', level !== 'technical');
    if (window.SB.layers) { if (isLx) window.SB.layers.show(level.slice(3)); else window.SB.layers.hide(); }
    const target = level === 'architecture' ? $('#archView') : level === 'technical' ? $('#techView') : isLx ? $('#lxView') : $('#canvas');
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
    const T = x => esc(window.SB.i18n ? window.SB.i18n.t(x) : x);
    parts.push(S.level === 'architecture' ? `<b>${T('Architecture')}</b>` : `<span>${T('Architecture')}</span>`);
    if (b) parts.push(`<span data-noi18n>${esc(b.title)}</span>`);
    if (window.SB.layers) window.SB.layers.levels().forEach(l => { const nm = window.SB.layers.names(l).short; parts.push(S.level === l ? `<b>${T(nm)}</b>` : `<span>${T(nm)}</span>`); });
    const lgName = window.SB.layers && window.SB.layers.notation() !== 'none' ? window.SB.notation.LOGICAL[window.SB.layers.notation()].short : 'Logical';
    parts.push(S.level === 'logical' ? `<b>${T(lgName)}</b>` : `<span>${T(lgName)}</span>`);
    if (n) parts.push(`<span data-noi18n>${esc(n.label)}</span>`);
    parts.push(S.level === 'technical' ? `<b>${T('Technical')}</b>` : `<span>${T('Technical')}</span>`);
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

  // ------------------------------------------------------------------ required chapters
  // Every project marks the arc42 chapters it must fill; the view shows which are complete and what is missing.
  const REQUIRED_DEFAULT = ['goals', 'stakeholders', 'constraints', 'context', 'strategy', 'blocks', 'decisions', 'quality', 'risks'];
  const requiredOf = p => (p && Array.isArray(p.requiredChapters) ? p.requiredChapters.filter(id => SECTIONS.some(x => x[0] === id)) : REQUIRED_DEFAULT);
  function strategyLines() {
    const has = k => S.model.nodes.some(n => n.kind === k), out = [];
    if (has('firewall')) out.push('Hub-and-spoke network: all egress through Azure Firewall with an FQDN allow-list.');
    if (has('privateendpoint')) out.push('PaaS services only via private endpoints; public network access disabled.');
    if (has('entra')) out.push('Microsoft Entra ID as the single identity provider' + (has('ca') ? ' with Conditional Access and phishing-resistant MFA.' : '.'));
    if (has('apim')) out.push('API Management as AI gateway for authentication, token limits and chargeback.');
    if (has('foundry')) out.push('Microsoft Foundry models as Data Zone EU deployments; keyless calls with managed identities.');
    if (has('aml')) out.push('Azure Machine Learning for training with scale-to-zero GPU clusters and quality gates before registration.');
    if (has('arc')) out.push('Azure Arc extends policy, Defender and monitoring to campus systems (hybrid).');
    if (has('pipeline')) out.push('Everything as code: Bicep deployment stacks from Git, deployed by a pipeline with OIDC.');
    if (has('expressroute')) out.push('Campus connectivity over ExpressRoute private peering with VPN backup.');
    return out;
  }
  // id → { done, missing: [what is missing] }
  function chapterStatus(p) {
    p = p || proj();
    const ns = S.model.nodes, onMap = ns.length > 0;
    const actors = ns.some(n => ['external', 'hybrid'].includes(core.compOf(n).cat));
    const ucs = window.SB.usecases ? window.SB.usecases.list().filter(u => (u.steps || []).filter(x => core.nodeById(x.node)).length >= 2) : [];
    const req = EN.requestPath(S.model);
    const miss = {
      goals: [!p.description && 'description', !p.goals.length && 'goals', !p.kpis.length && 'KPIs'],
      stakeholders: [!p.stakeholders.length && 'stakeholders'],
      constraints: [!p.constraints.length && 'constraints'],
      context: [!actors && 'users or external systems on the map'],
      strategy: [!strategyLines().length && 'components on the map'],
      blocks: [!blocks().some(b => b.zone) && 'containers with components'],
      runtime: [!ucs.length && !(req && req.length >= 2) && 'a use case or request path'],
      deployment: [!S.model.zones.some(z => z.kind === 'region') && 'a region on the map'],
      concepts: [!onMap && 'components on the map'],
      decisions: [!p.adrs.length && 'architecture decisions (ADRs)'],
      quality: [!p.kpis.length && 'KPIs'],
      risks: [!onMap && 'components on the map'],
      glossary: [!onMap && 'components on the map']
    };
    const out = {};
    SECTIONS.forEach(([id]) => { const m = (miss[id] || []).filter(Boolean); out[id] = { done: !m.length, missing: m }; });
    return out;
  }
  function chaptersDialog() {
    if (!S.project) { toast('Open or create a project first.'); return; }
    const req = new Set(requiredOf(S.project));
    $('#modalCard').innerHTML = `<h2>Required chapters</h2><p class="muted">Mark the arc42 chapters every version of this project must fill. The architecture view shows which of them are complete; the repository documentation lists them too.</p>
      <div class="req-pick">${SECTIONS.map(([id, num, t]) => `<label><input type="checkbox" value="${id}" ${req.has(id) ? 'checked' : ''}><span class="num">${num}</span>${esc(t)}</label>`).join('')}</div>
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button id="rq-default" style="margin-right:auto">Reset to default</button><button id="rq-cancel">Cancel</button><button id="rq-save" class="primary">Save</button></div>`;
    $('#modal').classList.remove('hidden');
    $('#rq-cancel').onclick = () => core.closeModal();
    $('#rq-default').onclick = () => $$('.req-pick input').forEach(i => { i.checked = REQUIRED_DEFAULT.includes(i.value); });
    $('#rq-save').onclick = () => {
      S.project.requiredChapters = $$('.req-pick input').filter(i => i.checked).map(i => i.value);
      window.SB.project.touch(); core.closeModal(); renderArch(true); toast('Required chapters saved.', 'good');
    };
  }

  function renderArch(keepScroll) {
    const el = $('#archView'); const top = keepScroll ? el.scrollTop : 0;
    const p = proj();
    const bl = blocks();
    const findings = S.aiFindings.concat(S.findings);
    const used = [...new Set(S.model.nodes.map(n => n.kind))];
    const kStatus = k => { const st = k.status || window.SB.project.evalKpi(k); return `<span class="status ${st}">${st === 'pass' ? 'met' : st === 'fail' ? 'missed' : 'not measured'}</span>`; };
    const badge = id => {
      if (!required.has(id)) return '';
      const st = status[id];
      return `<span class="req-badge ${st.done ? 'ok' : 'miss'}" data-i18n><span>Required</span> · ${st.done ? '<span>complete</span>' : `<span>missing</span>: ${st.missing.map(m => `<span>${esc(m)}</span>`).join(', ')}`}</span>`;
    };
    const sec = (id, num, title, body) => `<section id="arc-${id}" class="${required.has(id) ? 'is-req' : ''}"><h2><span class="num">${num}</span>${esc(title)}${badge(id)}</h2>${body}</section>`;
    const req = EN.requestPath(S.model);
    const regions = S.model.zones.filter(z => z.kind === 'region');
    const subs = S.model.zones.filter(z => z.kind === 'subscription' || z.kind === 'mg' || z.kind === 'vnet');
    const strategy = strategyLines();
    const required = new Set(requiredOf(p)), status = chapterStatus(p);
    // an empty chapter says how to fill it: edit the project or describe it with the project agent
    const empty = (text, tab, noEdit) => S.project ? `<div class="arc-empty"><span>${esc(text)}</span><button class="linkbtn" data-edit="${tab}">Edit project…</button><button class="linkbtn" data-pagent="1">Describe with the project agent…</button></div>` : `<p class="muted">${esc(text)}</p>`;
    el.innerHTML = `<div class="doc">
      <nav class="toc">${SECTIONS.map(([id, num, t]) => `<button data-toc="${id}" class="${required.has(id) ? 'req ' + (status[id].done ? 'ok' : 'miss') : ''}" title="${required.has(id) ? (status[id].done ? 'Required · complete' : 'Required · missing') : 'Optional'}">${num} ${esc(t)}${required.has(id) ? `<i class="req-dot" aria-hidden="true">${status[id].done ? '✓' : '!'}</i>` : ''}</button>`).join('')}<hr><button data-goto="logical">↓ Logical level</button><button data-goto="technical">↓↓ Technical level</button></nav>
      <div>
        <div class="muted" style="font-size:12px;text-transform:uppercase;letter-spacing:.8px">Architecture level · arc42</div>
        <h1>${esc(p.name)}</h1>
        <div class="muted">${esc(p.customer || '')}${S.project ? '' : ' · <button class="linkbtn" data-act="new">create a project</button> to edit goals, KPIs and decisions'}</div>
        ${(() => {
          const ids = SECTIONS.map(x => x[0]).filter(id => required.has(id)), done = ids.filter(id => status[id].done).length;
          if (!ids.length) return S.project ? `<div class="req-sum" data-i18n><span class="muted">No required chapters for this project.</span><button class="linkbtn" data-reqs="1">Choose required chapters…</button></div>` : '';
          const missing = ids.filter(id => !status[id].done);
          return `<div class="req-sum ${missing.length ? 'miss' : 'ok'}" data-i18n><div class="req-top"><b>Required chapters: ${done} of ${ids.length} complete</b><div class="req-bar"><i style="width:${Math.round(done / ids.length * 100)}%"></i></div>${S.project ? '<button class="linkbtn" data-reqs="1">Choose required chapters…</button>' : ''}</div>
            ${missing.length ? `<div class="req-miss"><span class="muted">Still missing:</span> ${missing.map(id => { const sx = SECTIONS.find(x => x[0] === id); return `<button class="chipbtn" data-toc="${id}">${sx[1]} ${esc(sx[2])}</button>`; }).join('')}</div>` : '<div class="muted">All required chapters are filled.</div>'}</div>`;
        })()}
        ${sec('goals', '1', 'Introduction and goals', `${p.description ? `<p>${esc(p.description)}</p>` : empty('No description yet.', 'general')}
          <h3>Requirements overview</h3>${p.goals.length ? `<ul>${p.goals.map(g => `<li>${esc(g)}</li>`).join('')}</ul>` : empty('No goals yet.', 'kpis')}
          ${window.SB.usecases ? window.SB.usecases.arc42Html() : ''}
          <h3>Quality goals (KPIs)</h3>${p.kpis.length ? `<table class="t"><tr><th>KPI</th><th>Category</th><th>Target</th><th>Actual</th><th>Status</th></tr>${p.kpis.map(k => `<tr><td>${esc(k.name)}</td><td>${esc(k.category || '')}</td><td>${esc(k.target)} ${esc(k.unit || '')}</td><td>${k.actual == null ? '–' : esc(k.actual)}</td><td>${kStatus(k)}</td></tr>`).join('')}</table>` : empty('No KPIs yet.', 'kpis')}`)}
        ${sec('stakeholders', '1.3', 'Stakeholder analysis', p.stakeholders.length ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:18px;align-items:start"><div class="card" style="max-width:480px">${stakeholderGrid(p.stakeholders)}</div>
          <table class="t"><tr><th>#</th><th>Stakeholder</th><th>Role</th><th>Expectations</th></tr>${p.stakeholders.map((s, i) => `<tr><td class="muted">${i + 1}</td><td>${esc(s.name)}</td><td>${esc(s.role)}</td><td>${esc(s.expectations)}</td></tr>`).join('')}</table></div>` : empty('No stakeholders yet. The power/interest matrix appears as soon as you add them.', 'stakeholders'))}
        ${sec('constraints', '2', 'Constraints', p.constraints.length ? `<ul>${p.constraints.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : empty('No constraints yet.', 'constraints'))}
        ${sec('context', '3', 'Context and scope', `<p class="muted">Business and technical context: who and what interacts with the system. Click an actor to see it on the logical level.</p><div class="card">${contextDiagram(p)}</div>`)}
        ${sec('strategy', '4', 'Solution strategy', `<ul>${strategy.map(x => `<li>${esc(x)}</li>`).join('') || '<li>Add components to derive the strategy.</li>'}</ul>`)}
        ${sec('blocks', '5', 'Building block view (level 1)', `<p class="muted">Click a building block to drill down to the logical level; click a component to jump straight to its technical sheet.</p><div class="cards">${bl.map(b => `<div class="card bb" data-block="${b.id}"><div class="bb-title">${esc(b.title)}</div><div class="muted" style="font-size:11px;margin-bottom:8px">${esc(b.kind)} · ${b.nodes.length} components</div><div class="bb-items">${b.nodes.map(n => `<span class="pill clickable" data-tech="${n.id}">${esc(n.label)}</span>`).join('')}</div></div>`).join('')}</div>`)}
        ${sec('runtime', '6', 'Runtime view', `${window.SB.usecases ? window.SB.usecases.runtimeHtml() : ''}<h3>Scenario: employee request (shortest network path)</h3>${req ? `<p>${req.map(id => `<span class="pill clickable" data-node="${id}">${esc(core.nodeById(id).label)}</span>`).join(' → ')}</p>` : '<p class="muted">No request path from employees to a service yet.</p>'}
          <div class="cards"><div class="card bb" data-run="simulate"><div class="bb-title">Security simulation</div><div class="muted">Request flow, attack paths, breach animation</div></div><div class="card bb" data-run="order-gpu"><div class="bb-title">Order a GPU instance</div><div class="muted">Catalog order → policy → quota → approval → Bicep → handover</div></div><div class="card bb" data-run="order-chatbot"><div class="bb-title">Chatbot with company data</div><div class="muted">Onboarding, indexing, evaluation, load test, live chat</div></div><div class="card bb" data-run="order-ml"><div class="bb-title">ML training with quality gates</div><div class="muted">Loss curves, evaluation, fairness, canary</div></div></div>`)}
        ${sec('deployment', '7', 'Deployment view', `<table class="t"><tr><th>Scope</th><th>Type</th><th>Components</th></tr>${regions.concat(subs).map(z => `<tr><td>${esc(z.label)}</td><td>${esc((C.ZONE_BY_KIND[z.kind] || {}).label)}</td><td>${S.model.nodes.filter(n => inside(z, n)).length}</td></tr>`).join('')}</table>
          <div class="row"><button data-act="bicep">Show Bicep + scripts</button><button data-act="deploy-sim">Simulate deployment</button><button data-act="rebuild-sim">Destroy + rebuild</button></div>`)}
        ${sec('concepts', '8', 'Crosscutting concepts', `<div class="cards">${C.PILLARS.map(pl => { const comps = S.model.nodes.filter(n => (core.compOf(n).pillars || []).includes(pl.id)); const fs = findings.filter(f => f.pillar === pl.id); return `<div class="card" style="border-top:3px solid ${pl.color}"><div class="bb-title" style="font-family:var(--serif);font-size:15px">${esc(pl.name)}</div><div class="muted" style="margin:4px 0 8px">${comps.length} components · ${fs.length} open findings</div><div class="bb-items">${comps.slice(0, 12).map(n => `<span class="pill clickable" data-tech="${n.id}">${esc(n.label)}</span>`).join('')}</div></div>`; }).join('')}</div>`)}
        ${sec('decisions', '9', 'Architecture decisions', (p.adrs.length ? '' : empty('No architecture decisions yet.', 'adrs', true)) + p.adrs.map(a => `<div class="card" style="margin-bottom:10px"><div style="display:flex;gap:10px;align-items:baseline"><b>${esc(a.id)}</b><span style="font-family:var(--serif);font-size:15px">${esc(a.title)}</span><span class="status open">${esc(a.status)}</span><span class="muted">${esc(a.date || '')}</span></div><div class="grid3" style="margin-top:8px"><div><div class="muted">Context</div>${esc(a.context)}</div><div><div class="muted">Decision</div>${esc(a.decision)}</div><div><div class="muted">Consequences</div>${esc(a.consequences)}</div></div></div>`).join('') + (S.project ? '<button data-act="project">Edit decisions…</button>' : ''))}
        ${sec('quality', '10', 'Quality requirements', p.kpis.length ? `<table class="t"><tr><th>Quality scenario</th><th>Measured by</th><th>Target</th><th>Actual</th><th>Status</th></tr>${p.kpis.map(k => `<tr><td>${esc(k.name)}</td><td>${esc(k.metric ? (window.SB.project.METRICS[k.metric] || {}).label || k.metric : 'manual')}</td><td>${esc(k.target)} ${esc(k.unit || '')}</td><td>${k.actual == null ? '–' : esc(k.actual)}</td><td>${kStatus(k)}</td></tr>`).join('')}</table>` : empty('No quality requirements yet: they come from the KPIs.', 'kpis'))}
        ${sec('risks', '11', 'Risks and technical debt', findings.length ? `<table class="t"><tr><th>Severity</th><th>Risk</th><th>Component</th></tr>${findings.map(f => `<tr><td><span class="sev ${f.severity}">${f.severity}</span></td><td>${esc(f.title)}</td><td>${(f.nodes || []).map(id => core.nodeById(id) ? `<span class="pill clickable" data-node="${id}">${esc(core.nodeById(id).label)}</span>` : '').join(' ')}</td></tr>`).join('')}</table>` : '<p class="muted">No open risks from the rule engine. Run the simulations and the AI validation for a deeper review.</p>')}
        ${sec('glossary', '12', 'Glossary', `<table class="t"><tr><th>Term</th><th>Meaning in this architecture</th></tr>${used.map(k => { const c = C.COMP_BY_KIND[k], kb = K.get(k); return `<tr><td>${esc(c.label)}</td><td>${esc(firstSentence(kb && kb.how))}</td></tr>`; }).join('')}</table>`)}
      </div></div>`;
    el.scrollTop = top;
    el.querySelectorAll('[data-toc]').forEach(b => b.onclick = () => { const t = $('#arc-' + b.dataset.toc); if (t) t.scrollIntoView({ behavior: 'smooth' }); });
    el.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => window.SB.project.editor(b.dataset.edit));
    el.querySelectorAll('[data-reqs]').forEach(b => b.onclick = () => chaptersDialog());
    el.querySelectorAll('[data-pagent]').forEach(b => b.onclick = () => window.SB.projectAgent.openProject());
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
    el.innerHTML = `<div class="tech"><div class="tech-list"><div class="tl-head" data-i18n><span class="muted">Technical level</span><button data-wf="1" class="${!n && focus.techTab !== 'components' ? 'on' : ''}" title="The request flow as technical steps">⇢ Workflow</button></div>${list || '<div class="muted">No components.</div>'}</div><div class="sheet" id="sheet">${n ? sheet(n) : overview()}</div></div>`;
    el.scrollTop = top;
    el.querySelectorAll('[data-sel]').forEach(b => b.onclick = () => { focus.nodeId = b.dataset.sel; renderTech(); crumbs(); drawMap(); });
    el.querySelectorAll('[data-up]').forEach(b => b.onclick = () => bus.emit('drill', { to: b.dataset.up, nodeId: n && n.id }));
    el.querySelectorAll('[data-nb]').forEach(b => b.onclick = () => { focus.nodeId = b.dataset.nb; renderTech(); crumbs(); drawMap(); });
    el.querySelectorAll('[data-ttab]').forEach(b => b.onclick = () => { focus.techTab = b.dataset.ttab; renderTech(true); });
    el.querySelectorAll('[data-wf]').forEach(b => b.onclick = () => { focus.nodeId = null; focus.techTab = 'workflow'; renderTech(); crumbs(); drawMap(); });
    const pick = el.querySelector('#wf-pick'); if (pick) pick.onchange = () => { focus.wf = pick.value; renderTech(true); };
    const wfMap = el.querySelector('#wf-map');
    if (wfMap) wfMap.onclick = async () => {
      const f = flows().find(x => x.id === focus.wf); if (!f) return;
      await go('logical');
      if (f.uc && window.SB.usecases) window.SB.usecases.focus(f.id);
      f.steps.forEach((id, i) => setTimeout(() => core.flashNode && core.flashNode(id), i * 180));
    };
    const wfPlay = el.querySelector('#wf-play'); if (wfPlay) wfPlay.onclick = () => window.SB.usecases.play(focus.wf);
    el.querySelectorAll('[data-docs]').forEach(b => b.onclick = () => window.host.openExternal(b.dataset.docs));
    el.querySelectorAll('[data-notes]').forEach(b => b.onclick = () => window.SB.notes.open(b.dataset.notes));
    if (window.SB.notes) window.SB.notes.bindLinks(el);
    el.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => { navigator.clipboard.writeText($('#bicepSnippet').textContent).then(() => toast('Bicep copied.', 'good')); });
    core.bindFindingButtons(el);
  }
  function overview() {
    const tab = focus.techTab === 'components' ? 'components' : 'workflow';
    const tabs = `<div class="seg wf-tabs" data-i18n><button data-ttab="workflow" class="${tab === 'workflow' ? 'on' : ''}">Workflow</button><button data-ttab="components" class="${tab === 'components' ? 'on' : ''}">Components</button></div>`;
    if (tab === 'workflow') return `<div class="wf-head" data-i18n><h1>Technical level</h1>${tabs}</div>${workflowHtml()}`;
    return `<div class="wf-head" data-i18n><h1>Technical level</h1>${tabs}</div><p class="muted" data-i18n>Select a component on the left, or double-click one on the logical map, to see how it works, how it is built, how it is configured in this design and its Bicep definition.</p>
      <div class="cards">${S.model.nodes.slice(0, 60).map(n => { const kb = K.get(n.kind); return `<div class="card bb" data-nb="${n.id}"><div style="display:flex;gap:8px;align-items:center">${I.tileHtml(core.compOf(n), 26)}<div class="bb-title" style="margin:0">${esc(n.label)}</div></div><div class="muted" style="margin-top:6px;font-size:11.5px;line-height:1.4">${esc(firstSentence(kb && kb.how))}</div></div>`; }).join('')}</div>`;
  }

  // ------------------------------------------------------------------ technical workflow
  // The request flow of a use case (or the shortest employee request) as technical steps:
  // what each component does, its key settings, the connection to the next step,
  // identity and secrets above the flow, logging and monitoring below it.
  const IDENT = new Set(['entra', 'ca', 'pim', 'managedid', 'keyvault']);
  const OPS = new Set(['loganalytics', 'sentinel', 'appinsights', 'monitor', 'defender', 'backup']);
  function flows() {
    const out = [];
    const ucs = window.SB.usecases ? window.SB.usecases.list() : [];
    ucs.forEach(u => { const st = (u.steps || []).map(x => x.node).filter(id => core.nodeById(id)); if (st.length >= 2) out.push({ id: u.id, name: u.name, story: u.story || '', steps: st, texts: Object.fromEntries((u.steps || []).map(x => [x.node, x.text])), uc: true }); });
    const req = EN.requestPath(S.model);
    if (req && req.length >= 2) out.push({ id: '_req', name: 'Employee request (shortest network path)', story: '', steps: req, texts: {}, uc: false });
    return out;
  }
  function edgeBetween(a, b) { return S.model.edges.find(e => (e.from === a && e.to === b) || (e.from === b && e.to === a)); }
  function sideOf(id, set, kinds) {
    // components next to a step that belong to a lane (by kind, or by the connection type)
    const out = [];
    S.model.edges.forEach(e => {
      if (e.from !== id && e.to !== id) return;
      const o = core.nodeById(e.from === id ? e.to : e.from); if (!o) return;
      if (set.has(o.kind) || kinds.includes(e.kind)) out.push({ n: o, e });
    });
    return out.filter((x, i, a) => a.findIndex(y => y.n.id === x.n.id) === i);
  }
  function facts(n) {
    const c = core.compOf(n), out = [];
    const flagged = new Set(findingsOf(n.id).flatMap(f => f.fix && f.fix.type === 'props' ? Object.keys(f.fix.props) : []));
    (c.props || []).slice(0, 3).forEach(pd => { const v = n.props ? n.props[pd.key] : undefined; if (v === undefined || v === '') return; out.push({ k: pd.label, v: typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v), warn: flagged.has(pd.key) }); });
    const pe = S.model.edges.some(e => (e.from === n.id || e.to === n.id) && e.kind === 'private link' && ['privateendpoint'].includes((core.nodeById(e.from === n.id ? e.to : e.from) || {}).kind));
    if (pe) out.push({ k: 'Access', v: 'private endpoint', warn: false });
    return out.slice(0, 4);
  }
  function workflowHtml() {
    const fl = flows();
    if (!fl.length) return `<div class="arc-empty" data-i18n><p>No request flow yet: add a use case (Use cases tab) or connect users to a service on the logical map.</p><div class="row"><button data-up="logical">↑ Logical: show on map</button></div></div>`;
    let f = fl.find(x => x.id === focus.wf) || fl[0];
    focus.wf = f.id;
    // vertical flow: identity and secrets on the left, the steps in the middle, logging on the right
    const T = x => (window.SB.i18n ? window.SB.i18n.t(x) : x);
    const LW = 186, CW = 340, GX = 44, CH = 116, GAP = 56, TOP = 46;
    const CX = LW + GX, RX = CX + CW + GX, W = RX + LW;
    const H = TOP + f.steps.length * CH + (f.steps.length - 1) * GAP + 24;
    const sev = {}; S.findings.concat(S.aiFindings || []).forEach(x => (x.nodes || []).forEach(id => { const o = EN.SEV_ORDER; if (!sev[id] || o.indexOf(x.severity) < o.indexOf(sev[id])) sev[id] = x.severity; }));
    const sevCol = { critical: '#ef4444', high: '#f97316', medium: '#eab308', low: '#60a5fa' };
    const cut = (t, k) => (t.length > k ? t.slice(0, k - 1) + '…' : t);
    const marks = {}, mark = col => { const k = 'wfa' + (Object.keys(marks).indexOf(col) + 1 || (marks[col] = 1, Object.keys(marks).length)); return k; };
    let svg = '';
    svg += `<text class="wf-lane" x="0" y="20">${esc(T('Identity and secrets').toUpperCase())}</text><text class="wf-lane" x="${CX}" y="20">${esc(T('Request flow').toUpperCase())}</text><text class="wf-lane" x="${RX}" y="20">${esc(T('Logging and monitoring').toUpperCase())}</text>`;
    f.steps.forEach((id, i) => {
      const n = core.nodeById(id), c = core.compOf(n), y = TOP + i * (CH + GAP);
      if (i < f.steps.length - 1) {
        const nx = f.steps[i + 1], e = edgeBetween(id, nx), st = e ? core.styleOf(e.kind) : null;
        const kind = e ? (e.kind || 'traffic') : T('no direct connection');
        const x = CX + 46, y0 = y + CH + 4, y1 = y + CH + GAP - 6;
        const col = st ? st.color : '#8e9198';
        svg += `<g class="wf-arrow" style="color:${col}"><line x1="${x}" y1="${y0}" x2="${x}" y2="${y1}" stroke="currentColor" stroke-width="2" ${e ? (st.dash && st.dash !== 'none' ? `stroke-dasharray="${st.dash}"` : '') : 'stroke-dasharray="3 4"'} marker-end="url(#${mark(col)})"/>
          <text x="${x + 12}" y="${(y0 + y1) / 2 + 4}">${esc(kind)}${e && e.label ? `<tspan class="wf-elabel"> · ${esc(cut(e.label, 34))}</tspan>` : ''}</text></g>`;
      }
      const fx = facts(n), text = f.texts[id] || (window.SB.usecases ? window.SB.usecases.stepText(id) : '');
      const sv = sev[id];
      svg += `<g class="wf-step" data-nb="${esc(id)}" tabindex="0"><rect x="${CX}" y="${y}" width="${CW}" height="${CH}" rx="10" class="wf-card" ${sv ? `style="stroke:${sevCol[sv]}"` : ''}/>
        <foreignObject x="${CX + 10}" y="${y + 10}" width="${CW - 20}" height="${CH - 16}"><div xmlns="http://www.w3.org/1999/xhtml" class="wf-body">
          <div class="wf-top"><span class="wf-num">${i + 1}</span>${I.tileHtml(c, 30)}<div class="wf-name"><b>${esc(n.label)}</b><span>${esc(c.label)}</span></div>${sv ? `<span class="wf-sev" style="background:${sevCol[sv]}" title="${esc(sv)}">!</span>` : ''}</div>
          <div class="wf-does">${esc(text)}</div>
          <div class="wf-facts">${fx.map(q => `<div class="wf-fact${q.warn ? ' warn' : ''}"><span>${esc(q.k)}</span><b>${esc(q.v)}${q.warn ? ' ⚠' : ''}</b></div>`).join('')}</div>
        </div></foreignObject></g>`;
      const lane = (items, left) => {
        const show = items.slice(0, 3), extra = items.length - show.length;
        const cy0 = y + CH / 2 - (show.length * 32) / 2;
        show.forEach((o, k) => {
          const st = core.styleOf(o.e.kind), ly = cy0 + k * 32, lx = left ? 0 : RX;
          const ax = left ? LW : RX, bx = left ? CX : CX + CW;
          svg += `<g class="wf-side" data-nb="${esc(o.n.id)}"><path d="M${ax} ${ly + 13}C${(ax + bx) / 2} ${ly + 13} ${(ax + bx) / 2} ${y + CH / 2} ${bx} ${y + CH / 2}" fill="none" stroke="${st.color}" stroke-width="1.3" stroke-dasharray="3 3"/><rect x="${lx}" y="${ly}" width="${LW}" height="26" rx="13" class="wf-chip"/><text x="${lx + 12}" y="${ly + 17}">${esc(cut(o.n.label, 26))}</text></g>`;
        });
        if (extra > 0) svg += `<text class="wf-more" x="${left ? 12 : RX + 12}" y="${cy0 + show.length * 32 + 10}">+${extra}</text>`;
      };
      lane(sideOf(id, IDENT, ['identity']).filter(o => !f.steps.includes(o.n.id)), true);
      lane(sideOf(id, OPS, ['logs']).filter(o => !f.steps.includes(o.n.id)), false);
    });
    svg = `<defs>${Object.keys(marks).map((col, i) => `<marker id="wfa${i + 1}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="${col}"/></marker>`).join('')}</defs>` + svg;
    const sel = fl.length > 1 ? `<select id="wf-pick" title="Request flow">${fl.map(x => `<option value="${esc(x.id)}" ${x.id === f.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : `<b>${esc(f.name)}</b>`;
    const hops = f.steps.length - 1, direct = f.steps.slice(0, -1).filter((id, i) => edgeBetween(id, f.steps[i + 1])).length;
    return `<div class="wf-bar" data-i18n>${sel}<button id="wf-map">↑ Logical: show on map</button>${f.uc ? '<button id="wf-play">▶ Play on map</button>' : ''}<span class="muted">${f.steps.length} steps · ${direct} of ${hops} hops with a direct connection</span></div>
      ${f.story ? `<p class="muted wf-story">${esc(f.story)}</p>` : ''}
      <div class="wf-scroll"><svg class="wf" viewBox="-8 0 ${W + 16} ${H}" width="100%" style="max-width:${W + 16}px">${svg}</svg></div>
      <p class="muted" style="font-size:12px" data-i18n>Click a step for its technical sheet. Left: identity and secrets the step uses; right: where it sends logs. A dashed grey arrow means the two steps have no direct connection on the map.</p>`;
  }
  function sheet(n) {
    const c = core.compOf(n), kb = n.kind === 'custom' ? { how: (n.look && n.look.desc) || 'Custom building block defined in this project. Add a description in Properties.', parts: [], security: [], cost: [] } : (K.get(n.kind) || { how: 'No technical description available.', parts: [], security: [], cost: [] });
    const b = blockOfNode(n.id);
    const fs = findingsOf(n.id);
    const flagged = new Set(fs.flatMap(f => f.fix && f.fix.type === 'props' ? Object.keys(f.fix.props) : []));
    const nbs = S.model.edges.filter(e => e.from === n.id || e.to === n.id).map(e => ({ id: e.from === n.id ? e.to : e.from, kind: e.kind, label: e.label })).filter(x => core.nodeById(x.id));
    const snippet = window.SB.bicep ? window.SB.bicep.snippet(n) : '';
    return `<div class="crumbbar"><button data-up="architecture">↑↑ Architecture${b ? ': ' + esc(b.title) : ''}</button><button data-up="logical">↑ Logical: show on map</button><button data-wf="1">⇢ Workflow</button><span>›</span><b style="color:var(--primary)">${esc(n.label)}</b></div>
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
    const lv = allLevels();
    const gap = lv.length <= 3 ? 70 : Math.max(30, Math.round(150 / (lv.length - 1)));
    const yOf = l => 18 + lv.indexOf(l) * gap;
    const W = 280, H = yOf(lv[lv.length - 1]) + 58;
    const plane = lvl => {
      const i = lv.indexOf(lvl), y = yOf(lvl), on = S.level === lvl;
      const pts = `${30},${y + 22} ${150},${y} ${270},${y + 22} ${150},${y + 44}`;
      return `<g class="plane" data-plane="${lvl}"><polygon points="${pts}" fill="${on ? 'rgba(42,216,202,.16)' : 'rgba(255,255,255,.03)'}" stroke="${on ? '#2ad8ca' : '#3a3c42'}" stroke-width="${on ? 2 : 1.2}"/><text x="10" y="${y + 26}" font-size="11" fill="${on ? '#2ad8ca' : '#8e9198'}" text-anchor="start">${i + 1}</text></g>`;
    };
    let s = lv.map(plane).join('');
    // building blocks on the architecture plane
    const bl = blocks().slice(0, 8);
    bl.forEach((b, i) => { const x = 82 + i * 18, y = yOf('architecture') + 18 - (i % 2) * 5; s += `<rect x="${x}" y="${y}" width="13" height="8" rx="1.5" fill="${focus.blockId === b.id ? '#ffa94d' : '#7fa3e6'}" opacity=".9" pointer-events="none"/>`; });
    // elements of the ArchiMate / C4 layers on their planes
    lv.filter(l => l.startsWith('lx:')).forEach(l => {
      const L = window.SB.layers.names(l), els = ((S.model.lx && S.model.lx.nodes) || []).filter(n => 'lx:' + n.layer === l).slice(0, 14);
      els.forEach((n, i) => { s += `<rect x="${88 + (i % 7) * 18}" y="${yOf(l) + 14 + Math.floor(i / 7) * 10 - (i % 2) * 3}" width="12" height="7" rx="1.5" fill="${L.color}" opacity=".85" pointer-events="none"/>`; });
    });
    // minimap of the logical canvas on its plane
    const ns = S.model.nodes;
    if (ns.length) {
      const xs = ns.map(n => n.x), ys = ns.map(n => n.y);
      const minx = Math.min(...xs), maxx = Math.max(...xs), miny = Math.min(...ys), maxy = Math.max(...ys);
      ns.forEach(n => {
        const u = (n.x - minx) / ((maxx - minx) || 1), v = (n.y - miny) / ((maxy - miny) || 1);
        const px = 150 + (u - v) * 102, py = yOf('logical') + 3 + (u + v) * 19;
        const f = focus.nodeId === n.id;
        s += `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${f ? 3.6 : 1.8}" fill="${f ? '#ffa94d' : C.CATEGORIES[core.compOf(n).cat].color}" pointer-events="none"/>`;
      });
    }
    const n = focus.nodeId && core.nodeById(focus.nodeId);
    if (n) s += `<line x1="150" x2="150" y1="${yOf('architecture') + 22}" y2="${yOf('technical') + 22}" stroke="#ffa94d" stroke-dasharray="3 3" pointer-events="none"/><text x="150" y="${yOf('technical') + 26}" text-anchor="middle" font-size="11" fill="#ffa94d" pointer-events="none">${esc(n.label.length > 26 ? n.label.slice(0, 25) + '…' : n.label)}</text>`;
    const b = focus.blockId && blocks().find(x => x.id === focus.blockId);
    const legend = lv.map((l, i) => {
      if (l === 'architecture') return `${i + 1} ${esc(NAMES.architecture)}${b ? ': <b style="color:#ffa94d">' + esc(b.title) + '</b>' : ''}`;
      if (l === 'logical') return `${i + 1} ${esc(NAMES.logical)} · ${S.model.nodes.length} components`;
      if (l === 'technical') return `${i + 1} ${esc(NAMES.technical)}${n ? ': <b style="color:#ffa94d">' + esc(n.label) + '</b>' : ''}`;
      return `${i + 1} ${esc(levelName(l))}`;
    }).join('<br>');
    el.innerHTML = `<div class="lm-head"><span>Level map</span><button class="icon" id="lmClose" title="Hide (M)">✕</button></div>
      <svg viewBox="0 0 ${W} ${H}" width="100%">${s}</svg>
      <div class="muted" style="font-size:11px;line-height:1.5">${legend}<br>Click a plane to switch level.</div>`;
    el.querySelectorAll('[data-plane]').forEach(p => p.onclick = () => go(p.dataset.plane));
    $('#lmClose').onclick = () => { mapOn = false; drawMap(); };
  }

  $$('#levelSeg button').forEach(b => b.addEventListener('click', () => go(b.dataset.level)));
  core.ACTIONS.levelmap = () => { mapOn = !mapOn; try { localStorage.setItem('sbsim.map', mapOn ? '1' : '0'); } catch (e) { /* ignore */ } drawMap(); };
  try { mapOn = localStorage.getItem('sbsim.map') === '1'; } catch (e) { /* ignore */ }

  window.SB.levels = { allLevels, levelName, go, renderArch, renderTech, chapterStatus, requiredOf, chaptersDialog, SECTIONS, REQUIRED_DEFAULT, blocks, blockOfNode, focus, drawMap, focusNode, focusBlock, contextDiagram, stakeholderGrid, setMap: v => { mapOn = v; drawMap(); } };
})();
