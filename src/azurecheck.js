// Azure connection check: can this PC reach your Azure subscription, and is the subscription ready
// for BreachLab's deployments? All checks are read-only Azure CLI queries; anything that changes the
// subscription (registering resource providers) asks first. Each step explains what it checks and
// shows the exact command, so the check doubles as a short lesson.
'use strict';

(function () {
  const SB = window.SB, core = SB.core;
  const { $, $$, esc, toast } = core;
  const C = window.Catalog;
  const LS = 'sbsim.azcheck';

  const REGION_NAMES = {
    swedencentral: 'Sweden Central', germanywestcentral: 'Germany West Central (Frankfurt)', germanynorth: 'Germany North (Berlin)',
    francecentral: 'France Central (Paris)', westeurope: 'West Europe (Netherlands)', northeurope: 'North Europe (Ireland)',
    italynorth: 'Italy North (Milan)', polandcentral: 'Poland Central (Warsaw)', spaincentral: 'Spain Central (Madrid)',
    switzerlandnorth: 'Switzerland North (Zurich), outside the EU', norwayeast: 'Norway East (Oslo), outside the EU'
  };
  const OUTSIDE_EU = ['switzerlandnorth', 'norwayeast'];
  const PROVIDERS = [
    ['Microsoft.CognitiveServices', 'Foundry models (Azure OpenAI), Document Intelligence', true],
    ['Microsoft.Search', 'Azure AI Search (RAG index)', true],
    ['Microsoft.Web', 'App Service (chat app, bot backend)', true],
    ['Microsoft.Storage', 'Storage accounts (documents, data)', true],
    ['Microsoft.KeyVault', 'Key Vault', true],
    ['Microsoft.Network', 'VNets, private endpoints, firewall, DNS', true],
    ['Microsoft.ManagedIdentity', 'Managed identities (keyless access)', true],
    ['Microsoft.OperationalInsights', 'Log Analytics', true],
    ['Microsoft.Insights', 'Monitoring and diagnostic settings', true],
    ['Microsoft.DocumentDB', 'Cosmos DB (chat history)', true],
    ['Microsoft.MachineLearningServices', 'Azure Machine Learning (training, endpoints)', false],
    ['Microsoft.ContainerRegistry', 'Container registry (ML environments)', false],
    ['Microsoft.ApiManagement', 'API Management (AI gateway)', false]
  ];
  const DEPLOY_TYPES = { Standard: 'Regional', DataZoneStandard: 'Data Zone', GlobalStandard: 'Global', ProvisionedManaged: 'Provisioned', DataZoneProvisionedManaged: 'Data Zone provisioned', GlobalProvisionedManaged: 'Global provisioned', GlobalBatch: 'Global batch', DataZoneBatch: 'Data Zone batch' };

  const STEPS = [
    { id: 'cli', title: 'Azure CLI installed', cmd: () => 'az version',
      learn: 'The Azure CLI (<code>az</code>) is Microsoft\'s command-line tool for Azure. BreachLab uses it for everything in Azure, so it works with your own sign-in and stores no extra secrets.' },
    { id: 'login', title: 'Signed in', cmd: () => 'az account show   ·   az login',
      learn: 'Signing in connects the CLI to your Microsoft account (Entra ID). The sign-in happens in your browser; the token stays in the CLI\'s own cache on this PC. BreachLab never sees your password.' },
    { id: 'sub', title: 'Subscription', cmd: () => 'az account list --all',
      learn: 'A <b>subscription</b> is the billing and access boundary in Azure: every resource lives in exactly one subscription and its costs go to that subscription\'s invoice. Inside it, <b>resource groups</b> hold the resources of one solution, so they can be deployed and deleted together.' },
    { id: 'roles', title: 'Your permissions', cmd: c => `az role assignment list --assignee <you> --scope /subscriptions/${c.sub || '<id>'} --include-inherited --include-groups`,
      learn: 'Azure RBAC decides what you may do. To deploy the templates you need <b>Contributor</b> (create resources) and the right to <b>assign roles</b>, because the templates give managed identities access to Storage, Search and the models instead of keys (ADR-003). <b>Owner</b> covers both.' },
    { id: 'providers', title: 'Resource providers', cmd: c => `az provider list --subscription ${c.sub || '<id>'}`,
      learn: 'Each family of Azure services is a <b>resource provider</b>, for example <code>Microsoft.CognitiveServices</code> for the models. In a new subscription many are not registered yet, and a deployment then fails with <i>MissingSubscriptionRegistration</i>. Registering is free and only allows the subscription to use the service.' },
    { id: 'region', title: 'Region and resource group', cmd: c => `az group show --name ${c.rg || '<group>'} --subscription ${c.sub || '<id>'}`,
      learn: 'The <b>region</b> is the datacenter location. For personal data choose an EU region (GDPR). The deployment puts all resources into the region of the <b>resource group</b>, so an existing group decides the region.' },
    { id: 'aiquota', title: 'Model quota (Foundry / Azure OpenAI)', cmd: c => `az cognitiveservices usage list --location ${c.location || '<region>'} --subscription ${c.sub || '<id>'}`,
      learn: 'Models need <b>quota</b> per region, model and deployment type, counted in capacity units (1 unit = 1,000 tokens per minute for standard deployments). <b>Regional</b> processes data in the region, <b>Data Zone</b> within the EU data zone, <b>Global</b> anywhere in Azure (not EU-only). BreachLab prefers Regional or Data Zone (ADR-004).' },
    { id: 'gpu', title: 'GPU quota (ML training)', cmd: c => `az vm list-usage --location ${c.location || '<region>'} --subscription ${c.sub || '<id>'}`,
      learn: 'GPU virtual machines have their own quota per VM family and region; new subscriptions often start with 0. Only needed for ML training on GPUs, not for the chat demo. Azure Machine Learning compute clusters additionally show their quota in Azure ML studio → Quota.' },
    { id: 'agent', title: 'Agent on Azure OpenAI (optional)', cmd: c => `az cognitiveservices account list --subscription ${c.sub || '<id>'}`, optional: true,
      learn: 'Instead of Anthropic or OpenAI, the agent can use a model deployment in your own subscription. With <b>Entra ID</b> it uses your az sign-in and no key is stored. For that you need the data role <b>Cognitive Services OpenAI User</b> on the account: Owner and Contributor manage the account but do not allow calling the model.' }
  ];

  let ctx = null, sel = 'cli', running = false;
  const R = id => ctx.res[id] || (ctx.res[id] = { status: 'idle', summary: 'not checked yet', html: '' });
  // every update bumps the result's version, so the detail pane re-renders only when its step changed
  const set = (id, o) => { const r = R(id); Object.assign(r, o); r.ver = (r.ver || 0) + 1; draw(); };
  const azx = a => window.SB.host.azx(a);
  const dot = st => `<span class="azc-dot ${st}"></span>`;

  // --------------------------------------------------------------- the checks
  async function chkCli() {
    const r = await azx({ step: 'version' });
    if (r.ok) return set('cli', { status: 'ok', summary: 'Azure CLI ' + (r.version || ''), html: `<p>Version <b>${esc(r.version || '?')}</b> found.</p>` });
    set('cli', { status: 'fail', summary: r.missing ? 'not installed' : 'not working',
      html: `<p>${r.missing ? 'The Azure CLI was not found on this PC.' : 'The Azure CLI did not answer: ' + esc(r.error || '')}</p>
        <ol><li>Install it from Microsoft (MSI for Windows).</li><li>Close and start BreachLab again, so it finds <code>az</code>.</li><li>Run this check again.</li></ol>
        <div class="row"><button data-x="install" class="primary">Open the Azure CLI download page</button></div>` });
    return false;
  }
  async function chkLogin() {
    const r = await azx({ step: 'account' });
    if (r.ok) {
      ctx.user = r.user; ctx.tenant = r.tenantId;
      set('login', { status: 'ok', summary: r.user || 'signed in', html: `<table class="t"><tr><td>User</td><td><b>${esc(r.user || '')}</b> (${esc(r.userType || '')})</td></tr><tr><td>Tenant</td><td>${esc(r.tenantName ? r.tenantName + ' · ' : '')}${esc(r.tenantId || '')}</td></tr><tr><td>CLI default subscription</td><td>${esc(r.subscriptionName || '')}</td></tr></table>
        <div class="row"><button data-x="login">Sign in with another account…</button></div>` });
      return true;
    }
    set('login', { status: 'fail', summary: 'not signed in', html: `<p>${r.signedOut ? 'The Azure CLI is installed but not signed in.' : esc(r.error || '')}</p><p>Press <b>Sign in</b>: your browser opens the Microsoft sign-in. Come back here afterwards.</p><div class="row"><button data-x="login" class="primary">Sign in…</button></div>` });
    return false;
  }
  async function chkSub() {
    const r = await azx({ step: 'subscriptions' });
    if (!r.ok) { set('sub', { status: 'fail', summary: 'could not list', html: `<p>${esc(r.error)}</p>` }); return false; }
    ctx.subs = r.list || [];
    if (!ctx.subs.length) { set('sub', { status: 'fail', summary: 'none found', html: '<p>Your account has no subscription. Create one in the Azure portal (for example pay-as-you-go), then run the check again.</p><div class="row"><button data-x="portal-subs">Open subscriptions in the portal</button></div>' }); return false; }
    const pick = ctx.subs.find(s => s.id === ctx.sub) || ctx.subs.find(s => s.id === ctx.settings.azSubscription) || ctx.subs.find(s => s.isDefault) || ctx.subs[0];
    ctx.sub = pick.id;
    if (ctx.settings.azSubscription !== pick.id) { await window.host.setSettings({ azSubscription: pick.id }); ctx.settings.azSubscription = pick.id; }
    const st = pick.state === 'Enabled' ? 'ok' : 'warn';
    set('sub', { status: st, summary: pick.name + (pick.state === 'Enabled' ? '' : ' · ' + pick.state),
      html: `<div class="field"><label>Subscription for BreachLab (${ctx.subs.length} available)</label><select id="azc-sub">${ctx.subs.map(s => `<option value="${esc(s.id)}" ${s.id === pick.id ? 'selected' : ''}>${esc(s.name)} · ${esc(s.state)}${s.isDefault ? ' · CLI default' : ''}</option>`).join('')}</select></div>
        <table class="t"><tr><td>ID</td><td><code>${esc(pick.id)}</code></td></tr><tr><td>State</td><td>${esc(pick.state)}</td></tr><tr><td>Tenant</td><td><code>${esc(pick.tenantId)}</code></td></tr></table>
        ${pick.state === 'Enabled' ? '' : '<p class="azc-warn">This subscription is not enabled (for example a spending limit was reached or a payment is open). Deployments will fail until it is enabled again.</p>'}
        <p class="muted">Saved in Settings → Azure. The CLI's own default subscription is not changed.</p>
        <div class="row"><button data-x="portal-cost">Cost Management in the portal</button></div>` });
    return true;
  }
  async function chkRoles() {
    const r = await azx({ step: 'roles', sub: ctx.sub });
    if (!r.ok) { set('roles', { status: 'warn', summary: 'could not read', html: `<p>${esc(r.error)}</p><p>You can still try a deployment; it will say if a permission is missing.</p>` }); return; }
    const names = [...new Set((r.roles || []).map(x => x.role))];
    const has = n => names.includes(n);
    const assign = has('Owner') || has('User Access Administrator') || has('Role Based Access Control Administrator');
    const create = has('Owner') || has('Contributor');
    const st = create && assign ? 'ok' : create ? 'warn' : 'fail';
    set('roles', { status: st, summary: names.length ? names.join(', ') : 'no roles on this subscription',
      html: `<table class="t"><tr><th>Role</th><th>Scope</th></tr>${(r.roles || []).map(x => `<tr><td>${esc(x.role)}</td><td><code>${esc(x.scope)}</code></td></tr>`).join('') || '<tr><td colspan="2" class="muted">No role assignments on this subscription or above.</td></tr>'}</table>
        <p>${st === 'ok' ? 'You can create resources and assign roles: everything the templates need.' : st === 'warn' ? 'You can create resources, but <b>not assign roles</b>. Deployments that give managed identities access (keyless) will fail at the role assignments. Ask the subscription owner for <b>User Access Administrator</b> or <b>Owner</b>.' : 'You cannot create resources in this subscription. Ask its owner for <b>Contributor</b> and <b>User Access Administrator</b>, or <b>Owner</b>.'}</p>` });
  }
  async function chkProviders() {
    const r = await azx({ step: 'providers', sub: ctx.sub });
    if (!r.ok) { set('providers', { status: 'fail', summary: 'could not read', html: `<p>${esc(r.error)}</p>` }); return; }
    const state = Object.fromEntries((r.list || []).map(x => [x.ns.toLowerCase(), x.state]));
    const rows = PROVIDERS.map(([ns, use, core]) => ({ ns, use, core, state: state[ns.toLowerCase()] || 'NotRegistered' }));
    const missingCore = rows.filter(x => x.core && x.state !== 'Registered');
    const missing = rows.filter(x => x.state === 'NotRegistered' || x.state === 'Unregistered');
    const pending = rows.filter(x => x.state === 'Registering');
    ctx.missingProviders = missing.map(x => x.ns);
    const st = missingCore.some(x => x.state !== 'Registering') ? 'fail' : (missingCore.length || pending.length || missing.length) ? 'warn' : 'ok';
    set('providers', { status: st, summary: missing.length ? `${missing.length} not registered` : pending.length ? `${pending.length} registering` : 'all registered',
      html: `<table class="t"><tr><th>Provider</th><th>Used for</th><th>State</th></tr>${rows.map(x => `<tr><td><code>${esc(x.ns)}</code>${x.core ? '' : ' <span class="muted">(optional)</span>'}</td><td>${esc(x.use)}</td><td>${dot(x.state === 'Registered' ? 'ok' : x.state === 'Registering' ? 'warn' : x.core ? 'fail' : 'warn')} ${esc(x.state)}</td></tr>`).join('')}</table>
        ${missing.length ? `<div class="row"><button data-x="register" class="primary">Register ${missing.length} missing…</button></div><p class="muted">You confirm in a dialog first. Registration runs in Azure for a few minutes; run the check again afterwards.</p>` : pending.length ? '<p class="muted">Registration is running in Azure. Run the check again in a few minutes.</p>' : ''}` });
  }
  async function chkRegion() {
    const loc = ctx.location, rg = ctx.rg;
    let gl = '', st = OUTSIDE_EU.includes(loc) || !C.EU_REGIONS.includes(loc) ? 'warn' : 'ok';
    const r = await azx({ step: 'group', sub: ctx.sub, rg });
    if (!r.ok) { gl = `<p class="azc-warn">${esc(r.error)}</p>`; st = 'warn'; }
    else if (r.exists && r.location !== loc) { gl = `<p class="azc-warn">The resource group <b>${esc(rg)}</b> already exists in <b>${esc(r.location)}</b>. The deployment would put everything there, and creating it again in ${esc(loc)} fails. Choose a new group name or region ${esc(r.location)}.</p>`; st = 'warn'; }
    else gl = `<p>${r.exists ? `The resource group <b>${esc(rg)}</b> exists in ${esc(r.location)}.` : `The resource group <b>${esc(rg)}</b> does not exist yet; the deployment creates it.`}</p>`;
    const opts = C.EU_REGIONS.map(x => `<option value="${x}" ${x === loc ? 'selected' : ''}>${esc(REGION_NAMES[x] || x)}</option>`).join('') + (C.EU_REGIONS.includes(loc) ? '' : `<option value="${esc(loc)}" selected>${esc(loc)} (outside Europe)</option>`);
    set('region', { status: st, summary: `${REGION_NAMES[loc] || loc} · ${rg}`,
      html: `<div class="grid2"><div class="field"><label>Region</label><select id="azc-loc">${opts}</select></div><div class="field"><label>Resource group</label><input id="azc-rg" type="text" value="${esc(rg)}"></div></div>
        ${OUTSIDE_EU.includes(loc) ? '<p class="azc-warn">This region is in Europe but outside the EU. For GDPR-sensitive data prefer an EU region.</p>' : ''}${gl}<p class="muted">Saved in Settings → Azure and used by Deploy → Run with Azure CLI.</p>` });
  }
  function quotaRows(list) {
    return (list || []).filter(x => /^OpenAI\./i.test(x.name) && x.limit > 0).map(x => {
      const p = x.name.split('.'); const type = p[1] || ''; const model = p.slice(2).join('.') || x.name;
      return { model, type, typeName: DEPLOY_TYPES[type] || type, used: x.used, limit: x.limit, free: Math.max(0, x.limit - x.used), embed: /embedding/i.test(model), eu: !/^Global/.test(type) };
    }).sort((a, b) => (a.embed - b.embed) || a.model.localeCompare(b.model) || a.typeName.localeCompare(b.typeName));
  }
  function quotaVerdict(rows) {
    const chatEu = rows.some(r => !r.embed && r.eu && r.free > 0), chatAny = rows.some(r => !r.embed && r.free > 0);
    const embAny = rows.some(r => r.embed && r.free > 0);
    return { st: chatEu && embAny ? 'ok' : chatAny ? 'warn' : 'fail', chatEu, chatAny, embAny };
  }
  async function chkAiQuota() {
    const r = await azx({ step: 'aiquota', sub: ctx.sub, location: ctx.location });
    if (!r.ok) { set('aiquota', { status: 'warn', summary: 'could not read', html: `<p>${esc(r.error)}</p><p class="muted">If <code>Microsoft.CognitiveServices</code> is not registered yet, register it first (Resource providers).</p>` }); return; }
    const rows = quotaRows(r.list), v = quotaVerdict(rows);
    set('aiquota', { status: v.st, summary: v.st === 'ok' ? 'chat and embedding models available' : v.chatAny ? (v.chatEu ? 'no embedding quota' : 'only Global deployments') : 'no model quota here',
      html: `${rows.length ? `<table class="t"><tr><th>Model</th><th>Deployment type</th><th>Free</th><th>Limit</th></tr>${rows.map(x => `<tr><td>${esc(x.model)}${x.embed ? ' <span class="muted">(embedding)</span>' : ''}</td><td>${esc(x.typeName)}${x.eu ? '' : ' <span class="muted">(not EU-only)</span>'}</td><td>${dot(x.free > 0 ? (x.eu ? 'ok' : 'warn') : 'fail')} ${x.free}</td><td>${x.limit}</td></tr>`).join('')}</table>` : '<p>No model quota in this region.</p>'}
        <p>${v.st === 'ok' ? 'You can deploy a chat model and an embedding model with EU processing here.' : !v.chatAny ? 'Try another EU region (Compare EU regions) or request quota in the Foundry portal.' : !v.chatEu ? 'Only Global deployments have quota here: data may be processed outside the EU. Compare EU regions for Regional or Data Zone quota.' : 'A chat model is available, but no embedding model for the RAG index. Compare EU regions or request quota.'}</p>
        <div class="row"><button data-x="compare">Compare EU regions</button><button data-x="portal-quota">Quota in the Foundry portal</button></div><div id="azc-compare"></div>` });
  }
  async function compareRegions() {
    const box = $('#azc-compare'); if (!box) return;
    const rows = C.EU_REGIONS.map(x => ({ loc: x, st: 'run', text: 'checking…' }));
    const paint = () => { if ($('#azc-compare')) $('#azc-compare').innerHTML = `<table class="t" style="margin-top:10px"><tr><th>Region</th><th>Chat (EU processing)</th><th>Embedding</th><th></th></tr>${rows.map(x => `<tr><td>${esc(REGION_NAMES[x.loc] || x.loc)}</td><td>${x.chat == null ? '<span class="muted">' + esc(x.text) + '</span>' : dot(x.chat ? 'ok' : 'fail') + ' ' + esc(x.chatText)}</td><td>${x.emb == null ? '' : dot(x.emb ? 'ok' : 'fail') + ' ' + esc(x.embText)}</td><td>${x.loc === ctx.location ? '<span class="status pass">chosen</span>' : x.chat ? `<button class="linkbtn" data-useloc="${x.loc}">use</button>` : ''}</td></tr>`).join('')}</table>`; };
    paint();
    for (const x of rows) {
      const r = await azx({ step: 'aiquota', sub: ctx.sub, location: x.loc });
      if (!r.ok) { x.text = 'not available'; paint(); continue; }
      const q = quotaRows(r.list);
      const chat = q.filter(m => !m.embed && m.eu && m.free > 0), emb = q.filter(m => m.embed && m.free > 0);
      x.chat = chat.length > 0; x.emb = emb.length > 0;
      x.chatText = chat.length ? [...new Set(chat.map(m => m.model))].slice(0, 4).join(', ') : 'none';
      x.embText = emb.length ? [...new Set(emb.map(m => m.model))].slice(0, 2).join(', ') : 'none';
      paint();
    }
  }
  async function chkGpu() {
    const r = await azx({ step: 'vmquota', sub: ctx.sub, location: ctx.location });
    if (!r.ok) { set('gpu', { status: 'warn', summary: 'could not read', html: `<p>${esc(r.error)}</p>` }); return; }
    const gpu = (r.list || []).filter(x => /Standard\s*N[CDV]/i.test(x.label || '') || /^standardN[CDV]/i.test(x.name || ''));
    const total = (r.list || []).find(x => x.name === 'cores');
    const usable = gpu.filter(x => x.limit - x.used >= 4);
    set('gpu', { status: usable.length ? 'ok' : 'warn', summary: usable.length ? `${usable.length} GPU families with quota` : 'no GPU quota (not needed for the chat demo)',
      html: `${total ? `<p>Total regional vCPUs: ${total.used} used of ${total.limit}.</p>` : ''}<table class="t"><tr><th>GPU VM family</th><th>vCPUs free</th><th>Limit</th></tr>${gpu.sort((a, b) => b.limit - a.limit).map(x => `<tr><td>${esc((x.label || x.name).replace(/ vCPUs$/, ''))}</td><td>${dot(x.limit - x.used >= 4 ? 'ok' : 'fail')} ${x.limit - x.used}</td><td>${x.limit}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No GPU families listed for this region.</td></tr>'}</table>
        <p>${usable.length ? 'GPU training can run in this region (the smallest GPU VMs need 4 vCPUs).' : 'GPU training is not possible here yet. Request a quota increase for a GPU family (for example NCasT4_v3) in the portal; approval can take a while. The chat demo does not need it.'}</p>
        <div class="row"><button data-x="portal-vmquota">Request quota in the portal</button></div>` });
  }
  async function chkAgent() {
    const r = await azx({ step: 'aiaccounts', sub: ctx.sub });
    if (!r.ok) { set('agent', { status: 'info', summary: 'could not list accounts', html: `<p>${esc(r.error)}</p>` }); return; }
    ctx.accounts = r.list || [];
    const s = ctx.settings, inUse = s.provider === 'azure' && ctx.accounts.find(a => a.endpoint && s.azureEndpoint && a.endpoint.replace(/\/+$/, '') === s.azureEndpoint.replace(/\/+$/, ''));
    if (!ctx.accounts.length) { set('agent', { status: 'info', summary: 'no Azure OpenAI account yet', html: `<p>There is no Azure OpenAI or AI Services account in this subscription yet. That is fine: a deployment from BreachLab creates one. Until then the agent keeps using ${esc(providerName(s.provider))}.</p>` }); return; }
    const acc = inUse || ctx.accounts[0];
    set('agent', { status: inUse ? 'ok' : 'info', summary: inUse ? `agent uses ${inUse.name} (${s.azureAuth === 'entra' ? 'Entra ID' : 'key'})` : `${ctx.accounts.length} account${ctx.accounts.length > 1 ? 's' : ''} found · agent uses ${providerName(s.provider)}`,
      html: `<div class="grid2"><div class="field"><label>Account</label><select id="azc-acc">${ctx.accounts.map((a, i) => `<option value="${i}" ${a === acc ? 'selected' : ''}>${esc(a.name)} · ${esc(a.location)} · ${esc(a.kind)}</option>`).join('')}</select></div>
        <div class="field"><label>Model deployment</label><select id="azc-dep"><option value="">loading…</option></select></div></div>
        <div class="field"><label>Sign-in for the agent</label><select id="azc-auth"><option value="entra">Entra ID with your az sign-in (recommended, no key stored)</option><option value="key">API key (read once with the CLI, stored encrypted)</option></select></div>
        <p class="muted" id="azc-accinfo"></p>
        <div class="row"><button data-x="use-agent" class="primary">Use for the agent</button><button data-x="test-agent">Test the agent connection</button></div><div id="azc-agentmsg"></div>` });
  }
  const providerName = p => ({ anthropic: 'Anthropic', openai: 'OpenAI', azure: 'Azure OpenAI' })[p || 'anthropic'] || p;
  async function loadDeployments() {
    const a = ctx.accounts[Number(($('#azc-acc') || {}).value || 0)]; if (!a) return;
    const info = $('#azc-accinfo'); if (info) info.innerHTML = `Endpoint <code>${esc(a.endpoint || '')}</code> · resource group ${esc(a.resourceGroup)}${a.keyless ? ' · keys are disabled on this account: use Entra ID' : ''}`;
    if (a.keyless && $('#azc-auth')) { $('#azc-auth').value = 'entra'; $('#azc-auth').querySelector('[value="key"]').disabled = true; }
    const r = await azx({ step: 'deployments', sub: ctx.sub, rg: a.resourceGroup, account: a.name });
    const sel2 = $('#azc-dep'); if (!sel2) return;
    const chat = (r.list || []).filter(d => !/embedding/i.test(d.model || ''));
    sel2.innerHTML = r.ok ? (chat.length ? chat.map(d => `<option value="${esc(d.name)}" ${d.name === ctx.settings.azureDeployment ? 'selected' : ''}>${esc(d.name)} · ${esc(d.model || '')} ${esc(d.version || '')} · ${esc(DEPLOY_TYPES[d.sku] || d.sku || '')}</option>`).join('') : '<option value="">no chat model deployed in this account</option>') : `<option value="">${esc(r.error || 'error')}</option>`;
  }

  // --------------------------------------------------------------- actions
  async function act(x, el) {
    const ext = u => window.host.openExternal(u);
    if (x === 'install') return ext('https://aka.ms/installazurecliwindows');
    if (x === 'portal-subs') return ext('https://portal.azure.com/#view/Microsoft_Azure_Billing/SubscriptionsBladeV2');
    if (x === 'portal-cost') return ext('https://portal.azure.com/#view/Microsoft_Azure_CostManagement/Menu/~/overview');
    if (x === 'portal-quota') return ext('https://ai.azure.com/');
    if (x === 'portal-vmquota') return ext('https://portal.azure.com/#view/Microsoft_Azure_Capacity/QuotaMenuBlade/~/myQuotas');
    if (x === 'login') {
      el.disabled = true; el.textContent = 'Waiting for the browser sign-in…';
      set('login', { status: 'run', summary: 'signing in in your browser…' });
      const r = await azx({ step: 'login' });
      if (!r.ok) { toast('Sign-in did not complete: ' + (r.error || ''), 'err'); await chkLogin(); return; }
      ctx.sub = null; return runAll();
    }
    if (x === 'register') {
      el.disabled = true;
      const r = await azx({ step: 'register', sub: ctx.sub, namespaces: ctx.missingProviders || [] });
      if (r.cancelled) { el.disabled = false; return; }
      toast(r.ok ? 'Registration started. It takes a few minutes in Azure.' : 'Some registrations failed: ' + (r.results || []).filter(y => !y.ok).map(y => y.ns + ': ' + y.error).join('; '), r.ok ? 'good' : 'err');
      return runOne('providers');
    }
    if (x === 'compare') { el.disabled = true; await compareRegions(); el.disabled = false; return; }
    if (x === 'use-agent' || x === 'test-agent') {
      const a = ctx.accounts[Number($('#azc-acc').value || 0)], dep = $('#azc-dep').value, auth = $('#azc-auth').value;
      const msg = (t, k) => { const m = $('#azc-agentmsg'); if (m) m.innerHTML = `<p class="${k === 'err' ? 'azc-warn' : ''}">${t}</p>`; };
      if (x === 'use-agent') {
        if (!a || !dep) return msg('Choose an account with a chat model deployment first.', 'err');
        await window.host.setSettings({ provider: 'azure', azureEndpoint: a.endpoint, azureDeployment: dep, azureAuth: auth });
        if (auth === 'key') {
          const r = await azx({ step: 'fetchkey', sub: ctx.sub, rg: a.resourceGroup, account: a.name });
          if (!r.ok) return msg('Could not read the key: ' + esc(r.error), 'err');
        }
        ctx.settings = await window.host.getSettings();
        window.SB.bus.emit('settings:changed');
        msg(`The agent now uses <b>${esc(dep)}</b> in <b>${esc(a.name)}</b> with ${auth === 'entra' ? 'your Entra ID sign-in' : 'the account key (stored encrypted)'}. Test it next.`);
        return chkAgentKeep();
      }
      el.disabled = true; el.textContent = 'Testing…';
      try { const r = await window.SB.host.llmChat('Reply with the JSON object {"ok":true} only.', [{ role: 'user', content: 'ping' }], 50); msg('Connection works. The model answered: <code>' + esc(String(r).slice(0, 80)) + '</code>'); }
      catch (err) {
        const m = String(err.message || err);
        msg('The test failed: ' + esc(m) + (/401|403|PermissionDenied|AuthenticationFailed|lacks the required data action|Unauthorized/i.test(m) && auth === 'entra' ? '<br>With Entra ID you need the role <b>Cognitive Services OpenAI User</b> on this account (Azure portal → the account → Access control (IAM) → Add role assignment). It can take a few minutes to apply.' : ''), 'err');
      }
      el.disabled = false; el.textContent = 'Test the agent connection';
    }
  }
  async function chkAgentKeep() { const html = $('#azc-agentmsg') ? $('#azc-agentmsg').innerHTML : ''; await chkAgent(); if ($('#azc-agentmsg')) $('#azc-agentmsg').innerHTML = html; }

  // --------------------------------------------------------------- running
  const RUNNERS = { cli: chkCli, login: chkLogin, sub: chkSub, roles: chkRoles, providers: chkProviders, region: chkRegion, aiquota: chkAiQuota, gpu: chkGpu, agent: chkAgent };
  async function runOne(id) {
    if (!ctx.sub && !['cli', 'login', 'sub'].includes(id)) return;
    set(id, { status: 'run', summary: 'checking…' });
    try { await RUNNERS[id](); } catch (e) { set(id, { status: 'fail', summary: 'error', html: `<p>${esc(e.message || e)}</p>` }); }
    save();
  }
  async function runAll() {
    if (running) return;
    running = true; draw();
    try {
      STEPS.forEach(s => set(s.id, { status: 'idle', summary: 'waiting…', html: '' }));
      for (const s of STEPS) {
        set(s.id, { status: 'run', summary: 'checking…' });
        let ok = true;
        try { ok = await RUNNERS[s.id](); } catch (e) { set(s.id, { status: 'fail', summary: 'error', html: `<p>${esc(e.message || e)}</p>` }); ok = false; }
        if (ok === false && ['cli', 'login', 'sub'].includes(s.id)) {
          STEPS.slice(STEPS.indexOf(s) + 1).forEach(n => set(n.id, { status: 'idle', summary: 'needs the step above', html: '<p class="muted">Fix the step above first.</p>' }));
          sel = s.id; break;
        }
      }
      const first = ['fail', 'warn'].map(k => STEPS.find(s => R(s.id).status === k && !s.optional)).find(Boolean);
      if (first) sel = first.id;
    } finally { running = false; save(); draw(); }
  }
  function save() {
    try { localStorage.setItem(LS, JSON.stringify({ at: new Date().toISOString(), sub: ctx.sub, res: Object.fromEntries(Object.entries(ctx.res).map(([k, v]) => [k, { status: v.status === 'run' ? 'idle' : v.status, summary: v.summary }])) })); } catch (e) { /* ignore */ }
  }
  function verdict() {
    const st = id => R(id).status;
    const need = ['cli', 'login', 'sub', 'roles', 'providers', 'region', 'aiquota'];
    if (need.some(id => ['idle', 'run'].includes(st(id)))) return { cls: 'idle', text: running ? 'Checking…' : 'Press <b>Run all checks</b>. Nothing in Azure is changed by checking.' };
    const fails = need.filter(id => st(id) === 'fail'), warns = need.filter(id => st(id) === 'warn');
    const name = id => STEPS.find(s => s.id === id).title;
    if (fails.length) return { cls: 'fail', text: `<b>Not ready to deploy yet.</b> Fix: ${fails.map(name).join(', ')}.` };
    if (warns.length) return { cls: 'warn', text: `<b>Ready, with remarks.</b> Look at: ${warns.map(name).join(', ')}.` };
    return { cls: 'ok', text: '<b>Ready to deploy.</b> Your subscription, permissions, providers and model quota fit BreachLab\'s templates.' };
  }

  // --------------------------------------------------------------- dialog
  function draw() {
    const card = $('#modalCard'); if (!ctx || !card || !card.querySelector('.azc')) return;
    const list = card.querySelector('.azc-steps'), det = card.querySelector('.azc-detail');
    list.innerHTML = STEPS.map((s, i) => { const r = R(s.id); return `<button class="azc-step ${s.id === sel ? 'on' : ''}" data-step="${s.id}">${dot(r.status)}<span><b>${i + 1}. ${esc(s.title)}</b><small>${esc(r.summary)}</small></span></button>`; }).join('');
    const s = STEPS.find(x => x.id === sel), r = R(sel);
    if (det.dataset.step !== sel || det.dataset.ver !== String(r.ver || 0)) {
      det.dataset.step = sel; det.dataset.ver = String(r.ver || 0);
      det.innerHTML = `<h3>${dot(r.status)} ${esc(s.title)}${s.optional ? ' <span class="muted">optional</span>' : ''}</h3>
        <div class="azc-learn">${SB.i18n ? SB.i18n.t(s.learn) : s.learn}</div>
        <div class="azc-result">${r.html || `<p class="muted">${esc(r.summary)}</p>`}</div>
        <div class="azc-cmd"><span>Command</span><code>${esc(s.cmd(ctx))}</code></div>
        <div class="row"><button data-rerun="${s.id}" ${running ? 'disabled' : ''}>Check this step again</button></div>`;
      bindDetail();
    }
    const v = verdict();
    card.querySelector('.azc-summary').className = 'azc-summary ' + v.cls;
    card.querySelector('.azc-summary').innerHTML = v.text;
    card.querySelector('#azc-run').disabled = running;
    card.querySelector('#azc-run').textContent = running ? 'Checking…' : 'Run all checks';
  }
  // called after the detail pane was (re)rendered: fill controls that need data
  function bindDetail() {
    // Entra ID is the default; keep "key" only if the agent already uses Azure OpenAI with a key
    if ($('#azc-auth')) $('#azc-auth').value = ctx.settings.provider === 'azure' && ctx.settings.azureAuth === 'key' ? 'key' : 'entra';
    if ($('#azc-acc')) loadDeployments();
  }
  async function useRegion(loc, focus) {
    ctx.location = loc; await window.host.setSettings({ azLocation: loc }); ctx.settings.azLocation = loc;
    for (const id of ['region', 'aiquota', 'gpu']) await runOne(id);
    sel = focus; draw();
  }
  // one delegated handler for everything in the detail pane, including content added later (region comparison)
  function wireDetail(det) {
    det.addEventListener('click', ev => {
      const x = ev.target.closest('[data-x]'); if (x && !x.disabled) return act(x.dataset.x, x);
      const r = ev.target.closest('[data-rerun]'); if (r && !r.disabled) return runOne(r.dataset.rerun);
      const u = ev.target.closest('[data-useloc]'); if (u) return useRegion(u.dataset.useloc, 'aiquota');
    });
    det.addEventListener('change', async ev => {
      const id = ev.target.id, v = ev.target.value;
      if (id === 'azc-sub') { ctx.sub = v; await window.host.setSettings({ azSubscription: v }); ctx.settings.azSubscription = v; await runOne('sub'); for (const s of ['roles', 'providers', 'region', 'aiquota', 'gpu', 'agent']) await runOne(s); }
      if (id === 'azc-loc') useRegion(v, 'region');
      if (id === 'azc-rg') { const g = v.trim(); if (!/^[A-Za-z0-9][A-Za-z0-9._()-]{0,89}$/.test(g)) { toast('Resource group names use letters, digits, . _ - ( ) only.', 'err'); return; } ctx.rg = g; await window.host.setSettings({ azResourceGroup: g }); runOne('region'); }
      if (id === 'azc-acc') loadDeployments();
    });
  }
  async function open() {
    if (!window.SB.host.azx) { toast('The Azure check needs the desktop app (it uses the Azure CLI on this PC).', 'err'); return; }
    const settings = await window.host.getSettings();
    let last = null; try { last = JSON.parse(localStorage.getItem(LS) || 'null'); } catch (e) { last = null; }
    ctx = { settings, res: {}, sub: settings.azSubscription || null, location: settings.azLocation || 'swedencentral', rg: settings.azResourceGroup || 'rg-sbsim-demo', accounts: [] };
    if (last && last.res) Object.entries(last.res).forEach(([k, v]) => { ctx.res[k] = { status: v.status, summary: v.summary + ' (last check)', html: '' }; });
    sel = 'cli';
    $('#modalCard').className = 'modal-card xwide';
    $('#modalCard').innerHTML = `<h2>Azure connection check</h2><div class="muted" style="margin-bottom:12px;line-height:1.5">BreachLab asks your Azure CLI read-only questions about your subscription. Nothing in Azure is created or changed unless you press a button that says so and confirm it.${last ? ` Last check: ${esc(String(last.at).slice(0, 16).replace('T', ' '))}.` : ''}</div>
      <div class="azc"><div class="azc-steps"></div><div class="azc-detail"></div></div>
      <div class="azc-summary"></div>
      <div class="actions"><button id="azc-handbook" style="margin-right:auto">Handbook: Azure connection</button><button id="azc-close">Close</button><button id="azc-run" class="primary">Run all checks</button></div>`;
    $('#modal').classList.remove('hidden');
    $('#azc-close').onclick = core.closeModal;
    $('#azc-run').onclick = runAll;
    $('#azc-handbook').onclick = () => { core.closeModal(); if (window.SB.agent) window.SB.agent.handbook('azure-connection-check'); };
    $('#modalCard .azc-steps').addEventListener('click', ev => { const b = ev.target.closest('[data-step]'); if (b) { sel = b.dataset.step; draw(); } });
    wireDetail($('#modalCard .azc-detail'));
    draw();
  }
  core.ACTIONS.azcheck = open;
  window.SB.azcheck = { open, STEPS, PROVIDERS, quotaRows, quotaVerdict, runAll, _ctx: () => ctx };
})();
