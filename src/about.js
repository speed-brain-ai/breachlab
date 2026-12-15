// About dialog: version, contact options with QR codes, website and GitHub project.
// Name, version, contact and licence come from build/release.json (see README, "Release info").
'use strict';

(function () {
  const core = window.SB.core;
  const { $, $$, esc } = core;
  const short = url => url.replace(/^(https:\/\/(www\.)?|mailto:)/, '').replace(/\/$/, '');

  function links(rel) {
    const qr = [];
    if (rel.website) qr.push({ label: 'Website', url: rel.website });
    if (rel.email) qr.push({ label: 'E-mail', url: 'mailto:' + rel.email });
    qr.push({ label: 'LinkedIn', url: 'https://www.linkedin.com/in/johnloschnig' });
    if (rel.repository) qr.push({ label: 'GitHub project', url: rel.repository });
    qr.push({ label: 'Contact card (vCard)', url: 'https://speedbrain.ai/john-loschnig.vcf' });
    const more = [
      { label: 'Posts and articles', url: 'https://speedbrain.ai/en/posts/' },
      { label: 'About John Loschnig', url: 'https://speedbrain.ai/en/about/' },
      { label: 'GitHub: John-Loschnig', url: 'https://github.com/John-Loschnig' },
      { label: 'Hugging Face: speed-brain-ai', url: 'https://huggingface.co/speed-brain-ai' },
      { label: 'YouTube: @speed-brain-ai', url: 'https://www.youtube.com/@speed-brain-ai' },
      { label: 'X: @speedbrainai', url: 'https://x.com/speedbrainai' }
    ];
    return { qr, more };
  }

  function wordmark(name) {
    const p = window.SB.nameParts(name);
    return p.plain ? esc(p.plain) : `${esc(p.speed)}<b>${esc(p.brain)}</b>${p.rest ? ' <span style="font-weight:500;color:var(--mutedfg)">' + esc(p.rest) + '</span>' : ''}`;
  }

  function showLicense(info) {
    $('#modalCard').className = 'modal-card wide';
    $('#modalCard').innerHTML = `<h2>License</h2><pre class="code" style="max-height:60vh;overflow:auto;white-space:pre-wrap">${esc(info.licenseText)}</pre>
      <div class="actions"><button id="lic-back">Back</button><button id="lic-close" class="primary">Close</button></div>`;
    $('#lic-back').onclick = () => about();
    $('#lic-close').onclick = core.closeModal;
  }

  async function about() {
    const info = Object.assign({}, window.SB.release, await window.host.aboutInfo());
    const name = info.productName || window.SB.appName();
    const { qr, more } = links(info);
    const year = (info.releaseDate || '').slice(0, 4) || new Date().getFullYear();
    const L = (x, v) => (window.SB.i18n ? window.SB.i18n.t(x, v) : x);
    const lic = info.license ? `${L('License')}: ${esc(info.license)}` : L('License: not defined yet');
    $('#modalCard').className = 'modal-card wide';
    $('#modalCard').innerHTML = `<div class="about-head"><span class="big">🧠</span><div><div class="about-name">${wordmark(name)}</div>
      <div class="muted">Version ${esc(info.version)}${info.channel && info.channel !== 'stable' ? ' (' + esc(info.channel) + ')' : ''}${info.releaseDate ? ' · released ' + esc(info.releaseDate) : ''} · Electron ${esc(info.electron)} · Chromium ${esc(info.chrome)} · Node ${esc(info.node)} · ${esc(info.platform)}</div></div></div>
      <p style="line-height:1.6;margin:14px 0 4px">Design, layer, attack-simulate and document Azure and hybrid AI architectures: arc42, logical and technical levels, customer order simulations, Bicep deployment stacks and LLM validation.</p>
      <p class="muted" style="margin:0">© ${esc(year)} ${esc(info.author || 'John Loschnig')} · ${lic}${info.licenseText ? ` · <button class="linkbtn" id="ab-lic">${L('view')}</button>` : ''} · ${L('Fonts')}: IBM Plex Sans, Literata, Inter, Source Sans 3, Atkinson Hyperlegible (SIL Open Font License)</p>
      ${info.releaseNotes && info.releaseNotes.length ? `<details style="margin-top:10px"><summary class="muted" style="cursor:pointer">What's new in ${esc(info.version)}</summary><ul style="margin:6px 0 0;line-height:1.6">${info.releaseNotes.map(n => `<li>${esc(n)}</li>`).join('')}</ul></details>` : ''}
      <div class="section-title">Contact</div>
      ${info.email ? `<div class="mailrow">✉ <button class="linkbtn" data-url="mailto:${esc(info.email)}">${esc(info.email)}</button> <button class="ghost" id="ab-copy" title="Copy e-mail address">copy</button></div>` : ''}
      <div class="qr-grid" style="grid-template-columns:repeat(${qr.length},1fr)">${qr.map((l, i) => `<div class="qr"><div id="qr-${i}" class="qrph">QR</div><div class="ql">${esc(l.label)}</div><div class="qu">${esc(short(l.url))}</div><button class="linkbtn" data-url="${esc(l.url)}">open ↗</button></div>`).join('')}</div>
      <div class="links">${more.map(l => `<button class="ghost" data-url="${esc(l.url)}">${esc(l.label)} ↗</button>`).join('')}</div>
      <div class="actions"><button id="ab-close" class="primary">Close</button></div>`;
    $$('#modalCard [data-url]').forEach(b => b.onclick = () => window.host.openExternal(b.dataset.url));
    $('#ab-close').onclick = core.closeModal;
    if ($('#ab-lic')) $('#ab-lic').onclick = () => showLicense(info);
    if ($('#ab-copy')) $('#ab-copy').onclick = async () => { try { await navigator.clipboard.writeText(info.email); core.toast('E-mail address copied'); } catch (e) { core.toast(info.email); } };
    $('#modal').classList.remove('hidden');
    for (let i = 0; i < qr.length; i++) {
      try {
        const svg = await window.host.qr(qr[i].url);
        const el = $('#qr-' + i);
        if (svg && el) el.outerHTML = `<img id="qr-${i}" alt="QR code for ${esc(qr[i].label)}" src="data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}">`;
        else if (el) el.textContent = 'QR in desktop app';
      } catch (e) { /* keep placeholder */ }
    }
  }
  core.ACTIONS.about = about;
  window.SB.about = { about, links };
})();
