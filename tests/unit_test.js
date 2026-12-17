// Unit tests without a browser: reading AI answers (src/llmjson.js) and reading project files (extract.js).
//   node tests/unit_test.js
'use strict';
const path = require('path'), fs = require('fs'), os = require('os');
const ROOT = path.join(__dirname, '..');
const J = require(path.join(ROOT, 'src', 'llmjson.js'));
const X = require(path.join(ROOT, 'extract.js'));
let fail = 0;
const ok = (name, cond, info) => { if (!cond) { fail++; console.log('FAIL', name, info !== undefined ? JSON.stringify(info).slice(0, 300) : ''); } else console.log('ok  ', name); };
const P = t => J.parse(t);

// 1 plain
ok('plain', P('{"reply":"hi","n":1}').value.reply === 'hi');
// 2 code fence + prose
ok('fence', P('Here you go:\n```json\n{"reply":"a","x":[1,2]}\n```\nHope it helps {not json}').value.x.length === 2);
// 3 prose with braces after the object (old lastIndexOf bug)
let r = P('{"reply":"ok"} and then {"other":1}');
ok('first object only', r.ok && r.value.reply === 'ok' && !('other' in r.value), r);
// 4 raw newlines in strings
r = P('{"reply":"line1\nline2\ttab","draft":{}}');
ok('raw newline', r.ok && r.value.reply === 'line1\nline2\ttab' && r.repaired, r);
// 5 trailing commas + comments + python literals
r = P('{"a":[1,2,],"b":True, // note\n "c":None,}');
ok('trailing/comments/python', r.ok && r.value.a.length === 2 && r.value.b === true && r.value.c === null, r);
// 6 truncated inside a string value (screenshot case)
const cut = '{"reply":"I derived 10 stakeholders. Two questions: 1) How long?","draft":{"description":"Northstar Services employees spend","goals":["Operations employees find","Users only receive information"],"constraints":["All data and compute reside in EU regions","No public internet access: access via VPN/private';
r = P(cut);
ok('truncated in string', r.ok && r.truncated && r.value.reply.startsWith('I derived') && r.value.draft.goals.length === 2 && r.value.draft.constraints.length === 2 && r.value.draft.constraints[1].endsWith('…'), r);
// 7 truncated after a key
r = P('{"reply":"x","draft":{"goals":["a","b"],"kpis":');
ok('truncated after colon', r.ok && r.value.draft.goals.length === 2 && !('kpis' in r.value.draft), r);
// 8 truncated inside a key
r = P('{"reply":"x","draft":{"goals":["a"],"kp');
ok('truncated in key', r.ok && r.value.draft.goals[0] === 'a', r);
// 9 truncated in number
r = P('{"reply":"x","complete":5');
ok('truncated number', r.ok && r.value.reply === 'x', r);
// 10 truncated inside object in array
r = P('{"reply":"x","draft":{"kpis":[{"name":"A","target":4},{"name":"B","tar');
ok('truncated object in array', r.ok && r.value.draft.kpis.length >= 1 && r.value.draft.kpis[0].name === 'A', r);
// 11 double encoded
r = P(JSON.stringify(JSON.stringify({ reply: 'double', draft: { a: 1 } })));
ok('double encoded', r.ok && r.value.reply === 'double', r);
// 12 nested reply
r = P(JSON.stringify({ reply: JSON.stringify({ reply: 'inner', draft: { name: 'N' } }) }));
ok('nested reply', r.ok && r.value.reply === 'inner' && r.value.draft.name === 'N', r);
// 13 escaped quotes and backslashes
r = P('{"reply":"He said \\"hi\\" C:\\\\temp"}');
ok('escapes', r.ok && r.value.reply === 'He said "hi" C:\\temp', r);
// 14 cut right after backslash
r = P('{"reply":"path C:\\');
ok('cut after backslash', r.ok && r.value.reply.startsWith('path C:'), r);
// 15 cut in unicode escape
r = P('{"reply":"caf\\u00');
ok('cut in unicode', r.ok && r.value.reply.startsWith('caf'), r);
// 16 no JSON at all
r = P('Sorry, I cannot help with that.');
ok('prose', !r.ok && r.prose, r);
// 17 humanize JSON
ok('humanize json', J.humanize(cut).startsWith('I derived'));
ok('humanize prose', J.humanize('Just text.') === 'Just text.');
ok('humanize garbage json', J.humanize('{"x": ') === null);
// 18 brackets inside strings
r = P('{"reply":"use {braces} and [brackets] in text","a":1}');
ok('braces in strings', r.ok && r.value.a === 1 && r.value.reply.includes('{braces}'), r);
// 19 typographic quotes as delimiters
r = P('{\u201creply\u201d: \u201chello\u201d}');
ok('smart quotes', r.ok && r.value.reply === 'hello', r);
// 20 array top-level for organize? and "[assumption]" prose before object
r = P('[assumption] text then {"reply":"x"}');
ok('bracket prose', r.ok && r.value.reply === 'x', r);
// 21 completely empty
ok('empty', !P('').ok);
// 22 big real-world truncated with many fields
const big = { reply: 'R'.repeat(400), draft: { stakeholders: Array.from({ length: 10 }, (_, i) => ({ name: 'S' + i, role: 'r', power: 3, interest: 4, expectations: 'e'.repeat(80) })) }, suggestions: ['a'], complete: 60 };
const s = JSON.stringify(big);
for (const at of [50, 300, 450, 700, 1100, s.length - 30, s.length - 3]) { const x = P(s.slice(0, at)); ok('big cut ' + at, x.ok && typeof x.value.reply === 'string', { at, err: x.error }); }

