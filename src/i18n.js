// UI translation (gettext style): the English source text is the key.
// A MutationObserver translates text nodes and the title / placeholder / aria-label
// attributes as the app renders them, so the modules keep writing plain English.
// Texts the app builds itself (desk greetings, offline questions) call SB.i18n.t() at the source.
// Not translated: the map (SVG), user input, code, Markdown content, the handbook,
// the arc42 document body, technical sheets and tab names (they are names, not UI).
(function () {
  'use strict';
  window.SB = window.SB || {};
  let lang = 'en';
  try { lang = (JSON.parse(localStorage.getItem('sbsim.appearance') || '{}').lang) || 'en'; } catch (e) { /* default */ }
  const pack = (window.SB_I18N || {})[lang] || null;
  if (!pack) lang = 'en';
  const DICT = pack ? pack.dict : {};
  const fill = (s, v) => v ? String(s).replace(/\{(\w+)\}/g, (m, k) => (v[k] != null ? v[k] : m)) : String(s);

  // patterns: "{a} of {b} projects" → regex; the captured values stay as they are
  const PATTERNS = (pack ? pack.patterns : []).map(([en, de]) => {
    const keys = [];
    const src = en.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\w+)\}/g, (m, k) => { keys.push(k); return k === 'n' || k === 'm' ? '([\\d.,]+)' : '(.+?)'; });
    return { re: new RegExp('^' + src + '$'), keys, de };
  });

  const cache = new Map();
  const LEAD = /^([\s▾▸▶✦⇄⇢⇶↑↓◆●•·›→⟲📖🔗✓✗⚠+\-–—]*)/, TRAIL = /([\s▾…:.·›↗]*)$/;
  function lookup(core) {
    if (Object.prototype.hasOwnProperty.call(DICT, core)) return DICT[core];
    for (const p of PATTERNS) {
      const m = p.re.exec(core);
      if (m) { const v = {}; p.keys.forEach((k, i) => { const x = m[i + 1]; v[k] = Object.prototype.hasOwnProperty.call(DICT, x) ? DICT[x] : x; }); return fill(p.de, v); }
    }
    return null;
  }
  // translate one UI string; unknown strings come back unchanged
  function tr(text) {
    if (!pack || text == null) return text;
    const s = String(text);
    if (!/[A-Za-z]/.test(s)) return s;
    if (cache.has(s)) return cache.get(s);
    let out = s;
    const ws = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    const core = ws[2];
    let hit = lookup(core);
    if (hit == null) {
      // keep decoration around the words: "▾", "…", ":", arrows, bullets
      const lead = LEAD.exec(core)[1], rest = core.slice(lead.length);
      const trail = TRAIL.exec(rest)[1], mid = rest.slice(0, rest.length - trail.length);
      if (mid && (lead || trail)) {
        const h = lookup(mid);
        if (h != null) hit = lead + h + trail;
        else if (trail.trim()) { const h2 = lookup(mid + trail.trim()); if (h2 != null) hit = lead + h2; }
      }
    }
    if (hit != null) out = ws[1] + hit + ws[3];
    cache.set(s, out);
    return out;
  }
  // texts built in code: t('Opened {x}', { x: name })
  function t(s, v) {
    if (!pack) return fill(s, v);
    const k = String(s);
    return Object.prototype.hasOwnProperty.call(DICT, k) ? fill(DICT[k], v) : fill(tr(k), v);
  }

  // ------------------------------------------------------------------ DOM
  const SKIP = 'svg, script, style, textarea, code, pre, .md, .doc, .tech, .hb-body, .hb-toc, .hb-hit, .dtab-name, .azc-cmd, .ag-msg.user, [data-noi18n], [contenteditable="true"]';
  const ALLOW = '.arc-empty, [data-i18n]';
  const ATTRS = ['title', 'placeholder', 'aria-label'];
  const last = new WeakMap();
  const skipped = el => !!(el && el.closest && el.closest(SKIP) && !el.closest(ALLOW));

  function textNode(n) {
    const v = n.nodeValue;
    if (!v || last.get(n) === v) return;
    const out = tr(v);
    if (out !== v) { last.set(n, out); n.nodeValue = out; }
  }
  function attrs(el) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (!v) continue;
      const out = tr(v);
      if (out !== v) el.setAttribute(a, out);
    }
    if (el.tagName === 'INPUT' && (el.type === 'button' || el.type === 'submit') && el.value) { const o = tr(el.value); if (o !== el.value) el.value = o; }
  }
  function tree(root) {
    if (!pack || !root) return;
    if (root.nodeType === 3) { if (!skipped(root.parentElement)) textNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1 && root.tagName === 'TEXTAREA') { if (!skipped(root.parentElement)) attrs(root); return; }
    if (root.nodeType === 1 && skipped(root)) {
      // a skipped container can still hold allowed parts (.arc-empty inside the arc42 document)
      root.querySelectorAll && root.querySelectorAll(ALLOW).forEach(tree);
      return;
    }
    if (root.nodeType === 1) attrs(root);
    const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (n.nodeType === 1) {
          if (n.tagName === 'TEXTAREA') { if (!skipped(n.parentElement)) attrs(n); return NodeFilter.FILTER_REJECT; }
          if (n.matches(SKIP) && !n.matches(ALLOW)) {
            return n.querySelector(ALLOW) ? NodeFilter.FILTER_SKIP : NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_ACCEPT;
        }
        return skipped(n.parentElement) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
      }
    });
    let n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) textNode(n); else attrs(n); }
  }
  function start() {
    if (!pack) return;
    document.documentElement.lang = lang;
    tree(document.body);
    const mo = new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(tree);
        else if (m.type === 'characterData') { if (!skipped(m.target.parentElement)) textNode(m.target); }
        else if (m.type === 'attributes' && !skipped(m.target.tagName === 'TEXTAREA' ? m.target.parentElement : m.target)) attrs(m.target);
      }
    });
    mo.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    // native dialogs get the same dictionary
    ['alert', 'confirm', 'prompt'].forEach(fn => {
      const orig = window[fn];
      if (typeof orig === 'function') window[fn] = function (msg, ...rest) { return orig.call(window, tr(msg), ...rest); };
    });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start, { once: true });

  window.SB.i18n = { lang, t, tr, tree, active: !!pack, LANGS: ['en', 'de'] };
})();
