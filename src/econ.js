// Cost-benefit model, people, backlog and burn-down for one project (model.econ).
// Pure calculations, no DOM: used by econui.js in the app and by the unit tests in Node.
//
// model.econ = {
//   currency, start: 'YYYY-MM', horizon (months), discount (% per year),
//   plan: { goLive: 'auto' | month index, fixedGoLive, sprintWeeks, velocity (points per person and sprint, 0 = from history),
//           overhead (% coordination cost per extra person), effort (points when there is no backlog), hoursPerMonth, daysPerMonth },
//   costs: [{ id, target, name, type: 'fixed'|'tokens', amount, unit: 'once'|'year'|'month'|'day'|'hour'|'minute', qty,
//             start: 'plan'|'golive'|month, months (0 = to the end), growth (% per month),
//             tokens: { requests (per day), tin, tout (tokens per request), priceIn, priceOut (per 1M tokens) } }],
//   groups: [{ id, name, phase: 'build'|'run'|'always', objects: [ids], people: [{ id, name, role, rate, unit: 'hour'|'day'|'month'|'year', fte }] }],
//   benefits: [{ id, name, target, amount, unit, qty, start, ramp (months to full effect), months, growth }],
//   backlog: { items: [{ id, title, type: 'story'|'bug'|'task', points, status: 'todo'|'doing'|'done', sprint, done: 'YYYY-MM-DD', links: [{ id, chain }] }],
//              sprints: [{ id, name, start: 'YYYY-MM-DD', days }] }
// }
'use strict';

