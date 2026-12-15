// BreachLab - text extraction for the project folder (main process).
// Turns the files a user puts into a project folder into plain text for the AI agents:
// text and code, e-mails (.eml, Outlook .msg), Word, PowerPoint, Excel, PDF and whiteboards.
// Untrusted input: no scripts run, zip entries and PDFs are size-capped, XML is read with regular expressions
// (no XML parser, so no external entities), pdf.js runs with eval switched off.
'use strict';
const fs = require('fs');
const path = require('path');

const MAX_TEXT = 300000;            // characters kept per file
const MAX_ZIP_ENTRY = 40 * 1024 * 1024;
const MAX_ZIP_TOTAL = 120 * 1024 * 1024;
const MAX_FILE = 80 * 1024 * 1024;  // larger files are listed but not read

const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.jsonc', '.yaml', '.yml', '.xml', '.ini', '.cfg', '.conf', '.toml', '.log',
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.ps1', '.psm1', '.sh', '.bash', '.bat', '.cmd', '.sql', '.cs', '.java', '.kt', '.go', '.rs', '.c', '.h', '.cpp', '.hpp',
  '.rb', '.php', '.bicep', '.tf', '.tfvars', '.hcl', '.dockerfile', '.env.example', '.properties', '.gradle', '.vb', '.r', '.scala', '.swift', '.lua', '.pl', '.mm',
  '.puml', '.plantuml', '.mermaid', '.mmd', '.adoc', '.rst', '.tex', '.css', '.scss', '.less', '.svg', '.gitignore', '.editorconfig', '.http', '.graphql', '.proto']);
const HTML_EXT = new Set(['.html', '.htm']);
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp']);
const KIND = ext => {
  if (ext === '.board' || ext === '.board.json') return 'whiteboard';
  if (TEXT_EXT.has(ext) || HTML_EXT.has(ext)) return 'text';
  if (ext === '.eml') return 'email';
  if (ext === '.msg') return 'outlook';
  if (ext === '.docx' || ext === '.docm') return 'word';
  if (ext === '.pptx' || ext === '.pptm') return 'powerpoint';
  if (ext === '.xlsx' || ext === '.xlsm') return 'excel';
  if (ext === '.pdf') return 'pdf';
  if (IMAGE_EXT.has(ext)) return 'image';
  return 'other';
};
// ".board.json" counts as one extension
function extOf(file) {
  const b = path.basename(file).toLowerCase();
  if (b.endsWith('.board.json')) return '.board.json';
  if (b === 'dockerfile') return '.dockerfile';
  if (b.startsWith('.') && !b.slice(1).includes('.')) return b;   // .gitignore, .editorconfig
  return path.extname(b);
}
const kindOf = file => KIND(extOf(file));

