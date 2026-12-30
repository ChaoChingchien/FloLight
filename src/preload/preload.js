'use strict';

const { contextBridge, ipcRenderer } = require('electron');

function invoke(channel, ...args) {
  return ipcRenderer.invoke(channel, ...args);
}

function subscribe(channel, cb) {
  const handler = (_event, payload) => cb(payload);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}

contextBridge.exposeInMainWorld('floatdo', {
  getState: () => invoke('state:get'),
  onState: (cb) => subscribe('state', cb),
  onToast: (cb) => subscribe('toast', cb),
  onNavigate: (cb) => subscribe('navigate', cb),

  // tasks
  taskAdd: (payload) => invoke('task:add', payload),
  taskUpdate: (id, patch) => invoke('task:update', id, patch),
  taskToggle: (id, done) => invoke('task:toggle', id, done),
  taskDelete: (id) => invoke('task:delete', id),

  // notes
  noteAdd: (payload) => invoke('note:add', payload),
  noteUpdate: (id, patch) => invoke('note:update', id, patch),
  noteDelete: (id) => invoke('note:delete', id),

  // ai workbench
  ai: {
    chat: (payload) => invoke('ai:chat', payload),
    brief: (kind) => invoke('ai:brief', kind),
    breakdown: (payload) => invoke('ai:breakdown', payload),
    polish: (payload) => invoke('ai:polish', payload),
    test: () => invoke('ai:test'),
    listModels: (payload) => invoke('ai:listModels', payload),
    detectMagpie: () => invoke('ai:detectMagpie'),
    audioPick: () => invoke('ai:audioPick'),
    transcribe: (payload) => invoke('ai:transcribe', payload),
    meeting: (payload) => invoke('ai:meeting', payload),
  },

  // 可选模块：专注计时（focus）
  focus: {
    start: (minutes) => invoke('focus:start', { minutes }),
    cancel: () => invoke('focus:cancel'),
  },

  // 可选模块：习惯打卡（habits）
  habits: {
    add: (name) => invoke('habit:add', { name }),
    toggle: (id, date) => invoke('habit:toggle', id, date),
    remove: (id) => invoke('habit:delete', id),
  },

  // 可选模块：多项目（projects）
  projects: {
    add: (payload) => invoke('project:add', payload),
    update: (id, patch) => invoke('project:update', id, patch),
    remove: (id) => invoke('project:delete', id),
  },

  // config
  configSet: (path, value) => invoke('config:set', path, value),
  secretSet: (key, value) => invoke('secret:set', key, value),

  // widget window
  widgetCollapse: (flag) => invoke('widget:collapse', flag),
  widgetHide: () => invoke('widget:hide'),
  widgetSetTab: (tab) => invoke('widget:setTab', tab),
  widgetDragStart: () => invoke('widget:dragStart'),
  widgetDragTo: (dx, dy) => invoke('widget:dragTo', dx, dy),
  widgetDragEnd: () => invoke('widget:dragEnd'),
  widgetResizeStart: () => invoke('widget:resizeStart'),
  widgetResizeTo: (dw, dh) => invoke('widget:resizeTo', dw, dh),
  widgetResizeEnd: () => invoke('widget:resizeEnd'),

  // settings
  openSettings: (tab) => invoke('settings:open', tab),

  // dida / ticktick
  dida: {
    saveCredentials: (payload) => invoke('dida:saveCredentials', payload),
    authorize: () => invoke('dida:authorize'),
    cancelAuth: () => invoke('dida:cancelAuth'),
    submitCallback: (input) => invoke('dida:submitCallback', input),
    tokenLogin: (payload) => invoke('dida:tokenLogin', payload),
    openWeb: () => invoke('dida:openWeb'),
    syncNow: () => invoke('dida:syncNow'),
    disconnect: () => invoke('dida:disconnect'),
  },

  // filter
  filterPreview: (rules) => invoke('filter:preview', rules),

  // sync
  sync: {
    save: (provider, values, secrets) => invoke('sync:save', provider, values, secrets),
    test: (provider) => invoke('sync:test', provider),
    now: () => invoke('sync:now'),
    gdriveAuthorize: () => invoke('sync:gdriveAuthorize'),
    gdriveDisconnect: () => invoke('sync:gdriveDisconnect'),
  },

  // team collaboration (shared floatdo-team.json)
  team: {
    save: (values) => invoke('team:save', values),
    test: () => invoke('team:test'),
    sync: () => invoke('team:sync'),
    addDispatch: (payload) => invoke('dispatch:add', payload),
    updateDispatch: (id, patch) => invoke('dispatch:update', id, patch),
    completeDispatch: (id, done) => invoke('dispatch:complete', id, done),
    deleteDispatch: (id) => invoke('dispatch:delete', id),
  },

  // data & misc
  dataExport: () => invoke('data:export'),
  dataImport: () => invoke('data:import'),
  clearCompleted: () => invoke('data:clearCompleted'),
  copyText: (text) => invoke('clipboard:write', text),
  chooseFolder: (current) => invoke('dialog:chooseFolder', current),
  openDataDir: () => invoke('app:openDataDir'),
  quit: () => invoke('app:quit'),
});
