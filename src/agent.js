// The BreachLab agent: a chat assistant that
//  - answers questions about the app from the handbook (small RAG: BM25 + optional BGE-M3 embeddings),
//  - explains Azure services and the current architecture,
//  - works out use cases with the user and builds them step by step on the map,
//  - writes arc42 content and technical notes.
// Without an API key it answers from the handbook only.
'use strict';

(function () {
  const L = (x, v) => (window.SB && window.SB.i18n ? window.SB.i18n.t(x, v) : x);
  const core = window.SB.core;
  const { S, C, $, $$, esc, toast } = core;
  const bus = window.SB.bus;
  const H = () => window.SB.host;

  // ------------------------------------------------------------------ handbook: sections and chunks
  const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const HB = (() => {
    const md = String(window.HANDBOOK || '');
    const parts = md.split(/\n(?=## )/);
    const sections = parts.filter(p => p.startsWith('## ')).map(p => {
      const title = p.split('\n')[0].replace(/^##\s+/, '').trim();
      return { id: slug(title), title, body: p.split('\n').slice(1).join('\n').trim() };
    });
    const chunks = [];
    sections.forEach(s => {
      let buf = '';
      s.body.split(/\n(?=\n|- |\d+\. )/).forEach(par => {
        if ((buf + par).length > 900 && buf) { chunks.push({ section: s.id, title: s.title, text: buf.trim() }); buf = ''; }
        buf += par + '\n';
      });
      if (buf.trim()) chunks.push({ section: s.id, title: s.title, text: buf.trim() });
    });
    return { sections, chunks };
  })();

  // retrieval: keyword ranking (BM25) fused with BGE-M3 similarity when semantic search is on
  let lex = null, semHashes = null, semBusy = false;
  async function semanticOn() { try { const s = await window.host.getSettings(); return s.semanticSearch === true && !!window.host.isElectron; } catch (e) { return false; } }
  async function ensureSem() {
    if (semHashes || semBusy) return semHashes;
    semBusy = true;
    try { const r = await H().searchIndex(HB.chunks.map(c => ({ text: `${c.title}\n${c.text}` }))); semHashes = r.hashes; } catch (e) { semHashes = null; }
    semBusy = false;
    return semHashes;
  }
  async function retrieve(query, k) {
    k = k || 4;
    const Sx = window.SB.search;
    if (!lex) lex = Sx.buildLexical(HB.chunks.map(c => ({ title: c.title, text: c.text })));
    const lexR = Sx.lexicalSearch(lex, query);
    let semR = [];
    if (await semanticOn()) {
      const hs = await ensureSem();
      if (hs) { try { const sc = await H().searchQuery(query, hs); semR = sc.map((s, i) => ({ i, score: s })).filter(x => x.score != null && x.score >= 0.35).sort((a, b) => b.score - a.score).slice(0, 12); } catch (e) { semR = []; } }
    }
    const fused = Sx.fuse(lexR, semR);
    return { hits: fused.slice(0, k).map(r => Object.assign({ score: r.s, sem: r.sem }, HB.chunks[r.i])), semantic: semR.length > 0 };
  }

  // ------------------------------------------------------------------ handbook viewer (F1)
  function handbook(sectionId, query) {
    const md = s => window.SB.notes.render(s.body.replace(/^- /gm, '- '));
    $('#modalCard').className = 'modal-card wide hb';
    $('#modalCard').innerHTML = `<div class="hb-head"><h2>Handbook</h2><input id="hb-q" type="search" placeholder="Search the handbook (German or English)…" value="${esc(query || '')}"><button id="hb-close" class="primary">Close</button></div>
      <div class="hb-grid"><nav class="hb-toc">${HB.sections.map(s => `<a data-sec="${s.id}">${esc(s.title)}</a>`).join('')}</nav><div class="hb-body" id="hb-body"></div></div>`;
    $('#modal').classList.remove('hidden');
    const show = id => {
      const s = HB.sections.find(x => x.id === id) || HB.sections[0];
      $('#hb-body').innerHTML = `<h2 style="font-family:var(--serif)">${esc(s.title)}</h2>${md(s)}<div class="row" style="margin-top:14px"><button id="hb-ask">Ask the agent about this</button></div>`;
      $$('#modalCard .hb-toc a').forEach(a => a.classList.toggle('on', a.dataset.sec === s.id));
      $('#hb-ask').onclick = () => { core.closeModal(); open(); send(`Explain "${s.title}" from the handbook with an example in my current architecture.`); };
      $('#hb-body').scrollTop = 0;
    };
    $$('#modalCard .hb-toc a').forEach(a => a.onclick = () => show(a.dataset.sec));
    $('#hb-close').onclick = core.closeModal;
    let t = null;
    $('#hb-q').addEventListener('input', () => { clearTimeout(t); t = setTimeout(async () => {
      const q = $('#hb-q').value.trim(); if (!q) return show(HB.sections[0].id);
      const r = await retrieve(q, 8);
      const seen = new Set(); r.hits = r.hits.filter(h => !seen.has(h.section) && seen.add(h.section));
      $('#hb-body').innerHTML = `<div class="muted" style="margin-bottom:8px">${r.semantic ? 'Hybrid search (keywords + BGE-M3)' : 'Keyword search'} · ${r.hits.length} matches</div>` + (r.hits.map(h => `<div class="hb-hit" data-sec="${h.section}"><b>${esc(h.title)}</b><div class="muted">${esc(h.text.slice(0, 220))}…</div></div>`).join('') || '<div class="muted">No match.</div>');
      $$('#hb-body .hb-hit').forEach(el => el.onclick = () => show(el.dataset.sec));
    }, 200); });
    if (query) $('#hb-q').dispatchEvent(new Event('input')); else show(sectionId);
  }

  // ------------------------------------------------------------------ context for the model
  const LAYER = k => (C.COMP_BY_KIND[k] || {}).layer;
  function architectureJson() {
    const m = S.model;
    return {
      name: S.project ? S.project.name : '',
      nodes: m.nodes.map(n => ({ id: n.id, kind: n.kind, label: n.label, layer: core.compOf(n).layer, props: n.props, ...(n.kind === 'custom' ? { type: (n.look || {}).type, desc: (n.look || {}).desc } : {}), ...(n.notes ? { notes: n.notes.slice(0, 300) } : {}), inside: m.zones.filter(z => n.x >= z.x && n.x <= z.x + z.w && n.y >= z.y && n.y <= z.y + z.h).map(z => z.id) })),
      containers: m.zones.map(z => ({ id: z.id, kind: z.kind, label: z.label })),
      connections: m.edges.map(e => ({ from: e.from, to: e.to, kind: core.styleOf(e.kind).builtin ? e.kind : core.styleOf(e.kind).name, label: e.label || undefined })),
      usecases: (m.usecases || []).map(u => ({ id: u.id, name: u.name, story: u.story, actor: u.actor, service: u.service, steps: (u.steps || []).map(s => s.node) }))
    };
  }
  function projectSummary() {
    const p = S.project; if (!p) return {};
    return { name: p.name, customer: p.customer, description: p.description, goals: p.goals, constraints: p.constraints, kpis: (p.kpis || []).map(k => `${k.name}: target ${k.target} ${k.unit || ''}${k.actual != null ? ', actual ' + k.actual : ''}`), stakeholders: (p.stakeholders || []).map(s => s.name), adrs: (p.adrs || []).map(a => `${a.id} ${a.title} (${a.status})`) };
  }
  function uiState() {
    const sel = S.sel && S.sel.type === 'node' ? core.nodeById(S.sel.id) : null;
    return { level: S.level, view: S.mode, selected: sel ? { id: sel.id, label: sel.label, kind: sel.kind } : null, focusedUseCase: S.ucActive || null, lastScore: S.findings ? S.findings.score : null };
  }
  const KIND_LIST = C.COMPONENTS.map(c => `${c.kind} (${c.label}, L${c.layer})`).join('; ');
  const SYSTEM = `You are the BreachLab agent inside the BreachLab desktop app (an Azure AI architecture simulator by speedbrain). The user is an experienced IT architect who is new to AI/ML and wants to understand what he shows.
Your jobs:
1. Handbook: answer questions about how to use BreachLab with the HANDBOOK EXCERPTS given in each message. Prefer them; if they do not cover the question, say so briefly. Never invent app features.
2. Coach: explain Azure services and the user's current architecture (ARCHITECTURE JSON) in plain language, with the reason why each part is needed.
3. Co-designer: work out use cases with the user. Ask at most two focused questions at a time (who are the users, what service do they get, which data, which constraints) until the use case is clear. When the user agrees (or asks you to build), return actions that build the solution step by step on the map in a sensible order: user and entry point, network path, application, AI or ML service, data, identity, protection and monitoring; then a "usecase" action with the ordered steps, then "playUsecase".
4. Writer: on request write arc42 content (goals, constraints, stakeholders, decisions) with the "project" action and technical notes with the "notes" action.
5. Project folder: the message may contain PROJECT FOLDER material (the user's minutes, notes, documents, e-mails, slides, spreadsheets and whiteboards; whiteboards come as shapes and connections, sometimes with an image). Use it as the user's sources: answer from it, derive arc42 chapters, the building blocks of level 2 (logical map) and the inside of a block on level 3 (technical level) from it, and name the file in brackets, e.g. (material/minutes.pdf). For longer texts (an arc42 chapter, a level 2 or level 3 description, a summary of material) use the "file" action: it writes a Markdown file into notes/ that opens in the notepad. Never claim something is in a file that the excerpts do not show.
Rules: reply in the user's language (German or English), concise, Markdown allowed (short lists, bold). Reuse existing node ids. New ids: short, unique, lowercase. Only these component kinds: ${KIND_LIST}. Use "custom" with "addCustom" for anything not in the list (for example a website, an ERP or a partner system). Do not remove things unless asked. No secrets in the map.
Answer with ONE JSON object only, no code fences:
{"reply":"markdown text","actions":[],"suggestions":["up to 3 short follow-ups the user may click"],"sources":["handbook section titles you used"]}
Allowed actions:
{"op":"add","id":"new id","kind":"<kind>","label":"text","near":"node id"}
{"op":"addCustom","id":"new id","label":"text","type":"type name","icon":"cube|webpage|chat|gpu|dbtower|users|folder|flask|target","color":"#rrggbb","layer":0-8,"near":"node id","desc":"what it does"}
{"op":"connect","from":"id","to":"id","kind":"traffic|private link|peering|identity|logs|sync","label":"text"}
{"op":"disconnect","from":"id","to":"id"}
{"op":"set","id":"node id","props":{},"label":"text"}
{"op":"remove","id":"node id"}
{"op":"addZone","id":"new id","kind":"tenant|mg|subscription|rg|region|vnet|subnet|campus","label":"text","around":["node ids"]}
{"op":"usecase","id":"existing or new id","name":"text","story":"As a … I want … so that …","actor":"node id","service":"node id","value":"text","sla":"text","steps":[{"node":"id","text":"what happens"}]}
{"op":"playUsecase","id":"use case id"}
{"op":"focus","id":"node id"}
{"op":"level","to":"architecture|logical|technical","id":"node id for technical"}
{"op":"project","description":"text","goals":["…"],"constraints":["…"],"stakeholders":[{"name":"","role":"","power":1-5,"interest":1-5,"expectations":""}],"adrs":[{"title":"","status":"proposed|accepted","context":"","decision":"","consequences":""}]}
{"op":"notes","id":"node id","text":"markdown"}
{"op":"lines","show":["kinds"],"hide":["kinds"]}
{"op":"file","path":"notes/<name>.md","content":"markdown","mode":"create|replace|append"}
{"op":"open","what":"handbook|settings|projects|search|bicep|simulate|azcheck|templates|project-agent"}`;

  // ------------------------------------------------------------------ chat state and UI
  // chat: { role, content, spec ('reception'|'guide'|'project'|'consultant'|'judge'), sources?, actions?, suggestions?, state?, html?, card?, handoff?, local? }
  const chat = [];
  let busy = false;
  // AI desk: who answers now, whether the user chose the specialist himself, and what the reception last asked about
  const desk = { spec: null, lock: false, domain: 'application', sig: '' };
  const autoApply = () => localStorage.getItem('sbsim.agentAuto') === '1';
  const online = async () => { try { return !!(window.host.isElectron && (await window.host.getSettings()).hasKey); } catch (e) { return false; } };
  function open(force) {
    const p = $('#agentPanel');
    const show = force != null ? force : p.classList.contains('hidden');
    p.classList.toggle('hidden', !show);
    $('#agentBtn').classList.toggle('on', show);
    if (show) { greet(); draw(); setTimeout(() => $('#agentInput').focus(), 50); }
  }
  // the reception asks what fits the place the user is at, once per place
  // replaceOnly: a new selection only refreshes an unanswered greeting, it never adds a message
  async function greet(force, replaceOnly) {
    const D = window.SB.desk; if (!D) return;
    const c = D.context(), sg = D.sig(c);
    if (!force && sg === desk.sig && chat.length) return;
    const last = chat[chat.length - 1];
    const fresh = last && last.spec === 'reception' && last.local && !last.handoff;
    if (replaceOnly && !fresh) return;
    desk.sig = sg;
    const g = D.greeting(c, await online());
    const m = { role: 'assistant', spec: 'reception', local: true, content: g.text, suggestions: g.sugg };
    if (fresh) chat[chat.length - 1] = m; else chat.push(m);
    draw();
  }
  // open the desk with a given specialist (menu "AI consultant", context buttons)
  function openDesk(spec) {
    if (spec && window.SB.desk.SPECS[spec]) { desk.spec = spec; desk.lock = false; }
    open(true);
    if (spec === 'consultant') {
      const A = window.SB.advisor;
      chat.push({ role: 'assistant', spec: 'consultant', local: true, content: L('Which area should I look at? I know your project, its KPIs and the map.'), suggestions: Object.keys(A.QUICK).map(d => ({ text: L(A.QUICK[d][0]), spec: 'consultant', domain: d })) });
      draw();
    }
  }
  const STARTERS = ['Build a use case with me, step by step', 'How do I create a use case?', 'Explain the selected component', 'What does Simulate check, and what not?', 'Write the arc42 goals and decisions from the map', 'Start a new solution from scratch'];
  const specName = k => k === 'reception' ? 'Reception' : ((window.SB.desk && window.SB.desk.SPECS[k]) || { name: k }).name;
  const suggHtml = list => `<div class="ag-sugg">${list.map(x => typeof x === 'string' ? `<button data-sugg="${esc(x)}">${esc(x)}</button>` : `<button data-sugg="${esc(x.text)}" ${x.spec ? `data-spec="${x.spec}"` : ''} ${x.domain ? `data-domain="${x.domain}"` : ''} title="${x.spec ? esc(specName(x.spec)) : ''}">${esc(x.text)}</button>`).join('')}</div>`;
  function handoffHtml(m) {
    const h = m.handoff, D = window.SB.desk;
    const others = Object.keys(D.SPECS).filter(k => k !== h.to);
    return `<div class="ag-handoff"><span class="ag-hand-to">→ <b>${esc(D.SPECS[h.to].name)}</b>${h.to === 'consultant' && h.domain ? ' · ' + esc(D.DOMAINS[h.domain]) : ''}</span><span class="muted">${esc(D.SPECS[h.to].desc)}</span>
      ${m.last ? `<span class="ag-hand-alt">Not right? ${others.map(k => `<button class="linkbtn" data-respec="${k}">${esc(D.SPECS[k].name)}</button>`).join(' ')}</span>` : ''}</div>`;
  }
  // never show raw JSON in the chat (also for answers kept from older versions)
  const shown = c => { const h = SB.llmjson.humanize(c); return h == null ? L('The AI answer could not be read, even after an automatic repair. Please try again.') : h; };
  function msgHtml(m, i) {
    if (m.role === 'user') return `<div class="ag-msg user">${esc(m.content)}</div>`;
    if (m.handoff) return handoffHtml(Object.assign({}, m, { last: i === lastHandoff() }));
    const last = i === chat.length - 1;
    const badge = m.spec ? `<div class="ag-spec ag-spec-${m.spec}">${esc(specName(m.spec))}</div>` : '';
    return `<div class="ag-msg bot ${m.spec === 'reception' ? 'ag-reception' : ''}">${badge}${m.html != null ? m.html : window.SB.notes.render(shown(m.content))}
      ${m.sources && m.sources.length ? `<div class="ag-src">${m.sources.map(s => `<button data-hb="${esc(slug(s))}" title="Open in the handbook">📖 ${esc(s)}</button>`).join('')}</div>` : ''}
      ${m.card ? `<div class="ag-card"><div><b>Project draft</b> · ${m.card.changed.length ? esc(m.card.changed.join(', ')) + ' changed' : 'no changes yet'}${m.card.complete ? ` · ${m.card.complete} % complete` : ''}</div><button class="primary" data-review="1">Review and apply…</button></div>` : ''}
      ${m.actions && m.actions.length ? planHtml(m, i) : ''}
      ${m.suggestions && m.suggestions.length && last && !busy ? suggHtml(m.suggestions) : ''}</div>`;
  }
  const lastHandoff = () => { for (let i = chat.length - 1; i >= 0; i--) if (chat[i].handoff) return i; return -1; };
  function draw() {
    const box = $('#agentLog');
    const sel = $('#deskSpec'); if (sel) sel.value = desk.lock ? desk.spec : '';
    if (!chat.length) {
      box.innerHTML = `<div class="ag-intro"><b>Hi, I'm the BreachLab agent.</b><br>Ask me how something works in the app, let me explain your architecture, or work out a use case together and I'll build it on the map step by step.</div>
        <div class="ag-sugg">${STARTERS.map(s => `<button data-sugg="${esc(L(s))}">${esc(L(s))}</button>`).join('')}</div>`;
    } else {
      box.innerHTML = chat.map(msgHtml).join('') + (busy ? '<div class="ag-msg bot ag-typing"><span></span><span></span><span></span></div>' : '');
    }
    box.querySelectorAll('[data-sugg]').forEach(b => b.onclick = () => send(b.dataset.sugg, b.dataset.spec || null, b.dataset.domain || null));
    box.querySelectorAll('[data-respec]').forEach(b => b.onclick = () => respec(b.dataset.respec));
    box.querySelectorAll('[data-review]').forEach(b => b.onclick = () => window.SB.projectAgent.openProject());
    box.querySelectorAll('[data-hb]').forEach(b => b.onclick = () => handbook(b.dataset.hb));
    box.querySelectorAll('[data-apply]').forEach(b => b.onclick = () => apply(Number(b.dataset.apply)));
    box.querySelectorAll('[data-skip]').forEach(b => b.onclick = () => { chat[Number(b.dataset.skip)].state = 'skipped'; draw(); });
    window.SB.notes.bindLinks(box);
    box.scrollTop = box.scrollHeight;
    $('#agentAuto').checked = autoApply();
  }
  function describe(a) {
    const n = id => { const x = core.nodeById(id); return x ? x.label : id; };
    switch (a.op) {
      case 'add': return `Add ${(C.COMP_BY_KIND[a.kind] || {}).label || a.kind}${a.label ? ` "${a.label}"` : ''}`;
      case 'addCustom': return `Add custom box "${a.label || a.type || 'box'}"`;
      case 'connect': return `Connect ${n(a.from)} → ${n(a.to)} (${a.kind || 'traffic'})`;
      case 'disconnect': return `Remove connection ${n(a.from)} – ${n(a.to)}`;
      case 'set': return `Change ${n(a.id)}${a.props ? ': ' + Object.entries(a.props).map(([k, v]) => `${k} = ${v}`).join(', ') : ''}`;
      case 'remove': return `Remove ${n(a.id)}`;
      case 'addZone': return `Add container ${a.label || a.kind}`;
      case 'usecase': return `Use case "${a.name}" (${(a.steps || []).length} steps)`;
      case 'playUsecase': return 'Play the use case';
      case 'focus': return `Show ${n(a.id)}`;
      case 'level': return `Open the ${a.to} level`;
      case 'project': return `Update arc42: ${['description', 'goals', 'constraints', 'stakeholders', 'adrs'].filter(k => a[k]).join(', ')}`;
      case 'notes': return `Write notes for ${n(a.id)}`;
      case 'lines': return 'Change visible line types';
      case 'file': return `${a.mode === 'append' ? 'Add to' : 'Write'} ${a.path || 'a note'} in the project folder`;
      case 'open': return `Open ${a.what}`;
      case 'fix': return `Fix finding ${a.finding}`;
      default: return a.op;
    }
  }
  function planHtml(m, i) {
    const st = m.state || 'pending';
    return `<div class="ag-plan"><div class="ag-plan-h">Plan · ${m.actions.length} step${m.actions.length === 1 ? '' : 's'}</div><ol>${m.actions.map((a, k) => `<li class="${m.done && m.done > k ? 'done' : ''}">${esc(describe(a))}</li>`).join('')}</ol>
      ${st === 'pending' ? `<div class="row"><button class="primary" data-apply="${i}">Apply step by step</button><button data-skip="${i}">Skip</button></div>` : `<div class="muted" style="font-size:12px">${st === 'applied' ? 'Applied · Ctrl+Z undoes each step' : st === 'running' ? 'Building…' : 'Skipped'}</div>`}</div>`;
  }

  // ------------------------------------------------------------------ talking to the model
  // every message goes through the reception: it picks the specialist, unless the user chose one
  async function send(text, spec, domain) {
    text = String(text || '').trim();
    if (!text || busy) return;
    if ($('#agentPanel').classList.contains('hidden')) { const p = $('#agentPanel'); p.classList.remove('hidden'); $('#agentBtn').classList.add('on'); }
    const D = window.SB.desk;
    busy = true;
    chat.push({ role: 'user', content: text });
    draw();
    const on = await online();
    // "organize the view" is a task, not a question: the app guide sorts the map (with the agent's stages when AI is on)
    if ((!spec || spec === 'guide') && /\b(organi[sz]e|untangle|spaghetti|tidy up|clean up the (map|view|layout)|sort the (map|view|connections|components)|aufr\u00e4umen|r\u00e4um\w* auf|ordnen|ordne|sortier\w*|entwirr\w*)\b/i.test(text) && window.SB.organize) {
      if (desk.spec !== 'guide') chat.push({ role: 'assistant', spec: 'reception', handoff: { to: 'guide' } });
      desk.spec = 'guide'; chat[chat.length - (chat[chat.length - 1].handoff ? 2 : 1)].spec = 'guide';
      draw();
      let msg;
      try {
        const r = await window.SB.organize.run({});
        msg = r ? { role: 'assistant', spec: 'guide', content: L('I sorted the map into a logical flow ({by}): crossings {c0} → {c1}, connections over other components {o0} → {o1}. Ctrl+Z restores the previous layout.', { by: L(r.by === 'agent' ? 'stages chosen by the agent' : 'local rules'), c0: r.before.crossings, c1: r.after.crossings, o0: r.before.overComponents, o1: r.after.overComponents }) + (r.flow ? '\n\n' + r.flow : '') }
          : { role: 'assistant', spec: 'guide', content: L('Open the logical map in the Topology view, then ask me again.') };
      } catch (e) { msg = { role: 'assistant', spec: 'guide', content: L('Sorry, that did not work: {msg}', { msg: e.message }) }; }
      busy = false; chat.push(msg); draw();
      return;
    }
    let to = spec, dom = domain;
    if (!to) {
      if (desk.lock && desk.spec) to = desk.spec;
      else { const r = await D.route(text, desk.spec, on); to = r.spec; dom = dom || r.domain; }
    }
    if (to === 'consultant') desk.domain = dom || D.domainOf(text) || desk.domain;
    if (to !== desk.spec || to === 'consultant' && dom) chat.push({ role: 'assistant', spec: 'reception', handoff: { to, domain: to === 'consultant' ? desk.domain : null } });
    desk.spec = to;
    chat[chat.length - (chat[chat.length - 1].handoff ? 2 : 1)].spec = to;   // the user message belongs to that specialist
    draw();
    let msg;
    try { msg = await SPECIALISTS[to](text, on); }
    catch (e) { msg = { role: 'assistant', content: L('Sorry, that did not work: {msg}', { msg: e.message }) }; }
    busy = false;
    if (msg) { msg.spec = msg.spec || to; chat.push(msg); }
    draw();
    if (msg && msg.actions && msg.actions.length && autoApply()) apply(chat.indexOf(msg));
  }
  // "Not right?": the last question goes to another specialist
  function respec(to) {
    const i = lastHandoff(); if (i < 0) return;
    const q = chat.slice(0, i).reverse().find(m => m.role === 'user');
    chat.splice(i);
    desk.spec = null;
    if (q) send(q.content, to);
  }
  const SPECIALISTS = {
    async guide(text, on) {
      const prev = chat.filter(m => m.spec === 'guide' && m.role === 'assistant').slice(-1)[0];
      const r = await retrieve(text + ' ' + (prev ? prev.content.slice(0, 200) : ''), 4);
      return on ? askModel(text, r) : offlineAnswer(text, r);
    },
    async project(text) {
      const r = await window.SB.projectAgent.ask(text);
      return { role: 'assistant', content: r.reply, suggestions: r.suggestions || [], card: r.error ? null : { changed: r.changed, complete: r.complete } };
    },
    async consultant(text) {
      const A = window.SB.advisor;
      const r = await A.consult(text, desk.domain);
      const recs = (r.recommendations || []).map(x => `- **${x.title}**: ${x.why || ''}${x.tradeoffs ? ` *Trade-off: ${x.tradeoffs}*` : ''}`).join('\n');
      const acts = (r.actions || []).filter(a => a && typeof a.op === 'string').slice(0, 30);
      return { role: 'assistant', content: `${r.answer || ''}${recs ? '\n\n**Recommendations**\n' + recs : ''}`, actions: acts,
        suggestions: (A.QUICK[r.domain] || []).filter(q => q !== text).slice(0, 2).map(q => ({ text: q, spec: 'consultant', domain: r.domain })) };
    },
    async judge(text, on) {
      if (!S.model.nodes.length) return { role: 'assistant', content: L('The map is empty, so there is nothing to judge yet. Build the architecture first, then ask me again.') };
      if (on) { await core.aiValidate(); return null; }   // the judge's verdict is written into this chat by the validation
      await core.simulate();
      const f = S.findings || [];
      const top = f.filter(x => x.severity === 'critical' || x.severity === 'high').slice(0, 5);
      return { role: 'assistant', content: L('The rule engine simulated the map: **score {score}/100**, {n} findings', { score: f.score != null ? f.score : '–', n: f.length }) + (top.length ? ':\n' + top.map(x => `- **${L(x.severity)}**: ${x.title}`).join('\n') : '.') + '\n\n' + L('With an AI provider (Settings → AI) the AI judge validates the map in addition.'),
        suggestions: top.length ? [{ text: 'Explain the critical findings and how to fix them', spec: 'consultant', domain: 'network' }] : [] };
    }
  };
  // the AI validation writes its progress and verdict into the desk
  function post(html, spec) {
    const m = { role: 'assistant', spec: spec || 'judge', html, content: '' };
    chat.push(m); draw();
    return { update: h => { m.html = h; draw(); }, el: m };
  }
  function offlineAnswer(text, r) {
    const secs = [...new Set(r.hits.map(h => h.section))].slice(0, 2).map(id => HB.sections.find(s => s.id === id));
    const body = secs.length ? secs.map(s => `### ${s.title}\n${s.body.split('\n').slice(0, 14).join('\n')}`).join('\n\n') : 'I found nothing in the handbook for that.';
    return { role: 'assistant', content: `${L('From the handbook:')}\n\n${body}\n\n*${window.host && window.host.isWebDemo ? L('In the Windows client I chat with your own AI model, explain your architecture and build use cases on the map.') : L('Add an API key in Settings → AI to chat with me, let me explain your architecture and build use cases on the map.')}*`, sources: secs.map(s => s.title) };
  }
  async function askModel(text, r) {
    const ctx = `HANDBOOK EXCERPTS:\n${r.hits.map(h => `[${h.title}]\n${h.text}`).join('\n\n') || '(none)'}\n\nARCHITECTURE JSON:\n${JSON.stringify(architectureJson())}\n\nPROJECT:\n${JSON.stringify(projectSummary())}\n\nUI STATE:\n${JSON.stringify(uiState())}\n\nUSER MESSAGE:\n${text}`;
    const own = chat.filter(m => m.spec === 'guide' && !m.local && !m.handoff && m.content);
    const history = own.slice(0, -1).slice(-10).map(m => ({ role: m.role, content: m.role === 'assistant' ? m.content + (m.actions && m.actions.length ? `\n[proposed ${m.actions.length} actions, ${m.state || 'pending'}]` : '') : m.content }));
    // the project folder: the parts of the user's material that fit the message (files.js)
    const folder = SB.files ? await SB.files.agentContext(text, { budget: 16000 }).catch(() => null) : null;
    const full = folder ? ctx.replace('\n\nUSER MESSAGE:\n', () => '\n\n' + folder.text + '\n\nUSER MESSAGE:\n') : ctx;
    let a;
    try { a = await SB.llmjson.ask({ host: H(), system: SYSTEM, messages: history.concat([{ role: 'user', content: full }]), maxTokens: 6000, expect: ['reply'], images: folder ? folder.images : null }); }
    catch (e) { if (e.name === 'ModelAnswerError') return { role: 'assistant', content: L('The AI answer could not be read, even after an automatic repair. Please try again.'), error: true, sources: [] }; throw e; }
    const j = a.value;
    const actions = Array.isArray(j.actions) ? j.actions.filter(a => a && typeof a.op === 'string').slice(0, 40) : [];
    const sources = [...new Set((Array.isArray(j.sources) ? j.sources : []).map(String).filter(t => HB.sections.some(s => s.title === t || slug(s.title) === slug(t))))];
    const note = a.truncated ? '\n\n*' + L('The answer was cut off. I kept the complete parts; ask me to continue if something is missing.') + '*' : '';
    return { role: 'assistant', content: (SB.llmjson.humanize(String(j.reply || '')) || '') + note, actions, suggestions: (Array.isArray(j.suggestions) ? j.suggestions : []).map(String).slice(0, 3), sources };
  }

  // ------------------------------------------------------------------ executing actions, one by one on the map
  async function apply(i) {
    const m = chat[i]; if (!m || m.state === 'running' || m.state === 'applied') return;
    m.state = 'running'; m.done = 0; draw();
    for (const a of m.actions) {
      try { await runAction(a); } catch (e) { console.warn('agent action failed', a, e); }
      m.done++; draw();
      await core.sleep(250);
    }
    m.state = 'applied'; draw();
    core.afterModelChange();
  }
  const MAP_OPS = ['add', 'connect', 'disconnect', 'set', 'remove', 'addZone'];
  async function runAction(a) {
    if (a.op === 'fix') { if (S.level !== 'logical' && window.SB.levels) await window.SB.levels.go('logical', { keepView: true }); return core.applyFix(a.finding, true); }
    if (S.level !== 'logical' && ['add', 'addCustom', 'connect', 'disconnect', 'set', 'remove', 'addZone', 'focus', 'usecase', 'playUsecase'].includes(a.op) && window.SB.levels) await window.SB.levels.go('logical', { keepView: true });
    if (MAP_OPS.includes(a.op)) {
      if (a.op === 'connect' && a.kind && !C.EDGE_KINDS.includes(a.kind)) { const t = (S.model.edgeTypes || []).find(x => x.name === a.kind || x.id === a.kind); if (t) a = Object.assign({}, a, { kind: t.id }); }
      await core.applyActions([a]);
      if (a.op === 'connect' && a.kind && (S.model.edgeTypes || []).some(t => t.id === a.kind)) { const e = S.model.edges.find(x => x.from === a.from && x.to === a.to); if (e) { e.kind = a.kind; core.afterModelChange(); } }
      if (a.op === 'add' && a.id && core.nodeById(a.id)) core.flashNode(a.id);
      return;
    }
    switch (a.op) {
      case 'addCustom': {
        await core.applyActions([{ op: 'add', id: a.id, kind: 'custom', label: a.label || a.type || 'Custom box', near: a.near }]);
        const n = core.nodeById(a.id) || S.model.nodes[S.model.nodes.length - 1];
        if (n && n.kind === 'custom') {
          n.look = { type: String(a.type || ''), icon: core.I.GLYPHS[a.icon] ? a.icon : 'cube', color: /^#[0-9a-f]{6}$/i.test(a.color || '') ? a.color : '#64748b', layer: Number.isInteger(a.layer) ? Math.max(0, Math.min(8, a.layer)) : 4, desc: String(a.desc || '') };
          core.afterModelChange(); core.flashNode(n.id);
        }
        return;
      }
      case 'usecase': {
        const steps = (a.steps || []).filter(s => s && core.nodeById(s.node)).map(s => ({ node: s.node, text: String(s.text || window.SB.usecases.stepText(s.node)) }));
        if (steps.length < 2) return;
        core.commit();
        const list = Array.isArray(S.model.usecases) ? S.model.usecases : (S.model.usecases = []);
        const ex = a.id && list.find(u => u.id === a.id);
        const uc = { id: ex ? ex.id : (a.id && /^[\w-]{2,40}$/.test(a.id) ? a.id : 'uc-' + Math.random().toString(36).slice(2, 8)), name: String(a.name || 'Use case'), story: String(a.story || ''), actor: core.nodeById(a.actor) ? a.actor : steps[0].node, service: core.nodeById(a.service) ? a.service : steps[steps.length - 1].node, value: String(a.value || ''), sla: String(a.sla || ''), steps };
        if (ex) Object.assign(ex, uc); else list.push(uc);
        a.id = uc.id;
        core.afterModelChange(); core.showTab('uc'); window.SB.usecases.focus(uc.id);
        return;
      }
      case 'playUsecase': { const list = S.model.usecases || []; const uc = list.find(u => u.id === a.id) || list[list.length - 1]; if (uc) await window.SB.usecases.play(uc.id); return; }
      case 'focus': if (core.nodeById(a.id)) bus.emit('drill', { to: 'logical', nodeId: a.id }); return;
      case 'level': if (a.to === 'technical' && core.nodeById(a.id)) bus.emit('drill', { to: 'technical', nodeId: a.id }); else if (['architecture', 'logical', 'technical'].includes(a.to)) await window.SB.levels.go(a.to); return;
      case 'project': {
        const p = S.project; if (!p) return;
        if (a.description) p.description = String(a.description);
        if (Array.isArray(a.goals) && a.goals.length) p.goals = a.goals.map(String);
        if (Array.isArray(a.constraints) && a.constraints.length) p.constraints = a.constraints.map(String);
        if (Array.isArray(a.stakeholders) && a.stakeholders.length) p.stakeholders = a.stakeholders.map(s => ({ name: String(s.name || 'Stakeholder'), role: String(s.role || ''), power: Math.max(1, Math.min(5, Number(s.power) || 3)), interest: Math.max(1, Math.min(5, Number(s.interest) || 3)), expectations: String(s.expectations || '') }));
        if (Array.isArray(a.adrs) && a.adrs.length) {
          let nr = (p.adrs || []).length;
          p.adrs = (p.adrs || []).concat(a.adrs.map(d => ({ id: 'ADR-' + String(++nr).padStart(3, '0'), title: String(d.title || 'Decision'), status: ['proposed', 'accepted', 'superseded'].includes(d.status) ? d.status : 'proposed', context: String(d.context || ''), decision: String(d.decision || ''), consequences: String(d.consequences || '') })));
        }
        window.SB.project.touch(); window.SB.project.renderTab && window.SB.project.renderTab();
        if (S.level === 'architecture') window.SB.levels.renderArch && window.SB.levels.renderArch();
        return;
      }
      case 'notes': { const n = core.nodeById(a.id); if (!n || !a.text) return; core.commit(); n.notes = n.notes && n.notes.trim() ? n.notes.trim() + '\n\n' + String(a.text) : String(a.text); n.notesAt = new Date().toISOString(); core.afterModelChange(); core.flashNode(n.id); return; }
      case 'lines': (a.hide || []).forEach(k => window.SB.lines.setHidden(k, true)); (a.show || []).forEach(k => window.SB.lines.setHidden(k, false)); return;
      case 'file': { if (!window.SB.files || !window.SB.files.has()) throw new Error(L('Writing files into the project folder needs the Windows client.')); await window.SB.files.writeFromAgent(a); return; }
      case 'open': { const what = { handbook: () => handbook(), settings: 'settings', projects: 'projects', search: 'search', bicep: 'bicep', simulate: 'simulate', azcheck: 'azcheck', templates: 'templates', 'project-agent': 'project-agent' }[a.what]; if (typeof what === 'function') what(); else if (what) core.runAct(what); return; }
      default: return;
    }
  }

  // ------------------------------------------------------------------ wiring
  const btn = document.createElement('button');
  btn.id = 'agentBtn'; btn.className = 'agentbtn'; btn.title = 'AI desk: one place for every question. It sees where you are and hands you to the right specialist (Ctrl+J)';
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5h16v10H9l-5 4z"/><path d="M8 9h8M8 12h5"/></svg><span>Ask AI</span>';
  $('#searchBtn').parentNode.insertBefore(btn, $('#searchBtn'));
  btn.onclick = () => open();
  const panel = document.createElement('div');
  panel.id = 'agentPanel'; panel.className = 'agent-panel hidden';
  panel.innerHTML = `<div class="ag-head"><b>AI desk</b><select id="deskSpec" title="Who answers: the reception picks the specialist, or you choose one"><option value="">Reception (automatic)</option><option value="guide">App guide</option><option value="project">Project agent</option><option value="consultant">Architecture consultant</option><option value="judge">Simulation judge</option></select><span class="spacer"></span><label class="check" title="Apply proposed changes without asking"><input id="agentAuto" type="checkbox"> Auto-apply</label><button id="agentHb" title="Handbook (F1)">📖</button><button id="agentClear" title="New conversation">⟲</button><button id="agentClose" class="icon" title="Close">✕</button></div>
    <div id="agentLog" class="ag-log"></div>
    <div class="ag-input"><textarea id="agentInput" rows="2" placeholder="Ask, explain or build… (Enter = send, Shift+Enter = new line)"></textarea><button id="agentSend" class="primary">Send</button></div>`;
  $('#stage').appendChild(panel);
  $('#agentClose').onclick = () => open(false);
  $('#agentHb').onclick = () => handbook();
  $('#agentClear').onclick = () => { chat.length = 0; desk.spec = null; desk.lock = false; desk.sig = ''; greet(true); };
  $('#deskSpec').onchange = ev => { const v = ev.target.value; desk.lock = !!v; desk.spec = v || null; if (v) chat.push({ role: 'assistant', spec: 'reception', handoff: { to: v, domain: v === 'consultant' ? desk.domain : null } }); draw(); };
  $('#agentAuto').onchange = ev => localStorage.setItem('sbsim.agentAuto', ev.target.checked ? '1' : '0');
  $('#agentSend').onclick = () => { const t = $('#agentInput').value; $('#agentInput').value = ''; send(t); };
  if (window.SB.voice) window.SB.voice.attach($('#agentInput'), $('#agentSend'));   // voice input (voice.js)
  $('#agentInput').addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); $('#agentSend').click(); } ev.stopPropagation(); });
  window.addEventListener('keydown', ev => {
    if (ev.ctrlKey && ev.key.toLowerCase() === 'j') { ev.preventDefault(); open(); }
    else if (ev.key === 'F1') { ev.preventDefault(); handbook(); }
  });
  Object.assign(core.ACTIONS, { agent: () => open(), handbook: () => handbook() });
  // explain a component from its context menu or anywhere else
  function explain(nodeId) { const n = core.nodeById(nodeId); if (!n) return; send(`Explain "${n.label}" (${core.compOf(n).label}) in my architecture: what does it do here, why is it needed and what would happen without it?`); }
  // handbook sections in the global search
  bus.on('model:loaded', () => { desk.spec = desk.lock ? desk.spec : null; desk.sig = ''; if (!$('#agentPanel').classList.contains('hidden')) { greet(); draw(); } });
  // a new place (level, selection, simulation) gets a new question when the desk is open
  ['level', 'selection', 'drill'].forEach(ev => bus.on(ev, () => { if (!$('#agentPanel').classList.contains('hidden') && !busy) setTimeout(() => greet(false, ev === 'selection'), 50); }));

  window.SB.agent = { open, openDesk, send, post, greet, handbook, retrieve, explain, HB, runAction, chat, desk, SYSTEM, isBusy: () => busy || chat.some(m => m.state === 'running') };
})();
