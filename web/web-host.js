// BreachLab web demo (Hugging Face Space): the host bridge of the desktop app, for the browser.
// Everything that runs locally works: maps, simulations, projects (kept in this browser), exports.
// Everything that needs the desktop client or costs money is switched off with a clear message:
// AI providers (API keys), the Azure CLI (check, deploy), Git repositories and the local search model.
(function () {
  'use strict';
  const D = window.BREACHLAB_DEMO || {};
  const MSG = 'This runs in the BreachLab Windows client. The web demo covers the simulations; download the client for AI agents, Azure deployment, Git repositories and semantic search.';
  const blocked = feature => async () => { if (window.SB && window.SB.demo) window.SB.demo.blocked(feature); throw new Error(MSG); };
  const KEY = 'sbsim.settings';
  const DROP = ['apiKey', 'githubToken', 'provider', 'model', 'azureEndpoint', 'azureDeployment', 'azureApiVersion', 'azureAuth', 'azSubscription', 'githubOwner', 'embedModel', 'semanticSearch'];
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } };
  const write = s => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage full or blocked */ } };
  const rel = () => (window.SB && window.SB.release) || {};
  const appearance = () => { try { const x = JSON.parse(localStorage.getItem('sbsim.appearance') || '{}'); return Object.fromEntries(['theme', 'font', 'heading', 'lang'].filter(k => x[k]).map(k => [k, x[k]])); } catch (e) { return {}; } };
  const download = (content, name) => {
    const a = document.createElement('a');
    const url = typeof content === 'string' && content.startsWith('data:') ? content : URL.createObjectURL(new Blob([content]));
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    if (!url.startsWith('data:')) setTimeout(() => URL.revokeObjectURL(url), 4000);
    return name;
  };
  window.host = {
    isElectron: false,
    isWebDemo: true,
    // in the browser the appearance (theme, font, language) lives in the local copy the page reads before the first paint
    getSettings: async () => Object.assign({ azResourceGroup: 'rg-breachlab-demo', azLocation: 'germanywestcentral', azStack: 'breachlab-demo' }, read(), appearance(), { provider: 'anthropic', hasKey: false, hasApiKey: false, hasGithubToken: false, semanticSearch: false, demo: true }),
    setSettings: async patch => { const s = read(); Object.keys(patch || {}).forEach(k => { if (!DROP.includes(k)) s[k] = patch[k]; }); write(s); return true; },
    saveFile: async (content, suggestedName) => download(content, suggestedName),
    openFile: () => new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,.breachlab,.md,.txt'; i.onchange = () => { const f = i.files[0]; if (!f) return res(null); f.text().then(t => res({ path: f.name, content: t })); }; i.click(); }),
    pickFolder: async () => null,
    pickIconFolder: blocked('Azure icon pack'),
    loadIcons: async () => [],
    aboutInfo: async () => ({ ...rel(), version: `${rel().version || ''} · web demo`, licenseText: '', electron: '–', chrome: (navigator.userAgent.match(/Chrome\/([\d.]+)/) || [])[1] || '–', node: '–', platform: 'web (Hugging Face Space)' }),
    qr: async () => null,
    openExternal: async url => { if (/^(https:\/\/|mailto:)/.test(url)) window.open(url, '_blank', 'noopener'); },
    openPath: async () => null,
    writeRepo: blocked('Git repository'),
    githubCreate: blocked('GitHub repository'),
    azCheck: async () => ({ ok: false, message: 'The Azure CLI runs only in the Windows client.' }),
    azRun: blocked('Azure CLI'),
    azx: blocked('Azure connection check'),
    appReady: async () => true,
    reloadUi: async () => { location.reload(); },
    onAzOutput: () => {},
    onMenu: () => {},
    llm: blocked('AI model'),
    llmChat: blocked('AI model'),
    searchStatus: async () => ({ state: 'off', enabled: false, cached: 0, message: 'Semantic search with BGE-M3 runs in the Windows client; the web demo uses keyword search.' }),
    searchPrepare: blocked('Semantic search')
  };
  window.BREACHLAB_DEMO = Object.assign({ downloadUrl: '', repoUrl: '', hfUrl: '', videoUrl: '', website: 'https://speedbrain.ai' }, D, { message: MSG });
})();
