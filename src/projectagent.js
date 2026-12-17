// Project agent: helps describe a project (new or existing) in a conversation.
// It has its own system context, specialised on requirements for Azure AI solutions in the EU:
// purpose and users, data and sensitivity, goals and measurable KPIs, stakeholders, constraints,
// quality goals and regulation. It never changes the project by itself: it fills a draft, and the
// user decides which parts go into the new-project form or into the existing project.
'use strict';

(function () {
  const L = (x, v) => (window.SB && window.SB.i18n ? window.SB.i18n.t(x, v) : x);
  const SB = window.SB, core = SB.core;
  const { S, $, $$, esc, toast } = core;
  const LANG_KEY = 'sbsim.paLang';
  const sessions = new Map();   // 'wizard' or a project id -> conversation and draft
  const LIST_FIELDS = ['goals', 'constraints', 'kpis', 'stakeholders', 'adrs'];
  const FIELDS = ['name', 'customer', 'description', 'blueprint', 'goals', 'constraints', 'kpis', 'stakeholders', 'adrs'];
  const LABEL = { name: 'Name', customer: 'Customer / department', description: 'Description', blueprint: 'Blueprint', goals: 'Goals', constraints: 'Constraints', kpis: 'KPIs', stakeholders: 'Stakeholders', adrs: 'Proposed decisions (ADR)' };
  const fold = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').trim();
  const uid = () => Math.random().toString(36).slice(2, 10);
  const blueprints = () => window.Scenarios.SCENARIOS.filter(s => s.group !== 'Challenges');
  const METRICS = () => SB.project.METRICS;

  // ------------------------------------------------------------------ the special system context
  function system(sess) {
    const lang = sess.lang || 'English';
    const bps = blueprints().map(b => `- ${b.id}: ${b.name}. ${b.description}`).join('\n');
    const mets = Object.entries(METRICS()).map(([k, m]) => `- ${k}: ${m.label} (${m.unit || 'no unit'}, ${m.dir === 'min' ? 'lower is better' : 'higher is better'})`).join('\n');
    return `You are the BreachLab project agent: a senior solution architect and requirements engineer. You help the user describe an IT project for an AI solution on Microsoft Azure with a hybrid connection to the company campus, for a company in the EU. You work on WHAT the solution must deliver, for whom and why, and how success is measured. You do not design the network or pick Azure services in detail; the map in BreachLab does that.

HOW YOU WORK
- Interview the user. Ask at most two short questions per turn, in this order, skipping what is already known:
  1. Purpose and users: who uses it, for which task, through which channel (Teams, web, API, batch)?
  2. Data: which sources (SharePoint, SAP, file shares, databases, external), how sensitive (personal data, confidential, trade secrets), who may see what?
  3. Business goals: outcomes, not features. Each goal must be checkable.
  4. Success: KPIs with a number, a unit and a direction (higher or lower is better).
  5. Stakeholders: who pays, decides, must approve (CISO, data protection officer, works council), builds, runs and uses it. Rate power and interest from 1 to 5.
  6. Constraints: EU regions, private networking, identity (Entra ID), budget, deadline, existing systems, licences.
  7. Quality goals: availability, latency, answer quality, cost per use.
  8. Regulation: GDPR (personal data, DPIA needed?) and the EU AI Act risk class (prohibited, high-risk, limited risk with transparency duties, minimal) with a one-line reason.
- After every answer, update the draft with what you learned. Never invent facts. If you must assume something, mark it with "(assumption)" and add a question to openQuestions.
- Write goals as outcomes ("Engineers find the valid test standard in under a minute"), not as features.
- KPIs must be measurable. If a KPI matches one of the simulation metrics below, set "metric" to its key, so BreachLab fills in the actual value when the user runs that simulation. Otherwise leave "metric" empty.
- Propose architecture decisions (adrs) only for decisions the requirements force (for example "Data Zone EU model deployments because prompts contain personal data"), with context, decision and consequences.
- Suggest the blueprint that fits best and say in one sentence why.
- Keep "reply" short: at most 6 sentences plus your questions. Be concrete, no filler.
- Reply in the language the user writes in. Write all draft values in ${lang}.
- When the description is good enough to start, say so and tell the user to press "${sess.mode === 'project' ? 'Apply to project' : 'Use in the form'}".

PROJECT FOLDER
- The message may contain PROJECT FOLDER material: the user's own minutes, notes, documents, e-mails, slides, spreadsheets and whiteboards (described as shapes and connections; an image may be attached). Treat it as the user's sources: take facts from it instead of asking again, and name the file in brackets, e.g. (material/kickoff-minutes.pdf).
- A fact from the material is not an assumption. Where files contradict each other or the draft, say so and ask.

OUTPUT
Answer with ONE JSON object and nothing else:
{"reply": "text for the user (markdown allowed)",
 "draft": {"name": "...", "customer": "...", "description": "2-4 sentences", "blueprint": "<id>",
           "goals": ["..."], "constraints": ["..."],
           "kpis": [{"name": "...", "target": 0, "unit": "...", "direction": "max|min", "category": "...", "metric": "<key or empty>"}],
           "stakeholders": [{"name": "...", "role": "...", "power": 1, "interest": 1, "expectations": "..."}],
           "adrs": [{"title": "...", "context": "...", "decision": "...", "consequences": "..."}],
           "openQuestions": ["..."]},
 "suggestions": ["up to 3 short answers the user might give next"],
 "complete": 0}
Include in "draft" only the fields you change. A list you include replaces the whole list, so send it complete. "complete" is your estimate (0-100) of how complete the project description is.

BLUEPRINTS
${bps}

SIMULATION METRICS FOR KPIs
${mets}`;
  }
  function context(sess) {
    // the wizard's untouched example values are not the user's: the agent starts from an empty draft then
    const d = Object.assign({}, sess.ignoreBase ? {} : sess.base, sess.draft);
    let s = `CURRENT DRAFT (what the project description says now):\n${JSON.stringify(pick(d), null, 1)}`;
    if (sess.mode === 'project' && S.project) {
      const labels = (S.model.nodes || []).map(n => n.label || n.kind).slice(0, 60);
      s += `\n\nTHIS IS AN EXISTING PROJECT. Its architecture map has ${(S.model.nodes || []).length} components: ${labels.join(', ')}.`;
      if ((S.model.usecases || []).length) s += `\nUse cases: ${S.model.usecases.map(u => u.name).join('; ')}.`;
      if ((S.project.adrs || []).length) s += `\nExisting decisions (do not propose them again): ${S.project.adrs.map(a => a.id + ' ' + a.title).join('; ')}.`;
    }
    return s;
  }
  function pick(d) {
    const o = {};
    FIELDS.concat(['openQuestions']).forEach(f => { if (d[f] != null && !(Array.isArray(d[f]) && !d[f].length) && d[f] !== '') o[f] = d[f]; });
    return o;
  }

  // ------------------------------------------------------------------ cleaning what the model returns
  const clamp = v => { const n = Number(v); return v === '' || v == null || !isFinite(n) ? 3 : Math.max(1, Math.min(5, Math.round(n))); };
  const strList = v => (Array.isArray(v) ? v : []).map(x => String(x || '').trim()).filter(Boolean).slice(0, 20);
  function clean(draft) {
    const d = {};
    if (!draft || typeof draft !== 'object') return d;
    ['name', 'customer', 'description'].forEach(f => { if (typeof draft[f] === 'string' && draft[f].trim()) d[f] = draft[f].trim(); });
    if (draft.blueprint && blueprints().some(b => b.id === draft.blueprint)) d.blueprint = draft.blueprint;
    if (Array.isArray(draft.goals)) d.goals = strList(draft.goals);
    if (Array.isArray(draft.constraints)) d.constraints = strList(draft.constraints);
    if (Array.isArray(draft.openQuestions)) d.openQuestions = strList(draft.openQuestions);
    if (Array.isArray(draft.kpis)) d.kpis = draft.kpis.filter(k => k && k.name).slice(0, 15).map(k => {
      const metric = k.metric && METRICS()[k.metric] ? k.metric : '';
      const t = Number(String(k.target).replace(',', '.'));
      return { name: String(k.name).trim(), target: isFinite(t) ? t : 0, unit: String(k.unit || (metric ? METRICS()[metric].unit : '') || ''), direction: k.direction === 'min' ? 'min' : 'max', category: String(k.category || ''), metric };
    });
    if (Array.isArray(draft.stakeholders)) d.stakeholders = draft.stakeholders.filter(s => s && s.name).slice(0, 20).map(s => ({ name: String(s.name).trim(), role: String(s.role || ''), power: clamp(s.power), interest: clamp(s.interest), expectations: String(s.expectations || '') }));
    if (Array.isArray(draft.adrs)) d.adrs = draft.adrs.filter(a => a && a.title).slice(0, 10).map(a => ({ title: String(a.title).trim(), context: String(a.context || ''), decision: String(a.decision || ''), consequences: String(a.consequences || '') }));
    return d;
  }

  // ------------------------------------------------------------------ guided questions without an AI provider
  const OFFLINE = [
    { q: 'What should the solution do, and for whom? Who uses it, for which task, in which channel (Teams, web, API)?', set: (d, a) => { d.description = a; const bp = guessBlueprint(a); if (bp) d.blueprint = bp; } },
    { q: 'What should the project be called? A short name that the stakeholders recognise.', sugg: d => [nameFrom(d.description || '')], set: (d, a) => { d.name = a; } },
    { q: 'Which data does it use, and how sensitive is it? For example SharePoint, SAP or file shares; personal or confidential data?', set: (d, a) => { d.constraints = uniq((d.constraints || []).concat(['Data: ' + a.replace(/\s+/g, ' ')])); } },
    { q: 'Which business goals should it reach? One per line, as outcomes ("Engineers find the valid standard in under a minute").', set: (d, a) => { d.goals = lines(a); } },
    { q: 'How do you measure success? One KPI per line with a target, for example "Answer time p95: 3 s" or "Adoption after 3 months: 60 %".', set: (d, a) => { d.kpis = lines(a).map(kpiFrom); } },
    { q: 'Who decides, approves or is affected? One per line, for example "CISO - security sign-off".', set: (d, a) => { d.stakeholders = lines(a).map(l => { const [n, ...r] = l.split(/\s+[-–:]\s+|:\s*/); return { name: n.trim(), role: r.join(' ').trim(), power: 3, interest: 3, expectations: '' }; }); } },
    { q: 'Which constraints apply? One per line: EU regions only, budget, deadline, existing systems, licences…', set: (d, a) => { d.constraints = uniq((d.constraints || []).concat(lines(a))); } }
  ];
  const lines = a => String(a).split(/\n|;/).map(x => x.replace(/^[-*•\d.)\s]+/, '').trim()).filter(Boolean);
  const uniq = l => [...new Set(l)];
  // "A chatbot in Teams for welders that answers…" -> "Chatbot in Teams for welders"
  function nameFrom(a) {
    let t = String(a).split(/[,.;:!?]|\s(?:that|which|who|where|so that|der|die|das|welche|welcher|damit|um)\s/i)[0].trim();
    t = t.replace(/^(a|an|the|ein|eine|einen|der|die|das)\s+/i, '').split(/\s+/).slice(0, 7).join(' ');
    return t ? t.charAt(0).toUpperCase() + t.slice(1) : 'New AI solution';
  }
  function kpiFrom(l) {
    const m = l.match(/^(.*?)[:=]\s*([<>≤≥]?)\s*([\d.,]+)\s*(.*)$/) || l.match(/^(.*?)\s+([<>≤≥]?)\s*([\d.,]+)\s*(\S*)$/);
    if (!m) return { name: l, target: 0, unit: '', direction: 'max', category: '', metric: '' };
    const dir = /[<≤]/.test(m[2]) || /latency|time|zeit|cost|kosten|dauer|error|fehler/i.test(m[1]) ? 'min' : 'max';
    return { name: m[1].trim(), target: Number(m[3].replace(',', '.')) || 0, unit: m[4].trim(), direction: dir, category: '', metric: '' };
  }
  function guessBlueprint(a) {
    const t = fold(a);
    if (/mlops|quality gate|f1|retrain|model registry/.test(t)) return 'mlops';
    if (/gpu|train|trainier|data scien/.test(t)) return 'gpu-platform';
    if (/azure local|arc\b|datacenter|rechenzentrum|on-prem/.test(t)) return 'hybrid-arc';
    if (/chat|teams|rag|frag|question|assistant|assistent|bot/.test(t)) return 'hybrid-chatbot';
    return null;
  }

  // ------------------------------------------------------------------ sessions
  function newSession(mode, base, draft) {
    return { mode, base: base || {}, draft: draft || {}, msgs: [], complete: 0, include: {}, lang: localStorage.getItem(LANG_KEY) || 'English', offlineStep: 0, busy: false };
  }
  function projectBase(p) {
    return { name: p.name, customer: p.customer, description: p.description, goals: p.goals.slice(), constraints: p.constraints.slice(),
      kpis: p.kpis.map(k => ({ name: k.name, target: k.target, unit: k.unit || '', direction: (METRICS()[k.metric] || {}).dir || k.direction || 'max', category: k.category || '', metric: k.metric || '' })),
      stakeholders: p.stakeholders.map(s => ({ name: s.name, role: s.role, power: s.power, interest: s.interest, expectations: s.expectations })),
      adrs: [] };
  }
  const same = (a, b) => JSON.stringify(a == null ? null : a) === JSON.stringify(b == null ? null : b);
  function changed(sess, f) { return sess.draft[f] != null && !same(sess.draft[f], sess.base[f]) && !(Array.isArray(sess.draft[f]) && !sess.draft[f].length && !sess.base[f]); }

  // ------------------------------------------------------------------ dialog
  let cur = null, onBack = null, onApply = null;
  function openDialog(sess, opts) {
    cur = sess; onBack = opts.back; onApply = opts.apply;
    $('#modalCard').className = 'modal-card xwide';
    $('#modalCard').innerHTML = `<div class="pa-head"><h2>Project agent</h2><span class="muted">${esc(opts.subtitle)}</span><span class="spacer"></span>
        <label class="pa-lang">Draft language <select id="pa-lang"><option value="English">English</option><option value="German">Deutsch</option></select></label>
        <button id="pa-reset" title="Start the conversation again">Start over</button></div>
      <div class="muted" style="margin:2px 0 12px;line-height:1.5">It asks about purpose, users, data, goals, KPIs, stakeholders, constraints and regulation, and fills a draft. Nothing changes until you press <b>${esc(opts.applyLabel)}</b>; you choose which parts to take over.</div>
      <div class="pa-grid"><div class="pa-chat"><div class="ag-log" id="pa-log"></div>
        <div class="ag-input"><textarea id="pa-input" rows="2" placeholder="Answer or describe your idea… (Enter = send, Shift+Enter = new line)"></textarea><button id="pa-send" class="primary">Send</button></div></div>
        <div class="pa-draft" id="pa-draft"></div></div>
      <div class="actions"><button id="pa-back" style="margin-right:auto">${esc(opts.backLabel)}</button><button id="pa-apply" class="primary">${esc(opts.applyLabel)}</button></div>`;
    $('#modal').classList.remove('hidden');
    $('#pa-lang').value = sess.lang;
    // the AI provider may have been set up since the last visit
    window.host.getSettings().then(st => { sess.online = !!st.hasKey; }).catch(() => {});
    $('#pa-lang').onchange = ev => { sess.lang = ev.target.value; try { localStorage.setItem(LANG_KEY, sess.lang); } catch (e) { /* ignore */ } };
    $('#pa-reset').onclick = () => { const s = newSession(sess.mode, sess.base, opts.initialDraft ? JSON.parse(JSON.stringify(opts.initialDraft)) : {}); s.lang = sess.lang; sessions.set(opts.key, s); openDialog(s, opts); };
    $('#pa-back').onclick = () => onBack(sess);
    $('#pa-apply').onclick = () => onApply(sess);
    $('#pa-send').onclick = () => send();
    $('#pa-input').addEventListener('keydown', ev => { if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); send(); } });
    if (window.SB.voice) window.SB.voice.attach($('#pa-input'), $('#pa-send'));
    $('#pa-log').addEventListener('click', ev => {
      const b = ev.target.closest('[data-sugg]'); if (b) return send(b.dataset.sugg);
      if (ev.target.closest('[data-retry]') && cur && !cur.busy) {
        // drop the failed exchange and ask again
        const m = cur.msgs[cur.msgs.length - 1];
        if (!m || !m.retry) return;
        cur.msgs.pop(); if (cur.msgs.length && cur.msgs[cur.msgs.length - 1].role === 'user') cur.msgs.pop();
        send(m.retry);
      }
    });
    $('#pa-draft').addEventListener('change', ev => { const c = ev.target.closest('[data-inc]'); if (c) { sess.include[c.dataset.inc] = c.checked; drawDraft(); } });
    if (!sess.msgs.length) greet(sess, opts);
    drawLog(); drawDraft();
    setTimeout(() => { const i = $('#pa-input'); if (i) i.focus(); }, 50);
  }
  async function greet(sess, opts) {
    const st = await window.host.getSettings().catch(() => ({}));
    sess.online = !!st.hasKey;
    const hello = sess.mode === 'project'
      ? L('I know the current description of **{name}**. What do you want to sharpen? I can also check the description for gaps.', { name: esc(sess.base.name) })
      : L('Tell me in a few sentences what the new solution should do and for whom. I will ask what is missing and fill the draft on the right.');
    const sugg = sess.mode === 'project'
      ? ['Check the project for gaps', 'Make the KPIs measurable', 'Which stakeholders are missing?', 'Which EU AI Act risk class applies?']
      : ['A chatbot in Teams that answers from company documents', 'A GPU platform where data scientists order training capacity', 'Train ML models with quality gates and deploy them safely'];
    sess.msgs.push({ role: 'assistant', content: sess.online ? hello : hello + '\n\n' + L('No AI provider is configured (Settings → AI), so I go through the standard questions and fill the draft from your answers.') + '\n\n' + (sess.mode === 'project' ? L(OFFLINE[0].q) : ''), suggestions: sess.online || sess.mode !== 'project' ? sugg.slice(0, 3).map(x => L(x)) : [], local: true });
    if (!sess.online && sess.mode === 'project') sess.offlineStep = 0;
    if (cur === sess) drawLog();
  }
  // never show raw JSON, also not from older sessions
  const shown = c => { const h = SB.llmjson.humanize(c); return h == null ? L('The AI answer could not be read, even after an automatic repair. Please try again.') : h; };
  function drawLog() {
    const box = $('#pa-log'); if (!box || !cur) return;
    const last = cur.msgs.length - 1;
    box.innerHTML = cur.msgs.map((m, i) => m.role === 'user'
      ? `<div class="ag-msg user">${esc(m.content)}</div>`
      : `<div class="ag-msg bot${m.error ? ' pa-err' : ''}">${SB.notes.render(shown(m.content))}${m.error && m.retry && i === last && !cur.busy ? `<div class="ag-sugg"><button data-retry="1">${esc(L('Try again'))}</button></div>` : ''}${m.suggestions && m.suggestions.length && i === last && !cur.busy ? `<div class="ag-sugg">${m.suggestions.map(s => `<button data-sugg="${esc(s)}">${esc(s)}</button>`).join('')}</div>` : ''}</div>`).join('')
      + (cur.busy ? '<div class="ag-msg bot ag-typing"><span></span><span></span><span></span></div>' : '');
    box.scrollTop = box.scrollHeight;
    const b = $('#pa-send'); if (b) b.disabled = cur.busy;
  }
  function val(f) { return cur.draft[f] != null ? cur.draft[f] : cur.base[f]; }
  function drawDraft() {
    const box = $('#pa-draft'); if (!box || !cur) return;
    const sess = cur;
    const sec = (f, inner) => {
      const ch = changed(sess, f);
      if (ch && sess.include[f] == null) sess.include[f] = true;
      const v = val(f);
      if (!ch && (v == null || v === '' || (Array.isArray(v) && !v.length))) return '';
      if (f === 'blueprint' && sess.mode === 'project') return ch ? `<div class="pa-sec"><div class="pa-sec-h">${LABEL[f]} <span class="muted">(information only: the map already exists)</span></div>${inner(v)}</div>` : '';
      return `<div class="pa-sec ${ch ? 'changed' : ''} ${ch && !sess.include[f] ? 'off' : ''}"><div class="pa-sec-h">${ch ? `<label><input type="checkbox" data-inc="${f}" ${sess.include[f] ? 'checked' : ''}> ${LABEL[f]}</label><span class="pa-new">${sess.base[f] == null || sess.base[f] === '' || (Array.isArray(sess.base[f]) && !sess.base[f].length) ? 'new' : 'changed'}</span>` : `${LABEL[f]} <span class="muted">${sess.mode === 'project' ? 'current' : 'from the form'}</span>`}</div>${inner(v)}</div>`;
    };
    const list = v => `<ul>${v.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    const bp = id => { const b = blueprints().find(x => x.id === id); return b ? `<div><b>${esc(b.name)}</b></div>` : esc(id); };
    const kpis = v => `<table class="t"><tr><th>KPI</th><th>Target</th><th></th></tr>${v.map(k => `<tr><td>${esc(k.name)}${k.metric ? ` <span class="pa-metric" title="Filled in by the simulation">sim</span>` : ''}</td><td>${k.direction === 'min' ? '≤' : '≥'} ${esc(k.target)} ${esc(k.unit || '')}</td><td class="muted">${esc(k.category || '')}</td></tr>`).join('')}</table>`;
    const shs = v => `<table class="t"><tr><th>Stakeholder</th><th>Role</th><th title="Power / interest">P/I</th></tr>${v.map(s => `<tr><td>${esc(s.name)}</td><td>${esc(s.role || '')}</td><td>${s.power}/${s.interest}</td></tr>`).join('')}</table>`;
    const adrs = v => v.map(a => `<div class="pa-adr"><b>${esc(a.title)}</b><div class="muted">${esc(a.decision)}</div></div>`).join('');
    const oq = sess.draft.openQuestions || [];
    box.innerHTML = `<div class="pa-draft-h"><b>Project draft</b><span class="spacer"></span><span class="muted">${sess.complete ? sess.complete + ' % complete' : ''}</span></div>
      <div class="pa-bar"><span style="width:${Math.max(0, Math.min(100, sess.complete || 0))}%"></span></div>
      ${sec('name', v => `<div class="pa-big">${esc(v)}</div>`)}${sec('customer', v => esc(v))}${sec('description', v => `<div style="line-height:1.5">${esc(v)}</div>`)}
      ${sec('blueprint', bp)}${sec('goals', list)}${sec('kpis', kpis)}${sec('stakeholders', shs)}${sec('constraints', list)}${sec('adrs', adrs)}
      ${oq.length ? `<div class="pa-sec pa-oq"><div class="pa-sec-h">Open questions</div>${list(oq)}</div>` : ''}
      ${sess.mode === 'wizard' ? '<div class="muted" style="font-size:11.5px;margin-top:8px">KPIs, stakeholders and decisions are added to the blueprint presets; entries with the same name replace the preset.</div>' : '<div class="muted" style="font-size:11.5px;margin-top:8px">KPIs, stakeholders and decisions are added or updated by name; nothing existing is removed. Goals and constraints are replaced by the new list.</div>'}`;
    const n = FIELDS.filter(f => changed(sess, f) && sess.include[f] && !(f === 'blueprint' && sess.mode === 'project')).length;
    const ap = $('#pa-apply'); if (ap) { ap.disabled = !n; ap.title = n ? `${n} part${n > 1 ? 's' : ''} selected` : 'Nothing selected yet'; }
  }

  async function send(text) {
    const sess = cur; if (!sess || sess.busy) return;
    const input = $('#pa-input');
    const t = (text != null ? text : input.value).trim(); if (!t) return;
    if (input && text == null) input.value = '';
    const p = turn(sess, t);
    drawLog();
    await p;
    if (cur === sess) { drawLog(); drawDraft(); }
  }
  // one question and answer, without any dialog (also used by the AI desk)
  async function turn(sess, t) {
    sess.msgs.push({ role: 'user', content: t });
    if (!sess.online) {
      // "describe the project with me" is a request, not the answer to the first question
      if (sess.offlineStep === 0 && t.length < 70 && /describe|beschreib|help|hilf|project agent|projekt/i.test(t)) {
        sess.msgs.push({ role: 'assistant', local: true, content: L(OFFLINE[0].q), suggestions: [] });
        return;
      }
      return offline(sess, t);
    }
    sess.busy = true;
    try {
      const history = sess.msgs.filter(m => !m.local && !m.error).map(m => ({ role: m.role, content: m.role === 'assistant' ? (m.raw || m.content) : m.content }));
      // the project folder: the parts of the user's material that fit the message (files.js)
      const folder = sess.mode === 'project' && SB.files ? await SB.files.agentContext(t, { budget: 14000 }).catch(() => null) : null;
      history[history.length - 1] = { role: 'user', content: context(sess) + (folder ? '\n\n' + folder.text : '') + '\n\nUSER:\n' + t };
      // robust JSON: cut-off answers are completed, broken ones repaired (src/llmjson.js)
      const a = await SB.llmjson.ask({ system: system(sess), messages: history, maxTokens: 6000, expect: ['reply'], images: folder ? folder.images : null });
      const j = a.value;
      const d = clean(j.draft);
      Object.assign(sess.draft, d);
      const c = Number(j.complete);
      if (j.complete != null && isFinite(c)) sess.complete = Math.max(0, Math.min(100, Math.round(c)));
      const reply = SB.llmjson.humanize(String(j.reply || '')) || '…';
      const note = a.truncated ? '\n\n*' + L('The answer was cut off. I kept the complete parts; ask me to continue if something is missing.') + '*' : '';
      sess.msgs.push({ role: 'assistant', content: reply + note, raw: JSON.stringify({ reply, draft: j.draft || {}, suggestions: j.suggestions || [], complete: j.complete || 0 }), suggestions: (Array.isArray(j.suggestions) ? j.suggestions : []).map(String).slice(0, 3) });
      Object.keys(d).forEach(f => { if (sess.include[f] === false) return; sess.include[f] = true; });
    } catch (err) {
      const unreadable = err && err.name === 'ModelAnswerError';
      sess.msgs.push({ role: 'assistant', error: true, retry: t,
        content: unreadable ? L('The AI answer could not be read, even after an automatic repair. Please try again.') : L('The AI call failed: {msg}', { msg: err.message || err }) + '\n\n' + L('Check Settings → AI, or try again.') });
    } finally { sess.busy = false; }
  }
  function offline(sess, answer) {
    const steps = OFFLINE;
    const i = sess.offlineStep;
    if (i < steps.length && !/^skip$|^weiter$|^überspringen$/i.test(answer)) steps[i].set(sess.draft, answer);
    sess.offlineStep = i + 1;
    const done = Math.round(sess.offlineStep / steps.length * 100);
    sess.complete = Math.min(100, done);
    const next = steps[sess.offlineStep];
    sess.msgs.push({ role: 'assistant', local: true, suggestions: next ? (next.sugg ? next.sugg(sess.draft) : []).concat([L('skip')]) : [], content: next ? L(next.q) : L('That was the standard set of questions. Review the draft on the right and press **{btn}**. With an AI provider (Settings → AI) I can interview you in depth and suggest measurable KPIs, stakeholders and decisions.', { btn: L(sess.mode === 'project' ? 'Apply to project' : 'Use in the form') }) });
    Object.keys(sess.draft).forEach(f => { if (sess.include[f] == null) sess.include[f] = true; });
    if (cur === sess && $('#pa-log')) { drawLog(); drawDraft(); }
  }

  // ------------------------------------------------------------------ taking over the draft
  // add or update KPIs, stakeholders and ADRs by name; nothing is removed
  function upsertExtras(p, x) {
    const M = METRICS();
    (x.kpis || []).forEach(k => {
      // same name first; otherwise the KPI that the same simulation metric already measures
      const e = p.kpis.find(o => fold(o.name) === fold(k.name)) || (k.metric ? p.kpis.find(o => o.metric === k.metric) : null);
      const v = { name: k.name, target: k.target, unit: k.unit || (k.metric && M[k.metric] ? M[k.metric].unit : ''), category: k.category || '', metric: k.metric || '', direction: k.direction };
      if (e) Object.assign(e, v); else p.kpis.push(Object.assign({ id: uid(), actual: null, status: 'open' }, v));
    });
    p.kpis.forEach(k => { k.status = SB.project.evalKpi(k); });
    (x.stakeholders || []).forEach(s => {
      const e = p.stakeholders.find(o => fold(o.name) === fold(s.name));
      if (e) Object.assign(e, s); else p.stakeholders.push(Object.assign({}, s));
    });
    (x.adrs || []).forEach(a => {
      const e = p.adrs.find(o => fold(o.title) === fold(a.title));
      if (e) Object.assign(e, a);
      else {
        const n = p.adrs.reduce((m, o) => Math.max(m, Number(String(o.id || '').replace(/\D/g, '')) || 0), 0) + 1;
        p.adrs.push(Object.assign({ id: 'ADR-' + String(n).padStart(3, '0'), status: 'Proposed', date: new Date().toISOString().slice(0, 10) }, a));
      }
    });
    if (x.constraints && x.constraints.length) p.constraints = x.constraints.slice();
    return p;
  }
  const taken = sess => FIELDS.filter(f => changed(sess, f) && sess.include[f]);

  // from the new-project wizard: the form state goes in, a filled form state comes back
  const WIZ_EXAMPLE = { name: 'AI assistant for engineering', customer: 'Contoso AG, Engineering' };
  function openWizard(state) {
    let sess = sessions.get('wizard');
    const base = { name: state.name, customer: state.customer, description: state.description, blueprint: state.blueprint, goals: state.goals };
    if (!sess) {
      sess = newSession('wizard', base, {});
      sess.ignoreBase = state.name === WIZ_EXAMPLE.name && state.customer === WIZ_EXAMPLE.customer && !state.extras;
      sessions.set('wizard', sess);
    } else sess.base = Object.assign({}, base, state.extras || {});
    openDialog(sess, {
      key: 'wizard', subtitle: 'for a new project', applyLabel: 'Use in the form', backLabel: 'Back to the form',
      back: () => SB.project.wizard(Object.assign({}, state, { keepAgent: true })),
      apply: s => {
        const next = Object.assign({}, state, { keepAgent: true });
        const extras = Object.assign({}, state.extras || {});
        taken(s).forEach(f => {
          if (['name', 'customer', 'description', 'blueprint', 'goals'].includes(f)) next[f] = s.draft[f];
          else extras[f] = s.draft[f];
        });
        if (taken(s).includes('name')) next.repoName = SB.project.slug(s.draft.name);
        next.extras = Object.keys(extras).length ? extras : null;
        // what was taken over is now the form's value
        s.base = Object.assign({}, s.base, pick(s.draft)); s.include = {}; s.ignoreBase = false;
        SB.project.wizard(next);
        toast('The form now contains the agent\'s draft. Check it and create the project.', 'good');
      }
    });
  }
  function forgetWizard() { sessions.delete('wizard'); }

  // for an existing project (or an open template)
  function openProject() {
    const p = S.project; if (!p) return SB.project.wizard();
    let sess = sessions.get(p.id);
    if (!sess) { sess = newSession('project', projectBase(p), {}); sessions.set(p.id, sess); }
    else sess.base = projectBase(p);
    openDialog(sess, {
      key: p.id, subtitle: 'for ' + p.name, applyLabel: 'Apply to project', backLabel: 'Close',
      back: () => core.closeModal(),
      apply: s => {
        const t = taken(s).filter(f => f !== 'blueprint');
        if (!t.length) return;
        const q = S.project; if (!q || q.id !== p.id) { toast('The project is no longer open in this tab.', 'err'); return; }
        ['name', 'customer', 'description'].forEach(f => { if (t.includes(f)) q[f] = s.draft[f]; });
        if (t.includes('goals')) q.goals = s.draft.goals.slice();
        const x = {}; ['kpis', 'stakeholders', 'adrs', 'constraints'].forEach(f => { if (t.includes(f)) x[f] = s.draft[f]; });
        upsertExtras(q, x);
        s.base = projectBase(q); s.draft = { openQuestions: s.draft.openQuestions }; s.include = {};
        core.closeModal(); SB.project.touch(); SB.project.renderTab();
        toast(`Project updated: ${t.map(f => LABEL[f]).join(', ')}.`, 'good');
      }
    });
  }

  // the AI desk talks to the project agent of the open project; the dialog shows the same conversation
  async function ask(text) {
    const p = S.project; if (!p) return { reply: 'Open or create a project first.', error: true };
    let sess = sessions.get(p.id);
    if (!sess) { sess = newSession('project', projectBase(p), {}); sessions.set(p.id, sess); }
    else sess.base = projectBase(p);
    try { sess.online = !!(await window.host.getSettings()).hasKey; } catch (e) { sess.online = false; }
    await turn(sess, text);
    const last = sess.msgs[sess.msgs.length - 1] || {};
    return { reply: last.content || '', suggestions: last.suggestions || [], error: !!last.error, offline: !sess.online,
      changed: FIELDS.filter(f => f !== 'blueprint' && changed(sess, f)).map(f => LABEL[f]), complete: sess.complete || 0 };
  }

  core.ACTIONS['project-agent'] = openProject;
  window.SB.projectAgent = { openWizard, openProject, forgetWizard, ask, upsertExtras, system, clean, kpiFrom, guessBlueprint, sessions, _cur: () => cur };
})();
