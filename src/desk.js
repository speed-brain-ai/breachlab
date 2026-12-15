// AI desk: one place to ask. A reception looks at where the user is (tab, level, selection,
// simulation) and asks the fitting question; it then hands the request to the specialist whose
// special knowledge (system context) fits: the app guide, the project agent, the architecture
// consultant or the simulation judge. The chat itself lives in agent.js.
'use strict';

(function () {
  const SB = window.SB, core = SB.core;
  const L = (x, v) => (SB.i18n ? SB.i18n.t(x, v) : x);
  const { S, esc } = core;

  const SPECS = {
    guide: { name: 'App guide', desc: 'how BreachLab works, explains your map and builds use cases on it', color: '#2ad8ca' },
    project: { name: 'Project agent', desc: 'purpose, users, data, goals, KPIs, stakeholders, constraints', color: '#b48be8' },
    consultant: { name: 'Architecture consultant', desc: 'application, model hosting, network security, data and GDPR, cost', color: '#7fa3e6' },
    judge: { name: 'Simulation judge', desc: 'checks the security of the map and judges the simulation', color: '#ffa94d' }
  };
  const DOMAINS = { application: 'Application', hosting: 'Model hosting', network: 'Network security', data: 'Data and GDPR', cost: 'Cost' };

  // ------------------------------------------------------------------ where is the user?
  function context() {
    const p = S.project || {};
    const sel = S.sel && S.sel.type === 'node' ? core.nodeById(S.sel.id) : null;
    const focus = SB.levels && SB.levels.focus && SB.levels.focus.nodeId ? core.nodeById(SB.levels.focus.nodeId) : null;
    const f = S.findings || [];
    const crit = f.filter(x => x.severity === 'critical').length, high = f.filter(x => x.severity === 'high').length;
    return {
      level: S.level || 'logical', template: !!p.transient, project: p.name || '', nodes: (S.model.nodes || []).length,
      selected: sel ? { id: sel.id, label: sel.label, kind: core.compOf(sel).label } : null,
      technical: S.level === 'technical' && focus ? { id: focus.id, label: focus.label, kind: core.compOf(focus).label } : null,
      emptyProject: !(p.goals || []).length && !(p.kpis || []).length && !(p.stakeholders || []).length,
      simulated: !!S.simulated, crit, high, score: f.score != null ? f.score : null
    };
  }
  const sig = c => [c.level, c.project, c.template, c.selected && c.selected.id, c.technical && c.technical.id, c.nodes > 0, c.simulated, c.crit, c.high].join('|');

  // the reception's opening question with suggestions that go straight to a specialist
  function greeting(c, online) {
    const s = (text, spec, domain) => ({ text, spec, domain });
    const where = c.template ? L('the template **{name}**', { name: esc(c.project) }) : `**${esc(c.project)}**`;
    let text, sugg;
    if (c.level === 'architecture') {
      text = c.emptyProject
        ? L('You are in the arc42 view of {where}. The description is still empty. Shall I work out the purpose, users, goals, KPIs and stakeholders with you?', { where })
        : L('You are in the arc42 view of {where}. What do you need: a sharper project description, advice on the architecture decisions, or help with this view?', { where });
      sugg = c.emptyProject
        ? [s(L('Describe the project with me'), 'project'), s(L('What belongs in an arc42 document?'), 'guide'), s(L('Which decisions (ADRs) does this solution need?'), 'consultant', 'application')]
        : [s(L('Check the project description for gaps'), 'project'), s(L('Review the architecture decisions'), 'consultant', 'application'), s(L('Explain the arc42 view'), 'guide')];
    } else if (c.technical) {
      const x = c.technical.label;
      text = L('You are on the technical sheet of **{label}** ({kind}). Questions about how it works, its configuration here or its cost?', { label: esc(x), kind: esc(c.technical.kind) });
      sugg = [s(L('How does {x} work, and why is it in my map?', { x }), 'guide'), s(L('Is {x} configured securely here?', { x }), 'consultant', 'network'), s(L('What does {x} cost, and how can we save?', { x }), 'consultant', 'cost')];
    } else if (c.simulated && (c.crit || c.high)) {
      text = L('The last simulation of {where} found **{crit} critical** and **{high} high** findings. Shall I explain them, help fix them, or let the AI judge validate the map?', { where, crit: c.crit, high: c.high });
      sugg = [s(L('Explain the critical findings and how to fix them'), 'consultant', 'network'), s(L('Fix the most important finding on the map'), 'guide'), s(L('Validate the map with the AI judge'), 'judge')];
    } else if (c.selected) {
      const x = c.selected.label;
      text = L('**{label}** ({kind}) is selected in {where}. What would you like to know?', { label: esc(x), kind: esc(c.selected.kind), where });
      sugg = [s(L('Explain {x} in my architecture', { x }), 'guide'), s(L('Is {x} configured securely?', { x }), 'consultant', 'network'), s(L('What should {x} be connected to?', { x }), 'guide')];
    } else if (!c.nodes) {
      text = L('The map of {where} is still empty. Shall we build your use case step by step, describe the project first, or pick a template?', { where });
      sugg = [s(L('Build a use case with me, step by step'), 'guide'), s(L('Describe the project with me first'), 'project'), s(L('Which template fits my idea?'), 'guide')];
    } else {
      text = L('You are on the map of {where} ({n} components). How can I help?', { where, n: c.nodes });
      sugg = [s(L('Explain this architecture'), 'guide'), s(L('Is this architecture secure?'), 'judge'), s(L('How can we reduce the monthly cost?'), 'consultant', 'cost'), s(L('Organize the map into a logical flow'), 'guide')];
    }
    if (!online) text += '\n\n*' + (window.host && window.host.isWebDemo
      ? L('Web demo: I answer from the handbook and the built-in playbooks. The Windows client connects your own AI model.')
      : L('No AI provider is set up: I answer from the handbook and the built-in playbooks. Settings → AI connects a model.')) + '*';
    return { text, sugg };
  }

  // ------------------------------------------------------------------ routing
  const fold = t => String(t || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
  const RULES = {
    project: [/\b(goal|goals|ziel|ziele|kpi|kpis|kennzahl|stakeholder|anforderung|requirement|rahmenbedingung|constraint|zielgruppe|user stor|projektbeschreib|project description|describe (the|my|our) project|projekt beschreib|beschreib\w* (das|mein|unser) projekt|risk class|risikoklasse|scope)\w*/, /\b(wer nutzt|who uses|business value|nutzen fur|erfolg messen|measure success)\b/],
    consultant: [/\b(cost|costs|kosten|budget|finops|ptu|gdpr|dsgvo|datenschutz|privacy|network security|netzwerk|firewall|private endpoint|expressroute|vpn|egress|hosting|host the|gpu|open model|open-source model|rag|recommend|empfehl|best practice|trade.?off|should we|sollten wir|welche[rs]? (dienst|service|modell)|which (service|model)|architecture review|architektur.?review|decision|entscheidung|adr)\w*/],
    judge: [/\b(validat|validier|judge|bewert|is (it|this|my map|the map|my architecture) secure|ist (das|die karte|meine architektur) sicher|security check|sicherheitscheck|pentest|red team|attack path|angriffspfad)\w*/],
    guide: [/\b(how do i|how can i|wie (mache|kann|finde|erstelle|lege) ich|where (is|do i)|wo (ist|finde)|button|shortcut|tastenk|handbook|handbuch|menu|men[uü]|setting|einstellung|tab|template|vorlage|use case|usecase|anwendungsfall|build|baue|bau mir|add|hinzuf|connect|verbind|explain|erklar|what is|was ist|was macht|what does)\w*/]
  };
  const DOMAIN_RULES = [
    ['cost', /\b(cost|kosten|budget|finops|ptu|cheap|gunstig|spar|save)\w*/], ['data', /\b(gdpr|dsgvo|datenschutz|privacy|personal data|personenbez|ai act|oversharing|retention)\w*/],
    ['network', /\b(network|netzwerk|firewall|private endpoint|expressroute|vpn|egress|dns|zero trust|secure|sicher)\w*/], ['hosting', /\b(hosting|host |gpu|open model|llm|model serving|endpoint|inference|ptu)\w*/]
  ];
  function domainOf(text) { const t = fold(text); const d = DOMAIN_RULES.find(([, re]) => re.test(t)); return d ? d[0] : 'application'; }
  function classify(text, c) {
    const t = fold(text), score = { guide: 0, project: 0, consultant: 0, judge: 0 };
    Object.entries(RULES).forEach(([k, res]) => res.forEach(re => { const m = t.match(new RegExp(re.source, 'g')); if (m) score[k] += m.length * 2; }));
    if (c) {
      if (c.level === 'architecture') score.project += 0.6;
      if (c.selected || c.technical) score.guide += 0.4;
      if (c.simulated && /(finding|befund|warum|why|fix|beheb)/.test(t)) score.consultant += 1;
    }
    const ranked = Object.entries(score).sort((a, b) => b[1] - a[1]);
    return { spec: ranked[0][0], score: ranked[0][1], margin: ranked[0][1] - ranked[1][1], scores: score, domain: domainOf(text) };
  }
  const ROUTER = `You are the reception of the BreachLab AI desk. BreachLab is a desktop app to design, simulate and present Azure AI architectures.
Decide which specialist should handle the user's message:
- guide: how to use BreachLab (menus, tabs, templates, settings), explaining components and the user's map, building use cases or changes on the map, writing notes.
- project: describing the project itself: purpose, users, data, business goals, KPIs, stakeholders, constraints, quality goals, GDPR or EU AI Act risk class of the project.
- consultant: expert advice and trade-offs on the architecture: application design (RAG, agents), model hosting, network security, data protection, cost; reviewing architecture decisions.
- judge: validating the security of the current map or judging the last simulation.
Also pick a consultant domain: application, hosting, network, data or cost.
Answer with ONE JSON object only: {"specialist":"guide|project|consultant|judge","domain":"application|hosting|network|data|cost","reason":"one short sentence"}`;
  async function llmRoute(text, c, current) {
    const raw = await SB.host.llmChat(ROUTER, [{ role: 'user', content: `WHERE THE USER IS: ${JSON.stringify(c)}\nCURRENT SPECIALIST: ${current || 'none'}\nMESSAGE: ${text}` }], 400);
    const p = SB.llmjson.parse(raw);
    if (!p.ok || !p.value || !p.value.specialist) throw new Error('router answer not readable');
    const j = p.value;
    return { spec: SPECS[j.specialist] ? j.specialist : 'guide', domain: DOMAINS[j.domain] ? j.domain : 'application', reason: String(j.reason || '') };
  }
  // keep the current specialist unless the message clearly belongs to another one
  async function route(text, current, online) {
    const c = context(), k = classify(text, c);
    // stay unless another specialist is clearly the better fit than the current one
    if (current && (k.spec === current || k.score < 2 || k.score - (k.scores[current] || 0) < 1.5)) return { spec: current, domain: current === 'consultant' ? k.domain : null, how: 'kept' };
    if (k.score >= 2 && k.margin >= 1) return { spec: k.spec, domain: k.domain, how: 'rules' };
    if (online) { try { const r = await llmRoute(text, c, current); return Object.assign(r, { how: 'ai' }); } catch (e) { /* fall back */ } }
    return { spec: k.score > 0 ? k.spec : 'guide', domain: k.domain, how: 'rules' };
  }

  SB.desk = { SPECS, DOMAINS, context, sig, greeting, classify, route, llmRoute, domainOf, ROUTER };
})();
