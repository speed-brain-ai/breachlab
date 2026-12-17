// LLM integration: serialise the map, ask for a verdict or for edit actions,
// and parse the JSON the model returns.
'use strict';

(function () {
  const C = window.Catalog;

  function compactModel(model) {
    return {
      nodes: model.nodes.map(n => ({ id: n.id, kind: n.kind, label: n.label, layer: (C.COMP_BY_KIND[n.kind] || {}).layer, props: n.props, inside: model.zones.filter(z => n.x >= z.x && n.x <= z.x + z.w && n.y >= z.y && n.y <= z.y + z.h).map(z => z.id) })),
      containers: model.zones.map(z => ({ id: z.id, kind: z.kind, label: z.label, props: z.props })),
      connections: model.edges.map(e => ({ from: e.from, to: e.to, kind: e.kind, label: e.label || undefined }))
    };
  }

  const KINDS = C.COMPONENTS.map(c => `${c.kind} (${c.label}; props: ${c.props.map(p => p.key + (p.options ? '=' + p.options.join('|') : ':' + p.type)).join(', ') || 'none'})`).join('\n');

  const VALIDATE_SYSTEM = `You are a senior Azure security architect and red-team simulation judge for a European enterprise.
You receive an Azure architecture as JSON (nodes with kinds and settings, containers such as VNets, subscriptions, management groups and regions, and connections).
Connections of kind "traffic", "private link" and "peering" carry network traffic; "identity", "logs" and "sync" are relationships.
Judge it against the Azure landing zone and Microsoft Foundry baseline guidance and EU requirements (GDPR, EU Data Boundary, EU AI Act):
network isolation (private endpoints, public network access, egress through Azure Firewall with FQDN allow-list, WAF for public apps, private DNS),
identity (Entra ID, Conditional Access with phishing-resistant MFA, PIM, managed identities instead of API keys),
detection (Log Analytics, Sentinel, Defender for Cloud), governance (Azure Policy Deny, budgets, IaC with OIDC), data residency (EU regions, no Global model deployments for personal data).
Simulate realistic attacks (credential theft, leaked keys, public exposure, prompt-injection exfiltration via agents, lateral movement) and decide whether the simulation is a SUCCESS (no realistic breach path) or FAILURE.

Answer with ONE JSON object only, no markdown, using exactly this shape:
{"verdict":"pass"|"fail","score":0-100,"summary":"2-3 sentences",
 "findings":[{"severity":"critical"|"high"|"medium"|"low","pillar":"sec"|"gov"|"cost"|"data"|"people","title":"short","detail":"why it matters and what happens in the attack","nodes":["node ids"],"attackPath":["ordered node ids from attacker or source to the compromised target; use 'ghost:attacker' as the first element if no attacker node exists"],"fix":{"type":"props","id":"node id","props":{"key":"value"}} or {"type":"add","kind":"component kind","near":"node id"} or null}]}
Only reference node ids that exist (plus 'ghost:attacker'). Keep at most 8 findings, most severe first.`;

  const COMMAND_SYSTEM = `You control an Azure architecture diagram editor. The user describes a change in natural language (English or German).
Return ONE JSON object only, no markdown:
{"explanation":"one or two sentences in the user's language","actions":[...]}
Allowed actions:
{"op":"add","id":"new-unique-id","kind":"<component kind>","label":"optional","near":"existing node id (optional)","props":{...optional}}
{"op":"connect","from":"node id","to":"node id","kind":"traffic"|"private link"|"peering"|"identity"|"logs"|"sync","label":"optional"}
{"op":"disconnect","from":"node id","to":"node id"}
{"op":"set","id":"node id","props":{...},"label":"optional new label"}
{"op":"remove","id":"node id"}
{"op":"addZone","id":"new id","kind":"tenant|mg|subscription|rg|region|vnet|subnet|campus","label":"text","around":["node ids it should enclose"]}
Use only these component kinds:
${KINDS}
Use existing ids from the JSON. Keep actions minimal and ordered so connections reference nodes that exist.`;

  // robust JSON from the model: completed, repaired or asked again (src/llmjson.js)
  async function askJson(system, user, maxTokens, expect) {
    const a = await window.SB.llmjson.ask({ host: window.host, system, user, maxTokens, expect, proseKey: false });
    return a.value;
  }

  async function validate(model, localFindings) {
    const user = 'Architecture JSON:\n' + JSON.stringify(compactModel(model)) +
      '\n\nFor reference, a simple local rule engine reported: ' + JSON.stringify(localFindings.map(f => ({ severity: f.severity, title: f.title }))) +
      '\nGive your own independent judgement.';
    const r = await askJson(VALIDATE_SYSTEM, user, 6000, ['verdict']);
    const ids = new Set(model.nodes.map(n => n.id));
    r.findings = (r.findings || []).map((f, i) => ({
      id: 'A' + (i + 1), source: 'ai', rule: 'AI',
      severity: ['critical', 'high', 'medium', 'low'].includes(f.severity) ? f.severity : 'medium',
      pillar: f.pillar || 'sec', title: String(f.title || 'Finding'), detail: String(f.detail || ''),
      nodes: (f.nodes || []).filter(id => ids.has(id)),
      path: (f.attackPath || []).filter(id => ids.has(id) || id === 'ghost:attacker'),
      implicit: [], fix: sanitizeFix(f.fix, ids)
    }));
    r.verdict = r.verdict === 'pass' ? 'pass' : 'fail';
    r.score = Math.max(0, Math.min(100, Number(r.score) || 0));
    return r;
  }

  // ------------------------------------------------------------------ layers (ArchiMate / C4 on top of the Azure map)
  const LAYERS_SYSTEM = `You are a senior enterprise architect reviewing an architecture that is modelled in layers on top of an Azure deployment.
You receive JSON with the notation (ArchiMate 3.2 or the C4 model), the layers top-down, their elements, the relationships inside each layer,
the cross-layer links (from an element to the element in the layer below that realises / serves / contains it, or to the Azure resource it is deployed on)
and the Azure map (resources and their network connections).
Find MISSING CONNECTIONS and contradictions between the layers, for example:
- business processes or services that no application supports; application components or containers that run on no Azure resource;
- elements that talk to each other in an upper layer, but whose Azure resources have no network path (traffic, private link or peering);
- C4: containers without a parent system, relationships between containers whose systems are not related in the context layer;
- ArchiMate: data objects nobody accesses, application services that serve nothing, capabilities nothing realises;
- Azure resources that no upper-layer element uses (cost), and relationships whose direction or kind is clearly wrong.
Answer with ONE JSON object only, no markdown, exactly this shape:
{"summary":"2-3 sentences","score":0-100,
 "findings":[{"severity":"high"|"medium"|"low","title":"short","detail":"what is missing and why it matters","elements":["element ids"],"azure":["Azure node ids"],
   "fix":{"type":"link","from":"upper element id","to":"lower element id or Azure node id"} or {"type":"relate","from":"element id","to":"element id of the same layer","kind":"relationship kind"} or null}]}
Only use ids from the JSON. Propose a fix only when the right target is clear from the names. At most 10 findings, most important first.`;

  async function validateLayers(model, notation, localFindings) {
    const N = window.SB.notation;
    const layers = N.compact(model, notation);
    const azure = { resources: model.nodes.map(n => ({ id: n.id, kind: n.kind, label: n.label })), connections: model.edges.map(e => ({ from: e.from, to: e.to, kind: e.kind || 'traffic' })) };
    const kinds = Object.keys(N.RELS[notation] || {});
    const user = 'Layers JSON:\n' + JSON.stringify(layers) + '\n\nAzure map JSON:\n' + JSON.stringify(azure) +
      '\n\nAllowed relationship kinds: ' + kinds.join(', ') +
      '\n\nFor reference, the local layer check reported: ' + JSON.stringify(localFindings.map(f => ({ severity: f.severity, title: f.title }))) +
      '\nGive your own independent judgement; do not just repeat the local findings.';
    const r = await askJson(LAYERS_SYSTEM, user, 5000, ['findings']);
    const els = new Set(N.lxOf(model).nodes.map(n => n.id)), az = new Set(model.nodes.map(n => n.id));
    const fix = f => {
      if (!f || typeof f !== 'object') return null;
      if (f.type === 'link' && els.has(f.from) && (els.has(f.to) || az.has(f.to))) return { type: 'link', from: f.from, to: f.to };
      if (f.type === 'relate' && els.has(f.from) && els.has(f.to) && f.from !== f.to) return { type: 'relate', from: f.from, to: f.to, kind: kinds.includes(f.kind) ? f.kind : null };
      return null;
    };
    r.findings = (Array.isArray(r.findings) ? r.findings : []).slice(0, 12).map((f, i) => ({
      id: 'XA' + (i + 1), source: 'ai', rule: 'AI_LAYER', pillar: 'gov',
      severity: ['high', 'medium', 'low'].includes(f.severity) ? f.severity : (f.severity === 'critical' ? 'high' : 'medium'),
      title: String(f.title || 'Missing connection'), detail: String(f.detail || ''),
      elements: (Array.isArray(f.elements) ? f.elements : []).filter(id => els.has(id)),
      azure: (Array.isArray(f.azure) ? f.azure : []).filter(id => az.has(id)),
      fix: fix(f.fix)
    }));
    r.findings.forEach(f => { f.open = f.elements[0]; });
    r.score = Math.max(0, Math.min(100, Number(r.score) || 0));
    r.summary = String(r.summary || '');
    return r;
  }

  function sanitizeFix(fix, ids) {
    if (!fix || typeof fix !== 'object') return null;
    if (fix.type === 'props' && ids.has(fix.id) && fix.props && typeof fix.props === 'object') return { type: 'props', id: fix.id, props: fix.props };
    if (fix.type === 'add' && C.COMP_BY_KIND[fix.kind]) return { type: 'add', kind: fix.kind, near: ids.has(fix.near) ? fix.near : undefined };
    return null;
  }

  async function command(model, text) {
    const user = 'Current architecture JSON:\n' + JSON.stringify(compactModel(model)) + '\n\nRequested change:\n' + text;
    const r = await askJson(COMMAND_SYSTEM, user, 4000, ['actions']);
    r.actions = Array.isArray(r.actions) ? r.actions : [];
    return r;
  }

  window.AI = { validate, validateLayers, command, compactModel };
})();
