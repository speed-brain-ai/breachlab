// Project search: full-text search over every project in the library (name, customer,
// description, goals, constraints, KPIs, stakeholders, decisions, use cases, components, notes).
// Used by the project library and by the "similar projects" hint in the new-project wizard.
'use strict';

(function () {
  const S = window.SB.core.S;
  const fold = s => String(s == null ? '' : s).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');
  const WEIGHT = { Name: 10, Customer: 6, Description: 4, Goal: 3, 'Use case': 3, Decision: 2.5, KPI: 2, Stakeholder: 2, Constraint: 1.5, Component: 1.5, Note: 1 };
  const STOP = new Set(['and', 'the', 'for', 'with', 'that', 'this', 'from', 'are', 'und', 'der', 'die', 'das', 'mit', 'fur', 'von', 'auf', 'ein', 'eine', 'den', 'dem', 'sich', 'nicht', 'werden', 'their', 'into', 'about']);

  // one document per project: a list of { field, text }
  function docOf(b) {
    const p = b.project || {}, m = b.model || {}, out = [];
    const add = (field, text) => { if (text) out.push({ field, text: String(text), f: fold(text) }); };
    add('Name', p.name); add('Customer', p.customer); add('Description', p.description);
    (p.goals || []).forEach(g => add('Goal', g));
    (p.constraints || []).forEach(c => add('Constraint', c));
    (p.kpis || []).forEach(k => add('KPI', `${k.name} (target ${k.target}${k.unit ? ' ' + k.unit : ''})`));
    (p.stakeholders || []).forEach(s => add('Stakeholder', [s.name, s.role, s.expectations].filter(Boolean).join(' · ')));
    (p.adrs || []).forEach(a => add('Decision', `${a.id || ''} ${a.title || ''}: ${a.decision || ''}`.trim()));
    (m.usecases || []).forEach(u => add('Use case', [u.name, u.story, u.value].filter(Boolean).join(' · ')));
    (m.nodes || []).forEach(n => { add('Component', n.label || n.kind); if (n.notes) add('Note', `${n.label || n.kind}: ${n.notes}`); });
    return { id: p.id, name: p.name || 'Project', customer: p.customer || '', updatedAt: p.updatedAt || '', nodes: (m.nodes || []).length, fields: out };
  }

  let cache = null, cacheAt = 0;
  async function index(force) {
    if (!force && cache && Date.now() - cacheAt < 4000) return cache;
    let bundles = [];
    try { bundles = await window.SB.host.projectsReadAll(); } catch (e) { bundles = []; }
    // the open project may have changes the autosave has not written yet
    if (S.project && !S.project.transient) bundles = bundles.filter(b => b.project && b.project.id !== S.project.id).concat([{ project: S.project, model: S.model }]);
    cache = bundles.filter(b => b && b.project && b.project.id).map(docOf);
    cacheAt = Date.now();
    return cache;
  }
  function invalidate() { cache = null; }

  const terms = q => fold(q).split(/[\s,;]+/).map(t => t.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')).filter(t => t.length > 1);

  // mode 'all': every term must match somewhere (library search); 'any': rank by overlap (similar projects)
  function rank(docs, q, mode) {
    const ts = terms(q).filter(t => mode === 'all' || (t.length > 3 && !STOP.has(t)));
    if (!ts.length) return [];
    const res = [];
    for (const d of docs) {
      let score = 0, hit = 0;
      const hits = [];
      for (const t of ts) {
        let best = 0, where = null;
        for (const fl of d.fields) {
          const i = fl.f.indexOf(t); if (i < 0) continue;
          const word = i === 0 || /[^a-z0-9]/.test(fl.f[i - 1]);
          const w = (WEIGHT[fl.field] || 1) * (word ? 1 : 0.6);
          if (w > best) { best = w; where = fl; }
        }
        if (best) { hit++; score += best; hits.push({ t, fl: where }); }
      }
      if (mode === 'all' ? hit < ts.length : hit < Math.min(2, ts.length)) continue;
      res.push({ doc: d, score: score * (hit / ts.length), hits });
    }
    return res.sort((a, b) => b.score - a.score);
  }

  // short text around the first match, with the matched terms marked
  function snippet(text, ts, esc) {
    const f = fold(text);
    let at = -1; for (const t of ts) { const i = f.indexOf(t); if (i >= 0 && (at < 0 || i < at)) at = i; }
    const start = Math.max(0, at - 40), end = Math.min(text.length, Math.max(at, 0) + 110);
    let s = (start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '');
    const fs = fold(s);
    // fold() keeps the length for ordinary text, so positions map back to the original characters
    const marks = [];
    ts.forEach(t => { let i = fs.indexOf(t); while (i >= 0) { marks.push([i, i + t.length]); i = fs.indexOf(t, i + t.length); } });
    if (fs.length !== s.length) return esc(s);
    marks.sort((a, b) => a[0] - b[0]);
    let out = '', pos = 0;
    for (const [a, b] of marks) { if (a < pos) continue; out += esc(s.slice(pos, a)) + '<mark>' + esc(s.slice(a, b)) + '</mark>'; pos = b; }
    return out + esc(s.slice(pos));
  }
  function explain(r, q, esc) {
    const ts = terms(q), seen = new Set(), parts = [];
    for (const h of r.hits) {
      if (!h.fl || seen.has(h.fl) || h.fl.field === 'Name') continue;
      seen.add(h.fl);
      parts.push(`<span class="ps-field">${esc(h.fl.field)}</span> ${snippet(h.fl.text, ts, esc)}`);
      if (parts.length >= 2) break;
    }
    return parts.join('<br>');
  }

  async function search(q, mode) { return rank(await index(), q, mode || 'all'); }

  window.SB.bus.on('project:changed', invalidate);
  window.SB.bus.on('project:deleted', invalidate);
  window.SB.projectSearch = { index, invalidate, search, rank, snippet, explain, terms, fold, docOf };
})();
