// Notes per component: a small Markdown editor with links to other components (node:<id>) and web pages.
// Notes are stored in the model (node.notes) and, if enabled in Settings, exported to docs/notes/ in the repository.
'use strict';

(function () {
  const core = window.SB.core;
  const { S, $, esc, toast } = core;
  const bus = window.SB.bus;

  // ------------------------------------------------------------------ Markdown subset -> safe HTML
  // Supported: # headings, **bold**, *italic*, `code`, - / 1. lists, [text](https://…), [text](node:id), [[Label]], bare https URLs.
  function inline(text) {
    let s = esc(text);
    const links = [];
    const keep = html => `\u0000${links.push(html) - 1}\u0000`;
    s = s.replace(/`([^`]+)`/g, (_, c) => keep(`<code>${c}</code>`));
    s = s.replace(/\[([^\]]+)\]\((node:[A-Za-z0-9_-]+|https:\/\/[^\s)]+|http:\/\/[^\s)]+|mailto:[^\s)]+)\)/g, (_, label, url) => keep(linkHtml(label, url)));
    s = s.replace(/\[\[([^\]]{1,80})\]\]/g, (_, label) => {
      const n = S.model.nodes.find(x => x.label.toLowerCase() === label.trim().toLowerCase().replace(/&amp;/g, '&'));
      return keep(n ? `<a class="nodelink" data-node="${esc(n.id)}">${label}</a>` : `<a class="nodelink broken" title="No component with this name">${label}</a>`);
    });
    s = s.replace(/(^|[\s(])(https:\/\/[^\s<]+)/g, (_, pre, url) => pre + keep(linkHtml(url, url)));
    s = s.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>').replace(/(^|\s)_([^_]+)_(?=\s|$|[.,;:!?])/g, '$1<i>$2</i>');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => links[Number(i)]);
  }
  function linkHtml(label, url) {
    const raw = String(url).replace(/&amp;/g, '&');
    if (raw.startsWith('node:')) {
      const id = raw.slice(5), n = core.nodeById(id);
      return n ? `<a class="nodelink" data-node="${esc(id)}" title="${esc(n.label)}">${label}</a>` : `<a class="nodelink broken" title="Component was removed">${label}</a>`;
    }
    return `<a data-url="${esc(raw)}" title="${esc(raw)}">${label}</a>`;
  }
  function render(md) {
    const out = [];
    let list = null;
    const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
    String(md || '').replace(/\r/g, '').split('\n').forEach(line => {
      let m;
      if ((m = /^(#{1,3})\s+(.*)$/.exec(line))) { close(); out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); }
      else if ((m = /^\s*[-*]\s+(.*)$/.exec(line))) { if (list !== 'ul') { close(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
      else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) { if (list !== 'ol') { close(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
      else if (!line.trim()) { close(); }
      else { close(); out.push(`<p>${inline(line)}</p>`); }
    });
    close();
    return `<div class="md">${out.join('')}</div>`;
  }
  function bindLinks(el, after) {
    el.querySelectorAll('a[data-node]').forEach(a => a.onclick = ev => { ev.preventDefault(); if (after) after(); bus.emit('drill', { to: 'logical', nodeId: a.dataset.node }); });
    el.querySelectorAll('a[data-url]').forEach(a => a.onclick = ev => { ev.preventDefault(); window.host.openExternal(a.dataset.url); });
  }

  // ------------------------------------------------------------------ editor
  function open(nodeId) {
    const n = core.nodeById(nodeId); if (!n) return;
    const c = core.compOf(n);
    $('#modalCard').className = 'modal-card wide';
    $('#modalCard').innerHTML = `<h2 style="display:flex;align-items:center;gap:10px">${core.I.tileHtml(c, 30)} Notes: ${esc(n.label)}</h2>
      <div class="notes-toolbar">
        <button data-md="bold" title="Bold (Ctrl+B)"><b>B</b></button><button data-md="italic" title="Italic (Ctrl+I)"><i>I</i></button><button data-md="h2" title="Heading">H</button>
        <button data-md="ul" title="Bullet list">•</button><button data-md="ol" title="Numbered list">1.</button><button data-md="code" title="Code">&lt;/&gt;</button>
        <button data-md="link" title="Link to a web page (Ctrl+K)">🔗 Web link</button><button data-md="node" title="Link to another component (Ctrl+L)">◆ Component link</button>
        <span class="spacer"></span><span class="muted" style="font-size:11.5px">Markdown · links: [text](https://…), [text](node:id) or [[Name]]</span>
      </div>
      <div class="notes-editor"><textarea id="nt-text" spellcheck="true" placeholder="Your notes for ${esc(n.label)}…&#10;&#10;e.g. Decision pending with the network team, see [[Azure Firewall]] and https://learn.microsoft.com/azure/firewall/">${esc(n.notes || '')}</textarea><div id="nt-prev"></div></div>
      <div class="actions"><span class="muted" id="nt-info" style="margin-right:auto">${n.notesAt ? 'Last edited ' + esc(n.notesAt.slice(0, 16).replace('T', ' ')) : ''}</span>${n.notes ? '<button id="nt-clear" class="danger">Delete notes</button>' : ''}<button id="nt-cancel">Cancel</button><button id="nt-save" class="primary">Save</button></div>`;
    $('#modal').classList.remove('hidden');
    const ta = $('#nt-text'), prev = $('#nt-prev');
    const refresh = () => { prev.innerHTML = render(ta.value) ; bindLinks(prev, core.closeModal); };
    refresh(); ta.addEventListener('input', refresh); ta.focus();
    const wrap = (pre, post, ph) => {
      const a = ta.selectionStart, b = ta.selectionEnd, sel = ta.value.slice(a, b) || ph;
      ta.setRangeText(pre + sel + post, a, b, 'end');
      if (a === b) { ta.selectionStart = a + pre.length; ta.selectionEnd = a + pre.length + sel.length; }
      ta.focus(); refresh();
    };
    const linePrefix = pre => {
      const a = ta.selectionStart, start = ta.value.lastIndexOf('\n', a - 1) + 1;
      ta.setRangeText(pre, start, start, 'end'); ta.focus(); refresh();
    };
    const act = {
      bold: () => wrap('**', '**', 'bold'), italic: () => wrap('*', '*', 'italic'), code: () => wrap('`', '`', 'code'),
      h2: () => linePrefix('## '), ul: () => linePrefix('- '), ol: () => linePrefix('1. '),
      link: () => { prompt2('Web address (https://…)', 'https://'); },
      node: () => picker(ta, id => { const t = core.nodeById(id); const a = ta.selectionStart, b = ta.selectionEnd; const label = ta.value.slice(a, b) || t.label; ta.setRangeText(`[${label}](node:${id})`, a, b, 'end'); ta.focus(); refresh(); })
    };
    $('#modalCard').querySelectorAll('[data-md]').forEach(bn => bn.onclick = () => act[bn.dataset.md]());
    ta.addEventListener('keydown', ev => {
      if (!(ev.ctrlKey || ev.metaKey)) return;
      const k = ev.key.toLowerCase();
      if (k === 'b' || k === 'i' || k === 'k' || k === 'l') { ev.preventDefault(); ev.stopPropagation(); act[{ b: 'bold', i: 'italic', k: 'link', l: 'node' }[k]](); }
      if (k === 's' || k === 'enter') { ev.preventDefault(); ev.stopPropagation(); save(); }
    });
    const save = () => {
      const text = ta.value.replace(/\s+$/, '');
      if ((n.notes || '') === text) { core.closeModal(); return; }
      core.commit();
      n.notes = text; n.notesAt = new Date().toISOString();
      if (!text) { delete n.notes; delete n.notesAt; }
      core.afterModelChange(); core.renderInspector && core.renderInspector();
      if (S.level === 'technical' && window.SB.levels) window.SB.levels.renderTech(true);
      core.closeModal(); toast(text ? 'Notes saved.' : 'Notes deleted.', 'good');
    };
    $('#nt-save').onclick = save;
    $('#nt-cancel').onclick = core.closeModal;
    if ($('#nt-clear')) $('#nt-clear').onclick = () => { ta.value = ''; save(); };
  }
  // small inline prompt (window.prompt is not available in Electron)
  function prompt2(label, value) {
    const box = document.createElement('div');
    box.className = 'picker';
    box.innerHTML = `<div class="muted" style="padding:4px 4px 6px">${esc(label)}</div><input type="url" value="${esc(value)}"><div class="row" style="justify-content:flex-end;margin-top:6px"><button data-x="c">Cancel</button><button data-x="o" class="primary">Insert</button></div>`;
    const tb = $('#modalCard .notes-toolbar').getBoundingClientRect(), mc = $('#modalCard').getBoundingClientRect();
    box.style.left = (tb.left - mc.left + 160) + 'px'; box.style.top = (tb.bottom - mc.top + 4) + 'px';
    $('#modalCard').style.position = 'relative'; $('#modalCard').appendChild(box);
    const inp = box.querySelector('input'); inp.focus(); inp.select();
    return new Promise(res => {
      const done = v => { box.remove(); res(v); };
      box.querySelector('[data-x="c"]').onclick = () => done(null);
      box.querySelector('[data-x="o"]').onclick = () => done(inp.value.trim());
      inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); done(inp.value.trim()); } if (ev.key === 'Escape') { ev.stopPropagation(); done(null); } });
    }).then(v => { if (v && /^https?:\/\/\S+$/.test(v)) { const ta = $('#nt-text'); const a = ta.selectionStart, b = ta.selectionEnd, sel = ta.value.slice(a, b) || 'link text'; ta.setRangeText(`[${sel}](${v})`, a, b, 'end'); ta.dispatchEvent(new Event('input')); ta.focus(); } else if (v) toast('Please enter an address starting with https://', 'err'); return null; });
  }
  // component picker with filter
  function picker(ta, onPick) {
    const box = document.createElement('div');
    box.className = 'picker';
    const items = S.model.nodes.slice().sort((a, b) => a.label.localeCompare(b.label));
    box.innerHTML = `<input type="search" placeholder="Find component…"><div class="pk-list"></div>`;
    const tb = $('#modalCard .notes-toolbar').getBoundingClientRect(), mc = $('#modalCard').getBoundingClientRect();
    box.style.left = (tb.left - mc.left + 260) + 'px'; box.style.top = (tb.bottom - mc.top + 4) + 'px';
    $('#modalCard').style.position = 'relative'; $('#modalCard').appendChild(box);
    const inp = box.querySelector('input'), list = box.querySelector('.pk-list');
    let sel = 0, shown = [];
    const draw = () => {
      const q = inp.value.trim().toLowerCase();
      shown = items.filter(n => !q || n.label.toLowerCase().includes(q) || core.compOf(n).label.toLowerCase().includes(q)).slice(0, 40);
      sel = Math.min(sel, Math.max(0, shown.length - 1));
      list.innerHTML = shown.map((n, i) => `<button data-id="${esc(n.id)}" class="${i === sel ? 'on' : ''}">${core.I.tileHtml(core.compOf(n), 20)}<span>${esc(n.label)}</span><span class="muted" style="margin-left:auto;font-size:11px">${esc(core.compOf(n).label === n.label ? '' : core.compOf(n).label)}</span></button>`).join('') || '<div class="muted" style="padding:6px">No match</div>';
      list.querySelectorAll('[data-id]').forEach(b => b.onclick = () => { box.remove(); onPick(b.dataset.id); });
    };
    draw(); inp.focus();
    inp.addEventListener('input', () => { sel = 0; draw(); });
    inp.addEventListener('keydown', ev => {
      if (ev.key === 'ArrowDown') { sel = Math.min(shown.length - 1, sel + 1); draw(); ev.preventDefault(); }
      else if (ev.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); ev.preventDefault(); }
      else if (ev.key === 'Enter' && shown[sel]) { ev.preventDefault(); box.remove(); onPick(shown[sel].id); }
      else if (ev.key === 'Escape') { ev.stopPropagation(); box.remove(); ta.focus(); }
    });
  }

  // ------------------------------------------------------------------ repository export
  // Markdown files for docs/notes; node links point to the other note or to the technical description.
  function slugify(s) { return String(s).toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 60) || 'note'; }
  function ghAnchor(s) { return String(s).trim().toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-'); }
  function repoFiles(model) {
    const withNotes = model.nodes.filter(n => n.notes && n.notes.trim());
    if (!withNotes.length) return [];
    const names = new Map(), used = new Set();
    withNotes.forEach(n => { let f = slugify(n.label), i = 2; while (used.has(f)) f = slugify(n.label) + '-' + i++; used.add(f); names.set(n.id, f + '.md'); });
    const byId = id => model.nodes.find(x => x.id === id);
    const fixLinks = text => String(text)
      .replace(/\[([^\]]+)\]\(node:([A-Za-z0-9_-]+)\)/g, (m, label, id) => { const t = byId(id); if (!t) return label; return names.has(id) ? `[${label}](${names.get(id)})` : `[${label}](../technical-components.md#${ghAnchor(t.label)})`; })
      .replace(/\[\[([^\]]{1,80})\]\]/g, (m, label) => { const t = model.nodes.find(x => x.label.toLowerCase() === label.trim().toLowerCase()); if (!t) return label; return names.has(t.id) ? `[${label}](${names.get(t.id)})` : `[${label}](../technical-components.md#${ghAnchor(t.label)})`; });
    const files = withNotes.map(n => ({ path: `docs/notes/${names.get(n.id)}`, content: `# ${n.label}\n\n*${core.compOf(n).label}${n.notesAt ? ' · last edited ' + n.notesAt.slice(0, 10) : ''}*\n\n${fixLinks(n.notes)}\n` }));
    files.unshift({ path: 'docs/notes/README.md', content: `# Notes\n\n| Component | Type | Last edited |\n|---|---|---|\n${withNotes.map(n => `| [${n.label.replace(/\|/g, '\\|')}](${names.get(n.id)}) | ${core.compOf(n).label} | ${n.notesAt ? n.notesAt.slice(0, 10) : ''} |`).join('\n')}\n` });
    return files;
  }
  // repository copy of the project without notes (when notes export is off)
  function stripNotes(bundle) {
    const b = JSON.parse(JSON.stringify(bundle));
    (b.model && b.model.nodes || []).forEach(n => { delete n.notes; delete n.notesAt; });
    return b;
  }

  window.SB.notes = { open, render, bindLinks, repoFiles, stripNotes, inline };
})();
