// Robust reading of JSON answers from language models.
// Models often wrap JSON in prose or code fences, put raw line breaks into strings, leave trailing
// commas, or stop in the middle of the object when the token budget runs out. This module:
//   1. extracts the first JSON object from the text (string-aware, not first "{" to last "}"),
//   2. parses it strictly, then with a cleaning pass (control characters, comments, trailing commas, Python literals),
//   3. completes a cut-off object: a cut string value is closed, an incomplete key or item is dropped,
//      open lists and objects are closed,
//   4. unwraps answers that were encoded twice or nested in the "reply" field,
//   5. ask(): calls the model, checks the expected keys and, if the answer is still unreadable, asks the model once
//      to repair its own output. The user never sees raw JSON: humanize() turns any leftover into readable text.
(function (root) {
  'use strict';

  const OPEN = { '{': '}', '[': ']' };
  const WS = /\s/;
  const LIT_END = /[\s,\]}:]/;

  // ------------------------------------------------------------------ extracting the candidate
  function stripFences(text) {
    let t = String(text == null ? '' : text).replace(/^\uFEFF/, '');
    // ```json ... ``` (take the first fenced block that contains a brace)
    const fence = /```[a-zA-Z0-9_-]*\s*\n?([\s\S]*?)(```|$)/g;
    let m;
    while ((m = fence.exec(t))) { if (/[{[]/.test(m[1])) return m[1]; if (!m[0]) break; }
    return t;
  }
  // index of the first "{" (or "[" if allowArray) that starts a JSON value outside prose quotes
  function firstOpen(t, allowArray) {
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (c === '{') return i;
      if (allowArray && c === '[') {
        // "[" followed by JSON-ish content, not "[assumption]" in prose
        const rest = t.slice(i + 1).trimStart();
        if (/^[{["\d\-tfn\]]/.test(rest)) return i;
      }
    }
    return -1;
  }

  // ------------------------------------------------------------------ scanner
  // Walks a JSON text from `start`. Returns { end } when the top-level value closes, or the information needed to
  // complete a cut-off text: the last safe cut position with the containers open at that point.
  function scan(t, start) {
    const stack = [];            // frames: { c: '{'|'[', expect: 'key'|'colon'|'value'|'next' }
    let safe = start, safeStack = [];
    const mark = pos => { safe = pos; safeStack = stack.map(f => f.c); };
    const valueDone = pos => { const top = stack[stack.length - 1]; if (top) top.expect = 'next'; mark(pos); };
    let i = start;
    while (i < t.length) {
      const c = t[i];
      if (WS.test(c)) { i++; continue; }
      const top = stack[stack.length - 1];
      if (c === '"') {
        const isKey = !!top && top.c === '{' && top.expect === 'key';
        let j = i + 1, esc = false, closed = false;
        for (; j < t.length; j++) {
          const d = t[j];
          if (esc) { esc = false; continue; }
          if (d === '\\') { esc = true; continue; }
          if (d === '"') { closed = true; break; }
        }
        if (!closed) return { end: -1, cut: { inString: true, isKey, strStart: i, stack: stack.map(f => f.c), safe, safeStack } };
        i = j + 1;
        if (isKey) top.expect = 'colon'; else valueDone(i);
        if (!stack.length) return { end: i };
        continue;
      }
      if (c === '{' || c === '[') { stack.push({ c, expect: c === '{' ? 'key' : 'value' }); i++; mark(i); continue; }
      if (c === '}' || c === ']') {
        if (!stack.length) return { end: i };
        stack.pop(); i++;
        if (!stack.length) return { end: i };
        valueDone(i); continue;
      }
      if (c === ':') { if (top) top.expect = 'value'; i++; continue; }
      if (c === ',') { if (top) top.expect = top.c === '{' ? 'key' : 'value'; i++; continue; }
      // literal: number, true, false, null (or garbage)
      let j = i; while (j < t.length && !LIT_END.test(t[j])) j++;
      if (j >= t.length) return { end: -1, cut: { inString: false, stack: stack.map(f => f.c), safe, safeStack } };
      i = j;
      if (!stack.length) return { end: i };
      valueDone(i);
    }
    return { end: -1, cut: { inString: false, stack: stack.map(f => f.c), safe, safeStack } };
  }
  const closers = st => st.slice().reverse().map(c => OPEN[c]).join('');

  // complete a cut-off JSON text; returns null when nothing useful is left
  function complete(t, start, cut) {
    if (cut.inString && !cut.isKey) {
      // keep the readable part of a cut string value and mark it as cut
      let body = t.slice(start, t.length).replace(/\\u[0-9a-fA-F]{0,3}$/, '').replace(/\\$/, '');
      return body + ' …"' + closers(cut.stack);
    }
    if (cut.safe <= start) return null;
    return t.slice(start, cut.safe) + closers(cut.safeStack);
  }

  // ------------------------------------------------------------------ cleaning pass
  // Outside strings: drop comments, trailing commas and Python literals. Inside strings: escape raw control characters.
  function clean(t) {
    let out = '', i = 0, inStr = false, esc = false, smart = false;
    while (i < t.length) {
      const c = t[i];
      if (inStr) {
        if (esc) { out += c; esc = false; i++; continue; }
        if (c === '\\') { out += c; esc = true; i++; continue; }
        if (c === '"' && !smart) { out += c; inStr = false; i++; continue; }
        if (smart && c === '"') { out += '\\"'; i++; continue; }
        if (smart && c === '\u201d') { out += '"'; inStr = false; smart = false; i++; continue; }
        const code = c.charCodeAt(0);
        if (code < 0x20) { out += c === '\n' ? '\\n' : c === '\r' ? '\\r' : c === '\t' ? '\\t' : '\\u' + code.toString(16).padStart(4, '0'); i++; continue; }
        out += c; i++; continue;
      }
      if (c === '"') { inStr = true; out += c; i++; continue; }
      if (c === '/' && t[i + 1] === '/') { while (i < t.length && t[i] !== '\n') i++; continue; }
      if (c === '/' && t[i + 1] === '*') { const e = t.indexOf('*/', i + 2); i = e < 0 ? t.length : e + 2; continue; }
      if (c === ',') {
        let j = i + 1; while (j < t.length && WS.test(t[j])) j++;
        if (t[j] === '}' || t[j] === ']') { i++; continue; }
      }
      const word = /^(True|False|None|NaN|undefined)\b/.exec(t.slice(i, i + 9));
      if (word && !/[\w$]/.test(out.slice(-1))) { out += { True: 'true', False: 'false', None: 'null', NaN: 'null', undefined: 'null' }[word[1]]; i += word[1].length; continue; }
      // typographic quotes used as JSON delimiters
      if (c === '\u201c') { out += '"'; inStr = true; smart = true; i++; continue; }
      out += c; i++;
    }
    return out;
  }

  // ------------------------------------------------------------------ unwrapping
  const looksJson = s => typeof s === 'string' && /^\s*(```|\{|\[\s*\{)/.test(s);
  function unwrap(v, depth) {
    depth = depth || 0;
    if (depth > 3) return v;
    // the whole answer was encoded as a JSON string
    if (typeof v === 'string' && looksJson(v)) { const r = parseText(v, { depth: depth + 1 }); if (r.ok) return r.value; }
    // {"reply": "{\"reply\": ...}"}: the model nested its own answer
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      for (const k of ['reply', 'answer', 'message', 'text']) {
        const s = v[k];
        if (typeof s === 'string' && looksJson(s) && /"(reply|answer|message|draft)"\s*:/.test(s)) {
          const r = parseText(s, { depth: depth + 1 });
          if (r.ok && r.value && typeof r.value === 'object' && !Array.isArray(r.value)) { const o = Object.assign({}, v); delete o[k]; return Object.assign(o, r.value); }
        }
      }
    }
    return v;
  }

  // ------------------------------------------------------------------ parsing
  // parseText(text) → { ok, value, repaired, truncated, error }
  function parseText(text, opts) {
    opts = opts || {};
    const src = stripFences(text);
    // the whole answer encoded as one JSON string: "{\"reply\": ...}"
    const trimmed = src.trim();
    if (trimmed[0] === '"' && (opts.depth || 0) < 3) {
      try { const inner = JSON.parse(trimmed); if (typeof inner === 'string') return parseText(inner, Object.assign({}, opts, { depth: (opts.depth || 0) + 1 })); } catch (e) { /* not a JSON string */ }
    }
    const start = firstOpen(src, opts.allowArray !== false);
    if (start < 0) return { ok: false, error: 'no JSON object in the answer', prose: String(text || '').trim() };
    const attempt = (t, repaired, truncated) => {
      try { return { ok: true, value: unwrap(JSON.parse(t), opts.depth), repaired, truncated }; } catch (e) { return { ok: false, error: e.message }; }
    };
    // 1. strict, on the exact value
    const s1 = scan(src, start);
    if (s1.end > 0) { const r = attempt(src.slice(start, s1.end), false, false); if (r.ok) return r; }
    // 2. cleaned
    const cleaned = clean(src.slice(start));
    const s2 = scan(cleaned, 0);
    if (s2.end > 0) { const r = attempt(cleaned.slice(0, s2.end), true, false); if (r.ok) return r; return { ok: false, error: r.error }; }
    // 3. cut off: complete it
    const fixed = complete(cleaned, 0, s2.cut);
    if (fixed) { const r = attempt(clean(fixed), true, true); if (r.ok) return r; }
    return { ok: false, error: 'the answer was cut off and could not be completed', truncated: true };
  }

  // keys that must be present for the answer to count as readable
  function hasKeys(v, keys) {
    if (!keys || !keys.length) return v != null;
    return !!v && typeof v === 'object' && keys.every(k => k in v);
  }

  // ------------------------------------------------------------------ text for the user
  // Never show raw JSON: pick the human-readable field, or say that the answer was not readable.
  const TEXT_KEYS = ['reply', 'answer', 'message', 'text', 'content', 'summary', 'flow', 'reason'];
  function humanize(text) {
    const s = String(text == null ? '' : text);
    if (!looksJson(s) && !/^\s*[^{[]*\{\s*"/.test(s.slice(0, 400))) return s;
    const r = parseText(s);
    if (r.ok && r.value && typeof r.value === 'object') {
      for (const k of TEXT_KEYS) if (typeof r.value[k] === 'string' && r.value[k].trim()) return r.value[k];
    }
    // prose before the JSON is still readable
    const at = s.indexOf('{');
    const before = at > 0 ? s.slice(0, at).replace(/```[a-z]*\s*$/i, '').trim() : '';
    if (before.length > 20) return before;
    return null;
  }

  // ------------------------------------------------------------------ model call with iterations
  const REPAIR_SYSTEM = keys => `You repair malformed JSON. The user message holds the output of another assistant that should have been ONE JSON object${keys && keys.length ? ' with the top-level keys ' + keys.map(k => `"${k}"`).join(', ') : ''}.
Return ONLY that JSON object: valid JSON (RFC 8259), no markdown, no code fences, no explanation.
Keep the content and the language exactly as they are. Escape line breaks and quotes inside strings.
If the output was cut off, close open strings, lists and objects and drop incomplete items. Do not invent new content.
If the output is prose without JSON, put the prose into the field "${(keys && keys[0]) || 'reply'}".`;

  class ModelAnswerError extends Error {
    constructor(message, raw) { super(message); this.name = 'ModelAnswerError'; this.raw = raw; }
  }

  // ask({ system, messages | user, maxTokens, expect: ['reply'], repair: true, host })
  // → { value, raw, repaired, truncated, iterations }
  async function ask(o) {
    const host = o.host || (root.SB && root.SB.host) || root.host;
    if (!host) throw new Error('No AI host');
    const keys = o.expect || [];
    const call = (system, messages, max, extra) => (host.llmChat ? host.llmChat(system, messages, max, extra) : host.llm(system, messages.map(m => m.content).join('\n\n'), max));
    const messages = o.messages || [{ role: 'user', content: String(o.user || '') }];
    const max = o.maxTokens || 4000;
    // images (whiteboards from the project folder) go with the first call only
    const raw = await call(o.system, messages, max, o.images && o.images.length ? { images: o.images } : undefined);
    const r = parseText(raw, o);
    if (r.ok && hasKeys(r.value, keys) && !r.truncated) return { value: r.value, raw, repaired: r.repaired, truncated: false, iterations: 1 };
    // second iteration: the model repairs its own output (only when it is not readable as it is)
    if (o.repair !== false && String(raw || '').trim()) {
      try {
        const fixedRaw = await call(REPAIR_SYSTEM(keys), [{ role: 'user', content: String(raw).slice(0, 60000) }], Math.max(4000, Math.round(max * 1.5)));
        const r2 = parseText(fixedRaw, o);
        if (r2.ok && hasKeys(r2.value, keys)) return { value: r2.value, raw, repaired: true, truncated: !!r.truncated, iterations: 2 };
      } catch (e) { /* keep the local result below */ }
    }
    if (r.ok && r.value && typeof r.value === 'object' && (!keys.length || keys.some(k => k in r.value))) return { value: r.value, raw, repaired: true, truncated: !!r.truncated, iterations: 2 };
    // prose answer without JSON: usable for chat-like keys
    const prose = humanize(raw);
    if (prose && keys[0] && o.proseKey !== false && !looksJson(prose)) return { value: { [o.proseKey || keys[0]]: prose }, raw, repaired: true, truncated: false, iterations: 2, prose: true };
    throw new ModelAnswerError('The AI answer could not be read, even after an automatic repair. Please try again.', raw);
  }

  const api = { parse: parseText, ask, humanize, clean, scan, complete, stripFences, hasKeys, looksJson, ModelAnswerError, REPAIR_SYSTEM };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.SB = root.SB || {};
  root.SB.llmjson = api;
})(typeof window !== 'undefined' ? window : globalThis);
