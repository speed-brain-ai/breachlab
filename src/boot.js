// Start-up: icon pack, last project (or a demo project), native menu wiring.
'use strict';

(async function () {
  const core = window.SB.core, SB = window.SB;
  // release info from build/release.json: window title, brand and About tooltip
  try {
    const info = await window.host.aboutInfo();
    if (info && info.productName) Object.assign(SB.release, info, { version: String(info.version).replace(/ \(browser preview\)$/, '') });
  } catch (e) { /* keep defaults */ }
  const name = SB.appName(), parts = SB.nameParts(name);
  document.title = name;
  document.getElementById('brandTitle').innerHTML = parts.plain ? core.esc(parts.plain) : `${core.esc(parts.speed)}<b>${core.esc(parts.brain)}</b>${parts.rest ? ' <span>' + core.esc(parts.rest) + '</span>' : ''}`;
  document.getElementById('brand').title = `${name} ${SB.release.version}`;
  document.getElementById('aboutBtn').title = `About ${name}`;
  try { const files = await window.host.loadIcons(); if (files && files.length) { core.I.applyIconPack(files); core.rebuildIcons(); } } catch (e) { /* optional */ }
  if (!(await SB.project.restoreLast())) {
    core.S.project = SB.project.newProject({ name: 'Secure AI landing zone (demo)', customer: 'Contoso AG', description: 'Reference landing zone for internal AI assistants: private, EU-only, governed and rebuildable from code.', blueprint: 'baseline' });
    core.loadScenario('baseline');
    SB.project.touch();
  }
  SB.project.renderTab();
  window.SB.bus.emit('project:changed');
  window.SB.levels.drawMap();
  document.getElementById('modeInfo').textContent = 'Topology view';
  if (window.host.onMenu) window.host.onMenu(act => {
    if (act.startsWith('level:')) SB.levels.go(act.slice(6));
    else if (act.startsWith('view:')) { if (core.S.level !== 'logical') SB.levels.go('logical').then(() => core.setMode(act.slice(5))); else core.setMode(act.slice(5)); }
    else core.runAct(act);
  });
  window.__sbReady = true;
})();