// ------------------------------------------------------------------ helpers
const cut = s => (s.length > MAX_TEXT ? s.slice(0, MAX_TEXT) + '\n[… text cut]' : s);
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decodeEntities = s => String(s).replace(/&(#x?[0-9a-fA-F]+|[a-z]+);/g, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return ENT[e] != null ? ENT[e] : m;
});
function htmlToText(html) {
  return decodeEntities(String(html)
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr|h[1-6]|table|section|article)>/gi, '\n').replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[ \t\f\v]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}
// text files: UTF-8 (with or without BOM), UTF-16 LE/BE with BOM, otherwise Windows-1252
function decodeText(buf) {
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) return { text: buf.slice(2).toString('utf16le'), encoding: 'utf16le' };
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) { const b = Buffer.from(buf.slice(2)); b.swap16(); return { text: b.toString('utf16le'), encoding: 'utf16be' }; }
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return { text: buf.slice(3).toString('utf8'), encoding: 'utf8bom' };
  const s = buf.toString('utf8');
  if (!s.includes('�')) return { text: s, encoding: 'utf8' };
  return { text: latin1ToText(buf), encoding: 'windows1252' };
}
const CP1252 = { 0x80: '€', 0x82: '‚', 0x83: 'ƒ', 0x84: '„', 0x85: '…', 0x86: '†', 0x87: '‡', 0x88: 'ˆ', 0x89: '‰', 0x8a: 'Š', 0x8b: '‹', 0x8c: 'Œ', 0x8e: 'Ž', 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x98: '˜', 0x99: '™', 0x9a: 'š', 0x9b: '›', 0x9c: 'œ', 0x9e: 'ž', 0x9f: 'Ÿ' };
function latin1ToText(buf) { let s = ''; for (const b of buf) s += CP1252[b] || String.fromCharCode(b); return s; }
function encodeText(text, encoding) {
  if (encoding === 'utf16le') return Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  if (encoding === 'utf16be') { const b = Buffer.from(text, 'utf16le'); b.swap16(); return Buffer.concat([Buffer.from([0xfe, 0xff]), b]); }
  if (encoding === 'utf8bom') return Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]);
  if (encoding === 'windows1252') {
    const rev = {}; Object.entries(CP1252).forEach(([k, v]) => { rev[v] = Number(k); });
    return Buffer.from(Array.from(text, ch => { const c = ch.codePointAt(0); return c < 256 && !(c >= 0x80 && c < 0xa0) ? c : (rev[ch] != null ? rev[ch] : 0x3f); }));
  }
  return Buffer.from(text, 'utf8');
}
// a file without NUL bytes in its first 8 KB counts as text
function looksText(buf) { const n = Math.min(buf.length, 8192); for (let i = 0; i < n; i++) if (buf[i] === 0) return false; return true; }

// ------------------------------------------------------------------ e-mail (.eml, RFC 5322 / MIME)
function decodeWords(s) {
  // =?charset?Q|B?text?=
  return String(s || '').replace(/=\?([^?]+)\?([QqBb])\?([^?]*)\?=(\s+(?==\?))?/g, (m, cs, enc, txt) => {
    try {
      const buf = enc.toUpperCase() === 'B' ? Buffer.from(txt, 'base64') : Buffer.from(txt.replace(/_/g, ' ').replace(/=([0-9A-Fa-f]{2})/g, (a, h) => String.fromCharCode(parseInt(h, 16))), 'latin1');
      return charsetDecode(buf, cs);
    } catch (e) { return txt; }
  });
}
function charsetDecode(buf, cs) {
  cs = String(cs || 'utf-8').toLowerCase();
  if (/utf-?8/.test(cs) || cs === 'us-ascii') return buf.toString('utf8');
  if (/utf-?16/.test(cs)) return buf.toString('utf16le');
  return latin1ToText(buf);   // iso-8859-1, windows-1252 and similar
}
function parseHeaders(block) {
  const h = {};
  block.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/).forEach(line => {
    const i = line.indexOf(':'); if (i < 1) return;
    const k = line.slice(0, i).trim().toLowerCase(), v = line.slice(i + 1).trim();
    if (!(k in h)) h[k] = v;
  });
  return h;
}
const param = (v, name) => { const m = new RegExp(name + '\\s*=\\s*"?([^";]+)"?', 'i').exec(v || ''); return m ? m[1] : ''; };
function decodeBody(body, h) {
  const te = String(h['content-transfer-encoding'] || '').toLowerCase();
  const cs = param(h['content-type'], 'charset') || 'utf-8';
  let buf;
  if (te === 'base64') buf = Buffer.from(body.replace(/\s+/g, ''), 'base64');
  else if (te === 'quoted-printable') buf = Buffer.from(body.replace(/=\r?\n/g, '').replace(/=([0-9A-Fa-f]{2})/g, (a, x) => String.fromCharCode(parseInt(x, 16))), 'latin1');
  else buf = Buffer.from(body, 'latin1');
  return charsetDecode(buf, cs);
}
// returns { text, html, attachments[] }
function walkMime(raw, depth, out) {
  const sep = /\r?\n\r?\n/.exec(raw);
  const head = sep ? raw.slice(0, sep.index) : raw, body = sep ? raw.slice(sep.index + sep[0].length) : '';
  const h = parseHeaders(head);
  const ct = String(h['content-type'] || 'text/plain').toLowerCase();
  const disp = String(h['content-disposition'] || '').toLowerCase();
  if (ct.startsWith('multipart/') && depth < 6) {
    const b = param(h['content-type'], 'boundary');
    if (b) body.split('--' + b).slice(1).forEach(part => { if (!part.startsWith('--')) walkMime(part.replace(/^\r?\n/, ''), depth + 1, out); });
    return h;
  }
  const name = decodeWords(param(h['content-disposition'], 'filename') || param(h['content-type'], 'name'));
  if (disp.startsWith('attachment') || (name && !ct.startsWith('text/'))) { out.attachments.push(name || ct); return h; }
  if (ct.startsWith('text/plain') && !out.text) out.text = decodeBody(body, h);
  else if (ct.startsWith('text/html') && !out.html) out.html = decodeBody(body, h);
  else if (ct.startsWith('message/rfc822') && depth < 6) { const inner = { text: '', html: '', attachments: [] }; const ih = walkMime(body, depth + 1, inner); out.forwarded.push(mailText(ih, inner)); }
  return h;
}
function mailText(h, o) {
  const lines = [];
  for (const k of ['from', 'to', 'cc', 'date', 'subject']) if (h[k]) lines.push(`${k[0].toUpperCase() + k.slice(1)}: ${decodeWords(h[k])}`);
  if (o.attachments && o.attachments.length) lines.push('Attachments: ' + o.attachments.join(', '));
  lines.push('', (o.text || htmlToText(o.html || '')).trim());
  (o.forwarded || []).forEach(f => lines.push('', '--- attached message ---', f));
  return lines.join('\n');
}
function readEml(buf) {
  const raw = buf.toString('latin1');
  const out = { text: '', html: '', attachments: [], forwarded: [] };
  const h = walkMime(raw, 0, out);
  return mailText(h, out);
}

