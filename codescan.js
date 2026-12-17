// Code scan for the C4 code level: reads a repository (local folder or a shallow git clone) and lists
// its modules, classes, functions, interfaces and imports for Python and JavaScript / TypeScript.
// A structural line scanner (no full parser): enough for the architecture view, fast, no dependencies.
'use strict';
const fs = require('fs'), path = require('path');

const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.venv', 'venv', 'env', '.env', 'site-packages', 'dist', 'build', 'out', '.next', '.nuxt', 'coverage', '.tox', '.mypy_cache', '.pytest_cache', '.idea', '.vscode', 'vendor', 'target', 'bin', 'obj', '.terraform']);
const EXT = { '.py': 'python', '.js': 'js', '.mjs': 'js', '.cjs': 'js', '.jsx': 'js', '.ts': 'ts', '.tsx': 'ts' };
const MAX_FILES = 3000, MAX_BYTES = 600 * 1024;

function walk(root, sub, langs) {
  const out = []; let truncated = false;
  const start = path.join(root, sub || '');
  (function rec(dir) {
    if (out.length >= MAX_FILES) { truncated = true; return; }
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of ents) {
      if (e.name.startsWith('.') && e.name !== '.') { if (e.isDirectory()) continue; }
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) rec(p); continue; }
      if (!e.isFile()) continue;
      const ext = path.extname(e.name).toLowerCase(), lang = EXT[ext];
      if (!lang || !langs.includes(lang === 'ts' ? 'js' : lang)) continue;
      if (/\.d\.ts$|\.min\.js$/.test(e.name)) continue;
      let st; try { st = fs.statSync(p); } catch { continue; }
      if (st.size > MAX_BYTES) continue;
      out.push({ abs: p, path: path.relative(root, p).split(path.sep).join('/'), lang });
      if (out.length >= MAX_FILES) { truncated = true; return; }
    }
  })(start);
  return { files: out, truncated };
}

const firstSentence = s => String(s || '').replace(/\s+/g, ' ').trim().split(/(?<=\.)\s/)[0].slice(0, 160);
const isTestPath = (p, lang) => lang === 'python' ? /(^|\/)(test_[^/]*|[^/]*_test)\.py$|(^|\/)tests?\//.test(p) : /\.(test|spec)\.[jt]sx?$|(^|\/)__tests__\//.test(p);

