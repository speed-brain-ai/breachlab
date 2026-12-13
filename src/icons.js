// Original line-art glyphs (24x24, stroke-based) drawn on a coloured tile.
// These are NOT Microsoft's icons. If you load the official Azure icon pack
// (Settings > Icon pack folder), matching SVGs replace these automatically.
'use strict';

const GLYPHS = {
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 19c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 13.6c3 .1 5.5 2.4 5.5 5.4"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.8 3 2.8 15 0 18M12 3c-2.8 3-2.8 15 0 18"/>',
  skull: '<path d="M12 3c-4.4 0-7.5 3-7.5 7.2 0 2.5 1.2 4.3 3 5.3V19h9v-3.5c1.8-1 3-2.8 3-5.3C19.5 6 16.4 3 12 3z"/><circle cx="9" cy="11" r="1.6"/><circle cx="15" cy="11" r="1.6"/><path d="M10 19v2M14 19v2M12 14l-1 2h2z"/>',
  building: '<path d="M4 21V5l8-2v18M12 8l8 2v11M3 21h18"/><path d="M7 8h2M7 12h2M7 16h2M15 13h2M15 17h2"/>',
  dns: '<rect x="4" y="4" width="16" height="6" rx="1.5"/><rect x="4" y="14" width="16" height="6" rx="1.5"/><path d="M8 7h.01M8 17h.01M12 7h5M12 17h5"/>',
  router: '<rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 16.5h.01M11 16.5h.01M8 13V9M16 13V9M5 7c4-4 10-4 14 0M8 9.5c2.3-2 5.7-2 8 0"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
  idcard: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.5 16.5c.6-1.8 2-2.8 3.5-2.8s2.9 1 3.5 2.8M14 10h4M14 13.5h4"/>',
  lockcheck: '<rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M9 15.5l2 2 4-4"/>',
  clockkey: '<circle cx="10" cy="10" r="6"/><path d="M10 7v3l2 1.5M14.5 14.5 20 20M17.5 17.5l2-2M19 19l1.5-1.5"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l2 2M14 9l2 2"/>',
  gavel: '<path d="M14 4l6 6M12 6l6 6M10.5 7.5l6 6M13 11l-8 8M3 21h8"/>',
  coin: '<ellipse cx="12" cy="7" rx="7" ry="3"/><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>',
  tag: '<path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.5"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-4.5"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  chart: '<path d="M4 20V4M4 20h16"/><path d="M8 16v-4M12 16V8M16 16v-6"/>',
  vault: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="12" cy="12" r="4"/><path d="M12 10v2l1.5 1M7 20v1.5M17 20v1.5"/>',
  tunnel: '<path d="M3 20V12a9 9 0 0 1 18 0v8"/><path d="M7 20v-8a5 5 0 0 1 10 0v8M3 20h18"/>',
  lockline: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3M2 16h3M19 16h3"/>',
  wall: '<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M3 9.3h18M3 14.6h18M9 4v5.3M15 4v5.3M6 9.3v5.3M12 9.3v5.3M18 9.3v5.3M9 14.6V20M15 14.6V20"/>',
  plugin: '<circle cx="12" cy="12" r="3.5"/><path d="M12 2v6.5M12 15.5V22M2 12h6.5M15.5 12H22"/>',
  tower: '<path d="M6 21V9h12v12M4 9h16V5h-3v2h-2V5h-2v2h-2V5H9v2H7V5H4zM10 21v-4a2 2 0 0 1 4 0v4"/>',
  shieldwall: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M6 10h12M6 14h12M10 10v4M14 6v4M12 14v4"/>',
  door: '<path d="M5 21V4l9-1v18M14 5h5v16M3 21h18"/><circle cx="11" cy="12" r=".8"/>',
  shieldbolt: '<path d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z"/><path d="M13 7l-4 6h3l-1 4 4-6h-3z"/>',
  grid: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18M6 6h.01M8.5 6h.01M7 12h10M7 15.5h6"/>',
  cube: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  storage: '<rect x="3" y="5" width="18" height="4" rx="1"/><rect x="3" y="10" width="18" height="4" rx="1"/><rect x="3" y="15" width="18" height="4" rx="1"/>',
  db: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8v-13M4.5 12c0 1.5 3.4 2.8 7.5 2.8s7.5-1.3 7.5-2.8"/>',
  spark: '<path d="M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7z"/><path d="M18.5 16l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  robot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 17h6M2 13v3M22 13v3"/><circle cx="12" cy="3.5" r="1"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21M8 10.5h5M10.5 8v5"/>',
  gateway: '<path d="M3 7h12M11 3l4 4-4 4M21 17H9M13 13l-4 4 4 4"/>',
  filter: '<path d="M3 4h18l-7 8.5V19l-4 2v-8.5z"/>',
  pipeline: '<circle cx="5" cy="6" r="2.2"/><circle cx="5" cy="18" r="2.2"/><circle cx="19" cy="12" r="2.2"/><path d="M5 8.2v7.6M7.2 6c6 0 6 6 9.6 6M7.2 18c6 0 6-6 9.6-6"/>',
  team: '<circle cx="12" cy="7" r="3"/><circle cx="5" cy="10" r="2.2"/><circle cx="19" cy="10" r="2.2"/><path d="M6.5 20c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5M1.5 18.5c.3-2 1.8-3.5 3.5-3.5M22.5 18.5c-.3-2-1.8-3.5-3.5-3.5"/>',
  chat: '<path d="M3 5h13v9H8l-4 3v-3H3z"/><path d="M16 9h5v8h-1v3l-3-3h-6v-3"/>',
  share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/>',
  ticket: '<path d="M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z"/><path d="M14 7v10" stroke-dasharray="2 2"/>',
  dbtower: '<ellipse cx="9" cy="5.5" rx="5.5" ry="2.3"/><path d="M3.5 5.5v12c0 1.3 2.5 2.3 5.5 2.3s5.5-1 5.5-2.3v-12M3.5 11.5c0 1.3 2.5 2.3 5.5 2.3s5.5-1 5.5-2.3"/><path d="M18 21V9h3v12M17 21h5"/>',
  folder: '<path d="M3 6h6l2 2h10v11H3z"/><path d="M3 10h18"/>',
  bridge: '<path d="M2 17h20M5 17V9M19 17V9M2 9c4 0 6 4 10 4s6-4 10-4M9 17v-4.3M15 17v-4.3"/>',
  rack: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><path d="M5 8h14M5 13h14M5 18h14M8 5.5h.01M8 10.5h.01M8 15.5h.01M12 5.5h4M12 10.5h4M12 15.5h4"/>',
  arc: '<path d="M3 17a9 9 0 0 1 18 0"/><rect x="8" y="14" width="8" height="7" rx="1"/><path d="M10.5 17.5h3"/><circle cx="3" cy="17" r="1"/><circle cx="21" cy="17" r="1"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  gauge: '<path d="M3.5 16a8.5 8.5 0 1 1 17 0"/><path d="M12 16l4-5M7 16h.01M17 16h.01M12 8.5v.01"/>',
  backup: '<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4 4 0 0 1-.5 8"/><path d="M12 12v8M9 17l3 3 3-3"/>',
  hub: '<circle cx="12" cy="12" r="3"/><circle cx="4" cy="5" r="1.8"/><circle cx="20" cy="5" r="1.8"/><circle cx="4" cy="19" r="1.8"/><circle cx="20" cy="19" r="1.8"/><path d="M5.4 6.3l4.4 3.6M18.6 6.3l-4.4 3.6M5.4 17.7l4.4-3.6M18.6 17.7l-4.4-3.6"/>',
  balance: '<path d="M12 3v18M5 21h14M5 7h14"/><path d="M5 7l-3 6a3 3 0 0 0 6 0zM19 7l-3 6a3 3 0 0 0 6 0z"/>',
  natout: '<rect x="3" y="7" width="10" height="10" rx="2"/><path d="M13 12h8M18 9l3 3-3 3M6.5 12h3"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
  gpu: '<rect x="2" y="6" width="20" height="12" rx="1.5"/><rect x="5" y="9" width="6" height="6" rx="1"/><circle cx="16.5" cy="12" r="2.6"/><path d="M5 18v2.5M9 18v2.5M13 18v2.5"/>',
  monitors: '<rect x="6" y="3" width="15" height="10" rx="1.2"/><rect x="3" y="7" width="15" height="10" rx="1.2"/><path d="M8 21h6M11 17v4"/>',
  wheel: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3.5v6M12 14.5v6M3.5 12h6M14.5 12h6M6 6l4.2 4.2M13.8 13.8L18 18M18 6l-4.2 4.2M10.2 13.8L6 18"/>',
  box: '<path d="M3 8l9-5 9 5v8l-9 5-9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/><path d="M14 6l-3 4h2l-1 3"/>',
  boxes: '<rect x="3" y="12" width="8" height="8" rx="1"/><rect x="13" y="12" width="8" height="8" rx="1"/><rect x="8" y="3" width="8" height="8" rx="1"/>',
  squares: '<rect x="3" y="3" width="5" height="5" rx="1"/><rect x="9.5" y="3" width="5" height="5" rx="1"/><rect x="16" y="3" width="5" height="5" rx="1"/><rect x="3" y="9.5" width="5" height="5" rx="1"/><rect x="9.5" y="9.5" width="5" height="5" rx="1"/><rect x="16" y="9.5" width="5" height="5" rx="1"/><rect x="3" y="16" width="5" height="5" rx="1"/><rect x="9.5" y="16" width="5" height="5" rx="1"/>',
  webpage: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8h18"/><circle cx="12" cy="14" r="3.5"/><path d="M8.5 14h7M12 10.5c1.2 1 1.2 6 0 7"/>',
  factory: '<path d="M3 21V11l5 3v-3l5 3v-3l5 3V5h3v16z"/><path d="M7 18h2M12 18h2M17 18h1"/>',
  flow: '<rect x="3" y="3" width="6" height="5" rx="1"/><rect x="15" y="9.5" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><path d="M9 5.5h3v6.5h3M9 18.5h3V12"/>',
  fan: '<circle cx="5" cy="12" r="2"/><path d="M7 12h4M11 12l9-7M11 12h9M11 12l9 7"/><circle cx="20" cy="5" r="1.3"/><circle cx="20" cy="12" r="1.3"/><circle cx="20" cy="19" r="1.3"/>',
  queue: '<rect x="2" y="8" width="5" height="8" rx="1"/><rect x="9.5" y="8" width="5" height="8" rx="1"/><rect x="17" y="8" width="5" height="8" rx="1"/><path d="M2 20h20M19 4l3 3-3 3" />',
  dotgrid: '<circle cx="5" cy="5" r="1.5"/><circle cx="12" cy="5" r="1.5"/><circle cx="19" cy="5" r="1.5"/><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="2.5"/><circle cx="19" cy="12" r="1.5"/><circle cx="5" cy="19" r="1.5"/><circle cx="12" cy="19" r="1.5"/><circle cx="19" cy="19" r="1.5"/><path d="M6.5 6.5l3.8 3.8M17.5 6.5l-3.8 3.8M6.5 17.5l3.8-3.8M17.5 17.5l-3.8-3.8"/>',
  cache: '<path d="M12 3l9 4.5-9 4.5-9-4.5z"/><path d="M3 12l9 4.5 9-4.5M3 16.5L12 21l9-4.5"/>',
  layers: '<path d="M4 6c4-3 12-3 16 0M4 10c4-3 12-3 16 0M4 14c4-3 12-3 16 0M4 18c4-3 12-3 16 0"/>',
  stack: '<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 12.5l9 5 9-5M3 16.5l9 5 9-5"/>',
  docscan: '<path d="M6 3h8l4 4v6"/><path d="M6 3v18h7M14 3v4h4"/><circle cx="17" cy="17" r="3"/><path d="M19.2 19.2L22 22M9 9h4M9 13h4"/>',
  wave: '<path d="M3 12h2M7 8v8M11 5v14M15 9v6M19 7v10M22 12h-1"/>',
  flask: '<path d="M9 3h6M10 3v6L4.5 19a1.5 1.5 0 0 0 1.3 2h12.4a1.5 1.5 0 0 0 1.3-2L14 9V3"/><path d="M7 15h10"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  branch: '<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="8" r="2.2"/><path d="M6 7.2v9.6M18 10.2c0 4-6 3-11 7"/>'
};

