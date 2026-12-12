// Small dependency-free SVG charts for the simulation console and exports.
'use strict';

(function () {
  const PAL = ['#2ad8ca', '#7fa3e6', '#ffa94d', '#b48be8', '#e0b84a', '#ff6b6b', '#5cc8f2'];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = v => { const a = Math.abs(v); if (a >= 1e6) return (v / 1e6).toFixed(1) + 'M'; if (a >= 1e4) return (v / 1e3).toFixed(0) + 'k'; if (a >= 100) return v.toFixed(0); if (a >= 10) return v.toFixed(1); return v.toFixed(2).replace(/\.?0+$/, '') || '0'; };
  function niceMax(v) { if (v <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
  const W = 560;

  function frame(h, inner) {
    return `<svg viewBox="0 0 ${W} ${h}" width="100%" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg" style="font-family:'IBM Plex Sans','Segoe UI',sans-serif">${inner}</svg>`;
  }
  function axes(x0, y0, x1, y1, yMin, yMax, xMin, xMax, xLabel, yLabel, xTicks) {
    let s = '';
    for (let i = 0; i <= 4; i++) {
      const v = yMin + (yMax - yMin) * i / 4, y = y1 - (y1 - y0) * i / 4;
      s += `<line x1="${x0}" x2="${x1}" y1="${y}" y2="${y}" stroke="#2b2c30"/><text x="${x0 - 6}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="#8e9198">${fmt(v)}</text>`;
    }
    const n = xTicks || 5;
    for (let i = 0; i <= n; i++) {
      const v = xMin + (xMax - xMin) * i / n, x = x0 + (x1 - x0) * i / n;
      s += `<text x="${x}" y="${y1 + 15}" text-anchor="middle" font-size="10.5" fill="#8e9198">${fmt(v)}</text>`;
    }
    s += `<line x1="${x0}" x2="${x1}" y1="${y1}" y2="${y1}" stroke="#55575d"/>`;
    if (xLabel) s += `<text x="${(x0 + x1) / 2}" y="${y1 + 30}" text-anchor="middle" font-size="11" fill="#8e9198">${esc(xLabel)}</text>`;
    if (yLabel) s += `<text x="12" y="${(y0 + y1) / 2}" transform="rotate(-90 12 ${(y0 + y1) / 2})" text-anchor="middle" font-size="11" fill="#8e9198">${esc(yLabel)}</text>`;
    return s;
  }
  function legend(series, x, y) {
    let s = '', cx = x;
    series.forEach((se, i) => { const c = se.color || PAL[i % PAL.length]; s += `<rect x="${cx}" y="${y - 8}" width="10" height="10" rx="2" fill="${c}"/><text x="${cx + 14}" y="${y + 1}" font-size="11" fill="#ecebe7">${esc(se.name)}</text>`; cx += 22 + String(se.name).length * 6.4; });
    return s;
  }

  // series: [{name,color,points:[[x,y],...], dash}] ; thresholds: [{y,label,color}] ; markers: [{x,label,color}]
  function line(el, o) {
    const h = o.height || 230, x0 = 46, x1 = W - 14, y0 = 24, y1 = h - 40;
    const all = o.series.flatMap(s => s.points);
    const xMin = o.xMin != null ? o.xMin : 0, xMax = o.xMax != null ? o.xMax : Math.max(1, ...all.map(p => p[0]));
    const yMin = o.yMin != null ? o.yMin : 0;
    const yMax = o.yMax != null ? o.yMax : niceMax(Math.max(...all.map(p => p[1]), ...(o.thresholds || []).map(t => t.y), 0.0001) * 1.05);
    const X = v => x0 + (x1 - x0) * (v - xMin) / ((xMax - xMin) || 1), Y = v => y1 - (y1 - y0) * (v - yMin) / ((yMax - yMin) || 1);
    let s = axes(x0, y0, x1, y1, yMin, yMax, xMin, xMax, o.xLabel, o.yLabel);
    (o.bands || []).forEach(b => { s += `<rect x="${X(b.from)}" y="${y0}" width="${Math.max(0, X(b.to) - X(b.from))}" height="${y1 - y0}" fill="${b.color}" fill-opacity=".1"/>`; });
    (o.thresholds || []).forEach(t => { s += `<line x1="${x0}" x2="${x1}" y1="${Y(t.y)}" y2="${Y(t.y)}" stroke="${t.color || '#e0b84a'}" stroke-dasharray="5 4"/><text x="${x1 - 4}" y="${Y(t.y) - 4}" text-anchor="end" font-size="10.5" fill="${t.color || '#e0b84a'}">${esc(t.label)}</text>`; });
    o.series.forEach((se, i) => {
      const c = se.color || PAL[i % PAL.length];
      if (!se.points.length) return;
      const d = se.points.map((p, j) => `${j ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${Y(Math.min(yMax, Math.max(yMin, p[1]))).toFixed(1)}`).join('');
      if (se.area) s += `<path d="${d}L${X(se.points[se.points.length - 1][0])} ${y1}L${X(se.points[0][0])} ${y1}Z" fill="${c}" fill-opacity=".12"/>`;
      s += `<path d="${d}" fill="none" stroke="${c}" stroke-width="2" ${se.dash ? `stroke-dasharray="${se.dash}"` : ''} stroke-linejoin="round"/>`;
      const last = se.points[se.points.length - 1];
      s += `<circle cx="${X(last[0])}" cy="${Y(Math.min(yMax, Math.max(yMin, last[1])))}" r="3.2" fill="${c}"/>`;
    });
    (o.markers || []).forEach(m => { s += `<line x1="${X(m.x)}" x2="${X(m.x)}" y1="${y0}" y2="${y1}" stroke="${m.color || '#ff6b6b'}" stroke-dasharray="3 3"/><text x="${X(m.x) + 4}" y="${y0 + 10}" font-size="10.5" fill="${m.color || '#ff6b6b'}">${esc(m.label)}</text>`; });
    s += legend(o.series, x0, 14);
    el.innerHTML = frame(h, s);
  }

  // categories: [..]; series: [{name,color,values:[..]}]; stacked
  function bar(el, o) {
    const h = o.height || 220, x0 = 46, x1 = W - 14, y0 = 24, y1 = h - 40;
    const n = o.categories.length;
    const totals = o.categories.map((_, i) => o.stacked ? o.series.reduce((a, s) => a + (s.values[i] || 0), 0) : Math.max(...o.series.map(s => s.values[i] || 0)));
    const yMax = o.yMax || niceMax(Math.max(...totals, ...(o.thresholds || []).map(t => t.y), 0.0001) * 1.08);
    const Y = v => y1 - (y1 - y0) * v / yMax;
    let s = '';
    for (let i = 0; i <= 4; i++) { const v = yMax * i / 4, y = Y(v); s += `<line x1="${x0}" x2="${x1}" y1="${y}" y2="${y}" stroke="#2b2c30"/><text x="${x0 - 6}" y="${y + 4}" text-anchor="end" font-size="10.5" fill="#8e9198">${fmt(v)}</text>`; }
    const gw = (x1 - x0) / n, bw = o.stacked ? gw * 0.56 : gw * 0.7 / o.series.length;
    o.categories.forEach((cat, i) => {
      let acc = 0;
      o.series.forEach((se, j) => {
        const v = se.values[i] || 0, c = (se.colors && se.colors[i]) || se.color || PAL[j % PAL.length];
        const x = o.stacked ? x0 + gw * i + (gw - bw) / 2 : x0 + gw * i + gw * 0.15 + bw * j;
        const yTop = o.stacked ? Y(acc + v) : Y(v), hgt = o.stacked ? Y(acc) - Y(acc + v) : y1 - Y(v);
        s += `<rect x="${x}" y="${yTop}" width="${bw}" height="${Math.max(0, hgt)}" rx="2" fill="${c}"><animate attributeName="height" from="0" to="${Math.max(0, hgt)}" dur=".6s"/><animate attributeName="y" from="${o.stacked ? Y(acc) : y1}" to="${yTop}" dur=".6s"/></rect>`;
        if (!o.stacked && o.valueLabels !== false) s += `<text x="${x + bw / 2}" y="${yTop - 4}" text-anchor="middle" font-size="10" fill="#ecebe7">${fmt(v)}${o.unit || ''}</text>`;
        acc += v;
      });
      s += `<text x="${x0 + gw * i + gw / 2}" y="${y1 + 15}" text-anchor="middle" font-size="10.5" fill="#8e9198">${esc(cat)}</text>`;
    });
    (o.thresholds || []).forEach(t => { s += `<line x1="${x0}" x2="${x1}" y1="${Y(t.y)}" y2="${Y(t.y)}" stroke="${t.color || '#e0b84a'}" stroke-dasharray="5 4"/><text x="${x1 - 4}" y="${Y(t.y) - 4}" text-anchor="end" font-size="10.5" fill="${t.color || '#e0b84a'}">${esc(t.label)}</text>`; });
    s += `<line x1="${x0}" x2="${x1}" y1="${y1}" y2="${y1}" stroke="#55575d"/>`;
    if (o.series.length > 1 || o.legend) s += legend(o.series, x0, 14);
    if (o.yLabel) s += `<text x="12" y="${(y0 + y1) / 2}" transform="rotate(-90 12 ${(y0 + y1) / 2})" text-anchor="middle" font-size="11" fill="#8e9198">${esc(o.yLabel)}</text>`;
    el.innerHTML = frame(h, s);
  }

  // horizontal bars with targets: items [{label, value, target, higherIsBetter, unit}]
  function bullets(el, o) {
    const rows = o.items.length, h = 30 + rows * 34, x0 = 170, x1 = W - 60;
    let s = '';
    o.items.forEach((it, i) => {
      const max = Math.max(it.max || 0, it.value, it.target || 0) * 1.1 || 1;
      const X = v => x0 + (x1 - x0) * v / max, y = 22 + i * 34;
      const ok = it.target == null ? true : (it.higherIsBetter === false ? it.value <= it.target : it.value >= it.target);
      const c = ok ? '#2ad8ca' : '#ff6b6b';
      s += `<text x="${x0 - 8}" y="${y + 12}" text-anchor="end" font-size="11.5" fill="#ecebe7">${esc(it.label)}</text>`;
      s += `<rect x="${x0}" y="${y}" width="${x1 - x0}" height="16" rx="2" fill="#1b1c20"/>`;
      s += `<rect x="${x0}" y="${y}" width="${Math.max(1, X(it.value) - x0)}" height="16" rx="2" fill="${c}" fill-opacity=".85"><animate attributeName="width" from="0" to="${Math.max(1, X(it.value) - x0)}" dur=".7s"/></rect>`;
      if (it.target != null) s += `<line x1="${X(it.target)}" x2="${X(it.target)}" y1="${y - 3}" y2="${y + 19}" stroke="#ecebe7" stroke-width="2"/>`;
      s += `<text x="${x1 + 6}" y="${y + 12}" font-size="11" fill="${c}">${fmt(it.value)}${esc(it.unit || '')}</text>`;
    });
    el.innerHTML = frame(h, s);
  }

  // tasks: [{name, start, end, color}] (seconds or minutes)
  function gantt(el, o) {
    const longest = Math.max(8, ...o.tasks.map(t => String(t.name).length));
    const rows = o.tasks.length, h = 34 + rows * 24, x0 = Math.min(250, 16 + longest * 6.1), x1 = W - 14;
    const tMax = Math.max(1, ...o.tasks.map(t => t.end));
    const X = v => x0 + (x1 - x0) * v / tMax;
    let s = '';
    for (let i = 0; i <= 4; i++) { const v = tMax * i / 4; s += `<line x1="${X(v)}" x2="${X(v)}" y1="14" y2="${h - 18}" stroke="#2b2c30"/><text x="${X(v)}" y="${h - 4}" text-anchor="middle" font-size="10" fill="#8e9198">${fmt(v)}${esc(o.unit || '')}</text>`; }
    o.tasks.forEach((t, i) => {
      const y = 16 + i * 24;
      s += `<text x="${x0 - 8}" y="${y + 12}" text-anchor="end" font-size="11" fill="#ecebe7">${esc(t.name)}</text>`;
      s += `<rect x="${X(t.start)}" y="${y + 2}" width="${Math.max(2, X(t.end) - X(t.start))}" height="14" rx="2" fill="${t.color || '#7fa3e6'}"/>`;
    });
    el.innerHTML = frame(h, s);
  }

  function heatmap(el, o) {
    const n = o.labels.length, cell = Math.min(52, 300 / n), x0 = 120, y0 = 30, h = y0 + n * cell + 40;
    const max = Math.max(...o.matrix.flat(), 1);
    let s = `<text x="${x0 + n * cell / 2}" y="16" text-anchor="middle" font-size="11" fill="#8e9198">predicted</text><text x="14" y="${y0 + n * cell / 2}" transform="rotate(-90 14 ${y0 + n * cell / 2})" text-anchor="middle" font-size="11" fill="#8e9198">actual</text>`;
    o.matrix.forEach((row, i) => row.forEach((v, j) => {
      const a = 0.12 + 0.88 * v / max, diag = i === j;
      s += `<rect x="${x0 + j * cell}" y="${y0 + i * cell}" width="${cell - 2}" height="${cell - 2}" rx="2" fill="${diag ? '#2ad8ca' : '#ff6b6b'}" fill-opacity="${a.toFixed(2)}"/><text x="${x0 + j * cell + cell / 2 - 1}" y="${y0 + i * cell + cell / 2 + 3}" text-anchor="middle" font-size="11" fill="#ecebe7">${v}</text>`;
    }));
    o.labels.forEach((l, i) => { s += `<text x="${x0 - 6}" y="${y0 + i * cell + cell / 2 + 3}" text-anchor="end" font-size="10.5" fill="#ecebe7">${esc(l)}</text><text x="${x0 + i * cell + cell / 2}" y="${y0 + n * cell + 14}" text-anchor="middle" font-size="10.5" fill="#ecebe7">${esc(l)}</text>`; });
    el.innerHTML = frame(h, s);
  }

  // deterministic PRNG so demos repeat exactly
  function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  window.Charts = { line, bar, bullets, gantt, heatmap, rng, PAL, fmt };
})();