// ---------------------------------------------------------------- Python
function scanPython(text) {
  const lines = text.split(/\r?\n/);
  const r = { classes: [], functions: [], imports: [], doc: '' };
  let inStr = null;   // inside a triple-quoted string: the quote
  const docAfter = i => { for (let j = i + 1; j < Math.min(lines.length, i + 4); j++) { const m = /^\s*[rubRUB]*("""|''')(.*)/.exec(lines[j]); if (m) { let t = m[2]; if (!t.includes(m[1])) { for (let k = j + 1; k < Math.min(lines.length, j + 8) && !lines[k].includes(m[1]); k++) t += ' ' + lines[k].trim(); } return firstSentence(t.split(m[1])[0]); } if (lines[j].trim()) return ''; } return ''; };
  // module docstring
  for (let i = 0; i < Math.min(lines.length, 30); i++) { const l = lines[i].trim(); if (!l || l.startsWith('#')) continue; const m = /^[rubRUB]*("""|''')(.*)/.exec(l); if (m) r.doc = docAfter(i - 1); break; }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (inStr) { if (line.includes(inStr)) inStr = null; continue; }
    const tq = /("""|''')/.exec(line);
    if (tq && (line.split(tq[1]).length - 1) % 2 === 1 && !/^\s*(def|class)\s/.test(line)) { inStr = tq[1]; continue; }
    let m;
    if ((m = /^class\s+([A-Za-z_]\w*)\s*(\(([^)]*)\))?\s*:/.exec(line))) {
      r.classes.push({ name: m[1], line: i + 1, bases: (m[3] || '').split(',').map(s => s.trim().split('[')[0]).filter(s => s && !/=/.test(s)), doc: docAfter(i) });
    } else if ((m = /^(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(/.exec(line))) {
      r.functions.push({ name: m[1], line: i + 1, doc: docAfter(i) });
    } else if ((m = /^\s*from\s+(\.*)([\w.]*)\s+import\s+(.+)/.exec(line))) {
      r.imports.push({ rel: m[1].length, mod: m[2], names: m[3].replace(/[()\\]/g, '').split(',').map(s => s.trim().split(/\s+as\s+/)[0]).filter(Boolean) });
    } else if ((m = /^\s*import\s+([\w., ]+)/.exec(line))) {
      m[1].split(',').map(s => s.trim().split(/\s+as\s+/)[0]).filter(Boolean).forEach(mod => r.imports.push({ rel: 0, mod, names: [] }));
    }
  }
  return r;
}

// ---------------------------------------------------------------- JavaScript / TypeScript
function scanJs(text) {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  const lines = src.split(/\r?\n/);
  const r = { classes: [], functions: [], interfaces: [], imports: [], doc: '' };
  const jsdoc = i => { const raw = text.split(/\r?\n/); for (let j = i - 1; j >= Math.max(0, i - 12); j--) { const l = raw[j].trim(); if (!l) continue; if (l.endsWith('*/')) { let t = ''; for (let k = j; k >= Math.max(0, j - 12); k--) { t = raw[k].replace(/^\s*\/?\*+\/?/, '').replace(/\*\/\s*$/, '') + ' ' + t; if (/^\s*\/\*\*/.test(raw[k])) break; } return firstSentence(t.replace(/@\w+.*$/, '')); } return ''; } return ''; };
  // browser scripts and UMD modules wrap everything in one function: (function () { … })() or (() => { … })();
  // their declarations one level deep count as top level
  let inner = null;
  const first = lines.findIndex(l => l.trim() && !/^\s*['"]use strict['"]/.test(l));
  if (first >= 0 && /^[;!]?\s*\(?\s*(?:async\s*)?(?:function\b[^(]*\([^)]*\)|\([^)]*\)\s*=>|[\w$]+\s*=>)\s*\{\s*$/.test(lines[first].replace(/^\(\s*function\s*\(\s*(?:root|global|g|w|window)?[^)]*\)\s*\{/, '(function () {'))) {
    const next = lines.slice(first + 1).find(l => l.trim() && !/^\s*['"]use strict['"]/.test(l));
    if (next) { const ind = /^(\s+)/.exec(next); if (ind) inner = ind[1]; }
  }
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i], m;
    if (inner && line.startsWith(inner) && !/^\s/.test(line.slice(inner.length))) line = line.slice(inner.length);
    if ((m = /^(?:export\s+)?(?:default\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][\w$]*)(?:\s+extends\s+([\w$.]+))?(?:\s+implements\s+([\w$.,\s]+))?/.exec(line))) r.classes.push({ name: m[1], line: i + 1, bases: [m[2], ...(m[3] || '').split(',')].map(s => (s || '').trim()).filter(Boolean), doc: jsdoc(i) });
    else if ((m = /^(?:export\s+)?interface\s+([A-Za-z_$][\w$]*)/.exec(line))) r.interfaces.push({ name: m[1], line: i + 1, doc: jsdoc(i) });
    else if ((m = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*[(<]/.exec(line))) r.functions.push({ name: m[1], line: i + 1, doc: jsdoc(i) });
    else if ((m = /^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:function\b|\([^)]*\)\s*(?::[^=]+)?=>|[A-Za-z_$][\w$]*\s*=>)/.exec(line))) r.functions.push({ name: m[1], line: i + 1, doc: jsdoc(i) });
    const re = /(?:import\s+(?:[\w$*{}\s,]+\s+from\s+)?|export\s+[\w$*{}\s,]+\s+from\s+|require\(\s*|import\(\s*)['"]([^'"]+)['"]/g;
    let im; while ((im = re.exec(line))) r.imports.push({ spec: im[1] });
  }
  return r;
}

// ---------------------------------------------------------------- resolve imports to files of the repository
function resolveImports(files) {
  const byPath = new Map(files.map(f => [f.path, f]));
  const pyIndex = new Map();
  files.filter(f => f.lang === 'python').forEach(f => {
    const mod = f.path.replace(/\.py$/, '').replace(/\/__init__$/, '').split('/');
    // every suffix of the dotted path can be how the code imports it (src layouts, packages below the repo root)
    for (let i = 0; i < mod.length; i++) { const k = mod.slice(i).join('.'); if (!pyIndex.has(k)) pyIndex.set(k, f.path); }
  });
  const jsTry = (base) => ['', '.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '/index.ts', '/index.tsx', '/index.js', '/index.mjs'].map(e => base + e).find(p => byPath.has(p));
  files.forEach(f => {
    const deps = new Set();
    if (f.lang === 'python') {
      const pkg = f.path.split('/').slice(0, -1);
      (f.scan.imports || []).forEach(im => {
        let cands = [];
        if (im.rel) { const base = pkg.slice(0, pkg.length - (im.rel - 1)); const b = base.concat(im.mod ? im.mod.split('.') : []); cands = [b.join('.')].concat(im.names.map(n => b.concat([n]).join('.'))); const full = cands.map(c => files.find(x => x.path === c.split('.').join('/') + '.py' || x.path === c.split('.').join('/') + '/__init__.py')).find(Boolean); if (full) deps.add(full.path); return; }
        cands = im.names.map(n => im.mod + '.' + n).concat([im.mod]);
        const hit = cands.map(c => pyIndex.get(c)).find(Boolean);
        if (hit) deps.add(hit);
      });
    } else {
      (f.scan.imports || []).forEach(im => {
        let spec = im.spec, p;
        // the usual alias for the source folder ("@/components/x", "~/lib/y")
        if (/^[@~]\//.test(spec)) { const i = f.path.lastIndexOf('src/'); if (i < 0) return; p = path.posix.normalize(f.path.slice(0, i + 4) + spec.slice(2)); }
        else if (spec.startsWith('.')) p = path.posix.normalize(path.posix.join(path.posix.dirname(f.path), spec));
        else return;   // packages from npm are not part of the repository
        const hit = jsTry(p); if (hit) deps.add(hit);
      });
    }
    deps.delete(f.path);
    f.deps = [...deps];
  });
}

// webBase + branch -> link to a file and line (GitHub, GitLab; others get the path)
function webLink(webBase, branch, p, line) {
  if (!webBase) return p;
  const b = webBase.replace(/\/+$/, ''), br = encodeURIComponent(branch || 'main').replace(/%2F/g, '/');
  if (/gitlab/i.test(b)) return `${b}/-/blob/${br}/${p}${line ? '#L' + line : ''}`;
  return `${b}/blob/${br}/${p}${line ? '#L' + line : ''}`;
}
// git remote -> https web address
function webBaseOf(remote) {
  const r = String(remote || '').trim();
  let m = /^git@([\w.-]+):(.+?)(\.git)?$/.exec(r); if (m) return `https://${m[1]}/${m[2]}`;
  m = /^https:\/\/(?:[^@/]+@)?([\w.-]+(?::\d+)?)\/(.+?)(\.git)?\/?$/.exec(r); if (m) return `https://${m[1]}/${m[2]}`;
  return '';
}

function scan(root, opts) {
  opts = opts || {};
  const langs = (opts.langs && opts.langs.length ? opts.langs : ['python', 'js']);
  const sub = String(opts.subdir || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  if (sub && (sub.split('/').includes('..') || path.isAbsolute(sub))) throw new Error('The subfolder must be a path inside the repository.');
  const w = walk(root, sub, langs);
  const files = w.files.map(f => {
    let text = ''; try { text = fs.readFileSync(f.abs, 'utf8'); } catch { /* unreadable */ }
    const s = f.lang === 'python' ? scanPython(text) : scanJs(text);
    return { path: f.path, lang: f.lang, test: isTestPath(f.path, f.lang), scan: s };
  });
  resolveImports(files);
  return {
    files: files.map(f => ({ path: f.path, lang: f.lang, test: f.test, doc: f.scan.doc || '', classes: f.scan.classes, functions: f.scan.functions, interfaces: f.scan.interfaces || [], deps: f.deps })),
    truncated: w.truncated,
    counts: { files: files.length, classes: files.reduce((a, f) => a + f.scan.classes.length, 0), functions: files.reduce((a, f) => a + f.scan.functions.length, 0), imports: files.reduce((a, f) => a + f.deps.length, 0) }
  };
}

module.exports = { scan, scanPython, scanJs, resolveImports, webLink, webBaseOf, SKIP_DIRS };
