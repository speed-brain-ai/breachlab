// Component catalog: every building block the user can drag onto the canvas.
// layer: 0 = external/campus, 1..8 = bottom-up architecture layers (see LAYERS).
// pillars: which cross-cutting concerns the component contributes to.
'use strict';

const LAYERS = [
  { id: 0, name: 'External, campus and SaaS', short: 'Campus / SaaS' },
  { id: 1, name: 'EU regions and datacenters', short: 'Regions' },
  { id: 2, name: 'Network', short: 'Network' },
  { id: 3, name: 'Compute and data', short: 'Compute & data' },
  { id: 4, name: 'AI services', short: 'AI services' },
  { id: 5, name: 'Application landing zones', short: 'App landing zones' },
  { id: 6, name: 'Platform landing zone', short: 'Platform LZ' },
  { id: 7, name: 'Management groups', short: 'Management groups' },
  { id: 8, name: 'Tenant: Microsoft Entra ID', short: 'Tenant' }
];

const PILLARS = [
  { id: 'cost', name: 'Cost and FinOps', color: '#7fa3e6' },
  { id: 'gov', name: 'Governance', color: '#ffa94d' },
  { id: 'sec', name: 'Security', color: '#2ad8ca' },
  { id: 'data', name: 'EU data protection', color: '#b48be8' },
  { id: 'people', name: 'People and DevOps', color: '#f472b6' }
];

const CATEGORIES = {
  external: { name: 'Campus, users and SaaS', color: '#6b7280' },
  hybrid: { name: 'Hybrid and on-premises', color: '#c2410c' },
  identity: { name: 'Identity', color: '#0ea5e9' },
  governance: { name: 'Governance and cost', color: '#8b5cf6' },
  security: { name: 'Security and monitoring', color: '#0d9488' },
  network: { name: 'Network', color: '#16a34a' },
  compute: { name: 'Compute and containers', color: '#2563eb' },
  integration: { name: 'Integration', color: '#0891b2' },
  data: { name: 'Data and analytics', color: '#4f46e5' },
  ai: { name: 'AI and machine learning', color: '#c026d3' },
  devops: { name: 'People and DevOps', color: '#db2777' },
  custom: { name: 'Custom', color: '#64748b' },
  zone: { name: 'Containers (scopes)', color: '#475569' }
};

const EU_REGIONS = ['germanywestcentral', 'germanynorth', 'swedencentral', 'westeurope', 'northeurope', 'francecentral', 'italynorth', 'polandcentral', 'spaincentral', 'switzerlandnorth', 'norwayeast'];
const ALL_REGIONS = [...EU_REGIONS, 'eastus', 'eastus2', 'westus3', 'uksouth', 'japaneast', 'australiaeast'];
const GPU_SKUS = ['NC24ads A100 v4', 'NC40ads H100 v5', 'ND96isr H100 v5', 'NV36ads A10 v5', 'NC4as T4 v3'];

// prop types: bool, select(options), number, text
const P = {
  publicAccess: { key: 'publicNetworkAccess', label: 'Public network access', type: 'select', options: ['Disabled', 'Enabled'], def: 'Disabled' },
  localAuth: { key: 'disableLocalAuth', label: 'Disable API keys (Entra only)', type: 'bool', def: true },
  region: { key: 'region', label: 'Region', type: 'select', options: ALL_REGIONS, def: 'germanywestcentral' },
  mi: { key: 'managedIdentity', label: 'Uses managed identity', type: 'bool', def: true },
  noPublicIp: { key: 'publicIp', label: 'Public IP address', type: 'bool', def: false }
};

