// Global search over everything: all projects in the library (components, notes, decisions, KPIs,
// stakeholders, goals, containers), the arc42 sections of the open project and the technical
// descriptions of every Azure service in the catalog.
// Keyword search (BM25 with prefix matching, accent folding) always works. With Settings → Search →
// "Semantic search" the main process adds multilingual BGE-M3 embeddings; both rankings are merged
// with reciprocal rank fusion (RRF).
'use strict';

(function () {
  const core = window.SB.core;
  const { S, C, $, $$, esc, toast } = core;
  const bus = window.SB.bus;
  const K = window.Knowledge;
  const H = () => window.SB.host;

  const TYPE = { manual: 'Handbook', usecase: 'Use case', project: 'Project', node: 'Component', note: 'Note', zone: 'Container', adr: 'Decision', kpi: 'KPI', stakeholder: 'Stakeholder', goal: 'Goal', constraint: 'Constraint', service: 'Azure service', arc42: 'arc42 section' };
  const ARC42 = [['goals', 'Introduction and goals'], ['stakeholders', 'Stakeholder analysis'], ['constraints', 'Constraints'], ['context', 'Context and scope'], ['strategy', 'Solution strategy'], ['blocks', 'Building block view'], ['runtime', 'Runtime view'], ['deployment', 'Deployment view'], ['concepts', 'Crosscutting concepts'], ['decisions', 'Architecture decisions'], ['quality', 'Quality requirements'], ['risks', 'Risks and technical debt'], ['glossary', 'Glossary']];

  // ------------------------------------------------------------------ corpus
  const plain = md => String(md || '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\[\[([^\]]+)\]\]/g, '$1').replace(/[#*_`>]/g, ' ').replace(/\s+/g, ' ').trim();
  const compOfKind = kind => C.COMP_BY_KIND[kind] || { label: kind, cat: 'compute', layer: 0, props: [] };
  function docsForBundle(b) {
    const p = b.project || {}, m = b.model || { nodes: [], zones: [] }, out = [];
    const base = { projectId: p.id, projectName: p.name || 'Project' };
    const add = (type, title, text, target) => out.push(Object.assign({ type, title: String(title || ''), text: String(text || '') }, base, target || {}));
    add('project', p.name, [p.name, p.customer, p.description, p.blueprint].filter(Boolean).join(' · '), { section: 'goals' });
    (p.goals || []).forEach(g => add('goal', g, g, { section: 'goals' }));
    (p.constraints || []).forEach(g => add('constraint', g, g, { section: 'constraints' }));
    (p.kpis || []).forEach(k => add('kpi', k.name, `${k.name} · ${k.category || ''} · target ${k.target} ${k.unit || ''}${k.actual != null ? ' · actual ' + k.actual : ''}`, { section: 'goals' }));
    (p.stakeholders || []).forEach(s => add('stakeholder', s.name, `${s.name} · ${s.role || ''} · ${s.expectations || ''}`, { section: 'stakeholders' }));
    (p.adrs || []).forEach(a => add('adr', `${a.id} ${a.title}`, [a.title, a.context, a.decision, a.consequences].filter(Boolean).join(' '), { section: 'decisions' }));
    (m.nodes || []).forEach(n => {
      const c = compOfKind(n.kind), cat = (C.CATEGORIES[c.cat] || {}).name || '';
      const props = Object.entries(n.props || {}).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k} ${v}`).join(', ');
      const own = (n.extra || []).filter(r => r.key || r.value).map(r => `${r.key} ${r.value}`).join(', ');
      add('node', n.label, `${n.label} · ${c.label} · ${cat}${props ? ' · ' + props : ''}${own ? ' · ' + own : ''}${n.kind === 'custom' && n.look ? ' · ' + [n.look.type, n.look.desc].filter(Boolean).join(' · ') : ''}`, { nodeId: n.id, kind: n.kind });
      if (n.notes && n.notes.trim()) add('note', n.label, plain(n.notes), { nodeId: n.id, kind: n.kind });
    });
    (m.usecases || []).forEach(u => add('usecase', u.name, [u.story, u.value, u.sla, ...(u.steps || []).map(s => { const n = (m.nodes || []).find(x => x.id === s.node); return (n ? n.label + ': ' : '') + (s.text || ''); })].filter(Boolean).join(' · '), { ucId: u.id }));
    (m.zones || []).forEach(z => { const zc = C.ZONE_BY_KIND[z.kind] || { label: z.kind }; add('zone', z.label, `${z.label} · ${zc.label}`, { zoneId: z.id }); });
    return out;
  }
  function serviceDocs() {
    return C.COMPONENTS.map(c => {
      const kb = K.get(c.kind) || {};
      return { type: 'service', title: c.label, kind: c.kind, text: [c.label, (C.CATEGORIES[c.cat] || {}).name, kb.how, (kb.parts || []).join(', '), (kb.security || []).join('. '), (kb.cost || []).join('. ')].filter(Boolean).join(' · ') };
    });
  }
  function arc42Docs() {
    if (!S.project) return [];
    return ARC42.map(([sec, title]) => ({ type: 'arc42', title, text: `${title} · arc42 · ${S.project.name}`, section: sec, projectId: S.project.id, projectName: S.project.name }));
  }
  let corpus = null, dirty = true;
  async function buildCorpus() {
    if (corpus && !dirty) return corpus;
    let bundles = [];
    try { bundles = await H().projectsReadAll(); } catch (e) { bundles = []; }
    const curId = S.project && S.project.id;
    bundles = bundles.filter(b => b && b.project && b.project.id !== curId);
    if (S.project) bundles.unshift({ project: S.project, model: S.model }); // the open project in its live state
    const manual = window.SB.agent ? window.SB.agent.HB.sections.map(s => ({ type: 'manual', title: s.title, text: s.body.replace(/[#*`]/g, ' ').replace(/\s+/g, ' '), section: s.id })) : [];
    const docs = [].concat(...bundles.map(docsForBundle), arc42Docs(), serviceDocs(), manual);
    docs.forEach((d, i) => { d.i = i; });
    corpus = { docs, lex: buildLexical(docs), projects: bundles.length };
    dirty = false;
    return corpus;
  }
  ['model:changed', 'project:changed', 'project:deleted', 'project:switched'].forEach(ev => bus.on(ev, () => { dirty = true; }));

  // ------------------------------------------------------------------ keyword search (BM25)
  const fold = s => String(s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
  const tokens = s => fold(s).match(/[\p{L}\p{N}]+/gu) || [];
  function buildLexical(docs) {
    const df = new Map(), tfs = [];
    let total = 0;
    docs.forEach(d => {
      const tf = new Map();
      tokens(d.title).forEach(t => tf.set(t, (tf.get(t) || 0) + 2)); // title words count double
      tokens(d.text).forEach(t => tf.set(t, (tf.get(t) || 0) + 1));
      let len = 0; tf.forEach(v => { len += v; });
      tfs.push({ tf, len }); total += len;
      tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1));
    });
    return { df, tfs, avg: total / Math.max(1, docs.length), n: docs.length, vocab: [...df.keys()] };
  }
  function lexicalSearch(lex, query) {
    const qt = [...new Set(tokens(query))];
    if (!qt.length) return [];
    // each query word matches the exact word, words that start with it (typing) or contain it (compound words)
    const expand = qt.map((q, qi) => {
      const m = new Map([[q, 1]]);
      if (q.length >= 2) lex.vocab.forEach(v => { if (v !== q && v.startsWith(q)) m.set(v, qi === qt.length - 1 ? 0.9 : 0.7); else if (q.length >= 4 && v !== q && v.includes(q)) m.set(v, Math.max(m.get(v) || 0, 0.45)); });
      return m;
    });
    const k1 = 1.2, b = 0.75, res = [];
    lex.tfs.forEach(({ tf, len }, i) => {
      let score = 0, hit = 0;
      expand.forEach(m => {
        let best = 0;
        m.forEach((w, t) => {
          const f = tf.get(t); if (!f) return;
          const idf = Math.log(1 + (lex.n - lex.df.get(t) + 0.5) / (lex.df.get(t) + 0.5));
          best = Math.max(best, w * idf * f * (k1 + 1) / (f + k1 * (1 - b + b * len / lex.avg)));
        });
        if (best > 0) { hit++; score += best; }
      });
      if (hit) res.push({ i, score: score * Math.pow(hit / qt.length, 2) });
    });
    return res.sort((a, b2) => b2.score - a.score);
  }

  // ------------------------------------------------------------------ semantic search (BGE-M3 in the main process)
  const sem = { enabled: false, state: 'off', message: '', progress: 0, hashes: null, busy: false };
  async function refreshSemEnabled() {
    try { const s = await window.host.getSettings(); sem.enabled = s.semanticSearch === true && !!window.host.isElectron; } catch (e) { sem.enabled = false; }
    if (!sem.enabled) { sem.state = 'off'; }
    footer();
  }
  H().onSearchState(st => { Object.assign(sem, { state: st.state, message: st.message, progress: st.progress }); footer(); });
  async function ensureIndex() {
    if (!sem.enabled || sem.busy) return;
    sem.busy = true;
    try {
      const c = await buildCorpus();
      const r = await H().searchIndex(c.docs.map(d => ({ text: `${TYPE[d.type]}: ${d.title}\n${d.text}` })));
      if (corpus === c) c.hashes = r.hashes;
      sem.state = 'ready'; sem.message = `${r.indexed} of ${r.total} indexed`;
    } catch (e) { sem.state = 'error'; sem.message = e.message; }
    sem.busy = false; footer();
  }
  async function semanticSearch(c, query) {
    if (!sem.enabled || !c.hashes || !query.trim()) return [];
    try {
      const scores = await H().searchQuery(query, c.hashes);
      return scores.map((s, i) => ({ i, score: s })).filter(x => x.score != null && x.score >= 0.4).sort((a, b) => b.score - a.score).slice(0, 30);
    } catch (e) { sem.state = 'error'; sem.message = e.message; footer(); return []; }
  }
  // reciprocal rank fusion of the keyword and the semantic ranking
  function fuse(lexR, semR) {
    const m = new Map();
    lexR.slice(0, 60).forEach((r, rank) => { const o = m.get(r.i) || { i: r.i, s: 0 }; o.s += 1 / (60 + rank); o.lex = true; m.set(r.i, o); });
    semR.forEach((r, rank) => { const o = m.get(r.i) || { i: r.i, s: 0 }; o.s += 1 / (60 + rank); o.sem = r.score; m.set(r.i, o); });
    return [...m.values()].sort((a, b) => b.s - a.s);
  }

  // ------------------------------------------------------------------ UI (Ctrl+K)
  let pal = null, results = [], cur = 0, lastQ = '', semTimer = null;
  function snippet(d, q) {
    const words = tokens(q).filter(w => w.length > 1);
    const text = d.text;
    const ft = fold(text);
    let at = -1;
    for (const w of words) { const p = ft.indexOf(w); if (p >= 0 && (at < 0 || p < at)) at = p; }
    const start = Math.max(0, at < 0 ? 0 : at - 60), part = (start ? '…' : '') + text.slice(start, start + 190) + (start + 190 < text.length ? '…' : '');
    return mark(part, words);
  }
  function mark(s, words) {
    let h = esc(s);
    if (!words.length) return h;
    // highlight on the accent-folded text, mapped back by position (same length after NFC → good enough for Latin scripts)
    const re = new RegExp('(' + words.map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi');
    return h.replace(re, '<mark>$1</mark>');
  }
  function footer() {
    const f = pal && pal.querySelector('.sp-foot'); if (!f) return;
    const c = corpus;
    const mode = sem.enabled ? `Hybrid: keywords + BGE-M3 (${esc(sem.state)}${sem.message ? ': ' + esc(sem.message) : ''})` : 'Keyword search · semantic search with BGE-M3 can be switched on in Settings → Search';
    const L = (x, v) => (window.SB.i18n ? window.SB.i18n.t(x, v) : x);
    f.innerHTML = `<span>${c ? L(c.projects === 1 ? '{n} items in {m} project + Azure service catalog' : '{n} items in {m} projects + Azure service catalog', { n: c.docs.length, m: c.projects }) : L('Loading…')}</span><span style="margin-left:auto">${mode}</span>`;
  }
  function draw(q) {
    const list = pal.querySelector('.sp-list'), c = corpus;
    if (!q.trim()) {
      list.innerHTML = `<div class="muted" style="padding:14px">Type to search components, notes, decisions, KPIs, stakeholders and Azure services in all projects. Works in German and English${sem.enabled ? ', also by meaning (semantic)' : ''}.<br><br><span class="kbd">↑</span> <span class="kbd">↓</span> select · <span class="kbd">Enter</span> open · <span class="kbd">Esc</span> close</div>`;
      return;
    }
    if (!results.length) { list.innerHTML = '<div class="muted" style="padding:14px">No results.</div>'; return; }
    list.innerHTML = results.slice(0, 50).map((r, k) => {
      const d = c.docs[r.i];
      const where = d.type === 'manual' ? 'handbook' : d.type === 'service' ? 'technical sheet' : d.type === 'usecase' ? 'use case on map' : ['adr', 'kpi', 'stakeholder', 'goal', 'constraint', 'project', 'arc42'].includes(d.type) ? 'architecture' : d.type === 'note' ? 'notes' : 'map';
      return `<div class="sp-item ${k === cur ? 'on' : ''}" data-k="${k}">
        <div class="sp-type">${esc(TYPE[d.type])}</div>
        <div><div class="sp-title">${mark(d.title, tokens(q))}</div><div class="sp-snip">${snippet(d, q)}</div></div>
        <div class="sp-meta">${d.projectName ? esc(d.projectName) + '<br>' : ''}→ ${where}${r.sem != null ? `<br><span class="sem" title="semantic similarity">≈ ${r.sem.toFixed(2)}</span>` : ''}</div></div>`;
    }).join('');
    list.querySelectorAll('[data-k]').forEach(el => {
      el.onclick = () => go(results[Number(el.dataset.k)]);
      el.onmousemove = () => { if (cur !== Number(el.dataset.k)) { cur = Number(el.dataset.k); list.querySelectorAll('.sp-item').forEach((x, j) => x.classList.toggle('on', j === cur)); } };
    });
  }
  async function run(q) {
    lastQ = q;
    const c = await buildCorpus();
    if (q !== lastQ) return;
    const lexR = lexicalSearch(c.lex, q);
    results = fuse(lexR, []); cur = 0; draw(q); footer();
    clearTimeout(semTimer);
    if (sem.enabled && q.trim().length >= 3) {
      semTimer = setTimeout(async () => {
        if (!c.hashes) await ensureIndex();
        const semR = await semanticSearch(corpus, q);
        if (q !== lastQ || !pal) return;
        results = fuse(lexR, semR); cur = 0; draw(q);
      }, 250);
    }
    return results;
  }
  async function openPalette(initial) {
    if (pal) { pal.querySelector('input').focus(); return; }
    const scrim = document.createElement('div'); scrim.className = 'search-scrim';
    pal = document.createElement('div'); pal.className = 'search-pal';
    pal.innerHTML = `<div class="sp-head"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input type="search" placeholder="Search everything… e.g. firewall, Datenschutz, GPU quota, ADR-003" spellcheck="false"><kbd>Esc</kbd></div><div class="sp-list"></div><div class="sp-foot"></div>`;
    document.body.appendChild(scrim); document.body.appendChild(pal);
    scrim.onclick = closePalette;
    const inp = pal.querySelector('input');
    inp.value = initial || '';
    inp.addEventListener('input', () => run(inp.value));
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closePalette(); }
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); cur = Math.min(results.length - 1, cur + 1); draw(inp.value); scrollCur(); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); cur = Math.max(0, cur - 1); draw(inp.value); scrollCur(); }
      else if (ev.key === 'Enter' && results[cur]) { ev.preventDefault(); go(results[cur]); }
    });
    inp.focus();
    await refreshSemEnabled();
    await buildCorpus(); footer();
    run(inp.value);
    if (sem.enabled) ensureIndex();
  }
  function scrollCur() { const el = pal && pal.querySelector('.sp-item.on'); if (el) el.scrollIntoView({ block: 'nearest' }); }
  function closePalette() { if (!pal) return; pal.remove(); pal = null; const s = $('.search-scrim'); if (s) s.remove(); }

  // ------------------------------------------------------------------ navigation to a result
  async function go(r) {
    const d = corpus.docs[r.i];
    closePalette();
    if (d.projectId && S.project && d.projectId !== S.project.id) { await window.SB.project.openFromLibrary(d.projectId); toast('Opened project ' + S.project.name, 'good'); }
    const L = window.SB.levels;
    if (d.type === 'manual') { window.SB.agent.handbook(d.section); return; }
    if (d.type === 'usecase') { if (window.SB.usecases) { core.showTab('uc'); window.SB.usecases.focus(d.ucId); await L.go('logical', { keepView: true }); core.fit(); } }
    else if (d.type === 'node') bus.emit('drill', { to: 'logical', nodeId: d.nodeId });
    else if (d.type === 'note') { bus.emit('drill', { to: 'logical', nodeId: d.nodeId }); setTimeout(() => window.SB.notes.open(d.nodeId), 450); }
    else if (d.type === 'zone') { await L.go('logical', { keepView: true }); core.select({ type: 'zone', id: d.zoneId }); const z = core.zoneById(d.zoneId); if (z) { const rr = core.svg.getBoundingClientRect(), k = Math.min(1.4, Math.max(0.3, Math.min((rr.width - 80) / z.w, (rr.height - 80) / z.h))); S.view.k = k; S.view.x = rr.width / 2 - (z.x + z.w / 2) * k; S.view.y = rr.height / 2 - (z.y + z.h / 2) * k; core.applyView(); } }
    else if (d.type === 'service') {
      const n = S.model.nodes.find(x => x.kind === d.kind);
      if (n) bus.emit('drill', { to: 'technical', nodeId: n.id }); else serviceSheet(d.kind);
    } else {
      await L.go('architecture');
      const el = d.section && $('#arc-' + d.section);
      if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); highlightIn(el, d.title); }
    }
  }
  function highlightIn(sec, title) {
    const t = fold(title).slice(0, 40);
    const el = [...sec.parentElement.querySelectorAll('tr, li, .card, p, h3')].find(x => fold(x.textContent).includes(t));
    if (el) { el.style.transition = 'background .4s'; el.style.background = 'rgba(255,169,77,.18)'; setTimeout(() => { el.style.background = ''; }, 2400); }
  }
  // services that are not on the open map: technical description in a dialog
  function serviceSheet(kind) {
    const c = compOfKind(kind), kb = K.get(kind) || {};
    $('#modalCard').className = 'modal-card wide';
    $('#modalCard').innerHTML = `<h2 style="display:flex;gap:10px;align-items:center">${core.I.tileHtml(c, 34)} ${esc(c.label)}</h2><div class="muted">${esc((C.CATEGORIES[c.cat] || {}).name || '')} · not on the current map</div>
      <h3>How it works</h3><p style="line-height:1.6">${esc(kb.how || 'No description.')}</p>
      ${(kb.parts || []).length ? `<h3>How it is built</h3><ul>${kb.parts.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${(kb.security || []).length ? `<h3>Security and compliance</h3><ul>${kb.security.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${(kb.cost || []).length ? `<h3>Cost drivers</h3><ul>${kb.cost.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      <div class="actions"><button id="sv-docs" style="margin-right:auto">Microsoft Learn ↗</button><button id="sv-close" class="primary">Close</button></div>`;
    $('#modal').classList.remove('hidden');
    $('#sv-docs').onclick = () => window.host.openExternal(K.docsUrl(c.label));
    $('#sv-close').onclick = core.closeModal;
  }

  core.ACTIONS.search = () => openPalette();
  bus.on('settings:changed', async () => { await refreshSemEnabled(); if (sem.enabled) setTimeout(ensureIndex, 500); });
  // background indexing after start (only when semantic search is switched on)
  setTimeout(async () => { await refreshSemEnabled(); if (sem.enabled) ensureIndex(); }, 8000);

  window.SB.search = { open: openPalette, close: closePalette, run, buildCorpus, buildLexical, lexicalSearch, fuse, tokens, fold, docsForBundle, get results() { return results; }, get corpus() { return corpus; }, sem };
})();
