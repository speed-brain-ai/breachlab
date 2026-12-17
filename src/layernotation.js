// Layer notations: ArchiMate and C4 stacked on top of the Azure map.
// Catalog (layers, element types, relationship kinds), notation symbols as SVG,
// model helpers and the local layer rules that find missing connections.
// Pure functions without DOM access, so the unit tests can load this file in Node.
//
// Model: model.lx = { nodes: [], edges: [], links: [] }
//   node  { id, layer, type, name, desc, tech, x, y }
//   edge  { id, from, to, kind, label }            relationship inside one layer
//   link  { id, from, to, kind }                   cross-layer: from = element in the upper layer,
//                                                  to = element in the layer below or an Azure node id
// The Azure map (model.nodes / zones / edges) is the bottom layer: ArchiMate "Technology", C4 "Deployment".
'use strict';

(function (root) {
  // ------------------------------------------------------------------ notations and layers
  const NOTATIONS = {
    none: { id: 'none', name: 'None', short: 'None', layers: [] },
    archimate: { id: 'archimate', name: 'ArchiMate 3.2', short: 'ArchiMate', layers: ['am-strategy', 'am-business', 'am-application'], bottom: 'Technology' },
    c4: { id: 'c4', name: 'C4 model', short: 'C4', layers: ['c4-context', 'c4-container', 'c4-component', 'c4-code'], bottom: 'Deployment' }
  };

  // down: layers whose elements this layer links to (realised by / contains / deployed on); 'logical' = the Azure map
  const LAYERS = {
    'am-strategy': { id: 'am-strategy', notation: 'archimate', name: 'Strategy & Motivation', short: 'Strategy', color: '#e8b04f', down: ['am-business'], linkKind: 'realization', linkVerb: 'realised by',
      hint: 'Why and what: stakeholders, drivers, goals, requirements and the capabilities the enterprise needs.' },
    'am-business': { id: 'am-business', notation: 'archimate', name: 'Business layer', short: 'Business', color: '#f2d34f', down: ['am-application'], linkKind: 'serving', linkVerb: 'served by',
      hint: 'Who does what: actors, roles, business processes, business services and the business objects they use.' },
    'am-application': { id: 'am-application', notation: 'archimate', name: 'Application layer', short: 'Application', color: '#4fd1e8', down: ['logical'], linkKind: 'realization', linkVerb: 'runs on',
      hint: 'Which software: application components, their services, interfaces and data objects. Link each component to the Azure resources it runs on.' },
    'c4-context': { id: 'c4-context', notation: 'c4', name: 'System context', short: 'Context', color: '#3b82f6', down: ['c4-container'], linkKind: 'contains', linkVerb: 'contains',
      hint: 'Level 1: the software system in scope, the people who use it and the external systems around it.' },
    'c4-container': { id: 'c4-container', notation: 'c4', name: 'Containers', short: 'Container', color: '#4a90e2', down: ['c4-component', 'logical'], linkKind: 'contains', linkVerb: 'contains / deployed on',
      hint: 'Level 2: the deployable units of a software system (apps, APIs, databases, queues). Each container belongs to a system and runs on Azure resources.' },
    'c4-component': { id: 'c4-component', notation: 'c4', name: 'Components', short: 'Component', color: '#86b8f0', down: ['c4-code'], linkKind: 'contains', linkVerb: 'contains',
      hint: 'Level 3: the building blocks inside one container (controllers, services, repositories).' },
    'c4-code': { id: 'c4-code', notation: 'c4', name: 'Code', short: 'Code', color: '#a5c8f5', down: [], linkKind: 'contains', linkVerb: 'contains',
      hint: 'Level 4: the code behind one component: modules, classes, interfaces, functions, tests. Link each element to its place in the repository (GitHub URL or a path in the project repository).' }
  };
  const LOGICAL = { archimate: { name: 'Technology layer (Azure map)', short: 'Technology' }, c4: { name: 'Deployment (Azure map)', short: 'Deployment' } };

  // ------------------------------------------------------------------ element types
  // shape: rect | round (service) | event | chevron | para | person | cylinder | pipe
  // needsDown: severity when the element has no link to the layer below; needsUp: when nothing above uses it
  const T = (key, layer, label, icon, o) => Object.assign({ key, layer, label, icon, shape: 'rect', group: '', needsDown: null, needsUp: null, keywords: '' }, o || {});
  const TYPE_LIST = [
    // ArchiMate - Strategy & Motivation
    T('am-stakeholder', 'am-strategy', 'Stakeholder', 'role', { group: 'Motivation', color: '#a78bfa' }),
    T('am-driver', 'am-strategy', 'Driver', 'driver', { group: 'Motivation', color: '#a78bfa', keywords: 'reason regulation market' }),
    T('am-assessment', 'am-strategy', 'Assessment', 'assessment', { group: 'Motivation', color: '#a78bfa', keywords: 'swot risk analysis' }),
    T('am-goal', 'am-strategy', 'Goal', 'goal', { group: 'Motivation', color: '#a78bfa', keywords: 'objective target' }),
    T('am-outcome', 'am-strategy', 'Outcome', 'outcome', { group: 'Motivation', color: '#a78bfa', keywords: 'result kpi' }),
    T('am-principle', 'am-strategy', 'Principle', 'principle', { group: 'Motivation', color: '#a78bfa', keywords: 'guideline rule' }),
    T('am-requirement', 'am-strategy', 'Requirement', 'requirement', { group: 'Motivation', color: '#a78bfa', shape: 'para', keywords: 'need must' }),
    T('am-constraint', 'am-strategy', 'Constraint', 'constraint', { group: 'Motivation', color: '#a78bfa', shape: 'para', keywords: 'limit gdpr compliance' }),
    T('am-capability', 'am-strategy', 'Capability', 'capability', { group: 'Strategy', needsDown: 'low', keywords: 'ability business capability' }),
    T('am-valuestream', 'am-strategy', 'Value stream', 'valuestream', { group: 'Strategy', shape: 'chevron', needsDown: 'low', keywords: 'end to end value' }),
    T('am-resource', 'am-strategy', 'Resource', 'resource', { group: 'Strategy', keywords: 'asset budget people' }),
    T('am-courseofaction', 'am-strategy', 'Course of action', 'courseofaction', { group: 'Strategy', keywords: 'initiative plan strategy' }),
    // ArchiMate - Business
    T('am-bactor', 'am-business', 'Business actor', 'actor', { group: 'Active structure', keywords: 'person organisation customer department user' }),
    T('am-brole', 'am-business', 'Business role', 'role', { group: 'Active structure', keywords: 'responsibility' }),
    T('am-bcollab', 'am-business', 'Business collaboration', 'collaboration', { group: 'Active structure', keywords: 'team partnership' }),
    T('am-binterface', 'am-business', 'Business interface', 'interface', { group: 'Active structure', keywords: 'channel portal phone counter' }),
    T('am-bprocess', 'am-business', 'Business process', 'process', { group: 'Behaviour', shape: 'round', needsDown: 'low', keywords: 'workflow procedure' }),
    T('am-bfunction', 'am-business', 'Business function', 'function', { group: 'Behaviour', shape: 'round', needsDown: 'low', keywords: 'department capability' }),
    T('am-binteraction', 'am-business', 'Business interaction', 'interaction', { group: 'Behaviour', shape: 'round', keywords: 'meeting negotiation' }),
    T('am-bevent', 'am-business', 'Business event', 'event', { group: 'Behaviour', shape: 'event', keywords: 'trigger order received' }),
    T('am-bservice', 'am-business', 'Business service', 'service', { group: 'Behaviour', shape: 'round', needsDown: 'low', keywords: 'offering' }),
    T('am-bobject', 'am-business', 'Business object', 'object', { group: 'Passive structure', keywords: 'order invoice customer data document' }),
    T('am-contract', 'am-business', 'Contract', 'contract', { group: 'Passive structure', keywords: 'sla agreement' }),
    T('am-representation', 'am-business', 'Representation', 'representation', { group: 'Passive structure', keywords: 'form report message' }),
    T('am-product', 'am-business', 'Product', 'product', { group: 'Passive structure', keywords: 'offering package' }),
    // ArchiMate - Application
    T('am-acomponent', 'am-application', 'Application component', 'component', { group: 'Active structure', needsDown: 'medium', needsUp: 'low', keywords: 'app system software module' }),
    T('am-acollab', 'am-application', 'Application collaboration', 'collaboration', { group: 'Active structure', keywords: 'integration' }),
    T('am-ainterface', 'am-application', 'Application interface', 'interface', { group: 'Active structure', keywords: 'api ui endpoint gui' }),
    T('am-afunction', 'am-application', 'Application function', 'function', { group: 'Behaviour', shape: 'round', keywords: 'feature' }),
    T('am-ainteraction', 'am-application', 'Application interaction', 'interaction', { group: 'Behaviour', shape: 'round' }),
    T('am-aprocess', 'am-application', 'Application process', 'process', { group: 'Behaviour', shape: 'round', keywords: 'batch job pipeline' }),
    T('am-aevent', 'am-application', 'Application event', 'event', { group: 'Behaviour', shape: 'event', keywords: 'message trigger' }),
    T('am-aservice', 'am-application', 'Application service', 'service', { group: 'Behaviour', shape: 'round', needsUp: 'low', keywords: 'api function exposed' }),
    T('am-dataobject', 'am-application', 'Data object', 'object', { group: 'Passive structure', needsDown: 'low', keywords: 'table record document embedding index' }),
    // C4 - context
    T('c4-person', 'c4-context', 'Person', 'person', { group: 'People', shape: 'person', color: '#2f6fd1', keywords: 'user actor customer employee' }),
    T('c4-extperson', 'c4-context', 'External person', 'person', { group: 'People', shape: 'person', color: '#8e9198', keywords: 'partner supplier' }),
    T('c4-system', 'c4-context', 'Software system', 'system', { group: 'Systems', color: '#2f6fd1', needsDown: 'medium', keywords: 'solution application' }),
    T('c4-extsystem', 'c4-context', 'External system', 'system', { group: 'Systems', color: '#8e9198', keywords: 'saas third party legacy' }),
    // C4 - containers
    T('c4-webapp', 'c4-container', 'Web application', 'browser', { group: 'Applications', needsUp: 'medium', needsDown: 'medium', keywords: 'server side mvc portal' }),
    T('c4-spa', 'c4-container', 'Single-page app', 'spa', { group: 'Applications', needsUp: 'medium', needsDown: 'medium', keywords: 'react angular vue frontend' }),
    T('c4-mobile', 'c4-container', 'Mobile app', 'mobile', { group: 'Applications', needsUp: 'medium', keywords: 'ios android phone' }),
    T('c4-desktop', 'c4-container', 'Desktop app', 'desktop', { group: 'Applications', needsUp: 'medium', keywords: 'electron windows client' }),
    T('c4-api', 'c4-container', 'API / service', 'api', { group: 'Services', needsUp: 'medium', needsDown: 'medium', keywords: 'rest backend microservice' }),
    T('c4-function', 'c4-container', 'Function', 'function', { group: 'Services', needsUp: 'medium', needsDown: 'medium', keywords: 'serverless lambda' }),
    T('c4-worker', 'c4-container', 'Worker / batch job', 'gear', { group: 'Services', needsUp: 'medium', needsDown: 'medium', keywords: 'background training etl cron' }),
    T('c4-database', 'c4-container', 'Database', 'database', { group: 'Data', shape: 'cylinder', needsUp: 'medium', needsDown: 'medium', keywords: 'sql nosql store' }),
    T('c4-queue', 'c4-container', 'Message queue / bus', 'queue', { group: 'Data', shape: 'pipe', needsUp: 'medium', needsDown: 'medium', keywords: 'event broker topic' }),
    T('c4-storage', 'c4-container', 'File / blob storage', 'folder', { group: 'Data', needsUp: 'medium', needsDown: 'medium', keywords: 'files bucket documents' }),
    T('c4-cache', 'c4-container', 'Cache', 'bolt', { group: 'Data', needsUp: 'medium', needsDown: 'medium', keywords: 'redis memory' }),
    T('c4-aimodel', 'c4-container', 'AI model endpoint', 'spark', { group: 'Services', needsUp: 'medium', needsDown: 'medium', keywords: 'llm inference foundry openai' }),
    // C4 - components
    T('c4-component', 'c4-component', 'Component', 'component', { group: 'Components', needsUp: 'medium', keywords: 'module' }),
    T('c4-controller', 'c4-component', 'Controller', 'controller', { group: 'Components', needsUp: 'medium', keywords: 'endpoint route handler' }),
    T('c4-service', 'c4-component', 'Service', 'gear', { group: 'Components', needsUp: 'medium', keywords: 'business logic' }),
    T('c4-repository', 'c4-component', 'Repository', 'database', { group: 'Components', needsUp: 'medium', keywords: 'data access dao' }),
    T('c4-gateway', 'c4-component', 'Gateway / adapter', 'gateway', { group: 'Components', needsUp: 'medium', keywords: 'client connector proxy' }),
    T('c4-handler', 'c4-component', 'Event handler', 'bolt', { group: 'Components', needsUp: 'medium', keywords: 'consumer listener subscriber' }),
    T('c4-library', 'c4-component', 'Library', 'library', { group: 'Components', needsUp: 'medium', keywords: 'sdk package' }),
    // C4 - code
    T('c4-module', 'c4-code', 'Package', 'pkg', { group: 'Code', needsUp: 'medium', keywords: 'namespace folder package directory' }),
    T('c4-file', 'c4-code', 'Module', 'file', { group: 'Code', needsUp: 'medium', keywords: 'source file script py ts js' }),
    T('c4-class', 'c4-code', 'Class', 'cls', { group: 'Code', needsUp: 'medium', keywords: 'object type model' }),
    T('c4-method', 'c4-code', 'Function', 'lambda', { group: 'Code', needsUp: 'medium', keywords: 'method handler endpoint def' }),
    T('c4-test', 'c4-code', 'Test', 'check', { group: 'Code', needsUp: 'medium', keywords: 'unit test pytest spec jest' }),
    // advanced (Java / C#, typing.Protocol, data models): collapsed in the palette
    T('c4-interface', 'c4-code', 'Interface / protocol', 'interface', { group: 'Advanced', advanced: true, needsUp: 'medium', keywords: 'protocol abstract contract abc' }),
    T('c4-table', 'c4-code', 'Table / schema', 'table', { group: 'Advanced', advanced: true, needsUp: 'medium', keywords: 'entity sql schema dto model' })
  ];
  const TYPES = {};
  TYPE_LIST.forEach(t => { if (!t.color) t.color = LAYERS[t.layer].color; TYPES[t.key] = t; });
  const isExternal = t => t === 'c4-extsystem' || t === 'c4-extperson';

  // ------------------------------------------------------------------ relationships
  // in-layer relationships; arrow markers: arrow (filled), open (line), tri (hollow triangle), diamond, odiamond, dot
  const RELS = {
    archimate: {
      serving: { name: 'Serving', dash: '', end: 'open' },
      flow: { name: 'Flow', dash: '6 4', end: 'arrow', talks: true },
      triggering: { name: 'Triggering', dash: '', end: 'arrow', talks: true },
      access: { name: 'Access', dash: '1.5 4', end: 'open' },
      assignment: { name: 'Assignment', dash: '', end: 'arrow', start: 'dot' },
      realization: { name: 'Realization', dash: '6 4', end: 'tri' },
      composition: { name: 'Composition', dash: '', start: 'diamond' },
      aggregation: { name: 'Aggregation', dash: '', start: 'odiamond' },
      influence: { name: 'Influence', dash: '6 4', end: 'open' },
      specialization: { name: 'Specialization', dash: '', end: 'tri' },
      association: { name: 'Association', dash: '' }
    },
    c4: {
      uses: { name: 'Uses (sync)', dash: '', end: 'arrow', talks: true },
      async: { name: 'Sends to (async)', dash: '6 4', end: 'arrow', talks: true },
      reads: { name: 'Reads / writes', dash: '1.5 4', end: 'arrow', talks: true },
      contains: { name: 'Contains', dash: '', start: 'diamond', only: ['c4-code'] },
      implements: { name: 'Implements (advanced)', dash: '6 4', end: 'tri', only: ['c4-code'] },
      extends: { name: 'Extends (advanced)', dash: '', end: 'tri', only: ['c4-code'] },
      tests: { name: 'Tests', dash: '2 4', end: 'open', only: ['c4-code'] }
    }
  };
  // relationship kinds that fit a layer (some only make sense on the code level)
  const relsFor = (notation, layer) => Object.fromEntries(Object.entries(RELS[notation] || {}).filter(([, r]) => !r.only || r.only.includes(layer)));
  // a link of an element: a full https URL, or a path in the project repository
  function resolveUrl(u, repoBase) {
    u = String(u || '').trim(); if (!u) return null;
    if (/^https:\/\/[^\s]+$/i.test(u)) return u;
    if (/^[a-z]+:/i.test(u)) return null;   // no other schemes
    const b = String(repoBase || '').trim().replace(/\.git$/, '').replace(/\/+$/, '');
    return /^https:\/\//i.test(b) ? `${b}/blob/main/${u.replace(/^\/+/, '')}` : null;
  }
  // a serving relationship between two application elements means one calls the other
  const talks = (notation, kind, a, b) => {
    const r = (RELS[notation] || {})[kind];
    if (r && r.talks) return true;
    return notation === 'archimate' && kind === 'serving' && a && b && a.layer === 'am-application' && b.layer === 'am-application';
  };
  const LINK_KINDS = {
    archimate: { serving: 'Serving (served by)', realization: 'Realization (realised by)', assignment: 'Assignment' },
    c4: { contains: 'Contains', deployed: 'Deployed on' }
  };

  function defaultRel(notation, a, b) {
    if (notation === 'c4') {
      if (b.type === 'c4-interface' && a.type === 'c4-class') return 'implements';
      if (a.type === 'c4-test') return 'tests';
      return /database|storage|cache|table/.test(b.type) ? 'reads' : b.type === 'c4-queue' ? 'async' : 'uses';
    }
    const ta = a.type, tb = b.type;
    if (/object|contract|representation|dataobject/.test(tb) && !/object/.test(ta)) return 'access';
    if (/event/.test(ta)) return 'triggering';
    if (/component|actor|role|collab/.test(ta) && /process|function|interaction/.test(tb)) return 'assignment';
    if (/component|process|function/.test(ta) && /service/.test(tb)) return 'realization';
    if (/process|function|interaction/.test(ta) && /process|function|interaction|event/.test(tb)) return 'triggering';
    if (ta === 'am-acomponent' && tb === 'am-acomponent') return 'flow';
    if (/goal|outcome|principle|requirement|constraint|driver|assessment/.test(tb)) return 'influence';
    return 'serving';
  }
  function defaultLink(notation, upper, lowerLayer) {
    if (notation === 'c4') return lowerLayer === 'logical' ? 'deployed' : 'contains';
    return (LAYERS[upper.layer] || {}).linkKind || 'serving';
  }

  // ------------------------------------------------------------------ stack and model helpers
  const lxLevels = notation => ((NOTATIONS[notation] || NOTATIONS.none).layers || []).map(l => 'lx:' + l);
  // the navigation stack top-down; without a notation it is the classic arc42 -> map -> technical
  const stack = notation => { const l = lxLevels(notation); return l.length ? l.concat(['logical', 'technical']) : ['architecture', 'logical', 'technical']; };
  const layerOfLevel = level => (String(level || '').startsWith('lx:') ? level.slice(3) : level);
  const notationOf = layer => (LAYERS[layer] ? LAYERS[layer].notation : null);

  function ensure(model) {
    if (!model.lx || typeof model.lx !== 'object') model.lx = { nodes: [], edges: [], links: [] };
    const lx = model.lx;
    lx.nodes = Array.isArray(lx.nodes) ? lx.nodes.filter(n => n && TYPES[n.type] && LAYERS[n.layer]) : [];
    lx.edges = Array.isArray(lx.edges) ? lx.edges : [];
    lx.links = Array.isArray(lx.links) ? lx.links : [];
    return lx;
  }
  const lxOf = model => (model && model.lx && Array.isArray(model.lx.nodes) ? model.lx : { nodes: [], edges: [], links: [] });
  const elementsOf = (model, layer) => lxOf(model).nodes.filter(n => n.layer === layer);
  const elById = (model, id) => lxOf(model).nodes.find(n => n.id === id);
  const azById = (model, id) => (model.nodes || []).find(n => n.id === id);
  const anyById = (model, id) => elById(model, id) || azById(model, id);
  const layerOfId = (model, id) => { const e = elById(model, id); return e ? e.layer : (azById(model, id) ? 'logical' : null); };
  // links from an element down (to the layer below / Azure) and up (from the layer above)
  const linksDown = (model, id, toLayer) => lxOf(model).links.filter(l => l.from === id && (!toLayer || layerOfId(model, l.to) === toLayer));
  const linksUp = (model, id) => lxOf(model).links.filter(l => l.to === id);
  function newId(model, prefix) {
    const used = new Set(lxOf(model).nodes.map(n => n.id).concat(lxOf(model).edges.map(e => e.id), lxOf(model).links.map(l => l.id), (model.nodes || []).map(n => n.id), (model.zones || []).map(z => z.id), (model.edges || []).map(e => e.id)));
    let i = used.size + 1, id;
    do { id = prefix + (i++); } while (used.has(id));
    return id;
  }
  // which layers may an element link down to
  const downLayers = el => (LAYERS[el.layer] ? LAYERS[el.layer].down : []);
  // removes an element with its relationships and links
  function removeElement(model, id) {
    const lx = ensure(model);
    lx.nodes = lx.nodes.filter(n => n.id !== id);
    lx.edges = lx.edges.filter(e => e.from !== id && e.to !== id);
    lx.links = lx.links.filter(l => l.from !== id && l.to !== id);
  }
  // Azure nodes were deleted on the map: drop links that point nowhere
  function prune(model) {
    if (!model.lx) return 0;
    const lx = model.lx, ok = id => !!anyById(model, id);
    const before = lx.links.length + lx.edges.length;
    lx.links = lx.links.filter(l => ok(l.from) && ok(l.to));
    lx.edges = lx.edges.filter(e => elById(model, e.from) && elById(model, e.to));
    return before - lx.links.length - lx.edges.length;
  }

  // ------------------------------------------------------------------ symbols (SVG markup)
  const ICONS = {
    actor: '<circle cx="8" cy="3.5" r="2.3"/><path d="M8 6v5M3.5 8h9M8 11l-3.5 4M8 11l3.5 4"/>',
    role: '<path d="M4.5 3h7.5M4.5 13h7.5"/><ellipse cx="12" cy="8" rx="2.5" ry="5"/><path d="M4.5 3a2.5 5 0 0 0 0 10"/>',
    collaboration: '<circle cx="6" cy="8" r="4.5"/><circle cx="10" cy="8" r="4.5"/>',
    interface: '<circle cx="11" cy="8" r="3.5"/><path d="M1 8h6.5"/>',
    process: '<path d="M1.5 6h8V3l5 5-5 5v-3h-8z"/>',
    function: '<path d="M2 6l6-4 6 4v8l-6-4-6 4z"/>',
    interaction: '<path d="M7 2.5a5.5 5.5 0 0 0 0 11z"/><path d="M9 2.5a5.5 5.5 0 0 1 0 11z"/>',
    event: '<path d="M1.5 3.5h9.5a4.5 4.5 0 0 1 0 9H1.5l3-4.5z"/>',
    service: '<rect x="1" y="4" width="14" height="8" rx="4"/>',
    object: '<rect x="1.5" y="3" width="13" height="10"/><path d="M1.5 6h13"/>',
    contract: '<rect x="1.5" y="3" width="13" height="10"/><path d="M1.5 6h13M1.5 10h13"/>',
    representation: '<path d="M1.5 3h13v9c-3-2-5 2-6.5 1S4 11 1.5 13z"/><path d="M1.5 6h13"/>',
    product: '<rect x="1.5" y="3" width="13" height="10"/><path d="M1.5 6h6V3"/>',
    component: '<rect x="4" y="2" width="10.5" height="12"/><rect x="1.5" y="4" width="5" height="2.5"/><rect x="1.5" y="9.5" width="5" height="2.5"/>',
    capability: '<path d="M2 14h12V2h-4v4H6v4H2z"/><path d="M6 10h8M10 6h4"/>',
    valuestream: '<path d="M1.5 3h9l4 5-4 5h-9l4-5z"/>',
    resource: '<rect x="1.5" y="4" width="11" height="8" rx="2"/><path d="M14.5 6.5v3M4.5 6v4M7 6v4M9.5 6v4"/>',
    courseofaction: '<circle cx="9" cy="7" r="5"/><circle cx="9" cy="7" r="2"/><path d="M1.5 15l5-5"/>',
    driver: '<circle cx="8" cy="8" r="5"/><circle cx="8" cy="8" r="1.4"/><path d="M8 1v14M1 8h14M3 3l10 10M13 3L3 13"/>',
    assessment: '<circle cx="9.5" cy="6.5" r="4.5"/><path d="M6.3 9.7L1.5 14.5"/>',
    goal: '<circle cx="8" cy="8" r="6.5"/><circle cx="8" cy="8" r="3.8"/><circle cx="8" cy="8" r="1.2"/>',
    outcome: '<circle cx="7" cy="9" r="5.5"/><circle cx="7" cy="9" r="2.5"/><path d="M7 9l7-7M11 2h3v3"/>',
    principle: '<rect x="2" y="2" width="12" height="12"/><path d="M8 4.5v5M8 11.5v.5"/>',
    requirement: '<path d="M4 3h11l-3 10H1z"/>',
    constraint: '<path d="M4 3h11l-3 10H1z"/><path d="M6.5 3l-3 10"/>',
    person: '<circle cx="8" cy="4.5" r="3"/><path d="M2.5 15c0-3.5 2.5-6 5.5-6s5.5 2.5 5.5 6"/>',
    system: '<rect x="1.5" y="2.5" width="13" height="11" rx="2"/><path d="M4.5 6.5h7M4.5 9.5h4"/>',
    browser: '<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><path d="M1.5 5.5h13M3.5 4h.01M5.5 4h.01"/>',
    spa: '<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><path d="M1.5 5.5h13M6 8l-2 2 2 2M10 8l2 2-2 2"/>',
    mobile: '<rect x="4.5" y="1.5" width="7" height="13" rx="1.5"/><path d="M7 12.5h2"/>',
    desktop: '<rect x="1.5" y="2.5" width="13" height="9" rx="1"/><path d="M6 14.5h4M8 11.5v3"/>',
    api: '<path d="M5 3L1.5 8 5 13M11 3l3.5 5L11 13M9.5 2.5l-3 11"/>',
    gear: '<circle cx="8" cy="8" r="2.5"/><path d="M8 1.5V4M8 12v2.5M1.5 8H4M12 8h2.5M3.4 3.4l1.8 1.8M10.8 10.8l1.8 1.8M3.4 12.6l1.8-1.8M10.8 5.2l1.8-1.8"/>',
    database: '<ellipse cx="8" cy="3.5" rx="5.5" ry="2"/><path d="M2.5 3.5v9c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2v-9M2.5 8c0 1.1 2.5 2 5.5 2s5.5-.9 5.5-2"/>',
    queue: '<ellipse cx="13" cy="8" rx="1.8" ry="4.5"/><path d="M13 3.5H3c-1 0-1.8 2-1.8 4.5s.8 4.5 1.8 4.5h10"/>',
    folder: '<path d="M1.5 4.5h5l1.5 2h6.5v7h-13z"/>',
    bolt: '<path d="M9 1.5L3.5 9h4l-1 5.5L12.5 7h-4z"/>',
    spark: '<path d="M8 1.5l1.6 4.4 4.4 1.6-4.4 1.6L8 13.5 6.4 9.1 2 7.5l4.4-1.6z"/>',
    controller: '<path d="M2 8h12M10 4l4 4-4 4"/><circle cx="3" cy="8" r="1.5"/>',
    gateway: '<path d="M1.5 8h4M10.5 8h4"/><rect x="5.5" y="4" width="5" height="8" rx="1"/>',
    library: '<path d="M2.5 2.5h3v11h-3zM6.5 2.5h3v11h-3z"/><path d="M10.5 3.2l2.8-.7 2.2 10.6-2.8.7z"/>',
    cls: '<rect x="2" y="2" width="12" height="12"/><path d="M2 6h12M2 10h12"/>',
    lambda: '<path d="M4 2.5c2 0 2.5 1 3 3L11 13.5c.4 1 1 1.2 2 1M8 8.5l-4 6"/>',
    pkg: '<path d="M1.5 5h5l1-2h6.5v10.5h-12.5z"/><path d="M1.5 5h13"/>',
    file: '<path d="M4 1.5h5.5l3 3V14.5H4z"/><path d="M9.5 1.5v3h3M6 8h4.5M6 11h4.5"/>',
    check: '<rect x="2" y="2" width="12" height="12" rx="2"/><path d="M5 8l2 2 4-4"/>',
    table: '<rect x="1.5" y="2.5" width="13" height="11"/><path d="M1.5 6h13M6 6v7.5"/>'
  };
  const escX = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function iconSvg(name, x, y, s, color) {
    const g = ICONS[name] || ICONS.system;
    return `<g transform="translate(${x},${y}) scale(${(s / 16).toFixed(3)})" fill="none" stroke="${color}" stroke-width="${(1.4 * 16 / s).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round">${g}</g>`;
  }
  function sizeOf(type) {
    const t = TYPES[type] || {};
    if (t.shape === 'person') return { w: 160, h: 112 };
    if (t.layer === 'c4-code') return { w: 172, h: 72 };
    if (t.layer && t.layer.startsWith('c4')) return { w: 184, h: 96 };
    return { w: 168, h: 72 };
  }
  // simple word wrap (chars per line), with an ellipsis on the last line
  function wrap(text, max, lines) {
    const words = String(text || '').split(/\s+/).filter(Boolean), out = [];
    let cur = '';
    for (const w of words) {
      if (!cur) cur = w;
      else if ((cur + ' ' + w).length <= max) cur += ' ' + w;
      else { out.push(cur); cur = w; }
      if (out.length === lines) break;
    }
    if (cur && out.length < lines) out.push(cur);
    const used = out.join(' ').split(/\s+/).filter(Boolean).length;
    if (used < words.length && out.length) out[out.length - 1] = out[out.length - 1].replace(/.{0,1}$/, '…');
    return out.map(l => (l.length > max ? l.slice(0, max - 1) + '…' : l));
  }
  const alpha = (hex, a) => hex + Math.round(a * 255).toString(16).padStart(2, '0');

  // body outline for a shape at 0,0 with size w x h
  function body(shape, w, h, col, extra) {
    const st = `fill="${alpha(col, 0.16)}" stroke="${col}" stroke-width="1.6" ${extra || ''}`;
    switch (shape) {
      case 'round': return `<rect x="0" y="0" width="${w}" height="${h}" rx="${Math.min(22, h / 2)}" ${st}/>`;
      case 'event': return `<path d="M0 0H${w - h / 2}A${h / 2} ${h / 2} 0 0 1 ${w - h / 2} ${h}H0L${h / 3} ${h / 2}Z" ${st}/>`;
      case 'chevron': return `<path d="M0 0H${w - 20}L${w} ${h / 2}L${w - 20} ${h}H0L20 ${h / 2}Z" ${st}/>`;
      case 'para': return `<path d="M14 0H${w}L${w - 14} ${h}H0Z" ${st}/>`;
      case 'person': return `<rect x="0" y="30" width="${w}" height="${h - 30}" rx="20" ${st}/><circle cx="${w / 2}" cy="20" r="18" fill="var(--bg, #0b0b0c)"/><circle cx="${w / 2}" cy="20" r="18" ${st}/>`;
      case 'cylinder': return `<path d="M0 10V${h - 10}A${w / 2} 10 0 0 0 ${w} ${h - 10}V10" ${st}/><ellipse cx="${w / 2}" cy="10" rx="${w / 2}" ry="10" ${st}/>`;
      case 'pipe': return `<path d="M${w - 12} 0H12A12 ${h / 2} 0 0 0 12 ${h}H${w - 12}" ${st}/><ellipse cx="${w - 12}" cy="${h / 2}" rx="12" ry="${h / 2}" ${st}/>`;
      default: return `<rect x="0" y="0" width="${w}" height="${h}" rx="${extra === 'c4' ? 10 : 5}" ${st}/>`;
    }
  }
  // full element: body, corner icon, texts. opts: { name, desc, tech, small }
  function symbol(type, w, h, opts) {
    const t = TYPES[type]; if (!t) return '';
    opts = opts || {};
    const col = t.color, c4 = t.layer.startsWith('c4');
    let s = body(t.shape, w, h, col, c4 && t.shape === 'rect' ? 'c4' : '');
    if (opts.small) return s + iconSvg(t.icon, w / 2 - w * 0.22, h / 2 - w * 0.22, w * 0.44, col);
    const iconAt = t.shape === 'person' ? null : t.shape === 'pipe' ? [w - 44, 6] : t.shape === 'cylinder' ? [w - 24, 18] : t.shape === 'para' ? [w - 34, 6] : [w - 22, 6];
    if (iconAt) s += iconSvg(t.icon, iconAt[0], iconAt[1], 15, col);
    const name = opts.name || t.label;
    if (c4) {
      const top = t.shape === 'person' ? 56 : t.shape === 'cylinder' ? 32 : 20;
      const nameLines = wrap(name, t.shape === 'pipe' || t.shape === 'cylinder' ? 17 : 22, 2);
      let y = top;
      nameLines.forEach(l => { s += `<text x="${w / 2}" y="${y}" class="lx-name" text-anchor="middle">${escX(l)}</text>`; y += 15; });
      const kind = isExternal(type) ? 'External ' + (t.shape === 'person' ? 'person' : 'system') : t.layer === 'c4-context' ? (t.shape === 'person' ? 'Person' : 'Software system') : t.label.replace(/ \/.*/, '');
      s += `<text x="${w / 2}" y="${y}" class="lx-type" text-anchor="middle">[${escX(kind)}${opts.tech ? ': ' + escX(String(opts.tech).slice(0, 24)) : ''}]</text>`;
      y += 14;
      if (opts.desc && y < h - 6) wrap(opts.desc, t.shape === 'pipe' ? 22 : 28, Math.max(1, Math.floor((h - y) / 13))).forEach(l => { s += `<text x="${w / 2}" y="${y}" class="lx-desc" text-anchor="middle">${escX(l)}</text>`; y += 13; });
    } else {
      const lines = wrap(name, 20, 3);
      const y0 = h / 2 - (lines.length - 1) * 7.5 + 4.5;
      lines.forEach((l, i) => { s += `<text x="${w / 2}" y="${y0 + i * 15}" class="lx-name" text-anchor="middle">${escX(l)}</text>`; });
    }
    return s;
  }
  // palette tile: the notation shape in miniature
  function tileSvg(type, size) {
    const t = TYPES[type]; if (!t) return '';
    const w = size, h = Math.round(size * 0.7);
    return `<svg class="lx-tile" viewBox="-2 -2 ${w + 4} ${h + 4}" width="${size}" height="${Math.round(size * 0.7)}">${body(t.shape === 'person' ? 'round' : t.shape, w, h, t.color, t.layer.startsWith('c4') && t.shape === 'rect' ? 'c4' : '')}${iconSvg(t.icon, w / 2 - h * 0.32, h * 0.18, h * 0.64, t.color)}</svg>`;
  }

  // ------------------------------------------------------------------ network paths on the Azure map
  function azureAdjacency(model) {
    const TRAFFIC = ['traffic', 'private link', 'peering'];
    const kindOf = e => { const k = e.kind || 'traffic'; const t = (model.edgeTypes || []).find(x => x.id === k); return t ? (t.behaves || 'none') : k; };
    const adj = {};
    (model.nodes || []).forEach(n => { adj[n.id] = []; });
    (model.edges || []).forEach(e => { if (TRAFFIC.includes(kindOf(e)) && adj[e.from] && adj[e.to]) { adj[e.from].push(e.to); adj[e.to].push(e.from); } });
    return adj;
  }
  function reachable(adj, a, b) {
    if (a === b) return true;
    const seen = new Set([a]), q = [a];
    while (q.length) { const c = q.shift(); for (const n of adj[c] || []) { if (n === b) return true; if (!seen.has(n)) { seen.add(n); q.push(n); } } }
    return false;
  }
  // Azure nodes an element ends up on: its own deployment links, or those of the element it belongs to (C4 component -> container)
  function azureOf(model, el) {
    const direct = linksDown(model, el.id, 'logical').map(l => l.to);
    if (direct.length) return direct;
    if (el.layer === 'c4-component') { const p = linksUp(model, el.id).map(l => elById(model, l.from)).find(Boolean); return p ? azureOf(model, p) : []; }
    return [];
  }
  // the parent element in the layer above (C4 containment)
  const parentOf = (model, el) => linksUp(model, el.id).map(l => elById(model, l.from)).find(Boolean) || null;

  // ------------------------------------------------------------------ layer rules: missing connections
  function analyze(model, notation) {
    const out = [];
    const nt = NOTATIONS[notation];
    if (!nt || !nt.layers.length) return out;
    const lx = lxOf(model);
    const els = lx.nodes.filter(n => nt.layers.includes(n.layer));
    if (!els.length) return out;
    const used = layer => layer === 'logical' ? (model.nodes || []).length > 0 : els.some(n => n.layer === layer);
    const nm = el => `${el.name || TYPES[el.type].label}`;
    const add = f => out.push(Object.assign({ source: 'layer', pillar: 'gov', elements: [], fix: null }, f));
    const relsOf = id => lx.edges.filter(e => e.from === id || e.to === id);
    const mine = new Set(els.map(e => e.id));
    const edges = lx.edges.filter(e => mine.has(e.from) && mine.has(e.to));   // only this notation
    const layerWord = id => LAYERS[id].name.replace(/ layer$/, '');
    // a code element inside a package or module (contains) belongs to the component of that package or module
    const hasCodeParent = (id, seen) => { seen = seen || new Set(); if (seen.has(id)) return false; seen.add(id); return lx.edges.some(e => e.to === id && e.kind === 'contains' && (linksUp(model, e.from).length || hasCodeParent(e.from, seen))); };
    const orphanCode = [];

    for (const el of els) {
      const t = TYPES[el.type], L = LAYERS[el.layer];
      // 1. missing link to the layer below
      if (t.needsDown) {
        const targets = L.down.filter(used);
        if (notation === 'c4' && el.layer === 'c4-container') {
          if (used('logical') && !linksDown(model, el.id, 'logical').length && !['c4-mobile', 'c4-desktop'].includes(el.type))
            add({ rule: 'LX_NOT_DEPLOYED', severity: t.needsDown, title: `${nm(el)} is not deployed on Azure`, detail: 'The container has no deployment link to the Azure map. Link it to the App Service, Container App, database or storage it runs on, so the simulation knows where its traffic goes.', elements: [el.id], open: el.id });
        } else if (targets.length && !linksDown(model, el.id).length) {
          const where = targets.map(x => x === 'logical' ? LOGICAL[notation].name : LAYERS[x].name).join(' / ');
          const what = notation === 'c4' ? `${nm(el)} has no containers` : el.layer === 'am-application' ? `${nm(el)} runs on nothing` : `${nm(el)} is not ${L.linkVerb} anything`;
          const why = notation === 'c4' ? 'A software system in scope should be decomposed into the containers that make it up.' : el.layer === 'am-application' ? 'The application element has no link to the Azure resources it runs on. Without it the layer stack ends here and attacks or outages on Azure cannot be traced back to the business.' : `Nothing in the ${where} realises or serves this element. Either link the element that supports it, or the gap is real and needs a solution.`;
          add({ rule: 'LX_NO_DOWN', severity: t.needsDown, title: what, detail: why, elements: [el.id], open: el.id });
        }
      }
      // 2. nothing above uses it (orphan) or no parent (C4)
      if (t.needsUp) {
        const above = Object.values(LAYERS).filter(x => x.notation === notation && x.down.includes(el.layer)).map(x => x.id);
        // code: one finding for all elements without a component (an import brings many at once)
        if (el.layer === 'c4-code') { if (above.some(used) && !linksUp(model, el.id).length && !hasCodeParent(el.id)) orphanCode.push(el.id); }
        else if (above.some(used) && !linksUp(model, el.id).length) {
          if (notation === 'c4') add({ rule: 'LX_NO_PARENT', severity: t.needsUp, title: `${nm(el)} belongs to no ${el.layer === 'c4-container' ? 'software system' : 'container'}`, detail: `In C4 every ${el.layer === 'c4-container' ? 'container is part of a software system' : 'component lives inside one container'}. Link it from its parent in the ${layerWord(above[0])} layer.`, elements: [el.id], open: el.id });
          else add({ rule: 'LX_ORPHAN', severity: t.needsUp, title: `${nm(el)} supports nothing in the ${layerWord(above[0])} layer`, detail: 'No business element is served by it. Either link it to the process or service it supports, or question why it exists.', elements: [el.id], open: el.id });
        }
      }
      // 3. isolated in its own layer (people and actors without any relationship)
      if (['c4-person', 'c4-extperson', 'am-bactor'].includes(el.type) && !relsOf(el.id).length)
        add({ rule: 'LX_ISOLATED', severity: el.type === 'c4-person' ? 'medium' : 'low', title: `${nm(el)} uses nothing`, detail: 'The person or actor has no relationship in its layer. Draw who uses which system or process.', elements: [el.id], open: el.id });
      if (el.layer === 'c4-code' && !String(el.url || '').trim())
        add({ rule: 'LX_NO_REPO', severity: 'low', title: `${nm(el)} has no link to the repository`, detail: 'Add the GitHub URL (or the path in the project repository) in the Properties panel, so the code level leads to the real code.', elements: [el.id], open: el.id });
      if (el.type === 'am-dataobject' && !relsOf(el.id).length)
        add({ rule: 'LX_ISOLATED', severity: 'low', title: `${nm(el)} is not accessed by any application`, detail: 'Draw an access relationship from the application component that reads or writes it.', elements: [el.id], open: el.id });
    }

    if (orphanCode.length) add({ rule: 'LX_CODE_NO_COMPONENT', severity: orphanCode.length > 5 ? 'medium' : 'low', title: `${orphanCode.length} code element${orphanCode.length > 1 ? 's belong' : ' belongs'} to no component`, detail: `${orphanCode.slice(0, 6).map(id => nm(elById(model, id))).join(', ')}${orphanCode.length > 6 ? ' …' : ''}. Select them on the Code level (frame or Ctrl+A) and assign them to a component in the Properties panel. Elements inside a package or module that is assigned count as assigned.`, elements: orphanCode, open: orphanCode[0] });

    // 4. relationships across parents must exist one layer up (C4: containers of two systems, components of two containers)
    if (notation === 'c4') {
      for (const e of edges) {
        const a = elById(model, e.from), b = elById(model, e.to);
        if (!a || !b || a.layer !== b.layer || a.layer === 'c4-context') continue;
        const pa = parentOf(model, a), pb = parentOf(model, b);
        if (!pa || !pb || pa.id === pb.id) continue;
        const related = edges.some(x => (x.from === pa.id && x.to === pb.id) || (x.from === pb.id && x.to === pa.id));
        if (!related) add({ rule: 'LX_MISSING_UP_REL', severity: 'medium', title: `${nm(pa)} → ${nm(pb)} is missing in the ${layerWord(pa.layer)} layer`, detail: `${nm(a)} talks to ${nm(b)}, but their parents ${nm(pa)} and ${nm(pb)} have no relationship one level up. The diagrams contradict each other.`, elements: [a.id, b.id, pa.id, pb.id], open: pa.id, fix: { type: 'relate', from: pa.id, to: pb.id, kind: 'uses' } });
      }
    }

    // 5. elements that talk to each other must have a network path on the Azure map
    if ((model.nodes || []).length) {
      const adj = azureAdjacency(model);
      const az = id => (model.nodes || []).find(n => n.id === id);
      for (const e of edges) {
        const a = elById(model, e.from), b = elById(model, e.to);
        if (!a || !b || !talks(notation, e.kind, a, b)) continue;
        const na = azureOf(model, a), nb = azureOf(model, b);
        if (!na.length || !nb.length || na.some(x => nb.includes(x))) continue;
        const ok = na.some(x => nb.some(y => reachable(adj, x, y)));
        if (!ok) add({ rule: 'LX_NO_NETWORK_PATH', severity: 'high', pillar: 'sec', title: `No network path for ${nm(a)} → ${nm(b)}`, detail: `${nm(a)} runs on ${na.map(id => (az(id) || {}).label || id).join(', ')} and ${nm(b)} on ${nb.map(id => (az(id) || {}).label || id).join(', ')}, but the Azure map has no traffic, private link or peering path between them. Either the connection is missing on the map (peering, private endpoint, firewall rule) or the call will fail in production.`, elements: [a.id, b.id], azure: na.concat(nb), open: a.id });
      }
    }

    // 6. Azure workloads that no application element uses (only when the layer above the map is modelled)
    const appLayer = notation === 'c4' ? 'c4-container' : 'am-application';
    if (used(appLayer)) {
      const WORK = ['appservice', 'containerapps', 'functions', 'aks', 'vm', 'vmgpu', 'vmss', 'aci', 'logicapps', 'sql', 'cosmos', 'storage', 'postgres', 'redis', 'foundry', 'aisearch', 'aml', 'amlendpoint', 'agentservice', 'servicebus', 'eventhub', 'apim'];
      const linked = new Set(lx.links.filter(l => mine.has(l.from)).map(l => l.to));
      const unmapped = (model.nodes || []).filter(n => WORK.includes(n.kind) && !linked.has(n.id));
      if (unmapped.length) add({ rule: 'LX_UNMAPPED_AZURE', severity: 'low', title: `${unmapped.length} Azure workload${unmapped.length > 1 ? 's are' : ' is'} not used by any ${LAYERS[appLayer].short.toLowerCase()}`, detail: `${unmapped.slice(0, 6).map(n => n.label).join(', ')}${unmapped.length > 6 ? ' …' : ''}: nothing in the ${layerWord(appLayer)} layer runs on ${unmapped.length > 1 ? 'them' : 'it'}. Link them, or check whether they are needed (cost).`, elements: [], azure: unmapped.map(n => n.id), pillar: 'cost' });
    }
    const ORDER = ['critical', 'high', 'medium', 'low'];
    out.sort((x, y) => ORDER.indexOf(x.severity) - ORDER.indexOf(y.severity));
    out.forEach((f, i) => { f.id = 'X' + (i + 1); });
    return out;
  }

  // ------------------------------------------------------------------ simulation traces through the layers (3D view)
  // A trace is a list of steps; every step is a list of hops { a, b, type } that run at the same time.
  // type: rel (inside a layer), down / up (cross-layer link), net (network hop on the Azure map).
  function shortestNet(adj, a, b) {
    if (a === b) return [a];
    const prev = { [a]: null }, q = [a];
    while (q.length) { const c = q.shift(); for (const n of adj[c] || []) { if (n in prev) continue; prev[n] = c; if (n === b) { const p = [b]; let x = c; while (x != null) { p.unshift(x); x = prev[x]; } return p; } q.push(n); } }
    return null;
  }
  // request: ONE request, hop by hop. It starts at one element of the visible layer, follows the calls inside a
  // layer as long as they lead deeper, goes down a layer, ... reaches the Azure resource, and the answer travels
  // back over the network to the entry resource and up the same way to the start.
  const CALLS = { archimate: ['flow', 'triggering', 'serving', 'assignment'], c4: ['uses', 'async', 'reads'] };
  function requestTrace(model, notation, startLayer, startId) {
    const nt = NOTATIONS[notation]; if (!nt || !nt.layers.length) return { steps: [], start: [] };
    const order = nt.layers.concat(['logical']);
    const lx = lxOf(model), lyr = id => layerOfId(model, id), calls = CALLS[notation] || [];
    // the next elements a request can go to inside the layer: called elements, the service that serves it, the process behind a service
    const nextIn = id => {
      const L = lyr(id), out = [];
      lx.edges.forEach(e => {
        if (e.from === id && calls.includes(e.kind) && !(notation === 'archimate' && e.kind === 'serving') && lyr(e.to) === L) out.push(e.to);
        if (notation === 'archimate' && e.to === id && (e.kind === 'serving' || e.kind === 'realization') && lyr(e.from) === L) out.push(e.from);
        if (notation === 'archimate' && e.from === id && e.kind === 'serving' && lyr(e.to) === L && elById(model, e.to) && /component|service|process|function/.test(elById(model, e.to).type)) out.push(e.to);
      });
      return [...new Set(out)];
    };
    const downOf = id => lx.links.filter(k => k.from === id).map(k => k.to);
    // how much lies below an element (its links down, and those of the elements it calls), a few steps deep
    const depth = (id, d, seen) => {
      if (d > 3 || seen.has(id)) return 0; seen.add(id);
      return downOf(id).length * 2 + nextIn(id).reduce((a, n) => a + depth(n, d + 1, seen), 0) * 0.5;
    };
    const score = id => depth(id, 0, new Set());
    // the start: the given element, else the best entry of the visible layer (nothing calls it, most below it)
    let start = startId && elById(model, startId) ? startId : null;
    let si = order.indexOf(startLayer); if (si < 0 || startLayer === 'logical') si = 0;
    for (let i = si; !start && i < order.length - 1; i++) { const c = requestStarts(model, notation, order[i]); if (c.length) start = c[0]; }
    for (let i = 0; !start && i < si; i++) { const c = requestStarts(model, notation, order[i]); if (c.length) start = c[0]; }   // nothing below: start at the top
    if (!start) return { steps: [], start: [] };
    const fwd = [], seen = new Set([start]);
    let cur = start, entry = null;   // entry: where the request entered the layer above the Azure map
    for (let guard = 0; guard < 40; guard++) {
      const L = lyr(cur); if (L === 'logical') break;
      const li = order.indexOf(L);
      if (order[li + 1] === 'logical' || (notation === 'c4' && L === 'c4-container')) { if (!entry) entry = { id: cur, at: fwd.length }; }
      // keep going inside the layer while that leads deeper than going down here
      const ins = nextIn(cur).filter(x => !seen.has(x)).map(x => ({ id: x, s: score(x) })).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
      const downs = downOf(cur).filter(x => !seen.has(x)).map(x => ({ id: x, l: order.indexOf(lyr(x)), s: score(x), calledBy: lx.edges.some(e => e.to === x && calls.includes(e.kind)) }));
      // C4: from a container the request goes to the Azure map, not into its components
      const pick = downs.filter(d => !(notation === 'c4' && L === 'c4-container' && lyr(d.id) === 'c4-component')).sort((a, b) => a.l - b.l || a.calledBy - b.calledBy || b.s - a.s);
      if (ins.length && (!pick.length || ins[0].s >= 1)) { fwd.push({ a: cur, b: ins[0].id, type: 'rel' }); seen.add(ins[0].id); cur = ins[0].id; continue; }
      if (pick.length) { fwd.push({ a: cur, b: pick[0].id, type: 'down' }); seen.add(pick[0].id); cur = pick[0].id; continue; }
      break;
    }
    const steps = fwd.map(h => [h]);
    // on the map: on to the element's other resources (API gateway -> model), hop by hop
    let aLast = lyr(cur) === 'logical' ? cur : null;
    if (aLast && fwd.length) {
      const adj = azureAdjacency(model), y = fwd[fwd.length - 1].a;
      downOf(y).filter(x => x !== aLast && lyr(x) === 'logical').slice(0, 2).forEach(bz => {
        const p = shortestNet(adj, aLast, bz); if (!p) return;
        for (let j = 1; j < p.length; j++) steps.push([{ a: p[j - 1], b: p[j], type: 'net' }]);
        aLast = bz;
      });
    }
    const back = hops => hops.slice().reverse().map(h => [{ a: h.b, b: h.a, type: 'up' }]);
    // the answer: over the network from the reached resource to the entry resource, then up the way it came
    const a1 = entry ? azureOf(model, elById(model, entry.id))[0] : null;
    if (aLast && a1 && aLast !== a1) {
      const p = shortestNet(azureAdjacency(model), aLast, a1);
      if (p) {
        for (let j = 1; j < p.length; j++) steps.push([{ a: p[j - 1], b: p[j], type: 'net' }]);
        steps.push([{ a: a1, b: entry.id, type: 'up' }]);
        back(fwd.slice(0, entry.at)).forEach(s => steps.push(s));
      } else {
        steps.push([{ a: aLast, b: a1, type: 'blocked' }]);
        back(fwd).forEach(s => steps.push(s));
      }
    } else back(fwd).forEach(s => steps.push(s));
    return { steps, start: [start] };
  }
  // elements of a layer a request can start from, best first
  function requestStarts(model, notation, layer) {
    const els = lxOf(model).nodes.filter(n => n.layer === layer);
    return els.map(e => ({ id: e.id, t: requestTrace(model, notation, layer, e.id).steps.length })).filter(x => x.t > 1).sort((a, b) => b.t - a.t).map(x => x.id);
  }
  // breach: an attack path on the Azure map, then the damage rises through the layers above
  function breachTrace(model, notation, path) {
    const nt = NOTATIONS[notation]; if (!nt) return { steps: [], hit: [] };
    const lx = lxOf(model), steps = [];
    const p = (path || []).filter(id => azById(model, id));
    for (let j = 1; j < p.length; j++) steps.push([{ a: p[j - 1], b: p[j], type: 'attack' }]);
    const hit = new Set(p.slice(-1));
    // everything that runs on the compromised resource is affected, then what uses it, layer by layer upwards
    let front = [...hit];
    for (let guard = 0; guard < 12 && front.length; guard++) {
      const up = [];
      lx.links.forEach(k => { if (front.includes(k.to) && !hit.has(k.from) && nt.layers.includes(layerOfId(model, k.from))) { up.push({ a: k.to, b: k.from, type: 'impact' }); hit.add(k.from); } });
      // in the same layer: whoever calls an affected element is affected too (one wave)
      const callers = [];
      up.forEach(h => lx.edges.forEach(e => { if (e.to === h.b && !hit.has(e.from)) { callers.push({ a: h.b, b: e.from, type: 'impact' }); hit.add(e.from); } }));
      if (up.length) steps.push(up);
      if (callers.length) steps.push(callers);
      front = up.map(h => h.b).concat(callers.map(h => h.b));
    }
    return { steps, hit: [...hit] };
  }
  // all elements linked to id across the layers (down and up, transitively)
  function chain(model, id) {
    const lx = lxOf(model), out = new Set([id]);
    const walk = (cur, dir) => lx.links.forEach(k => { const nx = dir === 'down' ? (k.from === cur ? k.to : null) : (k.to === cur ? k.from : null); if (nx && !out.has(nx)) { out.add(nx); walk(nx, dir); } });
    walk(id, 'down'); walk(id, 'up');
    return out;
  }

  // ------------------------------------------------------------------ code level from a repository scan (codescan.js)
  // Adds, updates and removes the imported elements (key: src = path or path#symbol) and their relationships;
  // elements drawn by hand and the links to components stay. o: { detail: 'symbols'|'modules', tests, packages, webBase, branch, max }
  function mergeCode(model, scan, o) {
    o = o || {};
    const lx = ensure(model), L = 'c4-code';
    const link = (p, line, tree) => {
      if (!o.webBase) return p;
      const b = o.webBase.replace(/\/+$/, ''), br = encodeURIComponent(o.branch || 'main').replace(/%2F/g, '/');
      const kind = tree ? 'tree' : 'blob';
      return /gitlab/i.test(b) ? `${b}/-/${kind}/${br}/${p}${line ? '#L' + line : ''}` : `${b}/${kind}/${br}/${p}${line ? '#L' + line : ''}`;
    };
    const want = [], dirs = new Set();
    const langName = l => (l === 'python' ? 'Python' : l === 'ts' ? 'TypeScript' : 'JavaScript');
    const dirOf = p => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '.');
    (scan.files || []).forEach(f => {
      if (f.test && !o.tests) return;
      const dir = dirOf(f.path), tech = langName(f.lang);
      if (o.packages !== false) dirs.add(dir);
      const base = f.path.split('/').pop().replace(/\.(py|[cm]?[jt]sx?)$/, '');
      const name = f.lang === 'python' ? (base === '__init__' ? dir.split('/').pop() + ' (__init__)' : base) : base;
      want.push({ src: f.path, type: f.test ? 'c4-test' : 'c4-file', name, desc: f.doc || '', tech, url: link(f.path, 0), parent: o.packages !== false ? 'dir:' + dir : null, deps: f.deps || [], dir });
      if (o.detail === 'modules' || f.test) return;
      (f.classes || []).forEach(c => want.push({ src: f.path + '#' + c.name, type: (c.bases || []).some(b => /Protocol|ABC/.test(b)) ? 'c4-interface' : 'c4-class', name: c.name, desc: c.doc || '', tech, url: link(f.path, c.line), parent: f.path, bases: c.bases || [], dir }));
      (f.interfaces || []).forEach(c => want.push({ src: f.path + '#' + c.name, type: 'c4-interface', name: c.name, desc: c.doc || '', tech, url: link(f.path, c.line), parent: f.path, dir }));
      (f.functions || []).filter(fn => o.private || !fn.name.startsWith('_')).forEach(fn => want.push({ src: f.path + '#' + fn.name + '()', type: 'c4-method', name: fn.name + '()', desc: fn.doc || '', tech, url: link(f.path, fn.line), parent: f.path, dir }));
    });
    [...dirs].sort().reverse().forEach(d => want.unshift({ src: 'dir:' + d, type: 'c4-module', name: d === '.' ? '(repository root)' : d.split('/').pop(), desc: d === '.' ? '' : d, tech: '', url: d === '.' ? (o.webBase || '') : link(d, 0, true), dir: d, parent: d !== '.' && dirs.has(dirOf(d)) ? 'dir:' + dirOf(d) : null }));
    const max = o.max || 600;
    if (want.length > max) return { error: `The repository has ${want.length} code elements at this level of detail (limit ${max}). Choose a subfolder, or import modules only.`, total: want.length };
    // existing imported elements
    const have = new Map(lx.nodes.filter(n => n.layer === L && n.src).map(n => [n.src, n]));
    lx.edges = lx.edges.filter(e => !e.auto);
    // layout: one column per package, the modules and their classes and functions below it
    const hand = lx.nodes.filter(n => n.layer === L && !n.src);
    const x0 = hand.length ? Math.max(...hand.map(n => n.x)) + 320 : 0;
    const cols = [...new Set(want.map(w => w.dir))].sort();
    const colX = {}, colY = {};
    cols.forEach((d, i) => {
      const ex = [...have.values()].filter(n => n.src === 'dir:' + d || (n.src && !n.src.startsWith('dir:') && dirOf(n.src.split('#')[0]) === d));
      colX[d] = ex.length ? Math.min(...ex.map(n => n.x)) : x0 + i * 230;
      colY[d] = ex.length ? Math.max(...ex.map(n => n.y)) + 90 : 0;
    });
    const ids = {}; let added = 0, updated = 0, removed = 0;
    want.forEach(w => {
      const ex = have.get(w.src);
      if (ex) { Object.assign(ex, { type: w.type, name: w.name, tech: w.tech, url: w.url }); if (w.desc) ex.desc = w.desc; have.delete(w.src); ids[w.src] = ex.id; updated++; return; }
      const id = newId(model, 'lc');
      const indent = w.type === 'c4-class' || w.type === 'c4-method' || w.type === 'c4-interface' ? 24 : 0;
      lx.nodes.push({ id, layer: L, type: w.type, name: w.name, desc: w.desc, tech: w.tech, url: w.url, x: colX[w.dir] + indent, y: colY[w.dir], src: w.src });
      colY[w.dir] += w.type === 'c4-module' ? 100 : 84;
      ids[w.src] = id; added++;
    });
    have.forEach(n => { removeElement(model, n.id); removed++; });
    // relationships: package/module contains, imports use, classes extend or implement classes of the repository
    const bySym = {}; want.forEach(w => { if (w.src.includes('#')) bySym[w.name] = bySym[w.name] || w; });
    const edge = (a, b, kind) => { if (a && b && a !== b && !lx.edges.some(e => e.from === a && e.to === b && e.kind === kind)) lx.edges.push({ id: newId(model, 'la'), from: a, to: b, kind, label: '', auto: true }); };
    want.forEach(w => {
      if (w.parent) edge(ids[w.parent], ids[w.src], 'contains');
      (w.deps || []).forEach(d => edge(ids[w.src], ids[d], 'uses'));
      (w.bases || []).forEach(b => { const t = bySym[b.split('.').pop()]; if (t && t.src !== w.src) edge(ids[w.src], ids[t.src], t.type === 'c4-interface' ? 'implements' : 'extends'); });
    });
    return { added, updated, removed, total: want.length };
  }

  // compact JSON of the layers for the LLM
  function compact(model, notation) {
    const nt = NOTATIONS[notation]; if (!nt) return null;
    const lx = lxOf(model);
    const els = lx.nodes.filter(n => nt.layers.includes(n.layer));
    const ids = new Set(els.map(n => n.id));
    return {
      notation: nt.name,
      layers: nt.layers.map(l => ({ id: l, name: LAYERS[l].name, linksDownTo: LAYERS[l].down.map(d => d === 'logical' ? 'azure' : d) })).concat([{ id: 'azure', name: LOGICAL[notation].name }]),
      elements: els.map(n => ({ id: n.id, layer: n.layer, type: TYPES[n.type].label, name: n.name || '', desc: n.desc || undefined, tech: n.tech || undefined, url: n.url || undefined })),
      relationships: lx.edges.filter(e => ids.has(e.from) && ids.has(e.to)).map(e => ({ from: e.from, to: e.to, kind: e.kind, label: e.label || undefined })),
      crossLayerLinks: lx.links.filter(l => ids.has(l.from)).map(l => ({ from: l.from, to: l.to, kind: l.kind }))
    };
  }

  const api = {
    NOTATIONS, LAYERS, LOGICAL, TYPES, TYPE_LIST, RELS, LINK_KINDS, ICONS,
    lxLevels, stack, layerOfLevel, notationOf, ensure, lxOf, elementsOf, elById, azById, anyById, layerOfId, linksDown, linksUp, newId, downLayers, removeElement, prune,
    defaultRel, defaultLink, talks, relsFor, resolveUrl, mergeCode, requestTrace, requestStarts, breachTrace, chain, shortestNet, symbol, tileSvg, iconSvg, sizeOf, wrap, isExternal, analyze, compact, azureOf, parentOf, reachable, azureAdjacency
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SB = root.SB || {};
  root.SB.notation = api;
})(typeof window !== 'undefined' ? window : globalThis);
