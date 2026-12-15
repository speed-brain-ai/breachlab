// Runs before the first paint: theme, font and language from the last session, so nothing flashes.
(function () {
  try {
    const a = JSON.parse(localStorage.getItem('sbsim.appearance') || '{}');
    const h = document.documentElement;
    if (a.theme && a.theme !== 'dark') h.setAttribute('data-theme', a.theme); else h.removeAttribute('data-theme');
    if (a.font && a.font !== 'plex') h.setAttribute('data-font', a.font);
    if (a.heading === 'sans') h.setAttribute('data-heading', 'sans');
    if (a.lang) h.lang = a.lang;
  } catch (e) { /* defaults */ }
})();