(function (root) {
  const N = typeof module !== 'undefined' && module.exports ? require('./layernotation.js') : root.SB.notation;

  const UNITS = ['once', 'year', 'month', 'day', 'hour', 'minute'];
  // how many of a unit fit in one month when nothing else is set (running all the time)
  const FULL = { year: 1 / 12, month: 1, day: 30.44, hour: 730, minute: 43800 };
  const DAYS_PER_MONTH = 30.44;
  const CURRENCIES = ['EUR', 'USD', 'CHF', 'CAD', 'GBP'];

  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : (d || 0); };
  const pad = n => String(n).padStart(2, '0');
  const ymNow = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseDay = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null; };
  const addDays = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() + n); return x; };
  const newId = (list, p) => { let i = list.length + 1; while (list.some(x => x.id === p + i)) i++; return p + i; };

  function defaults(today) {
    const t = today || new Date();
    return {
      currency: 'EUR', start: ymNow(t), horizon: 36, discount: 5,
      plan: { goLive: 'auto', fixedGoLive: 6, sprintWeeks: 2, velocity: 0, overhead: 6, effort: 120, hoursPerMonth: 160, daysPerMonth: 20 },
      costs: [], groups: [], benefits: [], backlog: { items: [], sprints: [] }
    };
  }
  // fill missing parts (old projects, hand-edited files); keeps everything that is there
  function ensure(model, today) {
    const d = defaults(today);
    if (!model.econ || typeof model.econ !== 'object') model.econ = d;
    const e = model.econ;
    ['currency', 'start', 'horizon', 'discount'].forEach(k => { if (e[k] == null || e[k] === '') e[k] = d[k]; });
    if (!CURRENCIES.includes(e.currency)) e.currency = 'EUR';
    if (!/^\d{4}-\d{2}$/.test(e.start)) e.start = d.start;
    e.horizon = Math.max(3, Math.min(120, Math.round(num(e.horizon, 36))));
    e.plan = Object.assign({}, d.plan, e.plan || {});
    ['costs', 'groups', 'benefits'].forEach(k => { if (!Array.isArray(e[k])) e[k] = []; });
    if (!e.backlog || typeof e.backlog !== 'object') e.backlog = { items: [], sprints: [] };
    if (!Array.isArray(e.backlog.items)) e.backlog.items = [];
    if (!Array.isArray(e.backlog.sprints)) e.backlog.sprints = [];
    e.groups.forEach(g => { if (!Array.isArray(g.objects)) g.objects = []; if (!Array.isArray(g.people)) g.people = []; if (!['build', 'run', 'always'].includes(g.phase)) g.phase = 'always'; });
    e.backlog.items.forEach(it => { if (!Array.isArray(it.links)) it.links = []; if (!['todo', 'doing', 'done'].includes(it.status)) it.status = 'todo'; });
    return e;
  }
  const econOf = model => (model && model.econ ? model.econ : null);

  // ---------------------------------------------------------------- objects of the project (Azure map + layers)
  function objects(model) {
    const out = (model.nodes || []).map(n => ({ id: n.id, name: n.label || n.kind, layer: 'logical', kind: n.kind }));
    ((model.lx && model.lx.nodes) || []).forEach(e => out.push({ id: e.id, name: e.name || (N.TYPES[e.type] || {}).label || e.type, layer: e.layer, kind: e.type }));
    return out;
  }
  const objectById = (model, id) => objects(model).find(o => o.id === id) || null;
  // remove references to objects that no longer exist
  function prune(model) {
    const e = econOf(model); if (!e) return 0;
    const ok = new Set(objects(model).map(o => o.id)); let n = 0;
    e.costs.forEach(c => { if (c.target && !ok.has(c.target)) { c.target = ''; n++; } });
    e.benefits.forEach(b => { if (b.target && !ok.has(b.target)) { b.target = ''; n++; } });
    e.groups.forEach(g => { const k = g.objects.length; g.objects = g.objects.filter(id => ok.has(id)); n += k - g.objects.length; });
    e.backlog.items.forEach(it => { const k = it.links.length; it.links = it.links.filter(l => ok.has(l.id)); n += k - it.links.length; });
    return n;
  }

  // ---------------------------------------------------------------- months
  function monthLabel(e, i, lang) {
    const [y, m] = e.start.split('-').map(Number);
    const d = new Date(y, m - 1 + i, 1);
    try { return d.toLocaleDateString(lang || 'en', { month: 'short', year: '2-digit' }); } catch (x) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; }
  }
  // month index (relative to the plan start) of a date
  function monthOf(e, date) {
    const [y, m] = e.start.split('-').map(Number);
    return (date.getFullYear() - y) * 12 + (date.getMonth() - (m - 1)) + (date.getDate() - 1) / DAYS_PER_MONTH;
  }

  // ---------------------------------------------------------------- amounts per month
  function monthlyOf(x) {
    if (x.type === 'tokens') {
      const t = x.tokens || {};
      return num(t.requests) * DAYS_PER_MONTH * (num(t.tin) * num(t.priceIn) + num(t.tout) * num(t.priceOut)) / 1e6;
    }
    if (x.unit === 'once') return 0;
    const q = x.qty !== '' && x.qty != null && num(x.qty, -1) >= 0 && x.unit !== 'month' && x.unit !== 'year' ? num(x.qty) : FULL[x.unit] || 1;
    return num(x.amount) * q;
  }
  const startOf = (x, goLive) => (x.start === 'golive' ? goLive : x.start === 'plan' || x.start == null || x.start === '' ? 0 : Math.max(0, Math.round(num(x.start))));
  // the amount in month m (0-based); ramp: benefits reach their full value over 'ramp' months
  function amountIn(x, m, goLive, H) {
    const s = startOf(x, goLive);
    if (m < s) return 0;
    const len = num(x.months) > 0 ? num(x.months) : H;
    if (m >= s + len) return 0;
    if (x.type !== 'tokens' && x.unit === 'once') return m === s ? num(x.amount) : 0;
    let v = monthlyOf(x) * Math.pow(1 + num(x.growth) / 100, m - s);
    const r = num(x.ramp);
    if (r > 0) v *= Math.min(1, (m - s + 1) / r);
    return v;
  }
  function personMonthly(e, p) {
    const f = { hour: num(e.plan.hoursPerMonth, 160), day: num(e.plan.daysPerMonth, 20), month: 1, year: 1 / 12 }[p.unit] || 1;
    return num(p.rate) * f * num(p.fte, 100) / 100;
  }
  const groupMonthly = (e, g) => g.people.reduce((s, p) => s + personMonthly(e, p), 0);
  const groupFte = g => g.people.reduce((s, p) => s + num(p.fte, 100) / 100, 0);
  const inPhase = (g, m, goLive) => (g.phase === 'build' ? m < goLive : g.phase === 'run' ? m >= goLive : true);

  // ---------------------------------------------------------------- delivery: velocity and go-live
  // points per sprint for a team of n people (each extra person costs some coordination)
  const teamVelocity = (vpp, n, overhead) => (n > 0 ? vpp * n / (1 + (num(overhead) / 100) * Math.max(0, n - 1)) : 0);
  function sprintEnd(s) { const d = parseDay(s.start); return d ? addDays(d, Math.max(1, num(s.days, 14)) - 1) : null; }
  function backlogStats(model, today) {
    const e = econOf(model); const t = today || new Date();
    const items = e ? e.backlog.items : [];
    const total = items.reduce((s, it) => s + num(it.points), 0);
    const remaining = items.filter(it => it.status !== 'done').reduce((s, it) => s + num(it.points), 0);
    // velocity from finished sprints: points done in each of them
    const finished = (e ? e.backlog.sprints : []).filter(s => { const end = sprintEnd(s); return end && end < t; });
    const per = finished.map(s => items.filter(it => it.sprint === s.id && it.status === 'done').reduce((a, it) => a + num(it.points), 0));
    const velocity = per.length ? per.reduce((a, b) => a + b, 0) / per.length : 0;
    return { total, remaining, velocity, sprintsDone: per.length, items: items.length };
  }
  function buildTeam(e) {
    const groups = e.groups.filter(g => g.phase === 'build' && g.people.length);
    const fte = groups.reduce((s, g) => s + groupFte(g), 0);
    const monthly = groups.reduce((s, g) => s + groupMonthly(e, g), 0);
    return { groups, fte, monthly, perFte: fte ? monthly / fte : 0 };
  }
  // the month of go-live: fixed, or from the remaining backlog (or the effort estimate) and the velocity
  function goLiveOf(model, o) {
    o = o || {};
    const e = econOf(model);
    if (!e) return 6;
    if (e.plan.goLive !== 'auto') return Math.max(0, Math.round(num(e.plan.goLive, num(e.plan.fixedGoLive, 6))));
    const st = backlogStats(model, o.today);
    const team = buildTeam(e);
    const n = o.team != null ? o.team : team.fte;
    const remaining = st.items ? st.remaining : num(e.plan.effort);
    let v;
    if (o.team != null || !st.velocity || num(e.plan.velocity) > 0) {
      // points per person and sprint: set in the plan, else learnt from the finished sprints, else 5
      let vpp = num(e.plan.velocity);
      if (!(vpp > 0)) vpp = st.velocity && team.fte ? st.velocity / teamVelocity(1, team.fte, e.plan.overhead) : 5;
      v = teamVelocity(vpp, n, e.plan.overhead);
    } else v = st.velocity;
    if (!(v > 0) || !(remaining >= 0)) return Math.max(0, Math.round(num(e.plan.fixedGoLive, 6)));
    const sprints = remaining / v;
    const months = sprints * num(e.plan.sprintWeeks, 2) * 7 / DAYS_PER_MONTH;
    const now = Math.max(0, monthOf(e, o.today || new Date()));
    return Math.max(0, Math.ceil(now + months - 1e-9));
  }

  // ---------------------------------------------------------------- the timeline
  // o: { goLive, buildScale (factor for the build team), scaleFrom (first month the factor applies: the past is spent), today }
  function timeline(model, o) {
    o = o || {};
    const e = econOf(model) || defaults(o.today);
    const H = e.horizon;
    const goLive = o.goLive != null ? o.goLive : goLiveOf(model, o);
    const scale = o.buildScale != null ? o.buildScale : 1, scaleFrom = o.scaleFrom || 0;
    const months = [];
    const byObject = {}, byGroup = {}, byCost = {};
    const addObj = (id, v) => { if (id && v) byObject[id] = (byObject[id] || 0) + v; };
    let cum = 0, npv = 0;
    const r = Math.pow(1 + num(e.discount) / 100, 1 / 12) - 1;
    for (let m = 0; m < H; m++) {
      const row = { m, invest: 0, run: 0, tokens: 0, staffBuild: 0, staffRun: 0, benefit: 0 };
      e.costs.forEach(c => {
        const v = amountIn(c, m, goLive, H); if (!v) return;
        if (c.type === 'tokens') row.tokens += v; else if (c.unit === 'once') row.invest += v; else row.run += v;
        byCost[c.id] = (byCost[c.id] || 0) + v; addObj(c.target, v);
      });
      e.groups.forEach(g => {
        if (!inPhase(g, m, goLive)) return;
        const v = groupMonthly(e, g) * (g.phase === 'build' && m >= scaleFrom ? scale : 1); if (!v) return;
        if (g.phase === 'build') row.staffBuild += v; else row.staffRun += v;
        byGroup[g.id] = (byGroup[g.id] || 0) + v;
        g.objects.forEach(id => addObj(id, v / g.objects.length));
      });
      e.benefits.forEach(b => { row.benefit += amountIn(b, m, goLive, H); });
      row.cost = row.invest + row.run + row.tokens + row.staffBuild + row.staffRun;
      row.net = row.benefit - row.cost;
      cum += row.net; row.cum = cum;
      npv += row.net / Math.pow(1 + r, m + 1);
      months.push(row);
    }
    const sum = k => months.reduce((s, x) => s + x[k], 0);
    const cost = sum('cost'), benefit = sum('benefit');
    // break-even: the first month from which the cumulative result stays at or above zero
    let last = -1; months.forEach((x, i) => { if (x.cum < -1e-6) last = i; });
    const breakEven = (cost || benefit) && last < H - 1 ? last + 1 : null;
    const invest = sum('invest') + sum('staffBuild');
    return {
      goLive, months, byObject, byGroup, byCost,
      totals: { cost, benefit, net: benefit - cost, invest, roi: cost ? (benefit - cost) / cost * 100 : 0, npv, low: Math.min(0, ...months.map(x => x.cum)),
        invest1: sum('invest'), run: sum('run'), tokens: sum('tokens'), staffBuild: sum('staffBuild'), staffRun: sum('staffRun') },
      breakEven
    };
  }

  // ---------------------------------------------------------------- sweet spot: team size against the result over the horizon
  // A bigger build team finishes earlier (benefits start sooner) but costs more per month and loses some speed to coordination.
  function sweetSpot(model, o) {
    o = o || {};
    const e = econOf(model); if (!e) return null;
    const team = buildTeam(e);
    if (!team.fte) return { reason: 'no-team' };
    if (e.plan.goLive !== 'auto') return { reason: 'fixed' };
    const n0 = team.fte, max = Math.max(8, Math.ceil(n0 * 3));
    // months already worked are spent: the team size changes from the current month on
    const from = Math.max(0, Math.floor(monthOf(e, o.today || new Date())));
    const pts = [];
    for (let n = 1; n <= max; n++) {
      const gl = goLiveOf(model, { team: n, today: o.today });
      const t = timeline(model, { goLive: gl, buildScale: n / n0, scaleFrom: from, today: o.today });
      pts.push({ n, goLive: gl, net: t.totals.net, invest: t.totals.staffBuild + t.totals.invest1, npv: t.totals.npv });
    }
    const best = pts.reduce((a, b) => (b.net > a.net + 1e-6 ? b : a), pts[0]);
    const cur = { n: n0, goLive: goLiveOf(model, { team: n0, today: o.today }) };
    cur.net = timeline(model, { goLive: cur.goLive, buildScale: 1, today: o.today }).totals.net;
    return { pts, best, current: cur, perFte: team.perFte, from };
  }

  // ---------------------------------------------------------------- backlog scope and burn-down
  // every object an item is linked to; a link with chain also counts the objects linked to it through the layers
  function itemObjects(model, it) {
    const out = new Set();
    (it.links || []).forEach(l => { if (l.chain && N && N.chain) N.chain(model, l.id).forEach(id => out.add(id)); else out.add(l.id); });
    return out;
  }
  // items for an object: linked to it directly, or (deep) to anything in its chain through the layers
  function itemsFor(model, id, deep) {
    const e = econOf(model); if (!e) return [];
    if (!id) return e.backlog.items.slice();
    const scope = deep && N && N.chain ? N.chain(model, id) : new Set([id]);
    return e.backlog.items.filter(it => { const o = itemObjects(model, it); for (const x of scope) if (o.has(x)) return true; return false; });
  }
  function burndown(model, sprintId, o) {
    o = o || {};
    const e = econOf(model); if (!e) return null;
    const s = e.backlog.sprints.find(x => x.id === sprintId); if (!s) return null;
    const start = parseDay(s.start); if (!start) return null;
    const days = Math.max(1, Math.round(num(s.days, 14)));
    const pool = o.scope ? itemsFor(model, o.scope, o.deep) : e.backlog.items;
    const items = pool.filter(it => it.sprint === s.id);
    const total = items.reduce((a, it) => a + num(it.points), 0);
    const t = o.today || new Date();
    const today = Math.floor((new Date(t.getFullYear(), t.getMonth(), t.getDate()) - start) / 864e5);
    // point d: after d days of the sprint (0 = sprint start); an item counts as burnt from the end of its done day
    const pts = [];
    for (let d = 0; d <= days; d++) {
      const until = addDays(start, d);
      const done = d === 0 ? 0 : items.filter(it => it.status === 'done' && parseDay(it.done) && parseDay(it.done) < until).reduce((a, it) => a + num(it.points), 0);
      pts.push({ d, date: isoDay(addDays(start, Math.max(0, d - 1))), ideal: total * (1 - d / days), remaining: d <= today + 1 ? total - done : null });
    }
    return { sprint: s, total, days, today, points: pts, items: items.length, done: items.filter(it => it.status === 'done').reduce((a, it) => a + num(it.points), 0) };
  }
  // the whole backlog over the sprints: remaining points at the end of each sprint and the forecast to zero
  function releaseBurndown(model, o) {
    o = o || {};
    const e = econOf(model); if (!e) return null;
    const pool = o.scope ? itemsFor(model, o.scope, o.deep) : e.backlog.items;
    const total = pool.reduce((a, it) => a + num(it.points), 0);
    const sprints = e.backlog.sprints.slice().filter(s => parseDay(s.start)).sort((a, b) => (a.start < b.start ? -1 : 1));
    const t = o.today || new Date();
    const rows = [{ label: 'Start', remaining: total, past: true }];
    sprints.forEach(s => {
      const end = sprintEnd(s);
      const done = pool.filter(it => it.status === 'done' && parseDay(it.done) && parseDay(it.done) <= end).reduce((a, it) => a + num(it.points), 0);
      rows.push({ label: s.name || s.id, remaining: total - done, past: end < t, id: s.id });
    });
    const past = rows.filter(r => r.past);
    const v = past.length > 1 ? (past[0].remaining - past[past.length - 1].remaining) / (past.length - 1) : 0;
    const left = pool.filter(it => it.status !== 'done').reduce((a, it) => a + num(it.points), 0);
    return { rows, total, velocity: v, left, sprintsLeft: v > 0 ? Math.ceil(left / v) : null };
  }

  // ---------------------------------------------------------------- CSV of the monthly timeline
  function csv(model, lang) {
    const e = econOf(model); const t = timeline(model);
    const head = ['Month', 'Invest', 'Run', 'Tokens', 'People (build)', 'People (run)', 'Cost', 'Benefit', 'Net', 'Cumulative'];
    const f = v => (Math.round(v * 100) / 100).toFixed(2);
    return [head.join(';')].concat(t.months.map(x => [monthLabel(e, x.m, lang), f(x.invest), f(x.run), f(x.tokens), f(x.staffBuild), f(x.staffRun), f(x.cost), f(x.benefit), f(x.net), f(x.cum)].join(';'))).join('\r\n') + '\r\n';
  }

  const api = { UNITS, FULL, CURRENCIES, defaults, ensure, econOf, objects, objectById, prune, monthLabel, monthOf, monthlyOf, amountIn, personMonthly, groupMonthly, groupFte, teamVelocity, backlogStats, buildTeam, goLiveOf, timeline, sweetSpot, itemObjects, itemsFor, burndown, releaseBurndown, csv, newId, parseDay, isoDay, sprintEnd, addDays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.SB = root.SB || {}; root.SB.econ = api; }
})(typeof window !== 'undefined' ? window : globalThis);
