// AI consultant: application, model hosting, network security, data/GDPR and cost.
// Works offline with built-in playbooks; with an API key the LLM gets the project and map.
'use strict';

(function () {
  const core = window.SB.core;
  const { S, C, $, $$, esc, toast } = core;
  let domain = 'application';
  const has = k => S.model.nodes.some(n => n.kind === k);
  const first = k => S.model.nodes.find(n => n.kind === k);

  const QUICK = {
    application: ['How should the RAG chatbot be structured?', 'Agent or simple RAG for our use case?', 'How do we evaluate answer quality before go-live?'],
    hosting: ['Where should we host the LLM: pay-per-token, PTU or own GPUs?', 'Can we run an open model on-premises?', 'How do we serve our own trained model?'],
    network: ['Is our network ready for production?', 'How do we control agent egress?', 'ExpressRoute or VPN for the campus?'],
    data: ['What do GDPR and the EU AI Act require here?', 'How do we prevent oversharing in RAG?'],
    cost: ['How can we reduce the monthly cost?', 'When do provisioned throughput units pay off?']
  };

  // ------------------------------------------------------------------ offline playbooks
  function playbook(d) {
    const recs = [], actions = [];
    const findings = core.EN.analyze(S.model).findings;
    const add = (title, why, tradeoffs, acts) => { recs.push({ title, why, tradeoffs }); (acts || []).forEach(a => actions.push(a)); };
    const near = k => (first(k) || first('foundry') || first('appservice') || S.model.nodes[0] || {}).id;
    if (d === 'application') {
      add('Retrieval-augmented generation with hybrid search', 'Chunk documents (about 500-1,000 tokens with overlap), store vectors and keywords in AI Search, rank with the semantic ranker and cite sources in every answer.', 'More indexing effort, but answers stay grounded and auditable.', has('aisearch') ? [] : [{ op: 'add', id: 'adv-search', kind: 'aisearch', near: near('foundry') }]);
      add('Simple RAG first, agents only where tools are needed', 'A deterministic RAG pipeline is cheaper and easier to evaluate. Use Foundry Agent Service when the assistant must act (create tickets, query SAP) and allow-list each tool.', 'Agents add egress and prompt-injection risk; keep their tools minimal.');
      add('AI gateway in front of every model call', 'API Management authenticates each app, applies token limits and writes usage for chargeback; it can also fail over between deployments.', 'One more hop (~20-40 ms).', has('apim') ? [] : [{ op: 'add', id: 'adv-apim', kind: 'apim', near: near('foundry') }]);
      add('Evaluation as a pipeline stage', 'Keep 50-200 reference questions; run groundedness, relevance and safety evaluators on every prompt or model change and block releases below the KPI.', 'Curating test sets takes domain experts\' time.');
      add('Observability end to end', 'Trace each request with OpenTelemetry into Application Insights: retrieval, model latency, tokens, safety blocks.', 'Mask personal data in traces.', has('appinsights') ? [] : [{ op: 'add', id: 'adv-ai', kind: 'appinsights', near: near('loganalytics') }]);
      if (!has('cosmos')) add('Store chat history in Cosmos DB', 'Serverless Cosmos DB with keyless access holds conversations for follow-up questions and audits; apply a retention period.', 'Retention must match the DPIA.');
    }
    if (d === 'hosting') {
      add('Pay-per-token (Data Zone EU standard deployment)', 'Best start: no capacity planning, scales automatically, data processed inside the EU data zone. Suits variable traffic.', 'Latency varies under load; quota per subscription and region.', first('foundry') && first('foundry').props.deploymentType === 'Global' ? [{ op: 'set', id: first('foundry').id, props: { deploymentType: 'Data Zone EU' } }] : []);
      add('Provisioned throughput (PTU) for steady high volume', 'Reserved model capacity gives predictable latency; worth it when utilisation stays high most of the day. Combine with pay-per-token spill-over through the AI gateway.', 'Fixed monthly commitment.');
      add('Own GPUs for open or fine-tuned models', 'Serve Llama, Mistral or Phi models on Azure Machine Learning managed online endpoints, or on AKS with a GPU node pool and vLLM for full control.', 'You operate scaling, patching and model updates; GPU quota needed.', has('amlendpoint') || has('aks') ? [] : [{ op: 'add', id: 'adv-ep', kind: 'amlendpoint', near: near('aml') }]);
      add('On-premises inference for data that must not leave the site', 'Azure Local with GPU partitioning runs models next to the data and is still governed from Azure through Arc.', 'Hardware investment; smaller models only.', has('azurelocal') ? [] : []);
      add('Route by task', 'Use a mini model for classification and short answers and a large model only for complex reasoning; the gateway can route by product or header.', 'Needs evaluation per route.');
    }
    if (d === 'network') {
      const net = findings.filter(f => ['PUBLIC_ENDPOINT', 'EGRESS_UNCONTROLLED', 'ROUTE_TO_NOWHERE', 'NO_PRIVATE_DNS', 'NO_FORWARDERS', 'NO_WAF', 'NO_PRIVATE_LINK', 'FW_NO_FQDN', 'VM_PUBLIC_IP', 'AKS_PUBLIC_API', 'NO_PE', 'GW_INBOUND'].includes(f.rule));
      if (net.length) net.slice(0, 5).forEach(f => add('Fix: ' + f.title, f.detail, 'Required before production.', f.fix ? [{ op: 'fix', finding: f }] : []));
      else add('Network baseline looks production-ready', 'Private endpoints, central DNS, egress through Azure Firewall and private campus connectivity are in place.', 'Re-check after every change: run the security simulation in the pipeline.');
      add('Egress control for agents', 'Route 0.0.0.0/0 from every spoke to Azure Firewall and allow only the FQDNs each tool needs; log denied flows to Sentinel.', 'Each new tool needs a rule change.', has('firewall') ? [] : [{ op: 'add', id: 'adv-fw', kind: 'firewall', near: near('vpngw') }]);
      add('ExpressRoute primary, VPN as backup; encrypt the circuit', 'ExpressRoute gives predictable latency for campus users; add MACsec or IPsec because the circuit is not encrypted by default.', 'Provider lead time of weeks.', has('expressroute') ? [] : [{ op: 'add', id: 'adv-er', kind: 'expressroute', near: near('router') }]);
      if (S.model.zones.filter(z => z.kind === 'vnet').length > 5) add('Consider Virtual WAN', 'With many spokes and regions, Virtual WAN hubs with routing intent simplify routing.', 'Less routing control than a self-managed hub.');
    }
    if (d === 'data') {
      add('DPIA and EU AI Act register', 'Document purpose, data categories, risk class and human oversight for each AI system; involve the works council when employee data is processed.', 'Takes weeks: start early.', has('aiact') ? [] : [{ op: 'add', id: 'adv-act', kind: 'aiact', near: near('policy') }]);
      add('Permission-trimmed retrieval', 'Index document ACLs and filter results per user so the assistant never reveals content the user cannot open.', 'Indexing ACLs needs the right connector or custom logic.', first('sharepoint') && !first('sharepoint').props.permissionTrimming ? [{ op: 'set', id: first('sharepoint').id, props: { permissionTrimming: true } }] : []);
      add('EU-only processing', 'Data Zone EU or regional deployments in EU regions, enforced by an allowed-locations policy.', 'Some models arrive later in EU data zones.');
      add('Classify before you index', 'Run Purview scans and sensitivity labels on sources; exclude highly confidential labels from the general assistant.', 'Licence cost.', has('purview') ? [] : [{ op: 'add', id: 'adv-pv', kind: 'purview', near: near('policy') }]);
      add('Immutable backups', 'Protect the document store and chat history with an immutable backup vault.', 'Storage cost.', has('backup') ? [] : [{ op: 'add', id: 'adv-bk', kind: 'backup', near: near('loganalytics') }]);
    }
    if (d === 'cost') {
      const gpu = first('amlcompute');
      if (gpu && Number(gpu.props.minNodes) > 0) add('Scale GPU clusters to zero', `${gpu.label} keeps ${gpu.props.minNodes} node(s) running when idle.`, 'Cold start of a few minutes per job.', [{ op: 'set', id: gpu.id, props: { minNodes: 0 } }]);
      add('Budgets and alerts per workload subscription', 'Alert at 80% and 100% of the monthly budget; review in a monthly FinOps meeting.', 'None.', has('budget') ? [] : [{ op: 'add', id: 'adv-bud', kind: 'budget', near: near('policy') }]);
      add('Semantic cache for repeated questions', 'Answer frequent questions from Redis instead of the model; typical hit rates of 15-30% in internal assistants cut tokens and latency.', 'Cache invalidation when documents change.', has('redis') ? [] : [{ op: 'add', id: 'adv-redis', kind: 'redis', near: near('apim') }]);
      add('Smaller models where they suffice', 'Route simple questions to a mini model; measure quality with the evaluation pipeline before switching.', 'Needs per-task evaluation.');
      add('Destroy non-production at night', 'Because everything is a deployment stack, dev and test environments can be destroyed and rebuilt on a schedule.', 'Rebuild time in the morning (see the deployment simulation).');
    }
    return { answer: '', recommendations: recs, actions };
  }

  // ------------------------------------------------------------------ LLM consultant
  const SYSTEM = `You are a senior Azure solution architect and consultant (application architecture, model hosting, network security, data protection, FinOps) for a European enterprise.
You receive the project (goals, KPIs, constraints, decisions) and the current architecture as JSON, plus the user's question and a focus domain.
Answer concretely for THIS design and its KPIs, in the user's language (German or English). Name trade-offs. Prefer Azure landing zone, Microsoft Foundry and AKS/AML guidance; EU data residency matters.
Return ONE JSON object only, no markdown:
{"answer":"2-6 sentences","recommendations":[{"title":"short","why":"1-2 sentences","tradeoffs":"1 sentence"}],"actions":[ optional edit actions using the same schema as the map editor: {"op":"add","id":"new-id","kind":"<component kind>","near":"existing id"} | {"op":"connect","from":"id","to":"id","kind":"traffic"} | {"op":"set","id":"id","props":{...}} | {"op":"remove","id":"id"} ]}
Only propose actions that implement your recommendations. Use existing ids from the JSON and component kinds from this list: ${C.COMPONENTS.map(c => c.kind).join(', ')}.`;

  async function ask(text) {
    const q = (text || $('#aiCmd').value).trim();
    if (!q) { toast('Type a question or pick a suggestion.'); return; }
    core.showTab('ai');
    const log = (cls, html) => { const d = document.createElement('div'); d.className = 'msg ' + cls; d.innerHTML = html; $('#aiLog').prepend(d); return d; };
    log('user', `<b>${esc(domainName(domain))}</b> · ${esc(q)}`);
    const st = await window.host.getSettings();
    const useLlm = window.host.isElectron && st.hasKey;
    const pending = log('bot', useLlm ? '<span class="spinner"></span>Consultant is thinking…' : '');
    let r;
    try {
      if (useLlm) {
        const user = JSON.stringify({ domain, question: q, project: S.project ? { name: S.project.name, goals: S.project.goals, kpis: S.project.kpis.map(k => ({ name: k.name, target: k.target, unit: k.unit, actual: k.actual })), constraints: S.project.constraints, decisions: S.project.adrs.map(a => a.title) } : null, architecture: window.AI.compactModel(S.model), findings: S.findings.slice(0, 15).map(f => ({ severity: f.severity, title: f.title })) });
        const raw = await window.host.llm(SYSTEM, user, 3000);
        const t = raw.replace(/```json|```/g, ''); r = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1));
        r.recommendations = Array.isArray(r.recommendations) ? r.recommendations : []; r.actions = Array.isArray(r.actions) ? r.actions : [];
      } else {
        r = playbook(domain);
        r.answer = `Built-in playbook for ${domainName(domain).toLowerCase()} applied to your map${S.project ? ' and KPIs of "' + S.project.name + '"' : ''}. Add an API key in Settings for an answer to your exact question.`;
      }
    } catch (err) { pending.className = 'msg err'; pending.textContent = 'Consultant failed: ' + err.message; return; }
    pending.innerHTML = `${esc(r.answer || '')}${r.recommendations.length ? '<h4>Recommendations</h4>' : ''}<ul>${r.recommendations.map(x => `<li><b>${esc(x.title)}</b>: ${esc(x.why || '')}${x.tradeoffs ? ` <span class="muted">Trade-off: ${esc(x.tradeoffs)}</span>` : ''}</li>`).join('')}</ul>${r.actions.length ? `<button class="primary" data-apply="1">Apply ${r.actions.length} proposed change${r.actions.length > 1 ? 's' : ''} to the map</button>` : ''}`;
    const btn = pending.querySelector('[data-apply]');
    if (btn) btn.onclick = async () => {
      btn.disabled = true;
      const fixes = r.actions.filter(a => a.op === 'fix'), acts = r.actions.filter(a => a.op !== 'fix');
      if (S.level !== 'logical') await window.SB.levels.go('logical');
      for (const a of fixes) await core.applyFix(a.finding, true);
      if (acts.length) await core.applyActions(acts);
      toast('Proposal applied. Run the simulation to verify.', 'good');
    };
    $('#aiCmd').value = '';
  }
  function domainName(d) { return { application: 'Application', hosting: 'Model hosting', network: 'Network security', data: 'Data and GDPR', cost: 'Cost' }[d]; }
  function quick() { $('#advQuick').innerHTML = QUICK[domain].map(q => `<button data-q="${esc(q)}">${esc(q)}</button>`).join(''); $$('#advQuick [data-q]').forEach(b => b.onclick = () => ask(b.dataset.q)); }
  $$('#advisorDomains [data-domain]').forEach(b => b.onclick = () => { $$('#advisorDomains [data-domain]').forEach(x => x.classList.remove('on')); b.classList.add('on'); domain = b.dataset.domain; quick(); });
  $('#advAsk').onclick = () => ask();
  quick();
  core.ACTIONS.advisor = () => core.showTab('ai');
  window.SB.advisor = { ask, playbook, setDomain: d => { domain = d; quick(); } };
})();
