// Splash window: name, version and tagline come in the query string from the main process.
(function () {
  const q = new URLSearchParams(location.search);
  const set = (id, v) => { const el = document.getElementById(id); if (el && v) el.textContent = v; };
  set('sp-name', q.get('name')); set('sp-ver', q.get('version') ? 'Version ' + q.get('version') : '');
  set('sp-tag', q.get('tag')); set('sp-status', q.get('status'));
  if (q.get('theme') === 'light') document.documentElement.classList.add('light');
})();
