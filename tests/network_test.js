// Network test: proxy, local AI and Anthropic prompt caching in the real app (main.js), without the internet.
// Starts a proxy that asks for a sign-in (basic auth), a web server and a fake OpenAI-compatible local AI server on
// 127.0.0.1, and answers requests to api.anthropic.com inside Electron (protocol.handle), so the request bodies can
// be checked. Exit code 1 on any failure.
//
//   npx electron tests/network_test.js            (Linux CI: xvfb-run -a npx electron --no-sandbox tests/network_test.js)
'use strict';
const { app, protocol, net: enet } = require('electron');
const http = require('http'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path');

const ROOT = process.env.SMOKE_ROOT || path.join(__dirname, '..');
const PORT = { proxy: 38128, web: 38099, local: 38434 };
const USER = 'alice', PASS = 's3cret';
let fail = 0;
const ok = (name, cond, info) => { if (!cond) { fail++; console.log('FAIL', name, info !== undefined ? JSON.stringify(info).slice(0, 400) : ''); } else console.log('ok  ', name); };

// ---------- test servers ----------
const seen = { proxy: [], local: [], anthropic: [] };
const AUTH = 'Basic ' + Buffer.from(`${USER}:${PASS}`).toString('base64');
http.createServer((req, res) => {
  const authed = req.headers['proxy-authorization'] === AUTH;
  seen.proxy.push({ method: req.method, url: req.url, authed });
  if (!authed) { res.writeHead(407, { 'Proxy-Authenticate': 'Basic realm="corp"' }); return res.end('sign in'); }
  const u = new URL(req.url);
  const p = http.request({ host: u.hostname, port: u.port, path: u.pathname + u.search, method: req.method, headers: req.headers }, r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  p.on('error', e => { res.writeHead(502); res.end(e.message); });
  req.pipe(p);
}).on('connect', (req, sock, head) => {
  const authed = req.headers['proxy-authorization'] === AUTH;
  seen.proxy.push({ method: 'CONNECT', url: req.url, authed });
  if (!authed) return sock.end('HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm="corp"\r\nContent-Length: 0\r\n\r\n');
  const [h, p] = req.url.split(':');
  const up = net.connect(+p, h, () => { sock.write('HTTP/1.1 200 Connection Established\r\n\r\n'); up.write(head); up.pipe(sock); sock.pipe(up); });
  up.on('error', () => sock.end());
}).listen(PORT.proxy, '127.0.0.1');
// the web server has a name that is not "local" for Chromium, so requests to it go through the proxy
http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('hello'); }).listen(PORT.web, '127.0.0.1');
let refuseJson = false;
http.createServer((req, res) => {
  let body = '';
  req.on('data', d => { body += d; });
  req.on('end', () => {
    seen.local.push({ url: req.url, json: body.includes('response_format'), proxied: !!req.headers['proxy-authorization'] });
    if (req.url === '/v1/models') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ data: [{ id: 'qwen2.5:14b' }, { id: 'llama3.1:8b' }] })); }
    if (req.url === '/v1/chat/completions') {
      const b = JSON.parse(body);
      if (refuseJson && b.response_format) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { message: "'response_format.type' must be 'json_schema'" } })); }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ reply: 'local ' + b.model }) } }] }));
    }
    res.writeHead(404); res.end();
  });
}).listen(PORT.local, '127.0.0.1');

