// Narrow, explicit bridge between the sandboxed UI and the main process.
const { contextBridge, ipcRenderer } = require('electron');
const clean = e => new Error(String(e && e.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
const call = (ch, arg) => ipcRenderer.invoke(ch, arg).catch(e => { throw clean(e); });

contextBridge.exposeInMainWorld('host', {
  isElectron: true,
  getSettings: () => call('settings:get'),
  setSettings: patch => call('settings:set', patch),
  saveFile: (content, suggestedName, filters) => call('file:save', { content, suggestedName, filters }),
  openFile: filters => call('file:open', { filters }),
  pickFolder: () => call('dialog:pickFolder'),
  pickIconFolder: () => call('icons:pick'),
  loadIcons: () => call('icons:load'),
  aboutInfo: () => call('about:info'),
  qr: text => call('qr:svg', text),
  openExternal: url => call('shell:openExternal', url),
  openPath: p => call('shell:openPath', p),
  writeRepo: args => call('repo:writeLocal', args),
  githubCreate: args => call('repo:github', args),
  azCheck: () => call('az:check'),
  azRun: args => call('az:run', args),
  azx: args => call('azx:run', args),
  appReady: () => call('app:ready'),
  reloadUi: () => call('ui:reload'),
  onAzOutput: fn => ipcRenderer.on('az:out', (_e, chunk) => fn(String(chunk))),
  onMenu: fn => ipcRenderer.on('menu', (_e, id) => fn(String(id))),
  llm: (system, user, maxTokens) => call('llm:chat', { system, user, maxTokens }),
  llmChat: (system, messages, maxTokens) => call('llm:chat', { system, messages, maxTokens }),
  uiZoom: op => call('ui:zoom', op),
  onZoom: fn => ipcRenderer.on('ui:zoom', (_e, f) => fn(Number(f))),
  projectsList: () => call('projects:list'),
  projectsLoad: id => call('projects:load', id),
  projectsReadAll: () => call('projects:readAll'),
  projectsSave: bundle => call('projects:save', bundle),
  projectsDelete: id => call('projects:delete', id),
  projectsOpenTrash: () => call('projects:openTrash'),
  searchStatus: () => call('search:status'),
  searchPrepare: () => call('search:prepare'),
  searchIndex: docs => call('search:index', docs),
  searchQuery: (query, hashes) => call('search:query', { query, hashes }),
  onSearchState: fn => ipcRenderer.on('search:state', (_e, s) => fn(s))
});
