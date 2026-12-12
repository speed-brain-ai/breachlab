// Bicep generator, deployment-stack scripts, simulated deploy/destroy/rebuild and Azure CLI runner.
'use strict';

(function () {
  const core = window.SB.core;
  const { S, C, $, $$, esc, toast, sleep } = core;
  const bus = window.SB.bus;

  const sym = id => 'r_' + String(id).replace(/[^A-Za-z0-9]/g, '_');
  const q = s => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
  const inside = (z, n) => n.x >= z.x && n.x <= z.x + z.w && n.y >= z.y && n.y <= z.y + z.h;
  const isOn = v => v === true || v === 'Enabled';
  const pna = n => n.props.publicNetworkAccess === 'Enabled' ? "'Enabled'" : "'Disabled'";

  // private link metadata: groupId and DNS zones per kind
  const PL = {
    foundry: { group: 'account', zones: ['privatelink.cognitiveservices.azure.com', 'privatelink.openai.azure.com', 'privatelink.services.ai.azure.com'] },
    docintel: { group: 'account', zones: ['privatelink.cognitiveservices.azure.com'] },
    speech: { group: 'account', zones: ['privatelink.cognitiveservices.azure.com'] },
    aisearch: { group: 'searchService', zones: ['privatelink.search.windows.net'] },
    storage: { group: 'blob', zones: ['privatelink.blob.core.windows.net'] },
    keyvault: { group: 'vault', zones: ['privatelink.vaultcore.azure.net'] },
    cosmos: { group: 'Sql', zones: ['privatelink.documents.azure.com'] },
    acr: { group: 'registry', zones: ['privatelink.azurecr.io'] },
    aml: { group: 'amlworkspace', zones: ['privatelink.api.azureml.ms', 'privatelink.notebooks.azure.net'] },
    sql: { group: 'sqlServer', zones: ['privatelink.database.windows.net'] },
    postgres: { group: 'postgresqlServer', zones: ['privatelink.postgres.database.azure.com'] },
    redis: { group: 'redisCache', zones: ['privatelink.redis.cache.windows.net'] },
    datafactory: { group: 'dataFactory', zones: ['privatelink.datafactory.azure.net'] },
    eventhub: { group: 'namespace', zones: ['privatelink.servicebus.windows.net'] },
    servicebus: { group: 'namespace', zones: ['privatelink.servicebus.windows.net'] },
    appservice: { group: 'sites', zones: ['privatelink.azurewebsites.net'] }
  };
  // built-in role definition IDs for keyless access
  const ROLES = {
    foundry: ['5e0bd9bd-7b93-4f28-af87-19fc36ad61bd', 'Cognitive Services OpenAI User'],
    aisearch: ['1407120a-92aa-4202-b7e9-c0e197c71c8f', 'Search Index Data Reader'],
    storage: ['2a2b9908-6ea1-4ae2-8e65-a410df84e7d1', 'Storage Blob Data Reader'],
    keyvault: ['4633458b-17de-408a-b874-0445c86b69e6', 'Key Vault Secrets User'],
    acr: ['7f951dda-4ed3-4680-a7ca-43fe172d538d', 'AcrPull']
  };
  const GPU_SIZE = { 'NC24ads A100 v4': 'Standard_NC24ads_A100_v4', 'NC40ads H100 v5': 'Standard_NC40ads_H100_v5', 'ND96isr H100 v5': 'Standard_ND96isr_H100_v5', 'NV36ads A10 v5': 'Standard_NV36ads_A10_v5', 'NC4as T4 v3': 'Standard_NC4as_T4_v3' };
  const ADDR = cidr => /^\d+\.\d+\.\d+\.\d+\/\d+$/.test(cidr || '') ? cidr : '10.9.0.0/22';

  // ------------------------------------------------------------ analysis of the map
  function plan(model) {
    const nodes = model.nodes;
    const vnets = model.zones.filter(z => z.kind === 'vnet');
    const isHub = z => /hub|connectivity/i.test(z.label) || nodes.some(n => inside(z, n) && ['firewall', 'vpngw', 'bastion', 'dnsresolver'].includes(n.kind));
    let hub = vnets.find(isHub) || null;
    let spokes = vnets.filter(z => z !== hub);
    const needsNet = nodes.some(n => ['privateendpoint', 'vm', 'vmgpu', 'aks', 'containerapps', 'appservice'].includes(n.kind));
    const synthetic = [];
    if (!spokes.length && needsNet) { const z = { id: 'vnet-workload', kind: 'vnet', label: 'Workload VNet', x: -1e9, y: -1e9, w: 0, h: 0, props: { cidr: '10.1.0.0/22', egressViaFirewall: nodes.some(n => n.kind === 'firewall') } }; spokes = [z]; synthetic.push(z); }
    const vnetOf = n => vnets.find(z => inside(z, n)) || spokes[0] || hub;
    const peVnet = (() => { const pe = nodes.find(n => n.kind === 'privateendpoint'); const z = pe && vnets.find(v => inside(v, pe)); return z || spokes[0] || hub; })();
    const fw = nodes.find(n => n.kind === 'firewall');
    const law = nodes.find(n => n.kind === 'loganalytics');
    // private-link targets: kinds connected to a private endpoint node
    const peNodes = nodes.filter(n => n.kind === 'privateendpoint');
    const targets = [];
    model.edges.forEach(e => {
      const a = nodes.find(n => n.id === e.from), b = nodes.find(n => n.id === e.to);
      if (!a || !b) return;
      const pe = a.kind === 'privateendpoint' ? a : b.kind === 'privateendpoint' ? b : null, t = pe === a ? b : a;
      if (pe && PL[t.kind] && !targets.includes(t)) targets.push(t);
    });
    const zones = [...new Set(targets.flatMap(t => PL[t.kind].zones))];
    if (nodes.some(n => n.kind === 'privatedns') && !zones.length && peNodes.length) zones.push('privatelink.blob.core.windows.net');
    return { hub, spokes, vnets: (hub ? [hub] : []).concat(spokes), synthetic, vnetOf, peVnet, fw, law, targets, zones, peNodes };
  }
  function subnetsFor(z, P, model) {
    const hubSubnets = [['GatewaySubnet', 0], ['AzureFirewallSubnet', 1], ['AzureBastionSubnet', 2], ['snet-dns-inbound', 3, 'Microsoft.Network/dnsResolvers'], ['snet-dns-outbound', 4, 'Microsoft.Network/dnsResolvers']];
    if (z === P.hub) return hubSubnets;
    const ns = model.nodes.filter(n => inside(z, n) || z.x === -1e9);
    const out = [['snet-app', 0, ns.some(n => ['appservice', 'functions'].includes(n.kind)) ? 'Microsoft.Web/serverFarms' : null], ['snet-pe', 1], ['snet-compute', 2]];
    if (ns.some(n => ['containerapps', 'agentservice'].includes(n.kind))) out.push(['snet-agents', 3, 'Microsoft.App/environments']);
    return out;
  }
  const subnetRef = (vsym, name) => `resourceId('Microsoft.Network/virtualNetworks/subnets', ${vsym}.name, ${q(name)})`;

  // ------------------------------------------------------------ generator
  function generate(model, project) {
    model = model || S.model; project = project || S.project || { name: 'architecture' };
    const P = plan(model);
    const L = [];
    const push = (...x) => L.push(...x);
    const used = new Set(model.nodes.map(n => n.kind));
    const idx = {};
    const nameOf = (n, abbr, alnum) => { idx[abbr] = (idx[abbr] || 0) + 1; const i = idx[abbr] > 1 ? String(idx[abbr]) : ''; return alnum ? `'${abbr}\${prefix}\${suffix}${i}'` : `'${abbr}-\${prefix}-\${suffix}${i ? '-' + i : ''}'`; };
    push(`// ${project.name}`, `// Generated by ${window.SB.appName()} ${new Date().toISOString().slice(0, 10)} from the logical architecture map.`,
      `// Deploy as a deployment stack so the whole solution can be destroyed and rebuilt (see scripts/).`,
      `// Review before production use: SKUs, model versions and API versions change over time.`, '',
      `targetScope = 'resourceGroup'`, '',
      `@description('Short lowercase prefix for resource names (3-8 characters).')`, `@minLength(3)`, `@maxLength(8)`, `param prefix string = 'sbsim'`,
      `@description('Azure region (EU regions only for personal data).')`, `param location string = resourceGroup().location`,
      `@description('Deploy VPN/ExpressRoute gateways (30-45 minutes and hourly cost).')`, `param deployGateways bool = false`,
      `@description('Chat model deployment (adjust to a model and version available in your region).')`, `param chatModelName string = 'gpt-4.1-mini'`, `param chatModelVersion string = '2025-04-14'`, `param chatModelCapacity int = 50`,
      `@description('Admin user for Linux VMs (SSH key authentication only).')`, `param adminUsername string = 'azureuser'`, `@secure()`, `param adminSshPublicKey string = ''`,
      `param tags object = { project: ${q(project.name)}, 'managed-by': '${window.SB.appSlug()}' }`, '',
      `var suffix = take(uniqueString(resourceGroup().id), 6)`, '');

    // ---- network
    const vsym = z => 'vnet_' + String(z.id).replace(/[^A-Za-z0-9]/g, '_');
    let rt = null;
    if (P.fw && P.hub && P.spokes.some(z => z.props.egressViaFirewall)) rt = 'rt_spokes';
    P.vnets.forEach(z => {
      const cidr = ADDR(z.props.cidr);
      const subs = subnetsFor(z, P, model);
      const spokeRoute = rt && z !== P.hub && z.props.egressViaFirewall;
      push(`// ${z.label}`, `resource ${vsym(z)} 'Microsoft.Network/virtualNetworks@2024-05-01' = {`, `  name: ${nameOf(z, 'vnet')}`, `  location: location`, `  tags: tags`, `  properties: {`, `    addressSpace: { addressPrefixes: [ '${cidr}' ] }`, `    subnets: [`);
      subs.forEach(([nm, i, deleg]) => {
        push(`      {`, `        name: '${nm}'`, `        properties: {`, `          addressPrefix: cidrSubnet('${cidr}', 26, ${i})`);
        if (deleg) push(`          delegations: [ { name: 'delegation', properties: { serviceName: '${deleg}' } } ]`);
        if (spokeRoute && nm !== 'snet-pe') push(`          routeTable: { id: ${rt}.id }`);
        if (nm === 'snet-pe') push(`          privateEndpointNetworkPolicies: 'Enabled'`);
        push(`        }`, `      }`);
      });
      push(`    ]`, `  }`, `}`, '');
    });
    if (P.hub) P.spokes.forEach(z => {
      push(`resource peer_${vsym(z)}_hub 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings@2024-05-01' = {`, `  parent: ${vsym(z)}`, `  name: 'to-hub'`, `  properties: { remoteVirtualNetwork: { id: ${vsym(P.hub)}.id }, allowForwardedTraffic: true, allowVirtualNetworkAccess: true, useRemoteGateways: false }`, `}`,
        `resource peer_hub_${vsym(z)} 'Microsoft.Network/virtualNetworks/virtualNetworkPeerings@2024-05-01' = {`, `  parent: ${vsym(P.hub)}`, `  name: 'to-${String(z.id).replace(/[^A-Za-z0-9-]/g, '')}'`, `  properties: { remoteVirtualNetwork: { id: ${vsym(z)}.id }, allowForwardedTraffic: true, allowVirtualNetworkAccess: true, allowGatewayTransit: ${model.nodes.some(n => n.kind === 'vpngw') ? 'deployGateways' : 'false'} }`, `}`, '');
    });

    // ---- firewall
    const fwNode = P.fw;
    if (fwNode && P.hub) {
      const tier = fwNode.props.sku || 'Premium';
      push(`// ${fwNode.label}: all spoke egress is routed here (0.0.0.0/0)`,
        `resource pip_fw 'Microsoft.Network/publicIPAddresses@2024-05-01' = {`, `  name: ${nameOf(fwNode, 'pip-fw')}`, `  location: location`, `  sku: { name: 'Standard' }`, `  zones: [ '1', '2', '3' ]`, `  properties: { publicIPAllocationMethod: 'Static' }`, `}`,
        `resource fwpolicy 'Microsoft.Network/firewallPolicies@2024-05-01' = {`, `  name: ${nameOf(fwNode, 'afwp')}`, `  location: location`, `  properties: {`, `    sku: { tier: '${tier}' }`, `    threatIntelMode: 'Deny'`, tier === 'Premium' && fwNode.props.idps ? `    intrusionDetection: { mode: 'Deny' }` : `    // IDPS requires the Premium tier`, `  }`, `}`);
      if (fwNode.props.fqdnFiltering) push(
        `resource fwrules 'Microsoft.Network/firewallPolicies/ruleCollectionGroups@2024-05-01' = {`, `  parent: fwpolicy`, `  name: 'egress-allow-list'`, `  properties: {`, `    priority: 200`, `    ruleCollections: [`, `      {`, `        ruleCollectionType: 'FirewallPolicyFilterRuleCollection'`, `        name: 'approved-fqdns'`, `        priority: 210`, `        action: { type: 'Allow' }`, `        rules: [`, `          {`, `            ruleType: 'ApplicationRule'`, `            name: 'packages-and-tools'`, `            sourceAddresses: [ '10.0.0.0/8' ]`, `            protocols: [ { protocolType: 'Https', port: 443 } ]`, `            targetFqdns: [ 'pypi.org', 'files.pythonhosted.org', 'mcr.microsoft.com', '*.data.mcr.microsoft.com', 'developer.download.nvidia.com' ]`, `          }`, `        ]`, `      }`, `    ]`, `  }`, `}`);
      push(`resource firewall 'Microsoft.Network/azureFirewalls@2024-05-01' = {`, `  name: ${nameOf(fwNode, 'afw')}`, `  location: location`, `  zones: [ '1', '2', '3' ]`, `  properties: {`, `    sku: { name: 'AZFW_VNet', tier: '${tier}' }`, `    firewallPolicy: { id: fwpolicy.id }`, `    ipConfigurations: [ { name: 'ipconfig', properties: { subnet: { id: ${subnetRef(vsym(P.hub), 'AzureFirewallSubnet')} }, publicIPAddress: { id: pip_fw.id } } } ]`, `  }`, fwNode.props.fqdnFiltering ? `  dependsOn: [ fwrules ]` : '', `}`, '');
      if (rt) push(`resource ${rt} 'Microsoft.Network/routeTables@2024-05-01' = {`, `  name: ${nameOf(fwNode, 'rt-spokes')}`, `  location: location`, `  properties: {`, `    disableBgpRoutePropagation: true`, `    routes: [ { name: 'default-to-firewall', properties: { addressPrefix: '0.0.0.0/0', nextHopType: 'VirtualAppliance', nextHopIpAddress: firewall.properties.ipConfigurations[0].properties.privateIPAddress } } ]`, `  }`, `}`, '');
    }

    model.nodes.forEach(n => {
      const s = sym(n.id), z = P.vnetOf(n);
      const subnet = name => z ? subnetRef(vsym(z), name) : `''`;
      switch (n.kind) {
        case 'bastion': if (!P.hub) break; push(`resource pip_${s} 'Microsoft.Network/publicIPAddresses@2024-05-01' = {`, `  name: ${nameOf(n, 'pip-bas')}`, `  location: location`, `  sku: { name: 'Standard' }`, `  properties: { publicIPAllocationMethod: 'Static' }`, `}`, `resource ${s} 'Microsoft.Network/bastionHosts@2024-05-01' = {`, `  name: ${nameOf(n, 'bas')}`, `  location: location`, `  sku: { name: 'Standard' }`, `  properties: { ipConfigurations: [ { name: 'ipconfig', properties: { subnet: { id: ${subnetRef(vsym(P.hub), 'AzureBastionSubnet')} }, publicIPAddress: { id: pip_${s}.id } } } ] }`, `}`, ''); break;
        case 'vpngw': if (!P.hub) break; push(`// ${n.label}: optional, see deployGateways`, `resource pip_${s} 'Microsoft.Network/publicIPAddresses@2024-05-01' = if (deployGateways) {`, `  name: ${nameOf(n, 'pip-vgw')}`, `  location: location`, `  sku: { name: 'Standard' }`, `  zones: [ '1', '2', '3' ]`, `  properties: { publicIPAllocationMethod: 'Static' }`, `}`, `resource ${s} 'Microsoft.Network/virtualNetworkGateways@2024-05-01' = if (deployGateways) {`, `  name: ${nameOf(n, 'vgw')}`, `  location: location`, `  properties: {`, `    gatewayType: 'Vpn'`, `    vpnType: 'RouteBased'`, `    sku: { name: 'VpnGw1AZ', tier: 'VpnGw1AZ' }`, `    ipConfigurations: [ { name: 'ipconfig', properties: { subnet: { id: ${subnetRef(vsym(P.hub), 'GatewaySubnet')} }, publicIPAddress: { id: pip_${s}.id } } } ]`, `  }`, `}`, ''); break;
        case 'dnsresolver': if (!P.hub) break; push(`resource ${s} 'Microsoft.Network/dnsResolvers@2022-07-01' = {`, `  name: ${nameOf(n, 'dnspr')}`, `  location: location`, `  properties: { virtualNetwork: { id: ${vsym(P.hub)}.id } }`, `}`, `resource ${s}_in 'Microsoft.Network/dnsResolvers/inboundEndpoints@2022-07-01' = {`, `  parent: ${s}`, `  name: 'inbound'`, `  location: location`, `  properties: { ipConfigurations: [ { subnet: { id: ${subnetRef(vsym(P.hub), 'snet-dns-inbound')} } } ] }`, `}`, ''); break;
        case 'loganalytics': push(`resource ${s} 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {`, `  name: ${nameOf(n, 'log')}`, `  location: location`, `  tags: tags`, `  properties: { sku: { name: 'PerGB2018' }, retentionInDays: ${Math.max(30, Math.min(730, Number(n.props.retention) || 90))} }`, `}`, ''); break;
        case 'sentinel': if (!P.law) break; push(`resource ${s} 'Microsoft.SecurityInsights/onboardingStates@2024-03-01' = {`, `  scope: ${sym(P.law.id)}`, `  name: 'default'`, `  properties: {}`, `}`, ''); break;
        case 'appinsights': push(`resource ${s} 'Microsoft.Insights/components@2020-02-02' = {`, `  name: ${nameOf(n, 'appi')}`, `  location: location`, `  kind: 'web'`, `  properties: { Application_Type: 'web'${P.law ? `, WorkspaceResourceId: ${sym(P.law.id)}.id` : ''}, DisableLocalAuth: true }`, `}`, ''); break;
        case 'keyvault': push(`resource ${s} 'Microsoft.KeyVault/vaults@2023-07-01' = {`, `  name: ${nameOf(n, 'kv')}`, `  location: location`, `  tags: tags`, `  properties: {`, `    tenantId: subscription().tenantId`, `    sku: { family: 'A', name: 'standard' }`, `    enableRbacAuthorization: true`, `    enableSoftDelete: true`, n.props.purgeProtection ? `    enablePurgeProtection: true` : `    // purge protection disabled in the design`, `    publicNetworkAccess: ${pna(n)}`, `    networkAcls: { defaultAction: 'Deny', bypass: 'AzureServices' }`, `  }`, `}`, ''); break;
        case 'storage': push(`resource ${s} 'Microsoft.Storage/storageAccounts@2023-05-01' = {`, `  name: ${nameOf(n, 'st', true)}`, `  location: location`, `  tags: tags`, `  kind: 'StorageV2'`, `  sku: { name: 'Standard_ZRS' }`, `  properties: {`, `    minimumTlsVersion: 'TLS1_2'`, `    allowBlobPublicAccess: false`, `    allowSharedKeyAccess: ${n.props.disableLocalAuth ? 'false' : 'true'}`, `    publicNetworkAccess: ${pna(n)}`, `    isHnsEnabled: ${/adls|data lake|dataset|feature/i.test(n.label) ? 'true' : 'false'}`, `    networkAcls: { defaultAction: 'Deny', bypass: 'AzureServices' }`, `  }`, `}`, ''); break;
        case 'foundry': {
          const sku = n.props.deploymentType === 'Global' ? 'GlobalStandard' : n.props.deploymentType === 'Regional' ? 'Standard' : 'DataZoneStandard';
          const aifName = nameOf(n, 'aif');
          push(`resource ${s} 'Microsoft.CognitiveServices/accounts@2025-06-01' = {`, `  name: ${aifName}`, `  location: ${n.props.region && n.props.region !== 'germanywestcentral' ? q(n.props.region) : 'location'}`, `  tags: tags`, `  kind: 'AIServices'`, `  sku: { name: 'S0' }`, `  identity: { type: 'SystemAssigned' }`, `  properties: {`, `    customSubDomainName: ${aifName}`, `    allowProjectManagement: true`, `    publicNetworkAccess: ${pna(n)}`, `    disableLocalAuth: ${n.props.disableLocalAuth ? 'true' : 'false'}`, `    networkAcls: { defaultAction: 'Deny' }`, `  }`, `}`,
            `resource ${s}_project 'Microsoft.CognitiveServices/accounts/projects@2025-06-01' = {`, `  parent: ${s}`, `  name: '${String(project.name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'project'}'`, `  location: ${n.props.region && n.props.region !== 'germanywestcentral' ? q(n.props.region) : 'location'}`, `  identity: { type: 'SystemAssigned' }`, `  properties: {}`, `}`,
            `resource ${s}_chat 'Microsoft.CognitiveServices/accounts/deployments@2025-06-01' = {`, `  parent: ${s}`, `  name: chatModelName`, `  sku: { name: '${sku}', capacity: chatModelCapacity }`, `  properties: {`, `    model: { format: 'OpenAI', name: chatModelName, version: chatModelVersion }`, n.props.contentFilter ? `    raiPolicyName: 'Microsoft.DefaultV2'` : `    // content filter policy not set in the design`, `  }`, `}`, '');
          break;
        }
        case 'docintel': case 'speech': case 'contentsafety': {
          const kind = { docintel: 'FormRecognizer', speech: 'SpeechServices', contentsafety: 'ContentSafety' }[n.kind];
          const csName = nameOf(n, n.kind === 'docintel' ? 'di' : n.kind === 'speech' ? 'spch' : 'cs');
          push(`resource ${s} 'Microsoft.CognitiveServices/accounts@2025-06-01' = {`, `  name: ${csName}`, `  location: location`, `  kind: '${kind}'`, `  sku: { name: 'S0' }`, `  properties: { customSubDomainName: ${csName}, publicNetworkAccess: ${n.props.publicNetworkAccess ? pna(n) : "'Disabled'"}, disableLocalAuth: ${n.props.disableLocalAuth === false ? 'false' : 'true'} }`, `}`, '');
          break;
        }
        case 'aisearch': push(`resource ${s} 'Microsoft.Search/searchServices@2023-11-01' = {`, `  name: ${nameOf(n, 'srch')}`, `  location: location`, `  tags: tags`, `  sku: { name: 'standard' }`, `  identity: { type: 'SystemAssigned' }`, `  properties: {`, `    replicaCount: 1`, `    partitionCount: 1`, `    publicNetworkAccess: ${n.props.publicNetworkAccess === 'Enabled' ? "'enabled'" : "'disabled'"}`, `    disableLocalAuth: ${n.props.disableLocalAuth ? 'true' : 'false'}`, `    semanticSearch: 'standard'`, `  }`, `}`, ''); break;
        case 'cosmos': push(`resource ${s} 'Microsoft.DocumentDB/databaseAccounts@2024-05-15' = {`, `  name: ${nameOf(n, 'cosmos')}`, `  location: location`, `  kind: 'GlobalDocumentDB'`, `  properties: {`, `    databaseAccountOfferType: 'Standard'`, `    locations: [ { locationName: location, failoverPriority: 0, isZoneRedundant: false } ]`, `    capabilities: [ { name: 'EnableServerless' } ]`, `    disableLocalAuth: ${n.props.disableLocalAuth ? 'true' : 'false'}`, `    publicNetworkAccess: ${pna(n)}`, `  }`, `}`, ''); break;
        case 'acr': push(`resource ${s} 'Microsoft.ContainerRegistry/registries@2023-07-01' = {`, `  name: ${nameOf(n, 'acr', true)}`, `  location: location`, `  sku: { name: 'Premium' }`, `  properties: { adminUserEnabled: ${n.props.adminUser ? 'true' : 'false'}, publicNetworkAccess: ${pna(n)} }`, `}`, ''); break;
        case 'managedid': push(`resource ${s} 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {`, `  name: ${nameOf(n, 'id')}`, `  location: location`, `}`, ''); break;
        case 'appservice': case 'functions': {
          const fn = n.kind === 'functions';
          push(`resource plan_${s} 'Microsoft.Web/serverfarms@2023-12-01' = {`, `  name: ${nameOf(n, 'asp')}`, `  location: location`, `  kind: 'linux'`, `  sku: { name: '${fn ? 'EP1' : 'P0v3'}' }`, `  properties: { reserved: true }`, `}`,
            `resource ${s} 'Microsoft.Web/sites@2023-12-01' = {`, `  name: ${nameOf(n, fn ? 'func' : 'app')}`, `  location: location`, `  tags: tags`, `  kind: '${fn ? 'functionapp,linux' : 'app,linux'}'`, `  identity: { type: 'SystemAssigned' }`, `  properties: {`, `    serverFarmId: plan_${s}.id`, `    httpsOnly: true`, `    publicNetworkAccess: ${n.props.publicAccess === 'Enabled' ? "'Enabled'" : "'Disabled'"}`, n.props.vnetIntegration !== false && z ? `    virtualNetworkSubnetId: ${subnet('snet-app')}` : `    // no VNet integration`, `    siteConfig: { minTlsVersion: '1.2', ftpsState: 'Disabled', linuxFxVersion: '${fn ? 'PYTHON|3.11' : 'NODE|20-lts'}' }`, `  }`, z && n.props.vnetIntegration !== false ? `  dependsOn: [ ${vsym(z)} ]` : '', `}`, '');
          break;
        }
        case 'containerapps': case 'agentservice': {
          if (n.kind === 'agentservice') { push(`// ${n.label}: standard agent setup = capability host on the Foundry account with BYO Storage, AI Search and Cosmos DB,`, `// injected into the delegated subnet 'snet-agents'. Configure it with the Foundry agent setup templates.`, ''); break; }
          push(`resource env_${s} 'Microsoft.App/managedEnvironments@2024-03-01' = {`, `  name: ${nameOf(n, 'cae')}`, `  location: location`, `  properties: {`, z ? `    vnetConfiguration: { infrastructureSubnetId: ${subnet('snet-agents')}, internal: true }` : `    // no VNet`, `    workloadProfiles: [ { name: 'Consumption', workloadProfileType: 'Consumption' } ]`, `  }`, z ? `  dependsOn: [ ${vsym(z)} ]` : '', `}`,
            `resource ${s} 'Microsoft.App/containerApps@2024-03-01' = {`, `  name: ${nameOf(n, 'ca')}`, `  location: location`, `  identity: { type: 'SystemAssigned' }`, `  properties: {`, `    environmentId: env_${s}.id`, `    configuration: { ingress: { external: false, targetPort: 80 } }`, `    template: { containers: [ { name: 'agent', image: 'mcr.microsoft.com/k8se/quickstart:latest', resources: { cpu: json('0.5'), memory: '1Gi' } } ] }`, `  }`, `}`, '');
          break;
        }
        case 'vm': case 'vmgpu': {
          const size = n.kind === 'vmgpu' ? (GPU_SIZE[n.props.sku] || 'Standard_NC24ads_A100_v4') : 'Standard_D4s_v5';
          push(`resource nic_${s} 'Microsoft.Network/networkInterfaces@2024-05-01' = {`, `  name: ${nameOf(n, 'nic')}`, `  location: location`, `  properties: { ipConfigurations: [ { name: 'ipconfig', properties: { privateIPAllocationMethod: 'Dynamic', subnet: { id: ${subnet('snet-compute')} } } } ] }`, z ? `  dependsOn: [ ${vsym(z)} ]` : '', `}`,
            `resource ${s} 'Microsoft.Compute/virtualMachines@2024-07-01' = {`, `  name: ${nameOf(n, n.kind === 'vmgpu' ? 'vmgpu' : 'vm')}`, `  location: location`, `  identity: { type: 'SystemAssigned' }`, `  properties: {`, `    hardwareProfile: { vmSize: '${size}' }`, n.props.trustedLaunch !== false && n.kind === 'vm' ? `    securityProfile: { securityType: 'TrustedLaunch', uefiSettings: { secureBootEnabled: true, vTpmEnabled: true } }` : `    // GPU sizes: check Trusted Launch support for the chosen size`,
            `    storageProfile: { imageReference: { publisher: 'Canonical', offer: 'ubuntu-24_04-lts', sku: 'server', version: 'latest' }, osDisk: { createOption: 'FromImage', managedDisk: { storageAccountType: 'Premium_LRS' } } }`,
            `    osProfile: { computerName: '${String(n.id).replace(/[^A-Za-z0-9]/g, '').slice(0, 12) || 'vm'}', adminUsername: adminUsername, linuxConfiguration: { disablePasswordAuthentication: true, ssh: { publicKeys: [ { path: '/home/\${adminUsername}/.ssh/authorized_keys', keyData: adminSshPublicKey } ] } } }`,
            `    networkProfile: { networkInterfaces: [ { id: nic_${s}.id } ] }`, `  }`, `}`, '');
          break;
        }
        case 'aks': push(`resource ${s} 'Microsoft.ContainerService/managedClusters@2024-05-01' = {`, `  name: ${nameOf(n, 'aks')}`, `  location: location`, `  identity: { type: 'SystemAssigned' }`, `  properties: {`, `    dnsPrefix: 'aks-\${prefix}'`, `    disableLocalAccounts: ${n.props.localAccountsDisabled ? 'true' : 'false'}`, `    aadProfile: { managed: true, enableAzureRBAC: true }`, `    apiServerAccessProfile: { enablePrivateCluster: ${n.props.privateCluster ? 'true' : 'false'} }`, `    networkProfile: { networkPlugin: 'azure', networkPluginMode: 'overlay', networkPolicy: '${n.props.networkPolicy ? 'cilium' : 'none'}', networkDataplane: 'cilium', outboundType: '${rt ? 'userDefinedRouting' : 'loadBalancer'}' }`, `    agentPoolProfiles: [ { name: 'system', mode: 'System', count: 2, vmSize: 'Standard_D4s_v5', vnetSubnetID: ${subnet('snet-compute')} }${n.props.gpuPool ? `, { name: 'gpu', mode: 'User', count: 0, minCount: 0, maxCount: 2, enableAutoScaling: true, vmSize: 'Standard_NC24ads_A100_v4', vnetSubnetID: ${subnet('snet-compute')} }` : ''} ]`, `  }`, z ? `  dependsOn: [ ${vsym(z)} ]` : '', `}`, ''); break;
        case 'aml': {
          const sa = model.nodes.find(x => x.kind === 'storage'), kv = model.nodes.find(x => x.kind === 'keyvault'), ai = model.nodes.find(x => x.kind === 'appinsights'), acr = model.nodes.find(x => x.kind === 'acr');
          const iso = n.props.managedVnet === 'Allow internet outbound' ? 'AllowInternetOutbound' : n.props.managedVnet === 'Disabled' ? 'Disabled' : 'AllowOnlyApprovedOutbound';
          push(`resource ${s} 'Microsoft.MachineLearningServices/workspaces@2024-10-01' = {`, `  name: ${nameOf(n, 'mlw')}`, `  location: location`, `  identity: { type: 'SystemAssigned' }`, `  properties: {`, sa ? `    storageAccount: ${sym(sa.id)}.id` : `    // storageAccount: required - add a storage account to the map`, kv ? `    keyVault: ${sym(kv.id)}.id` : `    // keyVault: required - add a Key Vault to the map`, ai ? `    applicationInsights: ${sym(ai.id)}.id` : '', acr ? `    containerRegistry: ${sym(acr.id)}.id` : '', `    publicNetworkAccess: ${pna(n)}`, `    managedNetwork: { isolationMode: '${iso}' }`, `  }`, `}`, '');
          break;
        }
        case 'amlcompute': {
          const ws = model.nodes.find(x => x.kind === 'aml'); if (!ws) { push(`// ${n.label}: needs an Azure Machine Learning workspace on the map`, ''); break; }
          push(`resource ${s} 'Microsoft.MachineLearningServices/workspaces/computes@2024-10-01' = {`, `  parent: ${sym(ws.id)}`, `  name: 'gpu-cluster'`, `  location: location`, `  properties: {`, `    computeType: 'AmlCompute'`, `    properties: {`, `      vmSize: '${GPU_SIZE[n.props.sku] || 'Standard_NC24ads_A100_v4'}'`, `      vmPriority: 'Dedicated'`, `      scaleSettings: { minNodeCount: ${Math.max(0, Number(n.props.minNodes) || 0)}, maxNodeCount: ${Math.max(1, Number(n.props.maxNodes) || 4)}, nodeIdleTimeBeforeScaleDown: 'PT15M' }`, `      enableNodePublicIp: ${n.props.noPublicIp ? 'false' : 'true'}`, `    }`, `  }`, `}`, '');
          break;
        }
        case 'amlendpoint': {
          const ws = model.nodes.find(x => x.kind === 'aml'); if (!ws) { push(`// ${n.label}: needs an Azure Machine Learning workspace on the map`, ''); break; }
          push(`resource ${s} 'Microsoft.MachineLearningServices/workspaces/onlineEndpoints@2024-10-01' = {`, `  parent: ${sym(ws.id)}`, `  name: 'ep-\${suffix}'`, `  location: location`, `  identity: { type: 'SystemAssigned' }`, `  properties: { authMode: '${n.props.authMode === 'Key' ? 'Key' : 'AADToken'}', publicNetworkAccess: ${pna(n)} }`, `}`, '');
          break;
        }
        case 'postgres': push(`resource ${s} 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {`, `  name: ${nameOf(n, 'psql')}`, `  location: location`, `  sku: { name: 'Standard_D2ds_v5', tier: 'GeneralPurpose' }`, `  properties: {`, `    version: '16'`, `    storage: { storageSizeGB: 128 }`, `    authConfig: { activeDirectoryAuth: 'Enabled', passwordAuth: '${n.props.entraOnly ? 'Disabled' : 'Enabled'}', tenantId: subscription().tenantId }`, `    network: { publicNetworkAccess: ${pna(n)} }`, `  }`, `}`, ''); break;
        case 'redis': push(`resource ${s} 'Microsoft.Cache/redis@2024-03-01' = {`, `  name: ${nameOf(n, 'redis')}`, `  location: location`, `  properties: {`, `    sku: { name: 'Standard', family: 'C', capacity: 1 }`, `    minimumTlsVersion: '1.2'`, `    publicNetworkAccess: ${pna(n)}`, `    disableAccessKeyAuthentication: ${n.props.disableLocalAuth ? 'true' : 'false'}`, `  }`, `}`, ''); break;
        case 'datafactory': push(`resource ${s} 'Microsoft.DataFactory/factories@2018-06-01' = {`, `  name: ${nameOf(n, 'adf')}`, `  location: location`, `  identity: { type: 'SystemAssigned' }`, `  properties: { publicNetworkAccess: ${pna(n)} }`, `}`, ''); break;
        case 'eventhub': case 'servicebus': {
          const t = n.kind === 'eventhub' ? 'Microsoft.EventHub/namespaces@2024-01-01' : 'Microsoft.ServiceBus/namespaces@2022-10-01-preview';
          push(`resource ${s} '${t}' = {`, `  name: ${nameOf(n, n.kind === 'eventhub' ? 'evhns' : 'sbns')}`, `  location: location`, `  sku: { name: '${n.kind === 'eventhub' ? 'Standard' : 'Premium'}'${n.kind === 'servicebus' ? ', capacity: 1' : ''} }`, `  properties: { disableLocalAuth: ${n.props.disableLocalAuth ? 'true' : 'false'}, publicNetworkAccess: ${pna(n)} }`, `}`, '');
          break;
        }
        case 'backup': push(`resource ${s} 'Microsoft.RecoveryServices/vaults@2024-04-01' = {`, `  name: ${nameOf(n, 'rsv')}`, `  location: location`, `  sku: { name: 'RS0', tier: 'Standard' }`, `  properties: {`, `    publicNetworkAccess: 'Disabled'`, `    securitySettings: { immutabilitySettings: { state: '${n.props.immutable ? 'Unlocked' : 'Disabled'}' }, softDeleteSettings: { softDeleteState: '${n.props.softDelete ? 'Enabled' : 'Disabled'}', softDeleteRetentionPeriodInDays: 14 } }`, `  }`, `}`, ''); break;
        case 'natgw': push(`resource pip_${s} 'Microsoft.Network/publicIPAddresses@2024-05-01' = {`, `  name: ${nameOf(n, 'pip-nat')}`, `  location: location`, `  sku: { name: 'Standard' }`, `  properties: { publicIPAllocationMethod: 'Static' }`, `}`, `resource ${s} 'Microsoft.Network/natGateways@2024-05-01' = {`, `  name: ${nameOf(n, 'ng')}`, `  location: location`, `  sku: { name: 'Standard' }`, `  properties: { publicIpAddresses: [ { id: pip_${s}.id } ] }`, `}`, ''); break;
        case 'budget': push(`resource ${s} 'Microsoft.Consumption/budgets@2023-11-01' = {`, `  name: 'budget-\${prefix}'`, `  properties: {`, `    category: 'Cost'`, `    amount: ${Math.max(1, Number(n.props.monthly) || 1000)}`, `    timeGrain: 'Monthly'`, `    timePeriod: { startDate: '${new Date().toISOString().slice(0, 8)}01' }`, n.props.alerts ? `    notifications: { actual80: { enabled: true, operator: 'GreaterThan', threshold: 80, contactRoles: [ 'Owner' ] }, actual100: { enabled: true, operator: 'GreaterThan', threshold: 100, contactRoles: [ 'Owner' ] } }` : '', `  }`, `}`, ''); break;
        case 'policy': if (n.props.allowedRegionsEU) push(`// Azure Policy: in production assign the ALZ initiatives at management group scope (platform repo).`, `resource ${s} 'Microsoft.Authorization/policyAssignments@2024-04-01' = {`, `  name: 'allowed-locations-eu'`, `  properties: {`, `    displayName: 'Allowed locations: EU'`, `    policyDefinitionId: tenantResourceId('Microsoft.Authorization/policyDefinitions', 'e56962a6-4747-49cd-b67b-bf8b01975c4c')`, `    enforcementMode: '${n.props.effect === 'Audit' ? 'DoNotEnforce' : 'Default'}'`, `    parameters: { listOfAllowedLocations: { value: [ ${C.EU_REGIONS.map(r => `'${r}'`).join(', ')} ] } }`, `  }`, `}`, ''); break;
        default: {
          const scaffolded = ['privateendpoint', 'privatedns', 'firewall'];
          if (!scaffolded.includes(n.kind) && core.compOf(n).layer > 0 && window.Knowledge.get(n.kind) && window.Knowledge.get(n.kind).bicep) push(`// ${n.label} (${window.Knowledge.get(n.kind).bicep}): not generated in this version - use the Azure Verified Module for it.`);
        }
      }
    });

    // ---- private DNS zones + private endpoints
    if (P.zones.length) {
      push('', `// Private DNS zones (in production: central zones in the Connectivity subscription)`);
      P.zones.forEach((zname, i) => {
        push(`resource pdz${i} 'Microsoft.Network/privateDnsZones@2020-06-01' = {`, `  name: '${zname}'`, `  location: 'global'`, `}`);
        P.vnets.forEach(v => push(`resource pdz${i}_${vsym(v)} 'Microsoft.Network/privateDnsZones/virtualNetworkLinks@2020-06-01' = {`, `  parent: pdz${i}`, `  name: 'link-${String(v.id).replace(/[^A-Za-z0-9-]/g, '')}'`, `  location: 'global'`, `  properties: { registrationEnabled: false, virtualNetwork: { id: ${vsym(v)}.id } }`, `}`));
      });
      push('');
    }
    if (P.peVnet) P.targets.forEach(t => {
      const meta = PL[t.kind], s = 'pe_' + sym(t.id).slice(2);
      push(`resource ${s} 'Microsoft.Network/privateEndpoints@2024-05-01' = {`, `  name: 'pe-${String(t.id).replace(/[^A-Za-z0-9-]/g, '')}-\${suffix}'`, `  location: location`, `  properties: {`, `    subnet: { id: ${subnetRef(vsym(P.peVnet), 'snet-pe')} }`, `    privateLinkServiceConnections: [ { name: 'plsc', properties: { privateLinkServiceId: ${sym(t.id)}.id, groupIds: [ '${meta.group}' ] } } ]`, `  }`, `  dependsOn: [ ${vsym(P.peVnet)} ]`, `}`,
        `resource ${s}_dns 'Microsoft.Network/privateEndpoints/privateDnsZoneGroups@2024-05-01' = {`, `  parent: ${s}`, `  name: 'default'`, `  properties: { privateDnsZoneConfigs: [ ${meta.zones.map(zn => `{ name: '${zn.replace(/\./g, '-')}', properties: { privateDnsZoneId: pdz${P.zones.indexOf(zn)}.id } }`).join(', ')} ] }`, `}`, '');
    });

    // ---- keyless access: role assignments along traffic edges
    const principals = ['appservice', 'functions', 'containerapps', 'aml', 'vm', 'vmgpu'];
    const ra = [];
    model.edges.forEach(e => {
      const a = model.nodes.find(n => n.id === e.from), b = model.nodes.find(n => n.id === e.to);
      if (!a || !b) return;
      [[a, b], [b, a]].forEach(([src, dst]) => { if (principals.includes(src.kind) && ROLES[dst.kind]) ra.push([src, dst]); });
    });
    // app -> APIM -> Foundry: the gateway's identity calls the model; keep the app's direct grants explicit
    if (ra.length) push(`// Keyless access: data-plane roles for managed identities (no keys or connection strings)`);
    ra.forEach(([src, dst]) => {
      const [rid, rname] = ROLES[dst.kind];
      push(`resource ra_${sym(src.id).slice(2)}_${sym(dst.id).slice(2)} 'Microsoft.Authorization/roleAssignments@2022-04-01' = {`, `  name: guid(${sym(dst.id)}.id, ${sym(src.id)}.id, '${rid}')`, `  scope: ${sym(dst.id)}`, `  properties: {`, `    description: '${rname}'`, `    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '${rid}')`, `    principalId: ${sym(src.id)}.identity.principalId`, `    principalType: 'ServicePrincipal'`, `  }`, `}`);
    });

    // ---- diagnostic settings to Log Analytics
    if (P.law) {
      const diag = model.nodes.filter(n => ['foundry', 'keyvault', 'aisearch'].includes(n.kind));
      if (fwNode && P.hub) diag.push({ id: '__fw', kind: 'firewall', label: fwNode.label });
      if (diag.length) push('', `// Diagnostic settings: every hop logs to Log Analytics`);
      diag.forEach(n => push(`resource diag_${n.id === '__fw' ? 'firewall' : sym(n.id).slice(2)} 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {`, `  name: 'to-log-analytics'`, `  scope: ${n.id === '__fw' ? 'firewall' : sym(n.id)}`, `  properties: { workspaceId: ${sym(P.law.id)}.id, logs: [ { categoryGroup: 'allLogs', enabled: true } ], metrics: [ { category: 'AllMetrics', enabled: true } ] }`, `}`));
    }

    push('', `output resourceGroupName string = resourceGroup().name`);
    const main = L.filter((x, i) => !(x === '' && L[i - 1] === '')).join('\n') + '\n';
    return { main, plan: P };
  }

  function files(project) {
    project = project || S.project || { name: 'architecture', repo: { name: 'architecture' } };
    const st = (S.settings || {});
    const rg = st.azResourceGroup || 'rg-' + (project.repo && project.repo.name || 'sbsim');
    const stack = st.azStack || 'stack-' + (project.repo && project.repo.name || 'sbsim');
    const loc = st.azLocation || 'germanywestcentral';
    const { main } = generate(S.model, project);
    const param = `using './main.bicep'\n\nparam prefix = 'sbsim'\nparam location = '${loc}'\nparam deployGateways = false\n// param adminSshPublicKey = '<ssh-rsa ...>'  // only needed when the map contains VMs\n`;
    const ps = (body) => `# Generated by ${window.SB.appName()} - requires Azure CLI 2.61+ and 'az login'\nparam(\n  [string]$ResourceGroup = '${rg}',\n  [string]$Location = '${loc}',\n  [string]$Stack = '${stack}'\n)\n$ErrorActionPreference = 'Stop'\n${body}\n`;
    const sh = (body) => `#!/usr/bin/env bash\n# Generated by ${window.SB.appName()} - requires Azure CLI 2.61+ and 'az login'\nset -euo pipefail\nRG="\${RG:-${rg}}"\nLOCATION="\${LOCATION:-${loc}}"\nSTACK="\${STACK:-${stack}}"\nHERE="$(cd "$(dirname "$0")" && pwd)"\n${body}\n`;
    const deployPs = ps(`$here = Split-Path -Parent $MyInvocation.MyCommand.Path\naz group create --name $ResourceGroup --location $Location --output none\naz stack group create --name $Stack --resource-group $ResourceGroup \`\n  --template-file "$here/../main.bicep" --parameters "$here/../main.bicepparam" \`\n  --action-on-unmanage deleteAll --deny-settings-mode none --yes`);
    const whatifPs = ps(`$here = Split-Path -Parent $MyInvocation.MyCommand.Path\naz group create --name $ResourceGroup --location $Location --output none\naz deployment group what-if --resource-group $ResourceGroup --template-file "$here/../main.bicep" --parameters "$here/../main.bicepparam"`);
    const destroyPs = ps(`# Deletes every resource the stack manages, then the stack itself.\naz stack group delete --name $Stack --resource-group $ResourceGroup --action-on-unmanage deleteAll --yes`);
    const rebuildPs = ps(`$here = Split-Path -Parent $MyInvocation.MyCommand.Path\n$sw = [Diagnostics.Stopwatch]::StartNew()\n& "$here/destroy.ps1" -ResourceGroup $ResourceGroup -Stack $Stack\n& "$here/deploy.ps1" -ResourceGroup $ResourceGroup -Location $Location -Stack $Stack\nWrite-Host ("Rebuild finished in {0:n1} minutes" -f $sw.Elapsed.TotalMinutes)`);
    const workflow = `name: infrastructure\n\non:\n  workflow_dispatch:\n    inputs:\n      action:\n        description: what-if, deploy or destroy\n        type: choice\n        options: [what-if, deploy, destroy]\n        default: what-if\n  push:\n    branches: [main]\n    paths: ['infra/**']\n\npermissions:\n  id-token: write\n  contents: read\n\njobs:\n  infra:\n    runs-on: ubuntu-latest\n    environment: production\n    env:\n      RG: ${rg}\n      LOCATION: ${loc}\n      STACK: ${stack}\n    steps:\n      - uses: actions/checkout@v4\n      - uses: azure/login@v2\n        with:\n          client-id: \${{ vars.AZURE_CLIENT_ID }}\n          tenant-id: \${{ vars.AZURE_TENANT_ID }}\n          subscription-id: \${{ vars.AZURE_SUBSCRIPTION_ID }}\n      - name: What-if\n        if: \${{ github.event_name == 'push' || inputs.action == 'what-if' }}\n        run: bash infra/scripts/whatif.sh\n      - name: Deploy stack\n        if: \${{ inputs.action == 'deploy' }}\n        run: bash infra/scripts/deploy.sh\n      - name: Destroy stack\n        if: \${{ inputs.action == 'destroy' }}\n        run: bash infra/scripts/destroy.sh\n`;
    return [
      { path: 'infra/main.bicep', content: main },
      { path: 'infra/main.bicepparam', content: param },
      { path: 'infra/scripts/deploy.ps1', content: deployPs },
      { path: 'infra/scripts/whatif.ps1', content: whatifPs },
      { path: 'infra/scripts/destroy.ps1', content: destroyPs },
      { path: 'infra/scripts/rebuild.ps1', content: rebuildPs },
      { path: 'infra/scripts/deploy.sh', content: sh(`az group create --name "$RG" --location "$LOCATION" --output none\naz stack group create --name "$STACK" --resource-group "$RG" --template-file "$HERE/../main.bicep" --parameters "$HERE/../main.bicepparam" --action-on-unmanage deleteAll --deny-settings-mode none --yes`) },
      { path: 'infra/scripts/whatif.sh', content: sh(`az group create --name "$RG" --location "$LOCATION" --output none\naz deployment group what-if --resource-group "$RG" --template-file "$HERE/../main.bicep" --parameters "$HERE/../main.bicepparam"`) },
      { path: 'infra/scripts/destroy.sh', content: sh(`az stack group delete --name "$STACK" --resource-group "$RG" --action-on-unmanage deleteAll --yes`) },
      { path: '.github/workflows/infrastructure.yml', content: workflow }
    ];
  }

  // snippet for the technical sheet of one node
  function snippet(n) {
    try {
      const { main } = generate(S.model);
      const s = sym(n.id);
      const lines = main.split('\n'); const out = [];
      for (let i = 0; i < lines.length; i++) {
        if (new RegExp(`^resource (\\w+_)?${s}(_\\w+)? `).test(lines[i]) || new RegExp(`^resource pe_${s.slice(2)}\\b`).test(lines[i])) {
          let depth = 0;
          for (let j = i; j < lines.length; j++) { out.push(lines[j]); depth += (lines[j].match(/\{/g) || []).length - (lines[j].match(/\}/g) || []).length; if (depth <= 0 && j > i - 1 && lines[j].trim() === '}') { i = j; break; } }
          out.push('');
        }
      }
      if (!out.length) { const kb = window.Knowledge.get(n.kind); return kb && kb.bicep ? `// ${n.label}: ${kb.bicep}\n// Not generated by the simulator; deploy with the matching Azure Verified Module.` : ''; }
      return out.join('\n').trim();
    } catch (e) { return '// generator error: ' + e.message; }
  }

  // ------------------------------------------------------------ simulated deploy / destroy
  const TIER = k => ({ campus: -1 }[k]) ?? (['vnet', 'nsg', 'natgw', 'ddos', 'managedid', 'loganalytics', 'budget', 'policy'].includes(k) ? 1 : ['firewall', 'bastion', 'vpngw', 'expressroute', 'vwan', 'dnsresolver', 'privatedns', 'appinsights', 'sentinel', 'keyvault', 'storage', 'acr', 'backup', 'defender'].includes(k) ? 2 : ['foundry', 'aisearch', 'cosmos', 'sql', 'postgres', 'redis', 'aml', 'docintel', 'speech', 'contentsafety', 'datafactory', 'eventhub', 'servicebus', 'databricks', 'fabric', 'purview'].includes(k) ? 3 : ['appservice', 'functions', 'containerapps', 'aks', 'vm', 'vmgpu', 'vmss', 'apim', 'amlcompute', 'agentservice', 'amlendpoint', 'logicapps', 'aci', 'batch', 'staticweb', 'appgw', 'frontdoor', 'lb'].includes(k) ? 4 : ['privateendpoint'].includes(k) ? 5 : null);
  // typical durations in minutes (illustrative, they vary by region and size)
  const DUR = { firewall: 7, bastion: 6, vpngw: 30, expressroute: 2, apim: 35, aks: 9, aml: 3, amlcompute: 2, amlendpoint: 12, foundry: 2, aisearch: 4, cosmos: 5, sql: 6, postgres: 8, redis: 15, vm: 3, vmgpu: 6, appservice: 2, containerapps: 5, keyvault: 1, storage: 1, privateendpoint: 1.5, privatedns: 0.5, dnsresolver: 3, loganalytics: 1, vnet: 0.5, databricks: 6, fabric: 3 };
  function deployPlan() {
    const items = S.model.nodes.map(n => ({ n, tier: TIER(n.kind) })).filter(x => x.tier != null && core.compOf(x.n).layer > 0);
    const zones = S.model.zones.filter(z => z.kind === 'vnet').map(z => ({ z, tier: 1 }));
    return { items, zones };
  }
  let busy = false;
  function consoleOpen(title, html) {
    $('#consoleTitle').textContent = title; $('#consoleBody').innerHTML = html; $('#console').classList.remove('hidden');
  }
  async function simulateDeploy(mode) {
    if (busy) return; busy = true;
    if (S.level !== 'logical') await window.SB.levels.go('logical');
    if (S.mode !== 'topology') await core.setMode('topology');
    core.stopAnimations();
    const tok = S.token;
    const { items } = deployPlan();
    const tiers = [1, 2, 3, 4, 5];
    const name = { 1: 'Foundation: network, identity, logging', 2: 'Shared services: firewall, DNS, vault, storage', 3: 'Data and AI services', 4: 'Compute, gateways, apps', 5: 'Private endpoints and DNS records' };
    const rows = tiers.map(t => ({ t, items: items.filter(x => x.tier === t) })).filter(r => r.items.length);
    consoleOpen(mode === 'destroy' ? 'Destroy deployment stack (simulated)' : mode === 'rebuild' ? 'Destroy + rebuild deployment stack (simulated)' : 'Deploy deployment stack (simulated)',
      `<div class="sim-grid"><div><div class="steps" id="dsteps"></div></div><div><div class="kpis" id="dkpis"></div><div class="charts" style="margin-top:10px"><div class="chart-card"><h4>Deployment timeline</h4><div class="sub">typical durations, illustrative; tiers run in parallel inside</div><div id="dgantt"></div></div><div class="chart-card"><h4>Log</h4><div class="log" id="dlog"></div></div></div></div></div>`);
    const log = m => { const l = $('#dlog'); if (l) { l.textContent += m + '\n'; l.scrollTop = 1e9; } };
    const kpi = (t, v, cls) => `<div class="kpi ${cls || ''}"><div class="kv">${v}</div><div class="kl">${t}</div></div>`;
    const stepHtml = (id, t, d) => `<div class="step" id="${id}"><div class="si"></div><div><div class="st">${esc(t)}</div><div class="sd">${esc(d)}</div></div><div class="stime"></div></div>`;
    const setStep = (id, cls, time) => { const e = $('#' + id); if (!e) return; e.className = 'step ' + cls; e.querySelector('.si').textContent = cls === 'ok' ? '✓' : cls === 'fail' ? '✕' : ''; if (time != null) e.querySelector('.stime').textContent = time; };
    const tasks = [];
    let clock = 0;
    async function destroy() {
      $('#dsteps').insertAdjacentHTML('beforeend', stepHtml('ds-0', 'az stack group delete --action-on-unmanage deleteAll', 'Deletes every managed resource in reverse dependency order'));
      setStep('ds-0', 'run');
      log('$ az stack group delete --name stack --resource-group rg --action-on-unmanage deleteAll --yes');
      for (const r of rows.slice().reverse()) {
        for (const x of r.items) {
          if (tok !== S.token) return false;
          const g = core.nodeEl(x.n.id); if (g) { g.classList.add('breached'); setTimeout(() => { g.classList.remove('breached'); g.classList.add('veiled'); }, 260); }
          log(`  deleted  ${x.n.kind.padEnd(16)} ${x.n.label}`);
          await sleep(90);
        }
        const t = Math.max(...r.items.map(x => (DUR[x.n.kind] || 1) * 0.6));
        tasks.push({ name: 'delete: ' + name[r.t].split(':')[0], start: clock, end: clock + t, color: '#ff6b6b' }); clock += t;
        window.Charts.gantt($('#dgantt'), { tasks, unit: 'm' });
      }
      core.els.edges.forEach(g => g.classList.add('veiled'));
      setStep('ds-0', 'ok', clock.toFixed(0) + ' min');
      log('Stack deleted. Resource group is empty; nothing keeps costing money.');
      return true;
    }
    async function deploy() {
      core.els.nodes.forEach((g, id) => { const n = core.nodeById(id); if (n && TIER(n.kind) != null && core.compOf(n).layer > 0) g.classList.add('veiled'); });
      core.els.edges.forEach(g => g.classList.add('veiled'));
      await sleep(300);
      log('$ az stack group create --template-file infra/main.bicep --action-on-unmanage deleteAll --deny-settings-mode none');
      rows.forEach(r => $('#dsteps').insertAdjacentHTML('beforeend', stepHtml('dt-' + r.t, name[r.t], r.items.map(x => x.n.label).join(', '))));
      const start = clock;
      for (const r of rows) {
        if (tok !== S.token) return false;
        setStep('dt-' + r.t, 'run');
        for (const x of r.items) {
          const g = core.nodeEl(x.n.id); if (g) g.classList.remove('veiled');
          log(`  created  ${x.n.kind.padEnd(16)} ${x.n.label}${x.n.kind === 'vpngw' ? '  (skipped: deployGateways = false)' : ''}`);
          await sleep(130);
        }
        const t = Math.max(...r.items.map(x => x.n.kind === 'vpngw' ? 0.2 : (DUR[x.n.kind] || 1)));
        tasks.push({ name: name[r.t].split(':')[0], start: clock, end: clock + t, color: '#2ad8ca' }); clock += t;
        window.Charts.gantt($('#dgantt'), { tasks, unit: 'm' });
        setStep('dt-' + r.t, 'ok', t.toFixed(1) + ' min');
        await sleep(200);
      }
      for (const [id, g] of core.els.edges) { if (tok !== S.token) return false; g.classList.remove('veiled'); core.animateDraw(id); await sleep(18); }
      const slow = items.slice().sort((a, b) => (DUR[b.n.kind] || 1) - (DUR[a.n.kind] || 1))[0];
      log(`Deployment stack succeeded: ${items.length} resources, critical path ${(clock - start).toFixed(0)} min.`);
      if (slow && (DUR[slow.n.kind] || 1) >= 10) log(`Slowest resource: ${slow.n.label} (~${DUR[slow.n.kind]} min)${slow.n.kind === 'apim' ? ' - the v2 tiers of API Management deploy much faster than Developer/Premium' : ''}.`);
      return clock - start;
    }
    try {
      $('#dkpis').innerHTML = kpi('resources in stack', items.length) + kpi('tiers', rows.length) + kpi('gateways', S.model.nodes.some(n => n.kind === 'vpngw') ? 'param off' : 'none');
      if (mode === 'destroy' || mode === 'rebuild') { if ((await destroy()) === false) return; await sleep(600); }
      if (mode === 'deploy' || mode === 'rebuild') {
        const t = await deploy(); if (t === false) return;
        const total = mode === 'rebuild' ? clock : t;
        $('#dkpis').innerHTML += kpi(mode === 'rebuild' ? 'destroy + rebuild' : 'deployment time', total.toFixed(0) + ' min', total <= 45 ? 'good' : 'warn');
        window.SB.project && window.SB.project.recordSim(mode === 'rebuild' ? 'Destroy + rebuild' : 'Deployment', { 'deploy.minutes': total }, true, `${items.length} resources`);
        core.banner('ok', mode === 'rebuild' ? `Rebuilt from code in ~${total.toFixed(0)} minutes` : `Deployed ${items.length} resources in ~${t.toFixed(0)} minutes`, 'Same Bicep, same result: the deployment stack owns every resource, so destroy and rebuild are one command each.');
      } else {
        core.banner('ok', 'Environment destroyed', 'All resources managed by the stack were deleted. Rebuild with one command whenever you need it again.');
        setTimeout(() => { core.els.nodes.forEach(g => g.classList.remove('veiled')); core.els.edges.forEach(g => g.classList.remove('veiled')); }, 4500);
      }
      setTimeout(() => core.banner(null), 6000);
    } finally { busy = false; }
  }

  // ------------------------------------------------------------ Bicep viewer + Azure CLI
  function showBicep() {
    const fs = files();
    $('#modalCard').className = 'modal-card xwide';
    $('#modalCard').innerHTML = `<h2>Bicep and scripts</h2><div class="muted" style="margin-bottom:10px">Generated from the logical map. Deployed as an Azure deployment stack: <code>deploy</code> creates or updates, <code>destroy</code> removes everything the stack owns, <code>rebuild</code> does both. Review SKUs, model and API versions before production use.</div>
      <div class="seg" style="display:inline-flex;flex-wrap:wrap;margin-bottom:8px">${fs.map((f, i) => `<button data-f="${i}" class="${i ? '' : 'on'}">${esc(f.path.replace('infra/', ''))}</button>`).join('')}</div>
      <pre class="code" id="bicepView" style="max-height:56vh">${esc(fs[0].content)}</pre>
      <div class="actions"><button id="b-copy">Copy</button><button id="b-save">Save main.bicep…</button><button data-act="az-run">Run with Azure CLI…</button><button id="b-close" class="primary">Close</button></div>`;
    $$('#modalCard [data-f]').forEach(b => b.onclick = () => { $$('#modalCard [data-f]').forEach(x => x.classList.remove('on')); b.classList.add('on'); $('#bicepView').textContent = fs[+b.dataset.f].content; });
    $('#b-copy').onclick = () => navigator.clipboard.writeText($('#bicepView').textContent).then(() => toast('Copied.', 'good'));
    $('#b-save').onclick = async () => { const p = await window.host.saveFile(fs[0].content, 'main.bicep', [{ name: 'Bicep', extensions: ['bicep'] }]); if (p) toast('Saved ' + p, 'good'); };
    $('#b-close').onclick = core.closeModal;
    $('#modal').classList.remove('hidden');
  }
  async function azDialog() {
    S.settings = await window.host.getSettings();
    const chk = await window.host.azCheck();
    $('#modalCard').className = 'modal-card wide';
    $('#modalCard').innerHTML = `<h2>Run with Azure CLI</h2><div class="muted" style="margin-bottom:10px;line-height:1.5">Runs the generated deployment-stack commands on this computer with your <code>az login</code> session. Deploy and destroy ask for confirmation. Resource group <b>${esc(S.settings.azResourceGroup || 'rg-sbsim-demo')}</b>, stack <b>${esc(S.settings.azStack || 'stack-sbsim')}</b>, location <b>${esc(S.settings.azLocation || 'germanywestcentral')}</b> (change in Settings).</div>
      <div class="card" style="margin-bottom:10px">${chk.ok ? '✓ ' + esc(chk.message) : '✕ ' + esc(chk.message)}</div>
      <div class="row"><button data-az="whatif" ${chk.ok ? '' : 'disabled'}>What-if (no changes)</button><button data-az="deploy" class="primary" ${chk.ok ? '' : 'disabled'}>Deploy stack</button><button data-az="destroy" class="danger" ${chk.ok ? '' : 'disabled'}>Destroy stack</button></div>
      <div class="log" id="azlog" style="margin-top:12px;min-height:160px;max-height:46vh"></div>
      <div class="actions"><button id="az-close">Close</button></div>`;
    $('#az-close').onclick = core.closeModal;
    $$('#modalCard [data-az]').forEach(b => b.onclick = async () => {
      $$('#modalCard [data-az]').forEach(x => { x.disabled = true; });
      const l = $('#azlog'); l.textContent = '';
      try { const r = await window.host.azRun({ action: b.dataset.az, files: files(), project: (S.project && S.project.repo && S.project.repo.name) || 'sbsim' }); l.textContent += `\n[exit ${r.code}] ${r.cancelled ? 'cancelled' : ''}\n`; }
      catch (err) { l.textContent += '\nERROR: ' + err.message; }
      finally { $$('#modalCard [data-az]').forEach(x => { x.disabled = false; }); }
    });
    $('#modal').classList.remove('hidden');
  }
  window.host.onAzOutput && window.host.onAzOutput(chunk => { const l = $('#azlog'); if (l) { l.textContent += chunk; l.scrollTop = 1e9; } });

  Object.assign(core.ACTIONS, {
    bicep: showBicep,
    'deploy-sim': () => simulateDeploy('deploy'),
    'destroy-sim': () => simulateDeploy('destroy'),
    'rebuild-sim': () => simulateDeploy('rebuild'),
    'az-run': azDialog
  });
  $('#consoleClose').onclick = () => $('#console').classList.add('hidden');
  $('#consoleMax').onclick = () => $('#console').classList.toggle('max');

  window.SB.bicep = { generate, files, snippet, simulateDeploy, plan, consoleOpen };
})();