const COMPONENTS = [
  // ---- external / campus / SaaS (layer 0)
  { kind: 'users', label: 'Employees', cat: 'external', layer: 0, icon: 'users', pillars: ['people'], keywords: ['Users'], props: [{ key: 'location', label: 'Location', type: 'select', options: ['Campus', 'Remote'], def: 'Campus' }] },
  { kind: 'internet', label: 'Internet', cat: 'external', layer: 0, icon: 'globe', pillars: [], keywords: ['Internet'], props: [] },
  { kind: 'attacker', label: 'Threat actor', cat: 'external', layer: 0, icon: 'skull', pillars: ['sec'], keywords: [], props: [] },
  { kind: 'adds', label: 'Active Directory (campus)', cat: 'external', layer: 0, icon: 'building', pillars: ['sec', 'people'], keywords: ['Active-Directory', 'Domain'], props: [] },
  { kind: 'campusdns', label: 'Campus DNS', cat: 'external', layer: 0, icon: 'dns', pillars: [], keywords: ['DNS'], props: [{ key: 'forwarders', label: 'Conditional forwarders to Azure', type: 'bool', def: true }] },
  { kind: 'router', label: 'Campus edge router', cat: 'external', layer: 0, icon: 'router', pillars: [], keywords: ['Local-Network-Gateway', 'Connections'], props: [] },
  { kind: 'mcpserver', label: 'External tool / MCP server', cat: 'external', layer: 0, icon: 'plug', pillars: [], keywords: [], props: [{ key: 'trusted', label: 'Vetted and allow-listed', type: 'bool', def: false }] },
  { kind: 'teams', label: 'Microsoft Teams', cat: 'external', layer: 0, icon: 'chat', pillars: ['people'], keywords: ['Teams'], props: [] },
  { kind: 'sharepoint', label: 'SharePoint Online', cat: 'external', layer: 0, icon: 'share', pillars: ['data'], keywords: ['SharePoint'], props: [{ key: 'permissionTrimming', label: 'Security trimming in RAG', type: 'bool', def: true }] },
  { kind: 'servicenow', label: 'Service catalog / ITSM', cat: 'external', layer: 0, icon: 'ticket', pillars: ['people', 'gov'], keywords: [], props: [{ key: 'approval', label: 'Approval workflow', type: 'bool', def: true }] },

  // ---- hybrid / on-premises
  { kind: 'onpremsql', label: 'SQL Server (campus)', cat: 'hybrid', layer: 0, icon: 'dbtower', pillars: ['data'], keywords: ['SQL-Server'], props: [{ key: 'arcEnabled', label: 'Arc-enabled', type: 'bool', def: true }, { key: 'tde', label: 'Transparent data encryption', type: 'bool', def: true }] },
  { kind: 'fileshare', label: 'File server (campus)', cat: 'hybrid', layer: 0, icon: 'folder', pillars: ['data'], keywords: ['File'], props: [{ key: 'arcEnabled', label: 'Arc-enabled', type: 'bool', def: true }] },
  { kind: 'datagateway', label: 'Data gateway / self-hosted IR', cat: 'hybrid', layer: 0, icon: 'bridge', pillars: ['sec'], keywords: ['Data-Gateway', 'Integration-Runtime'], props: [{ key: 'outboundOnly', label: 'Outbound 443 only (no inbound)', type: 'bool', def: true }] },
  { kind: 'azurelocal', label: 'Azure Local cluster', cat: 'hybrid', layer: 1, icon: 'rack', pillars: ['data', 'cost'], keywords: ['Azure-Stack-HCI', 'Azure-Local'], props: [{ key: 'nodes', label: 'Cluster nodes', type: 'number', def: 3 }, { key: 'gpu', label: 'GPU partitioning', type: 'bool', def: false }] },
  { kind: 'arc', label: 'Azure Arc', cat: 'hybrid', layer: 6, icon: 'arc', pillars: ['gov', 'sec'], keywords: ['Azure-Arc', 'Arc-Machines'], props: [{ key: 'policyEnforced', label: 'Azure Policy applied to Arc servers', type: 'bool', def: true }, { key: 'defenderForServers', label: 'Defender for Servers', type: 'bool', def: true }] },

  // ---- identity (layer 8)
  { kind: 'entra', label: 'Microsoft Entra ID', cat: 'identity', layer: 8, icon: 'idcard', pillars: ['sec', 'people'], keywords: ['Entra-ID', 'Azure-Active-Directory', 'Microsoft-Entra-ID'], props: [{ key: 'sync', label: 'Directory sync', type: 'select', options: ['Cloud Sync', 'Connect Sync', 'None (cloud only)'], def: 'Cloud Sync' }, { key: 'authMethod', label: 'Sign-in method', type: 'select', options: ['Password hash sync', 'Pass-through', 'Federation'], def: 'Password hash sync' }] },
  { kind: 'ca', label: 'Conditional Access', cat: 'identity', layer: 8, icon: 'lockcheck', pillars: ['sec'], keywords: ['Conditional-Access'], props: [{ key: 'mfa', label: 'MFA strength', type: 'select', options: ['Phishing-resistant', 'Standard MFA', 'Off'], def: 'Phishing-resistant' }, { key: 'deviceCompliance', label: 'Require compliant device', type: 'bool', def: true }] },
  { kind: 'pim', label: 'Privileged Identity Mgmt', cat: 'identity', layer: 8, icon: 'clockkey', pillars: ['sec', 'people'], keywords: ['Identity-Governance', 'Privileged'], props: [{ key: 'approval', label: 'Approval required', type: 'bool', def: true }] },
  { kind: 'managedid', label: 'Managed identity', cat: 'identity', layer: 3, icon: 'key', pillars: ['sec'], keywords: ['Managed-Identities'], props: [] },

  // ---- governance & cost (layers 6/7)
  { kind: 'policy', label: 'Azure Policy', cat: 'governance', layer: 7, icon: 'gavel', pillars: ['gov', 'data'], keywords: ['Policy'], props: [{ key: 'denyPublic', label: 'Deny public network access', type: 'bool', def: true }, { key: 'allowedRegionsEU', label: 'Allowed regions: EU only', type: 'bool', def: true }, { key: 'allowedGpuSkus', label: 'Allowed GPU SKUs only', type: 'bool', def: true }, { key: 'effect', label: 'Mode', type: 'select', options: ['Deny', 'Audit'], def: 'Deny' }] },
  { kind: 'budget', label: 'Budget and cost alerts', cat: 'governance', layer: 6, icon: 'coin', pillars: ['cost'], keywords: ['Cost-Management', 'Budgets'], props: [{ key: 'monthly', label: 'Monthly budget (EUR)', type: 'number', def: 5000 }, { key: 'alerts', label: 'Alerts at 80/100%', type: 'bool', def: true }] },
  { kind: 'purview', label: 'Microsoft Purview', cat: 'governance', layer: 6, icon: 'tag', pillars: ['data', 'gov'], keywords: ['Purview'], props: [{ key: 'labels', label: 'Sensitivity labels enforced', type: 'bool', def: true }] },
  { kind: 'aiact', label: 'EU AI Act register', cat: 'governance', layer: 7, icon: 'doc', pillars: ['gov', 'data'], keywords: [], props: [{ key: 'riskAssessed', label: 'Risk class assessed', type: 'bool', def: true }, { key: 'dpia', label: 'DPIA done (GDPR Art. 35)', type: 'bool', def: true }] },

  // ---- security & monitoring (layer 6)
  { kind: 'defender', label: 'Defender for Cloud', cat: 'security', layer: 6, icon: 'shield', pillars: ['sec'], keywords: ['Microsoft-Defender-for-Cloud', 'Security-Center'], props: [{ key: 'aiThreatProtection', label: 'AI threat protection', type: 'bool', def: true }] },
  { kind: 'sentinel', label: 'Microsoft Sentinel', cat: 'security', layer: 6, icon: 'eye', pillars: ['sec'], keywords: ['Sentinel'], props: [] },
  { kind: 'loganalytics', label: 'Log Analytics', cat: 'security', layer: 6, icon: 'chart', pillars: ['sec', 'gov'], keywords: ['Log-Analytics'], props: [{ key: 'retention', label: 'Retention (days)', type: 'number', def: 90 }] },
  { kind: 'appinsights', label: 'Application Insights', cat: 'security', layer: 6, icon: 'bulb', pillars: ['people'], keywords: ['Application-Insights'], props: [] },
  { kind: 'monitor', label: 'Azure Monitor alerts', cat: 'security', layer: 6, icon: 'gauge', pillars: ['sec', 'people'], keywords: ['Monitor', 'Alerts'], props: [] },
  { kind: 'keyvault', label: 'Key Vault', cat: 'security', layer: 3, icon: 'vault', pillars: ['sec', 'data'], keywords: ['Key-Vaults'], props: [P.publicAccess, { key: 'purgeProtection', label: 'Purge protection', type: 'bool', def: true }, P.region] },
  { kind: 'backup', label: 'Backup vault (Recovery Services)', cat: 'security', layer: 6, icon: 'backup', pillars: ['sec', 'data'], keywords: ['Recovery-Services', 'Backup'], props: [{ key: 'immutable', label: 'Immutable vault', type: 'bool', def: true }, { key: 'softDelete', label: 'Soft delete', type: 'bool', def: true }] },

  // ---- network (layer 2)
  { kind: 'expressroute', label: 'ExpressRoute circuit', cat: 'network', layer: 2, icon: 'tunnel', pillars: ['sec', 'cost'], keywords: ['ExpressRoute-Circuits'], props: [{ key: 'encryption', label: 'MACsec / IPsec over ER', type: 'bool', def: true }] },
  { kind: 'vpngw', label: 'VPN gateway', cat: 'network', layer: 2, icon: 'lockline', pillars: ['sec'], keywords: ['Virtual-Network-Gateways', 'VPN'], props: [] },
  { kind: 'vwan', label: 'Virtual WAN hub', cat: 'network', layer: 2, icon: 'hub', pillars: ['cost'], keywords: ['Virtual-WANs'], props: [{ key: 'secured', label: 'Secured hub (Firewall Manager)', type: 'bool', def: true }] },
  { kind: 'firewall', label: 'Azure Firewall', cat: 'network', layer: 2, icon: 'wall', pillars: ['sec'], keywords: ['Firewalls'], props: [{ key: 'sku', label: 'SKU', type: 'select', options: ['Premium', 'Standard', 'Basic'], def: 'Premium' }, { key: 'fqdnFiltering', label: 'FQDN allow-list for egress', type: 'bool', def: true }, { key: 'idps', label: 'IDPS + TLS inspection', type: 'bool', def: true }] },
  { kind: 'privateendpoint', label: 'Private endpoint', cat: 'network', layer: 2, icon: 'plugin', pillars: ['sec'], keywords: ['Private-Endpoint', 'Private-Link'], props: [] },
  { kind: 'privatedns', label: 'Private DNS zones', cat: 'network', layer: 2, icon: 'dns', pillars: ['sec'], keywords: ['DNS-Zones', 'Private-DNS'], props: [{ key: 'zones', label: 'Zones', type: 'text', def: 'privatelink.openai/cognitiveservices/services.ai, search, blob, vaultcore' }] },
  { kind: 'dnsresolver', label: 'DNS Private Resolver', cat: 'network', layer: 2, icon: 'dns', pillars: [], keywords: ['DNS-Private-Resolver'], props: [] },
  { kind: 'bastion', label: 'Azure Bastion', cat: 'network', layer: 2, icon: 'tower', pillars: ['sec'], keywords: ['Bastions'], props: [] },
  { kind: 'appgw', label: 'Application Gateway WAF', cat: 'network', layer: 2, icon: 'shieldwall', pillars: ['sec'], keywords: ['Application-Gateways', 'Web-Application-Firewall'], props: [{ key: 'wafMode', label: 'WAF mode', type: 'select', options: ['Prevention', 'Detection', 'Off'], def: 'Prevention' }] },
  { kind: 'frontdoor', label: 'Front Door', cat: 'network', layer: 2, icon: 'door', pillars: ['sec'], keywords: ['Front-Door'], props: [{ key: 'waf', label: 'WAF policy attached', type: 'bool', def: true }] },
  { kind: 'lb', label: 'Load Balancer', cat: 'network', layer: 2, icon: 'balance', pillars: [], keywords: ['Load-Balancers'], props: [{ key: 'internal', label: 'Internal (private frontend)', type: 'bool', def: true }] },
  { kind: 'natgw', label: 'NAT Gateway', cat: 'network', layer: 2, icon: 'natout', pillars: [], keywords: ['NAT'], props: [] },
  { kind: 'ddos', label: 'DDoS Protection', cat: 'network', layer: 2, icon: 'shieldbolt', pillars: ['sec', 'cost'], keywords: ['DDoS'], props: [] },
  { kind: 'nsg', label: 'Network security group', cat: 'network', layer: 2, icon: 'grid', pillars: ['sec'], keywords: ['Network-Security-Groups'], props: [{ key: 'denyInternetInbound', label: 'Deny internet inbound', type: 'bool', def: true }] },

  // ---- compute (layer 3)
  { kind: 'appservice', label: 'App Service (chat UI)', cat: 'compute', layer: 3, icon: 'window', pillars: [], keywords: ['App-Services'], props: [{ key: 'publicAccess', label: 'Public access', type: 'select', options: ['Disabled', 'Enabled'], def: 'Disabled' }, { key: 'vnetIntegration', label: 'VNet integration', type: 'bool', def: true }, P.mi, P.region] },
  { kind: 'containerapps', label: 'Container Apps (agent)', cat: 'compute', layer: 3, icon: 'cube', pillars: [], keywords: ['Container-Apps'], props: [P.mi, P.region] },
  { kind: 'functions', label: 'Azure Functions', cat: 'compute', layer: 3, icon: 'bolt', pillars: [], keywords: ['Function-Apps'], props: [P.mi] },
  { kind: 'vm', label: 'Virtual machine', cat: 'compute', layer: 3, icon: 'monitor', pillars: [], keywords: ['Virtual-Machine'], props: [P.noPublicIp, { key: 'trustedLaunch', label: 'Trusted launch', type: 'bool', def: true }, P.mi, P.region] },
  { kind: 'vmgpu', label: 'GPU virtual machine', cat: 'compute', layer: 3, icon: 'gpu', pillars: ['cost'], keywords: ['Virtual-Machine'], props: [{ key: 'sku', label: 'GPU SKU', type: 'select', options: GPU_SKUS, def: 'NC24ads A100 v4' }, { key: 'count', label: 'Instances', type: 'number', def: 1 }, P.noPublicIp, P.mi, P.region] },
  { kind: 'vmss', label: 'VM scale set', cat: 'compute', layer: 3, icon: 'monitors', pillars: ['cost'], keywords: ['VM-Scale-Sets'], props: [P.noPublicIp, P.mi] },
  { kind: 'aks', label: 'AKS cluster', cat: 'compute', layer: 3, icon: 'wheel', pillars: ['people'], keywords: ['Kubernetes-Services'], props: [{ key: 'privateCluster', label: 'Private API server', type: 'bool', def: true }, { key: 'localAccountsDisabled', label: 'Entra RBAC only (no local accounts)', type: 'bool', def: true }, { key: 'networkPolicy', label: 'Network policies', type: 'bool', def: true }, { key: 'gpuPool', label: 'GPU node pool', type: 'bool', def: false }, P.region] },
  { kind: 'aci', label: 'Container Instances', cat: 'compute', layer: 3, icon: 'box', pillars: [], keywords: ['Container-Instances'], props: [{ key: 'vnetInjected', label: 'Deployed into VNet', type: 'bool', def: true }] },
  { kind: 'acr', label: 'Container Registry', cat: 'compute', layer: 3, icon: 'boxes', pillars: ['sec'], keywords: ['Container-Registries'], props: [P.publicAccess, { key: 'adminUser', label: 'Admin user enabled', type: 'bool', def: false }, P.region] },
  { kind: 'batch', label: 'Azure Batch', cat: 'compute', layer: 3, icon: 'squares', pillars: ['cost'], keywords: ['Batch'], props: [P.publicAccess] },
  { kind: 'staticweb', label: 'Static Web Apps', cat: 'compute', layer: 3, icon: 'webpage', pillars: [], keywords: ['Static-Apps'], props: [] },

  // ---- integration (layer 3)
  { kind: 'datafactory', label: 'Data Factory', cat: 'integration', layer: 3, icon: 'factory', pillars: ['data'], keywords: ['Data-Factories'], props: [P.publicAccess, { key: 'managedVnet', label: 'Managed VNet integration runtime', type: 'bool', def: true }] },
  { kind: 'logicapps', label: 'Logic Apps', cat: 'integration', layer: 3, icon: 'flow', pillars: ['people'], keywords: ['Logic-Apps'], props: [P.mi] },
  { kind: 'eventhub', label: 'Event Hubs', cat: 'integration', layer: 3, icon: 'fan', pillars: [], keywords: ['Event-Hubs'], props: [P.publicAccess, P.localAuth] },
  { kind: 'servicebus', label: 'Service Bus', cat: 'integration', layer: 3, icon: 'queue', pillars: [], keywords: ['Service-Bus'], props: [P.publicAccess, P.localAuth] },
  { kind: 'eventgrid', label: 'Event Grid', cat: 'integration', layer: 3, icon: 'dotgrid', pillars: [], keywords: ['Event-Grid'], props: [] },

  // ---- data (layer 3)
  { kind: 'storage', label: 'Storage account', cat: 'data', layer: 3, icon: 'storage', pillars: ['data'], keywords: ['Storage-Accounts'], props: [P.publicAccess, { key: 'disableLocalAuth', label: 'Disable shared keys', type: 'bool', def: true }, { key: 'cmk', label: 'Customer-managed keys', type: 'bool', def: false }, P.region] },
  { kind: 'cosmos', label: 'Cosmos DB', cat: 'data', layer: 3, icon: 'db', pillars: ['data'], keywords: ['Azure-Cosmos-DB'], props: [P.publicAccess, P.localAuth, P.region] },
  { kind: 'sql', label: 'Azure SQL', cat: 'data', layer: 3, icon: 'db', pillars: ['data'], keywords: ['SQL-Database'], props: [P.publicAccess, { key: 'entraOnly', label: 'Entra-only authentication', type: 'bool', def: true }, P.region] },
  { kind: 'postgres', label: 'PostgreSQL Flexible Server', cat: 'data', layer: 3, icon: 'db', pillars: ['data'], keywords: ['PostgreSQL'], props: [P.publicAccess, { key: 'entraOnly', label: 'Entra-only authentication', type: 'bool', def: true }, P.region] },
  { kind: 'redis', label: 'Azure Cache for Redis', cat: 'data', layer: 3, icon: 'cache', pillars: ['cost'], keywords: ['Cache-Redis', 'Redis'], props: [P.publicAccess, { key: 'disableLocalAuth', label: 'Disable access keys (Entra)', type: 'bool', def: true }] },
  { kind: 'fabric', label: 'Microsoft Fabric', cat: 'data', layer: 3, icon: 'layers', pillars: ['data', 'cost'], keywords: ['Fabric'], props: [{ key: 'privateLink', label: 'Tenant Private Link', type: 'bool', def: true }] },
  { kind: 'databricks', label: 'Azure Databricks', cat: 'data', layer: 3, icon: 'stack', pillars: ['data'], keywords: ['Databricks'], props: [P.publicAccess, { key: 'noPublicIp', label: 'Secure cluster connectivity (no public IP)', type: 'bool', def: true }] },

  // ---- AI and ML (layer 4)
  { kind: 'foundry', label: 'Microsoft Foundry', cat: 'ai', layer: 4, icon: 'spark', pillars: ['data'], keywords: ['AI-Studio', 'Foundry', 'Azure-AI-Foundry'], props: [P.publicAccess, P.localAuth, { key: 'deploymentType', label: 'Model deployment type', type: 'select', options: ['Data Zone EU', 'Regional', 'Global'], def: 'Data Zone EU' }, { key: 'contentFilter', label: 'Content Safety + Prompt Shields', type: 'bool', def: true }, P.region] },
  { kind: 'agentservice', label: 'Foundry Agent Service', cat: 'ai', layer: 4, icon: 'robot', pillars: [], keywords: ['Agent'], props: [{ key: 'vnetInjection', label: 'VNet injection (standard setup)', type: 'bool', def: true }] },
  { kind: 'aisearch', label: 'Azure AI Search', cat: 'ai', layer: 4, icon: 'search', pillars: ['data'], keywords: ['Cognitive-Search', 'AI-Search', 'Search'], props: [P.publicAccess, P.localAuth, P.region] },
  { kind: 'apim', label: 'API Management (AI gateway)', cat: 'ai', layer: 4, icon: 'gateway', pillars: ['cost', 'sec'], keywords: ['API-Management'], props: [{ key: 'entraAuth', label: 'Entra auth per app', type: 'bool', def: true }, { key: 'tokenLimit', label: 'Token limit policy', type: 'bool', def: true }, { key: 'logging', label: 'Prompt/usage logging', type: 'bool', def: true }] },
  { kind: 'contentsafety', label: 'AI Content Safety', cat: 'ai', layer: 4, icon: 'filter', pillars: ['sec'], keywords: ['Content-Safety'], props: [] },
  { kind: 'docintel', label: 'Document Intelligence', cat: 'ai', layer: 4, icon: 'docscan', pillars: ['data'], keywords: ['Form-Recognizer', 'Document-Intelligence'], props: [P.publicAccess, P.localAuth] },
  { kind: 'speech', label: 'AI Speech', cat: 'ai', layer: 4, icon: 'wave', pillars: ['people'], keywords: ['Speech'], props: [P.publicAccess, P.localAuth] },
  { kind: 'aml', label: 'Azure Machine Learning', cat: 'ai', layer: 4, icon: 'flask', pillars: ['people', 'gov'], keywords: ['Machine-Learning'], props: [P.publicAccess, { key: 'managedVnet', label: 'Managed VNet isolation', type: 'select', options: ['Allow only approved outbound', 'Allow internet outbound', 'Disabled'], def: 'Allow only approved outbound' }, P.region] },
  { kind: 'amlcompute', label: 'AML GPU compute cluster', cat: 'ai', layer: 4, icon: 'gpu', pillars: ['cost'], keywords: ['Machine-Learning', 'Compute'], props: [{ key: 'sku', label: 'VM size', type: 'select', options: GPU_SKUS, def: 'NC24ads A100 v4' }, { key: 'minNodes', label: 'Min nodes (0 = scale to zero)', type: 'number', def: 0 }, { key: 'maxNodes', label: 'Max nodes', type: 'number', def: 4 }, { key: 'noPublicIp', label: 'No public IP', type: 'bool', def: true }] },
  { kind: 'amlendpoint', label: 'Managed online endpoint', cat: 'ai', layer: 4, icon: 'target', pillars: ['people'], keywords: ['Machine-Learning'], props: [P.publicAccess, { key: 'authMode', label: 'Auth mode', type: 'select', options: ['Entra token', 'Key'], def: 'Entra token' }] },

  // ---- people & devops (layer 5)
  { kind: 'pipeline', label: 'CI/CD pipeline (IaC)', cat: 'devops', layer: 5, icon: 'pipeline', pillars: ['people', 'gov'], keywords: ['DevOps', 'Pipelines'], props: [{ key: 'oidc', label: 'Workload identity federation (no secrets)', type: 'bool', def: true }, { key: 'iac', label: 'Tool', type: 'select', options: ['Bicep (AVM)', 'Terraform (AVM)', 'Manual portal'], def: 'Bicep (AVM)' }] },
  { kind: 'github', label: 'GitHub repo (source of truth)', cat: 'devops', layer: 5, icon: 'branch', pillars: ['people', 'gov'], keywords: [], props: [{ key: 'branchProtection', label: 'Branch protection + reviews', type: 'bool', def: true }, { key: 'secretScanning', label: 'Secret scanning', type: 'bool', def: true }] },
  { kind: 'platformteam', label: 'Platform team', cat: 'devops', layer: 5, icon: 'team', pillars: ['people'], keywords: [], props: [] },
  { kind: 'workloadteam', label: 'AI workload team', cat: 'devops', layer: 5, icon: 'team', pillars: ['people'], keywords: [], props: [] },
  // your own building block: name, type, icon, colour, layer, description and free properties are set per box
  { kind: 'custom', label: 'Custom box', cat: 'custom', layer: 4, icon: 'cube', pillars: [], keywords: ['custom', 'own', 'eigene'], props: [] }
];