// ---------- app data ----------
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'breachlab-net-'));
app.setPath('appData', dir);
const DATA_FOLDER = (fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8').match(/DATA_FOLDER\s*=\s*['"]([^'"]+)['"]/) || [])[1] || 'BreachLab';
fs.mkdirSync(path.join(dir, DATA_FOLDER), { recursive: true });
// <-loopback>: Chromium sends requests to 127.0.0.1 through the proxy only with this rule (tests only)
fs.writeFileSync(path.join(dir, DATA_FOLDER, 'settings.json'), JSON.stringify({ lang: 'en', projectsRoot: path.join(dir, 'Projects'), proxyMode: 'manual', proxyServer: `127.0.0.1:${PORT.proxy}`, proxyBypass: '<-loopback>, *.company.com, 10.*', provider: 'local', model: 'qwen2.5:14b', localUrl: `http://127.0.0.1:${PORT.local}/v1` }));

// ---------- fake Anthropic API ----------
let anthropicMode = 'ok';
app.whenReady().then(() => {
  protocol.handle('https', async req => {
    const u = new URL(req.url);
    if (u.hostname !== 'api.anthropic.com') return enet.fetch(req, { bypassCustomProtocolHandlers: true });
    const body = JSON.parse(await req.text());
    seen.anthropic.push(body);
    const json = (status, o) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
    if (anthropicMode === 'refuse' && body.cache_control) return json(400, { type: 'error', error: { type: 'invalid_request_error', message: 'cache_control: Extra inputs are not permitted' } });
    return json(200, { content: [{ type: 'text', text: '{"reply":"cached"}' }], stop_reason: 'end_turn', usage: { input_tokens: 40, cache_read_input_tokens: 1800, cache_creation_input_tokens: 248, cache_creation: { ephemeral_5m_input_tokens: 248, ephemeral_1h_input_tokens: 0 }, output_tokens: 12 } });
  });
});

let started = false;
const timer = setTimeout(() => { console.log('FAIL timeout'); app.exit(1); }, 120000);
app.on('browser-window-created', (_e, w) => {
  w.webContents.on('did-finish-load', async () => {
    if (w.webContents.getURL().includes('splash') || started) return;
    started = true;
    const js = c => w.webContents.executeJavaScript(c);
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    try {
      for (let i = 0; i < 80 && !(await js('window.__sbReady === true')); i++) await sleep(250);
      const WEB = JSON.stringify([{ name: 'web', url: `http://127.0.0.1:${PORT.web}/x` }]);

      // proxy: sign-in needed, then user and password from Settings
      let r = await js(`window.host.netTest(${WEB})`);
      ok('proxy asks for a sign-in (407)', r[0].status === 407 && /127\.0\.0\.1:38128/.test(r[0].via), r);
      await js(`window.host.netSet({ user: '${USER}', password: '${PASS}' })`);
      r = await js(`window.host.netTest(${WEB})`);
      ok('proxy sign-in with stored user and password', r[0].ok && r[0].status === 200, r);
      ok('request went through the proxy, signed in', seen.proxy.some(p => p.authed && p.url.includes(`:${PORT.web}/x`)), seen.proxy);
      const n = await js('window.host.netGet()');
      ok('password stored, not returned', n.hasPassword === true && !('password' in n) && !JSON.stringify(n).includes(PASS), n);
      const settings = fs.readFileSync(path.join(dir, DATA_FOLDER, 'settings.json'), 'utf8');
      ok('password not in settings.json as plain text', !settings.includes(PASS));
      ok('git and Azure CLI get HTTPS_PROXY with sign-in', process.env.HTTPS_PROXY === `http://${USER}:${PASS}@127.0.0.1:${PORT.proxy}`, process.env.HTTPS_PROXY);
      ok('NO_PROXY for git and Azure CLI', process.env.NO_PROXY === 'localhost,127.0.0.1,::1,.company.com,10.0.0.0/8', process.env.NO_PROXY);
      ok('envProxy shown without the password', n.envProxy === `http://127.0.0.1:${PORT.proxy}`, n.envProxy);
      let err = await js("window.host.netSet({ mode: 'manual', server: 'bob:pw@proxy:8080' }).then(() => '', e => e.message)");
      ok('credentials in the proxy address are refused', /own fields/.test(err), err);
      err = await js("window.host.netSet({ mode: 'pac', pac: 'ftp://x/proxy.pac' }).then(() => '', e => e.message)");
      ok('wrong PAC address is refused', /PAC/.test(err), err);

      // wrong password: the proxy says no
      await js(`window.host.netSet({ mode: 'manual', server: '127.0.0.1:${PORT.proxy}', bypass: '<-loopback>, *.company.com, 10.*', user: '${USER}', password: 'wrong' })`);
      r = await js(`window.host.netTest(${WEB})`);
      ok('wrong password: not reachable, sign-in refused', !(r[0].ok && r[0].status === 200) && (r[0].status === 407 || /AUTH|407/i.test(r[0].error || '')) && r[0].signIn === true, r);
      await js(`window.host.netSet({ user: '${USER}', password: '${PASS}' })`);

      // local AI: directly, not through the proxy
      const models = await js('window.host.localModels()');
      ok('local AI lists its models', models.ok && models.models.slice().sort().join() === 'llama3.1:8b,qwen2.5:14b', models);
      let a = await js("window.host.llmChat('Answer as JSON.', [{ role: 'user', content: 'ping' }], 200)");
      ok('local AI answers', /local qwen2\.5:14b/.test(a), a);
      ok('local AI is called directly, not through the proxy', !seen.proxy.some(p => p.url.includes(`:${PORT.local}`)), seen.proxy);
      ok('local AI is asked for JSON', seen.local.some(x => x.url === '/v1/chat/completions' && x.json));
      refuseJson = true; const before = seen.local.length;
      a = await js("window.host.llmChat('Answer as JSON.', [{ role: 'user', content: 'ping' }], 200)");
      const calls = seen.local.slice(before).filter(x => x.url === '/v1/chat/completions');
      ok('server without JSON mode is asked again without it', /local qwen/.test(a) && calls.length === 2 && calls[0].json && !calls[1].json, calls);
      refuseJson = false;
      const st = await js('window.host.getSettings()');
      ok('local AI counts as connected without a key', st.hasKey === true && st.provider === 'local', st);
      await js("window.host.setSettings({ model: '' })");
      err = await js("window.host.llmChat('x', [{ role: 'user', content: 'ping' }], 50).then(() => '', e => e.message)");
      ok('local AI without a model asks for one', /Choose the model/.test(err), err);

      // Anthropic prompt caching
      await js("window.host.setSettings({ provider: 'anthropic', model: 'claude-sonnet-5-5', apiKey: 'sk-ant-test' })");
      const SYS = JSON.stringify('You are the BreachLab app guide. '.repeat(40));
      const CHAT = "[{ role: 'user', content: 'Hello' }, { role: 'assistant', content: 'Hi' }, { role: 'user', content: 'What is a private endpoint?' }]";
      a = await js(`window.host.llmChat(${SYS}, ${CHAT}, 500)`);
      let b = seen.anthropic[seen.anthropic.length - 1];
      ok('Anthropic answers', /cached/.test(a), a);
      ok('system prompt is a cached block (5 minutes)', Array.isArray(b.system) && b.system.length === 1 && b.system[0].type === 'text' && b.system[0].text.startsWith('You are the BreachLab') && JSON.stringify(b.system[0].cache_control) === '{"type":"ephemeral"}', b.system);
      ok('automatic caching for the conversation', JSON.stringify(b.cache_control) === '{"type":"ephemeral"}' && b.messages.length === 3, b);
      await js("window.host.setSettings({ promptCacheTtl: '1h' })");
      await js(`window.host.llmChat(${SYS}, ${CHAT}, 500)`);
      b = seen.anthropic[seen.anthropic.length - 1];
      ok('1-hour TTL on the system prompt, conversation stays at 5 minutes', b.system[0].cache_control.ttl === '1h' && JSON.stringify(b.cache_control) === '{"type":"ephemeral"}', b);
      let u = await js('window.host.llmUsage()');
      ok('usage counted', u.requests === 2 && u.cacheRead === 3600 && u.cacheWrite5m === 496 && u.input === 80 && u.output === 24, u);
      const sset = await js('window.host.getSettings()');
      ok('caching settings returned', sset.promptCache === true && sset.promptCacheTtl === '1h', sset);
      await js('window.host.setSettings({ promptCache: false })');
      await js(`window.host.llmChat(${SYS}, ${CHAT}, 500)`);
      b = seen.anthropic[seen.anthropic.length - 1];
      ok('caching off: plain system prompt, no cache_control', typeof b.system === 'string' && !('cache_control' in b), b);
      await js('window.host.setSettings({ promptCache: true })');
      anthropicMode = 'refuse'; const n0 = seen.anthropic.length;
      a = await js(`window.host.llmChat(${SYS}, ${CHAT}, 500)`);
      const two = seen.anthropic.slice(n0);
      ok('API without caching: asked again without cache_control', /cached/.test(a) && two.length === 2 && two[0].cache_control && !two[1].cache_control && typeof two[1].system === 'string', two.map(x => !!x.cache_control));
      u = await js('window.host.llmUsage()');
      ok('refusal remembered', u.cacheRefused === true, u);
      anthropicMode = 'ok';

      // no proxy
      await js("window.host.netSet({ mode: 'direct' })");
      r = await js(`window.host.netTest(${WEB})`);
      ok('no proxy: direct', r[0].ok && r[0].status === 200 && r[0].via === 'direct', r);
      ok('no proxy: environment cleared', !process.env.HTTPS_PROXY && !process.env.NO_PROXY, process.env.HTTPS_PROXY);
    } catch (e) { fail++; console.log('FAIL exception', e && e.stack || e); }
    clearTimeout(timer);
    console.log(fail ? `${fail} FAILED` : 'ALL PASSED');
    app.exit(fail ? 1 : 0);
  });
});
require(path.join(ROOT, 'main.js'));
