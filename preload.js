// Narrow, explicit bridge between the sandboxed UI and the main process.
const { contextBridge, ipcRenderer, webUtils } = require('electron');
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
  // code level: scan a repository (local folder or git URL) for modules, classes, functions and imports
  code: { scan: o => call('code:scan', o) },
  // voice input: Whisper in the main process (speech to text only)
  stt: {
    status: () => call('stt:status'),
    prepare: () => call('stt:prepare'),
    remove: () => call('stt:remove'),
    transcribe: (audio, language) => call('stt:transcribe', { audio, language }),
    onState: fn => ipcRenderer.on('stt:state', (_e, st) => fn(st))
  },
  // second window with a layer view (main.js relays the messages between the two windows)
  lxwin: {
    open: () => call('lxwin:open'),
    close: () => call('lxwin:close'),
    isOpen: () => call('lxwin:isOpen'),
    send: msg => ipcRenderer.send('lxwin:send', msg),
    onMessage: fn => ipcRenderer.on('lxwin:msg', (_e, msg) => fn(msg))
  },
  llm: (system, user, maxTokens) => call('llm:chat', { system, user, maxTokens }),
  llmChat: (system, messages, maxTokens, opts) => call('llm:chat', { system, messages, maxTokens, images: opts && Array.isArray(opts.images) ? opts.images : undefined }),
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
  onSearchState: fn => ipcRenderer.on('search:state', (_e, s) => fn(s)),
  // network (network.js) and local AI models
  netGet: () => call('net:get'),
  netSet: o => call('net:set', o),
  netTest: targets => call('net:test', targets),
  localModels: o => call('llm:localModels', o || {}),
  llmUsage: () => call('llm:usage'),
  // project folders (folders.js)
  pf: {
    root: () => call('pf:root'),
    setRoot: reset => call('pf:setRoot', !!reset),
    ensure: o => call('pf:ensure', o),
    choose: o => call('pf:choose', o),
    rename: o => call('pf:rename', o),
    list: folder => call('pf:list', { folder }),
    read: (folder, rel) => call('pf:read', { folder, rel }),
    write: o => call('pf:write', o),
    writeBinary: o => call('pf:writeBinary', o),
    mkdir: (folder, rel) => call('pf:mkdir', { folder, rel }),
    renameFile: o => call('pf:renameFile', o),
    trash: (folder, rel) => call('pf:trash', { folder, rel }),
    open: (folder, rel, reveal) => call('pf:open', { folder, rel, reveal: !!reveal }),
    // files dropped from Explorer: the paths come from the File objects here, the page cannot name other files
    import: (folder, files, sub) => call('pf:import', { folder, paths: Array.from(files || []).map(f => { try { return webUtils.getPathForFile(f) || ''; } catch { return ''; } }).filter(Boolean), sub }),
    importDialog: (folder, sub) => call('pf:importDialog', { folder, sub }),
    search: o => call('pf:search', o),
    extract: (folder, rel) => call('pf:extract', { folder, rel }),
    context: o => call('pf:context', o),
    watch: folder => call('pf:watch', folder || null),
    onChanged: fn => ipcRenderer.on('pf:changed', (_e, d) => fn(d))
  }
});
