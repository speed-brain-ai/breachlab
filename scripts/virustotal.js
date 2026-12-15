#!/usr/bin/env node
// Scans release files with VirusTotal and writes a Markdown summary for the release notes.
// Used by .github/workflows/release.yml; needs the secret VT_API_KEY (free VirusTotal community account).
//
//   VT_API_KEY=... node scripts/virustotal.js --out vt.md release/BreachLab-2.7.2-portable.exe
//
// Files VirusTotal already knows are only looked up. New files are uploaded (files over 32 MB through an
// upload URL, up to 650 MB) and the script waits for the analysis (default 15 minutes, --wait <minutes>).
// Uploaded files become available to VirusTotal's partners: only use this for files that may be public.
// The public API allows 4 requests per minute, so the script waits 16 s between requests.
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const API = 'https://www.virustotal.com/api/v3';
const KEY = (process.env.VT_API_KEY || '').trim();
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const out = outIdx >= 0 ? args.splice(outIdx, 2)[1] : null;
const waitIdx = args.indexOf('--wait');
const waitMin = waitIdx >= 0 ? Number(args.splice(waitIdx, 2)[1]) : 15;
const files = args;
const GAP = Number(process.env.VT_MIN_GAP_MS || 16000), POLL = Number(process.env.VT_POLL_MS || 30000);   // overridable for tests

if (!KEY) { console.log('VT_API_KEY is not set: no VirusTotal scan.'); process.exit(0); }
if (!files.length) { console.error('Usage: node scripts/virustotal.js [--out vt.md] [--wait 15] <file> ...'); process.exit(1); }

const sleep = ms => new Promise(r => setTimeout(r, ms));
let last = 0;
async function vt(url, opts = {}) {
  const gap = GAP - (Date.now() - last);   // public API: 4 requests per minute
  if (gap > 0) await sleep(gap);
  last = Date.now();
  const res = await fetch(url.startsWith('http') ? url : API + url, Object.assign({}, opts, { headers: Object.assign({ 'x-apikey': KEY, accept: 'application/json' }, opts.headers || {}) }));
  if (res.status === 429) { await sleep(60000); return vt(url, opts); }
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}
const sha256 = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const gui = h => `https://www.virustotal.com/gui/file/${h}`;

async function report(hash) {
  const r = await vt(`/files/${hash}`);
  if (r.status !== 200) return null;
  const a = r.body.data && r.body.data.attributes || {};
  const s = a.last_analysis_stats || {};
  if (!a.last_analysis_date) return null;
  const engines = (s.malicious || 0) + (s.suspicious || 0) + (s.undetected || 0) + (s.harmless || 0);
  const hits = Object.entries(a.last_analysis_results || {}).filter(([, v]) => v.category === 'malicious' || v.category === 'suspicious').map(([k, v]) => `${k}: ${v.result}`);
  return { malicious: s.malicious || 0, suspicious: s.suspicious || 0, engines, hits };
}

async function scan(file) {
  const name = path.basename(file), hash = sha256(file), size = fs.statSync(file).size;
  console.log(`${name}: ${(size / 1e6).toFixed(1)} MB, sha256 ${hash}`);
  let rep = await report(hash);
  if (!rep) {
    let uploadUrl = `${API}/files`;
    if (size > 32 * 1024 * 1024) {
      const u = await vt('/files/upload_url');
      if (u.status !== 200 || !u.body.data) return { name, hash, state: 'error', note: `no upload URL (HTTP ${u.status}): ${JSON.stringify(u.body.error || u.body).slice(0, 200)}` };
      uploadUrl = u.body.data;
    }
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(file)]), name);
    const up = await vt(uploadUrl, { method: 'POST', body: form });
    if (up.status !== 200 || !up.body.data) return { name, hash, state: 'error', note: `upload failed (HTTP ${up.status}): ${JSON.stringify(up.body.error || up.body).slice(0, 200)}` };
    const id = up.body.data.id;
    console.log(`  uploaded, analysis ${id}; waiting up to ${waitMin} min`);
    const end = Date.now() + waitMin * 60000;
    let done = false;
    while (Date.now() < end) {
      await sleep(POLL);
      const a = await vt(`/analyses/${id}`);
      const st = a.body.data && a.body.data.attributes && a.body.data.attributes.status;
      console.log(`  analysis: ${st || 'HTTP ' + a.status}`);
      if (st === 'completed') { done = true; break; }
    }
    if (!done) return { name, hash, state: 'pending' };
    rep = await report(hash);
    if (!rep) return { name, hash, state: 'pending' };
  }
  return Object.assign({ name, hash, state: 'done' }, rep);
}

(async () => {
  const rows = [];
  for (const f of files) {
    try { rows.push(await scan(f)); } catch (e) { rows.push({ name: path.basename(f), hash: sha256(f), state: 'error', note: e.message }); }
  }
  const md = ['', '### VirusTotal', ''];
  for (const r of rows) {
    if (r.state === 'done') {
      const verdict = r.malicious || r.suspicious ? `**${r.malicious} malicious, ${r.suspicious} suspicious** of ${r.engines} engines (${r.hits.join('; ')})` : `0 of ${r.engines} engines detect it`;
      md.push(`- [\`${r.name}\`](${gui(r.hash)}): ${verdict}`);
    } else if (r.state === 'pending') {
      md.push(`- [\`${r.name}\`](${gui(r.hash)}): analysis still running, see the report`);
    } else {
      md.push(`- \`${r.name}\`: not scanned (${r.note}); SHA-256 \`${r.hash}\``);
    }
    console.log(md[md.length - 1]);
  }
  md.push('');
  if (out) fs.writeFileSync(out, md.join('\n'));
  // findings do not fail the build (false positives are common for unsigned Electron apps); they are in the notes
})();
