// Local rule engine: finds gaps in the architecture and turns them into
// findings with an attack path the UI can animate. No network calls.
'use strict';

const SEV = { critical: 25, high: 12, medium: 5, low: 2 };
const SEV_ORDER = ['critical', 'high', 'medium', 'low'];
const DATA_KINDS = ['foundry', 'aisearch', 'storage', 'cosmos', 'sql', 'keyvault', 'postgres', 'redis', 'acr', 'aml', 'amlendpoint', 'docintel', 'speech', 'databricks', 'datafactory', 'eventhub', 'servicebus', 'batch'];
const COMPUTE_KINDS = ['appservice', 'containerapps', 'functions', 'agentservice', 'vm', 'vmgpu', 'vmss', 'aks', 'aci', 'amlcompute', 'logicapps'];
const KEY_KINDS = ['foundry', 'aisearch', 'storage', 'cosmos', 'redis', 'docintel', 'speech', 'eventhub', 'servicebus'];

function makeIndex(model) {
  const byId = {};
  model.nodes.forEach(n => { byId[n.id] = n; });
  // Only network-carrying edges form paths; identity, logs and sync edges are relationships.
  const TRAFFIC = ['traffic', 'private link', 'peering'];
  const adj = {};
  model.nodes.forEach(n => { adj[n.id] = []; });
  // custom line types behave like the built-in kind chosen in their definition ('none' = no packets)
  const kindOf = e => { const k = e.kind || 'traffic'; const t = (model.edgeTypes || []).find(x => x.id === k); return t ? (t.behaves || 'none') : k; };
  model.edges.forEach(e => {
    if (!TRAFFIC.includes(kindOf(e))) return;
    if (adj[e.from] && adj[e.to]) { adj[e.from].push(e.to); adj[e.to].push(e.from); }
  });
  const ofKind = k => model.nodes.filter(n => n.kind === k);
  const has = k => model.nodes.some(n => n.kind === k);
  const zonesOf = n => model.zones.filter(z => n.x >= z.x && n.x <= z.x + z.w && n.y >= z.y && n.y <= z.y + z.h);
  return { byId, adj, ofKind, has, zonesOf };
}

// Shortest path (BFS) from a to b; `avoid(node)` blocks traversal through a node.
function bfs(ix, a, b, avoid) {
  const prev = { [a]: null };
  const q = [a];
  while (q.length) {
    const cur = q.shift();
    if (cur === b) break;
    for (const nx of ix.adj[cur] || []) {
      if (nx in prev) continue;
      if (nx !== b && avoid && avoid(ix.byId[nx])) continue;
      prev[nx] = cur; q.push(nx);
    }
  }
  if (!(b in prev)) return null;
  const path = [];
  for (let c = b; c != null; c = prev[c]) path.unshift(c);
  return path;
}

function policyState(ix) {
  const pol = ix.ofKind('policy')[0];
  if (!pol) return { denyPublic: false, euOnly: false };
  const enforce = pol.props.effect !== 'Audit';
  return { denyPublic: enforce && pol.props.denyPublic, euOnly: enforce && pol.props.allowedRegionsEU };
}