// ------------------------------------------------------------------ Outlook .msg
function readMsg(buf) {
  const MsgReader = require('@kenjiuno/msgreader').default;
  const r = new MsgReader(buf);
  const d = r.getFileData() || {};
  if (d.error) throw new Error(d.error);
  const lines = [];
  if (d.senderName || d.senderEmail) lines.push(`From: ${d.senderName || ''}${d.senderEmail ? ' <' + d.senderEmail + '>' : ''}`.trim());
  const rec = (d.recipients || []).map(x => `${x.name || ''}${x.email ? ' <' + x.email + '>' : ''}`.trim()).filter(Boolean);
  if (rec.length) lines.push('To: ' + rec.join(', '));
  if (d.messageDeliveryTime || d.clientSubmitTime) lines.push('Date: ' + (d.messageDeliveryTime || d.clientSubmitTime));
  if (d.subject) lines.push('Subject: ' + d.subject);
  const att = (d.attachments || []).map(a => a.fileName || a.name).filter(Boolean);
  if (att.length) lines.push('Attachments: ' + att.join(', '));
  let body = d.body || '';
  if (!body && d.bodyHtml) body = htmlToText(d.bodyHtml);
  else if (!body && d.html) body = htmlToText(Buffer.from(d.html).toString('utf8'));
  lines.push('', String(body).trim());
  return lines.join('\n');
}

// ------------------------------------------------------------------ Office Open XML (docx, pptx, xlsx)
async function openZip(buf) {
  const JSZip = require('jszip');
  const zip = await JSZip.loadAsync(buf, { checkCRC32: false });
  let total = 0;
  const read = async name => {
    const f = zip.file(name); if (!f) return '';
    const size = f._data && f._data.uncompressedSize;
    if (size > MAX_ZIP_ENTRY || (total += size || 0) > MAX_ZIP_TOTAL) throw new Error('Document too large to read');
    return f.async('string');
  };
  return { zip, read, names: Object.keys(zip.files) };
}
const xmlText = (xml, tag) => { const out = []; const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'g'); let m; while ((m = re.exec(xml))) out.push(decodeEntities(m[1].replace(/<[^>]+>/g, ''))); return out; };
const byNumber = (a, b) => (Number((a.match(/(\d+)\.xml$/) || [])[1]) || 0) - (Number((b.match(/(\d+)\.xml$/) || [])[1]) || 0);

