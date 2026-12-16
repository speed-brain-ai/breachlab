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

  console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED');
  process.exit(fail ? 1 : 0);
})();