function analyze(model) {
  const ix = makeIndex(model);
  const F = [];
  const pol = policyState(ix);
  const attacker = ix.ofKind('attacker')[0];
  const internet = ix.ofKind('internet')[0];
  const threatSrc = attacker ? attacker.id : (internet ? internet.id : 'ghost:attacker');
  const name = id => (ix.byId[id] ? ix.byId[id].label : 'Threat actor');
  const add = (f) => F.push(Object.assign({ nodes: [], path: [], implicit: [], fix: null, pillar: 'sec' }, f));
  const isEdgeSecurity = n => !!n && ((n.kind === 'appgw' && n.props.wafMode !== 'Off') || (n.kind === 'frontdoor' && n.props.waf));
  const isFw = n => n && n.kind === 'firewall' && n.props.fqdnFiltering;

  // 1. Public endpoints on AI and data services
  DATA_KINDS.forEach(k => ix.ofKind(k).forEach(n => {
    if (n.props.publicNetworkAccess === 'Enabled') {
      if (pol.denyPublic) {
        add({ rule: 'PUBLIC_BLOCKED_BY_POLICY', severity: 'low', title: `${n.label}: public access requested, blocked by Azure Policy`, detail: 'The Deny policy at the management group would reject this deployment. Good guardrail, but fix the template so deployments do not fail.', nodes: [n.id], pillar: 'gov', fix: { type: 'props', id: n.id, props: { publicNetworkAccess: 'Disabled' } } });
      } else {
        add({ rule: 'PUBLIC_ENDPOINT', severity: 'critical', title: `Data breach: ${n.label} is reachable from the internet`, detail: `Public network access is enabled. ${KEY_KINDS.includes(k) && !n.props.disableLocalAuth ? 'Combined with enabled API keys, one leaked key is enough to read data or run the models at your cost.' : 'Any credential leak or misconfigured RBAC now exposes it worldwide.'} Disable public access and use a private endpoint.`, nodes: [n.id], path: [threatSrc, n.id], implicit: [[threatSrc, n.id]], fix: { type: 'props', id: n.id, props: { publicNetworkAccess: 'Disabled' } } });
      }
    }
  }));

  // 2. API keys enabled
  KEY_KINDS.forEach(k => ix.ofKind(k).forEach(n => {
    if (n.props.disableLocalAuth === false) {
      const exposed = n.props.publicNetworkAccess === 'Enabled' && !pol.denyPublic;
      add({ rule: 'KEYS_ENABLED', severity: exposed ? 'high' : 'medium', title: `${n.label}: API keys enabled`, detail: 'Keys end up in code, chat logs and tickets. Use Entra ID with managed identities and set disableLocalAuth = true.', nodes: [n.id], path: exposed ? [threatSrc, n.id] : [], implicit: exposed ? [[threatSrc, n.id]] : [], fix: { type: 'props', id: n.id, props: { disableLocalAuth: true } } });
    }
  }));

  // 3. Private endpoint and DNS consistency
  const pes = ix.ofKind('privateendpoint');
  if (pes.length && !ix.has('privatedns')) {
    add({ rule: 'NO_PRIVATE_DNS', severity: 'medium', title: 'Private endpoints without Private DNS zones', detail: 'Service names still resolve to public IPs: with public access disabled the app breaks, otherwise traffic silently leaves the private path. Add privatelink.* zones (Foundry needs openai, cognitiveservices and services.ai).', nodes: pes.map(p => p.id), fix: { type: 'add', kind: 'privatedns', near: pes[0].id, connect: pes.map(p => p.id) } });
  }
  ix.ofKind('campusdns').forEach(n => {
    if (!n.props.forwarders) add({ rule: 'NO_FORWARDERS', severity: 'medium', title: 'Campus DNS does not forward Azure domains', detail: 'Campus users resolve AI services to public IPs and cannot reach private endpoints. Add conditional forwarders to the DNS Private Resolver.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { forwarders: true } } });
  });
  DATA_KINDS.forEach(k => ix.ofKind(k).forEach(n => {
    if (n.props.publicNetworkAccess === 'Disabled' && !(ix.adj[n.id] || []).some(id => ix.byId[id].kind === 'privateendpoint')) {
      const consumers = (ix.adj[n.id] || []).filter(id => COMPUTE_KINDS.includes(ix.byId[id].kind) || ix.byId[id].kind === 'apim');
      if (consumers.length) add({ rule: 'NO_PE', severity: 'medium', title: `${n.label} is closed but has no private endpoint`, detail: 'Public access is disabled and no private endpoint is attached, so the app cannot reach it (outage). Add a private endpoint in the spoke.', nodes: [n.id], fix: { type: 'add', kind: 'privateendpoint', near: n.id, connect: [n.id] } });
    }
  }));

  // 4. Egress: agents and apps reaching the internet or external tools
  const outside = [...ix.ofKind('internet'), ...ix.ofKind('mcpserver')];
  COMPUTE_KINDS.forEach(k => ix.ofKind(k).forEach(n => {
    outside.forEach(o => {
      const p = bfs(ix, n.id, o.id, x => x.kind === 'attacker');
      if (!p) return;
      // attribute the exposure to the workload closest to the exit, not to everything upstream
      if (p.slice(1, -1).some(id => COMPUTE_KINDS.includes(ix.byId[id].kind))) return;
      const viaFw = p.some(id => isFw(ix.byId[id]));
      const viaEdgeSec = p.some(id => isEdgeSecurity(ix.byId[id]));
      if (!viaFw && !viaEdgeSec) {
        add({ rule: 'EGRESS_UNCONTROLLED', severity: 'high', title: `Exfiltration: ${n.label} can send data to ${o.label} unchecked`, detail: 'A prompt-injected agent can post company data to any URL. Private endpoints only protect inbound traffic. Route 0.0.0.0/0 through Azure Firewall with an FQDN allow-list.', nodes: [n.id, o.id], path: p, fix: { type: 'add', kind: 'firewall', near: n.id, between: [n.id, o.id] } });
      }
    });
  }));
  ix.ofKind('firewall').forEach(f => {
    if (!f.props.fqdnFiltering) add({ rule: 'FW_NO_FQDN', severity: 'medium', title: 'Firewall allows all outbound destinations', detail: 'Without an FQDN allow-list the firewall logs exfiltration but does not stop it.', nodes: [f.id], fix: { type: 'props', id: f.id, props: { fqdnFiltering: true } } });
  });
  model.zones.filter(z => z.kind === 'vnet' && z.props.egressViaFirewall).forEach(z => {
    if (!ix.has('firewall')) {
      const inside = model.nodes.filter(n => COMPUTE_KINDS.includes(n.kind) && ix.zonesOf(n).includes(z));
      if (inside.length) add({ rule: 'ROUTE_TO_NOWHERE', severity: 'high', title: `${z.label}: default route points to a firewall that does not exist`, detail: 'Either egress is broken (outage) or someone removes the route and traffic goes out uninspected. Deploy Azure Firewall in the hub.', nodes: inside.map(n => n.id), fix: { type: 'add', kind: 'firewall', near: inside[0].id } });
    }
  });

  // 5. Public apps without WAF
  const inbound = [...ix.ofKind('internet'), ...ix.ofKind('attacker')];
  ix.ofKind('appservice').forEach(a => {
    if (a.props.publicAccess !== 'Enabled') return;
    inbound.forEach(src => {
      const p = bfs(ix, src.id, a.id);
      if (p && !p.some(id => isEdgeSecurity(ix.byId[id]))) {
        add({ rule: 'NO_WAF', severity: 'high', title: `${a.label} is exposed without a WAF`, detail: 'Public apps need Application Gateway WAF or Front Door with WAF in front of them (OWASP rules, bot and DDoS protection).', nodes: [a.id], path: p, fix: { type: 'add', kind: 'appgw', near: a.id, between: [src.id, a.id] } });
      }
    });
  });

  // 6. Identity
  const users = ix.ofKind('users');
  const apps = model.nodes.filter(n => COMPUTE_KINDS.includes(n.kind));
  if (users.length && !ix.has('entra')) {
    add({ rule: 'NO_ENTRA', severity: 'high', title: 'No central identity provider', detail: 'Without Microsoft Entra ID there is no single place for MFA, Conditional Access or offboarding. Every app manages its own passwords.', nodes: users.map(u => u.id), pillar: 'people', fix: { type: 'add', kind: 'entra', near: users[0].id, connect: users.map(u => u.id) } });
  }
  if (ix.has('entra')) {
    const entra = ix.ofKind('entra')[0];
    const ca = ix.ofKind('ca')[0];
    const target = apps[0] ? apps[0].id : null;
    if (!ca || ca.props.mfa === 'Off') {
      add({ rule: 'NO_MFA', severity: 'critical', title: 'Account takeover: no MFA / Conditional Access', detail: 'A phished or sprayed password is enough to sign in as an employee and use the AI app and its data. Require phishing-resistant MFA and a compliant device.', nodes: [entra.id].concat(ca ? [ca.id] : []), path: target ? [threatSrc, entra.id, target] : [threatSrc, entra.id], implicit: [[threatSrc, entra.id]].concat(target ? [[entra.id, target]] : []), fix: ca ? { type: 'props', id: ca.id, props: { mfa: 'Phishing-resistant' } } : { type: 'add', kind: 'ca', near: entra.id, connect: [entra.id] } });
    } else if (ca.props.mfa === 'Standard MFA') {
      add({ rule: 'WEAK_MFA', severity: 'low', title: 'MFA is not phishing-resistant', detail: 'Adversary-in-the-middle kits bypass push and SMS codes. Use passkeys / FIDO2 or Windows Hello for Business.', nodes: [ca.id], fix: { type: 'props', id: ca.id, props: { mfa: 'Phishing-resistant' } } });
    }
    if (ca && !ca.props.deviceCompliance) add({ rule: 'NO_DEVICE', severity: 'medium', title: 'Unmanaged devices can sign in', detail: 'Prompts and answers can be copied from private laptops. Require Intune-compliant or hybrid-joined devices.', nodes: [ca.id], fix: { type: 'props', id: ca.id, props: { deviceCompliance: true } } });
    if (!ix.has('pim')) add({ rule: 'NO_PIM', severity: 'medium', title: 'Standing admin rights (no PIM)', detail: 'Permanent Owner roles are the prime target of attackers. Make admin roles eligible with approval and time limits.', nodes: [entra.id], pillar: 'people', fix: { type: 'add', kind: 'pim', near: entra.id, connect: [entra.id] } });
  }

  // 7. Campus connectivity
  users.filter(u => u.props.location === 'Campus').forEach(u => {
    apps.forEach(a => {
      const p = bfs(ix, u.id, a.id);
      // intentional public channels (Teams, WAF-fronted apps) are not campus shortcuts
      if (p && p.some(id => ['teams', 'frontdoor', 'appgw'].includes(ix.byId[id].kind))) return;
      if (p && !p.some(id => ['expressroute', 'vpngw', 'vwan'].includes(ix.byId[id].kind))) {
        add({ rule: 'NO_PRIVATE_LINK', severity: 'medium', title: `Campus reaches ${a.label} over the public internet`, detail: 'Use ExpressRoute (primary) with a site-to-site VPN as backup so internal AI traffic never crosses the internet.', nodes: [u.id, a.id], path: p, fix: { type: 'add', kind: 'expressroute', near: u.id, between: [p[0], p[1]] } });
      }
    });
  });

  // 8. EU data protection
  const nonEu = r => r && !window.Catalog.EU_REGIONS.includes(r);
  model.nodes.forEach(n => {
    const zr = ix.zonesOf(n).find(z => z.kind === 'region' && nonEu(z.props.region));
    const r = (n.props && n.props.region) || (zr && zr.props.region);
    if (nonEu(r)) {
      add({ rule: 'NON_EU_REGION', severity: pol.euOnly ? 'low' : 'high', pillar: 'data', title: `${n.label} runs outside the EU (${r})`, detail: pol.euOnly ? 'The allowed-regions policy would block this deployment.' : 'Personal data leaves the EU: GDPR transfer rules apply and the EU Data Boundary no longer covers it. Use an EU region.', nodes: [n.id], fix: n.props.region ? { type: 'props', id: n.id, props: { region: 'germanywestcentral' } } : null });
    }
  });
  ix.ofKind('foundry').forEach(n => {
    if (n.props.deploymentType === 'Global') add({ rule: 'GLOBAL_DEPLOYMENT', severity: 'medium', pillar: 'data', title: `${n.label}: Global model deployment`, detail: 'Global deployments may process prompts in any Azure region. Use Data Zone EU or a regional deployment for personal data.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { deploymentType: 'Data Zone EU' } } });
    if (!n.props.contentFilter) add({ rule: 'NO_CONTENT_SAFETY', severity: 'medium', title: `${n.label}: content filters and Prompt Shields off`, detail: 'Jailbreaks and indirect prompt injection from documents go straight to the model.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { contentFilter: true } } });
  });
  ix.ofKind('mcpserver').forEach(m => {
    if (!m.props.trusted && (ix.adj[m.id] || []).length) add({ rule: 'UNTRUSTED_TOOL', severity: 'medium', title: `Untrusted tool: ${m.label}`, detail: 'Tool output flows back into the agent: a poisoned response can carry indirect prompt injection. Vet tools and allow-list them at the firewall.', nodes: [m.id], fix: { type: 'props', id: m.id, props: { trusted: true } } });
  });

  // 9b. Compute, containers, ML and hybrid hardening
  ['vm', 'vmgpu', 'vmss'].forEach(k => ix.ofKind(k).forEach(n => {
    if (n.props.publicIp) add({ rule: 'VM_PUBLIC_IP', severity: 'high', title: `${n.label} has a public IP`, detail: 'RDP/SSH are brute-forced within minutes of exposure. Remove the public IP and administer through Azure Bastion.', nodes: [n.id], path: [threatSrc, n.id], implicit: [[threatSrc, n.id]], fix: { type: 'props', id: n.id, props: { publicIp: false } } });
  }));
  ix.ofKind('aks').forEach(n => {
    if (!n.props.privateCluster) add({ rule: 'AKS_PUBLIC_API', severity: 'high', title: `${n.label}: Kubernetes API server is public`, detail: 'A stolen kubeconfig or token works from anywhere. Use a private cluster (or authorised IP ranges at minimum).', nodes: [n.id], path: [threatSrc, n.id], implicit: [[threatSrc, n.id]], fix: { type: 'props', id: n.id, props: { privateCluster: true } } });
    if (!n.props.localAccountsDisabled) add({ rule: 'AKS_LOCAL', severity: 'medium', title: `${n.label}: local cluster admin accounts enabled`, detail: 'Local accounts bypass Entra, Conditional Access and audit. Disable them and use Entra RBAC.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { localAccountsDisabled: true } } });
    if (!n.props.networkPolicy) add({ rule: 'AKS_NETPOL', severity: 'low', title: `${n.label}: no network policies`, detail: 'Every pod can reach every other pod; a compromised container moves laterally.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { networkPolicy: true } } });
  });
  ix.ofKind('acr').forEach(n => {
    if (n.props.adminUser) add({ rule: 'ACR_ADMIN', severity: 'medium', title: `${n.label}: admin user enabled`, detail: 'A shared admin password can push poisoned images. Disable it and pull with managed identities (AcrPull).', nodes: [n.id], fix: { type: 'props', id: n.id, props: { adminUser: false } } });
  });
  ix.ofKind('aml').forEach(n => {
    if (n.props.managedVnet === 'Allow internet outbound') add({ rule: 'AML_EGRESS', severity: 'medium', title: `${n.label}: training jobs may reach the whole internet`, detail: 'Training code and packages can exfiltrate datasets. Use "Allow only approved outbound" with explicit FQDN rules.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { managedVnet: 'Allow only approved outbound' } } });
    if (n.props.managedVnet === 'Disabled') add({ rule: 'AML_NOVNET', severity: 'medium', title: `${n.label}: no managed network isolation`, detail: 'Compute runs without network isolation unless you build it yourself. Enable the managed VNet.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { managedVnet: 'Allow only approved outbound' } } });
  });
  ix.ofKind('amlcompute').forEach(n => {
    if (!n.props.noPublicIp) add({ rule: 'AML_COMPUTE_IP', severity: 'medium', title: `${n.label}: nodes get public IPs`, detail: 'Enable "No public IP" so training nodes are only reachable inside the managed network.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { noPublicIp: true } } });
    if (Number(n.props.minNodes) > 0) add({ rule: 'GPU_IDLE', severity: 'low', pillar: 'cost', title: `${n.label}: ${n.props.minNodes} GPU node(s) always on`, detail: 'Minimum nodes above 0 bill GPU hours even when no job runs. Use 0 unless start-up latency is critical.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { minNodes: 0 } } });
  });
  ix.ofKind('amlendpoint').forEach(n => {
    if (n.props.authMode === 'Key') add({ rule: 'ENDPOINT_KEY', severity: 'medium', title: `${n.label}: key authentication`, detail: 'Keys cannot be tied to a user or app. Use Entra token authentication.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { authMode: 'Entra token' } } });
  });
  ix.ofKind('databricks').forEach(n => {
    if (!n.props.noPublicIp) add({ rule: 'DBX_IP', severity: 'medium', title: `${n.label}: clusters with public IPs`, detail: 'Enable secure cluster connectivity (no public IP) and VNet injection.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { noPublicIp: true } } });
  });
  ix.ofKind('arc').forEach(n => {
    if (!n.props.policyEnforced) add({ rule: 'ARC_NOPOLICY', severity: 'medium', pillar: 'gov', title: 'Hybrid servers outside governance', detail: 'Arc-enabled servers are not covered by Azure Policy, so campus systems drift from the cloud baseline.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { policyEnforced: true } } });
    if (!n.props.defenderForServers) add({ rule: 'ARC_NODEFENDER', severity: 'medium', title: 'Campus servers without Defender for Servers', detail: 'Attacks on hybrid servers (often the way into the cloud) go undetected.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { defenderForServers: true } } });
  });
  ['onpremsql', 'fileshare'].forEach(k => ix.ofKind(k).forEach(n => {
    if (n.props.arcEnabled === false) add({ rule: 'NOT_ARC', severity: 'low', pillar: 'gov', title: `${n.label} is invisible to Azure governance`, detail: 'Onboard it to Azure Arc for inventory, Defender and policy.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { arcEnabled: true } } });
  }));
  ix.ofKind('datagateway').forEach(n => {
    if (!n.props.outboundOnly) add({ rule: 'GW_INBOUND', severity: 'high', title: `${n.label} accepts inbound connections`, detail: 'Data gateways only need outbound HTTPS. Close inbound firewall rules on campus.', nodes: [n.id], path: [threatSrc, n.id], implicit: [[threatSrc, n.id]], fix: { type: 'props', id: n.id, props: { outboundOnly: true } } });
  });
  ix.ofKind('sharepoint').forEach(n => {
    if (!n.props.permissionTrimming) add({ rule: 'OVERSHARING', severity: 'high', pillar: 'data', title: 'RAG answers ignore SharePoint permissions', detail: 'Without security trimming every user can ask about documents they may not open (salaries, HR cases). Index ACLs and filter per user.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { permissionTrimming: true } } });
  });
  ix.ofKind('github').forEach(n => {
    if (!n.props.branchProtection) add({ rule: 'NO_BRANCH_PROTECTION', severity: 'medium', pillar: 'people', title: 'Infrastructure changes without review', detail: 'Anyone with write access can change Bicep that deploys to production. Require pull-request reviews.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { branchProtection: true } } });
  });
  ix.ofKind('servicenow').forEach(n => {
    if (!n.props.approval) add({ rule: 'NO_APPROVAL', severity: 'medium', pillar: 'cost', title: 'Orders deploy without approval', detail: 'GPU orders start spending immediately. Add a FinOps / manager approval step.', nodes: [n.id], fix: { type: 'props', id: n.id, props: { approval: true } } });
  });
  const dataStores = ['storage', 'cosmos', 'sql', 'postgres'].some(k => ix.has(k));
  if (dataStores && anyWorkGlobal(ix) && !ix.has('backup')) add({ rule: 'NO_BACKUP', severity: 'low', pillar: 'data', title: 'No backup vault for data stores', detail: 'Ransomware or a faulty pipeline can delete data and its soft-deleted copies. Use an immutable backup vault.', nodes: [], fix: { type: 'add', kind: 'backup' } });

  // 9. Detection
  const anyWork = DATA_KINDS.concat(COMPUTE_KINDS).some(k => ix.has(k));
  if (anyWork) {
    if (!ix.has('loganalytics')) add({ rule: 'NO_LOGS', severity: 'high', title: 'No central logging: a breach would go unnoticed', detail: 'Without diagnostic settings to Log Analytics there is no evidence, no alerting and no GDPR breach report within 72 hours.', nodes: [], fix: { type: 'add', kind: 'loganalytics' } });
    if (!ix.has('sentinel')) add({ rule: 'NO_SIEM', severity: 'medium', title: 'No SIEM (Microsoft Sentinel)', detail: 'Logs exist but nobody correlates them. Run Sentinel in the Security subscription.', nodes: [], fix: { type: 'add', kind: 'sentinel' } });
    if (!ix.has('defender')) add({ rule: 'NO_DEFENDER', severity: 'medium', title: 'Defender for Cloud not enabled', detail: 'No posture management and no AI threat protection (jailbreak and data-leak alerts).', nodes: [], fix: { type: 'add', kind: 'defender' } });
  }

  // 10. App design hygiene
  apps.forEach(a => {
    const directAi = (ix.adj[a.id] || []).filter(id => ix.byId[id].kind === 'foundry');
    if (directAi.length && !ix.has('apim')) add({ rule: 'NO_GATEWAY', severity: 'low', pillar: 'cost', title: `${a.label} calls the model directly`, detail: 'No central token limits, chargeback or prompt logging. Put API Management (AI gateway) in between.', nodes: [a.id], fix: { type: 'add', kind: 'apim', near: a.id, between: [a.id, directAi[0]] } });
    if (a.props.managedIdentity === false && !ix.has('keyvault')) add({ rule: 'SECRETS_IN_CONFIG', severity: 'medium', title: `${a.label} keeps secrets in its configuration`, detail: 'Use a managed identity; anything that must stay a secret goes to Key Vault.', nodes: [a.id], fix: { type: 'props', id: a.id, props: { managedIdentity: true } } });
  });

  // 11. Governance, cost, people
  if (anyWork) {
    if (!ix.has('policy')) add({ rule: 'NO_POLICY', severity: 'medium', pillar: 'gov', title: 'No Azure Policy guardrails', detail: 'Security depends on everyone remembering every setting. Assign Deny policies (public access, regions) at the management group.', nodes: [], fix: { type: 'add', kind: 'policy' } });
    else ix.ofKind('policy').forEach(p => { if (p.props.effect === 'Audit') add({ rule: 'POLICY_AUDIT', severity: 'low', pillar: 'gov', title: 'Policies only audit', detail: 'Audit shows violations after the fact; Deny prevents them.', nodes: [p.id], fix: { type: 'props', id: p.id, props: { effect: 'Deny' } } }); });
    if (!ix.has('budget')) add({ rule: 'NO_BUDGET', severity: 'low', pillar: 'cost', title: 'No budget or cost alerts', detail: 'Token costs scale with usage; a runaway agent loop shows up only on the invoice.', nodes: [], fix: { type: 'add', kind: 'budget' } });
    if (!ix.has('pipeline')) add({ rule: 'NO_IAC', severity: 'low', pillar: 'people', title: 'No CI/CD pipeline with infrastructure as code', detail: 'Portal changes drift from the design and cannot be reviewed.', nodes: [], fix: { type: 'add', kind: 'pipeline' } });
  }
  ix.ofKind('pipeline').forEach(p => {
    if (!p.props.oidc) add({ rule: 'PIPELINE_SECRET', severity: 'medium', pillar: 'people', title: 'Pipeline uses a stored secret', detail: 'A leaked service principal secret gives an attacker deployment rights. Use workload identity federation (OIDC).', nodes: [p.id], fix: { type: 'props', id: p.id, props: { oidc: true } } });
    if (p.props.iac === 'Manual portal') add({ rule: 'MANUAL', severity: 'low', pillar: 'people', title: 'Changes made manually in the portal', detail: 'Use Bicep or Terraform with Azure Verified Modules so every change is reviewed.', nodes: [p.id], fix: { type: 'props', id: p.id, props: { iac: 'Bicep (AVM)' } } });
  });
  if (ix.has('foundry')) {
    const reg = ix.ofKind('aiact')[0];
    if (!reg) add({ rule: 'NO_AIACT', severity: 'medium', pillar: 'gov', title: 'AI system not in an EU AI Act register', detail: 'Record purpose, risk class and owner for each AI system; run a DPIA where personal data is processed.', nodes: [], fix: { type: 'add', kind: 'aiact' } });
    else if (!reg.props.dpia) add({ rule: 'NO_DPIA', severity: 'medium', pillar: 'data', title: 'No data protection impact assessment', detail: 'GDPR Art. 35 requires a DPIA for high-risk processing such as AI on employee data.', nodes: [reg.id], fix: { type: 'props', id: reg.id, props: { dpia: true } } });
  }

  // dedupe by rule + nodes
  const seen = new Set();
  const out = F.filter(f => { const k = f.rule + '|' + f.nodes.join(','); if (seen.has(k)) return false; seen.add(k); return true; });
  out.forEach((f, i) => { f.id = 'L' + (i + 1); f.source = 'local'; });
  out.sort((a, b) => SEV_ORDER.indexOf(a.severity) - SEV_ORDER.indexOf(b.severity));
  return { findings: out, score: scoreOf(out), passed: !out.some(f => f.severity === 'critical' || f.severity === 'high') };
}

function anyWorkGlobal(ix) { return DATA_KINDS.concat(COMPUTE_KINDS).some(k => ix.has(k)); }

function scoreOf(findings) {
  return Math.max(0, 100 - findings.reduce((s, f) => s + (SEV[f.severity] || 0), 0));
}

// The happy path: employee -> model, used for the green "request" animation.
function requestPath(model) {
  const ix = makeIndex(model);
  const u = ix.ofKind('users')[0];
  const target = ['foundry', 'amlendpoint', 'aml', 'aisearch', 'vm', 'storage'].map(k => ix.ofKind(k)[0]).find(Boolean);
  if (!u || !target) return null;
  const blocked = n => n.kind === 'attacker' || n.kind === 'internet' || n.kind === 'mcpserver';
  const app = ix.ofKind('appservice')[0];
  if (app) {
    const a = bfs(ix, u.id, app.id, blocked);
    const b = a && bfs(ix, app.id, target.id, n => blocked(n) || n.kind === 'agentservice' || n.kind === 'firewall');
    if (a && b) return a.concat(b.slice(1));
  }
  return bfs(ix, u.id, target.id, blocked);
}

window.Engine = { analyze, requestPath, scoreOf, SEV_ORDER, makeIndex, bfs };
