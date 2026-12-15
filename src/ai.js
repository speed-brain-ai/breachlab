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

  window.AI = { validate, command, compactModel };
})();
