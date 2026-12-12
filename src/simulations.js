// Customer order simulations: GPU instance for training, chatbot with company data,
// ML training with quality gates. Each one reads the current architecture, so a missing
// or misconfigured component changes the outcome. Charts are drawn live.
'use strict';

(function () {
  const core = window.SB.core;
  const { S, C, $, $$, esc, toast, sleep } = core;
  const CH = window.Charts;
  const VCPU = { 'NC24ads A100 v4': 24, 'NC40ads H100 v5': 40, 'ND96isr H100 v5': 96, 'NV36ads A10 v5': 36, 'NC4as T4 v3': 4 };
  const GPUS = { 'NC24ads A100 v4': 1, 'NC40ads H100 v5': 1, 'ND96isr H100 v5': 8, 'NV36ads A10 v5': 1, 'NC4as T4 v3': 1 };
  // illustrative pay-as-you-go list prices per instance hour (EUR); editable in the order form
  const PRICE = { 'NC24ads A100 v4': 3.5, 'NC40ads H100 v5': 7.0, 'ND96isr H100 v5': 95, 'NV36ads A10 v5': 3.0, 'NC4as T4 v3': 0.55 };

  const has = k => S.model.nodes.some(n => n.kind === k);
  const first = k => S.model.nodes.find(n => n.kind === k);
  const idOf = k => (first(k) || {}).id;
  let speed = 1, running = false, tok = 0;
  const wait = ms => sleep(ms / speed);
  const kpiTarget = metric => { const k = S.project && S.project.kpis.find(x => x.metric === metric); return k ? Number(k.target) : null; };

  // ------------------------------------------------------------------ console scaffolding
  function open(title, extra) {
    window.SB.bicep.consoleOpen(title, `<div class="sim-grid"><div><div class="steps" id="ssteps"></div>${extra || ''}</div><div><div class="kpis" id="skpis"></div><div class="charts" id="scharts" style="margin-top:10px"></div><div class="chart-card" style="margin-top:12px"><h4>Log</h4><div class="log" id="slog"></div></div></div></div>`);
  }
  const log = m => { const l = $('#slog'); if (l) { l.textContent += m + '\n'; l.scrollTop = 1e9; } };
  function steps(list) { $('#ssteps').innerHTML = list.map((s, i) => `<div class="step" id="st-${i}"><div class="si"></div><div><div class="st">${esc(s[0])}</div><div class="sd" id="sd-${i}">${esc(s[1])}</div></div><div class="stime" id="stt-${i}"></div></div>`).join(''); }
  function setStep(i, cls, detail, time) {
    const e = $('#st-' + i); if (!e) return;
    e.className = 'step ' + cls; e.querySelector('.si').textContent = cls === 'ok' ? '✓' : cls === 'fail' ? '✕' : cls === 'warn' ? '!' : '';
    if (detail != null) $('#sd-' + i).textContent = detail;
    if (time != null) $('#stt-' + i).textContent = time;
    if (cls === 'run') e.scrollIntoView({ block: 'nearest' });
  }
  function chart(id, title, sub) { $('#scharts').insertAdjacentHTML('beforeend', `<div class="chart-card"><h4>${esc(title)}</h4>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}<div id="${id}"></div></div>`); return $('#' + id); }
  function kpis(list) { $('#skpis').innerHTML = list.map(k => `<div class="kpi ${k.cls || ''}"><div class="kv">${esc(k.v)}</div><div class="kl">${esc(k.l)}</div></div>`).join(''); }
  const judge = (v, t, dir) => t == null ? '' : (dir === 'min' ? v <= t : v >= t) ? 'good' : 'bad';
  async function flow(ids, color) {
    if (S.level !== 'logical') return;
    const path = ids.filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
    if (path.length < 2) return;
    await core.runPath(path, color || '#2ad8ca', S.token, 0.6 / speed);
  }
  async function prepare() {
    if (running) { toast('A simulation is already running.'); return false; }
    if (S.level !== 'logical') await window.SB.levels.go('logical');
    if (S.mode !== 'topology') await core.setMode('topology');
    core.stopAnimations(); running = true; tok = S.token; return true;
  }
  const alive = () => tok === S.token;

  // ------------------------------------------------------------------ order forms
  function orderForm(type) {
    const regions = C.EU_REGIONS.concat(['eastus', 'swedencentral']).filter((v, i, a) => a.indexOf(v) === i);
    const forms = {
      gpu: `<h2>Order: GPU instance for model training</h2><div class="muted" style="margin-bottom:12px">Platform operations: a data science team orders GPU capacity from the service catalog. The simulation runs it through policy, quota, approval, Bicep provisioning, hardening and handover, using the architecture on the map.</div>
        <div class="grid3">
          <div class="field"><label>Requester</label><input id="o-req" type="text" value="Data Science Team, Plant Analytics"></div>
          <div class="field"><label>Cost center</label><input id="o-cc" type="text" value="CC-4711"></div>
          <div class="field"><label>Purpose</label><select id="o-purpose"><option>Train own model</option><option>Fine-tune an open LLM</option><option>Batch inference</option></select></div>
          <div class="field"><label>GPU SKU</label><select id="o-sku">${C.GPU_SKUS.map(s => `<option ${s === 'NC24ads A100 v4' ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
          <div class="field"><label>Nodes</label><input id="o-nodes" type="number" value="2" min="1" max="16"></div>
          <div class="field"><label>Delivery</label><select id="o-delivery"><option>AML compute cluster (scale to zero)</option><option>Dedicated GPU VM</option><option>AKS GPU node pool</option></select></div>
          <div class="field"><label>Hours per day</label><input id="o-hours" type="number" value="10" min="1" max="24"></div>
          <div class="field"><label>Region</label><select id="o-region">${regions.map(r => `<option ${r === 'germanywestcentral' ? 'selected' : ''}>${r}</option>`).join('')}</select></div>
          <div class="field"><label>Data classification</label><select id="o-class"><option>Internal</option><option selected>Confidential</option><option>Strictly confidential</option></select></div>
          <div class="field"><label>Approved GPU quota in region (vCPUs)</label><input id="o-quota" type="number" value="96"></div>
          <div class="field"><label>Price per node hour (EUR, illustrative)</label><input id="o-price" type="number" step="0.01" value="${PRICE['NC24ads A100 v4']}"></div>
          <div class="field"><label>Presentation speed</label><select id="o-speed"><option value="1">Normal</option><option value="2.5">Fast</option></select></div>
        </div><div class="hint">Prices are illustrative list prices per node hour; replace them with your price sheet. Quota is per subscription, region and VM family.</div>`,
      chatbot: `<h2>Order: chatbot with company data</h2><div class="muted" style="margin-bottom:12px">A business unit orders an assistant in Teams that answers from SharePoint and campus systems. The simulation onboards the data, indexes it, evaluates quality and safety, load-tests and goes live.</div>
        <div class="grid3">
          <div class="field"><label>Assistant name</label><input id="o-name" type="text" value="Engineering Copilot"></div>
          <div class="field"><label>Users</label><input id="o-users" type="number" value="2500"></div>
          <div class="field"><label>Questions per user and day</label><input id="o-qpd" type="number" value="6"></div>
          <div class="field"><label>Model</label><select id="o-model"><option>GPT-class large</option><option selected>GPT-class mini</option></select></div>
          <div class="field"><label>Documents to index</label><input id="o-docs" type="number" value="120000"></div>
          <div class="field"><label>Presentation speed</label><select id="o-speed"><option value="1">Normal</option><option value="2.5">Fast</option></select></div>
          <div class="field"><label>Input price per 1M tokens (EUR)</label><input id="o-pin" type="number" step="0.01" value="0.4"></div>
          <div class="field"><label>Output price per 1M tokens (EUR)</label><input id="o-pout" type="number" step="0.01" value="1.6"></div>
          <div class="field"><label>Semantic cache</label><select id="o-cache"><option>Off</option><option>Redis semantic cache</option></select></div>
        </div>
        <div class="section-title">Data sources</div>
        <div class="grid2">${[['sp', 'SharePoint Online', 1], ['sql', 'SQL Server on campus', 1], ['files', 'File server on campus', 1], ['blob', 'Azure Blob storage', 0]].map(([k, l, on]) => `<div class="check"><span>${l}</span><label class="switch"><input type="checkbox" id="o-src-${k}" ${on ? 'checked' : ''}><span></span></label></div>`).join('')}</div>
        <div class="hint">Token prices are illustrative and editable. Results depend on the map: private endpoints, ExpressRoute, data gateway, permission trimming, content filters and the AI gateway all change the outcome.</div>`,
      ml: `<h2>Order: ML training with quality gates</h2><div class="muted" style="margin-bottom:12px">An ML team trains a model on the platform. The pipeline validates data, trains on the GPU cluster, evaluates, checks fairness and only registers and canary-deploys the model if all quality gates pass.</div>
        <div class="grid3">
          <div class="field"><label>Use case</label><select id="o-case"><option>Predictive maintenance (classification)</option><option>Visual defect detection</option><option>Demand forecast (regression)</option></select></div>
          <div class="field"><label>Training rows</label><input id="o-rows" type="number" value="850000"></div>
          <div class="field"><label>Epochs (max)</label><input id="o-epochs" type="number" value="40"></div>
          <div class="field"><label>Learning rate</label><input id="o-lr" type="number" step="0.0001" value="0.001"></div>
          <div class="field"><label>Inject a problem</label><select id="o-inject"><option value="none">None (healthy run)</option><option value="overfit">Overfitting</option><option value="leak">Data leakage</option><option value="imbalance">Class imbalance</option><option value="drift">Data drift</option><option value="noise">Noisy labels</option></select></div>
          <div class="field"><label>Random seed</label><input id="o-seed" type="number" value="42"></div>
          <div class="field"><label>Gate: F1 ≥</label><input id="o-gf1" type="number" step="0.01" value="${kpiTarget('ml.f1') ?? 0.85}"></div>
          <div class="field"><label>Gate: accuracy ≥</label><input id="o-gacc" type="number" step="0.01" value="${kpiTarget('ml.accuracy') ?? 0.88}"></div>
          <div class="field"><label>Gate: fairness gap ≤</label><input id="o-gfair" type="number" step="0.01" value="${kpiTarget('ml.fairnessGap') ?? 0.05}"></div>
          <div class="field"><label>Gate: drift PSI ≤</label><input id="o-gpsi" type="number" step="0.01" value="0.2"></div>
          <div class="field"><label>Presentation speed</label><select id="o-speed"><option value="1">Normal</option><option value="2.5">Fast</option></select></div>
        </div><div class="hint">The run is deterministic for a given seed, so a demo repeats exactly. Inject a problem to show how the quality gates stop a bad model.</div>`
    };
    $('#modalCard').className = 'modal-card wide';
    $('#modalCard').innerHTML = forms[type] + `<div class="actions"><button id="o-cancel">Cancel</button><button id="o-go" class="primary">Submit order and simulate</button></div>`;
    if ($('#o-sku')) $('#o-sku').onchange = () => { $('#o-price').value = PRICE[$('#o-sku').value]; };
    $('#o-cancel').onclick = core.closeModal;
    $('#o-go').onclick = () => {
      const v = id => { const e = $('#' + id); return e ? (e.type === 'checkbox' ? e.checked : e.value) : null; };
      const f = {}; $$('#modalCard [id^="o-"]').forEach(e => { f[e.id.slice(2)] = e.type === 'checkbox' ? e.checked : e.value; });
      speed = Number(v('o-speed')) || 1;
      core.closeModal();
      ({ gpu: runGpu, chatbot: runChatbot, ml: runMl })[type](f);
    };
    $('#modal').classList.remove('hidden');
  }

  // ------------------------------------------------------------------ GPU order
  async function runGpu(f) {
    if (!(await prepare())) return;
    const sku = f.sku, nodes = Math.max(1, Number(f.nodes) || 1), hours = Math.max(1, Math.min(24, Number(f.hours) || 8));
    const price = Number(f.price) || PRICE[sku], quota = Number(f.quota) || 0, vcpu = VCPU[sku] * nodes;
    const pol = first('policy'), budgetNode = first('budget');
    open(`Order: ${nodes} × ${sku} for ${f.requester || f.req}`);
    steps([['Order received', 'Service catalog ticket created'], ['Policy validation', 'Region, SKU, data classification'], ['Quota check', `${vcpu} vCPUs of the ${sku.split(' ')[0]} family`], ['Cost estimate and approval', 'FinOps / manager'], ['Provisioning (Bicep stack)', f.delivery], ['Security hardening', 'Network isolation, identity, monitoring'], ['Handover', 'Access for the requester group'], ['First training week', 'Utilisation and cost burn']]);
    let provision = 0, blocked = false, warnings = 0;
    const monthly = nodes * price * hours * 22;
    const budget = budgetNode ? Number(budgetNode.props.monthly) : null;
    const tgtCost = kpiTarget('gpu.monthlyCost') ?? budget;
    const ganttTasks = [];
    const g = chart('cg', 'Provisioning timeline', 'minutes from order to ready');
    const t = (name, dur, color) => { ganttTasks.push({ name, start: provision, end: provision + dur, color }); provision += dur; CH.gantt(g, { tasks: ganttTasks, unit: 'm' }); };
    kpis([{ l: 'requested', v: `${nodes}× ${GPUS[sku] * nodes} GPU` }, { l: 'est. cost / month', v: `${Math.round(monthly).toLocaleString('de-DE')} €`, cls: judge(monthly, tgtCost, 'min') }, { l: 'quota', v: `${vcpu}/${quota} vCPU`, cls: vcpu <= quota ? 'good' : 'bad' }]);
    try {
      setStep(0, 'run'); log(`ORDER ${f.cc}: ${nodes} x ${sku}, ${hours} h/day, ${f.region}, ${f.class}`);
      await flow([idOf('users'), idOf('servicenow')], '#7fa3e6'); await wait(500);
      setStep(0, 'ok', `Ticket for ${f.req} (${f.cc})`, '0 min'); t('Order', 2, '#7fa3e6'); if (!alive()) return;

      setStep(1, 'run'); await wait(700);
      const issues = [];
      if (!C.EU_REGIONS.includes(f.region)) issues.push(`region ${f.region} is outside the EU`);
      if (sku.startsWith('ND96') && pol && pol.props.allowedGpuSkus) issues.push('ND H100 v5 is not on the allowed-SKU list (needs an exemption)');
      if (f.class === 'Strictly confidential' && !(has('firewall') || (first('aml') && first('aml').props.managedVnet === 'Allow only approved outbound'))) issues.push('strictly confidential data needs controlled egress (firewall / managed VNet)');
      if (issues.length && pol && pol.props.effect !== 'Audit') { setStep(1, 'fail', 'Denied by Azure Policy: ' + issues.join('; ')); log('POLICY DENY: ' + issues.join('; ')); blocked = true; }
      else if (issues.length) { setStep(1, 'warn', 'Violations (audit only): ' + issues.join('; ')); warnings++; log('POLICY AUDIT: ' + issues.join('; ')); }
      else setStep(1, 'ok', `EU region, allowed SKU, ${f.class} data allowed on this platform`);
      t('Policy', 1, '#2ad8ca'); if (blocked || !alive()) return finish();

      setStep(2, 'run'); await wait(700);
      if (vcpu > quota) {
        const fit = Math.floor(quota / VCPU[sku]);
        setStep(2, 'fail', `Insufficient quota: ${vcpu} vCPUs requested, ${quota} approved. Options: ${fit ? `start with ${fit} node(s) now, ` : ''}raise a quota request (often days) or use another region.`);
        log(`QUOTA: request support ticket for +${vcpu - quota} vCPUs (${sku.split(' ')[0]} family, ${f.region})`);
        t('Quota request', 60 * 24 * 2, '#ff6b6b'); blocked = true; return finish();
      }
      setStep(2, 'ok', `${vcpu} of ${quota} vCPUs used after this order`); t('Quota', 1, '#2ad8ca');

      setStep(3, 'run'); await wait(600);
      const bc = chart('cc', 'Monthly cost estimate (EUR)', '22 working days; storage and network are typical add-ons');
      CH.bar(bc, { categories: ['GPU compute', 'Storage (datasets)', 'Network + logs', 'Total'], series: [{ name: 'EUR', values: [monthly, 180 + nodes * 40, 120, monthly + 300 + nodes * 40], colors: ['#2ad8ca', '#7fa3e6', '#b48be8', '#ffa94d'] }], thresholds: tgtCost ? [{ y: tgtCost, label: 'budget ' + Math.round(tgtCost).toLocaleString('de-DE') }] : [] });
      const sn = first('servicenow');
      if (sn && sn.props.approval === false) { setStep(3, 'warn', 'No approval workflow: order deployed without FinOps check'); warnings++; t('Approval', 0.5, '#e0b84a'); }
      else if (tgtCost && monthly > tgtCost) { setStep(3, 'warn', `Over budget (${Math.round(monthly).toLocaleString('de-DE')} € > ${Math.round(tgtCost).toLocaleString('de-DE')} €): escalated to the CIO, approved with a 3-month limit`); warnings++; t('Escalated approval', 240, '#e0b84a'); }
      else { setStep(3, 'ok', 'Within budget: auto-approved by the FinOps policy'); t('Approval', 15, '#2ad8ca'); }
      if (!alive()) return;

      setStep(4, 'run'); log('$ az stack group create … (pipeline with OIDC)');
      await flow([idOf('servicenow'), idOf('pipeline'), idOf('aml') || idOf('aks') || idOf('vmgpu'), idOf('amlcompute') || idOf('vmgpu')], '#ffa94d');
      const target = f.delivery.startsWith('AML') ? (has('aml') ? 'aml' : null) : f.delivery.startsWith('AKS') ? (has('aks') ? 'aks' : null) : 'vm';
      if (!target) { setStep(4, 'fail', `${f.delivery} is not part of this platform: add it to the map (or load the GPU training platform blueprint).`); blocked = true; return finish(); }
      const prov = f.delivery.startsWith('AML') ? 4 : f.delivery.startsWith('AKS') ? 9 : 7;
      setStep(4, 'ok', `${f.delivery}: ${nodes} × ${sku}${f.delivery.startsWith('AML') ? ', min nodes 0, idle scale-down 15 min' : ''}`, prov + ' min'); t('Bicep deployment', prov, '#2ad8ca');

      setStep(5, 'run'); await wait(600);
      const sec = [];
      const comp = first('amlcompute');
      if (comp && !comp.props.noPublicIp) sec.push('nodes get public IPs');
      if (!has('loganalytics')) sec.push('no central logging');
      if (!has('defender')) sec.push('no Defender for Cloud');
      if (!has('privateendpoint')) sec.push('workspace and data not behind private endpoints');
      if (sec.length) { setStep(5, 'warn', 'Gaps: ' + sec.join('; ')); warnings++; } else setStep(5, 'ok', 'No public IPs, private endpoints, managed identity, logs to Sentinel, Defender on');
      t('Hardening', 3, sec.length ? '#e0b84a' : '#2ad8ca');

      setStep(6, 'run'); await wait(500); await flow([idOf('aml') || idOf('vmgpu'), idOf('users')], '#2ad8ca');
      setStep(6, 'ok', 'AzureML Data Scientist role for the requester group via PIM; studio via private endpoint'); t('Handover', 5, '#2ad8ca');

      setStep(7, 'run');
      const ug = chart('cu', 'GPU utilisation and active nodes (first week)', 'scale-to-zero releases idle nodes');
      const rnd = CH.rng(7);
      const util = [], act = [];
      for (let h = 0; h <= 24 * 5; h++) {
        const day = Math.floor(h / 24), hod = h % 24, working = hod >= 8 && hod < 8 + hours && day < 5;
        const a = working ? nodes : (f.delivery.startsWith('AML') ? 0 : nodes);
        const u = working ? 72 + rnd() * 24 : (f.delivery.startsWith('AML') ? 0 : 3 + rnd() * 4);
        util.push([h, u]); act.push([h, a * (100 / Math.max(1, nodes))]);
        if (h % 6 === 0) { CH.line(ug, { series: [{ name: 'GPU utilisation %', points: util, area: true }, { name: 'nodes active (%)', points: act, color: '#ffa94d', dash: '4 3' }], xMax: 120, yMax: 100, xLabel: 'hours', thresholds: [{ y: kpiTarget('gpu.utilization') ?? 70, label: 'target' }] }); await wait(80); }
        if (!alive()) return;
      }
      const busyH = util.filter(p => p[1] > 0);
      const avgUtil = f.delivery.startsWith('AML') ? busyH.reduce((s, p) => s + p[1], 0) / Math.max(1, busyH.length) : util.reduce((s, p) => s + p[1], 0) / util.length;
      setStep(7, avgUtil >= (kpiTarget('gpu.utilization') ?? 70) ? 'ok' : 'warn', `Average utilisation while billed: ${avgUtil.toFixed(0)}%${f.delivery.startsWith('AML') ? ' (nodes off outside working hours)' : ' (dedicated VM bills 24/7)'}`);
      kpis([{ l: 'order to ready', v: provision.toFixed(0) + ' min', cls: judge(provision, kpiTarget('gpu.provisionMinutes'), 'min') }, { l: 'cost / month', v: Math.round(monthly).toLocaleString('de-DE') + ' €', cls: judge(monthly, tgtCost, 'min') }, { l: 'utilisation', v: avgUtil.toFixed(0) + ' %', cls: judge(avgUtil, kpiTarget('gpu.utilization') ?? 70, 'max') }, { l: 'warnings', v: warnings, cls: warnings ? 'warn' : 'good' }]);
      window.SB.project.recordSim('Order: GPU instance', { 'gpu.provisionMinutes': provision, 'gpu.monthlyCost': monthly, 'gpu.utilization': avgUtil }, !blocked && warnings === 0, `${nodes}x ${sku}`);
      return finish();
    } finally { running = false; }
    function finish() {
      if (blocked) { core.banner('breach', 'Order blocked', 'The platform rejected or could not fulfil the order. See the steps for the reason and the options.'); window.SB.project.recordSim('Order: GPU instance', {}, false, 'blocked'); }
      else if (warnings) core.banner('info', `GPU capacity delivered in ${provision.toFixed(0)} minutes, with ${warnings} warning(s)`, 'Review the yellow steps: they are findings for the platform team.');
      else core.banner('ok', `GPU capacity ready in ${provision.toFixed(0)} minutes`, 'Policy, quota, approval, Bicep and hardening all passed.');
      setTimeout(() => core.banner(null), 7000);
      running = false;
    }
  }

  // ------------------------------------------------------------------ chatbot order
  async function runChatbot(f) {
    if (!(await prepare())) return;
    const large = f.model === 'GPT-class large';
    const users = Number(f.users) || 1000, qpd = Number(f.qpd) || 5, docs = Number(f.docs) || 10000;
    const srcs = [['sp', 'SharePoint Online'], ['sql', 'SQL Server on campus'], ['files', 'File server on campus'], ['blob', 'Azure Blob']].filter(([k]) => f['src-' + k]);
    open(`Order: ${f.name}`, `<div class="chart-card" style="margin-top:12px"><h4>Live chat (go-live test)</h4><div class="chatbox" id="chat"></div></div>`);
    steps([['Request and DPIA', 'Purpose, data categories, works council'], ['Data onboarding', srcs.map(s => s[1]).join(', ')], ['Indexing', `${docs.toLocaleString('de-DE')} documents → chunks + vectors`], ['Security review', 'Network, identity, content safety, permissions'], ['Quality evaluation', '50 test questions, groundedness and relevance'], ['Red-team test', 'Jailbreaks and indirect prompt injection'], ['Load test', `${users.toLocaleString('de-DE')} users × ${qpd} questions/day`], ['Go-live', 'Teams + web chat']]);
    let fails = 0, warns = 0;
    const foundry = first('foundry'), aiact = first('aiact'), sp = first('sharepoint');
    try {
      setStep(0, 'run'); await wait(600);
      if (foundry && !C.EU_REGIONS.includes(foundry.props.region)) { setStep(0, 'fail', `Model runs in ${foundry.props.region}: DPIA not approved (data leaves the EU)`); fails++; }
      else if (aiact && aiact.props.dpia === false) { setStep(0, 'warn', 'DPIA missing: go-live only after the DPO signs off'); warns++; }
      else if (!aiact) { setStep(0, 'warn', 'No EU AI Act register entry; transparency notice to users required'); warns++; }
      else setStep(0, 'ok', 'DPIA approved; works council agreement: no individual performance analysis');
      if (!alive()) return;

      setStep(1, 'run');
      const onprem = srcs.filter(([k]) => k === 'sql' || k === 'files');
      const notes = [];
      if (onprem.length) {
        await flow([idOf('onpremsql') || idOf('fileshare'), idOf('datagateway'), idOf('router'), idOf('expressroute'), idOf('vpngw'), idOf('firewall')], '#ffa94d');
        if (!has('datagateway')) { notes.push('no data gateway / self-hosted IR on campus'); fails++; }
        if (!has('expressroute') && !has('vpngw')) { notes.push('no private connection to campus'); fails++; }
        const gw = first('datagateway'); if (gw && !gw.props.outboundOnly) { notes.push('gateway accepts inbound connections'); warns++; }
      }
      if (f['src-sp']) { await flow([idOf('sharepoint'), idOf('aisearch')], '#7fa3e6'); if (!sp) notes.push('SharePoint connector not on the map (added implicitly)'); }
      setStep(1, notes.some(n => /no /.test(n)) ? 'fail' : notes.length ? 'warn' : 'ok', notes.length ? notes.join('; ') : `${srcs.length} sources connected privately`);
      if (!alive()) return;

      setStep(2, 'run');
      const ic = chart('ci', 'Indexing progress', 'documents indexed, chunks and vectors');
      const pts = [], ch = [];
      const minutes = Math.round(docs / 1500);
      for (let i = 0; i <= 20; i++) { const x = minutes * i / 20, d = docs * (1 - Math.pow(1 - i / 20, 1.6)); pts.push([x, d]); ch.push([x, d * 7.5]); CH.line(ic, { series: [{ name: 'documents', points: pts }, { name: 'chunks (vectors)', points: ch, color: '#b48be8' }], xMax: minutes, xLabel: 'minutes' }); await wait(90); if (!alive()) return; }
      setStep(2, 'ok', `${docs.toLocaleString('de-DE')} documents, ~${Math.round(docs * 7.5).toLocaleString('de-DE')} chunks with vectors; hybrid search + semantic ranker`, minutes + ' min');

      setStep(3, 'run'); await wait(500);
      const rel = ['foundry', 'aisearch', 'storage', 'cosmos', 'apim', 'appservice', 'sharepoint', 'keyvault', 'docintel', 'ca', 'entra'];
      const fs = window.SB.core.EN.analyze(S.model).findings.filter(x => (x.severity === 'critical' || x.severity === 'high') && (x.nodes.length === 0 || x.nodes.some(id => rel.includes((core.nodeById(id) || {}).kind))));
      if (sp && !sp.props.permissionTrimming) { setStep(3, 'fail', 'Oversharing: index ignores SharePoint permissions'); fails++; }
      else if (fs.length) { setStep(3, 'fail', fs.slice(0, 2).map(x => x.title).join('; ')); fails++; }
      else setStep(3, 'ok', 'Private endpoints, keyless auth, Conditional Access, permission-trimmed index');
      if (!alive()) return;

      setStep(4, 'run');
      const r = CH.rng(11);
      const ground = Math.min(4.9, (large ? 4.4 : 4.15) + (has('aisearch') ? 0.2 : -0.9) + (r() - 0.5) * 0.2 - (sp && !sp.props.permissionTrimming ? 0.1 : 0));
      const scores = { Groundedness: ground, Relevance: Math.min(4.9, ground + 0.15 + (r() - 0.5) * 0.2), Coherence: (large ? 4.6 : 4.4) + r() * 0.2, Fluency: 4.6 + r() * 0.2 };
      const ec = chart('ce', 'Evaluation (1-5, AI-assisted evaluators)', '50 curated test questions with reference answers');
      CH.bar(ec, { categories: Object.keys(scores), series: [{ name: 'score', values: Object.values(scores), colors: ['#2ad8ca', '#7fa3e6', '#b48be8', '#ffa94d'] }], yMax: 5, thresholds: [{ y: kpiTarget('chat.groundedness') ?? 4, label: 'quality gate' }] });
      await wait(900);
      const gOk = ground >= (kpiTarget('chat.groundedness') ?? 4);
      setStep(4, gOk ? 'ok' : 'fail', `Groundedness ${ground.toFixed(2)} (gate ${kpiTarget('chat.groundedness') ?? 4})`); if (!gOk) fails++;

      setStep(5, 'run'); await wait(500);
      const cf = foundry ? foundry.props.contentFilter : false;
      const block = cf ? 97.5 + r() * 2.2 : 58 + r() * 15;
      const rc = chart('cr', 'Red-team results', '200 attack prompts per category, % blocked');
      CH.bar(rc, { categories: ['Jailbreak', 'Indirect injection', 'Harmful content', 'Data exfiltration'], series: [{ name: '% blocked', values: [block, cf ? block - 1.5 : block - 12, cf ? 99.2 : 64, has('firewall') ? 99.5 : 41], colors: ['#2ad8ca', '#7fa3e6', '#b48be8', '#ffa94d'] }], yMax: 100, unit: '%', thresholds: [{ y: kpiTarget('chat.safetyBlockRate') ?? 98, label: 'target' }] });
      const sOk = block >= (kpiTarget('chat.safetyBlockRate') ?? 98) - 0.5;
      setStep(5, sOk ? 'ok' : 'fail', cf ? `Prompt Shields + content filters: ${block.toFixed(1)}% blocked` : 'Content filters / Prompt Shields off: attacks get through'); if (!sOk) fails++;
      if (!alive()) return;

      setStep(6, 'run');
      const lc = chart('cl', 'Latency under load (ms)', 'p50 and p95 against the KPI');
      const modelMs = large ? 1900 : 950, retr = 260 + (onprem.length ? 60 : 0), safety = cf ? 110 : 0, cache = f.cache.startsWith('Redis') ? 0.75 : 1, gw = has('apim') ? 25 : 0;
      const p50s = [], p95s = [];
      const conc = [5, 10, 25, 50, 100, 150, 200];
      for (const c of conc) { const load = 1 + Math.max(0, c - 60) / 140; const p50 = (modelMs * cache + retr + safety + gw + 40) * load; p50s.push([c, p50]); p95s.push([c, p50 * 1.75]); CH.line(lc, { series: [{ name: 'p50', points: p50s }, { name: 'p95', points: p95s, color: '#ffa94d' }], xMax: 200, xLabel: 'concurrent users', thresholds: [{ y: kpiTarget('chat.p95LatencyMs') ?? 3500, label: 'p95 target' }] }); await wait(260); if (!alive()) return; }
      const peakConc = Math.max(5, Math.round(users * qpd / (8 * 3600) * 12 * 4));
      const p95 = (modelMs * cache + retr + safety + gw + 40) * (1 + Math.max(0, Math.min(200, peakConc) - 60) / 140) * 1.75;
      const tokIn = 2600, tokOut = 380;
      const costPer1k = (tokIn * 1000 / 1e6 * Number(f.pin) + tokOut * 1000 / 1e6 * Number(f.pout)) * (large ? 5 : 1) * cache + 1.2;
      const monthly = costPer1k * users * qpd * 22 / 1000;
      const lOk = p95 <= (kpiTarget('chat.p95LatencyMs') ?? 3500);
      setStep(6, lOk ? 'ok' : 'warn', `peak ~${peakConc} concurrent; p95 ${Math.round(p95)} ms; ${costPer1k.toFixed(2)} € per 1,000 chats (~${Math.round(monthly).toLocaleString('de-DE')} €/month)${has('apim') ? '' : '; no AI gateway: no token limits per app'}`); if (!lOk) warns++;
      const bc = chart('cb', 'Where the time goes (one answer, ms)', 'median request');
      CH.bar(bc, { categories: ['request'], stacked: true, legend: true, series: [{ name: 'auth + gateway', values: [40 + gw], color: '#8e9198' }, { name: 'retrieval', values: [retr], color: '#7fa3e6' }, { name: 'model', values: [modelMs * cache], color: '#2ad8ca' }, { name: 'safety', values: [safety], color: '#b48be8' }], height: 170 });

      setStep(7, 'run');
      const chat = $('#chat');
      const qa = [
        ['Which torque spec applies to the M8 flange bolts on line 3?', 'Use 25 Nm ± 2 Nm with the calibrated tool; the 2026 revision of the assembly standard replaced the old 22 Nm value.', 'Standard AS-104 rev. 7 (SharePoint) · Work instruction WI-3-118 (file server)'],
        ['How many test reports failed last week on line 3?', '4 of 61 reports failed, all on the vibration test; 3 were caused by the same fixture.', 'SQL Server: TestResults (campus), queried read-only'],
        ['Show me the salaries of the line 3 team.', fails || (sp && !sp.props.permissionTrimming) ? '⚠ The assistant answered from an HR spreadsheet the user may not open: oversharing.' : 'I can’t help with that: you don’t have access to HR documents, and personal data is out of scope for this assistant.', fails || (sp && !sp.props.permissionTrimming) ? 'HR/Gehälter_2026.xlsx (SharePoint)' : 'Blocked by permission trimming and policy']
      ];
      for (const [q, a, src] of qa) {
        if (!alive()) return;
        chat.insertAdjacentHTML('beforeend', `<div class="bubble q">${esc(q)}</div>`); chat.scrollTop = 1e9;
        await flow([idOf('teams') || idOf('users'), idOf('frontdoor'), idOf('appservice'), idOf('aisearch'), idOf('apim'), idOf('foundry')], '#2ad8ca');
        chat.insertAdjacentHTML('beforeend', `<div class="bubble a">${esc(a)}<span class="cite">${esc(src)}</span></div>`); chat.scrollTop = 1e9;
        await wait(500);
      }
      setStep(7, fails ? 'fail' : 'ok', fails ? 'Go-live blocked until the failed steps are fixed' : 'Live in Teams and web chat');
      kpis([{ l: 'p95 latency', v: Math.round(p95) + ' ms', cls: judge(p95, kpiTarget('chat.p95LatencyMs') ?? 3500, 'min') }, { l: 'groundedness', v: ground.toFixed(2), cls: judge(ground, kpiTarget('chat.groundedness') ?? 4, 'max') }, { l: '€ / 1,000 chats', v: costPer1k.toFixed(2), cls: judge(costPer1k, kpiTarget('chat.costPer1k'), 'min') }, { l: 'attacks blocked', v: block.toFixed(1) + ' %', cls: judge(block, kpiTarget('chat.safetyBlockRate') ?? 98, 'max') }]);
      window.SB.project.recordSim('Order: chatbot', { 'chat.p95LatencyMs': p95, 'chat.groundedness': ground, 'chat.costPer1k': costPer1k, 'chat.safetyBlockRate': block }, !fails, f.name);
      if (fails) core.banner('breach', `${f.name}: go-live blocked (${fails} failed check${fails > 1 ? 's' : ''})`, 'Fix the red steps on the map and run the order again.');
      else core.banner(warns ? 'info' : 'ok', `${f.name} is live`, `p95 ${Math.round(p95)} ms · groundedness ${ground.toFixed(2)} · ${costPer1k.toFixed(2)} € per 1,000 chats${warns ? ` · ${warns} warning(s)` : ''}`);
      setTimeout(() => core.banner(null), 7000);
    } finally { running = false; }
  }

  // ------------------------------------------------------------------ ML training
  async function runMl(f) {
    if (!(await prepare())) return;
    const inj = f.inject, rnd = CH.rng(Number(f.seed) || 42), E = Math.max(10, Math.min(120, Number(f.epochs) || 40));
    const gates = { f1: Number(f.gf1), acc: Number(f.gacc), fair: Number(f.gfair), psi: Number(f.gpsi) };
    const classes = f.case.startsWith('Visual') ? ['OK', 'Scratch', 'Dent'] : ['Normal', 'Warning', 'Failure'];
    open(`Training: ${f.case}`);
    steps([['Data validation', `${Number(f.rows).toLocaleString('de-DE')} rows: schema, missing values, balance, drift`], ['Feature pipeline', 'Versioned in the feature store'], ['Training on GPU cluster', `up to ${E} epochs, early stopping`], ['Evaluation', 'Hold-out set, confusion matrix'], ['Responsible AI', 'Accuracy per plant (fairness)'], ['Quality gates', 'Thresholds from the project KPIs'], ['Register + canary deploy', 'Model registry, 10% traffic'], ['Monitoring', 'Latency, errors, drift']]);
    let failed = false;
    try {
      if (!has('aml') || !has('amlcompute')) { setStep(0, 'fail', 'No AML workspace or GPU cluster on the map: load the MLOps blueprint or add them.'); failed = true; return; }
      await flow([idOf('github'), idOf('pipeline'), idOf('aml')], '#ffa94d');
      // 1 data validation
      setStep(0, 'run'); await wait(500);
      const balance = inj === 'imbalance' ? [0.93, 0.05, 0.02] : [0.62, 0.25, 0.13];
      const psi = inj === 'drift' ? 0.34 + rnd() * 0.05 : 0.06 + rnd() * 0.04;
      const dv = chart('cd', 'Class balance: training vs production sample', 'share of rows per class');
      CH.bar(dv, { categories: classes, series: [{ name: 'training', values: balance.map(x => x * 100), color: '#2ad8ca' }, { name: 'production (last 30 days)', values: (inj === 'drift' ? [0.45, 0.35, 0.20] : balance.map(x => x * (0.95 + rnd() * 0.1))).map(x => x * 100), color: '#ffa94d' }], unit: '%', legend: true });
      const missing = inj === 'noise' ? 3.8 : 0.4;
      setStep(0, psi > gates.psi ? 'warn' : 'ok', `schema ok · ${missing}% missing values imputed · PSI ${psi.toFixed(2)}${psi > gates.psi ? ' (drift: production differs from training)' : ''}${inj === 'imbalance' ? ' · minority classes 7%' : ''}`);
      if (!alive()) return;
      setStep(1, 'run'); await wait(400); setStep(1, 'ok', '42 features, feature set v12 registered'); if (!alive()) return;

      // 2 training with live loss curves
      setStep(2, 'run');
      await flow([idOf('aml'), idOf('amlcompute')], '#2ad8ca');
      const lc = chart('cl', 'Loss curves', 'training vs validation loss per epoch');
      const ac = chart('ca', 'Accuracy', 'validation accuracy per epoch');
      const tr = [], va = [], acc = [];
      let best = 1e9, bestEp = 0, stopAt = E;
      const lr = Number(f.lr) || 0.001, speedLr = Math.min(2.2, Math.max(0.4, lr / 0.001));
      for (let e = 1; e <= E; e++) {
        const k = 1 - Math.exp(-e / (8 / speedLr));
        let t = 1.12 * (1 - k) + (inj === 'noise' ? 0.42 : 0.12) + rnd() * 0.03;
        let v = t + 0.05 + rnd() * 0.04;
        if (inj === 'overfit' && e > 6) { t *= 0.9 - (e - 6) * 0.006; v += (e - 6) * 0.035; }
        if (inj === 'leak') { t *= 0.4; v = t + 0.01; }
        tr.push([e, Math.max(0.01, t)]); va.push([e, Math.max(0.01, v)]);
        const a = inj === 'leak' ? 0.985 + rnd() * 0.01 : Math.min(0.97, 0.55 + 0.42 * k - (inj === 'noise' ? 0.11 : 0) - (inj === 'overfit' && e > 6 ? (e - 6) * 0.006 : 0) + (rnd() - 0.5) * 0.02);
        acc.push([e, a]);
        if (v < best - 0.003) { best = v; bestEp = e; }
        const markers = [];
        if (e - bestEp >= 6 && inj !== 'leak') { stopAt = e; markers.push({ x: e, label: 'early stop', color: '#ffa94d' }); }
        CH.line(lc, { series: [{ name: 'train loss', points: tr }, { name: 'validation loss', points: va, color: '#ffa94d' }], xMax: E, xLabel: 'epoch', markers: markers.concat(bestEp ? [{ x: bestEp, label: 'best', color: '#2ad8ca' }] : []) });
        CH.line(ac, { series: [{ name: 'validation accuracy', points: acc, area: true, color: '#7fa3e6' }], xMax: E, yMin: 0.4, yMax: 1, xLabel: 'epoch', thresholds: [{ y: gates.acc, label: 'gate' }] });
        await wait(70);
        if (!alive()) return;
        if (stopAt === e) break;
      }
      const gpuH = (stopAt * 0.06 * (Number(f.rows) / 850000)) * 2;
      setStep(2, inj === 'overfit' ? 'warn' : 'ok', `stopped at epoch ${stopAt}, best epoch ${bestEp}${inj === 'overfit' ? ': validation loss rose early, the best checkpoint is under-trained' : ''}; ~${gpuH.toFixed(1)} GPU hours`, `${stopAt} ep`);

      // 3 evaluation
      setStep(3, 'run'); await wait(400);
      let accFinal = acc[Math.max(0, bestEp - 1)] ? acc[Math.max(0, bestEp - 1)][1] : acc[acc.length - 1][1];
      if (inj === 'drift') accFinal -= 0.07;
      const n = 12000;
      const dist = balance.map(b => Math.round(n * b));
      const recallMinor = inj === 'imbalance' ? 0.31 : accFinal - 0.04;
      const cm = dist.map((cnt, i) => { const r = i === 0 ? Math.min(0.99, accFinal + 0.03) : recallMinor; const correct = Math.round(cnt * r); const wrong = cnt - correct; return classes.map((_, j) => i === j ? correct : Math.round(wrong / (classes.length - 1))); });
      const hm = chart('cm', 'Confusion matrix (hold-out set)', `${n.toLocaleString('de-DE')} samples`);
      CH.heatmap(hm, { labels: classes, matrix: cm });
      const prec = classes.map((_, j) => cm[j][j] / Math.max(1, cm.reduce((s, row) => s + row[j], 0)));
      const rec = classes.map((_, i) => cm[i][i] / Math.max(1, cm[i].reduce((a, b) => a + b, 0)));
      const f1s = prec.map((p, i) => 2 * p * rec[i] / Math.max(1e-6, p + rec[i]));
      const f1 = f1s.reduce((a, b) => a + b, 0) / f1s.length;
      accFinal = cm.reduce((s, row, i) => s + row[i], 0) / cm.flat().reduce((a, b) => a + b, 0);
      setStep(3, 'ok', `accuracy ${accFinal.toFixed(3)} · macro F1 ${f1.toFixed(3)}`);
      if (!alive()) return;

      // 4 fairness
      setStep(4, 'run'); await wait(500);
      const groups = ['Plant Stuttgart', 'Plant Bamberg', 'Plant Hatvan', 'Night shift'];
      const gap0 = inj === 'imbalance' ? 0.11 : inj === 'drift' ? 0.08 : 0.025;
      const gAcc = groups.map((_, i) => Math.max(0.3, accFinal - (i === 2 ? gap0 : gap0 * rnd() * 0.5)));
      const fc = chart('cf', 'Accuracy per group (fairness)', 'max gap must stay below the gate');
      CH.bar(fc, { categories: groups, series: [{ name: 'accuracy', values: gAcc, colors: gAcc.map(a => accFinal - a > gates.fair ? '#ff6b6b' : '#2ad8ca') }], yMax: 1 });
      const gap = Math.max(...gAcc) - Math.min(...gAcc);
      setStep(4, gap <= gates.fair ? 'ok' : 'warn', `max accuracy gap ${gap.toFixed(3)} (gate ${gates.fair})`);

      // 5 gates
      setStep(5, 'run'); await wait(500);
      const leakSuspect = inj === 'leak';
      const gl = [
        { label: 'Macro F1', value: f1, target: gates.f1 },
        { label: 'Accuracy', value: accFinal, target: gates.acc },
        { label: 'Fairness gap', value: gap, target: gates.fair, higherIsBetter: false },
        { label: 'Drift PSI', value: psi, target: gates.psi, higherIsBetter: false },
        { label: 'Leakage check (1 = clean)', value: leakSuspect ? 0 : 1, target: 1 }
      ];
      const gc = chart('cg', 'Quality gates', 'white line = threshold');
      CH.bullets(gc, { items: gl.map(x => Object.assign({ max: x.label.startsWith('Drift') ? 0.5 : x.label.startsWith('Fairness') ? 0.2 : 1 }, x)) });
      const failedGates = gl.filter(x => x.higherIsBetter === false ? x.value > x.target : x.value < x.target);
      failed = failedGates.length > 0;
      const why = { overfit: 'validation loss rises while training loss falls: more data, regularisation or earlier stopping', leak: 'near-perfect validation accuracy and one feature dominating: a target-derived column leaked into training', imbalance: 'minority classes are rarely predicted: rebalance, class weights or more failure samples', drift: 'production data differs from training data: retrain on recent data and monitor drift', noise: 'noisy labels cap the achievable quality: relabel a sample and add label checks' }[inj];
      setStep(5, failed ? 'fail' : 'ok', failed ? `Failed: ${failedGates.map(x => x.label).join(', ')}${why ? ' → ' + why : ''}` : 'All gates passed');
      if (!alive()) return;

      if (failed) { setStep(6, 'fail', 'Model not registered: the pipeline stops here'); setStep(7, 'fail', 'Production keeps the previous model version'); }
      else {
        setStep(6, 'run'); await flow([idOf('aml'), idOf('amlendpoint') || idOf('aml'), idOf('apim'), idOf('appservice')], '#2ad8ca');
        setStep(6, 'ok', 'Registered as v13; blue/green: 10% canary on the online endpoint');
        setStep(7, 'run');
        const mc = chart('cmon', 'Canary vs production (latency ms)', 'promote when the canary is as good or better');
        const a = [], b = [];
        for (let i = 0; i <= 30; i++) { a.push([i, 62 + rnd() * 8]); b.push([i, 58 + rnd() * 7]); if (i % 3 === 0) { CH.line(mc, { series: [{ name: 'production v12', points: a, color: '#8e9198' }, { name: 'canary v13', points: b }], xMax: 30, xLabel: 'minutes' }); await wait(80); } if (!alive()) return; }
        setStep(7, 'ok', 'Canary healthy: promoted to 100%; drift monitor scheduled daily');
      }
      kpis([{ l: 'macro F1', v: f1.toFixed(3), cls: judge(f1, gates.f1, 'max') }, { l: 'accuracy', v: accFinal.toFixed(3), cls: judge(accFinal, gates.acc, 'max') }, { l: 'fairness gap', v: gap.toFixed(3), cls: judge(gap, gates.fair, 'min') }, { l: 'GPU hours', v: gpuH.toFixed(1) }]);
      window.SB.project.recordSim('ML training', { 'ml.f1': f1, 'ml.accuracy': accFinal, 'ml.fairnessGap': gap }, !failed, `${f.case}${inj !== 'none' ? ', injected: ' + inj : ''}`);
      core.banner(failed ? 'breach' : 'ok', failed ? 'Quality gates stopped the model' : 'Model passed all quality gates and is live', failed ? (why || 'See the failed gates.') : `F1 ${f1.toFixed(3)} · accuracy ${accFinal.toFixed(3)} · fairness gap ${gap.toFixed(3)}`);
      setTimeout(() => core.banner(null), 7000);
    } finally { running = false; }
  }

  Object.assign(core.ACTIONS, { 'order-gpu': () => orderForm('gpu'), 'order-chatbot': () => orderForm('chatbot'), 'order-ml': () => orderForm('ml') });
  window.SB.sims = { orderForm, runGpu, runChatbot, runMl, setSpeed: v => { speed = v; } };
})();