async function readDocx(buf) {
  const { read } = await openZip(buf);
  // tables become one line per row with " | " between the cells
  const xml = (await read('word/document.xml')).replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, tbl => (tbl.match(/<w:tr[\s>][\s\S]*?<\/w:tr>/g) || [])
    .map(tr => (tr.match(/<w:tc[\s>][\s\S]*?<\/w:tc>/g) || []).map(tc => xmlText(tc, 'w:t').join('').replace(/[<>&]/g, ' ').trim()).join(' | '))
    .map(row => `<w:p><w:r><w:t>${row}</w:t></w:r></w:p>`).join(''));
  const paras = [];
  const re = /<w:p[\s>][\s\S]*?<\/w:p>/g; let m;
  while ((m = re.exec(xml))) {
    const p = m[0];
    const style = (/<w:pStyle w:val="([^"]+)"/.exec(p) || [])[1] || '';
    const text = decodeEntities((p.match(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>|<w:tab\/>|<w:br\/>/g) || []).map(t => t === '<w:tab/>' ? '\t' : t === '<w:br/>' ? '\n' : t.replace(/<[^>]+>/g, '')).join(''));
    if (!text.trim()) continue;
    const lvl = /^(Heading|berschrift|Titel|Title)(\d?)/i.exec(style.replace(/^Ü/, ''));
    paras.push(lvl ? '#'.repeat(Math.min(6, Number(lvl[2]) || 1)) + ' ' + text : text);
  }
  return paras.join('\n');
}
async function readPptx(buf) {
  const { read, names } = await openZip(buf);
  const slides = names.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort(byNumber);
  const out = [];
  for (let i = 0; i < slides.length; i++) {
    const xml = await read(slides[i]);
    const paras = (xml.match(/<a:p>[\s\S]*?<\/a:p>/g) || []).map(p => xmlText(p, 'a:t').join('')).filter(t => t.trim());
    const n = slides[i].match(/(\d+)\.xml$/)[1];
    const notes = await read(`ppt/notesSlides/notesSlide${n}.xml`).catch(() => '');
    const nt = notes ? (notes.match(/<a:p>[\s\S]*?<\/a:p>/g) || []).map(p => xmlText(p, 'a:t').join('')).filter(t => t.trim() && !/^\d+$/.test(t.trim())) : [];
    out.push(`## Slide ${i + 1}${paras[0] ? ': ' + paras[0] : ''}\n${paras.slice(1).join('\n')}${nt.length ? '\nNotes: ' + nt.join(' ') : ''}`);
  }
  return out.join('\n\n');
}
async function readXlsx(buf) {
  const { read, names } = await openZip(buf);
  const shared = xmlText(await read('xl/sharedStrings.xml'), 'si');
  const wb = await read('xl/workbook.xml');
  const sheetNames = []; const re = /<sheet\s[^>]*name="([^"]+)"/g; let m; while ((m = re.exec(wb))) sheetNames.push(decodeEntities(m[1]));
  const sheets = names.filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort(byNumber);
  const out = [];
  let cells = 0;
  for (let s = 0; s < sheets.length && cells < 20000; s++) {
    const xml = await read(sheets[s]);
    const rows = [];
    (xml.match(/<row[\s>][\s\S]*?<\/row>/g) || []).forEach(row => {
      const vals = [];
      (row.match(/<c\s[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []).forEach(c => {
        const ref = (/\br="([A-Z]+)\d+"/.exec(c) || [])[1] || '';
        const col = ref ? ref.split('').reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : vals.length;
        const t = (/\bt="([^"]+)"/.exec(c) || [])[1];
        let v = (/<v>([\s\S]*?)<\/v>/.exec(c) || [])[1];
        if (t === 's') v = shared[Number(v)] || '';
        else if (t === 'inlineStr') v = xmlText(c, 't').join('');
        else if (v != null) v = decodeEntities(v);
        while (vals.length < col) vals.push('');
        vals[col] = v == null ? '' : String(v).replace(/\s+/g, ' ');
        cells++;
      });
      if (vals.some(v => v !== '')) rows.push(vals.join('\t'));
    });
    out.push(`## Sheet: ${sheetNames[s] || 'Sheet ' + (s + 1)}\n${rows.join('\n')}`);
  }
  return out.join('\n\n');
}

