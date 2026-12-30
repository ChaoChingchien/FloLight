/*
 * FloLight bridge: exposes the same window.floatdo API in the lightweight Go + WebView2 build.
 * In the Electron build the preload script has already defined window.floatdo, so this file is a no-op.
 * All calls go through a single bound Go method: Backend.Call(channel, argsJSON) -> JSON string.
 */
(function () {
  if (window.floatdo) return;
  // The Wails runtime/bindings script may be injected after our own <script> tag, so wait for it.
  const goReady = () => !!(window.go && window.go.main && window.go.main.Backend);
  const runtimeReady = () => !!(window.runtime && typeof window.runtime.EventsOn === 'function');

  function waitFor(check, fn, tries = 200) {
    if (check()) {
      fn();
      return;
    }
    if (tries <= 0) return;
    setTimeout(() => waitFor(check, fn, tries - 1), 25);
  }

  const INVOKE = (channel, args) =>
    new Promise((resolve) => {
      waitFor(goReady, () => {
        window.go.main.Backend.Call(channel, JSON.stringify(args || [])).then(
          (raw) => {
            try {
              resolve(JSON.parse(raw));
            } catch (e) {
              resolve({ ok: false, error: '返回数据格式错误' });
            }
          },
          (err) => resolve({ ok: false, error: String((err && err.message) || err) }),
        );
      });
    });

  const listeners = [];
  function bindEvents() {
    if (!runtimeReady()) return false;
    while (listeners.length) {
      const item = listeners.shift();
      try {
        window.runtime.EventsOn(item.name, (payload) => {
          let data = payload;
          if (typeof payload === 'string') {
            try {
              data = JSON.parse(payload);
            } catch (e) {
              /* leave as string */
            }
          }
          try {
            item.cb(data);
          } catch (e) {
            /* ignore listener errors */
          }
        });
      } catch (e) {
        /* ignore */
      }
    }
    return true;
  }
  waitFor(runtimeReady, bindEvents);

  const on = (name, cb) => {
    listeners.push({ name, cb });
    bindEvents();
    return () => {
      try {
        if (window.runtime && typeof window.runtime.EventsOff === 'function') window.runtime.EventsOff(name);
      } catch (e) {
        /* ignore */
      }
    };
  };

  const api = {
    lite: true,
    getState: () => INVOKE('state:get', []),
    onState: (cb) => on('state', cb),
    onToast: (cb) => on('toast', cb),
    onNavigate: (cb) => on('navigate', cb),

    taskAdd: (payload) => INVOKE('task:add', [payload]),
    taskUpdate: (id, patch) => INVOKE('task:update', [id, patch]),
    taskToggle: (id, done) => INVOKE('task:toggle', [id, done]),
    taskDelete: (id) => INVOKE('task:delete', [id]),

    noteAdd: (payload) => INVOKE('note:add', [payload]),
    noteUpdate: (id, patch) => INVOKE('note:update', [id, patch]),
    noteDelete: (id) => INVOKE('note:delete', [id]),

    ai: {
      chat: (payload) => INVOKE('ai:chat', [payload]),
      brief: (kind) => INVOKE('ai:brief', [kind]),
      breakdown: (payload) => INVOKE('ai:breakdown', [payload]),
      polish: (payload) => INVOKE('ai:polish', [payload]),
      test: () => INVOKE('ai:test', []),
      listModels: (payload) => INVOKE('ai:listModels', [payload]),
      detectMagpie: () => INVOKE('ai:detectMagpie', []),
      audioPick: () => INVOKE('ai:audioPick', []),
      transcribe: (payload) => INVOKE('ai:transcribe', [payload]),
      meeting: (payload) => INVOKE('ai:meeting', [payload]),
    },

    focus: {
      start: (minutes) => INVOKE('focus:start', [{ minutes }]),
      cancel: () => INVOKE('focus:cancel', []),
    },

    habits: {
      add: (name) => INVOKE('habit:add', [{ name }]),
      toggle: (id, date) => INVOKE('habit:toggle', [id, date]),
      remove: (id) => INVOKE('habit:delete', [id]),
    },

    projects: {
      add: (payload) => INVOKE('project:add', [payload]),
      update: (id, patch) => INVOKE('project:update', [id, patch]),
      remove: (id) => INVOKE('project:delete', [id]),
    },

    configSet: (path, value) => INVOKE('config:set', [path, value]),
    secretSet: (key, value) => INVOKE('secret:set', [key, value]),
    search: (q) => INVOKE('search:query', [q]),
    mcp: {
      status: () => INVOKE('mcp:status', []),
      rotateToken: () => INVOKE('mcp:rotateToken', []),
    },

    widgetCollapse: (flag) => INVOKE('widget:collapse', [flag]),
    widgetHide: () => INVOKE('widget:hide', []),
    widgetSetTab: (tab) => INVOKE('widget:setTab', [tab]),
    widgetDragStart: () => INVOKE('widget:dragStart', []),
    widgetDragTo: (dx, dy) => INVOKE('widget:dragTo', [dx, dy]),
    widgetDragEnd: () => INVOKE('widget:dragEnd', []),
    widgetResizeStart: () => INVOKE('widget:resizeStart', []),
    widgetResizeTo: (dw, dh) => INVOKE('widget:resizeTo', [dw, dh]),
    widgetResizeEnd: () => INVOKE('widget:resizeEnd', []),

    openSettings: async (tab) => {
      const t = tab || 'general';
      await INVOKE('settings:open', [t]);
      window.location.href = '/settings/index.html?tab=' + encodeURIComponent(t);
      return { ok: true };
    },

    dida: {
      saveCredentials: (payload) => INVOKE('dida:saveCredentials', [payload]),
      authorize: () => INVOKE('dida:authorize', []),
      cancelAuth: () => INVOKE('dida:cancelAuth', []),
      submitCallback: (input) => INVOKE('dida:submitCallback', [input]),
      tokenLogin: (payload) => INVOKE('dida:tokenLogin', [payload]),
      openWeb: () => INVOKE('dida:openWeb', []),
      syncNow: () => INVOKE('dida:syncNow', []),
      disconnect: () => INVOKE('dida:disconnect', []),
    },

    filterPreview: (rules) => INVOKE('filter:preview', [rules]),

    sync: {
      save: (provider, values, secrets) => INVOKE('sync:save', [provider, values, secrets]),
      test: (provider) => INVOKE('sync:test', [provider]),
      now: () => INVOKE('sync:now', []),
      gdriveAuthorize: () => INVOKE('sync:gdriveAuthorize', []),
      gdriveDisconnect: () => INVOKE('sync:gdriveDisconnect', []),
    },

    team: {
      save: (values) => INVOKE('team:save', [values]),
      test: () => INVOKE('team:test', []),
      sync: () => INVOKE('team:sync', []),
      addDispatch: (payload) => INVOKE('dispatch:add', [payload]),
      updateDispatch: (id, patch) => INVOKE('dispatch:update', [id, patch]),
      completeDispatch: (id, done) => INVOKE('dispatch:complete', [id, done]),
      deleteDispatch: (id) => INVOKE('dispatch:delete', [id]),
    },

    dataExport: () => INVOKE('data:export', []),
    dataImport: () => INVOKE('data:import', []),
    clearCompleted: () => INVOKE('data:clearCompleted', []),
    copyText: (text) => INVOKE('clipboard:write', [text]),
    chooseFolder: (current) => INVOKE('dialog:chooseFolder', [current]),
    openDataDir: () => INVOKE('app:openDataDir', []),
    quit: () => INVOKE('app:quit', []),
  };

  window.floatdo = api;

  // Surface uncaught renderer errors (only in the lite build; Electron has its own devtools).
  function showErr(msg) {
    try {
      let box = document.getElementById('__lite_err');
      if (!box) {
        box = document.createElement('div');
        box.id = '__lite_err';
        box.style.cssText =
          'position:fixed;left:6px;right:6px;bottom:6px;z-index:99999;max-height:42vh;overflow:auto;padding:8px 10px;border-radius:8px;' +
          'background:#2b1c1c;color:#ffd7d7;font:11px/1.5 ui-monospace,Consolas,monospace;white-space:pre-wrap;box-shadow:0 4px 18px rgba(0,0,0,.35);';
        (document.body || document.documentElement).append(box);
      }
      box.textContent += (box.textContent ? '\n' : '') + msg;
    } catch (e) {
      /* ignore */
    }
  }
  window.addEventListener('error', (e) => showErr('[error] ' + (e.message || e.error) + ' @ ' + (e.filename || '').split('/').pop() + ':' + (e.lineno || 0)));
  window.addEventListener('unhandledrejection', (e) => showErr('[promise] ' + ((e.reason && (e.reason.message || e.reason)) || 'unknown')));

  // Settings page in the single-window lite build: drag strip + a way back to the widget.
  if (window.location.pathname.indexOf('/settings/') >= 0) {
    const addChrome = () => {
      const bar = document.createElement('div');
      bar.style.cssText =
        'position:fixed;top:0;left:0;right:0;height:26px;z-index:9999;--wails-draggable:drag;';
      const back = document.createElement('button');
      back.textContent = '← 返回浮光';
      back.title = '返回待办浮窗';
      back.style.cssText =
        'position:fixed;top:34px;right:18px;z-index:10000;height:28px;padding:0 11px;border-radius:8px;border:1px solid rgba(0,0,0,.12);' +
        'background:#fff;color:#333;font:600 12px system-ui,-apple-system,"Segoe UI",sans-serif;cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,.08);--wails-draggable:no-drag;';
      back.onclick = async () => {
        await INVOKE('settings:close', []);
        window.location.href = '/widget/index.html';
      };
      document.body.append(bar, back);
      // The sidebar brand area doubles as a drag handle.
      const brand = document.querySelector('.side-brand');
      if (brand) brand.style.setProperty('--wails-draggable', 'drag');
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addChrome);
    else addChrome();
  }
})();
