// Built-in blueprints and challenges. Every blueprint shares the same platform
// landing zone (campus, tenant, hub, management, governance) and adds a workload spoke.
'use strict';

(function () {
  const C = window.Catalog;
  const clone = o => JSON.parse(JSON.stringify(o));

  function N(id, kind, x, y, label, props) {
    const c = C.COMP_BY_KIND[kind];
    return { id, kind, x, y, label: label || c.label, props: Object.assign(C.defaultProps(c.props), props || {}) };
  }
  function Z(id, kind, x, y, w, h, label, props) {
    const z = C.ZONE_BY_KIND[kind];
    return { id, kind, x, y, w, h, label: label || z.label, props: Object.assign(C.defaultProps(z.props), props || {}) };
  }
  let eid = 0;
  function E(from, to, kind, label) { return { id: 'e' + (++eid), from, to, kind: kind || 'traffic', label: label || '' }; }

  // Shared platform landing zone. dy shifts everything below the campus (two-row campus).
  function platform(opts) {
    eid = 0;
    const o = Object.assign({ dy: 0, spokeLabel: 'AI spoke prod: Corp landing zone', campusLabel: 'Corporate campus', usersLabel: 'Employees' }, opts || {});
    const dy = o.dy;
    const zones = [
      Z('z-campus', 'campus', 40, 40, 560, 200 + dy, o.campusLabel),
      Z('z-tenant', 'tenant', 660, 40, 600, 200, 'Entra tenant: contoso.onmicrosoft.com'),
      Z('z-region', 'region', 40, 320 + dy, 1640, 680, 'Germany West Central', { region: 'germanywestcentral' }),
      Z('z-hub', 'vnet', 80, 370 + dy, 660, 230, 'Hub VNet: Connectivity subscription', { cidr: '10.0.0.0/22', egressViaFirewall: false }),
      Z('z-spoke', 'vnet', 80, 640 + dy, 940, 330, o.spokeLabel, { cidr: '10.1.0.0/22', egressViaFirewall: true }),
      Z('z-sec', 'subscription', 1060, 370 + dy, 580, 230, 'Management + Security subscriptions', { purpose: 'Security' }),
      Z('z-gov', 'mg', 1060, 640 + dy, 580, 330, 'Intermediate root management group', { archetype: 'Intermediate root' })
    ];
    const nodes = [
      N('users', 'users', 110, 125, o.usersLabel),
      N('adds', 'adds', 240, 125),
      N('cdns', 'campusdns', 370, 125),
      N('router', 'router', 510, 125),
      N('entra', 'entra', 760, 125),
      N('ca', 'ca', 900, 125),
      N('pim', 'pim', 1040, 125),
      N('er', 'expressroute', 510, 280 + dy, 'ExpressRoute (primary)'),
      N('vpn', 'vpngw', 170, 480 + dy, 'ER + VPN gateways'),
      N('fw', 'firewall', 330, 480 + dy),
      N('resolver', 'dnsresolver', 490, 480 + dy),
      N('pdns', 'privatedns', 650, 480 + dy),
      N('law', 'loganalytics', 1140, 480 + dy),
      N('sentinel', 'sentinel', 1270, 480 + dy),
      N('defender', 'defender', 1400, 480 + dy),
      N('backup', 'backup', 1550, 480 + dy, 'Backup vault'),
      N('policy', 'policy', 1140, 740 + dy),
      N('budget', 'budget', 1270, 740 + dy),
      N('aiact', 'aiact', 1400, 740 + dy),
      N('purview', 'purview', 1550, 740 + dy),
      N('github', 'github', 1140, 890 + dy, 'GitHub repo'),
      N('pipeline', 'pipeline', 1270, 890 + dy),
      N('pteam', 'platformteam', 1400, 890 + dy),
      N('wteam', 'workloadteam', 1550, 890 + dy),
      N('internet', 'internet', 1780, 480 + dy, 'Internet (allow-listed)')
    ];
    const edges = [
      E('users', 'router'), E('router', 'er', 'traffic', 'private peering'), E('er', 'vpn'), E('vpn', 'fw'),
      E('cdns', 'resolver', 'traffic', 'conditional forwarders'), E('resolver', 'pdns'),
      E('adds', 'entra', 'sync', 'Cloud Sync'), E('users', 'entra', 'identity'), E('entra', 'ca', 'identity'), E('entra', 'pim', 'identity'),
      E('fw', 'law', 'logs'), E('law', 'sentinel', 'logs'), E('defender', 'law', 'logs'),
      E('github', 'pipeline', 'sync', 'triggers'), E('pipeline', 'pteam', 'identity', 'OIDC'), E('wteam', 'github', 'identity', 'pull requests'),
      E('fw', 'internet', 'traffic', 'FQDN allow-list')
    ];
    return { nodes, zones, edges, dy };
  }
  const yS = (m, y) => y + m.dy; // spoke y with shift
  const finish = m => { delete m.dy; return m; };

  // ------------------------------------------------------------ blueprints
  function baseline() {
    const m = platform();
    m.nodes.push(
      N('app', 'appservice', 180, yS(m, 740), 'Chat app (App Service)'),
      N('apim', 'apim', 390, yS(m, 740)),
      N('foundry', 'foundry', 600, yS(m, 740)),
      N('agent', 'agentservice', 820, yS(m, 740)),
      N('pe', 'privateendpoint', 390, yS(m, 890), 'Private endpoints'),
      N('search', 'aisearch', 600, yS(m, 890)),
      N('storage', 'storage', 760, yS(m, 890)),
      N('kv', 'keyvault', 920, yS(m, 890))
    );
    m.edges.push(
      E('fw', 'app', 'traffic', 'campus to app only'), E('app', 'apim'), E('apim', 'foundry'),
      E('agent', 'foundry'), E('agent', 'fw', 'traffic', 'egress 0.0.0.0/0'),
      E('pe', 'foundry', 'private link'), E('pe', 'search', 'private link'), E('pe', 'storage', 'private link'), E('pe', 'kv', 'private link'),
      E('pe', 'pdns', 'traffic', 'A records'), E('entra', 'app', 'identity', 'sign-in'),
      E('foundry', 'law', 'logs'), E('apim', 'law', 'logs')
    );
    return finish(m);
  }

  function gpuPlatform() {
    const m = platform({ spokeLabel: 'ML spoke: GPU training platform (Corp)', usersLabel: 'Data scientists' });
    m.nodes.find(n => n.id === 'budget').props.monthly = 25000;
    m.nodes.push(
      N('snow', 'servicenow', 240, 210, 'Service catalog (orders)'),
      N('aml', 'aml', 180, yS(m, 740), 'AML workspace'),
      N('gpu', 'amlcompute', 390, yS(m, 740), 'GPU cluster (A100)'),
      N('acr', 'acr', 600, yS(m, 740)),
      N('ai', 'appinsights', 800, yS(m, 740)),
      N('pe', 'privateendpoint', 180, yS(m, 890), 'Private endpoints'),
      N('storage', 'storage', 390, yS(m, 890), 'Datasets (ADLS Gen2)'),
      N('kv', 'keyvault', 600, yS(m, 890)),
      N('mi', 'managedid', 800, yS(m, 890), 'Job identity')
    );
    m.nodes.find(n => n.id === 'users').y = 90; m.nodes.find(n => n.id === 'adds').y = 90; m.nodes.find(n => n.id === 'cdns').y = 90; m.nodes.find(n => n.id === 'router').y = 90;
    m.edges.push(
      E('fw', 'pe', 'traffic', 'studio via private endpoint'), E('pe', 'aml', 'private link'), E('pe', 'storage', 'private link'), E('pe', 'acr', 'private link'), E('pe', 'kv', 'private link'),
      E('pe', 'pdns', 'traffic', 'A records'), E('aml', 'gpu', 'traffic', 'training jobs'), E('gpu', 'pe', 'traffic', 'managed private endpoints'),
      E('gpu', 'fw', 'traffic', 'approved outbound (pip, NVIDIA)'), E('mi', 'gpu', 'identity'), E('aml', 'ai', 'logs'), E('aml', 'law', 'logs'),
      E('snow', 'pipeline', 'sync', 'order -> deployment'), E('pipeline', 'aml', 'identity', 'deploys (OIDC)'), E('users', 'snow', 'identity', 'order')
    );
    return finish(m);
  }

  function hybridChatbot() {
    const m = platform({ dy: 100, spokeLabel: 'AI spoke: hybrid RAG chatbot (Corp)', campusLabel: 'Corporate campus + datacenter' });
    m.nodes.push(
      N('sql', 'onpremsql', 110, 235), N('files', 'fileshare', 240, 235), N('gw', 'datagateway', 370, 235, 'Self-hosted IR'),
      N('teams', 'teams', 1400, 125), N('sp', 'sharepoint', 1560, 125),
      N('fd', 'frontdoor', 1780, 380, 'Front Door + WAF'),
      N('app', 'appservice', 180, yS(m, 740), 'Bot backend (App Service)'),
      N('apim', 'apim', 360, yS(m, 740)),
      N('foundry', 'foundry', 540, yS(m, 740)),
      N('search', 'aisearch', 720, yS(m, 740)),
      N('docint', 'docintel', 900, yS(m, 740)),
      N('pe', 'privateendpoint', 180, yS(m, 890), 'Private endpoints'),
      N('storage', 'storage', 360, yS(m, 890), 'Document store'),
      N('cosmos', 'cosmos', 540, yS(m, 890), 'Chat history'),
      N('kv', 'keyvault', 720, yS(m, 890)),
      N('adf', 'datafactory', 900, yS(m, 890), 'Data Factory (ingest)')
    );
    m.edges.push(
      E('fw', 'app', 'traffic', 'web chat from campus'), E('app', 'apim'), E('apim', 'foundry'), E('app', 'search', 'traffic', 'retrieve'),
      E('teams', 'fd', 'traffic', 'Bot Service channel'), E('fd', 'app', 'private link', 'Private Link origin'),
      E('pe', 'foundry', 'private link'), E('pe', 'search', 'private link'), E('pe', 'storage', 'private link'), E('pe', 'cosmos', 'private link'), E('pe', 'kv', 'private link'), E('pe', 'adf', 'private link'), E('pe', 'docint', 'private link'),
      E('pe', 'pdns', 'traffic', 'A records'),
      E('sql', 'gw'), E('files', 'gw'), E('gw', 'router', 'traffic', 'outbound 443 only'),
      E('sp', 'search', 'traffic', 'indexer with ACLs'), E('entra', 'app', 'identity', 'SSO'), E('users', 'teams', 'identity'),
      E('foundry', 'law', 'logs'), E('apim', 'law', 'logs'), E('purview', 'storage', 'logs', 'classification')
    );
    return finish(m);
  }

  function mlops() {
    const m = platform({ spokeLabel: 'ML spoke: training, quality gates, serving' });
    m.nodes.push(
      N('aml', 'aml', 180, yS(m, 740), 'AML workspace + registry'),
      N('gpu', 'amlcompute', 360, yS(m, 740), 'Training cluster'),
      N('ep', 'amlendpoint', 540, yS(m, 740), 'Online endpoint (canary)'),
      N('apim', 'apim', 720, yS(m, 740)),
      N('app', 'appservice', 900, yS(m, 740), 'Consumer app'),
      N('pe', 'privateendpoint', 180, yS(m, 890), 'Private endpoints'),
      N('storage', 'storage', 360, yS(m, 890), 'Feature + training data'),
      N('acr', 'acr', 540, yS(m, 890)),
      N('kv', 'keyvault', 720, yS(m, 890)),
      N('ai', 'appinsights', 900, yS(m, 890), 'Model monitoring')
    );
    m.edges.push(
      E('fw', 'app', 'traffic', 'campus to app'), E('app', 'apim'), E('apim', 'ep', 'traffic', 'scoring'),
      E('aml', 'gpu', 'traffic', 'pipeline jobs'), E('gpu', 'pe', 'traffic', 'managed private endpoints'), E('aml', 'ep', 'traffic', 'deploy model'),
      E('pe', 'aml', 'private link'), E('pe', 'storage', 'private link'), E('pe', 'acr', 'private link'), E('pe', 'kv', 'private link'), E('pe', 'ep', 'private link'),
      E('pe', 'pdns', 'traffic', 'A records'), E('pipeline', 'aml', 'identity', 'train + gate (OIDC)'),
      E('ep', 'ai', 'logs', 'data collector'), E('aml', 'law', 'logs'), E('apim', 'law', 'logs'), E('entra', 'app', 'identity')
    );
    return finish(m);
  }

  function arcLocal() {
    const m = platform({ dy: 100, spokeLabel: 'Spoke: hybrid operations and DR', campusLabel: 'Company datacenter (Azure Local)' });
    m.nodes.push(
      N('local', 'azurelocal', 110, 235, 'Azure Local cluster'), N('sql', 'onpremsql', 240, 235), N('files', 'fileshare', 370, 235),
      N('arc', 'arc', 1550, 380 + 100 + 80, 'Azure Arc'),
      N('monitor', 'monitor', 1140, 380 + 100 + 80, 'Azure Monitor alerts'),
      N('vm', 'vm', 200, yS(m, 760), 'Jump-free admin VM'),
      N('bastion', 'bastion', 420, yS(m, 760)),
      N('storage', 'storage', 640, yS(m, 760), 'Off-site backup copies'),
      N('pe', 'privateendpoint', 640, yS(m, 900), 'Private endpoints')
    );
    // move security row nodes up one notch to make room for Arc and alerts in the same zone
    const sec = m.zones.find(z => z.id === 'z-sec'); sec.h = 300;
    m.zones.find(z => z.id === 'z-gov').y += 70; m.nodes.filter(n => ['policy', 'budget', 'aiact', 'purview', 'github', 'pipeline', 'pteam', 'wteam'].includes(n.id)).forEach(n => { n.y += 70; });
    m.zones.find(z => z.id === 'z-region').h += 70;
    m.edges.push(
      E('local', 'arc', 'sync', 'Arc resource bridge'), E('sql', 'arc', 'sync', 'Arc SQL'), E('files', 'arc', 'sync', 'Arc agent'),
      E('local', 'router'), E('arc', 'law', 'logs'), E('arc', 'defender', 'logs'), E('monitor', 'law', 'logs'),
      E('fw', 'bastion', 'traffic'), E('bastion', 'vm', 'traffic', 'RDP over TLS'), E('pe', 'storage', 'private link'), E('pe', 'pdns', 'traffic', 'A records'),
      E('vm', 'pe', 'traffic'), E('sql', 'backup', 'traffic', 'backup over ER'), E('entra', 'vm', 'identity', 'Entra sign-in')
    );
    m.nodes.find(n => n.id === 'aiact').label = 'AI system register';
    return finish(m);
  }

  function mutate(fn) { const m = baseline(); fn(m); return m; }
  const node = (m, id) => m.nodes.find(n => n.id === id);
  const drop = (m, id) => { m.nodes = m.nodes.filter(n => n.id !== id); m.edges = m.edges.filter(e => e.from !== id && e.to !== id); };

  const SCENARIOS = [
    { id: 'baseline', group: 'Blueprints', name: 'Secure AI landing zone (baseline)', description: 'Campus over ExpressRoute, hub with Azure Firewall, AI spoke with private endpoints, Entra ID with Conditional Access and PIM, logging to Sentinel, governance and backup.', build: baseline },
    { id: 'gpu-platform', group: 'Blueprints', name: 'GPU training platform (platform operations)', description: 'Data scientists order GPU capacity from the service catalog; the pipeline deploys an AML workspace with a scale-to-zero GPU cluster, datasets in ADLS and private endpoints.', build: gpuPlatform },
    { id: 'hybrid-chatbot', group: 'Blueprints', name: 'Hybrid RAG chatbot (Teams + company data)', description: 'Teams and web chat answer from SharePoint, campus SQL Server and file shares (via self-hosted IR over ExpressRoute) using Foundry models, AI Search and Cosmos DB.', build: hybridChatbot },
    { id: 'mlops', group: 'Blueprints', name: 'MLOps: training with quality gates', description: 'GitHub-driven pipeline trains on a GPU cluster, gates on model quality, registers and canary-deploys to a managed online endpoint behind the AI gateway.', build: mlops },
    { id: 'arc-local', group: 'Blueprints', name: 'Hybrid: Azure Arc + Azure Local', description: 'Company datacenter on Azure Local and Arc-enabled SQL/file servers governed by the same policies, Defender and monitoring as Azure; backups land in an immutable vault.', build: arcLocal },
    { id: 'forgot-firewall', group: 'Challenges', name: 'Challenge: the forgotten firewall', description: 'Someone removed Azure Firewall "to save cost". The agent now reaches the internet directly. Run the simulation.', build: () => mutate(m => { drop(m, 'fw'); m.edges.push(E('vpn', 'app'), E('agent', 'internet', 'traffic', 'direct egress')); node(m, 'internet').label = 'Internet'; m.nodes.push(N('mcp', 'mcpserver', 1780, 760, 'Unvetted MCP server')); m.edges.push(E('agent', 'mcp')); }) },
    { id: 'public-storage', group: 'Challenges', name: 'Challenge: storage left public', description: 'A developer opened the storage account for a quick test, kept the shared keys and there is no Deny policy. An attacker is scanning.', build: () => mutate(m => { Object.assign(node(m, 'storage').props, { publicNetworkAccess: 'Enabled', disableLocalAuth: false }); drop(m, 'policy'); m.nodes.push(N('attacker', 'attacker', 1780, 900)); }) },
    { id: 'no-mfa', group: 'Challenges', name: 'Challenge: identity without MFA', description: 'Conditional Access was never rolled out and admins hold permanent Owner rights.', build: () => mutate(m => { drop(m, 'ca'); drop(m, 'pim'); m.nodes.push(N('attacker', 'attacker', 1780, 125)); }) },
    { id: 'us-region', group: 'Challenges', name: 'Challenge: GDPR and data residency', description: 'The model was deployed in East US with a Global deployment because quota was free there. No allowed-regions policy.', build: () => mutate(m => { Object.assign(node(m, 'foundry').props, { region: 'eastus', deploymentType: 'Global' }); node(m, 'policy').props.allowedRegionsEU = false; drop(m, 'aiact'); }) },
    { id: 'blind', group: 'Challenges', name: 'Challenge: flying blind', description: 'Everything is private, but nobody looks at logs and the pipeline uses a stored secret.', build: () => mutate(m => { drop(m, 'law'); drop(m, 'sentinel'); drop(m, 'defender'); node(m, 'pipeline').props.oidc = false; }) },
    { id: 'blank', group: 'Start', name: 'Blank canvas', description: 'Start from scratch: drag components from the left.', build: () => ({ nodes: [], zones: [], edges: [] }) }
  ];

  window.Scenarios = { SCENARIOS, get: id => { const s = SCENARIOS.find(x => x.id === id); return s ? clone(s.build()) : null; } };
})();