// ------------------------------------------------------------------ PDF (pdf.js, eval off)
let pdfjs = null;
async function readPdf(buf) {
  if (!pdfjs) {
    // pdf.js looks for a native canvas package that only rendering needs; text extraction works without it
    const warn = console.warn;
    console.warn = (...a) => { if (!/napi-rs\/canvas|polyfill/i.test(String(a[0]))) warn(...a); };
    try { pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); } finally { console.warn = warn; }
  }
  const base = path.dirname(require.resolve('pdfjs-dist/package.json'));
  const task = pdfjs.getDocument({
    data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0,
    cMapUrl: path.join(base, 'cmaps') + path.sep, cMapPacked: true, standardFontDataUrl: path.join(base, 'standard_fonts') + path.sep
  });
  const doc = await task.promise;
  const out = [];
  const pages = Math.min(doc.numPages, 400);
  let len = 0;
  for (let i = 1; i <= pages && len < MAX_TEXT; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    let line = '', lastY = null; const lines = [];
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      const y = it.transform ? Math.round(it.transform[5]) : null;
      if (lastY != null && y != null && Math.abs(y - lastY) > 2) { lines.push(line); line = ''; }
      line += it.str + (it.hasEOL ? '\n' : '');
      lastY = y;
    }
    lines.push(line);
    const t = lines.join('\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    out.push(`## Page ${i}\n${t}`); len += t.length;
    page.cleanup();
  }
  await task.destroy();
  if (doc.numPages > pages) out.push(`[… ${doc.numPages - pages} more pages not read]`);
  const text = out.join('\n\n');
  return text.replace(/## Page \d+\n/g, '').trim() ? text : '[PDF without a text layer (scanned?). The text cannot be read.]';
}