// Containers (scopes). Nodes inside a container's rectangle belong to it.
const ZONES = [
  { kind: 'tenant', label: 'Entra tenant', layer: 8, color: '#0ea5e9', props: [] },
  { kind: 'mg', label: 'Management group', layer: 7, color: '#8b5cf6', props: [{ key: 'archetype', label: 'Archetype', type: 'select', options: ['Intermediate root', 'Platform', 'Corp', 'Online', 'Sandbox', 'Decommissioned'], def: 'Corp' }] },
  { kind: 'subscription', label: 'Subscription', layer: 5, color: '#e0b84a', props: [{ key: 'purpose', label: 'Purpose', type: 'select', options: ['AI workload prod', 'AI workload nonprod', 'Connectivity', 'Management', 'Identity', 'Security', 'Sandbox'], def: 'AI workload prod' }] },
  { kind: 'rg', label: 'Resource group', layer: 5, color: '#94a3b8', props: [] },
  { kind: 'region', label: 'Azure region', layer: 1, color: '#2ad8ca', props: [P.region] },
  { kind: 'vnet', label: 'Virtual network', layer: 2, color: '#22c55e', props: [{ key: 'cidr', label: 'Address space', type: 'text', def: '10.1.0.0/22' }, { key: 'egressViaFirewall', label: 'Default route 0.0.0.0/0 to firewall', type: 'bool', def: true }] },
  { kind: 'subnet', label: 'Subnet', layer: 2, color: '#4ade80', props: [{ key: 'cidr', label: 'Prefix', type: 'text', def: '10.1.0.0/26' }] },
  { kind: 'campus', label: 'Corporate campus', layer: 0, color: '#9ca3af', props: [] }
];

const COMP_BY_KIND = Object.fromEntries(COMPONENTS.map(c => [c.kind, c]));
const ZONE_BY_KIND = Object.fromEntries(ZONES.map(z => [z.kind, z]));

const EDGE_KINDS = ['traffic', 'private link', 'peering', 'identity', 'logs', 'sync'];

function defaultProps(defs) {
  const o = {};
  (defs || []).forEach(p => { o[p.key] = p.def; });
  return o;
}

window.Catalog = { LAYERS, PILLARS, CATEGORIES, COMPONENTS, ZONES, COMP_BY_KIND, ZONE_BY_KIND, EDGE_KINDS, EU_REGIONS, GPU_SKUS, defaultProps };