// Icon pack overrides: kind -> data: URI of an SVG image (from official icons, if loaded)
const ICON_OVERRIDES = {};

function glyphSvg(name, size, stroke) {
  const g = GLYPHS[name] || GLYPHS.cube;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${stroke || '#fff'}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${g}</svg>`;
}

// Build a tile (rounded square, category colour) for palette / properties panel.
function tileHtml(comp, size) {
  const cat = window.Catalog.CATEGORIES[comp.cat] || { color: '#64748b' };
  const col = comp.color || cat.color;
  if (ICON_OVERRIDES[comp.kind] && comp.kind !== 'custom') {
    return `<span class="tile tile-pack" style="width:${size}px;height:${size}px"><img src="${ICON_OVERRIDES[comp.kind]}" alt=""></span>`;
  }
  return `<span class="tile" style="width:${size}px;height:${size}px;background:linear-gradient(145deg, ${col}, ${shade(col, -28)})">${glyphSvg(comp.icon, Math.round(size * 0.62))}</span>`;
}

function shade(hex, pct) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const f = (c) => Math.max(0, Math.min(255, Math.round(c + (pct / 100) * (pct < 0 ? c : 255 - c))));
  r = f(r); g = f(g); b = f(b);
  return '#' + ((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1);
}

// Match official icon file names (e.g. "10084-icon-service-Firewalls.svg") to kinds.
function applyIconPack(files) {
  let matched = 0;
  for (const comp of window.Catalog.COMPONENTS) {
    if (!comp.keywords || !comp.keywords.length) continue;
    const hit = files.find(f => comp.keywords.some(k => f.name.toLowerCase().includes(k.toLowerCase())));
    if (hit) {
      // strip XML prolog, make it scale to the container
      let svg = hit.svg.replace(/<\?xml[^>]*>/, '').replace(/<!DOCTYPE[^>]*>/i, '');
      // never inject foreign SVG markup into the DOM: use it only as an image (scripts cannot run there)
      svg = svg.replace(/<script[\s\S]*?<\/script>/gi, '');
      ICON_OVERRIDES[comp.kind] = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
      matched++;
    }
  }
  return matched;
}

window.Icons = { GLYPHS, glyphSvg, tileHtml, shade, applyIconPack, ICON_OVERRIDES };
