// Web demo chrome: a slim banner, the "desktop client only" dialog and the switched-off actions.
(function () {
  'use strict';
  const D = window.BREACHLAB_DEMO || {};
  const L = (x, v) => (window.SB && window.SB.i18n ? window.SB.i18n.t(x, v) : x);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FEATURES = {
    'az-run': 'Run with Azure CLI', azcheck: 'Azure connection check', repo: 'Git repository and GitHub',
    aivalidate: 'AI validation', 'project-agent-online': 'Project agent with an AI model'
  };
  function download() {
    const url = D.downloadUrl || D.repoUrl || D.website;
    if (url) window.open(url, '_blank', 'noopener');
  }
  // YouTube id from watch?v=, youtu.be/, /embed/ or /shorts/ links
  function youtubeId(url) {
    const m = String(url || '').match(/(?:youtu\.be\/|[?&]v=|\/embed\/|\/shorts\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : '';
  }
  // the 2-minute video, embedded (YouTube privacy-enhanced mode: no cookies until it plays)
  function video() {
    const id = youtubeId(D.videoUrl);
    if (!id) { if (D.videoUrl) window.open(D.videoUrl, '_blank', 'noopener'); return; }
    const core = window.SB && window.SB.core;
    const card = document.querySelector('#modalCard');
    if (!card) return;
    card.className = 'modal-card demo-video-card';
    card.innerHTML = `<div class="demo-video">
        <div class="demo-video-frame"><iframe src="https://www.youtube-nocookie.com/embed/${id}?rel=0&autoplay=1" title="${esc(L('Watch the 2-minute video'))}"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe></div>
        <div class="row demo-actions"><button class="primary" id="demo-dl">⬇ ${esc(L('Download BreachLab for Windows'))}</button><button id="demo-close">${esc(L('Close'))}</button></div>
      </div>`;
    const modal = document.querySelector('#modal');
    modal.classList.remove('hidden');
    // stop the video however the dialog is closed (button, backdrop, Escape)
    const stop = new MutationObserver(() => {
      if (modal.classList.contains('hidden') || !card.querySelector('.demo-video')) {
        stop.disconnect();
        const f = card.querySelector('.demo-video iframe'); if (f) f.remove();
        card.classList.remove('demo-video-card');
      }
    });
    stop.observe(modal, { attributes: true, attributeFilter: ['class'] });
    stop.observe(card, { childList: true });
    card.querySelector('#demo-dl').onclick = () => download();
    card.querySelector('#demo-close').onclick = () => (core && core.closeModal ? core.closeModal() : modal.classList.add('hidden'));
  }
  function blocked(feature) {
    const core = window.SB && window.SB.core;
    const card = document.querySelector('#modalCard');
    if (!card) { alert(D.message); return; }
    card.className = 'modal-card';
    card.innerHTML = `<div class="demo-dlg">
        <div class="demo-badge">${esc(L('Web demo'))}</div>
        <h2>${esc(L(feature || 'This feature'))}: ${esc(L('in the Windows client'))}</h2>
        <p>${esc(L('The web demo runs every simulation in your browser: maps, attack paths, customer orders, ML quality gates, deployment stacks, exports.'))}</p>
        <p>${esc(L('AI agents with your own model, project folders with notepad and whiteboards, the Azure CLI (connection check and real deployments), Git repositories and the local semantic search need the BreachLab client for Windows. It is free (Apache 2.0).'))}</p>
        <div class="row demo-actions"><button class="primary" id="demo-dl">⬇ ${esc(L('Download BreachLab for Windows'))}</button>${D.videoUrl ? `<button id="demo-video">▶ ${esc(L('Watch the 2-minute video'))}</button>` : ''}<button id="demo-close">${esc(L('Close'))}</button></div>
      </div>`;
    document.querySelector('#modal').classList.remove('hidden');
    card.querySelector('#demo-dl').onclick = () => download();
    const v = card.querySelector('#demo-video'); if (v) v.onclick = () => video();
    card.querySelector('#demo-close').onclick = () => (core && core.closeModal ? core.closeModal() : document.querySelector('#modal').classList.add('hidden'));
  }
  function banner() {
    if (document.querySelector('#demoBar')) return;
    const bar = document.createElement('div');
    bar.id = 'demoBar';
    bar.innerHTML = `<span class="demo-badge">${esc(L('Web demo'))}</span>
      <span class="demo-text">${esc(L('Simulation only. AI agents, Azure deployment, Git and semantic search are in the free Windows client.'))}</span>
      <button class="demo-dl" id="demoBarDl">⬇ ${esc(L('Download for Windows'))}</button>
      ${D.videoUrl ? `<button class="demo-link" id="demoBarVideo">▶ ${esc(L('Video'))}</button>` : ''}
      <a class="demo-link" href="${esc(D.website || 'https://speedbrain.ai')}" target="_blank" rel="noopener">speedbrain.ai</a>
      <button class="demo-x" id="demoBarX" title="${esc(L('Hide'))}">×</button>`;
    document.body.prepend(bar);
    document.documentElement.classList.add('has-demobar');
    bar.querySelector('#demoBarDl').onclick = () => download();
    const bv = bar.querySelector('#demoBarVideo'); if (bv) bv.onclick = () => video();
    bar.querySelector('#demoBarX').onclick = () => { bar.remove(); document.documentElement.classList.remove('has-demobar'); window.dispatchEvent(new Event('resize')); };
  }
  function start() {
    const core = window.SB.core;
    // switch off what needs the desktop client
    ['az-run', 'azcheck', 'repo', 'aivalidate'].forEach(id => { if (core.ACTIONS[id]) core.ACTIONS[id] = () => blocked(FEATURES[id]); });
    banner();
    window.dispatchEvent(new Event('resize'));
  }
  window.SB = window.SB || {};
  window.SB.demo = { blocked, download, video, youtubeId, FEATURES };
  const wait = () => (window.__sbReady && window.SB.core ? start() : setTimeout(wait, 60));
  wait();
})();
