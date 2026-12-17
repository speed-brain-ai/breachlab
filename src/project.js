// Projects: goals, KPIs, stakeholders, architecture decisions (ADRs), constraints
// and a Git repository as source of truth (local folder and/or GitHub).
'use strict';

(function () {
  const core = window.SB.core;
  const { S, $, $$, esc, toast } = core;
  const bus = window.SB.bus;

  // KPI metric keys produced by the simulations
  const METRICS = {
    'security.score': { label: 'Security score (simulation)', unit: 'pts', dir: 'max' },
    'gpu.provisionMinutes': { label: 'GPU order to ready', unit: 'min', dir: 'min' },
    'gpu.monthlyCost': { label: 'GPU cost per month', unit: 'EUR', dir: 'min' },
    'gpu.utilization': { label: 'GPU utilisation', unit: '%', dir: 'max' },
    'chat.p95LatencyMs': { label: 'Chat p95 latency', unit: 'ms', dir: 'min' },
    'chat.groundedness': { label: 'Groundedness (1-5)', unit: '', dir: 'max' },
    'chat.costPer1k': { label: 'Cost per 1,000 chats', unit: 'EUR', dir: 'min' },
    'chat.safetyBlockRate': { label: 'Harmful prompts blocked', unit: '%', dir: 'max' },
    'ml.f1': { label: 'Model F1 score', unit: '', dir: 'max' },
    'ml.accuracy': { label: 'Model accuracy', unit: '', dir: 'max' },
    'ml.fairnessGap': { label: 'Fairness gap (accuracy)', unit: '', dir: 'min' },
    'deploy.minutes': { label: 'Rebuild time (deployment stack)', unit: 'min', dir: 'min' }
  };

  const KPI_PRESETS = {
    common: [
      { name: 'Security score', metric: 'security.score', target: 90, category: 'Security' },
      { name: 'Rebuild from code', metric: 'deploy.minutes', target: 45, category: 'Operability' }
    ],
    'gpu-platform': [
      { name: 'GPU ready after order', metric: 'gpu.provisionMinutes', target: 60, category: 'Service level' },
      { name: 'GPU budget per month', metric: 'gpu.monthlyCost', target: 20000, category: 'Cost' },
      { name: 'GPU utilisation', metric: 'gpu.utilization', target: 70, category: 'Efficiency' }
    ],
    'hybrid-chatbot': [
      { name: 'Answer latency p95', metric: 'chat.p95LatencyMs', target: 3500, category: 'Performance' },
      { name: 'Groundedness', metric: 'chat.groundedness', target: 4, category: 'Quality' },
      { name: 'Cost per 1,000 conversations', metric: 'chat.costPer1k', target: 25, category: 'Cost' },
      { name: 'Harmful prompts blocked', metric: 'chat.safetyBlockRate', target: 98, category: 'Safety' }
    ],
    mlops: [
      { name: 'F1 score on hold-out set', metric: 'ml.f1', target: 0.85, category: 'Model quality' },
      { name: 'Accuracy', metric: 'ml.accuracy', target: 0.88, category: 'Model quality' },
      { name: 'Max accuracy gap between groups', metric: 'ml.fairnessGap', target: 0.05, category: 'Responsible AI' }
    ]
  };
  KPI_PRESETS.baseline = KPI_PRESETS['hybrid-chatbot'];

  const STAKEHOLDER_PRESET = [
    { name: 'CIO', role: 'Sponsor, budget', power: 5, interest: 4, expectations: 'Business value, predictable cost' },
    { name: 'CISO', role: 'Security sign-off', power: 5, interest: 5, expectations: 'No public exposure, detection, audit trail' },
    { name: 'Data Protection Officer', role: 'GDPR / DPIA', power: 4, interest: 5, expectations: 'EU data residency, purpose limitation' },
    { name: 'Works council', role: 'Co-determination (employee data)', power: 4, interest: 3, expectations: 'No performance monitoring of employees' },
    { name: 'Business owner', role: 'Product owner', power: 3, interest: 5, expectations: 'Fast, correct answers for users' },
    { name: 'Platform team', role: 'Landing zone owner', power: 3, interest: 4, expectations: 'Standardised, automatable workloads' },
    { name: 'AI workload team', role: 'Builds and runs the solution', power: 2, interest: 5, expectations: 'Quota, self-service, good tooling' },
    { name: 'End users', role: 'Employees', power: 1, interest: 4, expectations: 'Useful, trustworthy assistant' }
  ];
  const ADR_PRESET = [
    { title: 'Azure landing zone with hub-and-spoke network', context: 'Several AI workloads need shared connectivity to the campus and central egress control.', decision: 'Use the ALZ management group hierarchy, a hub VNet with Azure Firewall and one spoke subscription per workload.', consequences: 'Central platform team; each workload gets isolation, own quota and cost transparency.' },
    { title: 'Private endpoints for all PaaS services', context: 'Data and models must not be reachable from the internet.', decision: 'Disable public network access and use private endpoints with central privatelink DNS zones.', consequences: 'DNS forwarding from campus is mandatory; deployments fail if policy is violated.' },
    { title: 'Keyless authentication with managed identities', context: 'API keys leak in code, tickets and chats.', decision: 'Set disableLocalAuth on AI and data services and grant data-plane RBAC roles to managed identities.', consequences: 'No secrets to rotate; every call is attributable.' },
    { title: 'Data Zone EU model deployments', context: 'Prompts can contain personal data (GDPR).', decision: 'Deploy models as Data Zone EU or regional deployments in EU regions; deny other regions by policy.', consequences: 'Some models or quotas arrive later than in Global deployments.' },
    { title: 'Bicep deployment stacks as the unit of rebuild', context: 'Environments must be destroyed and rebuilt reproducibly (demos, DR, cost).', decision: 'Deploy each workload as a deployment stack from the Git repository via a pipeline with OIDC.', consequences: 'Manual portal changes are overwritten; everything lives in code.' }
  ];

  function uid() { return Math.random().toString(36).slice(2, 10); }
  // presets: starter KPIs, stakeholders, decisions, goals and constraints. A blank canvas starts empty
  // (blank canvas = blank architecture) unless presets are asked for explicitly.
  function newProject(o) {
    o = o || {};
    const bp = o.blueprint || 'baseline';
    const presets = o.presets != null ? !!o.presets : bp !== 'blank';
    const kpis = presets ? KPI_PRESETS.common.concat(KPI_PRESETS[bp] || []).map(k => Object.assign({ id: uid(), unit: METRICS[k.metric] ? METRICS[k.metric].unit : '', actual: null, status: 'open' }, k)) : [];
    return {
      id: uid(), name: o.name || 'New project', customer: o.customer || '', description: o.description || '',
      blueprint: bp, notation: ['archimate', 'c4'].includes(o.notation) ? o.notation : 'none', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      goals: o.goals || (presets ? ['Employees get trustworthy AI assistance on company data', 'All data stays in the EU and on private networks', 'The environment can be rebuilt from code in under an hour'] : []),
      constraints: o.constraints || (presets ? ['Microsoft Azure, EU regions only', 'Existing campus connectivity via ExpressRoute', 'Entra ID as the only identity provider', 'EU AI Act and GDPR apply'] : []),
      kpis, stakeholders: presets ? JSON.parse(JSON.stringify(STAKEHOLDER_PRESET)) : [],
      adrs: presets ? ADR_PRESET.map((a, i) => Object.assign({ id: 'ADR-' + String(i + 1).padStart(3, '0'), status: 'Accepted', date: new Date().toISOString().slice(0, 10) }, a)) : [],
      repo: { mode: 'none', localPath: '', url: '', name: slug(o.name || 'new-ai-solution'), lastSync: null },
      simulations: []
    };
  }
  function slug(s) { return String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 60) || 'project'; }

  // --------------------------------------------------------------- KPI evaluation
  function evalKpi(k) {
    if (k.actual == null || k.actual === '') return 'open';
    const dir = (METRICS[k.metric] || {}).dir || k.direction || 'max';
    const a = Number(k.actual), t = Number(k.target);
    return (dir === 'min' ? a <= t : a >= t) ? 'pass' : 'fail';
  }
  function recordSim(type, metrics, passed, summary) {
    if (!S.project) return;
    S.project.simulations.unshift({ type, at: new Date().toISOString(), passed: !!passed, metrics, summary: summary || '' });
    S.project.simulations = S.project.simulations.slice(0, 40);
    Object.entries(metrics || {}).forEach(([key, val]) => {
      const r = Math.abs(val) >= 100 ? Math.round(val) : Math.abs(val) >= 10 ? Math.round(val * 10) / 10 : Math.round(val * 1000) / 1000;
      S.project.kpis.filter(k => k.metric === key).forEach(k => { k.actual = r; k.status = evalKpi(k); });
    });
    touch();
  }
  function touch() { if (S.project) S.project.updatedAt = new Date().toISOString(); renderTab(); bus.emit('project:changed'); autosave(); }

  // --------------------------------------------------------------- persistence
  // Projects are kept in the library (one file per project in the data folder); the last one opens at start.
  let saveTimer = null;
  function autosave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 600);
  }
  async function saveNow() {
    clearTimeout(saveTimer); saveTimer = null;
    if (!S.project || S.project.transient) return;   // templates are never written to the library
    try { await window.SB.host.projectsSave(bundle()); localStorage.setItem('sbsim.lastProjectId', S.project.id); } catch (e) { console.warn('autosave', e); }
  }
  bus.on('model:changed', autosave);
  function cancelAutosave() { clearTimeout(saveTimer); saveTimer = null; }
  const clean = p => p && p.transient ? Object.assign({}, p, { transient: undefined, templateId: undefined }) : p;
  function bundle() { return { app: 'speedbrain-cloud-simulator', version: 2, savedAt: new Date().toISOString(), project: clean(S.project), model: S.model }; }
  function applyBundle(d, label) {
    const m = core.normalizeModel(d.model || d);
    const p = d.project || newProject({ name: label || 'Imported architecture' });
    ensureShape(p);
    S.project = p;
    core.loadModel(m, { name: p.name, description: p.description || (p.customer ? 'Customer: ' + p.customer : '') });
    touch();
  }
  function ensureShape(p) {
    delete p.transient; delete p.templateId;   // a file or library entry is always a real project
    ['goals', 'constraints', 'kpis', 'stakeholders', 'adrs', 'simulations'].forEach(k => { if (!Array.isArray(p[k])) p[k] = []; });
    p.repo = Object.assign({ mode: 'none', localPath: '', url: '', name: slug(p.name || 'project') }, p.repo || {});
  }
  async function save() {
    const name = (S.project ? S.project.repo.name || slug(S.project.name) : 'architecture') + '.sbproj.json';
    const p = await window.host.saveFile(JSON.stringify(bundle(), null, 2), name, [{ name: `${window.SB.appName()} project`, extensions: ['json'] }]);
    if (p) toast('Project saved: ' + p, 'good');
  }
  async function open() {
    const f = await window.host.openFile([{ name: `${window.SB.appName()} project / architecture`, extensions: ['json'] }]);
    if (!f) return;
    try {
      const d = JSON.parse(f.content), label = f.path.split(/[\\/]/).pop().replace(/\.(sbproj|azsim)?\.?json$/, '');
      if (window.SB.tabs) await window.SB.tabs.openBundle(d, label); else applyBundle(d, label);
      toast('Opened ' + f.path.split(/[\\/]/).pop(), 'good');
    }
    catch (err) { toast('Could not open: ' + err.message, 'err'); }
  }
  async function restoreLast() {
    // migrate the single autosaved project of earlier versions into the library
    try {
      const legacy = JSON.parse(localStorage.getItem('sbsim.lastProject') || 'null');
      if (legacy && legacy.model && legacy.project && legacy.project.id) { await window.SB.host.projectsSave(legacy); localStorage.setItem('sbsim.lastProjectId', legacy.project.id); localStorage.removeItem('sbsim.lastProject'); }
    } catch (e) { /* ignore */ }
    const id = localStorage.getItem('sbsim.lastProjectId');
    if (id) { try { applyBundle(await window.SB.host.projectsLoad(id)); return true; } catch (e) { /* deleted or missing */ } }
    try { const list = await window.SB.host.projectsList(); if (list.length) { applyBundle(await window.SB.host.projectsLoad(list[0].id)); return true; } } catch (e) { /* ignore */ }
    return false;
  }
  async function openFromLibrary(id) {
    if (window.SB.tabs) return window.SB.tabs.openProject(id);   // each project opens in its own tab
    if (S.project && S.project.id === id) return;
    await saveNow();
    if (window.SB.levels) { window.SB.levels.focus.nodeId = null; window.SB.levels.focus.blockId = null; }
    applyBundle(await window.SB.host.projectsLoad(id));
    await saveNow();
    bus.emit('project:switched', id);
  }

  // --------------------------------------------------------------- project library dialog (open / delete)
  async function libraryDialog(note) {
    const list = await window.SB.host.projectsList();
    const cur = S.project && !S.project.transient && S.project.id;
    const inTab = new Set(window.SB.tabs ? window.SB.tabs.openProjectIds() : (cur ? [cur] : []));
    $('#modalCard').className = 'modal-card wide';
    $('#modalCard').innerHTML = `<h2>Projects</h2><div class="muted" style="margin-bottom:10px">Saved automatically. Deleted projects move to the trash folder, so they can be recovered from there.${note ? ' <b style="color:var(--primary)">' + esc(note) + '</b>' : ''}</div>
      <div class="ps-bar"><input id="pl-filter" type="search" placeholder="Search projects: name, customer, goals, KPIs, decisions, use cases, components, notes…"><span id="pl-count" class="muted"></span></div>
      <div style="max-height:56vh;overflow:auto"><table class="plib"><thead><tr><th>Project</th><th>Customer</th><th>Components</th><th>Updated</th><th></th></tr></thead><tbody>
      ${list.map(p => `<tr data-row="${esc(p.id)}" class="${p.id === cur ? 'cur' : ''}"><td><b>${esc(p.name)}</b>${p.id === cur ? ' <span class="status pass">active tab</span>' : inTab.has(p.id) ? ' <span class="status open">open in a tab</span>' : ''}<div class="ps-snip"></div></td><td>${esc(p.customer)}</td><td>${p.nodes}</td><td class="muted">${esc(String(p.updatedAt).slice(0, 16).replace('T', ' '))}</td>
        <td style="text-align:right;white-space:nowrap"><button data-open="${esc(p.id)}" ${p.id === cur ? 'disabled' : ''}>${inTab.has(p.id) ? 'Show' : 'Open'}</button> <button class="danger" data-del="${esc(p.id)}">Delete</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">No projects yet.</td></tr>'}
      </tbody></table></div>
      <div class="actions"><button id="pl-trash" style="margin-right:auto">Open trash folder</button>${cur ? '<button id="pl-edit">Edit current project…</button><button id="pl-export">Save copy as file…</button>' : ''}<button id="pl-import">Import file…</button><button id="pl-new">New project…</button><button id="pl-close" class="primary">Close</button></div>`;
    $('#modal').classList.remove('hidden');
    $('#pl-close').onclick = core.closeModal;
    $('#pl-new').onclick = wizard;
    $('#pl-import').onclick = async () => { core.closeModal(); await open(); };
    $('#pl-trash').onclick = () => window.SB.host.projectsOpenTrash();
    if ($('#pl-edit')) $('#pl-edit').onclick = () => { core.showTab('project'); editor('general'); };
    if ($('#pl-export')) $('#pl-export').onclick = save;
    // full-text search over the content of all projects
    const body = $('#modalCard .plib tbody'), rows = $$('#modalCard [data-row]');
    let qTimer = null, qSeq = 0;
    const runSearch = async () => {
      const q = $('#pl-filter').value.trim(), seq = ++qSeq;
      if (!q || !window.SB.projectSearch) { rows.forEach(r => { r.style.display = ''; r.querySelector('.ps-snip').innerHTML = ''; body.appendChild(r); }); $('#pl-count').textContent = ''; return; }
      const res = await window.SB.projectSearch.search(q, 'all');
      if (seq !== qSeq || !$('#pl-count')) return;
      const by = new Map(res.map(r => [r.doc.id, r]));
      rows.forEach(r => { r.style.display = by.has(r.dataset.row) ? '' : 'none'; r.querySelector('.ps-snip').innerHTML = ''; });
      res.forEach(r => { const row = rows.find(x => x.dataset.row === r.doc.id); if (!row) return; row.querySelector('.ps-snip').innerHTML = window.SB.projectSearch.explain(r, q, esc); body.appendChild(row); });
      rows.filter(r => !by.has(r.dataset.row)).forEach(r => body.appendChild(r));
      $('#pl-count').textContent = `${res.length} of ${list.length} project${list.length === 1 ? '' : 's'}`;
    };
    $('#pl-filter').addEventListener('input', () => { clearTimeout(qTimer); qTimer = setTimeout(runSearch, 120); });
    $('#pl-filter').addEventListener('keydown', ev => { if (ev.key === 'Enter') { const first = rows.find(r => r.style.display !== 'none' && !r.querySelector('[data-open]').disabled); if (first) first.querySelector('[data-open]').click(); } });
    setTimeout(() => { if ($('#pl-filter')) $('#pl-filter').focus(); }, 30);
    $$('#modalCard [data-open]').forEach(b => b.onclick = async () => { await openFromLibrary(b.dataset.open); core.closeModal(); toast('Opened ' + S.project.name, 'good'); });
    $$('#modalCard [data-del]').forEach(b => b.onclick = () => {
      const id = b.dataset.del, row = b.closest('tr'), p = list.find(x => x.id === id);
      const cell = row.lastElementChild;
      row.classList.add('confirm');
      cell.innerHTML = `<span style="margin-right:8px">Delete <b>${esc(p.name)}</b>?</span><button data-no>Cancel</button> <button class="danger" data-yes>Delete</button>`;
      cell.querySelector('[data-no]').onclick = () => libraryDialog();
      cell.querySelector('[data-yes]').onclick = async () => {
        const wasCurrent = id === cur;
        if (wasCurrent) clearTimeout(saveTimer);
        const r = await window.SB.host.projectsDelete(id);
        if (!r || !r.ok) { toast('Could not delete: ' + (r && r.message || 'unknown error'), 'err'); return; }
        if (window.SB.tabs) await window.SB.tabs.forgetProject(id);   // closes its tab without saving it again
        else if (wasCurrent) {
          const rest = (await window.SB.host.projectsList());
          if (rest.length) applyBundle(await window.SB.host.projectsLoad(rest[0].id));
          else { S.project = newProject({ name: newName(), blueprint: 'blank', presets: false }); core.loadScenario('blank'); touch(); }
          await saveNow();
        }
        bus.emit('project:deleted', id);
        libraryDialog(`"${p.name}" moved to the trash folder.`);
      };
    });
  }

  // --------------------------------------------------------------- wizard: new project
  // a new project starts empty: no example name, customer, description, goals or presets
  const WIZ_DEFAULT = { name: '', customer: '', description: '', blueprint: 'blank', notation: 'none', goals: [], repoMode: 'none', repoName: '', extras: null, presets: false };
  // layer notation above the Azure map (layers.js): chosen per project
  const NOTATION_OPTS = [['none', 'None: only the Azure map (network, identity, services)'], ['archimate', 'ArchiMate 3.2: Strategy, Business, Application above the map (Technology)'], ['c4', 'C4 model: Context, Containers, Components above the map (Deployment)']];
  const newName = () => (window.SB.i18n ? window.SB.i18n.t('New project') : 'New project');
  // state: values to show (after the project agent); without state the wizard starts fresh
  function wizard(state) {
    if (state && (typeof state !== 'object' || state instanceof Event)) state = null;   // called as a click handler
    if (!state || !state.keepAgent) { if (window.SB.projectAgent) window.SB.projectAgent.forgetWizard(); }
    const st = Object.assign({}, WIZ_DEFAULT, state || {});
    const bpNotation = id => { const b = window.Scenarios.SCENARIOS.find(x => x.id === id); return b && b.notation; };
    if ((!state || !state.notation) && bpNotation(st.blueprint)) st.notation = bpNotation(st.blueprint);
    const bps = window.Scenarios.SCENARIOS.filter(s => s.group !== 'Challenges' || s.id === st.blueprint);   // a challenge only when chosen from Templates
    const x = st.extras || {};
    const n = (k, one, many) => (x[k] || []).length ? `${x[k].length} ${x[k].length === 1 ? one : many}` : '';
    const extrasLine = [n('kpis', 'KPI', 'KPIs'), n('stakeholders', 'stakeholder', 'stakeholders'), n('constraints', 'constraint', 'constraints'), n('adrs', 'proposed decision', 'proposed decisions')].filter(Boolean).join(', ');
    $('#modalCard').className = 'modal-card wide';
    $('#modalCard').innerHTML = `<div class="pa-head"><h2>New project</h2><span class="spacer"></span><button id="w-agent" class="pa-agentbtn" title="A conversation that works out purpose, users, data, goals, KPIs, stakeholders and constraints, and fills this form">✦ Describe with the agent…</button></div>
      <div class="muted" style="margin-bottom:14px">A project bundles the customer's goals, KPIs, stakeholders and decisions with the architecture map. The Git repository becomes the source of truth for documents and deployment plans.</div>
      ${extrasLine ? `<div class="pa-extras"><b>From the project agent:</b> ${esc(extrasLine)}. They are added to the presets when you create the project. <button class="linkbtn" id="w-agent2">Continue with the agent</button></div>` : ''}
      <div class="grid2">
        <div class="field"><label>Project name</label><input id="w-name" type="text" value="${esc(st.name)}"></div>
        <div class="field"><label>Customer / department</label><input id="w-cust" type="text" value="${esc(st.customer)}"></div>
      </div>
      <div class="field"><label>Description (what should the IT solution do?)</label><textarea id="w-desc" rows="3">${esc(st.description)}</textarea></div>
      <div id="w-similar" class="ps-similar"></div>
      <div class="field"><label>Start from blueprint</label><div class="order-cards" id="w-bps">${bps.map(b => `<div class="order-card ${b.id === st.blueprint ? 'on' : ''}" data-bp="${b.id}"><b>${esc(b.name)}</b><div class="muted" style="margin-top:4px;font-size:11.5px;line-height:1.4">${esc(b.description)}</div></div>`).join('')}</div></div>
      <div class="field"><label>Layer notation (business and application layers on top of the Azure map)</label><select id="w-notation">${NOTATION_OPTS.map(([v, t]) => `<option value="${v}" ${v === st.notation ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="field"><label>Goals (one per line)</label><textarea id="w-goals" rows="3">${esc((st.goals || []).join('\n'))}</textarea></div>
      <div class="section-title">Source of truth</div>
      <div class="grid2">
        <div class="field"><label>Repository</label><select id="w-repo"><option value="none">Decide later</option><option value="local">Local Git repository</option><option value="github">GitHub (online)</option><option value="both">Local + GitHub</option></select></div>
        <div class="field"><label>Project folder and repository name</label><input id="w-repname" type="text" value="${esc(st.repoName)}" placeholder="from the project name"></div>
      </div>
      <div class="muted" id="w-folder" style="margin:-4px 0 10px;font-size:12px"></div>
      <label class="check"><input id="w-presets" type="checkbox"> Start with presets: KPIs from the blueprint, typical stakeholders, five starter decisions (ADRs), goals and constraints</label>
      <div class="muted" id="w-presets-hint" style="margin-top:4px"></div>
      <div class="actions"><button id="w-cancel">Cancel</button><button id="w-create" class="primary">Create project</button></div>`;
    let bp = st.blueprint;
    $('#w-repo').value = st.repoMode;
    // presets only when ticked, whatever blueprint is chosen
    $('#w-presets').checked = !!st.presets;
    const presetHint = () => { $('#w-presets-hint').textContent = $('#w-presets').checked ? 'Everything can be edited or removed afterwards in the Project tab.' : 'The project starts empty: the architecture shows its chapters with hints how to fill them. Add goals, KPIs, stakeholders and decisions in the Project tab or with the project agent.'; };
    presetHint();
    $('#w-presets').onchange = presetHint;
    const collect = () => Object.assign({}, st, { name: $('#w-name').value.trim(), customer: $('#w-cust').value.trim(), description: $('#w-desc').value.trim(), blueprint: bp, notation: $('#w-notation').value, goals: $('#w-goals').value.split('\n').map(v => v.trim()).filter(Boolean), repoMode: $('#w-repo').value, repoName: $('#w-repname').value.trim(), presets: $('#w-presets').checked });
    $$('#w-bps .order-card').forEach(c => c.onclick = () => {
      $$('#w-bps .order-card').forEach(v => v.classList.remove('on')); c.classList.add('on'); bp = c.dataset.bp;
      // layer demos bring their notation along
      if (bpNotation(bp)) $('#w-notation').value = bpNotation(bp);
    });
    // the folder is created in the projects folder when the project is created (files.js)
    let root = '';
    const folderHint = () => { const n = slug($('#w-repname').value || $('#w-name').value || newName()); $('#w-folder').textContent = root ? `Folder: ${root}\\${n} · notes, documents, e-mails and whiteboards go there; it is also the repository.` : ''; };
    if (window.host.pf) window.host.pf.root().then(r => { root = r.root; folderHint(); }).catch(() => {});
    $('#w-name').oninput = () => { $('#w-repname').value = $('#w-name').value.trim() ? slug($('#w-name').value) : ''; folderHint(); similar(); };
    $('#w-repname').oninput = folderHint;
    $('#w-desc').oninput = similar;
    const agent = () => window.SB.projectAgent.openWizard(collect());
    $('#w-agent').onclick = agent;
    if ($('#w-agent2')) $('#w-agent2').onclick = agent;
    $('#w-cancel').onclick = () => { if (window.SB.projectAgent) window.SB.projectAgent.forgetWizard(); core.closeModal(); };
    // existing projects that sound alike, so nobody starts the same project twice
    let simTimer = null;
    function similar() {
      clearTimeout(simTimer);
      simTimer = setTimeout(async () => {
        const box = $('#w-similar'); if (!box || !window.SB.projectSearch) return;
        const res = (await window.SB.projectSearch.search($('#w-name').value + ' ' + $('#w-desc').value, 'any')).filter(r => r.score >= 6).slice(0, 3);
        if (!$('#w-similar')) return;
        box.innerHTML = res.length ? `<span class="muted">Similar existing projects:</span> ${res.map(r => `<button class="linkbtn" data-sim="${esc(r.doc.id)}" title="Open in a new tab">${esc(r.doc.name)}</button><span class="muted"> · ${esc(r.doc.customer)}</span>`).join(' &nbsp; ')}` : '';
        box.querySelectorAll('[data-sim]').forEach(b => b.onclick = async () => { core.closeModal(); await openFromLibrary(b.dataset.sim); });
      }, 350);
    }
    similar();
    $('#w-create').onclick = async () => {
      const v = collect();
      const presets = $('#w-presets').checked;
      const p = newProject({ name: v.name || newName(), customer: v.customer, description: v.description, blueprint: bp, notation: v.notation, goals: presets && !v.goals.length ? null : v.goals, presets });
      p.repo.mode = v.repoMode; p.repo.name = slug(v.repoName || p.name); p.folder = '';
      if (v.extras && window.SB.projectAgent) window.SB.projectAgent.upsertExtras(p, v.extras);
      if (window.SB.projectAgent) window.SB.projectAgent.forgetWizard();
      const fill = () => {
        S.project = p;
        core.loadScenario(bp);
        core.S.scenario = { name: p.name, description: p.description };
        $('#scenarioCard').innerHTML = `<b>${esc(p.name)}</b>${esc(p.customer)} · blueprint: ${esc(bps.find(b => b.id === bp).name)}`;
      };
      core.closeModal();
      if (window.SB.tabs) await window.SB.tabs.openNew(fill); else fill();   // a new project opens in its own tab
      touch(); core.showTab('project');
      toast('Project created. Edit KPIs, stakeholders and decisions in the Project tab.', 'good');
      if (p.repo.mode !== 'none') setTimeout(() => repoDialog(), 400);
      // a layer demo opens on its top layer
      else if (bpNotation(bp) && p.notation === bpNotation(bp) && window.SB.layers) setTimeout(() => window.SB.levels.go(window.SB.layers.levels()[0]), 300);
    };
    $('#modal').classList.remove('hidden');
  }

  // --------------------------------------------------------------- project tab
  function renderTab() {
    const el = $('#tab-project'); if (!el) return;
    const p = S.project;
    $('#projectLine').textContent = p ? (p.transient ? `Template · ${p.name}` : `${p.name} · ${p.customer}`) : 'no project';
    if (!p) { el.innerHTML = `<div class="empty">No project yet.<br><button class="primary" id="pt-new" style="margin-top:10px">New project…</button></div>`; $('#pt-new').onclick = wizard; return; }
    const kStatus = s => `<span class="status ${s}">${s === 'pass' ? 'met' : s === 'fail' ? 'missed' : 'open'}</span>`;
    el.innerHTML = (p.transient ? `<div class="tpl-banner"><b>Template</b> Changes stay in this tab and are not saved. Save it as a project to keep your work.<button class="primary" id="pt-saveas">Save as project…</button></div>` : '') + `<div class="p-title">${esc(p.name)}</div><div class="p-sub">${esc(p.customer)} · updated ${esc(p.updatedAt.slice(0, 16).replace('T', ' '))}</div>
      <div class="muted" style="margin:8px 0;line-height:1.5">${esc(p.description)}</div>
      <div class="row"><button id="pt-edit" class="primary">Edit project…</button><button id="pt-agent" title="Sharpen goals, KPIs, stakeholders and constraints in a conversation">✦ Describe with the agent…</button><button id="pt-lib">Projects…</button><button id="pt-repo">Repository…</button><button id="pt-arch">arc42 view ↑</button></div>
      <div class="section-title">Layer notation</div>
      <div class="field"><select id="pt-notation" title="Which layers sit on top of the Azure map in this project">${NOTATION_OPTS.map(([v, t]) => `<option value="${v}" ${v === (p.notation || 'none') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
      <div class="section-title">KPIs <span class="spacer"></span><button class="linkbtn" id="pt-kpi">edit</button></div>
      ${p.kpis.length ? `<table class="t"><tr><th>KPI</th><th>Target</th><th>Actual</th><th></th></tr>${p.kpis.map(k => `<tr><td>${esc(k.name)}</td><td>${esc(k.target)} ${esc(k.unit || '')}</td><td>${k.actual == null ? '–' : esc(k.actual)}</td><td>${kStatus(k.status || evalKpi(k))}</td></tr>`).join('')}</table>` : '<div class="muted">No KPIs yet.</div>'}
      <div class="section-title">Goals</div>${p.goals.length ? `<ul style="margin:0;padding-left:18px;line-height:1.6">${p.goals.map(g => `<li>${esc(g)}</li>`).join('')}</ul>` : '<div class="muted">No goals yet.</div>'}
      <div class="section-title">Decisions (${p.adrs.length}) <span class="spacer"></span><button class="linkbtn" id="pt-adr">edit</button></div>
      ${p.adrs.map(a => `<div style="margin-bottom:5px"><b>${esc(a.id)}</b> ${esc(a.title)} <span class="status open">${esc(a.status)}</span></div>`).join('') || '<div class="muted">No decisions yet.</div>'}
      <div class="section-title">Stakeholders (${p.stakeholders.length}) <span class="spacer"></span><button class="linkbtn" id="pt-sh">edit</button></div>
      ${p.stakeholders.length ? `<div class="chips">${p.stakeholders.map(s => `<span class="pill">${esc(s.name)}</span>`).join('')}</div>` : '<div class="muted">No stakeholders yet.</div>'}
      ${p.folder ? `<div class="section-title">Project folder</div>
      <div class="muted" style="line-height:1.6"><span data-noi18n>${esc(p.folder)}</span></div>
      <div class="row" style="margin-top:6px"><button id="pt-files">Files</button><button id="pt-docs">Notepad and whiteboards</button><button id="pt-folder">Open folder</button></div>` : ''}
      <div class="section-title">Repository</div>
      <div class="muted" style="line-height:1.6">${p.repo.mode === 'none' ? 'Not connected yet.' : `Mode: ${esc(p.repo.mode)}<br>${p.repo.url ? 'Online: ' + esc(p.repo.url) + '<br>' : ''}Last sync: ${esc(p.repo.lastSync ? p.repo.lastSync.slice(0, 16).replace('T', ' ') : 'never')}`}</div>
      <div class="section-title">Simulation log</div>
      ${p.simulations.length ? p.simulations.slice(0, 8).map(r => `<div style="margin-bottom:4px"><span class="status ${r.passed ? 'pass' : 'fail'}">${r.passed ? 'pass' : 'fail'}</span> ${esc(r.type)} <span class="muted">${esc(r.at.slice(5, 16).replace('T', ' '))}</span></div>`).join('') : '<div class="muted">No simulations yet.</div>'}`;
    if ($('#pt-saveas')) $('#pt-saveas').onclick = () => window.SB.tabs.saveAsProject();
    $('#pt-edit').onclick = () => editor('general');
    $('#pt-notation').onchange = ev => { if (window.SB.layers) window.SB.layers.setNotation(ev.target.value); else { p.notation = ev.target.value; touch(); } };
    $('#pt-agent').onclick = () => window.SB.projectAgent.openProject();
    $('#pt-kpi').onclick = () => editor('kpis');
    $('#pt-adr').onclick = () => editor('adrs');
    $('#pt-sh').onclick = () => editor('stakeholders');
    $('#pt-repo').onclick = repoDialog;
    if ($('#pt-files')) { $('#pt-files').onclick = () => window.SB.files.show(); $('#pt-docs').onclick = () => core.runAct('docs'); $('#pt-folder').onclick = () => core.runAct('folder-open'); }
    $('#pt-lib').onclick = () => libraryDialog();
    $('#pt-arch').onclick = () => window.SB.levels.go('architecture');
  }

  // --------------------------------------------------------------- full editor
  function editor(tab) {
    const p = S.project; if (!p) return wizard();
    const draft = JSON.parse(JSON.stringify(p));
    $('#modalCard').className = 'modal-card xwide';
    const tabs = [['general', 'General'], ['kpis', 'Goals and KPIs'], ['stakeholders', 'Stakeholders'], ['adrs', 'Decisions (ADR)'], ['constraints', 'Constraints']];
    const draw = t => {
      const metricOpts = k => `<option value="">manual</option>` + Object.entries(METRICS).map(([key, m]) => `<option value="${key}" ${k.metric === key ? 'selected' : ''}>${esc(m.label)}</option>`).join('');
      let body = '';
      if (t === 'general') body = `<div class="grid2"><div class="field"><label>Name</label><input data-f="name" type="text" value="${esc(draft.name)}"></div><div class="field"><label>Customer / department</label><input data-f="customer" type="text" value="${esc(draft.customer)}"></div></div><div class="field"><label>Description</label><textarea data-f="description" rows="4">${esc(draft.description)}</textarea></div>`;
      if (t === 'kpis') body = `<div class="field"><label>Goals (one per line)</label><textarea data-list="goals" rows="4">${esc(draft.goals.join('\n'))}</textarea></div>
        <table class="t"><tr><th>KPI</th><th>Category</th><th>Measured by</th><th>Target</th><th>Unit</th><th>Actual</th><th></th></tr>
        ${draft.kpis.map((k, i) => `<tr data-i="${i}"><td><input data-k="name" type="text" value="${esc(k.name)}"></td><td><input data-k="category" type="text" value="${esc(k.category || '')}"></td><td><select data-k="metric">${metricOpts(k)}</select></td><td><input data-k="target" type="number" step="any" value="${esc(k.target)}"></td><td><input data-k="unit" type="text" value="${esc(k.unit || '')}" style="width:60px"></td><td><input data-k="actual" type="text" value="${k.actual == null ? '' : esc(k.actual)}" style="width:80px"></td><td><button class="linkbtn" data-del="${i}">remove</button></td></tr>`).join('')}</table>
        <div class="row"><button id="e-addkpi">+ KPI</button></div><div class="hint">KPIs bound to a simulation metric are filled in automatically when you run the matching simulation; manual KPIs are set here.</div>`;
      if (t === 'stakeholders') body = `<table class="t"><tr><th>Stakeholder</th><th>Role</th><th>Power 1-5</th><th>Interest 1-5</th><th>Expectations</th><th></th></tr>
        ${draft.stakeholders.map((s, i) => `<tr data-i="${i}"><td><input data-s="name" type="text" value="${esc(s.name)}"></td><td><input data-s="role" type="text" value="${esc(s.role)}"></td><td><input data-s="power" type="number" min="1" max="5" value="${esc(s.power)}" style="width:64px"></td><td><input data-s="interest" type="number" min="1" max="5" value="${esc(s.interest)}" style="width:64px"></td><td><input data-s="expectations" type="text" value="${esc(s.expectations)}"></td><td><button class="linkbtn" data-sdel="${i}">remove</button></td></tr>`).join('')}</table><div class="row"><button id="e-addsh">+ Stakeholder</button></div>`;
      if (t === 'adrs') body = draft.adrs.map((a, i) => `<div class="card" style="margin-bottom:10px" data-i="${i}"><div class="grid3"><div class="field"><label>ID</label><input data-a="id" type="text" value="${esc(a.id)}"></div><div class="field"><label>Status</label><select data-a="status">${['Proposed', 'Accepted', 'Superseded', 'Rejected'].map(x => `<option ${x === a.status ? 'selected' : ''}>${x}</option>`).join('')}</select></div><div class="field"><label>Date</label><input data-a="date" type="text" value="${esc(a.date)}"></div></div>
        <div class="field"><label>Title</label><input data-a="title" type="text" value="${esc(a.title)}"></div><div class="grid3"><div class="field"><label>Context</label><textarea data-a="context" rows="3">${esc(a.context)}</textarea></div><div class="field"><label>Decision</label><textarea data-a="decision" rows="3">${esc(a.decision)}</textarea></div><div class="field"><label>Consequences</label><textarea data-a="consequences" rows="3">${esc(a.consequences)}</textarea></div></div><button class="linkbtn" data-adel="${i}">remove</button></div>`).join('') + '<div class="row"><button id="e-addadr">+ Decision</button></div>';
      if (t === 'constraints') body = `<div class="field"><label>Constraints (one per line)</label><textarea data-list="constraints" rows="8">${esc(draft.constraints.join('\n'))}</textarea></div>`;
      $('#modalCard').innerHTML = `<h2>${esc(draft.name)}</h2><div class="seg" style="display:inline-flex;margin:8px 0 14px">${tabs.map(([k, l]) => `<button data-et="${k}" class="${k === t ? 'on' : ''}">${l}</button>`).join('')}</div><div id="e-body">${body}</div><div class="actions"><button id="e-cancel">Cancel</button><button id="e-save" class="primary">Save</button></div>`;
      const card = $('#modalCard');
      card.querySelectorAll('[data-et]').forEach(b => b.onclick = () => { collect(); draw(b.dataset.et); });
      card.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { collect(); draft.kpis.splice(+b.dataset.del, 1); draw('kpis'); });
      card.querySelectorAll('[data-sdel]').forEach(b => b.onclick = () => { collect(); draft.stakeholders.splice(+b.dataset.sdel, 1); draw('stakeholders'); });
      card.querySelectorAll('[data-adel]').forEach(b => b.onclick = () => { collect(); draft.adrs.splice(+b.dataset.adel, 1); draw('adrs'); });
      const add = (id, fn, t2) => { const b = card.querySelector(id); if (b) b.onclick = () => { collect(); fn(); draw(t2); }; };
      add('#e-addkpi', () => draft.kpis.push({ id: uid(), name: 'New KPI', category: '', metric: '', target: 0, unit: '', actual: null, status: 'open' }), 'kpis');
      add('#e-addsh', () => draft.stakeholders.push({ name: 'New stakeholder', role: '', power: 3, interest: 3, expectations: '' }), 'stakeholders');
      add('#e-addadr', () => draft.adrs.push({ id: 'ADR-' + String(draft.adrs.length + 1).padStart(3, '0'), title: 'New decision', status: 'Proposed', date: new Date().toISOString().slice(0, 10), context: '', decision: '', consequences: '' }), 'adrs');
      card.querySelector('#e-cancel').onclick = core.closeModal;
      card.querySelector('#e-save').onclick = () => {
        collect();
        draft.kpis.forEach(k => { if (k.metric && METRICS[k.metric] && !k.unit) k.unit = METRICS[k.metric].unit; k.status = evalKpi(k); });
        draft.repo.name = draft.repo.name || slug(draft.name);
        S.project = draft; core.closeModal(); touch(); toast('Project updated.', 'good');
      };
      function collect() {
        card.querySelectorAll('[data-f]').forEach(i => { draft[i.dataset.f] = i.value; });
        card.querySelectorAll('[data-list]').forEach(i => { draft[i.dataset.list] = i.value.split('\n').map(x => x.trim()).filter(Boolean); });
        card.querySelectorAll('tr[data-i]').forEach(tr => {
          const i = +tr.dataset.i;
          tr.querySelectorAll('[data-k]').forEach(inp => { const k = draft.kpis[i]; const f = inp.dataset.k; k[f] = f === 'target' ? Number(inp.value) : f === 'actual' ? (inp.value === '' ? null : Number(inp.value)) : inp.value; });
          tr.querySelectorAll('[data-s]').forEach(inp => { const s = draft.stakeholders[i]; const f = inp.dataset.s; s[f] = (f === 'power' || f === 'interest') ? Math.max(1, Math.min(5, Number(inp.value) || 1)) : inp.value; });
        });
        card.querySelectorAll('.card[data-i]').forEach(c => { const a = draft.adrs[+c.dataset.i]; c.querySelectorAll('[data-a]').forEach(inp => { a[inp.dataset.a] = inp.value; }); });
      }
    };
    draw(tab || 'general');
    $('#modal').classList.remove('hidden');
  }

  // --------------------------------------------------------------- repository
  async function repoDialog() {
    const p = S.project; if (!p) return wizard();
    if (p.transient) return window.SB.tabs.saveAsProject('A repository belongs to a project. Save this template as a project first.');
    const st = await window.host.getSettings();
    const F = window.SB.files, withFolder = F && F.has();
    if (withFolder) await F.sync();
    $('#modalCard').className = 'modal-card wide';
    $('#modalCard').innerHTML = `<h2>Repository: source of truth</h2>
      <div class="muted" style="margin-bottom:12px;line-height:1.5">The project folder is the repository. The app writes arc42 documentation, ADRs, stakeholder and KPI reports, the architecture image, a PowerPoint deck, Bicep templates with deploy/destroy/rebuild scripts and a GitHub Actions workflow into it, next to your notes and whiteboards. Locally it initialises Git and commits; online it creates a private GitHub repository and uploads the same files.</div>
      ${withFolder ? `<div class="field"><label>Project folder = repository</label><div class="row" style="margin:0;align-items:center"><input id="r-folder" type="text" readonly value="${esc(p.folder || '')}" title="${esc(p.folder || '')}" style="flex:1"><button id="r-open">Open folder</button><button id="r-rename" title="Rename the folder; the repository name changes with it">Rename…</button><button id="r-other" title="Use another existing folder for this project">Other folder…</button></div></div>
      <div class="grid2"><div class="field"><label>Repository name</label><input id="r-name" type="text" readonly value="${esc(p.repo.name || '')}" title="The repository name is the name of the project folder"></div>`
      : `<div class="grid2"><div class="field"><label>Repository name</label><input id="r-name" type="text" value="${esc(p.repo.name || slug(p.name))}"></div>`}
        <div class="field"><label>Mode</label><select id="r-mode"><option value="local">Local Git repository</option><option value="github">GitHub only</option><option value="both">Local + GitHub</option></select></div>
      </div>
      ${withFolder ? '' : `<div class="field"><label>Local parent folder</label><div class="row" style="margin:0"><input id="r-path" type="text" value="${esc(p.repo.localPath ? p.repo.localPath.replace(/[\\/][^\\/]+$/, '') : '')}" placeholder="choose a folder…" style="flex:1"><button id="r-pick">Browse…</button></div></div>`}
      <div class="grid2"><div class="field"><label>GitHub owner</label><input id="r-owner" type="text" value="${esc(st.githubOwner || '')}" placeholder="your user or organisation"></div><div class="field"><label>GitHub token</label><div class="muted" style="padding-top:6px">${st.hasGithubToken ? 'stored (Settings)' : 'not set: add it in Settings'}</div></div></div>
      <div class="check"><span>Include PowerPoint deck (docs/presentation.pptx)</span><label class="switch"><input type="checkbox" id="r-pptx" checked><span></span></label></div>
      ${withFolder ? `<div class="check"><span>Include imported material (material/: PDFs, e-mails, slides) in Git and on GitHub</span><label class="switch"><input type="checkbox" id="r-material" ${p.repo.material ? 'checked' : ''}><span></span></label></div>` : ''}
      <div class="check"><span>Private repository on GitHub</span><label class="switch"><input type="checkbox" id="r-private" checked><span></span></label></div>
      <div id="r-log" class="log" style="margin-top:12px;display:none"></div>
      <div class="actions">${!withFolder && p.repo.localPath ? '<button id="r-open">Open folder</button>' : ''}${p.repo.url ? '<button id="r-web">Open on GitHub</button>' : ''}<button id="r-preview">Preview files</button><button id="r-cancel">Close</button><button id="r-go" class="primary">${p.repo.lastSync ? 'Sync now' : 'Create repository'}</button></div>`;
    $('#r-mode').value = p.repo.mode && p.repo.mode !== 'none' ? p.repo.mode : 'local';
    if ($('#r-pick')) $('#r-pick').onclick = async () => { const f = await window.host.pickFolder(); if (f) $('#r-path').value = f; };
    $('#r-cancel').onclick = core.closeModal;
    if ($('#r-open')) $('#r-open').onclick = () => (withFolder ? window.host.pf.open(p.folder, '') : window.host.openPath(p.repo.localPath));
    if ($('#r-web')) $('#r-web').onclick = () => window.host.openExternal(p.repo.url);
    const log = m => { const l = $('#r-log'); l.style.display = 'block'; l.textContent += m + '\n'; l.scrollTop = 1e9; };
    // the folder name is the repository name
    const setFolder = f => { p.folder = f; p.repo.localPath = f; p.repo.name = f.split(/[\\/]/).pop(); $('#r-folder').value = f; $('#r-folder').title = f; $('#r-name').value = p.repo.name; touch(); };
    if ($('#r-rename')) $('#r-rename').onclick = async () => {
      const name = await F.prompt('Rename the project folder', p.repo.name, 'Letters, digits, dot, dash and underscore. The repository name on GitHub changes for new repositories only.');
      if (name && name !== p.repo.name) {
        try { await window.host.pf.watch(null); setFolder(await window.host.pf.rename({ folder: p.folder, name: slug(name) })); await F.sync(); toast('Project folder renamed.', 'good'); }
        catch (e) { toast(e.message, 'err'); await F.sync(); }
      }
      repoDialog();
    };
    if ($('#r-other')) $('#r-other').onclick = async () => {
      try { const f = await window.host.pf.choose({ folder: p.folder, id: p.id }); if (f) { setFolder(f); await F.sync(); toast('This project now uses the folder ' + f, 'good'); } }
      catch (e) { toast(e.message, 'err'); }
    };
    $('#r-preview').onclick = async () => {
      const files = await window.SB.exporters.repoFiles(p, { pptx: false, png: false, material: $('#r-material') ? $('#r-material').checked : false });
      log('Files that will be written:'); files.forEach(f => log('  ' + f.path + (f.encoding === 'base64' ? ' (binary)' : ` (${f.content.length} chars)`)));
    };
    $('#r-go').onclick = async () => {
      const mode = $('#r-mode').value, name = withFolder ? p.repo.name : slug($('#r-name').value || p.name);
      p.repo.mode = mode; p.repo.name = name;
      if ($('#r-material')) p.repo.material = $('#r-material').checked;
      if (st.githubOwner !== $('#r-owner').value.trim()) await window.host.setSettings({ githubOwner: $('#r-owner').value.trim() });
      $('#r-go').disabled = true;
      try {
        log('Generating documents, plans and Bicep…');
        const files = await window.SB.exporters.repoFiles(p, { pptx: $('#r-pptx').checked, png: true, material: !!p.repo.material });
        log(`${files.length} files ready.`);
        if (mode === 'local' || mode === 'both') {
          const message = p.repo.lastSync ? `Update architecture from ${window.SB.appName()}` : `Initial architecture from ${window.SB.appName()}`;
          let r;
          if (withFolder) r = await window.host.writeRepo({ folder: p.folder, files, message });
          else {
            const parent = $('#r-path').value.trim();
            if (!parent) throw new Error('Choose a local parent folder first.');
            r = await window.host.writeRepo({ parent, name, files, message });
          }
          p.repo.localPath = r.path; (r.log || []).forEach(log);
        }
        if (mode === 'github' || mode === 'both') {
          log('Creating / updating GitHub repository…');
          const r = await window.host.githubCreate({ name, description: `${p.name}${p.customer ? ' (' + p.customer + ')' : ''} - architecture, decisions and Bicep`, private: $('#r-private').checked, files, localPath: p.repo.localPath || '' });
          p.repo.url = r.url; (r.log || []).forEach(log);
        }
        p.repo.lastSync = new Date().toISOString(); touch();
        log('Done.'); toast('Repository updated.', 'good');
      } catch (err) { log('ERROR: ' + err.message); toast(err.message, 'err'); }
      finally { $('#r-go').disabled = false; }
    };
    $('#modal').classList.remove('hidden');
  }

  // --------------------------------------------------------------- wiring
  Object.assign(core.ACTIONS, {
    project: () => libraryDialog(), projects: () => libraryDialog(),
    new: wizard, save: async () => { if (S.project && S.project.transient) return window.SB.tabs.saveAsProject(); await saveNow(); toast('Project saved in the library. Use Export → project file for a copy.', 'good'); }, 'save-file': save, open, repo: repoDialog
  });
  // the button opens the library; the open projects themselves are shown as tabs (tabs.js)

  window.SB.project = { METRICS, newProject, recordSim, evalKpi, renderTab, wizard, editor, repoDialog, save, open, restoreLast, applyBundle, bundle, slug, touch, saveNow, cancelAutosave, ensureShape, openFromLibrary, libraryDialog, STAKEHOLDER_PRESET, ADR_PRESET };
})();
