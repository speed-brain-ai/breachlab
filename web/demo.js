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
  function blocked(feature) {
    const core = window.SB && window.SB.core;
    const card = document.querySelector('#modalCard');
    if (!card) { alert(D.message); return; }
    card.className = 'modal-card';
    card.innerHTML = `<div class="demo-dlg">
        <div class="demo-badge">${esc(L('Web demo'))}</div>
        <h2>${esc(L(feature || 'This feature'))}: ${esc(L('in the Windows client'))}</h2>
        <p>${esc(L('The web demo runs every simulation in your browser: maps, attack paths, customer orders, ML quality gates, deployment stacks, exports.'))}</p>
        <p>${esc(L('AI agents with your own model, the Azure CLI (connection check and real deployments), Git repositories and the local semantic search need the BreachLab client for Windows. It is free (Apache 2.0).'))}</p>
        <div class="row demo-actions"><button class="primary" id="demo-dl">⬇ ${esc(L('Download BreachLab for Windows'))}</button>${D.videoUrl ? `<button id="demo-video">▶ ${esc(L('Watch the 2-minute video'))}</button>` : ''}<button id="demo-close">${esc(L('Close'))}</button></div>
      </div>`;
    document.querySelector('#modal').classList.remove('hidden');
    card.querySelector('#demo-dl').onclick = () => download();
    const v = card.querySelector('#demo-video'); if (v) v.onclick = () => window.open(D.videoUrl, '_blank', 'noopener');
    card.querySelector('#demo-close').onclick = () => (core && core.closeModal ? core.closeModal() : document.querySelector('#modal').classList.add('hidden'));
  }
  function banner() {
    if (document.querySelector('#demoBar')) return;
    const bar = document.createElement('div');
    bar.id = 'demoBar';
    bar.innerHTML = `<span class="demo-badge">${esc(L('Web demo'))}</span>
      <span class="demo-text">${esc(L('Simulation only. AI agents, Azure deployment, Git and semantic search are in the free Windows client.'))}</span>
      <button class="demo-dl" id="demoBarDl">⬇ ${esc(L('Download for Windows'))}</button>
      ${D.videoUrl ? `<a class="demo-link" href="${esc(D.videoUrl)}" target="_blank" rel="noopener">▶ ${esc(L('Video'))}</a>` : ''}
      <a class="demo-link" href="${esc(D.website || 'https://speedbrain.ai')}" target="_blank" rel="noopener">speedbrain.ai</a>
      <button class="demo-x" id="demoBarX" title="${esc(L('Hide'))}">×</button>`;
    document.body.prepend(bar);
    document.documentElement.classList.add('has-demobar');
    bar.querySelector('#demoBarDl').onclick = () => download();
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
  window.SB.demo = { blocked, download, FEATURES };
  const wait = () => (window.__sbReady && window.SB.core ? start() : setTimeout(wait, 60));
  wait();
})();
