// Business view: cost points on every object, people in groups, benefits, the cost-benefit timeline with
// break-even and sweet spot, the product and sprint backlog linked to objects, and burn-down charts.
// Data: model.econ (see econ.js); every change is one undo step.
'use strict';

(function () {
  const core = window.SB.core, E = window.SB.econ, N = window.SB.notation;
  const { S, $, esc, toast } = core;
  const T = (s, v) => (window.SB.i18n ? window.SB.i18n.t(s, v) : String(s).replace(/\{(\w+)\}/g, (m, k) => (v && v[k] != null ? v[k] : m)));
  const lang = () => (window.SB.i18n && window.SB.i18n.lang) || 'en';
  const bus = window.SB.bus;

  const COLORS = { invest: '#b48be8', run: '#7fa3e6', tokens: '#5cc8f2', staffBuild: '#ffa94d', staffRun: '#e0b84a', benefit: '#3ddc84', cum: '#2ad8ca', best: '#3ddc84', current: '#ffa94d' };
  const CAT = [['invest', 'One-off invest'], ['run', 'Running costs'], ['tokens', 'Tokens'], ['staffBuild', 'People (build)'], ['staffRun', 'People (run)']];
  const UNIT_NAME = { once: 'once', year: 'per year', month: 'per month', day: 'per day', hour: 'per hour', minute: 'per minute' };
  const PHASES = [['build', 'Build (until go-live)'], ['run', 'Run (from go-live)'], ['always', 'Whole period']];
  const STATUS = [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']];
  const ITYPES = [['story', 'Story'], ['bug', 'Bug'], ['task', 'Task']];
  const TABS = [['report', 'Report'], ['costs', 'Cost points'], ['people', 'People'], ['benefits', 'Benefits'], ['backlog', 'Backlog'], ['burndown', 'Burn-down'], ['assumptions', 'Assumptions']];

  const econ = () => E.ensure(S.model);
  const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  function money(v, compact) {
    const cur = (S.model && S.model.econ && S.model.econ.currency) || 'EUR';
    try { return new Intl.NumberFormat(lang(), compact ? { style: 'currency', currency: cur, notation: 'compact', maximumFractionDigits: 1 } : { style: 'currency', currency: cur, maximumFractionDigits: Math.abs(v) < 100 && v % 1 ? 2 : 0 }).format(v || 0); } catch (e) { return Math.round(v) + ' ' + cur; }
  }
  const fmtN = (v, d) => { try { return new Intl.NumberFormat(lang(), { maximumFractionDigits: d == null ? 1 : d }).format(v || 0); } catch (e) { return String(v); } };
  const month = i => E.monthLabel(econ(), i, lang());
  const todayIso = () => E.isoDay(new Date());

  // one undo step per change
  function edit(fn, keep) {
    core.commit();
    const e = econ();
    fn(e);
    core.afterModelChange(true);   // re-renders this view (model:changed) and the Properties panel
  }

  // ------------------------------------------------------------------ objects
  function layerName(l) {
    if (l === 'logical') { const nt = (S.project && S.project.notation) || 'none'; return T((N.LOGICAL[nt] || {}).short || 'Azure map'); }
    return T((N.LAYERS[l] || {}).short || l);
  }
  function objectOptions(sel, empty) {
    const objs = E.objects(S.model);
    const groups = {};
    objs.forEach(o => { (groups[o.layer] = groups[o.layer] || []).push(o); });
    const order = Object.keys(groups).sort((a, b) => (a === 'logical') - (b === 'logical'));
    return (empty != null ? `<option value="">${esc(empty)}</option>` : '') + order.map(l => `<optgroup label="${esc(layerName(l))}">${groups[l].map(o => `<option value="${esc(o.id)}" ${o.id === sel ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</optgroup>`).join('');
  }
  function chip(id, extra) {
    const o = E.objectById(S.model, id);
    if (!o) return '';
    const col = o.layer === 'logical' ? '#7fa3e6' : (N.TYPES[o.kind] || {}).color || '#8e9198';
    return `<span class="ec-chip"><button class="ec-cgo" data-goto="${esc(id)}" title="${esc(T('Open the object'))} · ${esc(layerName(o.layer))}"><span class="dot" style="background:${col}"></span>${esc(o.name)}</button>${extra || ''}</span>`;
  }
  function gotoObj(id) {
    const o = E.objectById(S.model, id); if (!o) return;
    close();
    if (o.layer === 'logical') window.SB.levels.go('logical').then(() => { window.SB.levels.focusNode(id); core.select({ type: 'node', id }); });
    else if (window.SB.layers && window.SB.layers.gotoEl) window.SB.layers.gotoEl('lx:' + o.layer, id);
  }
  // the objects selected in the current view (map or layer canvas)
  function selectedObjects() {
    if (String(S.level).startsWith('lx:') && window.SB.layers) {
      const s = window.SB.layers.canvas.sel;
      if (s && s.kind === 'multi') return s.ids.slice();
      if (s && s.kind === 'el') return [s.id];
      return [];
    }
    if (S.multi && S.multi.nodes.length) return S.multi.nodes.slice();
    if (S.sel && S.sel.type === 'node') return [S.sel.id];
    return [];
  }

  // ------------------------------------------------------------------ the view
  const view = document.createElement('div');
  view.id = 'econView'; view.className = 'levelview ecview hidden';
  $('#stage').appendChild(view);
  let tab = 'report';
  const ui = { sprint: null, scope: '', deep: true, costFilter: '', flash: null };
  const isOpen = () => !view.classList.contains('hidden');
  function open(t, opts) {
    if (t) tab = t;
    if (opts && opts.flash) ui.flash = opts.flash;
    if (opts && opts.scope != null) { ui.scope = opts.scope; }
    view.classList.remove('hidden'); $('#econBtn') && $('#econBtn').classList.add('on');
    if (window.SB.layers && window.SB.layers.is3d && window.SB.layers.is3d()) window.SB.layers.close3d();
    render();
  }
  function close() { if (!isOpen()) return; view.classList.add('hidden'); $('#econBtn') && $('#econBtn').classList.remove('on'); }

  function render() {
    if (!isOpen() || !S.model) return;
    // keep the focus in the field the user tabbed to
    const a = document.activeElement, fk = a && view.contains(a) && a.dataset ? a.dataset.f : null;
    const scrollTop = view.querySelector('.ec-body') ? view.querySelector('.ec-body').scrollTop : 0;
    const e = econ();
    const body = { report, costs, people, benefits, backlog, burndown, assumptions }[tab] || report;
    view.innerHTML = `<div class="ec-bar"><span class="lx-title">${esc(T('Business case & delivery'))}</span>
        <div class="seg ec-tabs">${TABS.map(([k, n]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${esc(T(n))}</button>`).join('')}</div>
        <span class="spacer"></span>
        <select data-f="econ||currency" title="${esc(T('Currency'))}">${E.CURRENCIES.map(c => `<option ${c === e.currency ? 'selected' : ''}>${c}</option>`).join('')}</select>
        <button data-act="csv" title="${esc(T('Monthly costs and benefits as a CSV file (Excel)'))}">CSV</button>
        <button class="icon" data-act="close" title="${esc(T('Back to the map (Esc)'))}">✕</button></div>
      <div class="ec-body">${body(e)}</div>`;
    bind();
    view.querySelector('.ec-body').scrollTop = scrollTop;
    if (fk) { const f = view.querySelector(`[data-f="${CSS.escape(fk)}"]`); if (f) f.focus(); }
    if (ui.flash) { const r = view.querySelector(`[data-row="${CSS.escape(ui.flash)}"]`); if (r) { r.scrollIntoView({ block: 'center' }); r.classList.add('flash'); const i = r.querySelector('input'); if (i) i.focus(); } ui.flash = null; }
  }

  // ------------------------------------------------------------------ charts (SVG, no library)
  function svgChart(o) {
    const W = 920, H = o.height || 260, x0 = 64, x1 = W - 16, y0 = 18, y1 = H - 34;
    const n = o.labels.length;
    let lo = 0, hi = 0;
    (o.stacks || []).forEach((_, i) => { const tot = (o.stacks || []).reduce((s, st) => s + Math.max(0, st.values[i] || 0), 0); hi = Math.max(hi, tot); });
    (o.stacks && o.stacks.length ? o.labels.map((_, i) => o.stacks.reduce((s, st) => s + Math.max(0, st.values[i] || 0), 0)) : []).forEach(v => { hi = Math.max(hi, v); });
    (o.lines || []).forEach(l => l.values.forEach(v => { if (v != null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } }));
    if (o.min != null) lo = Math.min(lo, o.min);
    if (hi === lo) hi = lo + 1;
    const nice = v => { const p = Math.pow(10, Math.floor(Math.log10(Math.abs(v) || 1))); const m = Math.abs(v) / p; return Math.sign(v) * ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(x => m <= x) || 10) * p; };
    hi = nice(hi * 1.05); if (lo < 0) lo = -nice(-lo * 1.05);
    const X = i => x0 + (x1 - x0) * (n <= 1 ? 0.5 : (o.bars ? (i + 0.5) / n : i / (n - 1)));
    const Y = v => y1 - (y1 - y0) * (v - lo) / (hi - lo);
    const fmtY = o.fmt || (v => money(v, true));
    let s = '';
    for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4, y = Y(v); s += `<line x1="${x0}" x2="${x1}" y1="${y}" y2="${y}" class="ec-grid"/><text x="${x0 - 6}" y="${y + 4}" text-anchor="end" class="ec-ax">${esc(fmtY(v))}</text>`; }
    if (lo < 0) s += `<line x1="${x0}" x2="${x1}" y1="${Y(0)}" y2="${Y(0)}" class="ec-zero"/>`;
    const step = Math.max(1, Math.ceil(n / 14));
    o.labels.forEach((l, i) => { if (i % step === 0 || i === n - 1) s += `<text x="${X(i)}" y="${y1 + 16}" text-anchor="middle" class="ec-ax">${esc(l)}</text>`; });
    (o.bands || []).forEach(b => { s += `<rect x="${X(b.from) - (o.bars ? (x1 - x0) / n / 2 : 0)}" y="${y0}" width="${Math.max(0, X(b.to) - X(b.from))}" height="${y1 - y0}" fill="${b.color}" fill-opacity=".07"/>`; });
    if (o.stacks) {
      const bw = Math.max(2, (x1 - x0) / n * 0.7);
      o.labels.forEach((_, i) => {
        let base = 0;
        o.stacks.forEach(st => { const v = Math.max(0, st.values[i] || 0); if (!v) return; s += `<rect x="${X(i) - bw / 2}" y="${Y(base + v)}" width="${bw}" height="${Math.max(0.5, Y(base) - Y(base + v))}" fill="${st.color}"><title>${esc(o.labels[i])} · ${esc(st.name)}: ${esc(money(v))}</title></rect>`; base += v; });
      });
    }
    (o.lines || []).forEach(l => {
      const pts = l.values.map((v, i) => (v == null ? null : [X(i), Y(v)])).filter(Boolean);
      if (!pts.length) return;
      if (l.area) s += `<path d="M${pts[0][0]} ${Y(Math.max(lo, 0))}L${pts.map(p => p.join(' ')).join('L')}L${pts[pts.length - 1][0]} ${Y(Math.max(lo, 0))}Z" fill="${l.color}" fill-opacity=".10"/>`;
      s += `<path d="M${pts.map(p => p.join(' ')).join('L')}" fill="none" stroke="${l.color}" stroke-width="${l.width || 2.2}" ${l.dash ? `stroke-dasharray="${l.dash}"` : ''} stroke-linejoin="round"/>`;
      if (l.dots) pts.forEach((p, i) => { s += `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="${l.color}"><title>${esc(o.labels[i])}: ${esc(fmtY(l.values[i]))}</title></circle>`; });
    });
    (o.markers || []).forEach(m => { if (m.i == null || m.i < 0 || m.i > n - 1 + (o.bars ? 0.5 : 0)) return; const x = o.bars ? X(m.i) - (x1 - x0) / n / 2 : X(m.i); s += `<line x1="${x}" x2="${x}" y1="${y0}" y2="${y1}" stroke="${m.color}" stroke-dasharray="4 3"/><text x="${x + 4}" y="${y0 + 11 + (m.row || 0) * 13}" class="ec-mk" fill="${m.color}">${esc(m.label)}</text>`; });
    (o.points || []).forEach(p => { s += `<circle cx="${X(p.i)}" cy="${Y(p.v)}" r="6" fill="none" stroke="${p.color}" stroke-width="2.5"/>`; });
    const leg = (o.stacks || []).map(st => [st.color, st.name, '']).concat((o.lines || []).filter(l => l.name).map(l => [l.color, l.name, l.dash || '']));
    const legend = leg.length ? `<div class="ec-legend">${leg.map(([c, nme, d]) => `<span><svg width="18" height="10"><line x1="1" y1="5" x2="17" y2="5" stroke="${c}" stroke-width="${d === '' && (o.stacks || []).some(st => st.color === c) ? 8 : 2.4}" ${d ? `stroke-dasharray="${d}"` : ''}/></svg>${esc(nme)}</span>`).join('')}</div>` : '';
    return `<div class="ec-chart">${o.title ? `<div class="ec-ctitle">${esc(o.title)}${o.sub ? `<span class="muted">${esc(o.sub)}</span>` : ''}</div>` : ''}${legend}<svg viewBox="0 0 ${W} ${H}" width="100%" preserveAspectRatio="xMidYMid meet">${s}</svg></div>`;
  }

  // ------------------------------------------------------------------ report
  function report(e) {
    const t = E.timeline(S.model);
    const tot = t.totals;
    const objs = E.objects(S.model);
    const empty = !e.costs.length && !e.groups.length && !e.benefits.length;
    const st = E.backlogStats(S.model);
    const glAuto = e.plan.goLive === 'auto';
    const kpi = (label, value, sub, cls) => `<div class="ec-kpi ${cls || ''}"><div class="ec-kl">${esc(label)}</div><div class="ec-kv">${value}</div>${sub ? `<div class="ec-ks">${sub}</div>` : ''}</div>`;
    let h = '';
    if (empty) h += `<div class="ec-hint">${esc(T('No costs yet. Set cost points on objects (Properties panel or the Cost points tab), put people into groups and add the expected benefits: this report then shows the timeline, the break-even and the sweet spot.'))} <button class="linkbtn" data-tab="costs">${esc(T('Cost points'))}</button> · <button class="linkbtn" data-tab="people">${esc(T('People'))}</button> · <button class="linkbtn" data-tab="benefits">${esc(T('Benefits'))}</button></div>`;
    h += `<div class="ec-kpis">
      ${kpi(T('Cost over {n} months', { n: e.horizon }), esc(money(tot.cost)), esc(T('{m} per month on average', { m: money(tot.cost / e.horizon) })))}
      ${kpi(T('Benefit'), esc(money(tot.benefit)), '')}
      ${kpi(T('Net result'), esc(money(tot.net)), esc(T('ROI {r} %', { r: fmtN(tot.roi, 0) })), tot.net >= 0 ? 'good' : 'bad')}
      ${kpi(T('Break-even'), t.breakEven != null ? esc(month(t.breakEven)) : '–', esc(t.breakEven != null ? T('after {n} months', { n: t.breakEven + 1 }) : T('not within the horizon')), t.breakEven != null ? 'good' : '')}
      ${kpi(T('Capital needed'), esc(money(-tot.low)), esc(T('lowest point of the cumulative result')))}
      ${kpi(T('Go-live'), esc(month(t.goLive)), esc(glAuto ? (st.items ? T('from the backlog: {p} points left', { p: fmtN(st.remaining, 0) }) : T('from the effort estimate')) : T('fixed in Assumptions')))}
      ${kpi(T('Net present value'), esc(money(tot.npv)), esc(T('discount {d} % per year', { d: fmtN(e.discount) })))}
    </div>`;
    const labels = t.months.map(x => month(x.m));
    const mk = [{ i: t.goLive, label: T('Go-live'), color: '#2ad8ca' }];
    if (t.breakEven != null) mk.push({ i: t.breakEven, label: T('Break-even'), color: '#3ddc84', row: 1 });
    h += svgChart({ title: T('Costs and benefits per month'), labels, bars: true, stacks: CAT.map(([k, n]) => ({ name: T(n), color: COLORS[k], values: t.months.map(x => x[k]) })).filter(sx => sx.values.some(v => v)),
      lines: [{ name: T('Benefit'), color: COLORS.benefit, values: t.months.map(x => x.benefit) }], markers: mk, bands: [{ from: 0, to: Math.min(t.goLive, t.months.length), color: '#ffa94d' }] });
    const lowI = t.months.reduce((a, x, i) => (x.cum < t.months[a].cum ? i : a), 0);
    h += svgChart({ title: T('Cumulative result'), sub: T(' · where the line crosses zero, the investment has paid off'), labels, height: 220,
      lines: [{ name: T('Cumulative result'), color: COLORS.cum, values: t.months.map(x => x.cum), area: true }], markers: mk.concat(tot.low < 0 ? [{ i: lowI, label: T('Capital needed'), color: '#ff6b6b', row: 2 }] : []) });
    // sweet spot
    const ss = E.sweetSpot(S.model);
    if (ss && ss.pts) {
      const best = ss.best, cur = ss.current;
      h += svgChart({ title: T('Sweet spot: size of the build team'), sub: T(' · result over the horizon for each team size (more people finish earlier, cost more and lose some speed to coordination)'), labels: ss.pts.map(p => fmtN(p.n, 0) + ' FTE'), height: 230,
        lines: [{ name: T('Net result'), color: COLORS.cum, values: ss.pts.map(p => p.net), dots: true }, { name: T('Build cost'), color: COLORS.staffBuild, values: ss.pts.map(p => p.invest), dash: '5 4' }],
        markers: [{ i: best.n - 1, label: T('Sweet spot: {n} FTE', { n: fmtN(best.n, 0) }), color: COLORS.best }, { i: cur.n - 1, label: T('Today: {n} FTE', { n: fmtN(cur.n) }), color: COLORS.current, row: 1 }] });
      const gain = best.net - cur.net;
      h += `<div class="ec-note">${esc(T('Sweet spot: {n} people in the build team → go-live {g}, net result {v}.', { n: fmtN(best.n, 0), g: month(best.goLive), v: money(best.net) }))} ${Math.abs(gain) > 1 ? esc(T('Compared with today ({c} FTE, go-live {g2}): {d}.', { c: fmtN(cur.n), g2: month(cur.goLive), d: (gain > 0 ? '+' : '') + money(gain) })) : esc(T('Today’s team is already at the sweet spot.'))} <span class="muted">${esc(T('Velocity {v} points per person and sprint, coordination cost {o} % per extra person (Assumptions).', { v: fmtN(num(e.plan.velocity) || (st.velocity && E.buildTeam(e).fte ? st.velocity / E.teamVelocity(1, E.buildTeam(e).fte, e.plan.overhead) : 5)), o: fmtN(e.plan.overhead) }))}</span></div>`;
    } else if (ss && ss.reason === 'no-team') h += `<div class="ec-note muted">${esc(T('Sweet spot: add a group in the phase “Build” with people (People tab) to compare team sizes.'))}</div>`;
    else if (ss && ss.reason === 'fixed') h += `<div class="ec-note muted">${esc(T('Sweet spot: the go-live is fixed. Set it to automatic (Assumptions) to compare team sizes.'))}</div>`;
    // cost drivers
    const rows = Object.entries(t.byObject).sort((a, b) => b[1] - a[1]);
    const max = rows.length ? rows[0][1] : 1;
    const byLayer = {}; rows.forEach(([id, v]) => { const o = objs.find(x => x.id === id); if (o) byLayer[o.layer] = (byLayer[o.layer] || 0) + v; });
    const unassigned = tot.cost - rows.reduce((s, r) => s + r[1], 0);
    h += `<div class="ec-cols"><div class="ec-card"><div class="ec-ctitle">${esc(T('Cost drivers by object'))}<span class="muted">${esc(T(' · cost points and the share of the groups'))}</span></div>
      ${rows.length ? `<table class="ec-tbl">${rows.slice(0, 12).map(([id, v]) => `<tr><td>${chip(id)}</td><td class="muted">${esc(layerName((objs.find(o => o.id === id) || {}).layer))}</td><td class="ec-barc"><i style="width:${(v / max * 100).toFixed(1)}%"></i></td><td class="r">${esc(money(v))}</td></tr>`).join('')}
        ${unassigned > 1 ? `<tr><td class="muted">${esc(T('Without object'))}</td><td></td><td></td><td class="r muted">${esc(money(unassigned))}</td></tr>` : ''}</table>` : `<div class="muted">${esc(T('No costs on objects yet.'))}</div>`}</div>
      <div class="ec-card"><div class="ec-ctitle">${esc(T('By category'))}</div><table class="ec-tbl">${CAT.map(([k, n]) => { const v = tot[k === 'invest' ? 'invest1' : k]; return `<tr><td><span class="dot" style="background:${COLORS[k]}"></span>${esc(T(n))}</td><td class="r">${esc(money(v))}</td><td class="r muted">${tot.cost ? fmtN(v / tot.cost * 100, 0) + ' %' : ''}</td></tr>`; }).join('')}</table>
        <div class="ec-ctitle" style="margin-top:14px">${esc(T('By layer'))}</div><table class="ec-tbl">${Object.entries(byLayer).sort((a, b) => b[1] - a[1]).map(([l, v]) => `<tr><td>${esc(layerName(l))}</td><td class="r">${esc(money(v))}</td></tr>`).join('') || `<tr><td class="muted">–</td></tr>`}</table>
        <div class="ec-ctitle" style="margin-top:14px">${esc(T('By group'))}</div><table class="ec-tbl">${e.groups.map(g => `<tr><td>${esc(g.name || T('Group'))}</td><td class="muted">${esc(T((PHASES.find(p => p[0] === g.phase) || [])[1] || ''))}</td><td class="r">${esc(money(t.byGroup[g.id] || 0))}</td></tr>`).join('') || `<tr><td class="muted">–</td></tr>`}</table></div></div>`;
    return h;
  }

  // ------------------------------------------------------------------ fields
  const inp = (f, v, o) => { o = o || {}; return `<input data-f="${esc(f)}" ${o.num ? 'type="number" step="any"' : 'type="text"'} value="${esc(v == null ? '' : v)}" ${o.ph ? `placeholder="${esc(o.ph)}"` : ''} ${o.cls ? `class="${o.cls}"` : ''} ${o.title ? `title="${esc(o.title)}"` : ''}>`; };
  const sel = (f, v, opts, o) => `<select data-f="${esc(f)}" ${o && o.cls ? `class="${o.cls}"` : ''}>${opts.map(([k, n]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;
  const lab = (l, html, cls) => `<label class="ec-f ${cls || ''}"><span>${esc(l)}</span>${html}</label>`;
  function startOptions(e) {
    const o = [['plan', T('Plan start ({m})', { m: month(0) })], ['golive', T('At go-live')]];
    for (let i = 0; i < e.horizon; i++) o.push([String(i), month(i)]);
    return o;
  }
  const unitOptions = (list) => list.map(u => [u, T(UNIT_NAME[u])]);

  // ------------------------------------------------------------------ cost points
  function costRow(e, c, t) {
    const tk = c.type === 'tokens', tok = c.tokens || {};
    const monthly = E.monthlyOf(c);
    const qtyPh = c.unit && E.FULL[c.unit] && !['month', 'year'].includes(c.unit) ? T('{n} (all the time)', { n: fmtN(E.FULL[c.unit], 0) }) : '';
    return `<div class="ec-row" data-row="${esc(c.id)}">
      <div class="ec-rh">${lab(T('Object'), `<select data-f="costs|${esc(c.id)}|target">${objectOptions(c.target, T('– project (no object) –'))}</select>`, 'w2')}
        ${lab(T('Name'), inp(`costs|${c.id}|name`, c.name, { ph: T('e.g. App Service plan P1v3') }), 'w2')}
        ${lab(T('Kind'), sel(`costs|${c.id}|type`, c.type || 'fixed', [['fixed', T('Amount')], ['tokens', T('Token usage')]]))}
        <span class="ec-sum"><b>${c.unit === 'once' && !tk ? esc(money(num(c.amount))) + ' ' + esc(T('once')) : esc(money(monthly)) + esc(T(' / month'))}</b><span class="muted">${esc(T('{v} in total', { v: money(t.byCost[c.id] || 0) }))}</span></span>
        <button class="icon danger-h" data-del="costs|${esc(c.id)}" title="${esc(T('Delete the cost point'))}">✕</button></div>
      <div class="ec-rb">${tk ? `${lab(T('Requests per day'), inp(`costs|${c.id}|tokens.requests`, tok.requests, { num: 1 }))}
          ${lab(T('Input tokens per request'), inp(`costs|${c.id}|tokens.tin`, tok.tin, { num: 1 }))}
          ${lab(T('Output tokens per request'), inp(`costs|${c.id}|tokens.tout`, tok.tout, { num: 1 }))}
          ${lab(T('Price input / 1M tokens'), inp(`costs|${c.id}|tokens.priceIn`, tok.priceIn, { num: 1, title: T('Check the current price of your model and region') }))}
          ${lab(T('Price output / 1M tokens'), inp(`costs|${c.id}|tokens.priceOut`, tok.priceOut, { num: 1, title: T('Check the current price of your model and region') }))}`
        : `${lab(T('Amount'), inp(`costs|${c.id}|amount`, c.amount, { num: 1 }))}
          ${lab(T('Unit'), sel(`costs|${c.id}|unit`, c.unit || 'month', unitOptions(E.UNITS)))}
          ${['day', 'hour', 'minute'].includes(c.unit) ? lab(T('Count per month'), inp(`costs|${c.id}|qty`, c.qty, { num: 1, ph: qtyPh, title: T('How many days, hours or minutes per month it is used; empty = all the time') })) : ''}`}
        ${lab(T('Start'), sel(`costs|${c.id}|start`, c.start == null ? 'plan' : c.start, startOptions(e)))}
        ${c.unit === 'once' && !tk ? '' : `${lab(T('Duration (months)'), inp(`costs|${c.id}|months`, c.months, { num: 1, ph: T('to the end') }))}
        ${lab(T('Growth % / month'), inp(`costs|${c.id}|growth`, c.growth, { num: 1, ph: '0' }))}`}</div></div>`;
  }
  function costs(e) {
    const t = E.timeline(S.model);
    const list = ui.costFilter ? e.costs.filter(c => c.target === ui.costFilter) : e.costs;
    const per = e.costs.reduce((s, c) => s + (c.unit === 'once' && c.type !== 'tokens' ? 0 : E.monthlyOf(c)), 0);
    return `<div class="ec-tool"><select id="ec-newobj">${objectOptions(ui.costFilter || '', T('– project (no object) –'))}</select>
        <button class="primary" data-act="add-cost">${esc(T('+ Cost point'))}</button><button data-act="add-tokens">${esc(T('+ Token usage'))}</button>
        <span class="spacer"></span><label class="ec-inline">${esc(T('Show'))} <select id="ec-cfilter">${objectOptions(ui.costFilter, T('all objects'))}</select></label>
        <span class="muted">${esc(T('{n} cost points · {m} per month when everything runs', { n: e.costs.length, m: money(per) }))}</span></div>
      <div class="ec-help">${esc(T('A cost point belongs to an object of the map or a layer (or to the whole project). Amount per year, month, day, hour or minute; for days, hours and minutes the count per month (empty = all the time, e.g. 730 hours). Or token usage: requests per day × tokens per request × price per 1M tokens. Start at the plan start, at go-live or in a given month.'))}</div>
      ${list.map(c => costRow(e, c, t)).join('') || `<div class="empty">${esc(T('No cost points yet.'))}</div>`}`;
  }

  // ------------------------------------------------------------------ people
  function people(e) {
    const t = E.timeline(S.model);
    const team = E.buildTeam(e);
    const sel0 = selectedObjects();
    return `<div class="ec-tool"><button class="primary" data-act="add-group">${esc(T('+ Group'))}</button>
        <span class="spacer"></span><span class="muted">${esc(T('Build team {f} FTE · {m} per month · go-live {g}', { f: fmtN(team.fte), m: money(team.monthly), g: month(t.goLive) }))}</span></div>
      <div class="ec-help">${esc(T('A group has one or more people and is responsible for objects. Phase “Build” runs until go-live (and is the team the sweet spot varies), “Run” from go-live, “Whole period” always. Its cost is shared among its objects in the report.'))}</div>
      ${e.groups.map(g => {
        const m = E.groupMonthly(e, g);
        return `<div class="ec-group" data-row="${esc(g.id)}"><div class="ec-rh">${lab(T('Group'), inp(`groups|${g.id}|name`, g.name, { ph: T('e.g. Delivery team') }), 'w2')}
          ${lab(T('Phase'), sel(`groups|${g.id}|phase`, g.phase, PHASES.map(([k, n]) => [k, T(n)])), 'w2')}
          <span class="ec-sum"><b>${esc(money(m))}${esc(T(' / month'))}</b><span class="muted">${esc(T('{f} FTE · {v} in total', { f: fmtN(E.groupFte(g)), v: money(t.byGroup[g.id] || 0) }))}</span></span>
          <button class="icon danger-h" data-del="groups|${esc(g.id)}" title="${esc(T('Delete the group'))}">✕</button></div>
          <div class="ec-objs"><span class="muted">${esc(T('Objects'))}:</span> ${g.objects.map(id => chip(id, `<button class="ec-cx" data-unassign="${esc(g.id)}|${esc(id)}" title="${esc(T('Remove from the group'))}">✕</button>`)).join('') || `<span class="muted">${esc(T('none yet'))}</span>`}
            <select data-assign="${esc(g.id)}">${objectOptions('', T('+ add object…'))}</select>
            ${sel0.length ? `<button class="linkbtn" data-assignsel="${esc(g.id)}">${esc(T('+ the {n} selected', { n: sel0.length }))}</button>` : ''}</div>
          <table class="ec-ptbl"><thead><tr><th>${esc(T('Name'))}</th><th>${esc(T('Role'))}</th><th>${esc(T('Rate'))}</th><th>${esc(T('per'))}</th><th>${esc(T('FTE %'))}</th><th class="r">${esc(T('per month'))}</th><th></th></tr></thead>
          <tbody>${g.people.map(p => `<tr data-row="${esc(p.id)}"><td>${inp(`people|${g.id}:${p.id}|name`, p.name, { ph: T('Name') })}</td><td>${inp(`people|${g.id}:${p.id}|role`, p.role, { ph: T('e.g. Developer') })}</td>
            <td>${inp(`people|${g.id}:${p.id}|rate`, p.rate, { num: 1 })}</td><td>${sel(`people|${g.id}:${p.id}|unit`, p.unit || 'hour', [['hour', T('hour')], ['day', T('day')], ['month', T('month')], ['year', T('year')]])}</td>
            <td>${inp(`people|${g.id}:${p.id}|fte`, p.fte == null ? 100 : p.fte, { num: 1 })}</td><td class="r">${esc(money(E.personMonthly(e, p)))}</td>
            <td><button class="icon danger-h" data-del="people|${esc(g.id)}:${esc(p.id)}" title="${esc(T('Remove the person'))}">✕</button></td></tr>`).join('')}</tbody></table>
          <button class="linkbtn" data-addperson="${esc(g.id)}">${esc(T('+ Person'))}</button></div>`;
      }).join('') || `<div class="empty">${esc(T('No groups yet. A group could be the delivery team (phase Build) or operations (phase Run).'))}</div>`}`;
  }

  // ------------------------------------------------------------------ benefits
  function benefits(e) {
    const t = E.timeline(S.model);
    return `<div class="ec-tool"><button class="primary" data-act="add-benefit">${esc(T('+ Benefit'))}</button><span class="spacer"></span><span class="muted">${esc(T('{v} benefit over {n} months', { v: money(t.totals.benefit), n: e.horizon }))}</span></div>
      <div class="ec-help">${esc(T('What the solution brings: saved working time, avoided licences, more revenue, fewer incidents. Usually from go-live, growing to its full value over the ramp-up months.'))}</div>
      ${e.benefits.map(b => `<div class="ec-row" data-row="${esc(b.id)}"><div class="ec-rh">${lab(T('Name'), inp(`benefits|${b.id}|name`, b.name, { ph: T('e.g. 2 FTE less first-level support') }), 'w2')}
          ${lab(T('Object'), `<select data-f="benefits|${esc(b.id)}|target">${objectOptions(b.target, T('– project (no object) –'))}</select>`, 'w2')}
          <span class="ec-sum"><b>${b.unit === 'once' ? esc(money(num(b.amount))) + ' ' + esc(T('once')) : esc(money(E.monthlyOf(b))) + esc(T(' / month'))}</b></span>
          <button class="icon danger-h" data-del="benefits|${esc(b.id)}" title="${esc(T('Delete'))}">✕</button></div>
        <div class="ec-rb">${lab(T('Amount'), inp(`benefits|${b.id}|amount`, b.amount, { num: 1 }))}
          ${lab(T('Unit'), sel(`benefits|${b.id}|unit`, b.unit || 'month', unitOptions(['once', 'year', 'month', 'day', 'hour'])))}
          ${['day', 'hour'].includes(b.unit) ? lab(T('Count per month'), inp(`benefits|${b.id}|qty`, b.qty, { num: 1, ph: fmtN(E.FULL[b.unit], 0) })) : ''}
          ${lab(T('Start'), sel(`benefits|${b.id}|start`, b.start == null ? 'golive' : b.start, startOptions(e)))}
          ${b.unit === 'once' ? '' : `${lab(T('Ramp-up (months)'), inp(`benefits|${b.id}|ramp`, b.ramp, { num: 1, ph: '0' }))}${lab(T('Duration (months)'), inp(`benefits|${b.id}|months`, b.months, { num: 1, ph: T('to the end') }))}${lab(T('Growth % / month'), inp(`benefits|${b.id}|growth`, b.growth, { num: 1, ph: '0' }))}`}</div></div>`).join('') || `<div class="empty">${esc(T('No benefits yet.'))}</div>`}`;
  }

  // ------------------------------------------------------------------ backlog
  function itemRow(e, it) {
    const sprints = [['', T('Product backlog')]].concat(e.backlog.sprints.map(s => [s.id, s.name || s.id]));
    return `<div class="ec-item st-${esc(it.status)}" data-row="${esc(it.id)}">
      <div class="ec-ih">${inp(`items|${it.id}|title`, it.title, { cls: 'ec-ititle', ph: T('As a … I want … so that …') })}<button class="icon danger-h" data-del="items|${esc(it.id)}" title="${esc(T('Delete'))}">✕</button></div>
      <div class="ec-im">${sel(`items|${it.id}|type`, it.type || 'story', ITYPES.map(([k, n]) => [k, T(n)]), { cls: 'ec-itype' })}
        <label class="ec-inline" title="${esc(T('Story points'))}">${inp(`items|${it.id}|points`, it.points, { num: 1, cls: 'ec-ipts' })}<span class="muted">${esc(T('pts'))}</span></label>
        ${sel(`items|${it.id}|status`, it.status, STATUS.map(([k, n]) => [k, T(n)]), { cls: 'ec-istat' })}
        ${sel(`items|${it.id}|sprint`, it.sprint || '', sprints, { cls: 'ec-isprint' })}
        ${it.status === 'done' ? `<label class="ec-inline muted">${esc(T('done on'))} <input type="date" data-f="items|${esc(it.id)}|done" value="${esc(it.done || '')}"></label>` : ''}</div>
      <div class="ec-il">${it.links.map(l => chip(l.id, `<button class="ec-cx ${l.chain ? 'on' : ''}" data-chain="${esc(it.id)}|${esc(l.id)}" title="${esc(T(l.chain ? 'Counts for the linked objects through the layers too (click: only this object)' : 'Only this object (click: also the linked objects through the layers)'))}">⛓</button><button class="ec-cx" data-unlink="${esc(it.id)}|${esc(l.id)}" title="${esc(T('Remove the link'))}">✕</button>`)).join('')}
        <select data-link="${esc(it.id)}">${objectOptions('', T('+ link object…'))}</select></div></div>`;
  }
  function backlog(e) {
    const pb = e.backlog.items.filter(it => !it.sprint || !e.backlog.sprints.some(s => s.id === it.sprint));
    const st = E.backlogStats(S.model);
    const t = new Date();
    return `<div class="ec-tool"><input id="ec-newtitle" type="text" placeholder="${esc(T('New backlog item…'))}" style="flex:1;min-width:220px"><input id="ec-newpts" type="number" step="any" placeholder="${esc(T('Points'))}" style="width:80px">
        <select id="ec-newlink">${objectOptions(ui.scope || '', T('no object'))}</select>
        <button class="primary" data-act="add-item">${esc(T('+ Item'))}</button><button data-act="add-sprint">${esc(T('+ Sprint'))}</button>
        <span class="muted">${esc(T('{n} items · {p} of {t} points open · velocity {v}', { n: st.items, p: fmtN(st.remaining, 0), t: fmtN(st.total, 0), v: st.velocity ? fmtN(st.velocity) : '–' }))}</span></div>
      <div class="ec-help">${esc(T('Link each item to the objects it changes: an Azure resource, a container, a component, a class. With ⛓ it also counts for the objects linked to them through the layers, so the burn-down of a container includes the work on its components and code.'))}</div>
      <div class="ec-bl"><div class="ec-blcol"><div class="ec-ctitle">${esc(T('Product backlog'))}<span class="muted"> · ${esc(T('{n} items · {p} points', { n: pb.length, p: fmtN(pb.reduce((s, it) => s + num(it.points), 0), 0) }))}</span></div>
          ${pb.map(it => itemRow(e, it)).join('') || `<div class="muted ec-pad">${esc(T('Empty.'))}</div>`}</div>
        <div class="ec-blcol">${e.backlog.sprints.slice().sort((a, b) => (a.start < b.start ? 1 : -1)).map(s => {
          const items = e.backlog.items.filter(it => it.sprint === s.id);
          const pts = items.reduce((a, it) => a + num(it.points), 0), done = items.filter(it => it.status === 'done').reduce((a, it) => a + num(it.points), 0);
          const end = E.sprintEnd(s), start = E.parseDay(s.start);
          const state = end && end < t ? T('finished') : start && start <= t ? T('running') : T('planned');
          return `<div class="ec-sprint" data-row="${esc(s.id)}"><div class="ec-rh">${lab(T('Sprint'), inp(`sprints|${s.id}|name`, s.name), 'w2')}${lab(T('Start'), `<input type="date" data-f="sprints|${esc(s.id)}|start" value="${esc(s.start || '')}">`)}${lab(T('Days'), inp(`sprints|${s.id}|days`, s.days, { num: 1 }))}
              <span class="ec-sum"><b>${esc(T('{d} / {p} points', { d: fmtN(done, 0), p: fmtN(pts, 0) }))}</b><span class="muted">${esc(state)}</span></span>
              <button class="linkbtn" data-bd="${esc(s.id)}">${esc(T('Burn-down'))}</button><button class="icon danger-h" data-del="sprints|${esc(s.id)}" title="${esc(T('Delete the sprint (its items go back to the product backlog)'))}">✕</button></div>
            ${items.map(it => itemRow(e, it)).join('') || `<div class="muted ec-pad">${esc(T('No items yet: choose this sprint in an item of the product backlog.'))}</div>`}</div>`;
        }).join('') || `<div class="empty">${esc(T('No sprints yet.'))}</div>`}</div></div>`;
  }

  // ------------------------------------------------------------------ burn-down
  function burndown(e) {
    const sprints = e.backlog.sprints.slice().sort((a, b) => (a.start < b.start ? -1 : 1));
    if (!sprints.length) return `<div class="empty">${esc(T('No sprints yet. Create sprints and items in the Backlog tab.'))}</div>`;
    const t = new Date();
    if (!ui.sprint || !sprints.some(s => s.id === ui.sprint)) ui.sprint = (sprints.slice().reverse().find(s => E.parseDay(s.start) && E.parseDay(s.start) <= t) || sprints[0]).id;
    const scope = ui.scope && E.objectById(S.model, ui.scope) ? ui.scope : '';
    const bd = E.burndown(S.model, ui.sprint, { scope, deep: ui.deep });
    const rb = E.releaseBurndown(S.model, { scope, deep: ui.deep });
    let h = `<div class="ec-tool"><label class="ec-inline">${esc(T('Sprint'))} <select id="ec-bdsprint">${sprints.map(s => `<option value="${esc(s.id)}" ${s.id === ui.sprint ? 'selected' : ''}>${esc(s.name || s.id)}</option>`).join('')}</select></label>
        <label class="ec-inline">${esc(T('Scope'))} <select id="ec-bdscope">${objectOptions(scope, T('whole project'))}</select></label>
        <label class="ec-inline"><input type="checkbox" id="ec-bddeep" ${ui.deep ? 'checked' : ''}> ${esc(T('including linked objects (through the layers)'))}</label></div>`;
    if (bd) {
      const left = bd.total - bd.done, daysLeft = Math.max(0, bd.days - Math.max(0, bd.today + 1));
      h += `<div class="ec-kpis">${[[T('Committed'), fmtN(bd.total, 0)], [T('Done'), fmtN(bd.done, 0)], [T('Remaining'), fmtN(left, 0)], [T('Days left'), bd.today < 0 ? T('not started') : fmtN(daysLeft, 0)]].map(([l, v]) => `<div class="ec-kpi"><div class="ec-kl">${esc(l)}</div><div class="ec-kv">${esc(v)}</div></div>`).join('')}</div>`;
      const labels = bd.points.map(p => (p.d === 0 ? T('Start') : p.date.slice(5).split('-').reverse().join('.')));
      const ti = Math.min(bd.days, Math.max(0, bd.today + 1));
      h += svgChart({ title: T('Sprint burn-down: {s}', { s: bd.sprint.name || bd.sprint.id }), sub: scope ? ' · ' + (E.objectById(S.model, scope) || {}).name : '', labels, fmt: v => fmtN(v, 0), height: 250,
        lines: [{ name: T('Ideal'), color: '#8e9198', values: bd.points.map(p => p.ideal), dash: '6 5' }, { name: T('Remaining points'), color: COLORS.cum, values: bd.points.map(p => p.remaining), dots: true }],
        markers: bd.today >= 0 && bd.today < bd.days ? [{ i: ti, label: T('Today'), color: '#ffa94d' }] : [] });
      if (!bd.items) h += `<div class="ec-note muted">${esc(T('No items in this sprint for this scope.'))}</div>`;
    }
    if (rb && rb.rows.length > 1) {
      const fc = [];
      if (rb.velocity > 0 && rb.left > 0) { let r = rb.rows[rb.rows.length - 1].remaining; const k = rb.rows.length - 1; for (let i = 1; i <= Math.min(30, rb.sprintsLeft || 0); i++) fc.push({ i: k + i, v: Math.max(0, r - rb.velocity * i) }); }
      const labels = rb.rows.map(r => r.label === 'Start' ? T('Start') : r.label).concat(fc.map((_, i) => '+' + (i + 1)));
      const actual = rb.rows.map(r => (r.past || r === rb.rows[rb.rows.length - 1] ? r.remaining : null)).concat(fc.map(() => null));
      const fcl = rb.rows.map((_, i) => (i === rb.rows.length - 1 ? rb.rows[i].remaining : null)).concat(fc.map(f => f.v));
      h += svgChart({ title: T('Release burn-down (product backlog)'), sub: rb.sprintsLeft ? T(' · velocity {v} points per sprint → about {n} more sprints', { v: fmtN(rb.velocity), n: rb.sprintsLeft }) : '', labels, bars: false, fmt: v => fmtN(v, 0), height: 230,
        lines: [{ name: T('Remaining points'), color: COLORS.cum, values: actual, dots: true, area: true }, { name: T('Forecast'), color: '#ffa94d', values: fcl, dash: '5 4' }] });
      const gl = E.goLiveOf(S.model);
      h += `<div class="ec-note">${esc(T('Go-live in the business case: {m}', { m: month(gl) }))}${e.plan.goLive === 'auto' ? esc(T(' (automatic: remaining backlog ÷ velocity)')) : esc(T(' (fixed)'))}</div>`;
    }
    return h;
  }

  // ------------------------------------------------------------------ assumptions
  function assumptions(e) {
    const p = e.plan;
    const st = E.backlogStats(S.model);
    return `<div class="ec-help">${esc(T('These assumptions drive the report. Every amount is calculated per month over the horizon; the go-live separates the build phase from the run phase.'))}</div>
      <div class="ec-form">
      ${lab(T('Currency'), sel('econ||currency', e.currency, E.CURRENCIES.map(c => [c, c])))}
      ${lab(T('Plan start (month)'), `<input type="month" data-f="econ||start" value="${esc(e.start)}">`)}
      ${lab(T('Horizon (months)'), inp('econ||horizon', e.horizon, { num: 1 }))}
      ${lab(T('Discount rate % per year (NPV)'), inp('econ||discount', e.discount, { num: 1 }))}
      ${lab(T('Go-live'), sel('plan||goLive', p.goLive === 'auto' ? 'auto' : 'fixed', [['auto', T('automatic: backlog ÷ velocity')], ['fixed', T('fixed month')]]))}
      ${p.goLive !== 'auto' ? lab(T('Go-live month'), sel('plan||goLiveMonth', p.goLive, Array.from({ length: e.horizon }, (_, i) => [String(i), month(i)]))) : ''}
      ${lab(T('Sprint length (weeks)'), inp('plan||sprintWeeks', p.sprintWeeks, { num: 1 }))}
      ${lab(T('Velocity: points per person and sprint (0 = from the finished sprints)'), inp('plan||velocity', p.velocity, { num: 1 }), 'w2')}
      ${lab(T('Coordination cost per extra person (%)'), inp('plan||overhead', p.overhead, { num: 1 }), 'w2')}
      ${lab(T('Effort in points (used when the backlog is empty)'), inp('plan||effort', p.effort, { num: 1 }), 'w2')}
      ${lab(T('Working hours per month'), inp('plan||hoursPerMonth', p.hoursPerMonth, { num: 1 }))}
      ${lab(T('Working days per month'), inp('plan||daysPerMonth', p.daysPerMonth, { num: 1 }))}
      </div>
      <div class="ec-note muted">${esc(T('Backlog: {n} items, {r} points open; measured velocity {v} points per sprint over {s} finished sprints.', { n: st.items, r: fmtN(st.remaining, 0), v: st.velocity ? fmtN(st.velocity) : '–', s: st.sprintsDone }))}</div>`;
  }

  // ------------------------------------------------------------------ binding
  function target(e, coll, id) {
    if (coll === 'econ') return e;
    if (coll === 'plan') return e.plan;
    if (coll === 'people') { const [g, p] = id.split(':'); const G = e.groups.find(x => x.id === g); return G ? G.people.find(x => x.id === p) : null; }
    if (coll === 'items') return e.backlog.items.find(x => x.id === id);
    if (coll === 'sprints') return e.backlog.sprints.find(x => x.id === id);
    return (e[coll] || []).find(x => x.id === id);
  }
  function setField(f, el) {
    const [coll, id, key] = f.split('|');
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (el.type === 'number') v = el.value === '' ? '' : Number(el.value);
    edit(e => {
      const o = target(e, coll, id); if (!o) return;
      if (coll === 'plan' && key === 'goLive') { o.goLive = v === 'auto' ? 'auto' : Math.min(e.horizon - 1, Math.max(0, Math.round(Number(o.fixedGoLive) || 6))); return; }
      if (coll === 'plan' && key === 'goLiveMonth') { o.goLive = Number(v); o.fixedGoLive = Number(v); return; }
      if (key === 'start' && coll !== 'sprints' && coll !== 'econ') { o.start = v === 'plan' || v === 'golive' ? v : Number(v); return; }
      if (key.includes('.')) { const [a, b] = key.split('.'); o[a] = o[a] || {}; o[a][b] = v; return; }
      if (coll === 'items' && key === 'status') { o.status = v; if (v === 'done' && !o.done) o.done = todayIso(); if (v !== 'done') o.done = null; return; }
      if (coll === 'items' && key === 'sprint') { o.sprint = v || null; return; }
      if (coll === 'costs' && key === 'type' && v === 'tokens' && !o.tokens) o.tokens = { requests: 1000, tin: 2000, tout: 400, priceIn: 2.5, priceOut: 10 };
      o[key] = v;
    });
  }
  function bind() {
    view.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { tab = b.dataset.tab; render(); });
    view.querySelectorAll('[data-f]').forEach(el => {
      el.addEventListener('change', () => setField(el.dataset.f, el));
      el.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter' && el.tagName === 'INPUT') el.blur(); });
    });
    view.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => gotoObj(b.dataset.goto));
    view.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
      const [coll, id] = b.dataset.del.split('|');
      edit(e => {
        if (coll === 'people') { const [g, p] = id.split(':'); const G = e.groups.find(x => x.id === g); if (G) G.people = G.people.filter(x => x.id !== p); return; }
        if (coll === 'items') { e.backlog.items = e.backlog.items.filter(x => x.id !== id); return; }
        if (coll === 'sprints') { e.backlog.sprints = e.backlog.sprints.filter(x => x.id !== id); e.backlog.items.forEach(it => { if (it.sprint === id) it.sprint = null; }); return; }
        e[coll] = e[coll].filter(x => x.id !== id);
      });
    });
    const act = a => view.querySelectorAll(`[data-act="${a}"]`);
    act('close').forEach(b => b.onclick = close);
    act('csv').forEach(b => b.onclick = exportCsv);
    act('add-cost').forEach(b => b.onclick = () => addCost($('#ec-newobj').value, 'fixed'));
    act('add-tokens').forEach(b => b.onclick = () => addCost($('#ec-newobj').value, 'tokens'));
    const cf = $('#ec-cfilter'); if (cf) cf.onchange = () => { ui.costFilter = cf.value; render(); };
    act('add-group').forEach(b => b.onclick = () => { let id; edit(e => { id = E.newId(e.groups, 'g'); e.groups.push({ id, name: T('Group {n}', { n: e.groups.length + 1 }), phase: e.groups.some(g => g.phase === 'build') ? 'run' : 'build', objects: [], people: [{ id: 'p1', name: '', role: '', rate: 90, unit: 'hour', fte: 100 }] }); }, false); ui.flash = id; render(); });
    view.querySelectorAll('[data-addperson]').forEach(b => b.onclick = () => { let id; edit(e => { const g = e.groups.find(x => x.id === b.dataset.addperson); id = E.newId(g.people, 'p'); g.people.push({ id, name: '', role: '', rate: 90, unit: 'hour', fte: 100 }); }, false); ui.flash = id; render(); });
    view.querySelectorAll('[data-assign]').forEach(s => s.onchange = () => { if (s.value) assign(s.dataset.assign, [s.value]); });
    view.querySelectorAll('[data-assignsel]').forEach(b => b.onclick = () => assign(b.dataset.assignsel, selectedObjects()));
    view.querySelectorAll('[data-unassign]').forEach(b => b.onclick = () => { const [g, id] = b.dataset.unassign.split('|'); edit(e => { const G = e.groups.find(x => x.id === g); if (G) G.objects = G.objects.filter(x => x !== id); }); });
    act('add-benefit').forEach(b => b.onclick = () => { let id; edit(e => { id = E.newId(e.benefits, 'b'); e.benefits.push({ id, name: '', target: '', amount: 0, unit: 'month', start: 'golive', ramp: 3 }); }, false); ui.flash = id; render(); });
    act('add-item').forEach(b => b.onclick = () => {
      const title = $('#ec-newtitle').value.trim(); if (!title) { $('#ec-newtitle').focus(); return; }
      const pts = Number($('#ec-newpts').value) || 0, link = $('#ec-newlink').value;
      addItem(title, pts, link ? [link] : []);
    });
    const nt = $('#ec-newtitle'); if (nt) nt.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') act('add-item')[0].click(); });
    act('add-sprint').forEach(b => b.onclick = () => edit(e => {
      const last = e.backlog.sprints.slice().sort((a, c) => (a.start < c.start ? -1 : 1)).pop();
      const days = last ? Number(last.days) || 14 : Number(e.plan.sprintWeeks || 2) * 7;
      const start = last && E.parseDay(last.start) ? E.isoDay(E.addDays(E.parseDay(last.start), days)) : todayIso();
      const id = E.newId(e.backlog.sprints, 's');
      e.backlog.sprints.push({ id, name: T('Sprint {n}', { n: e.backlog.sprints.length + 1 }), start, days });
    }));
    view.querySelectorAll('[data-link]').forEach(s => s.onchange = () => { if (!s.value) return; edit(e => { const it = e.backlog.items.find(x => x.id === s.dataset.link); if (it && !it.links.some(l => l.id === s.value)) it.links.push({ id: s.value, chain: true }); }); });
    view.querySelectorAll('[data-unlink]').forEach(b => b.onclick = () => { const [i, id] = b.dataset.unlink.split('|'); edit(e => { const it = e.backlog.items.find(x => x.id === i); if (it) it.links = it.links.filter(l => l.id !== id); }); });
    view.querySelectorAll('[data-chain]').forEach(b => b.onclick = () => { const [i, id] = b.dataset.chain.split('|'); edit(e => { const it = e.backlog.items.find(x => x.id === i); const l = it && it.links.find(x => x.id === id); if (l) l.chain = !l.chain; }); });
    view.querySelectorAll('[data-bd]').forEach(b => b.onclick = () => { ui.sprint = b.dataset.bd; tab = 'burndown'; render(); });
    const bs = $('#ec-bdsprint'); if (bs) bs.onchange = () => { ui.sprint = bs.value; render(); };
    const sc = $('#ec-bdscope'); if (sc) sc.onchange = () => { ui.scope = sc.value; render(); };
    const dp = $('#ec-bddeep'); if (dp) dp.onchange = () => { ui.deep = dp.checked; render(); };
  }
  function addCost(target, type) {
    let id;
    edit(e => {
      id = E.newId(e.costs, 'c');
      const o = E.objectById(S.model, target);
      e.costs.push(type === 'tokens'
        ? { id, target: target || '', name: o ? o.name + ' · ' + T('tokens') : T('Token usage'), type: 'tokens', start: 'golive', growth: 0, tokens: { requests: 1000, tin: 2000, tout: 400, priceIn: 2.5, priceOut: 10 } }
        : { id, target: target || '', name: o ? o.name : '', type: 'fixed', amount: 0, unit: 'month', start: 'plan' });
    }, false);
    ui.flash = id; tab = 'costs'; render();
    return id;
  }
  function assign(gid, ids) {
    if (!ids.length) return;
    edit(e => { const g = e.groups.find(x => x.id === gid); if (g) ids.forEach(id => { if (!g.objects.includes(id)) g.objects.push(id); }); });
  }
  function addItem(title, points, links, sprint) {
    edit(e => { const id = E.newId(e.backlog.items, 'i'); e.backlog.items.push({ id, title, type: 'story', points, status: 'todo', sprint: sprint || null, done: null, links: links.map(l => ({ id: l, chain: true })) }); });
  }
  async function exportCsv() {
    const csv = E.csv(S.model, lang());
    const name = ((S.project && S.project.name) || 'project').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') + '-business-case.csv';
    const data = 'data:text/csv;base64,' + btoa(unescape(encodeURIComponent('\ufeff' + csv)));
    try { const p = await window.host.saveFile(data, name, [{ name: 'CSV', extensions: ['csv'] }]); if (p) toast(T('Exported: {p}', { p }), 'good'); } catch (err) { toast(err.message, 'err'); }
  }

  // ------------------------------------------------------------------ Properties panel: costs, groups and backlog of one object
  function inspectorExtra(el, id) {
    if (!S.model || !id || !E.objectById(S.model, id)) return;
    const e = S.model.econ ? econ() : null;
    const cs = e ? e.costs.filter(c => c.target === id) : [];
    const gs = e ? e.groups.filter(g => g.objects.includes(id)) : [];
    const direct = e ? E.itemsFor(S.model, id, false) : [];
    const deep = e ? E.itemsFor(S.model, id, true) : [];
    const t = e && (cs.length || gs.length) ? E.timeline(S.model) : null;
    const box = document.createElement('div');
    box.className = 'ec-ins';
    const per = cs.reduce((s, c) => s + (c.unit === 'once' && c.type !== 'tokens' ? 0 : E.monthlyOf(c)), 0);
    const openItems = deep.filter(it => it.status !== 'done');
    box.innerHTML = `<div class="section-title">${esc(T('Costs and delivery'))} <span class="spacer"></span><button class="linkbtn" data-ec="open">${esc(T('Business view'))}</button></div>
      ${t ? `<div class="ec-insum"><b>${esc(money(per))}${esc(T(' / month'))}</b><span class="muted">${esc(T('{v} over {n} months incl. groups', { v: money(t.byObject[id] || 0), n: e.horizon }))}</span></div>` : ''}
      ${cs.map(c => `<div class="ec-insrow"><button class="linkbtn" data-ec="cost" data-id="${esc(c.id)}">${esc(c.name || T('Cost point'))}</button><span class="muted">${c.unit === 'once' && c.type !== 'tokens' ? esc(money(num(c.amount))) + ' ' + esc(T('once')) : esc(money(E.monthlyOf(c))) + esc(T(' / month'))}</span><button class="icon" data-ec="delcost" data-id="${esc(c.id)}" title="${esc(T('Delete'))}">✕</button></div>`).join('')}
      <div class="ec-insadd"><input type="number" step="any" id="ec-qamt" placeholder="${esc(T('Amount'))}"><select id="ec-qunit">${E.UNITS.map(u => `<option value="${u}" ${u === 'month' ? 'selected' : ''}>${esc(T(UNIT_NAME[u]))}</option>`).join('')}<option value="tokens">${esc(T('token usage…'))}</option></select><button data-ec="addcost">${esc(T('+ Cost point'))}</button></div>
      <div class="ec-inslbl">${esc(T('Groups'))}</div>
      <div class="ec-inschips">${gs.map(g => `<span class="ec-chip"><span class="ec-cgo">${esc(g.name || T('Group'))} <span class="muted">${esc(fmtN(E.groupFte(g)))} FTE</span></span><button class="ec-cx" data-ec="ungroup" data-id="${esc(g.id)}" title="${esc(T('Remove from the group'))}">✕</button></span>`).join('')}
        <select id="ec-qgroup"><option value="">${esc(T('+ group…'))}</option>${(e ? e.groups : []).filter(g => !g.objects.includes(id)).map(g => `<option value="${esc(g.id)}">${esc(g.name || g.id)}</option>`).join('')}<option value="__new">${esc(T('New group…'))}</option></select></div>
      <div class="ec-inslbl">${esc(T('Backlog'))} <span class="muted">${esc(T('{o} open · {d} directly linked', { o: openItems.length, d: direct.length }))}</span>${deep.length ? `<button class="linkbtn" data-ec="bd">${esc(T('Burn-down'))}</button>` : ''}</div>
      ${deep.slice(0, 8).map(it => `<div class="ec-insrow"><span class="ec-sdot st-${esc(it.status)}" title="${esc(T((STATUS.find(s => s[0] === it.status) || [])[1] || ''))}"></span><span class="ec-ititle2">${esc(it.title)}</span><span class="muted">${esc(fmtN(num(it.points), 0))}${direct.includes(it) ? '' : ' ⛓'}</span></div>`).join('')}
      ${deep.length > 8 ? `<div class="muted">${esc(T('… and {n} more', { n: deep.length - 8 }))}</div>` : ''}
      <div class="ec-insadd"><input type="text" id="ec-qitem" placeholder="${esc(T('New backlog item for this object…'))}"><input type="number" step="any" id="ec-qpts" placeholder="${esc(T('Pts'))}" style="width:56px"><button data-ec="additem">+</button></div>`;
    el.appendChild(box);
    const q = s => box.querySelector(s);
    box.querySelectorAll('input').forEach(i => i.addEventListener('keydown', ev => { ev.stopPropagation(); if (ev.key === 'Enter') { const b = i.closest('.ec-insadd').querySelector('button'); if (b) b.click(); } }));
    box.querySelectorAll('[data-ec]').forEach(b => b.onclick = () => {
      const a = b.dataset.ec;
      if (a === 'open') open('report');
      else if (a === 'cost') { ui.costFilter = ''; open('costs', { flash: b.dataset.id }); }
      else if (a === 'delcost') edit(x => { x.costs = x.costs.filter(c => c.id !== b.dataset.id); }, false);
      else if (a === 'addcost') {
        const u = q('#ec-qunit').value, amt = Number(q('#ec-qamt').value) || 0;
        if (u === 'tokens') { addCost(id, 'tokens'); open('costs'); return; }
        const o = E.objectById(S.model, id);
        edit(x => { x.costs.push({ id: E.newId(x.costs, 'c'), target: id, name: o.name, type: 'fixed', amount: amt, unit: u, start: 'plan' }); }, false);
        toast(T('Cost point added: {v}', { v: u === 'once' ? money(amt) : money(E.monthlyOf({ amount: amt, unit: u })) + T(' / month') }), 'good');
      } else if (a === 'ungroup') edit(x => { const g = x.groups.find(gg => gg.id === b.dataset.id); if (g) g.objects = g.objects.filter(o => o !== id); }, false);
      else if (a === 'additem') { const tt = q('#ec-qitem').value.trim(); if (!tt) { q('#ec-qitem').focus(); return; } addItem(tt, Number(q('#ec-qpts').value) || 0, [id]); }
      else if (a === 'bd') { ui.scope = id; ui.deep = true; open('burndown'); }
    });
    const gsel = q('#ec-qgroup');
    gsel.onchange = () => {
      if (!gsel.value) return;
      if (gsel.value === '__new') { edit(x => { const gid = E.newId(x.groups, 'g'); x.groups.push({ id: gid, name: T('Group {n}', { n: x.groups.length + 1 }), phase: x.groups.some(g => g.phase === 'build') ? 'run' : 'build', objects: [id], people: [{ id: 'p1', name: '', role: '', rate: 90, unit: 'hour', fte: 100 }] }); }, false); open('people'); return; }
      edit(x => { const g = x.groups.find(gg => gg.id === gsel.value); if (g && !g.objects.includes(id)) g.objects.push(id); }, false);
    };
  }
  // several objects selected: put them into a group in one step
  function inspectorMulti(el, ids) {
    if (!S.model || !ids || !ids.length) return;
    const e = S.model.econ ? econ() : null;
    const box = document.createElement('div');
    box.className = 'ec-ins';
    box.innerHTML = `<div class="section-title">${esc(T('Costs and delivery'))}</div>
      <div class="ec-insadd"><select id="ec-mgroup"><option value="">${esc(T('Assign the {n} objects to a group…', { n: ids.length }))}</option>${(e ? e.groups : []).map(g => `<option value="${esc(g.id)}">${esc(g.name || g.id)}</option>`).join('')}<option value="__new">${esc(T('New group…'))}</option></select></div>`;
    el.appendChild(box);
    const s = box.querySelector('#ec-mgroup');
    s.onchange = () => {
      if (!s.value) return;
      if (s.value === '__new') { edit(x => { x.groups.push({ id: E.newId(x.groups, 'g'), name: T('Group {n}', { n: x.groups.length + 1 }), phase: x.groups.some(g => g.phase === 'build') ? 'run' : 'build', objects: ids.slice(), people: [{ id: 'p1', name: '', role: '', rate: 90, unit: 'hour', fte: 100 }] }); }, false); toast(T('{n} objects in the new group', { n: ids.length }), 'good'); open('people'); return; }
      edit(x => { const g = x.groups.find(gg => gg.id === s.value); if (g) ids.forEach(id => { if (!g.objects.includes(id)) g.objects.push(id); }); }, false);
      toast(T('{n} objects assigned to the group', { n: ids.length }), 'good');
    };
  }

  // ------------------------------------------------------------------ top bar, keys, events
  {
    const b = document.createElement('button');
    b.id = 'econBtn'; b.className = 'icon'; b.title = 'Business case, people and Scrum: costs, benefits, sweet spot, backlog and burn-down (B)';
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 20.5h17"/><path d="M6 17V12M10.5 17V8M15 17v-6M19.5 17V5"/></svg>';
    b.onclick = () => (isOpen() ? close() : open());
    const anchor = $('#mapBtn'); if (anchor) anchor.before(b); else $('#topbar').appendChild(b);
  }
  window.addEventListener('keydown', ev => {
    const a = document.activeElement, typing = a && (['INPUT', 'TEXTAREA', 'SELECT'].includes(a.tagName) || a.isContentEditable);
    if (typing || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (!$('#modal').classList.contains('hidden')) return;
    if (ev.key === 'b' || ev.key === 'B') { if (document.body.classList.contains('no-project')) return; ev.preventDefault(); isOpen() ? close() : open(); }
    else if (ev.key === 'Escape' && isOpen()) { ev.stopPropagation(); close(); }
  }, true);
  // re-render after the browser has moved the focus (Tab after a change), so the focus can be restored to the next field
  let pending = 0;
  const later = () => { if (pending) return; pending = setTimeout(() => { pending = 0; render(); }, 0); };
  bus.on('model:changed', () => { if (S.model && S.model.econ) E.prune(S.model); if (isOpen()) later(); });
  bus.on('model:loaded', () => { ui.sprint = null; ui.scope = ''; ui.costFilter = ''; if (isOpen()) render(); });
  bus.on('tab:switched', () => { if (isOpen()) render(); });
  bus.on('level', () => close());

  window.SB.econUI = { open, close, isOpen, render, inspectorExtra, inspectorMulti, addCost, selectedObjects, tab: () => tab };
})();