// ------------------------------------------------------------------ whiteboards
// a plain description of the drawing: shapes with labels, their position and the connections between them
function describeBoard(board) {
  const items = Array.isArray(board && board.items) ? board.items : [];
  const shapes = items.filter(i => ['rect', 'ellipse', 'diamond', 'sticky', 'text', 'frame'].includes(i.type));
  const label = i => (String(i.text || '').trim() || `(unlabelled ${i.type === 'rect' ? 'box' : i.type})`).replace(/\s+/g, ' ');
  const name = new Map(shapes.map(s => [s.id, label(s)]));
  if (!items.length) return 'The whiteboard is empty.';
  const xs = shapes.map(s => s.x).concat(shapes.map(s => s.x + (s.w || 0))), ys = shapes.map(s => s.y).concat(shapes.map(s => s.y + (s.h || 0)));
  const minX = Math.min(...xs, 0), maxX = Math.max(...xs, 1), minY = Math.min(...ys, 0), maxY = Math.max(...ys, 1);
  const where = s => {
    const cx = (s.x + (s.w || 0) / 2 - minX) / ((maxX - minX) || 1), cy = (s.y + (s.h || 0) / 2 - minY) / ((maxY - minY) || 1);
    return `${cy < 0.34 ? 'top' : cy > 0.66 ? 'bottom' : 'middle'} ${cx < 0.34 ? 'left' : cx > 0.66 ? 'right' : 'center'}`;
  };
  const inside = (a, b) => a !== b && (b.w || 0) * (b.h || 0) > (a.w || 0) * (a.h || 0) && a.x >= b.x && a.y >= b.y && a.x + (a.w || 0) <= b.x + (b.w || 0) && a.y + (a.h || 0) <= b.y + (b.h || 0);
  const kindName = { rect: 'box', ellipse: 'ellipse', diamond: 'decision (diamond)', sticky: 'sticky note', text: 'text', frame: 'frame (an area that groups what lies inside)' };
  const COLOR = { '#1e1e1e': 'black', '#1971c2': 'blue', '#e03131': 'red', '#2f9e44': 'green', '#f08c00': 'orange', '#7048e8': 'violet', '#0c8599': 'teal', '#868e96': 'grey' };
  const colorName = c => COLOR[String(c || '').toLowerCase()] || '';
  const lines = [`Whiteboard "${board.name || 'untitled'}": ${shapes.length} shapes, ${items.filter(i => i.type === 'arrow' || i.type === 'line').length} lines and arrows, ${items.filter(i => i.type === 'pen').length} freehand strokes.`];
  if (shapes.length) {
    lines.push('Shapes:');
    shapes.forEach(s => {
      const parent = shapes.filter(b => inside(s, b)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
      lines.push(`- ${kindName[s.type] || s.type} "${label(s)}" (${where(s)}${parent ? `, inside "${label(parent)}"` : ''}${colorName(s.color) ? ', ' + colorName(s.color) : ''}${s.dash && s.type !== 'frame' ? ', dashed' : ''})`);
    });
  }
  const links = items.filter(i => (i.type === 'arrow' || i.type === 'line') && (i.from || i.to));
  if (links.length) {
    lines.push('Connections:');
    links.forEach(l => {
      const a = l.from && name.get(l.from.id || l.from), b = l.to && name.get(l.to.id || l.to);
      const arrow = l.type === 'arrow' ? (l.both ? '<->' : '->') : '--';
      lines.push(`- "${a || 'a free point'}" ${arrow} "${b || 'a free point'}"${l.text ? ` labelled "${String(l.text).trim()}"` : ''}${l.dash ? ' (dashed)' : ''}${colorName(l.color) && colorName(l.color) !== 'black' ? ' (' + colorName(l.color) + ')' : ''}`);
    });
  }
  const free = items.filter(i => (i.type === 'arrow' || i.type === 'line') && !i.from && !i.to);
  if (free.length) lines.push(`${free.length} unconnected lines or arrows${free.some(f => f.text) ? ' (' + free.filter(f => f.text).map(f => `"${f.text}"`).join(', ') + ')' : ''}.`);
  const pens = items.filter(i => i.type === 'pen');
  if (pens.length) lines.push(`Freehand drawing: ${pens.length} strokes${pens.some(p => p.text) ? ', annotated ' + pens.filter(p => p.text).map(p => `"${p.text}"`).join(', ') : ''}. The image of the board shows them.`);
  return lines.join('\n');
}

// ------------------------------------------------------------------ entry point
// extract(file) -> { kind, text, error? }
async function extract(file) {
  const st = fs.statSync(file);
  const kind = kindOf(file);
  if (st.size > MAX_FILE) return { kind, text: '', error: 'File too large to read (' + Math.round(st.size / 1048576) + ' MB)' };
  if (kind === 'image') return { kind, text: '' };
  const buf = fs.readFileSync(file);
  try {
    if (kind === 'whiteboard') return { kind, text: describeBoard(JSON.parse(buf.toString('utf8'))) };
    if (kind === 'text') { const t = decodeText(buf).text; return { kind, text: cut(HTML_EXT.has(extOf(file)) ? htmlToText(t) : t) }; }
    if (kind === 'email') return { kind, text: cut(readEml(buf)) };
    if (kind === 'outlook') return { kind, text: cut(readMsg(buf)) };
    if (kind === 'word') return { kind, text: cut(await readDocx(buf)) };
    if (kind === 'powerpoint') return { kind, text: cut(await readPptx(buf)) };
    if (kind === 'excel') return { kind, text: cut(await readXlsx(buf)) };
    if (kind === 'pdf') return { kind, text: cut(await readPdf(buf)) };
    if (looksText(buf)) return { kind: 'text', text: cut(decodeText(buf).text) };
    return { kind, text: '' };
  } catch (e) {
    return { kind, text: '', error: String(e && e.message || e).slice(0, 200) };
  }
}

module.exports = { extract, kindOf, extOf, describeBoard, decodeText, encodeText, looksText, htmlToText, readEml, TEXT_EXT, IMAGE_EXT };
