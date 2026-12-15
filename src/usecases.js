// Use cases: the service the architecture delivers to its users ("what is this all for?").
// A use case has a user story, an actor, the delivering service and ordered steps through the map.
// It can be focused (everything else dims, steps are numbered), played step by step, used as the
// request path of the security simulation, and appears in arc42 (sections 1 and 6) and the exports.
'use strict';

(function () {
  const core = window.SB.core;
  const { S, C, $, $$, esc, toast } = core;
  const bus = window.SB.bus;

  const list = () => (Array.isArray(S.model.usecases) ? S.model.usecases : []);
  const ensure = () => (Array.isArray(S.model.usecases) ? S.model.usecases : (S.model.usecases = []));
  const byId = id => list().find(u => u.id === id);
  const uid = () => 'uc-' + Math.random().toString(36).slice(2, 8);
  const nodeLabel = id => { const n = core.nodeById(id); return n ? n.label : '(removed)'; };
  const validSteps = uc => (uc.steps || []).filter(s => core.nodeById(s.node));

  // default wording for a step, by component type
  const VERB = {
    users: 'sends the request', internet: 'comes in from the internet', router: 'routes it towards Azure', campusdns: 'resolves the private name',
    expressroute: 'carries it privately to Azure', vpngw: 'carries it over the VPN', vwan: 'routes it through the hub', firewall: 'inspects and filters the traffic',
    appgw: 'terminates TLS, WAF checks', frontdoor: 'global entry with WAF', appservice: 'runs the application', containerapps: 'runs the application', functions: 'runs the function',
    apim: 'authenticates, applies quotas and logging', foundry: 'generates the answer with the model', agentservice: 'plans and calls tools', aisearch: 'finds the relevant company documents',
    storage: 'provides the documents / data', cosmos: 'stores the conversation', sql: 'provides the business data', keyvault: 'provides secrets and keys',
    privateendpoint: 'private access to the service', teams: 'shows the answer in Teams', sharepoint: 'provides the documents', entra: 'signs the user in',
    amlendpoint: 'returns the prediction', aml: 'runs the training job', amlcompute: 'trains on GPU nodes', vm: 'serves the workload', vmgpu: 'runs on the GPU', custom: 'does its part'
  };
  const stepText = id => { const n = core.nodeById(id); return n ? (VERB[n.kind] || 'passes it on') : ''; };

  // ------------------------------------------------------------------ defaults for the built-in blueprints
  const DEFAULT_NAMES = {
    'baseline': ['Employee asks the AI assistant', 'As an employee I want to ask the internal AI assistant questions about company topics, so that I find answers faster without data leaving the EU.'],
    'hybrid-chatbot': ['Employee asks the chatbot in Teams', 'As an employee I want to ask questions in Teams and get answers from SharePoint and campus data with sources, so that I can trust and check them.'],
    'gpu-platform': ['Data scientist trains a model on GPUs', 'As a data scientist I want to order GPU capacity and start training jobs, so that I can train our own models without waiting for hardware.'],
    'mlops': ['App gets predictions from the model', 'As the maintenance app I want predictions from a tested, approved model, so that technicians are warned before a machine fails.'],
    'arc-local': ['Plant operator uses the local AI service', 'As a plant operator I want AI assistance that runs in our own datacentre, so that production data stays on site.']
  };
  function createDefault() {
    const sc = S.scenario && S.scenario.id;
    if (!sc || !DEFAULT_NAMES[sc]) return;
    const path = core.EN.requestPath(S.model);
    if (!path || path.length < 2) return;
    const [name, story] = DEFAULT_NAMES[sc];
    S.model.usecases = [{ id: uid(), name, story, actor: path[0], service: path[path.length - 1], value: '', sla: '', steps: path.map(id => ({ node: id, text: stepText(id) })) }];
  }

  // ------------------------------------------------------------------ path suggestion
  function suggest(actor, service) {
    if (!actor || !service) return null;
    const ix = core.EN.makeIndex(S.model);
    let p = core.EN.bfs(ix, actor, service, n => n.kind === 'attacker');
    if (!p) {
      // no network path: fall back to any connection (identity, sync, custom lines)
      const adj = {}; S.model.nodes.forEach(n => { adj[n.id] = []; });
      S.model.edges.forEach(e => { if (adj[e.from] && adj[e.to]) { adj[e.from].push(e.to); adj[e.to].push(e.from); } });
      p = core.EN.bfs(Object.assign({}, ix, { adj }), actor, service, n => n.kind === 'attacker');
    }
    return p;
  }

  // ------------------------------------------------------------------ focus on the map
  let ucLayer = null;
  function layer() { if (!ucLayer || !ucLayer.isConnected) { ucLayer = core.mk('g', { id: 'ucLayer' }, core.L.nodes.parentNode); } return ucLayer; }
  function hopEdges(steps) {
    const ids = new Set();
    for (let i = 0; i < steps.length - 1; i++) {
      const a = steps[i].node, b = steps[i + 1].node;
      const e = S.model.edges.find(x => (x.from === a && x.to === b) || (x.from === b && x.to === a));
      if (e) ids.add(e.id);
    }
    return ids;
  }
  function paint() {
    const uc = S.ucActive && byId(S.ucActive);
    core.svg.classList.toggle('uc-dim', !!uc);
    core.els.nodes.forEach(g => g.classList.remove('uc-on'));
    core.els.edges.forEach(g => g.classList.remove('uc-on'));
    const L = layer(); L.innerHTML = '';
    if (!uc) return;
    const steps = validSteps(uc), edges = hopEdges(steps);
    steps.forEach(s => { const g = core.els.nodes.get(s.node); if (g) g.classList.add('uc-on'); });
    edges.forEach(id => { const g = core.els.edges.get(id); if (g) g.classList.add('uc-on'); });
    // logical hops without a drawn connection appear as thin dashed guides
    for (let i = 0; i < steps.length - 1; i++) {
      const a = steps[i].node, b = steps[i + 1].node;
      if (S.model.edges.some(x => (x.from === a && x.to === b) || (x.from === b && x.to === a))) continue;
      core.mk('path', { d: core.pathD(core.curve(core.pos(a), core.pos(b))), fill: 'none', stroke: '#2ad8ca', 'stroke-width': 1.6, 'stroke-dasharray': '3 6', opacity: 0.8 }, L);
    }
    const seen = {};
    steps.forEach((s, i) => {
      const p = core.pos(s.node), k = seen[s.node] = (seen[s.node] || 0) + 1;
      const g = core.mk('g', { class: 'uc-step', transform: `translate(${p.x + (k - 1) * 22},${p.y - 44})` }, L);
      core.mk('circle', { r: 10, fill: i === 0 ? '#ffa94d' : i === steps.length - 1 ? '#2ad8ca' : '#ecebe7', stroke: '#0b0b0c', 'stroke-width': 2 }, g);
      const t = core.mk('text', { y: 4 }, g); t.textContent = String(i + 1);
    });
  }
  function focus(id) { S.ucActive = id && byId(id) ? id : null; paint(); renderTab(); }

  // ------------------------------------------------------------------ playback (auto or step by step)
  const player = { uc: null, i: 0, running: false };
  function hopGeo(a, b) {
    const e = S.model.edges.find(x => (x.from === a && x.to === b) || (x.from === b && x.to === a));
    const g = e ? core.curve(core.pos(e.from), core.pos(e.to)) : core.curve(core.pos(a), core.pos(b));
    return e && e.from !== a ? t => core.bez(g, 1 - t) : t => core.bez(g, t);
  }
  function caption() {
    const uc = player.uc; if (!uc) return;
    const steps = validSteps(uc), s = steps[player.i];
    $('#ucPlayer .ucp-text').innerHTML = s ? `<b>${player.i + 1}/${steps.length} · ${esc(nodeLabel(s.node))}</b> ${esc(s.text || '')}` : '';
    $('#ucPlayer .ucp-name').textContent = uc.name;
    $('#ucPlay').textContent = player.running ? '❚❚' : '▶';
  }
  async function hop(dir) {
    const uc = player.uc; if (!uc) return false;
    const steps = validSteps(uc);
    const j = player.i + dir;
    if (j < 0 || j >= steps.length) return false;
    const tok = S.token;
    const a = steps[player.i].node, b = steps[j].node;
    const d = Math.hypot(core.pos(a).x - core.pos(b).x, core.pos(a).y - core.pos(b).y);
    const ms = Math.max(450, Math.min(1100, d * 2.4));
    const ok = await core.travel(hopGeo(a, b), ms, '#2ad8ca', 5.5, tok);
    if (!ok) return false;
    player.i = j;
    const g = core.els.nodes.get(b); if (g) { g.classList.add('hop'); setTimeout(() => g.classList.remove('hop'), 600); }
    caption();
    if (j === steps.length - 1 && dir > 0) {
      if (g) { g.classList.add('okglow'); setTimeout(() => g.classList.remove('okglow'), 1600); }
      core.banner('ok', `Delivered: ${uc.name}`, uc.value || `${nodeLabel(uc.actor || steps[0].node)} gets the result from ${nodeLabel(uc.service || b)}.`);
    }
    return true;
  }
  async function play(id, opts) {
    const uc = byId(id); if (!uc) return;
    const steps = validSteps(uc);
    if (steps.length < 2) { toast('This use case needs at least two steps.', 'err'); return; }
    if (S.level !== 'logical' && window.SB.levels) await window.SB.levels.go('logical');
    core.stopAnimations();
    focus(id);
    player.uc = uc; player.i = 0; $('#ucPlayer').classList.remove('hidden');
    const g0 = core.els.nodes.get(steps[0].node); if (g0) { g0.classList.add('hop'); setTimeout(() => g0.classList.remove('hop'), 600); }
    core.banner('info', uc.name, uc.story || '', { sticky: true });
    caption();
    if (opts && opts.manual) return;
    player.running = true; caption();
    const tok = S.token;
    await core.sleep(900);
    while (player.running && tok === S.token && player.i < steps.length - 1) {
      if (!(await hop(1))) break;
      await core.sleep(650);
    }
    player.running = false; caption();
  }
  function closePlayer() { player.running = false; player.uc = null; $('#ucPlayer').classList.add('hidden'); core.stopAnimations(); core.banner(null); }

  // ------------------------------------------------------------------ inspector tab
  function renderTab() {
    const el = $('#tab-uc'); if (!el) return;
    const ucs = list();
    el.innerHTML = `<div class="muted" style="line-height:1.55;margin-bottom:8px">What does the solution deliver to its users? A use case connects a <b>user</b> with the <b>service</b> they get and the <b>steps</b> through the architecture.</div>
      <div class="row"><button class="primary" id="uc-new">+ New use case</button>${S.ucActive ? '<button id="uc-unfocus">Show all</button>' : ''}</div>
      ${ucs.map(u => { const st = validSteps(u); return `<div class="uc-card ${S.ucActive === u.id ? 'on' : ''}">
        <div class="uc-name">${esc(u.name)}</div>
        ${u.story ? `<div class="muted uc-story">${esc(u.story)}</div>` : ''}
        <div class="uc-meta">${esc(nodeLabel(u.actor || (st[0] || {}).node))} → <b>${esc(nodeLabel(u.service || (st[st.length - 1] || {}).node))}</b> · ${st.length} steps${u.sla ? ' · ' + esc(u.sla) : ''}</div>
        <div class="row"><button data-uc-play="${u.id}" ${st.length < 2 ? 'disabled' : ''}>▶ Play</button><button data-uc-step="${u.id}" ${st.length < 2 ? 'disabled' : ''}>Step by step</button><button data-uc-focus="${u.id}">${S.ucActive === u.id ? 'Unfocus' : 'Focus'}</button><button data-uc-edit="${u.id}">Edit</button></div></div>`; }).join('') || '<div class="empty" style="margin-top:12px">No use case yet.</div>'}
      ${ucs.length ? '<div class="muted" style="font-size:12px;margin-top:8px">The focused use case is also the request path of <b>Simulate</b>.</div>' : ''}`;
    $('#uc-new').onclick = () => editor(null);
    if ($('#uc-unfocus')) $('#uc-unfocus').onclick = () => focus(null);
    el.querySelectorAll('[data-uc-play]').forEach(b => b.onclick = () => play(b.dataset.ucPlay));
    el.querySelectorAll('[data-uc-step]').forEach(b => b.onclick = () => play(b.dataset.ucStep, { manual: true }));
    el.querySelectorAll('[data-uc-focus]').forEach(b => b.onclick = () => focus(S.ucActive === b.dataset.ucFocus ? null : b.dataset.ucFocus));
    el.querySelectorAll('[data-uc-edit]').forEach(b => b.onclick = () => editor(b.dataset.ucEdit));
  }

  // ------------------------------------------------------------------ editor
  let recording = null;
  function nodeOptions(sel) {
    const nodes = S.model.nodes.slice().sort((a, b) => core.compOf(a).layer - core.compOf(b).layer || a.label.localeCompare(b.label));
    return `<option value="">–</option>` + nodes.map(n => `<option value="${esc(n.id)}" ${n.id === sel ? 'selected' : ''}>${esc(n.label)} (L${core.compOf(n).layer})</option>`).join('');
  }
  function editor(id, draftIn) {
    const orig = id ? byId(id) : null;
    const d = draftIn || JSON.parse(JSON.stringify(orig || { id: uid(), name: '', story: '', actor: (S.model.nodes.find(n => n.kind === 'users') || {}).id || '', service: '', value: '', sla: '', steps: [] }));
    $('#modalCard').className = 'modal-card wide';
    const stepsHtml = () => d.steps.map((s, i) => `<tr data-i="${i}"><td class="muted">${i + 1}</td><td><select data-sn>${nodeOptions(s.node)}</select></td><td><input data-st type="text" value="${esc(s.text || '')}" placeholder="what happens here"></td>
      <td style="white-space:nowrap"><button class="icon" data-up title="Up">↑</button><button class="icon" data-down title="Down">↓</button><button class="icon" data-rm title="Remove">✕</button></td></tr>`).join('');
    $('#modalCard').innerHTML = `<h2>${orig ? 'Edit use case' : 'New use case'}</h2>
      <div class="field"><label>Name</label><input id="uc-name" type="text" placeholder="e.g. Visitor asks the speedbrain chatbot about John Loschnig" value="${esc(d.name)}"></div>
      <div class="field"><label>User story</label><textarea id="uc-story" rows="2" placeholder="As a … I want … so that …">${esc(d.story || '')}</textarea></div>
      <div class="grid2"><div class="field"><label>User / actor (start)</label><select id="uc-actor">${nodeOptions(d.actor)}</select></div>
      <div class="field"><label>Delivering service (end)</label><select id="uc-service">${nodeOptions(d.service)}</select></div>
      <div class="field"><label>Value for the user</label><input id="uc-value" type="text" placeholder="e.g. Answer with sources in under 5 s" value="${esc(d.value || '')}"></div>
      <div class="field"><label>Service level (optional)</label><input id="uc-sla" type="text" placeholder="e.g. 99.5 %, p95 < 5 s, Mon–Fri" value="${esc(d.sla || '')}"></div></div>
      <div class="section-title">Steps (start → end) <span class="spacer"></span><button class="linkbtn" id="uc-suggest">Suggest path</button><button class="linkbtn" id="uc-record">Pick on map</button><button class="linkbtn" id="uc-add">+ step</button></div>
      <div style="max-height:34vh;overflow:auto"><table class="t uc-steps"><tbody>${stepsHtml() || '<tr><td class="muted">No steps yet: suggest a path from the user to the service, or pick components on the map.</td></tr>'}</tbody></table></div>
      <div class="actions">${orig ? '<button id="uc-del" class="danger" style="margin-right:auto">Delete</button>' : ''}<button id="uc-cancel">Cancel</button><button id="uc-save" class="primary">Save</button></div>`;
    $('#modal').classList.remove('hidden');
    const read = () => {
      d.name = $('#uc-name').value.trim(); d.story = $('#uc-story').value.trim(); d.actor = $('#uc-actor').value; d.service = $('#uc-service').value;
      d.value = $('#uc-value').value.trim(); d.sla = $('#uc-sla').value.trim();
      $$('#modalCard tr[data-i]').forEach(tr => { const s = d.steps[Number(tr.dataset.i)]; s.node = tr.querySelector('[data-sn]').value; s.text = tr.querySelector('[data-st]').value; });
    };
    const redraw = () => { read(); editor(id, d); };
    $$('#modalCard tr[data-i]').forEach(tr => {
      const i = Number(tr.dataset.i);
      tr.querySelector('[data-up]').onclick = () => { read(); if (i > 0) [d.steps[i - 1], d.steps[i]] = [d.steps[i], d.steps[i - 1]]; editor(id, d); };
      tr.querySelector('[data-down]').onclick = () => { read(); if (i < d.steps.length - 1) [d.steps[i + 1], d.steps[i]] = [d.steps[i], d.steps[i + 1]]; editor(id, d); };
      tr.querySelector('[data-rm]').onclick = () => { read(); d.steps.splice(i, 1); editor(id, d); };
      tr.querySelector('[data-sn]').addEventListener('change', ev => { if (!tr.querySelector('[data-st]').value) tr.querySelector('[data-st]').value = stepText(ev.target.value); });
    });
    $('#uc-add').onclick = () => { read(); d.steps.push({ node: '', text: '' }); editor(id, d); };
    $('#uc-suggest').onclick = () => {
      read();
      if (!d.actor || !d.service) { toast('Choose the user (start) and the delivering service (end) first.', 'err'); return; }
      const p = suggest(d.actor, d.service);
      if (!p) { toast('No connection path between the two. Pick the steps on the map instead.', 'err'); return; }
      d.steps = p.map(n => ({ node: n, text: (d.steps.find(s => s.node === n) || {}).text || stepText(n) }));
      editor(id, d);
    };
    $('#uc-record').onclick = () => { read(); startRecording(id, d); };
    $('#uc-cancel').onclick = core.closeModal;
    if ($('#uc-del')) $('#uc-del').onclick = () => { core.commit(); S.model.usecases = list().filter(u => u.id !== id); if (S.ucActive === id) S.ucActive = null; core.afterModelChange(); core.closeModal(); paint(); renderTab(); toast('Use case deleted.'); };
    $('#uc-save').onclick = () => {
      read();
      if (!d.name) { toast('Please give the use case a name.', 'err'); return; }
      d.steps = d.steps.filter(s => s.node);
      if (!d.actor && d.steps.length) d.actor = d.steps[0].node;
      if (!d.service && d.steps.length) d.service = d.steps[d.steps.length - 1].node;
      core.commit();
      if (orig) Object.assign(orig, d); else ensure().push(d);
      core.afterModelChange(); core.closeModal();
      core.showTab('uc'); focus(d.id);
      toast('Use case saved.', 'good');
    };
  }
  // pick the steps by clicking components on the map
  function startRecording(id, d) {
    core.closeModal();
    if (S.level !== 'logical' && window.SB.levels) window.SB.levels.go('logical');
    d.steps = d.steps.filter(s => s.node);
    recording = { id, d, before: JSON.parse(JSON.stringify(d.steps)) };
    S.ucActive = null;
    document.body.classList.add('uc-recording');
    core.banner('info', 'Pick the steps: click the components in the order of the request', 'Enter = done · Backspace = remove last · Esc = cancel', { sticky: true });
    showRecorded();
  }
  function showRecorded() {
    const L = layer(); L.innerHTML = '';
    if (!recording) return;
    recording.d.steps.forEach((s, i) => { const p = core.pos(s.node); const g = core.mk('g', { class: 'uc-step', transform: `translate(${p.x},${p.y - 44})` }, L); core.mk('circle', { r: 10, fill: '#ffa94d', stroke: '#0b0b0c', 'stroke-width': 2 }, g); const t = core.mk('text', { y: 4 }, g); t.textContent = String(i + 1); });
  }
  function stopRecording(save) {
    if (!recording) return;
    const { id, d, before } = recording;
    if (!save) d.steps = before;
    recording = null;
    document.body.classList.remove('uc-recording');
    core.banner(null); layer().innerHTML = '';
    editor(id, d);
  }
  bus.on('selection', sel => {
    if (!recording || !sel || sel.type !== 'node') return;
    const st = recording.d.steps;
    if (!st.length || st[st.length - 1].node !== sel.id) st.push({ node: sel.id, text: stepText(sel.id) });
    showRecorded();
  });
  window.addEventListener('keydown', ev => {
    if (!recording) return;
    if (ev.key === 'Enter') { ev.preventDefault(); stopRecording(true); }
    else if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); stopRecording(false); }
    else if (ev.key === 'Backspace' && !['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) { ev.preventDefault(); ev.stopImmediatePropagation(); recording.d.steps.pop(); showRecorded(); }
  }, true);

  // ------------------------------------------------------------------ arc42 / export helpers
  function arc42Html() {
    const ucs = list();
    if (!ucs.length) return '<h3>Use cases</h3><p class="muted">No use cases yet: add them in the inspector tab <b>Use cases</b>.</p>';
    return `<h3>Use cases (services delivered to users)</h3><table class="t"><tr><th>Use case</th><th>User</th><th>Service</th><th>Value</th><th>Service level</th></tr>${ucs.map(u => `<tr><td><b>${esc(u.name)}</b>${u.story ? `<div class="muted">${esc(u.story)}</div>` : ''}</td><td>${esc(nodeLabel(u.actor))}</td><td>${esc(nodeLabel(u.service))}</td><td>${esc(u.value || '')}</td><td>${esc(u.sla || '')}</td></tr>`).join('')}</table>`;
  }
  function runtimeHtml() {
    return list().map(u => { const st = validSteps(u); return `<h3 style="display:flex;align-items:center;gap:10px">Use case: ${esc(u.name)} <button data-uc-play="${u.id}" style="font-size:11.5px;padding:2px 8px" ${st.length < 2 ? 'disabled' : ''}>▶ Play on map</button></h3>
      <ol class="uc-runtime">${st.map(s => `<li><span class="pill clickable" data-node="${esc(s.node)}">${esc(nodeLabel(s.node))}</span> ${esc(s.text || '')}</li>`).join('')}</ol>`; }).join('');
  }
  function markdown() {
    const ucs = list();
    if (!ucs.length) return '';
    return ['### Use cases', '', '| Use case | User | Service | Value | Service level |', '|---|---|---|---|---|',
      ...ucs.map(u => `| ${u.name} | ${nodeLabel(u.actor)} | ${nodeLabel(u.service)} | ${u.value || ''} | ${u.sla || ''} |`), '',
      ...ucs.flatMap(u => [`#### ${u.name}`, '', u.story ? `*${u.story}*` : '', '', ...validSteps(u).map((s, i) => `${i + 1}. **${nodeLabel(s.node)}**: ${s.text || ''}`), ''])].join('\n');
  }
  function requestPath() {
    const uc = S.ucActive && byId(S.ucActive);
    const st = uc ? validSteps(uc).map(s => s.node) : [];
    return st.length >= 2 ? { path: st, name: uc.name } : null;
  }

  // ------------------------------------------------------------------ wiring
  bus.on('model:loaded', () => { S.ucActive = null; if (S.model.usecases === undefined) createDefault(); renderTab(); paint(); if (!$('#ucPlayer').classList.contains('hidden')) closePlayer(); });
  bus.on('model:changed', () => { if (S.ucActive && !byId(S.ucActive)) S.ucActive = null; renderTab(); paint(); });
  bus.on('level', () => { if (!recording) paint(); });
  $('#ucPrev').onclick = async () => { player.running = false; const steps = player.uc ? validSteps(player.uc) : []; if (player.i > 0) { player.i -= 1; caption(); const g = core.els.nodes.get(steps[player.i].node); if (g) core.flashNode(steps[player.i].node); } };
  $('#ucNext').onclick = async () => { player.running = false; caption(); await hop(1); };
  $('#ucPlay').onclick = async () => {
    if (player.running) { player.running = false; caption(); return; }
    if (!player.uc) return;
    if (player.i >= validSteps(player.uc).length - 1) { play(player.uc.id); return; }
    player.running = true; caption();
    const tok = S.token;
    while (player.running && tok === S.token && player.i < validSteps(player.uc).length - 1) { if (!(await hop(1))) break; await core.sleep(650); }
    player.running = false; caption();
  };
  $('#ucClose').onclick = closePlayer;
  core.ACTIONS.usecases = () => { core.showTab('uc'); };

  window.SB.usecases = { list, play, focus, paint, renderTab, editor, suggest, arc42Html, runtimeHtml, markdown, requestPath, stepText, createDefault };
})();
