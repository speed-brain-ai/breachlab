// BreachLab - network: proxy for every connection of the app (main process).
// Modes: 'system' (Windows proxy settings incl. PAC/WPAD, the default), 'pac' (a PAC address), 'manual' (proxy address
// and exceptions), 'direct' (no proxy). Web requests of the main process go through Electron's network stack
// (net.fetch / session.fetch): it uses the proxy, signs in at the proxy with the Windows account (NTLM, Kerberos)
// and trusts the Windows certificate store, so company TLS inspection works. git and the Azure CLI get HTTPS_PROXY
// and NO_PROXY in their environment. A local AI server (localhost, LAN) is called without the proxy.
'use strict';

const MODES = ['system', 'pac', 'manual', 'direct'];
const PROXY_VARS = ['HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'https_proxy', 'http_proxy', 'no_proxy'];

const list = s => String(s || '').split(/[\s,;]+/).map(x => x.trim()).filter(Boolean);
// "proxy.company.com:8080", "http://proxy:8080" → Chromium proxy rule; no credentials in the address
function normServer(v) {
  const t = String(v || '').trim();
  if (!t) return '';
  if (/@/.test(t)) throw new Error('Enter user name and password in their own fields, not in the proxy address.');
  const m = /^(?:(https?|socks5?|socks4):\/\/)?([A-Za-z0-9.-]+|\[[0-9a-fA-F:]+\])(?::(\d{1,5}))?\/?$/.exec(t);
  if (!m) throw new Error('The proxy address is not valid. Example: proxy.company.com:8080');
  return `${m[1] ? m[1] + '://' : ''}${m[2]}${m[3] ? ':' + m[3] : ''}`;
}
function electronConfig(c) {
  if (c.mode === 'direct') return { mode: 'direct' };
  if (c.mode === 'pac' && c.pac) return { mode: 'pac_script', pacScript: c.pac };
  if (c.mode === 'manual' && c.server) return { mode: 'fixed_servers', proxyRules: normServer(c.server), proxyBypassRules: ['<local>'].concat(list(c.bypass)).join(',') };
  return { mode: 'system' };
}

// NO_PROXY for git (curl) and the Azure CLI (Python): "*.company.com" → ".company.com", "10.*" → "10.0.0.0/8";
// Chromium-only rules such as <local> are left out
function noProxyList(bypass) {
  const out = ['localhost', '127.0.0.1', '::1'];
  for (const e of list(bypass)) {
    if (e.startsWith('<')) continue;
    let m;
    if ((m = /^\*?(\.[A-Za-z0-9.-]+)$/.exec(e))) out.push(m[1]);
    else if ((m = /^(\d{1,3}(?:\.\d{1,3}){0,2})\.\*$/.exec(e))) { const parts = m[1].split('.'); const n = parts.length; out.push(parts.concat(Array(4 - n).fill('0')).join('.') + '/' + n * 8); }
    else if (!/[*?]/.test(e)) out.push(e.replace(/^https?:\/\//, ''));
  }
  return [...new Set(out)].join(',');
}

function register({ app, session, net, ipcMain, readSettings, writeSettings, enc, dec }) {
  const original = {};
  PROXY_VARS.forEach(k => { if (k in process.env) original[k] = process.env[k]; });
  let directSession = null;

  const cfg = () => {
    const s = readSettings();
    return { mode: MODES.includes(s.proxyMode) ? s.proxyMode : 'system', server: s.proxyServer || '', bypass: s.proxyBypass || '', pac: s.proxyPac || '', user: s.proxyUser || '', pass: s.proxyPassEnc ? dec(s.proxyPassEnc) : '' };
  };
  // the proxy for an address as Chromium resolves it: "PROXY host:port; DIRECT" → "http://host:port" or ''
  async function proxyFor(url) {
    try {
      const r = await session.defaultSession.resolveProxy(url);
      const first = String(r || '').split(';')[0].trim();
      const m = /^(PROXY|HTTPS|SOCKS5?|SOCKS4)\s+(\S+)$/i.exec(first);
      if (!m) return '';
      const scheme = { PROXY: 'http', HTTPS: 'https', SOCKS: 'socks4', SOCKS4: 'socks4', SOCKS5: 'socks5' }[m[1].toUpperCase()];
      return `${scheme}://${m[2]}`;
    } catch { return ''; }
  }
  // environment of child processes (git, Azure CLI): the proxy that applies to the internet
  async function applyEnv(c) {
    PROXY_VARS.forEach(k => { if (k in original) process.env[k] = original[k]; else delete process.env[k]; });
    if (c.mode === 'direct') { PROXY_VARS.forEach(k => delete process.env[k]); return ''; }
    let p = c.mode === 'manual' && c.server ? normServer(c.server) : await proxyFor('https://management.azure.com/');
    if (!p) return '';
    if (!/^[a-z0-9]+:\/\//i.test(p)) p = 'http://' + p;
    if (c.user) p = p.replace('://', `://${encodeURIComponent(c.user)}:${encodeURIComponent(c.pass)}@`);
    const noProxy = noProxyList(c.bypass);
    for (const k of ['HTTPS_PROXY', 'HTTP_PROXY', 'https_proxy', 'http_proxy']) process.env[k] = p;
    for (const k of ['NO_PROXY', 'no_proxy']) process.env[k] = noProxy;
    return p.replace(/\/\/[^@/]*@/, '//');
  }
  let tries = new Map();
  let envProxy = '';
  async function apply() {
    const c = cfg();
    let conf;
    try { conf = electronConfig(c); } catch (e) { conf = { mode: 'system' }; }
    await session.defaultSession.setProxy(conf);
    try { await session.defaultSession.closeAllConnections(); await session.defaultSession.clearAuthCache(); } catch { /* older Electron */ }
    tries = new Map();
    envProxy = await applyEnv(c);
    return conf;
  }

  // proxy sign-in with a stored user name (Windows sign-in through NTLM/Kerberos needs nothing here)
  app.on('login', (event, _wc, _details, authInfo, callback) => {
    if (!authInfo || !authInfo.isProxy) return;
    const c = cfg();
    if (!c.user) return;
    const k = `${authInfo.host}:${authInfo.port}`;
    const n = (tries.get(k) || 0) + 1; tries.set(k, n);
    if (n > 3) return;   // wrong password: stop instead of asking again and again
    event.preventDefault();
    callback(c.user, c.pass);
  });

  // web requests of the main process: through the proxy, or directly for a local AI server
  // A proxy that asks for user name and password: requests of net.fetch do not raise a sign-in event, but a
  // net.request does. One such request signs in, Chromium keeps the credentials for the proxy, and the request
  // is repeated. Windows sign-in at the proxy (NTLM, Kerberos) needs none of this.
  function signIn(url) {
    return new Promise(resolve => {
      const c = cfg();
      if (!c.user) return resolve(false);
      let asked = 0, done = false;
      const end = ok => { if (!done) { done = true; resolve(ok); } };
      const req = net.request({ url: new URL(url).origin + '/', credentials: 'include', useSessionCookies: false });
      req.on('login', (authInfo, cb) => { asked++; if (authInfo.isProxy && asked <= 2) cb(c.user, c.pass); else cb(); });
      req.on('response', r => { r.on('data', () => {}); r.on('end', () => end(r.statusCode !== 407)); r.on('error', () => end(false)); });
      req.on('error', () => end(false));
      setTimeout(() => { try { req.abort(); } catch { /* done */ } end(false); }, 20000);
      req.end();
    });
  }
  const needsSignIn = e => /ERR_PROXY_AUTH|ERR_TUNNEL_CONNECTION_FAILED|ERR_UNEXPECTED_PROXY_AUTH|407/.test(String(e && (e.message || e)));
  async function httpFetch(url, opts) {
    const go = () => net.fetch(String(url), Object.assign({ credentials: 'include' }, opts || {}));
    let res;
    try { res = await go(); }
    catch (e) { if (needsSignIn(e) && cfg().user && await signIn(url)) return go(); throw e; }
    if (res.status === 407 && cfg().user && await signIn(url)) return go();
    return res;
  }
  function directFetch(url, opts) {
    if (!directSession) { directSession = session.fromPartition('breachlab-direct', { cache: false }); directSession.setProxy({ mode: 'direct' }); }
    return directSession.fetch(String(url), Object.assign({ credentials: 'omit' }, opts || {}));
  }
  // a readable hint for the network errors of Chromium
  function explain(msg) {
    const m = String(msg || '');
    if (/ERR_PROXY_CONNECTION_FAILED|ERR_PROXY_/.test(m)) return 'The proxy cannot be reached. Check the proxy address in Settings → Network.';
    if (/ERR_TUNNEL_CONNECTION_FAILED/.test(m)) return 'The proxy refused the connection (blocked address or missing sign-in).';
    if (/ERR_PROXY_AUTH|407/.test(m)) return 'The proxy asks for a sign-in. Enter user name and password in Settings → Network.';
    if (/ERR_CERT_|CERT_AUTHORITY|certificate/i.test(m)) return 'The certificate of the connection is not trusted. With company TLS inspection the company root certificate must be in the Windows certificate store.';
    if (/ERR_NAME_NOT_RESOLVED|ENOTFOUND/.test(m)) return 'The address could not be resolved (no internet, DNS or a proxy is needed).';
    if (/ERR_CONNECTION_REFUSED|ECONNREFUSED/.test(m)) return 'Nobody answers at this address. Is the server running?';
    if (/ERR_CONNECTION_TIMED_OUT|ERR_TIMED_OUT|timeout|aborted/i.test(m)) return 'The connection timed out.';
    if (/ERR_INTERNET_DISCONNECTED/.test(m)) return 'There is no internet connection.';
    if (/ERR_EMPTY_RESPONSE|ERR_CONNECTION_CLOSED|ERR_CONNECTION_RESET/.test(m)) return 'The connection was closed without an answer (the proxy or a firewall may block this address).';
    return '';
  }

  ipcMain.handle('net:get', () => {
    const c = cfg();
    return { mode: c.mode, server: c.server, bypass: c.bypass, pac: c.pac, user: c.user, hasPassword: !!c.pass, envProxy };
  });
  ipcMain.handle('net:set', async (_e, p) => {
    const s = readSettings();
    p = p || {};
    if ('mode' in p) s.proxyMode = MODES.includes(p.mode) ? p.mode : 'system';
    if ('server' in p) { s.proxyServer = String(p.server || '').trim(); if (s.proxyServer) normServer(s.proxyServer); }
    if ('bypass' in p) s.proxyBypass = String(p.bypass || '').trim();
    if ('pac' in p) {
      const pac = String(p.pac || '').trim();
      if (pac && !/^(https?|file):\/\//i.test(pac)) throw new Error('The PAC address must start with http://, https:// or file://');
      s.proxyPac = pac;
    }
    if ('user' in p) s.proxyUser = String(p.user || '').trim();
    if (typeof p.password === 'string') { if (p.password === '') delete s.proxyPassEnc; else s.proxyPassEnc = enc(p.password); }
    writeSettings(s);
    await apply();
    return true;
  });
  // test: can the app reach the services it needs, and through which proxy?
  ipcMain.handle('net:test', async (_e, targets) => {
    const out = [];
    for (const t of (Array.isArray(targets) ? targets : []).slice(0, 8)) {
      const url = String(t.url || '');
      if (!/^https?:\/\//i.test(url)) continue;
      const local = !!t.local;
      const via = local ? '' : await proxyFor(url);
      const t0 = Date.now();
      try {
        const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 15000);
        const res = await (local ? directFetch : httpFetch)(url, { method: 'GET', signal: ctl.signal, headers: { 'user-agent': 'BreachLab network test' } });
        clearTimeout(timer);
        try { await res.arrayBuffer(); } catch { /* body not needed */ }
        out.push({ name: t.name, url, via: via || (local ? 'direct (local)' : 'direct'), ok: true, status: res.status, ms: Date.now() - t0, signIn: !!cfg().user });
      } catch (e) {
        const msg = String(e && (e.message || e)).slice(0, 200);
        out.push({ name: t.name, url, via: via || (local ? 'direct (local)' : 'direct'), ok: false, error: msg, hint: explain(msg), ms: Date.now() - t0, signIn: !!cfg().user });
      }
    }
    return out;
  });

  return { apply, httpFetch, directFetch, proxyFor, explain, envProxy: () => envProxy, cfg };
}

module.exports = { register, MODES, normServer, electronConfig, noProxyList };
