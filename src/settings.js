// Settings dialog (sections: AI, appearance and language, integrations, search and data),
// the appearance (theme, font, language) and the AI status chip in the status bar.
'use strict';

(function () {
  const L = (x, v) => (window.SB && window.SB.i18n ? window.SB.i18n.t(x, v) : x);
  const SB = window.SB, core = SB.core;
  const { S, $, $$, esc, toast } = core;
  const AP_KEY = 'sbsim.appearance', TEST_KEY = 'sbsim.aiTest';

  // ------------------------------------------------------------------ appearance
  const THEMES = [
    { id: 'dark', name: 'Dark · Business', desc: 'The speedbrain look for everyday work.' },
    { id: 'light', name: 'Light', desc: 'Bright and calm, for daylight and printing.' },
    { id: 'glass', name: 'Light · high transparency', desc: 'Light with translucent panels.' },
    { id: 'present', name: 'Presentation · Live', desc: 'High contrast and larger text for projectors and screen sharing.' }
  ];
  const FONTS = [
    { id: 'plex', name: 'IBM Plex Sans (default)' }, { id: 'inter', name: 'Inter' }, { id: 'source', name: 'Source Sans 3' },
    { id: 'atkinson', name: 'Atkinson Hyperlegible (very legible)' }, { id: 'segoe', name: 'Segoe UI (Windows)' }, { id: 'system', name: 'System font' }
  ];
  const LANGS = [
    { id: 'en', name: 'English', ok: true }, { id: 'de', name: 'Deutsch', ok: true },
    { id: 'pl', name: 'Polski', ok: false }, { id: 'uk', name: 'Українська', ok: false }, { id: 'zh', name: '中文', ok: false }
  ];
  function applyAppearance(a) {
    const h = document.documentElement;
    if (a.theme && a.theme !== 'dark') h.setAttribute('data-theme', a.theme); else h.removeAttribute('data-theme');
    if (a.font && a.font !== 'plex') h.setAttribute('data-font', a.font); else h.removeAttribute('data-font');
    if (a.heading === 'sans') h.setAttribute('data-heading', 'sans'); else h.removeAttribute('data-heading');
    if (a.lang) h.lang = a.lang;
    try { localStorage.setItem(AP_KEY, JSON.stringify({ theme: a.theme, font: a.font, heading: a.heading, lang: a.lang })); } catch (e) { /* ignore */ }
    SB.bus.emit('appearance:changed', a);
  }
  const current = () => { try { return JSON.parse(localStorage.getItem(AP_KEY) || '{}'); } catch (e) { return {}; } };

  // ------------------------------------------------------------------ AI status
  const PROVIDER = { anthropic: 'Anthropic (Claude)', openai: 'OpenAI', azure: 'Azure OpenAI / Foundry', local: 'Local AI' };
  const DEFAULT_MODEL = { anthropic: 'claude-sonnet-5-5', openai: 'gpt-4o' };
  const sig = s => [s.provider || 'anthropic', s.provider === 'azure' ? (s.azureEndpoint || '') + '|' + (s.azureDeployment || '') + '|' + s.azureAuth : s.provider === 'local' ? (s.localUrl || '') + '|' + (s.model || '') : (s.model || '')].join('|');
  const lastTest = () => { try { return JSON.parse(localStorage.getItem(TEST_KEY) || 'null'); } catch (e) { return null; } };
  function aiState(s) {
    const t = lastTest(), same = t && t.sig === sig(s);
    if (!s.hasKey) return { cls: 'off', title: L('AI not connected'), line: L(s.provider === 'azure' ? 'Add an API key or choose Entra ID sign-in.' : s.provider === 'local' ? 'Enter the address of the local AI server and choose a model.' : 'Add an API key to use the agent, AI validate and the advisor.'), test: null };
    const model = s.provider === 'azure' ? (s.azureDeployment || L('no deployment set')) : (s.model || DEFAULT_MODEL[s.provider || 'anthropic'] + ' ' + L('(default)'));
    const auth = s.provider === 'local' ? `${L('Local server')} ${s.localUrl}` : L(s.provider === 'azure' && s.azureAuth === 'entra' ? 'Entra ID sign-in through the Azure CLI, no key stored' : 'API key stored, encrypted with Windows (DPAPI)');
    return {
      cls: same ? (t.ok ? 'ok' : 'fail') : 'warn',
      title: `${L(same && !t.ok ? 'Connection failed' : 'Connected')}: ${PROVIDER[s.provider || 'anthropic']}`,
      line: `${L('Model')} ${model} · ${auth}`, test: same ? t : null
    };
  }
  const when = iso => { const d = new Date(iso); return d.toLocaleDateString(document.documentElement.lang || 'en', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString(document.documentElement.lang || 'en', { hour: '2-digit', minute: '2-digit' }); };
  function statusHtml(s) {
    const a = aiState(s);
    const t = a.test;
    return `<div class="ai-status ${a.cls}"><span class="ai-dot"></span><div class="ai-status-text"><b>${esc(a.title)}</b><div>${esc(a.line)}</div>
      <div class="ai-test">${t ? `${L('Last test')} ${when(t.at)}: ${t.ok ? `<span class="ok">${L('works')}</span> · ${(t.ms / 1000).toFixed(1)} s` : `<span class="fail">${L('failed')}</span> · ${esc(t.message || '')}`}` : s.hasKey ? L('Not tested yet with these settings.') : ''}</div></div>
      <button id="s-test">Test connection</button></div>`;
  }
  async function refreshChip() {
    const chip = $('#aiChip'); if (!chip) return;
    let s; try { s = await window.host.getSettings(); } catch (e) { return; }
    S.settings = s;
    const a = aiState(s);
    chip.className = 'ai-chip ' + a.cls;
    const name = { anthropic: 'Claude', openai: 'OpenAI', azure: 'Azure OpenAI', local: L('local') + (s.model ? ' · ' + s.model : '') }[s.provider || 'anthropic'];
    chip.innerHTML = `<span class="ai-dot"></span>${s.hasKey ? L('AI') + ': ' + esc(name) : L('AI off')}`;
    chip.title = `${a.title}\n${a.line}${a.test ? '\n' + L('Last test') + ': ' + L(a.test.ok ? 'works' : 'failed') : ''}\n${L('Click: AI settings')}`;
  }

  // ------------------------------------------------------------------ dialog
  const SECTIONS = [['ai', 'AI and agent'], ['voice', 'Voice input'], ['net', 'Network and proxy'], ['look', 'Appearance and language'], ['int', 'Integrations'], ['data', 'Search and data']];
  async function open(section) {
    const s = await window.host.getSettings();
    const saved = { theme: s.theme, font: s.font, heading: s.heading, lang: s.lang };
    let look = Object.assign({}, saved);
    unsaved = saved;
    const card = $('#modalCard');
    card.className = 'modal-card xwide settings-card';
    card.innerHTML = `<h2>Settings</h2>
      <div class="set-wrap"><nav class="set-nav">${SECTIONS.map(([k, l]) => `<button data-sec="${k}">${esc(l)}</button>`).join('')}</nav><div class="set-body">

      <section data-sec-body="ai">
        <div id="s-status">${statusHtml(s)}</div>
        <div id="s-testres"></div>
        <div class="grid2"><div class="field"><label>AI provider</label><select id="s-provider"><option value="anthropic">Anthropic (Claude)</option><option value="openai">OpenAI</option><option value="azure">Azure OpenAI / Foundry</option><option value="local">Local AI (Ollama, LM Studio, vLLM …)</option></select></div>
        <div class="field"><label id="s-modellabel">Model (optional)</label><div class="row" style="margin:0"><input id="s-model" type="text" list="s-modellist" placeholder="default: claude-sonnet-5-5 / gpt-4o" value="${esc(s.model || '')}" style="flex:1"><button id="s-loadmodels" style="display:none" title="Ask the local server which models it has">Load models</button></div><datalist id="s-modellist"></datalist></div></div>
        <div id="s-local">
          <div class="grid2"><div class="field"><label>Address of the local AI server (OpenAI-compatible)</label><input id="s-localurl" type="text" value="${esc(s.localUrl || 'http://localhost:11434/v1')}" placeholder="http://localhost:11434/v1"></div>
          <div class="field"><label>API key of the server (optional) ${s.hasLocalKey ? '<span class="key-chip">stored · encrypted</span>' : ''}</label><input id="s-localkey" type="password" autocomplete="off" placeholder="${s.hasLocalKey ? 'Paste a new key to replace the stored one' : 'only if the server asks for one'}"></div></div>
          <div class="check"><span>Connect directly, not through the company proxy (local PC or LAN)</span><label class="switch"><input type="checkbox" id="s-localdirect" ${s.localDirect !== false ? 'checked' : ''}><span></span></label></div>
          <div class="muted" style="margin:6px 0 2px;line-height:1.5" data-noi18n>Ollama <code>http://localhost:11434/v1</code> · LM Studio <code>http://localhost:1234/v1</code> · vLLM, llama.cpp, LocalAI <code>http://&lt;host&gt;:8000/v1</code></div>
          <div class="muted" style="margin:0 0 10px;line-height:1.5">The agents send long prompts and expect JSON: give the model a context window of at least 32k tokens (in Ollama with OLLAMA_CONTEXT_LENGTH=32768) and use a model of about 14B parameters or larger (Qwen, Llama 3.1 or newer, Mistral). Nothing leaves your network.</div>
        </div>
        <div id="s-cache">
          <div class="check"><span>Prompt caching: the instructions and the earlier turns of a conversation are read from Anthropic's cache (faster, cached input costs a tenth or less)</span><label class="switch"><input type="checkbox" id="s-pcache" ${s.promptCache !== false ? 'checked' : ''}><span></span></label></div>
          <div class="grid2" id="s-pcacheopts"><div class="field"><label>Keep in the cache</label><select id="s-pcachettl"><option value="5m">5 minutes after the last use (writing costs 1.25×)</option><option value="1h">1 hour after the last use (writing costs 2×)</option></select></div>
          <div class="field"><label>This session</label><div id="s-pcachestat" class="muted" style="padding-top:6px;line-height:1.5">–</div></div></div>
        </div>
        <div id="s-azure">
          <div class="field"><label>Sign-in</label><select id="s-azauth"><option value="entra">Entra ID with your Azure CLI sign-in (no key stored)</option><option value="key">API key</option></select></div>
          <div class="grid2"><div class="field"><label>Azure endpoint</label><input id="s-endpoint" type="text" placeholder="https://<resource>.openai.azure.com" value="${esc(s.azureEndpoint || '')}"></div>
          <div class="field"><label>Deployment name</label><input id="s-deploy" type="text" value="${esc(s.azureDeployment || '')}"></div></div>
          <div class="field"><label>API version</label><input id="s-apiver" type="text" value="${esc(s.azureApiVersion || '2024-10-21')}"></div>
          <div class="muted" style="margin:-2px 0 10px">Already have a model deployed in your subscription? Pick it with <button class="linkbtn" id="s-azcheck2">Check Azure connection…</button></div>
        </div>
        <div class="field" id="s-keyfield"><label>API key ${s.hasApiKey ? '<span class="key-chip">stored · encrypted</span>' : '<span class="key-chip none">no key stored</span>'}</label>
          <div class="row" style="margin:0"><input id="s-key" type="password" placeholder="${s.hasApiKey ? 'Paste a new key to replace the stored one' : 'Paste your key'}" autocomplete="off">${s.hasApiKey ? '<button id="s-clear" class="danger">Remove key</button>' : ''}</div></div>
        <div class="muted">Keys are encrypted with Windows (DPAPI via Electron safeStorage), used only by the app's main process and never written to project files.</div>
      </section>

      <section data-sec-body="voice">
        <div class="section-title">Voice input (speech to text)</div>
        <div class="muted" style="margin-bottom:8px;line-height:1.5">Talk to the AI desk and the project agent instead of typing: the microphone button next to the input (or Ctrl+M) records, Whisper turns it into text locally on this computer. Nothing is spoken back. The model is downloaded once from Hugging Face.</div>
        <label class="check"><input id="s-voice" type="checkbox" ${s.voiceInput ? 'checked' : ''}> Show the microphone button in the chat inputs</label>
        <div class="grid2" style="margin-top:8px"><div class="field"><label>Speech model (multilingual)</label><select id="s-sttmodel"><option value="Xenova/whisper-base">Whisper base · about 80 MB · fast</option><option value="Xenova/whisper-small">Whisper small · about 250 MB · more accurate</option><option value="onnx-community/whisper-large-v3-turbo">Whisper large-v3 turbo · about 1 GB · best, slower</option></select></div>
        <div class="field"><label>Language</label><select id="s-sttlang"><option value="auto">Detect automatically</option><option value="de">Deutsch</option><option value="en">English</option><option value="uk">Українська</option><option value="pl">Polski</option><option value="fr">Français</option><option value="es">Español</option><option value="it">Italiano</option><option value="nl">Nederlands</option><option value="pt">Português</option><option value="ru">Русский</option><option value="tr">Türkçe</option><option value="zh">中文</option><option value="ja">日本語</option><option value="cs">Čeština</option><option value="sv">Svenska</option><option value="da">Dansk</option><option value="fi">Suomi</option><option value="hu">Magyar</option><option value="ro">Română</option></select></div></div>
        <label class="check"><input id="s-sttsend" type="checkbox" ${s.sttAutoSend ? 'checked' : ''}> Send the message right after speaking (otherwise the text waits in the input for a check)</label>
        <div class="row" style="align-items:center;margin-top:10px"><button id="s-sttprep">Download / load model now</button><button id="s-sttdel">Remove model</button><span class="muted" id="s-sttstate">–</span></div>
        <div class="muted" style="margin-top:8px;line-height:1.5">Whisper is MIT-licensed (OpenAI); the ONNX conversions come from the Transformers.js community. If Windows blocks the microphone: Settings › Privacy & security › Microphone › allow desktop apps.</div>
      </section>

      <section data-sec-body="net">
        <div class="section-title">Proxy</div>
        <div class="muted" style="margin-bottom:10px;line-height:1.5">Every connection of the app (AI providers, GitHub, the search model from Hugging Face, git and the Azure CLI) uses this proxy. Company certificates in the Windows certificate store are trusted, and signing in at the proxy with your Windows account (Kerberos, NTLM) works by itself.</div>
        <div class="field"><label>Proxy</label><select id="s-pmode"><option value="system">Windows proxy settings (recommended, incl. automatic configuration)</option><option value="pac">Configuration script (PAC address)</option><option value="manual">Manual proxy</option><option value="direct">No proxy</option></select></div>
        <div id="s-ppac" class="field"><label>Address of the configuration script</label><input id="s-pacurl" type="text" placeholder="http://proxy.company.com/proxy.pac"></div>
        <div id="s-pman"><div class="grid2"><div class="field"><label>Proxy address</label><input id="s-pserver" type="text" placeholder="proxy.company.com:8080"></div>
          <div class="field"><label>Exceptions (no proxy)</label><input id="s-pbypass" type="text" placeholder="*.company.com, 10.*, gpu-box"></div></div></div>
        <div id="s-pauth"><div class="grid2"><div class="field"><label>User name (only if the proxy asks for one)</label><input id="s-puser" type="text" autocomplete="off"></div>
          <div class="field"><label>Password <span id="s-ppwchip"></span></label><input id="s-ppass" type="password" autocomplete="off"></div></div></div>
        <div class="row" style="margin-top:6px"><button id="s-ntest">Save and test connections</button><span id="s-nenv" class="muted" style="align-self:center"></span></div>
        <div id="s-nres" style="margin-top:10px"></div>
      </section>

      <section data-sec-body="look">
        <div class="section-title">Theme</div>
        <div class="theme-cards">${THEMES.map(t => `<button class="theme-card" data-theme-id="${t.id}"><div class="tc-prev tc-${t.id}"><i></i><i></i></div><b>${esc(t.name)}</b><small>${esc(t.desc)}</small></button>`).join('')}</div>
        <div class="section-title">Font</div>
        <div class="grid2"><div class="field"><label>Text</label><select id="s-font">${FONTS.map(f => `<option value="${f.id}">${esc(f.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Headings</label><select id="s-heading"><option value="serif">Literata (serif)</option><option value="sans">Same as the text font</option></select></div></div>
        <div class="font-sample"><span class="serif" style="font-size:17px">Design it, break it, fix it</span> · <span>Hybrid RAG chatbot with private endpoints, 41 components, p95 3.5 s, Ölprüfung äöü ß</span></div>
        <div class="section-title">Language</div>
        <div class="field"><label>User interface</label><select id="s-lang">${LANGS.map(l => `<option value="${l.id}" ${l.ok ? '' : 'disabled'}>${esc(l.name)}${l.ok ? '' : ' (planned)'}</option>`).join('')}</select></div>
        <div class="muted" style="margin:-4px 0 8px">The window reloads to switch the language; open tabs stay open. In this version, generated documents (arc42, technical sheets, exports), the handbook, security findings and simulation steps stay in English.</div>
        <div class="section-title">Display</div>
        <div class="row" style="align-items:center"><label for="s-zoom" style="min-width:90px">UI zoom</label><input id="s-zoom" type="range" min="50" max="300" step="5" value="${Math.round((s.uiZoom || 1) * 100)}" style="flex:1"><span id="s-zoomv" style="min-width:52px;text-align:right">${Math.round((s.uiZoom || 1) * 100)} %</span><button id="s-zoomauto" title="Pick a zoom from the screen size">Auto</button></div>
        <div class="muted" style="margin:4px 0 8px">Also: Ctrl + mouse wheel, Ctrl + / Ctrl − / Ctrl 0. Drag the edges of the side panels to make them wider (double-click resets).</div>
      </section>

      <section data-sec-body="int">
        <div class="section-title">GitHub (online repositories)</div>
        <div class="grid2"><div class="field"><label>Owner / organisation</label><input id="s-ghowner" type="text" placeholder="e.g. speed-brain-ai" value="${esc(s.githubOwner || '')}"></div>
        <div class="field"><label>Personal access token ${s.hasGithubToken ? '<span class="key-chip">stored · encrypted</span>' : ''}</label><input id="s-ghtoken" type="password" placeholder="${s.hasGithubToken ? 'Paste a new token to replace the stored one' : 'fine-grained token: repo create + contents'}"></div></div>
        <div class="section-title">Azure CLI deployment defaults <span class="spacer"></span><button class="linkbtn" id="s-azcheck">Check Azure connection…</button></div>
        <div class="grid2"><div class="field"><label>Subscription ID (optional)</label><input id="s-azsub" type="text" value="${esc(s.azSubscription || '')}"></div>
        <div class="field"><label>Resource group</label><input id="s-azrg" type="text" value="${esc(s.azResourceGroup || 'rg-sbsim-demo')}"></div>
        <div class="field"><label>Location</label><input id="s-azloc" type="text" value="${esc(s.azLocation || 'germanywestcentral')}"></div>
        <div class="field"><label>Deployment stack name</label><input id="s-azstack" type="text" value="${esc(s.azStack || 'stack-sbsim')}"></div></div>
      </section>

      <section data-sec-body="data">
        <div class="section-title">Project folders</div>
        <div class="muted" style="margin-bottom:8px;line-height:1.5">Every project has a folder for notes, documents, e-mails and whiteboards; it is also its repository. New projects get a folder here, named after the repository.</div>
        <div class="row" style="align-items:center"><input id="s-projroot" type="text" readonly value="${esc(s.projectsRoot || '')}" style="flex:1" title="${esc(s.projectsRoot || '')}"><button id="s-projpick">Change…</button><button id="s-projdef" title="Back to Documents\\BreachLab\\Projects">Default</button><button id="s-projopen" title="Open in Explorer">Open</button></div>
        <div class="section-title">Search</div>
        <label class="check"><input id="s-semantic" type="checkbox" ${s.semanticSearch ? 'checked' : ''}> Semantic search with BGE-M3 (multilingual, runs locally; one-time download of about 570 MB)</label>
        <div class="field" style="margin-top:8px"><label>Model source (Hugging Face repository)</label><input id="s-embmodel" type="text" value="${esc(s.embedModel || '')}" placeholder="speed-brain-ai/bge-m3-onnx"></div>
        <div class="muted" style="margin:-4px 0 8px">If this repository does not exist yet, BreachLab loads the original conversion <code>Xenova/bge-m3</code> instead. BGE-M3 is MIT-licensed (BAAI).</div>
        <div class="row" style="align-items:center;margin-top:6px"><button id="s-semprep">Download / load model now</button><span class="muted" id="s-semstate">–</span></div>
        <div class="section-title">Notes</div>
        <label class="check"><input id="s-notesrepo" type="checkbox" ${s.notesToRepo ? 'checked' : ''}> Export notes to the repository (docs/notes/*.md) when creating or syncing a local / GitHub repository</label>
        <div class="muted" style="margin:4px 0 8px">Off: notes stay in the app and are removed from the repository copy of the project file. Mind public repositories.</div>
        <div class="section-title">Icons</div>
        <div class="muted" style="margin-bottom:8px">Optional: download Microsoft's official Azure architecture icons (SVG) and choose the folder. Matching icons replace the built-in glyphs.</div>
        <div class="row"><button id="s-icons">Choose icon pack folder…</button><span class="muted" style="align-self:center">${esc(s.iconFolder || 'none')}</span></div>
      </section>
      </div></div>
      <div class="actions"><button id="s-cancel">Cancel</button><button id="s-save" class="primary">Save</button></div>`;
    $('#modal').classList.remove('hidden');

    // web demo (Hugging Face Space): AI providers, Azure, GitHub and the local search model belong to the desktop client
    if (window.host.isWebDemo) {
      const lock = `<div class="demo-lock"><b>${L('Desktop client only')}</b> ${L('AI providers, the Azure CLI, Git repositories and the local search model run in the Windows client. The web demo runs every simulation.')} <button class="linkbtn" data-demo-dl>${L('Download BreachLab')}</button></div>`;
      ['ai', 'net', 'int'].forEach(k => { const sec = card.querySelector(`[data-sec-body="${k}"]`); if (sec) { sec.insertAdjacentHTML('afterbegin', lock); sec.querySelectorAll('input, select, textarea, button:not([data-demo-dl])').forEach(x => { x.disabled = true; }); } });
      ['#s-semantic', '#s-embmodel', '#s-semprep'].forEach(id => { const x = card.querySelector(id); if (x) x.disabled = true; });
      const dsec = card.querySelector('[data-sec-body="data"]'); if (dsec) dsec.insertAdjacentHTML('afterbegin', lock);
      card.querySelectorAll('[data-demo-dl]').forEach(b => { b.onclick = () => window.SB.demo && window.SB.demo.download(); });
    }
    const show = k => { $$('#modalCard [data-sec]').forEach(b => b.classList.toggle('on', b.dataset.sec === k)); $$('#modalCard [data-sec-body]').forEach(b => { b.hidden = b.dataset.secBody !== k; }); };
    show(SECTIONS.some(x => x[0] === section) ? section : 'ai');
    $$('#modalCard [data-sec]').forEach(b => b.onclick = () => show(b.dataset.sec));

    // AI
    $('#s-provider').value = s.provider || 'anthropic';
    $('#s-azauth').value = s.azureAuth === 'entra' ? 'entra' : 'key';
    const toggleAz = () => {
      const pv = $('#s-provider').value, az = pv === 'azure', local = pv === 'local';
      $('#s-azure').style.display = az ? '' : 'none';
      $('#s-local').style.display = local ? '' : 'none';
      $('#s-cache').style.display = pv === 'anthropic' ? '' : 'none';
      $('#s-keyfield').style.display = local || (az && $('#s-azauth').value === 'entra') ? 'none' : '';
      $('#s-loadmodels').style.display = local ? '' : 'none';
      $('#s-modellabel').textContent = L(local ? 'Model (required)' : 'Model (optional)');
      $('#s-model').placeholder = local ? 'qwen2.5:14b' : 'default: claude-sonnet-5-5 / gpt-4o';
    };
    // prompt caching (Anthropic): settings and the numbers of this session
    $('#s-pcachettl').value = s.promptCacheTtl === '1h' ? '1h' : '5m';
    const pcacheToggle = () => { $('#s-pcacheopts').style.opacity = $('#s-pcache').checked ? '' : '.5'; };
    $('#s-pcache').onchange = pcacheToggle; pcacheToggle();
    const cacheStat = async () => {
      const u = window.host.llmUsage ? await window.host.llmUsage().catch(() => null) : null;
      const box = $('#s-pcachestat'); if (!box) return;
      if (!u || !u.requests) { box.textContent = L('No requests to Anthropic yet.'); return; }
      const written = u.cacheWrite5m + u.cacheWrite1h, total = u.input + u.cacheRead + written;
      const m = String(u.model || '');
      const read = /fable-5-[12]|mythos-5-[12]/.test(m) ? 0.025 : /(opus|sonnet)-5-5/.test(m) ? 0.05 : 0.1;
      const cost = total ? (u.input + u.cacheRead * read + u.cacheWrite5m * 1.25 + u.cacheWrite1h * 2) / total : 1;
      box.innerHTML = esc(L('{n} requests · {p} % of the input tokens from the cache · input cost about {c} % of the price without caching', { n: u.requests, p: total ? Math.round(u.cacheRead / total * 100) : 0, c: Math.round(cost * 100) }))
        + (u.cacheRefused ? '<br>' + esc(L('The API refused caching; requests run without it until you change this setting.')) : '');
    };
    cacheStat();
    // local AI: the models the server has
    $('#s-loadmodels').onclick = async () => {
      const b = $('#s-loadmodels'); b.disabled = true; b.textContent = L('Loading…');
      const r = await window.host.localModels({ url: $('#s-localurl').value.trim(), direct: $('#s-localdirect').checked }).catch(e => ({ ok: false, error: e.message }));
      b.disabled = false; b.textContent = L('Load models');
      if (!r.ok) { $('#s-testres').innerHTML = `<div class="test-res fail"><b>${esc(L('The local server did not answer.'))}</b> ${esc(r.error || '')}</div>`; return; }
      $('#s-modellist').innerHTML = r.models.map(m => `<option value="${esc(m)}">`).join('');
      $('#s-testres').innerHTML = `<div class="test-res ok">${esc(L('{n} models on the server', { n: r.models.length }))}: <code>${esc(r.models.slice(0, 12).join(', '))}</code></div>`;
      if (!$('#s-model').value.trim() && r.models.length) $('#s-model').value = r.models[0];
      $('#s-model').focus();
    };
    toggleAz(); $('#s-provider').addEventListener('change', toggleAz); $('#s-azauth').addEventListener('change', toggleAz);
    ['#s-azcheck', '#s-azcheck2'].forEach(id => { $(id).onclick = () => { core.closeModal(); core.runAct('azcheck'); }; });
    const collect = () => {
      const p = { provider: $('#s-provider').value, model: $('#s-model').value.trim(), azureEndpoint: $('#s-endpoint').value.trim(), azureDeployment: $('#s-deploy').value.trim(), azureApiVersion: $('#s-apiver').value.trim(), azureAuth: $('#s-azauth').value, githubOwner: $('#s-ghowner').value.trim(), azSubscription: $('#s-azsub').value.trim(), azResourceGroup: $('#s-azrg').value.trim(), azLocation: $('#s-azloc').value.trim(), azStack: $('#s-azstack').value.trim(), embedModel: $('#s-embmodel').value.trim() };
      p.localUrl = $('#s-localurl').value.trim(); p.localDirect = $('#s-localdirect').checked;
      p.promptCache = $('#s-pcache').checked; p.promptCacheTtl = $('#s-pcachettl').value;
      const lk = $('#s-localkey').value.trim(); if (lk) p.localKey = lk;
      const k = $('#s-key').value.trim(); if (k) p.apiKey = k;
      const g = $('#s-ghtoken').value.trim(); if (g) p.githubToken = g;
      return p;
    };
    const bindTest = () => { const b = $('#s-test'); if (b) b.onclick = test; };
    async function test() {
      await window.host.setSettings(collect());
      $('#s-key').value = '';
      const st = await window.host.getSettings();
      const b = $('#s-test'); b.disabled = true; b.textContent = 'Testing…';
      const box = $('#s-testres');
      box.innerHTML = '<div class="test-res run">Sending a short test message to the model…</div>';
      const t0 = performance.now();
      let res;
      try {
        const r = await window.host.llm('Reply with the JSON object {"ok":true} only.', 'ping', 50);
        res = { ok: true, ms: Math.round(performance.now() - t0), reply: String(r).slice(0, 120) };
      } catch (err) { res = { ok: false, ms: Math.round(performance.now() - t0), message: String(err.message || err).slice(0, 300) }; }
      res.at = new Date().toISOString(); res.sig = sig(st); res.provider = st.provider;
      try { localStorage.setItem(TEST_KEY, JSON.stringify(res)); } catch (e) { /* ignore */ }
      box.innerHTML = res.ok
        ? `<div class="test-res ok"><b>Connection works.</b> ${esc(PROVIDER[st.provider])} answered in ${(res.ms / 1000).toFixed(1)} s: <code>${esc(res.reply)}</code></div>`
        : `<div class="test-res fail"><b>Connection failed.</b> ${esc(res.message)}${/401|invalid.*key|authentication/i.test(res.message) ? '<br>Check the API key: paste it again and test once more.' : st.provider === 'local' && /ECONNREFUSED|ERR_CONNECTION_REFUSED|did not answer|Nobody answers/i.test(res.message) ? '<br>' + esc(L('Is the local AI server running? Ollama: start it with "ollama serve".')) : /ENOTFOUND|fetch failed|network|ECONN|ERR_|proxy|certificate/i.test(res.message) ? '<br>' + esc(L('The PC could not reach the provider: check the internet connection and Settings → Network and proxy.')) : ''}</div>`;
      $('#s-status').innerHTML = statusHtml(st); bindTest(); cacheStat();
      $('#s-keyfield label').innerHTML = `API key ${st.hasApiKey ? '<span class="key-chip">stored · encrypted</span>' : '<span class="key-chip none">no key stored</span>'}`;
      refreshChip();
    }
    bindTest();
    if ($('#s-clear')) $('#s-clear').onclick = async () => { await window.host.setSettings({ apiKey: '' }); try { localStorage.removeItem(TEST_KEY); } catch (e) { /* ignore */ } toast('API key removed.'); refreshChip(); open('ai'); };

    // appearance: themes and fonts preview at once; Cancel restores them
    const mark = () => { $$('#modalCard [data-theme-id]').forEach(b => b.classList.toggle('on', b.dataset.themeId === (look.theme || 'dark'))); };
    mark();
    $$('#modalCard [data-theme-id]').forEach(b => b.onclick = () => { look.theme = b.dataset.themeId; applyAppearance(look); mark(); });
    $('#s-font').value = s.font || 'plex'; $('#s-heading').value = s.heading || 'serif'; $('#s-lang').value = s.lang || 'en';
    $('#s-font').onchange = () => { look.font = $('#s-font').value; applyAppearance(look); };
    $('#s-heading').onchange = () => { look.heading = $('#s-heading').value; applyAppearance(look); };
    const zv = () => { $('#s-zoomv').textContent = $('#s-zoom').value + ' %'; };
    $('#s-zoom').addEventListener('input', zv);
    $('#s-zoom').addEventListener('change', async () => { const f = await window.SB.host.uiZoom(Number($('#s-zoom').value) / 100); $('#s-zoom').value = Math.round(f * 100); zv(); });
    $('#s-zoomauto').onclick = async () => { const f = await window.SB.host.uiZoom('reset'); $('#s-zoom').value = Math.round(f * 100); zv(); };

    // voice input
    $('#s-sttmodel').value = s.sttModel || 'Xenova/whisper-base'; $('#s-sttlang').value = s.sttLanguage || 'auto';
    const stt = window.host.stt;
    const sttLine = st => { const el = $('#s-sttstate'); if (el && st) el.textContent = `${st.state}${st.message ? ': ' + st.message : ''}${st.downloaded != null && st.state === 'off' ? (st.downloaded ? ' · downloaded' : ' · not downloaded') : ''}`; };
    if (!stt) { ['#s-voice', '#s-sttmodel', '#s-sttlang', '#s-sttsend', '#s-sttprep', '#s-sttdel'].forEach(x => { $(x).disabled = true; }); $('#s-sttstate').textContent = 'Voice input needs the desktop app.'; }
    else {
      stt.status().then(sttLine).catch(() => {});
      stt.onState(sttLine);
      const pick = async () => { await window.host.setSettings({ sttModel: $('#s-sttmodel').value }); sttLine(await stt.status()); };
      $('#s-sttmodel').onchange = pick;
      $('#s-sttprep').onclick = async () => { $('#s-sttprep').disabled = true; await pick(); try { sttLine(await stt.prepare()); } catch (e) { sttLine({ state: 'error', message: e.message }); } $('#s-sttprep').disabled = false; };
      $('#s-sttdel').onclick = async () => { await pick(); if (!confirm('Remove the downloaded speech model from this computer? It is downloaded again the next time you use voice input.')) return; try { sttLine(await stt.remove()); } catch (e) { sttLine({ state: 'error', message: e.message }); } };
    }

    // search and data
    const semLine = st => { const el = $('#s-semstate'); if (el && st) el.textContent = `${st.state}${st.message ? ': ' + st.message : ''}${st.cached != null ? ` · ${st.cached} cached vectors` : ''}`; };
    window.SB.host.searchStatus().then(semLine).catch(() => {});
    window.SB.host.onSearchState(semLine);
    $('#s-semprep').onclick = async () => { $('#s-semprep').disabled = true; await window.host.setSettings({ embedModel: $('#s-embmodel').value.trim() }); try { semLine(await window.SB.host.searchPrepare()); } catch (e) { semLine({ state: 'error', message: e.message }); } $('#s-semprep').disabled = false; };
    // projects root (folders.js): chosen in a dialog of the main process
    if ($('#s-projpick')) {
      const pf = window.host.pf;
      if (!pf) { ['#s-projpick', '#s-projdef', '#s-projopen'].forEach(x => { $(x).disabled = true; }); $('#s-projroot').value = 'Windows client only'; }
      else {
        $('#s-projpick').onclick = async () => { const r = await pf.setRoot(false); if (r) $('#s-projroot').value = r; };
        $('#s-projdef').onclick = async () => { $('#s-projroot').value = await pf.setRoot(true); };
        $('#s-projopen').onclick = () => window.host.openPath($('#s-projroot').value);
      }
    }
    $('#s-icons').onclick = async () => { const files = await window.host.pickIconFolder(); if (files) { const n = core.I.applyIconPack(files); toast(`Icon pack loaded: ${n} components matched.`, 'good'); core.rebuildIcons(); core.closeModal(); } };

    // network and proxy (network.js)
    const netOk = !!window.host.netGet;
    const pmodeToggle = () => { const m = $('#s-pmode').value; $('#s-ppac').style.display = m === 'pac' ? '' : 'none'; $('#s-pman').style.display = m === 'manual' ? '' : 'none'; $('#s-pauth').style.display = m === 'direct' ? 'none' : ''; };
    const netCollect = () => {
      const o = { mode: $('#s-pmode').value, server: $('#s-pserver').value.trim(), bypass: $('#s-pbypass').value.trim(), pac: $('#s-pacurl').value.trim(), user: $('#s-puser').value.trim() };
      const pw = $('#s-ppass').value; if (pw) o.password = pw; else if (!o.user) o.password = '';
      return o;
    };
    if (netOk) {
      const n = await window.host.netGet();
      $('#s-pmode').value = n.mode; $('#s-pserver').value = n.server; $('#s-pbypass').value = n.bypass; $('#s-pacurl').value = n.pac; $('#s-puser').value = n.user;
      $('#s-ppwchip').innerHTML = n.hasPassword ? `<span class="key-chip">${esc(L('stored · encrypted'))}</span>` : '';
      $('#s-ppass').placeholder = n.hasPassword ? L('Enter a new password to replace the stored one') : '';
      $('#s-nenv').textContent = n.envProxy ? L('git and Azure CLI use {p}', { p: n.envProxy }) : '';
      pmodeToggle(); $('#s-pmode').onchange = pmodeToggle;
      $('#s-ntest').onclick = async () => {
        const b = $('#s-ntest'); b.disabled = true;
        const box = $('#s-nres');
        try { await window.host.netSet(netCollect()); $('#s-ppass').value = ''; }
        catch (e) { box.innerHTML = `<div class="test-res fail">${esc(e.message)}</div>`; b.disabled = false; return; }
        await window.host.setSettings(collect());
        box.innerHTML = `<div class="test-res run">${esc(L('Testing the connections…'))}</div>`;
        const st = await window.host.getSettings();
        const ai = st.provider === 'local' ? { name: L('Local AI server'), url: (st.localUrl || 'http://localhost:11434/v1') + '/models', local: st.localDirect !== false }
          : st.provider === 'azure' ? (st.azureEndpoint ? { name: 'Azure OpenAI', url: st.azureEndpoint.replace(/\/+$/, '') + '/' } : null)
          : st.provider === 'openai' ? { name: 'OpenAI', url: 'https://api.openai.com/v1/models' } : { name: 'Anthropic', url: 'https://api.anthropic.com/v1/models' };
        const targets = [ai, { name: 'GitHub', url: 'https://api.github.com/' }, { name: L('Hugging Face (search model)'), url: 'https://huggingface.co/api/models/' + (st.embedModel || 'Xenova/bge-m3') }, { name: 'Azure', url: 'https://management.azure.com/' }].filter(Boolean);
        const res = await window.host.netTest(targets).catch(e => [{ name: 'Test', ok: false, error: e.message }]);
        const n2 = await window.host.netGet();
        $('#s-nenv').textContent = n2.envProxy ? L('git and Azure CLI use {p}', { p: n2.envProxy }) : '';
        box.innerHTML = `<table class="t net-res"><tr><th>${esc(L('Service'))}</th><th>${esc(L('Route'))}</th><th>${esc(L('Result'))}</th></tr>${res.map(r => `<tr><td><b>${esc(r.name)}</b><div class="muted" data-noi18n>${esc(r.url)}</div></td><td>${esc(r.via === 'direct' ? L('direct') : r.via === 'direct (local)' ? L('direct (local server)') : r.via || '')}</td><td>${r.ok && r.status !== 407 ? `<span class="ok">${esc(L('reachable'))}</span> · HTTP ${r.status} · ${r.ms} ms` : `<span class="fail">${esc(L('not reachable'))}</span> · ${esc(r.status === 407 ? L(r.signIn ? 'The proxy did not accept user name and password.' : 'The proxy asks for a sign-in. Enter user name and password.') : (r.hint || r.error || ''))}${r.hint && r.error ? `<div class="muted" data-noi18n>${esc(r.error)}</div>` : ''}`}</td></tr>`).join('')}</table>
          <div class="muted" style="margin-top:6px">${esc(L('Any HTTP answer (also 401 or 404) means the service is reachable; the sign-in with key or token comes later.'))}</div>`;
        b.disabled = false;
      };
    } else { $$('#modalCard [data-sec-body="net"] input, #modalCard [data-sec-body="net"] select, #modalCard [data-sec-body="net"] button').forEach(x => { x.disabled = true; }); }

    $('#s-cancel').onclick = () => core.closeModal();
    $('#s-save').onclick = async () => {
      const lang = $('#s-lang').value;
      look = Object.assign(look, { font: $('#s-font').value, heading: $('#s-heading').value });
      unsaved = null;
      if (netOk) { try { await window.host.netSet(netCollect()); } catch (e) { toast(e.message, 'err'); open('net'); return; } }
      await window.host.setSettings(Object.assign(collect(), { voiceInput: $('#s-voice').checked, sttModel: $('#s-sttmodel').value, sttLanguage: $('#s-sttlang').value, sttAutoSend: $('#s-sttsend').checked, notesToRepo: $('#s-notesrepo').checked, semanticSearch: $('#s-semantic').checked, theme: look.theme || 'dark', font: look.font, heading: look.heading, lang }));
      applyAppearance(Object.assign({}, look, { lang }));
      core.closeModal(); refreshChip();
      SB.bus.emit('settings:changed');
      if (lang !== (saved.lang || 'en')) {
        // the window reloads in the new language; projects are saved and tabs come back
        try { await SB.project.saveNow(); if (SB.tabs) SB.tabs.persistNow(); } catch (e) { /* ignore */ }
        if (window.host.reloadUi) window.host.reloadUi(); else location.reload();
        return;
      }
      toast('Settings saved.', 'good');
    };
  }

  // the modal can also be closed by clicking outside or with Esc: an unsaved theme preview is undone then
  let unsaved = null;
  new MutationObserver(() => {
    if ($('#modal').classList.contains('hidden') && unsaved) { const a = unsaved; unsaved = null; applyAppearance(a); }
  }).observe($('#modal'), { attributes: true, attributeFilter: ['class'] });

  // ------------------------------------------------------------------ start-up
  (async () => {
    // the settings file is the source of truth; the local copy only avoids a flash at start
    try {
      const s = await window.host.getSettings();
      const c = current();
      const a = { theme: s.theme || 'dark', font: s.font || 'plex', heading: s.heading || 'serif', lang: s.lang || 'en' };
      if (c.theme !== a.theme || c.font !== a.font || c.heading !== a.heading || c.lang !== a.lang) applyAppearance(a);
      // the dictionary is chosen before the first paint from the local copy; reload once if the settings file says otherwise
      if (SB.i18n && SB.i18n.lang !== a.lang && window.host.reloadUi && !sessionStorage.getItem('sbsim.langReload')) {
        sessionStorage.setItem('sbsim.langReload', '1');
        if (SB.tabs && SB.tabs.persistNow) SB.tabs.persistNow();
        window.host.reloadUi();
        return;
      }
    } catch (e) { /* browser preview */ }
    refreshChip();
  })();
  SB.bus.on('settings:changed', refreshChip);
  const chip = $('#aiChip'); if (chip) chip.onclick = () => open('ai');

  core.openSettings = open;
  core.ACTIONS.settings = () => open();
  SB.settings = { open, applyAppearance, aiState, refreshChip, THEMES, FONTS, LANGS };
})();