// ask(): truncated → repair by model
(async () => {
  let calls = 0;
  const host = { llmChat: async (sys, msgs, max) => { calls++; if (calls === 1) return '{"reply":"partial answer","draft":{"goals":["a"'; return '{"reply":"partial answer","draft":{"goals":["a","b"]}}'; } };
  let a = await J.ask({ host, system: 's', messages: [{ role: 'user', content: 'q' }], expect: ['reply'] });
  ok('ask repair iteration', a.iterations === 2 && a.value.draft.goals.length === 2, a);
  calls = 0;
  const host2 = { llmChat: async () => { calls++; return calls === 1 ? '{"reply":"cut' : 'still broken {'; } };
  a = await J.ask({ host: host2, system: 's', messages: [], expect: ['reply'] });
  ok('ask local fallback', a.truncated && a.value.reply.startsWith('cut'), a);
  const host3 = { llmChat: async () => 'Plain prose answer from the model.' };
  a = await J.ask({ host: host3, system: 's', messages: [], expect: ['reply'], repair: false });
  ok('ask prose', a.prose && a.value.reply === 'Plain prose answer from the model.', a);
  const host4 = { llmChat: async () => '{"x":' };
  try { await J.ask({ host: host4, system: 's', messages: [], expect: ['reply'] }); ok('ask throws', false); } catch (e) { ok('ask throws', e.name === 'ModelAnswerError' && !/\{/.test(e.message), e.message); }
  const host5 = { llmChat: async () => '{"findings":[],"verdict":"pass","score":90}' };
  a = await J.ask({ host: host5, system: 's', messages: [], expect: ['findings'] });
  ok('ask strict one call', a.iterations === 1, a);
  // ---------------- extract.js: the text the AI agents read
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-unit-'));
  const w = (n, c) => { const f = path.join(dir, n); fs.writeFileSync(f, c); return f; };
  let r = await X.extract(w('a.md', '# Title\n\nUmlaute: Grüße'));
  ok('extract markdown', r.kind === 'text' && r.text.includes('Grüße'));
  r = await X.extract(w('b.txt', Buffer.from([0x47, 0x72, 0xfc, 0xdf, 0x65, 0x20, 0x80])));
  ok('extract Windows-1252 text', r.text === 'Grüße €', r.text);
  r = await X.extract(w('c.eml', 'From: A <a@x.de>\r\nSubject: =?UTF-8?B?' + Buffer.from('Prüfung').toString('base64') + '?=\r\nContent-Type: multipart/mixed; boundary="q"\r\n\r\n--q\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Hallo <b>Welt</b></p><script>x()</script>\r\n--q\r\nContent-Type: application/pdf\r\nContent-Disposition: attachment; filename="plan.pdf"\r\n\r\nJVBERi0=\r\n--q--\r\n'));
  ok('extract e-mail (html part, attachment name, encoded subject)', /Subject: Prüfung/.test(r.text) && /Hallo Welt/.test(r.text) && /Attachments: plan\.pdf/.test(r.text) && !/x\(\)/.test(r.text), r.text);
  const JSZip = require('jszip');
  const z = new JSZip();
  z.file('ppt/slides/slide2.xml', '<p:sld><a:p><a:r><a:t>Second</a:t></a:r></a:p></p:sld>');
  z.file('ppt/slides/slide1.xml', '<p:sld><a:p><a:r><a:t>Level 2 &amp; 3</a:t></a:r></a:p><a:p><a:r><a:t>Chat UI</a:t></a:r></a:p></p:sld>');
  r = await X.extract(w('d.pptx', await z.generateAsync({ type: 'nodebuffer' })));
  ok('extract PowerPoint in slide order', /Slide 1: Level 2 & 3\nChat UI[\s\S]*Slide 2: Second/.test(r.text), r.text);
  const x = new JSZip();
  x.file('xl/workbook.xml', '<workbook><sheets><sheet name="KPIs" sheetId="1"/></sheets></workbook>');
  x.file('xl/sharedStrings.xml', '<sst><si><t>Name</t></si><si><t>Target</t></si><si><t>Answer time</t></si></sst>');
  x.file('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>4</v></c></row></sheetData></worksheet>');
  r = await X.extract(w('e.xlsx', await x.generateAsync({ type: 'nodebuffer' })));
  ok('extract Excel with gaps', r.text.includes('## Sheet: KPIs') && r.text.includes('Answer time\t\t4'), r.text);
  r = await X.extract(w('f.pdf', 'not a pdf'));
  ok('broken PDF reports an error', r.kind === 'pdf' && !r.text && r.error, r);
  r = await X.extract(w('g.board.json', JSON.stringify({ name: 'B', items: [{ id: 'a', type: 'rect', x: 0, y: 0, w: 100, h: 50, text: 'A', color: '#e03131' }, { id: 'b', type: 'ellipse', x: 300, y: 0, w: 100, h: 50, text: 'B' }, { type: 'arrow', from: { id: 'a' }, to: { id: 'b' }, both: true, points: [[0, 0], [1, 1]] }] })));
  ok('whiteboard description', /box "A" \(middle left, red\)/.test(r.text) && /"A" <-> "B"/.test(r.text), r.text);
  ok('encoding round trip', ['utf8', 'utf8bom', 'utf16le', 'utf16be', 'windows1252'].every(e => X.decodeText(X.encodeText('Grüße €', e)).text === 'Grüße €'));
  ok('kind of file', X.kindOf('x/Plan.Board.json') === 'whiteboard' && X.kindOf('a.MSG') === 'outlook' && X.kindOf('Dockerfile') === 'text');
  fs.rmSync(dir, { recursive: true, force: true });

  // ---------- network.js: proxy address, Chromium rules, NO_PROXY for git and the Azure CLI ----------
  const N = require(path.join(ROOT, 'network.js'));
  ok('proxy address forms', N.normServer('proxy.company.com:8080') === 'proxy.company.com:8080' && N.normServer('http://proxy:3128/') === 'http://proxy:3128' && N.normServer('socks5://10.0.0.1:1080') === 'socks5://10.0.0.1:1080');
  let thrown = ''; try { N.normServer('bob:pw@proxy:8080'); } catch (e) { thrown = e.message; }
  ok('no credentials in the proxy address', /own fields/.test(thrown), thrown);
  thrown = ''; try { N.normServer('proxy company'); } catch (e) { thrown = e.message; }
  ok('invalid proxy address', /not valid/.test(thrown), thrown);
  ok('manual proxy rules', JSON.stringify(N.electronConfig({ mode: 'manual', server: 'p:8080', bypass: '*.corp.com; 10.*' })) === JSON.stringify({ mode: 'fixed_servers', proxyRules: 'p:8080', proxyBypassRules: '<local>,*.corp.com,10.*' }));
  ok('other modes', N.electronConfig({ mode: 'direct' }).mode === 'direct' && N.electronConfig({ mode: 'pac', pac: 'http://x/p.pac' }).pacScript === 'http://x/p.pac' && N.electronConfig({ mode: 'manual', server: '' }).mode === 'system' && N.electronConfig({ mode: 'system' }).mode === 'system');
  r = N.noProxyList('*.company.com, 10.*, 192.168.*, gpu-box, <local>, .corp.net, http://intranet, *');
  ok('NO_PROXY translation', r === 'localhost,127.0.0.1,::1,.company.com,10.0.0.0/8,192.168.0.0/16,gpu-box,.corp.net,intranet', r);

  // ---------- src/layernotation.js: ArchiMate / C4 layers, missing connections ----------
  const LN = require(path.join(ROOT, 'src', 'layernotation.js'));
  ok('layer stacks', LN.stack('archimate').join() === 'lx:am-strategy,lx:am-business,lx:am-application,logical,technical' && LN.stack('c4').join() === 'lx:c4-context,lx:c4-container,lx:c4-component,lx:c4-code,logical,technical' && LN.stack('none').join() === 'architecture,logical,technical');
  ok('every element type has a layer, a symbol and a tile', LN.TYPE_LIST.every(t => LN.LAYERS[t.layer] && LN.ICONS[t.icon] && LN.symbol(t.key, 160, 80, { name: 'x' }).includes('<') && LN.tileSvg(t.key, 30).startsWith('<svg')));
  const lm = { nodes: [{ id: 'app', kind: 'appservice', label: 'App', x: 0, y: 0 }, { id: 'db', kind: 'sql', label: 'SQL', x: 0, y: 0 }, { id: 'vm', kind: 'vm', label: 'VM', x: 0, y: 0 }], zones: [], edges: [{ id: 'e', from: 'app', to: 'db', kind: 'private link' }] };
  LN.ensure(lm);
  lm.lx.nodes.push({ id: 'p', layer: 'am-business', type: 'am-bprocess', name: 'Order' }, { id: 'c1', layer: 'am-application', type: 'am-acomponent', name: 'Shop' }, { id: 'c2', layer: 'am-application', type: 'am-acomponent', name: 'ERP' });
  lm.lx.links.push({ id: 'k1', from: 'p', to: 'c1', kind: 'serving' }, { id: 'k2', from: 'c1', to: 'app', kind: 'realization' });
  lm.lx.edges.push({ id: 'f', from: 'c1', to: 'c2', kind: 'flow' });
  let lf = LN.analyze(lm, 'archimate').map(f => f.rule + ':' + f.elements.join('+'));
  ok('ArchiMate: component without technology and orphan component', lf.includes('LX_NO_DOWN:c2') && lf.includes('LX_ORPHAN:c2') && !lf.some(x => x.endsWith(':c1')), lf);
  lm.lx.links.push({ id: 'k3', from: 'c2', to: 'vm', kind: 'realization' });
  lf = LN.analyze(lm, 'archimate').map(f => f.rule);
  ok('ArchiMate: flow between components without a network path on Azure', lf.includes('LX_NO_NETWORK_PATH'), lf);
  lm.lx.links = lm.lx.links.filter(l => l.id !== 'k3'); lm.lx.links.push({ id: 'k4', from: 'c2', to: 'db', kind: 'realization' });
  lf = LN.analyze(lm, 'archimate').map(f => f.rule);
  ok('ArchiMate: a private link path is enough', !lf.includes('LX_NO_NETWORK_PATH'), lf);
  const cm = { nodes: [{ id: 'app', kind: 'appservice', label: 'App', x: 0, y: 0 }], zones: [], edges: [], lx: { nodes: [
    { id: 's1', layer: 'c4-context', type: 'c4-system', name: 'Shop' }, { id: 's2', layer: 'c4-context', type: 'c4-system', name: 'CRM' },
    { id: 'w', layer: 'c4-container', type: 'c4-webapp', name: 'Web' }, { id: 'a', layer: 'c4-container', type: 'c4-api', name: 'CRM API' }], edges: [{ id: 'u', from: 'w', to: 'a', kind: 'uses' }],
    links: [{ id: 'l1', from: 's1', to: 'w', kind: 'contains' }, { id: 'l2', from: 's2', to: 'a', kind: 'contains' }, { id: 'l3', from: 'w', to: 'app', kind: 'deployed' }] } };
  lf = LN.analyze(cm, 'c4');
  const up = lf.find(f => f.rule === 'LX_MISSING_UP_REL');
  ok('C4: a container call between two systems needs a context relationship', up && up.fix && up.fix.from === 's1' && up.fix.to === 's2', lf.map(f => f.rule));
  ok('C4: a container without deployment is reported', lf.some(f => f.rule === 'LX_NOT_DEPLOYED' && f.elements[0] === 'a'));
  LN.removeElement(cm, 'w');
  ok('removing an element removes its relationships and links', !cm.lx.edges.length && cm.lx.links.length === 1);
  cm.lx.links.push({ id: 'l9', from: 'a', to: 'app', kind: 'deployed' }); cm.nodes = [];
  ok('links to deleted Azure nodes are pruned', LN.prune(cm) === 1 && cm.lx.links.length === 1);
  const keys = LN.TYPE_LIST.map(t => t.key);
  ok('element type keys are unique', keys.every((k, i) => keys.indexOf(k) === i), keys.filter((k, i) => keys.indexOf(k) !== i));
  ok('code level: UML kinds only there, links resolve against the repository', !('implements' in LN.relsFor('c4', 'c4-container')) && 'implements' in LN.relsFor('c4', 'c4-code') && LN.resolveUrl('src/a.py', 'https://github.com/o/r.git') === 'https://github.com/o/r/blob/main/src/a.py' && LN.resolveUrl('javascript:alert(1)') === null && LN.resolveUrl('file:///c:/x') === null);
  ok('ids are unique across map and layers', LN.newId(lm, 'app') !== 'app' && !['p', 'c1', 'c2'].includes(LN.newId(lm, 'c')));

  // simulations through the layers (layer3d.js uses these)
  const tm = { nodes: [{ id: 'web', kind: 'appservice', label: 'Web' }, { id: 'db', kind: 'sql', label: 'DB' }, { id: 'lone', kind: 'vm', label: 'VM' }], zones: [], edges: [{ id: 'n1', from: 'web', to: 'db', kind: 'private link' }], lx: { nodes: [
    { id: 'p', layer: 'am-business', type: 'am-bprocess', name: 'Order' }, { id: 'a', layer: 'am-application', type: 'am-acomponent', name: 'Shop' }, { id: 'b', layer: 'am-application', type: 'am-acomponent', name: 'ERP' }, { id: 'c', layer: 'am-application', type: 'am-acomponent', name: 'Batch' }],
    edges: [{ id: 'f1', from: 'a', to: 'b', kind: 'flow' }, { id: 'f2', from: 'a', to: 'c', kind: 'flow' }],
    links: [{ id: 'k1', from: 'p', to: 'a', kind: 'serving' }, { id: 'k2', from: 'a', to: 'web', kind: 'realization' }, { id: 'k3', from: 'b', to: 'db', kind: 'realization' }, { id: 'k4', from: 'c', to: 'lone', kind: 'realization' }] } };
  const tr = LN.requestTrace(tm, 'archimate', 'am-business');
  const types = tr.steps.map(st => st[0].type);
  ok('request trace: one hop at a time, down, through the layer, network back, up to the start', tr.start[0] === 'p' && tr.steps.every(st => st.length === 1) && types.join() === 'down,rel,down,net,up,up' && tr.steps[tr.steps.length - 1][0].b === 'p', types);
  const tm2 = JSON.parse(JSON.stringify(tm)); tm2.lx.links = tm2.lx.links.filter(k => k.id !== 'k3'); tm2.lx.links.push({ id: 'k5', from: 'b', to: 'lone', kind: 'realization' });
  const t2 = LN.requestTrace(tm2, 'archimate', 'am-business').steps.map(st => st[0].type);
  ok('request trace: no network path back to the entry stops with a blocked hop', t2.includes('blocked') && t2[t2.length - 1] === 'up', t2);
  const br = LN.breachTrace(tm, 'archimate', ['ghost:attacker', 'web', 'db']);
  ok('breach trace: attack hops, then the impact rises to the business layer', br.steps[0][0].type === 'attack' && br.hit.includes('b') && br.hit.includes('a') && br.hit.includes('p'), br.hit);
  ok('chain: all linked elements through the layers', [...LN.chain(tm, 'a')].sort().join() === 'a,p,web');

  // ---- code level from a repository: codescan.js + mergeCode
  {
    const fs = require('fs'), os = require('os'), path = require('path');
    const CS = require('../codescan.js');
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-code-'));
    const w = (f, t) => { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), t); };
    w('app/__init__.py', '');
    w('app/models.py', '"""Data models."""\nfrom typing import Protocol\nclass Store(Protocol):\n    def get(self): ...\nclass Base:\n    pass\nclass User(Base):\n    """A user."""\n    def name(self):\n        return 1\n');
    w('app/api/routes.py', 'from app.models import User\nfrom ..models import Base\n\ndef list_users():\n    """List users."""\n    return []\n\ndef _helper():\n    pass\n');
    w('tests/test_models.py', 'from app.models import User\ndef test_user():\n    assert User\n');
    w('web/src/client.ts', "import { api } from '@/api/http';\nexport interface Client { get(): void }\nexport class HttpClient implements Client { get() {} }\nexport const fetchUsers = async () => api('/users');\n");
    w('web/src/api/http.ts', 'export function api(p: string) { return fetch(p); }\n');
    w('web/node_modules/x/index.js', 'function hidden() {}\n');
    const sc = CS.scan(root, { langs: ['python', 'js'] });
    const f = p => sc.files.find(x => x.path === p) || {};
    ok('codescan: python classes, bases, docstrings, top-level functions', (f('app/models.py').classes || []).map(c => c.name).join() === 'Store,Base,User' && f('app/models.py').classes[2].bases[0] === 'Base' && f('app/models.py').classes[2].doc === 'A user.' && f('app/api/routes.py').functions.map(x => x.name).join() === 'list_users,_helper', JSON.stringify(f('app/models.py')));
    ok('codescan: python imports resolved (absolute and relative)', (f('app/api/routes.py').deps || []).join() === 'app/models.py', f('app/api/routes.py').deps);
    ok('codescan: JS/TS interfaces, classes, arrow functions and @/ alias imports; node_modules skipped', (f('web/src/client.ts').interfaces || [])[0].name === 'Client' && f('web/src/client.ts').classes[0].name === 'HttpClient' && f('web/src/client.ts').functions.some(x => x.name === 'fetchUsers') && f('web/src/client.ts').deps.join() === 'web/src/api/http.ts' && !sc.files.some(x => x.path.includes('node_modules')), JSON.stringify(f('web/src/client.ts')));
    ok('codescan: tests recognised, subfolder limits the scan', f('tests/test_models.py').test === true && CS.scan(root, { langs: ['python'], subdir: 'app' }).files.every(x => x.path.startsWith('app/')));
    ok('codescan: web links for GitHub and GitLab remotes', CS.webBaseOf('git@github.com:org/repo.git') === 'https://github.com/org/repo' && CS.webBaseOf('https://gitlab.example.com/g/r.git\n') === 'https://gitlab.example.com/g/r', [CS.webBaseOf('git@github.com:org/repo.git'), CS.webBaseOf('https://gitlab.example.com/g/r.git\n')]);
    const cm = { nodes: [], zones: [], edges: [], lx: { nodes: [{ id: 'cmp', layer: 'c4-component', type: 'c4-service', name: 'API', x: 0, y: 0 }, { id: 'own', layer: 'c4-code', type: 'c4-class', name: 'Drawn by hand', x: 0, y: 0 }], edges: [], links: [] } };
    let r = LN.mergeCode(cm, sc, { webBase: 'https://github.com/org/repo', branch: 'main', tests: true });
    const by = s => cm.lx.nodes.find(n => n.src === s);
    ok('mergeCode: packages, modules, classes and public functions with line links', by('dir:app') && by('dir:app/api') && by('app/models.py').type === 'c4-file' && by('app/models.py#User').url === 'https://github.com/org/repo/blob/main/app/models.py#L7' && by('app/api/routes.py#list_users()') && !by('app/api/routes.py#_helper()') && by('app/models.py#Store').type === 'c4-interface' && by('tests/test_models.py').type === 'c4-test' && by('dir:app').url.includes('/tree/main/app'), cm.lx.nodes.map(n => n.src + ' ' + n.url));
    const has = (a, b, k) => cm.lx.edges.some(e => e.from === by(a).id && e.to === by(b).id && e.kind === k);
    ok('mergeCode: contains, uses (imports) and extends relationships', has('dir:app', 'dir:app/api', 'contains') && has('dir:app', 'app/models.py', 'contains') && has('app/models.py', 'app/models.py#User', 'contains') && has('app/api/routes.py', 'app/models.py', 'uses') && has('app/models.py#User', 'app/models.py#Base', 'extends'));
    const titles = () => LN.analyze(cm, 'c4').filter(x => x.rule === 'LX_CODE_NO_COMPONENT');
    ok('analyze: one aggregated finding for unassigned code', titles().length === 1 && titles()[0].elements.length === r.total + 1, titles().map(x => x.title));
    cm.lx.links.push({ id: 'kk', from: 'cmp', to: by('dir:app').id, kind: 'contains' });
    const left = titles()[0].elements;
    ok('analyze: elements inside an assigned package count as assigned', !left.includes(by('app/models.py#User').id) && !left.includes(by('dir:app/api').id) && left.includes(by('web/src/client.ts').id));
    by('app/models.py#User').x = 777;
    fs.unlinkSync(path.join(root, 'app/api/routes.py'));
    r = LN.mergeCode(cm, CS.scan(root, { langs: ['python', 'js'] }), { webBase: 'https://github.com/org/repo', branch: 'main', tests: true });
    ok('mergeCode again: updates in place, keeps positions and links, removes what is gone, keeps hand-drawn elements', r.added === 0 && r.removed >= 2 && by('app/models.py#User').x === 777 && cm.lx.links.some(k => k.id === 'kk') && !by('app/api/routes.py') && cm.lx.nodes.some(n => n.id === 'own'), r);
    ok('mergeCode: refuses more than max elements', !!LN.mergeCode(JSON.parse(JSON.stringify(cm)), sc, { max: 5 }).error);
    const ct = Object.values(LN.TYPES).filter(t => t.layer === 'c4-code');
    ok('code palette: Package, Module, Class, Function, Test by default; interface and table under Advanced', ct.filter(t => !t.advanced).map(t => t.label).join() === 'Package,Module,Class,Function,Test' && ct.filter(t => t.advanced).length === 2, ct.map(t => t.label));
    fs.rmSync(root, { recursive: true, force: true });
  }

  // ---- business case, people, backlog and burn-down (econ.js)
  {
    const EC = require(path.join(ROOT, 'src', 'econ.js'));
    const today = new Date(2027, 2, 10);
    const m = { nodes: [{ id: 'app', label: 'App Service', kind: 'appservice' }, { id: 'ai', label: 'Foundry', kind: 'foundry' }], zones: [], edges: [],
      lx: { nodes: [{ id: 'c1', layer: 'c4-container', type: 'c4-api', name: 'Bot backend', x: 0, y: 0 }, { id: 'k1', layer: 'c4-component', type: 'c4-service', name: 'Retriever', x: 0, y: 0 }], edges: [],
        links: [{ id: 'l1', from: 'c1', to: 'app', kind: 'deployed' }, { id: 'l2', from: 'c1', to: 'k1', kind: 'contains' }] } };
    const e = EC.ensure(m, new Date(2027, 0, 1));
    ok('econ: defaults (EUR, plan start, 36 months, automatic go-live)', e.currency === 'EUR' && e.start === '2027-01' && e.horizon === 36 && e.plan.goLive === 'auto');
    ok('econ: monthly amounts for the units', EC.monthlyOf({ amount: 1200, unit: 'year' }) === 100 && EC.monthlyOf({ amount: 0.1, unit: 'hour' }) === 73 && EC.monthlyOf({ amount: 0.1, unit: 'hour', qty: 160 }) === 16 && Math.abs(EC.monthlyOf({ amount: 2, unit: 'day' }) - 60.88) < 1e-9 && EC.monthlyOf({ amount: 5, unit: 'month', qty: 3 }) === 5);
    ok('econ: token usage = requests per day × days × tokens × price per 1M', Math.abs(EC.monthlyOf({ type: 'tokens', tokens: { requests: 1000, tin: 2000, tout: 500, priceIn: 2, priceOut: 8 } }) - 1000 * 30.44 * (2000 * 2 + 500 * 8) / 1e6) < 1e-9);
    ok('econ: person cost per month from hour, day, month and year rates with FTE', EC.personMonthly(e, { rate: 100, unit: 'hour', fte: 50 }) === 8000 && EC.personMonthly(e, { rate: 500, unit: 'day', fte: 100 }) === 10000 && EC.personMonthly(e, { rate: 120000, unit: 'year', fte: 100 }) === 10000);
    e.plan.goLive = 4;
    e.costs.push({ id: 'c1', target: 'app', name: 'Plan', type: 'fixed', amount: 100, unit: 'month', start: 'plan' }, { id: 'c2', target: '', name: 'Pen test', type: 'fixed', amount: 5000, unit: 'once', start: 'golive' }, { id: 'c3', target: 'ai', name: 'Tokens', type: 'tokens', start: 'golive', months: 2, tokens: { requests: 100, tin: 1000, tout: 0, priceIn: 10, priceOut: 0 } });
    e.groups.push({ id: 'g1', name: 'Team', phase: 'build', objects: ['c1', 'k1'], people: [{ id: 'p1', rate: 10000, unit: 'month', fte: 100 }] }, { id: 'g2', name: 'Ops', phase: 'run', objects: ['app'], people: [{ id: 'p1', rate: 2000, unit: 'month', fte: 100 }] });
    e.benefits.push({ id: 'b1', name: 'Saved time', amount: 12000, unit: 'month', start: 'golive', ramp: 3 });
    let t = EC.timeline(m, { today });
    const mo = i => t.months[i];
    ok('econ: build team until go-live, run team and benefits from go-live', mo(3).staffBuild === 10000 && mo(4).staffBuild === 0 && mo(3).staffRun === 0 && mo(4).staffRun === 2000 && mo(3).benefit === 0 && mo(4).benefit === 4000 && mo(6).benefit === 12000, [mo(3), mo(4), mo(6)]);
    ok('econ: one-off cost in its month, limited duration for tokens', mo(4).invest === 5000 && mo(5).invest === 0 && mo(4).tokens > 0 && mo(5).tokens > 0 && mo(6).tokens === 0);
    ok('econ: totals and break-even month', Math.abs(t.totals.cost - (36 * 100 + 5000 + 2 * 100 * 30.44 * 10000 / 1e6 + 4 * 10000 + 32 * 2000)) < 1e-6 && t.breakEven != null && t.months[t.breakEven].cum >= 0 && t.months[t.breakEven - 1].cum < 0, t.totals);
    ok('econ: group cost shared among its objects', Math.abs(t.byObject.c1 - 20000) < 1e-6 && Math.abs(t.byObject.k1 - 20000) < 1e-6 && Math.abs(t.byObject.app - (3600 + 64000)) < 1e-6, t.byObject);
    // backlog: 4 finished sprints of 10 points, 40 points left
    e.plan.goLive = 'auto';
    e.backlog.sprints = [0, 1, 2, 3, 4].map(k => ({ id: 's' + (k + 1), name: 'S' + (k + 1), start: EC.isoDay(EC.addDays(new Date(2027, 0, 11), k * 14)), days: 14 }));
    let n = 0;
    for (let k = 1; k <= 4; k++) for (let j = 0; j < 2; j++) e.backlog.items.push({ id: 'i' + (++n), title: 'x', points: 5, status: 'done', sprint: 's' + k, done: EC.isoDay(EC.addDays(new Date(2027, 0, 11), (k - 1) * 14 + 3 + j * 5)), links: [{ id: 'c1', chain: true }] });
    e.backlog.items.push({ id: 'i' + (++n), title: 'y', points: 5, status: 'done', sprint: 's5', done: '2027-03-09', links: [{ id: 'k1', chain: false }] });
    e.backlog.items.push({ id: 'i' + (++n), title: 'z', points: 5, status: 'todo', sprint: 's5', done: null, links: [{ id: 'ai', chain: false }] });
    for (let j = 0; j < 6; j++) e.backlog.items.push({ id: 'i' + (++n), title: 'p', points: 5, status: 'todo', sprint: null, links: [] });
    const st = EC.backlogStats(m, today);
    ok('econ: backlog velocity from finished sprints', st.velocity === 10 && st.remaining === 35 && st.sprintsDone === 4, st);
    const gl = EC.goLiveOf(m, { today });
    ok('econ: automatic go-live = today + remaining ÷ velocity', gl === Math.ceil(EC.monthOf(e, today) + 3.5 * 14 / 30.44 - 1e-9), [gl, EC.monthOf(e, today)]);
    ok('econ: a bigger team goes live earlier', EC.goLiveOf(m, { today, team: 3 }) <= EC.goLiveOf(m, { today, team: 1 }) && EC.teamVelocity(5, 2, 10) < 10);
    const ss = EC.sweetSpot(m, { today });
    ok('econ: sweet spot over team sizes, the past is not rescaled', ss.pts.length >= 8 && ss.best.net === Math.max(...ss.pts.map(p => p.net)) && ss.from === 2, ss.best);
    const bd = EC.burndown(m, 's5', { today });
    ok('econ: sprint burn-down: ideal line and remaining points up to today', bd.total === 10 && bd.points[0].remaining === 10 && bd.points[1].remaining === 10 && bd.points[2].remaining === 5 && bd.points[4].remaining === null && bd.points[14].ideal === 0, bd.points.slice(0, 5));
    const rb = EC.releaseBurndown(m, { today });
    ok('econ: release burn-down and forecast', rb.total === 80 && rb.rows[4].remaining === 40 && rb.velocity === 10 && rb.left === 35 && rb.sprintsLeft === 4, rb);
    ok('econ: items of an object: directly or through the layers (⛓)', EC.itemsFor(m, 'app', true).length === 8 && EC.itemsFor(m, 'app', false).length === 8 && EC.itemsFor(m, 'c1', true).length === 9 && EC.itemsFor(m, 'k1', false).length === 9 && EC.itemsFor(m, 'ai', true).length === 1, [EC.itemsFor(m, 'app', true).length, EC.itemsFor(m, 'app', false).length, EC.itemsFor(m, 'k1', false).length, EC.itemsFor(m, 'ai', true).length]);
    const bdScoped = EC.burndown(m, 's5', { today, scope: 'k1', deep: false });
    ok('econ: burn-down limited to an object', bdScoped.total === 5);
    m.nodes = m.nodes.filter(x => x.id !== 'ai');
    ok('econ: deleted objects are removed from costs, groups and links', EC.prune(m) === 2 && e.costs.find(c => c.id === 'c3').target === '' && e.backlog.items.every(it => it.links.every(l => l.id !== 'ai')));
    ok('econ: CSV with one row per month', EC.csv(m).split('\r\n').filter(Boolean).length === 37);
  }

  console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED');
  process.exit(fail ? 1 : 0);
})();
