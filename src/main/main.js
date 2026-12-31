'use strict';

const {
  app, BrowserWindow, Tray, Menu, nativeImage, screen, shell, globalShortcut,
  ipcMain, dialog, clipboard, net, powerMonitor, nativeTheme, Notification,
} = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');

// Allow an isolated data directory (used by automated QA and portable setups).
if (process.env.FLOATDO_DATA_DIR) {
  app.setPath('userData', path.resolve(process.env.FLOATDO_DATA_DIR));
  app.setPath('sessionData', path.resolve(process.env.FLOATDO_DATA_DIR, 'session'));
}

const { Store, PROVIDER_VALUE_KEYS } = require('./store');
const { AppError, toMessage } = require('./util/errors');
const { startCallbackServer } = require('./util/callback-server');
const {
  normalizeTask, normalizeNote, normalizeProject, mergeTasks, mergeNotes, mergeProjects, buildSnapshot,
} = require('./sync/merge');
const { FolderProvider } = require('./sync/folder');
const { WebDAVProvider } = require('./sync/webdav');
const { S3Provider } = require('./sync/s3');
const {
  GoogleDriveProvider, buildAuthUrl: gdriveAuthUrl, exchangeCode: gdriveExchangeCode, makePkce,
} = require('./sync/gdrive');
const { DidaClient, DidaApiError } = require('./dida/client');
const { buildAuthorizeUrl: didaAuthUrl, exchangeCode: didaExchangeCode } = require('./dida/oauth');
const { fetchAllDida } = require('./dida/pull');
const { applyFilter, normalizeFilter, evaluateTask } = require('./dida/filter');
const { todayStr, nextRepeatDue } = require('./util/dates');
const { MODULES, moduleOn, resolveModules, moduleList } = require('./modules');
const { pickDueReminders, pruneReminderKeys, reminderMessage } = require('./reminders');
const {
  AI_PRESETS, MAGPIE_DEFAULT_KEY, AiError, chat: aiChatOnce, transcribe: aiTranscribe,
  listModels: aiListModels, detectMagpie: aiDetectMagpie, isMagpieEndpoint,
  buildChatMessages, buildBriefMessages, buildBreakdownMessages,
  buildPolishMessages, buildMeetingMessages, parseBreakdown, parseMeeting, titleFromReply,
} = require('./ai');
const {
  normalizeDispatch, mergeDispatches, buildTeamSnapshot, normalizeTeamSnapshot, collectMembers,
} = require('./team');

const ROOT = path.join(__dirname, '..', '..');
const ASSETS = path.join(ROOT, 'assets');
const PRELOAD = path.join(__dirname, '..', 'preload', 'preload.js');
const WIDGET_HTML = path.join(__dirname, '..', 'renderer', 'widget', 'index.html');
const SETTINGS_HTML = path.join(__dirname, '..', 'renderer', 'settings', 'index.html');

// 含与展开卡片相同的 10px 透明外距（可见胶囊 204×48，可见左上角与卡片重合不跳动）
const COLLAPSED_WIDTH = 224;
const COLLAPSED_HEIGHT = 68;
const MIN_EXPANDED_WIDTH = 300;
const MAX_EXPANDED_WIDTH = 640;
const MIN_EXPANDED_HEIGHT = 380;
const MAX_EXPANDED_HEIGHT = 900;

const THEME = {
  light: { settingsBg: '#FAF8F4', overlay: '#FAF8F4', symbol: '#3A3632' },
  dark: { settingsBg: '#1D1C1B', overlay: '#1D1C1B', symbol: '#EDE9E3' },
};

/** @type {Store} */
let store = null;
let widgetWin = null;
let settingsWin = null;
let tray = null;
let isQuitting = false;
let suppressBounds = false;
let suppressBoundsTimer = null;
let saveConfigTimer = null;
let syncDebounceTimer = null;
let syncTickTimer = null;
let didaTickTimer = null;
let reminderTimer = null;
let teamTickTimer = null;
let teamDebounceTimer = null;
let trayUpdateTimer = null;
let didaAuthSeq = 0;
let gdriveAuthSeq = 0;
let trayBalloonShown = false;

const runtime = {
  recentDone: [],
  dida: {
    syncing: false, lastError: null, lastSyncAt: 0, needsAuth: false, authPending: false,
    lastAttemptAt: 0,
  },
  sync: {
    status: 'idle', lastError: null, lastSyncAt: 0, lastAttemptAt: 0, running: false,
  },
  team: {
    status: 'idle', lastError: null, lastSyncAt: 0, lastAttemptAt: 0, running: false,
  },
  didaAuth: null,
  gdriveAuth: null,
  gdrive: { authPending: false },
  shortcutRegistered: false,
  reminded: new Set(),
  dragStart: null,
  resizeStart: null,
  /** 专注计时（专注模块）当前这一段 */
  focus: { active: false, endsAt: 0, startedAt: 0, durationMin: 0 },
};

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** 模块是否启用（见 src/main/modules.js；关掉的模块在界面与后台调度里都不存在） */
function modOn(id) {
  return moduleOn(store && store.config, id);
}

function requireModule(id) {
  if (modOn(id)) return;
  const meta = MODULES.find((m) => m.id === id);
  throw new AppError(`「${meta ? meta.name : id}」模块未启用：请到「设置 → 模块」里打开`);
}

/** 实际生效的主题：config.theme 可以是 light / dark / system */
function effectiveTheme() {
  const t = store && store.config ? store.config.theme : 'light';
  if (t === 'system') {
    try {
      return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  }
  return THEME[t] ? t : 'light';
}

function isDidaConnected() {
  const cfg = store.config.dida;
  const token = store.getSecret('dida.accessToken');
  if (!token || !cfg.connected || runtime.dida.needsAuth) return false;
  if (cfg.tokenExpiresAt && Date.now() > cfg.tokenExpiresAt) return false;
  return true;
}

function didaHasToken() {
  return !!store.getSecret('dida.accessToken');
}

function gdriveConnected() {
  return !!store.getSecret('sync.gdrive.refreshToken') && !!store.config.sync.gdrive.clientId;
}

function saveConfigSoon() {
  if (saveConfigTimer) return;
  saveConfigTimer = setTimeout(() => {
    saveConfigTimer = null;
    store.saveConfig().catch(() => {});
  }, 250);
}

function localOpenTasks() {
  return store.tasks.filter((t) => !t.deleted && !t.done);
}

function startOfToday(now = Date.now()) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function computeOpenCount() {
  const fr = applyFilter(modOn('dida') ? store.dida.tasks : [], store.config.filter);
  return localOpenTasks().length + fr.visible.length;
}

/** 统计复盘（统计模块）：近 7 天完成数、当前概况与各项目进度 */
function buildInsights() {
  const now = Date.now();
  const dayKey = (ts) => {
    const d = new Date(ts);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const today = todayStr();
  const live = store.tasks.filter((t) => !t.deleted);
  const counts = new Map();
  for (const t of live) {
    if (t.done && t.doneAt) counts.set(dayKey(t.doneAt), (counts.get(dayKey(t.doneAt)) || 0) + 1);
  }
  const weekdays = ['日', '一', '二', '三', '四', '五', '六'];
  const week = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    const key = dayKey(d.getTime());
    week.push({ date: key, label: i === 0 ? '今天' : `周${weekdays[d.getDay()]}`, count: counts.get(key) || 0 });
  }
  const openTasks = live.filter((t) => !t.done);
  const projectStats = store.projects
    .filter((p) => !p.deleted)
    .sort((a, b) => (a.order || 0) - (b.order || 0) || (a.createdAt || 0) - (b.createdAt || 0))
    .map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      open: openTasks.filter((t) => t.projectId === p.id).length,
      done: live.filter((t) => t.done && t.projectId === p.id).length,
      total: live.filter((t) => t.projectId === p.id).length,
    }));
  return {
    week,
    open: openTasks.length,
    done: live.filter((t) => t.done).length,
    todayDone: live.filter((t) => t.done && t.doneAt && dayKey(t.doneAt) === today).length,
    overdue: openTasks.filter((t) => t.due && t.due < today).length,
    projectStats,
  };
}

function buildState() {
  const cfg = store.config;
  const now = Date.now();
  const mods = resolveModules(cfg);
  const fr = applyFilter(mods.dida ? store.dida.tasks : [], cfg.filter);
  const dayStart = startOfToday(now);
  const localDoneToday = store.tasks
    .filter((t) => !t.deleted && t.done && t.doneAt && t.doneAt >= dayStart)
    .map((t) => ({
      id: t.id, title: t.title, source: 'local', listName: '本地待办', listColor: '#D9552A',
      priority: t.priority, completedAt: t.doneAt, canUndo: true,
    }));
  const didaDoneToday = runtime.recentDone
    .filter((r) => r.completedAt >= dayStart)
    .map((r) => ({
      id: r.id, title: r.title, source: 'dida', listName: r.listName, listColor: r.listColor,
      priority: 0, completedAt: r.completedAt, canUndo: false,
    }));
  const todayDone = [...localDoneToday, ...didaDoneToday].sort((a, b) => b.completedAt - a.completedAt);

  // 团队协作：同事们派给「我」的未完成任务进入待办列表；我今天完成的团队任务进入今日已完成
  const myName = String(cfg.team.myName || '').trim();
  const teamVisible = mods.team ? store.team.dispatches.filter((d) => !d.deleted) : [];
  const teamToMe = myName
    ? teamVisible
        .filter((d) => d.status === 'open' && d.assignee === myName)
        .map((d) => ({
          id: `team:${d.id}`, source: 'team', title: d.title, notes: d.notes || '', done: false, doneAt: null,
          due: d.due || null, priority: d.priority || 0, assignee: '', from: d.from || '',
          listName: null, listColor: null, createdAt: d.createdAt, updatedAt: d.updatedAt,
        }))
    : [];
  const teamDoneToday = myName
    ? teamVisible
        .filter((d) => d.status === 'done' && d.assignee === myName && d.doneAt && d.doneAt >= dayStart)
        .map((d) => ({
          id: `team:${d.id}`, title: d.title, source: 'team', listName: '团队派发', listColor: '#5b7cfa',
          priority: 0, completedAt: d.doneAt, canUndo: false,
        }))
    : [];
  const teamDone = teamDoneToday.length ? [...todayDone, ...teamDoneToday].sort((a, b) => b.completedAt - a.completedAt) : todayDone;

  const visibleProjects = mods.projects
    ? store.projects
        .filter((p) => !p.deleted)
        .sort((a, b) => (a.order || 0) - (b.order || 0) || (a.createdAt || 0) - (b.createdAt || 0))
        .map((p) => ({ id: p.id, name: p.name, color: p.color }))
    : [];
  const boardDone = mods.kanban
    ? store.tasks
        .filter((t) => !t.deleted && t.done)
        .sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0))
        .slice(0, 30)
        .map((t) => ({ ...t, source: 'local', listName: null, listColor: null }))
    : [];
  return {
    now,
    tasks: [
      ...localOpenTasks().map((t) => ({ ...t, source: 'local', listName: null, listColor: null })),
      ...fr.visible,
      ...teamToMe,
    ],
    todayDone: teamDone,
    /** 项目列表（项目模块） */
    projects: visibleProjects,
    /** 最近完成的本机任务（看板模块的「已完成」列） */
    boardDone,
    /** 统计复盘（统计模块） */
    insights: mods.insights ? buildInsights() : null,
    notes: !mods.notes
      ? []
      : store.notes
          .filter((n) => !n.deleted)
          .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0))
          .map((n) => ({ id: n.id, title: n.title, body: n.body, pinned: !!n.pinned, createdAt: n.createdAt, updatedAt: n.updatedAt })),
    /** 习惯打卡（习惯模块，仅本机） */
    habits: mods.habits
      ? store.habits.map((h) => ({ id: h.id, name: h.name, records: h.records.slice(), createdAt: h.createdAt }))
      : [],
    /** 专注计时状态（专注模块） */
    focus: focusState(),
    /** 模块开关表 + 给「设置 → 模块」页用的清单 */
    modules: mods,
    moduleList: moduleList(cfg),
    hiddenCount: fr.hidden.length,
    team: {
      enabled: !!cfg.team.enabled,
      myName,
      path: cfg.team.path || '',
      intervalMin: cfg.team.intervalMin,
      teamProvider: cfg.team.provider || 'inherit',
      provider: cfg.team.provider === 'folder' ? 'folder' : cfg.sync.provider,
      syncProvider: cfg.sync.provider,
      supported: ['folder', 'webdav', 's3'].includes(cfg.team.provider === 'folder' ? 'folder' : cfg.sync.provider),
      hasProvider: ['folder', 'webdav', 's3'].includes(cfg.team.provider === 'folder' ? 'folder' : cfg.sync.provider),
      status: runtime.team.status,
      lastError: runtime.team.lastError,
      lastSyncAt: runtime.team.lastSyncAt,
      running: runtime.team.running,
      dispatches: teamVisible.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
      members: collectMembers(teamVisible, myName),
      stats: {
        byMe: teamVisible.filter((d) => myName && d.from === myName).length,
        toMe: teamVisible.filter((d) => myName && d.assignee === myName).length,
        open: teamVisible.filter((d) => d.status === 'open').length,
      },
    },
    stats: {
      localOpen: localOpenTasks().length,
      localDone: store.tasks.filter((t) => !t.deleted && t.done).length,
      notes: store.notes.filter((n) => !n.deleted).length,
      didaTotal: store.dida.tasks.length,
      hidden: fr.hidden.length,
    },
    dida: {
      connected: isDidaConnected(),
      hasToken: didaHasToken(),
      hasCredentials: !!(cfg.dida.clientId && store.getSecret('dida.clientSecret')),
      region: cfg.dida.region,
      clientId: cfg.dida.clientId,
      redirectUri: cfg.dida.redirectUri,
      hasClientSecret: store.hasSecret('dida.clientSecret'),
      /** '' 未连接 · 'oauth' 开放平台应用授权 · 'token' 网页版 API 口令 */
      authMode: cfg.dida.authMode || '',
      autoRefreshMin: cfg.dida.autoRefreshMin,
      tokenExpiresAt: cfg.dida.tokenExpiresAt,
      lists: store.dida.lists,
      totalTasks: store.dida.tasks.length,
      visibleCount: fr.visible.length,
      hiddenCount: fr.hidden.length,
      syncing: runtime.dida.syncing,
      lastSyncAt: runtime.dida.lastSyncAt,
      lastError: runtime.dida.lastError,
      needsAuth: runtime.dida.needsAuth,
      authPending: runtime.dida.authPending,
      fetchedAt: store.dida.fetchedAt,
    },
    sync: {
      provider: cfg.sync.provider,
      status: runtime.sync.status,
      lastSyncAt: runtime.sync.lastSyncAt,
      lastError: runtime.sync.lastError,
      running: runtime.sync.running,
      intervalMin: cfg.sync.intervalMin,
      gdrive: {
        connected: gdriveConnected(),
        authPending: runtime.gdrive.authPending,
        hasRefreshToken: store.hasSecret('sync.gdrive.refreshToken'),
      },
    },
    config: cfg,
    /** 解析后的实际主题（light / dark）；config.theme 仍保留用户选择（含 system） */
    theme: effectiveTheme(),
    ai: aiPublicInfo(),
    secrets: {
      didaClientSecret: store.hasSecret('dida.clientSecret'),
      webdavPassword: store.hasSecret('sync.webdav.password'),
      s3AccessKeyId: store.hasSecret('sync.s3.accessKeyId'),
      s3SecretKey: store.hasSecret('sync.s3.secretKey'),
      gdriveClientSecret: store.hasSecret('sync.gdrive.clientSecret'),
      gdriveRefreshToken: store.hasSecret('sync.gdrive.refreshToken'),
      aiApiKey: store.hasSecret('ai.apiKey'),
    },
    secureStorage: store.secureStorage,
    runtime: {
      platform: process.platform,
      version: app.getVersion(),
      packaged: app.isPackaged,
      shortcutRegistered: runtime.shortcutRegistered,
      online: net.isOnline(),
      dataDir: app.getPath('userData'),
    },
  };
}

function broadcast() {
  if (!store) return;
  let state;
  try {
    state = buildState();
  } catch (err) {
    console.error('[floatdo] buildState failed', err);
    return;
  }
  for (const win of [widgetWin, settingsWin]) {
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send('state', state);
      } catch {
        /* window may be navigating */
      }
    }
  }
  if (trayUpdateTimer) return;
  trayUpdateTimer = setTimeout(() => {
    trayUpdateTimer = null;
    updateTray();
  }, 60);
}

function sendToast(message, type = 'info', duration = 2800) {
  if (!message) return;
  for (const win of [widgetWin, settingsWin]) {
    if (win && !win.isDestroyed() && (win === widgetWin || win.isVisible())) {
      try {
        win.webContents.send('toast', { message: String(message), type, duration });
      } catch {
        /* ignore */
      }
    }
  }
}

function parseLoopback(redirectUri) {
  let u;
  try {
    u = new URL(String(redirectUri || '').trim());
  } catch {
    throw new AppError('回调地址格式不正确，应类似 http://127.0.0.1:53682/callback');
  }
  if (u.protocol !== 'http:') throw new AppError('回调地址必须以 http:// 开头');
  if (!['127.0.0.1', 'localhost'].includes(u.hostname)) {
    throw new AppError('回调地址的主机必须是 127.0.0.1 或 localhost');
  }
  const port = Number(u.port);
  if (!port || port < 1 || port > 65535) throw new AppError('回调地址需要包含端口，例如 http://127.0.0.1:53682/callback');
  return { host: u.hostname, port, path: u.pathname || '/callback', redirectUri: u.toString() };
}

// ---------------------------------------------------------------------------
// Widget window
// ---------------------------------------------------------------------------

function displayFor(x, y) {
  return screen.getDisplayNearestPoint({ x: Math.round(x), y: Math.round(y) });
}

function isOnSomeDisplay(x, y, w, h) {
  return screen.getAllDisplays().some((d) => {
    const a = d.workArea;
    const ix = Math.min(x + w, a.x + a.width) - Math.max(x, a.x);
    const iy = Math.min(y + h, a.y + a.height) - Math.max(y, a.y);
    return ix >= 60 && iy >= 40;
  });
}

function createWidget() {
  const cfg = store.config.window;
  const area = screen.getPrimaryDisplay().workArea;
  let width = clamp(Number(cfg.width) || 364, MIN_EXPANDED_WIDTH, MAX_EXPANDED_WIDTH);
  let height = clamp(Number(cfg.height) || 560, MIN_EXPANDED_HEIGHT, MAX_EXPANDED_HEIGHT);
  let x = Number.isFinite(cfg.x) ? cfg.x : area.x + area.width - width - 28;
  let y = Number.isFinite(cfg.y) ? cfg.y : area.y + 64;
  if (!isOnSomeDisplay(x, y, width, height)) {
    x = area.x + area.width - width - 28;
    y = area.y + 64;
  }
  store.config.window = { ...store.config.window, x, y, width, height };

  const collapsed = !!store.config.widget.collapsed;
  const bounds = collapsed ? { x, y, width: COLLAPSED_WIDTH, height: COLLAPSED_HEIGHT } : { x, y, width, height };

  widgetWin = new BrowserWindow({
    ...bounds,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: !!store.config.alwaysOnTop,
    hasShadow: false,
    show: false,
    title: '浮光',
    icon: path.join(ASSETS, 'icon.ico'),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      backgroundThrottling: false,
    },
  });
  try {
    widgetWin.setAlwaysOnTop(!!store.config.alwaysOnTop, 'floating');
  } catch {
    /* ignore */
  }
  widgetWin.setOpacity(clamp(Number(store.config.opacity) || 1, 0.45, 1));
  widgetWin.loadFile(WIDGET_HTML);

  widgetWin.once('ready-to-show', () => {
    widgetWin.show();
    if (!collapsed) widgetWin.setBounds({ x, y, width, height }, false);
  });

  widgetWin.on('move', () => {
    if (suppressBounds) return;
    if (store.config.widget.collapsed) scheduleCollapsedPosSave();
    else scheduleBoundsSave();
  });
  widgetWin.on('resize', () => {
    if (suppressBounds || store.config.widget.collapsed) return;
    scheduleBoundsSave();
  });
  widgetWin.on('close', (e) => {
    if (isQuitting) return;
    e.preventDefault();
    hideWidget();
  });
  widgetWin.on('closed', () => {
    widgetWin = null;
  });
}

let boundsSaveTimer = null;
let collapsedPosTimer = null;

function scheduleBoundsSave() {
  if (boundsSaveTimer) return;
  boundsSaveTimer = setTimeout(() => {
    boundsSaveTimer = null;
    if (!widgetWin || widgetWin.isDestroyed() || store.config.widget.collapsed) return;
    const b = widgetWin.getBounds();
    store.config.window = { ...store.config.window, x: b.x, y: b.y, width: b.width, height: b.height };
    saveConfigSoon();
  }, 300);
}

function scheduleCollapsedPosSave() {
  if (collapsedPosTimer) return;
  collapsedPosTimer = setTimeout(() => {
    collapsedPosTimer = null;
    if (!widgetWin || widgetWin.isDestroyed()) return;
    const b = widgetWin.getBounds();
    store.config.window = { ...store.config.window, x: b.x, y: b.y };
    saveConfigSoon();
  }, 300);
}

function applyCollapsed(flag) {
  if (!widgetWin || widgetWin.isDestroyed()) return;
  flag = !!flag;
  const was = !!store.config.widget.collapsed;
  if (flag === was) return;
  const b = widgetWin.getBounds();
  suppressBounds = true;
  clearTimeout(suppressBoundsTimer);
  try {
    if (flag) {
      // Remember expanded geometry before shrinking.
      store.config.window = { ...store.config.window, x: b.x, y: b.y, width: b.width, height: b.height };
      store.config.widget.collapsed = true;
      widgetWin.setBounds({ x: b.x, y: b.y, width: COLLAPSED_WIDTH, height: COLLAPSED_HEIGHT }, true);
    } else {
      store.config.widget.collapsed = false;
      const area = displayFor(b.x, b.y).workArea;
      const w = clamp(store.config.window.width, MIN_EXPANDED_WIDTH, Math.min(MAX_EXPANDED_WIDTH, area.width));
      const h = clamp(store.config.window.height, MIN_EXPANDED_HEIGHT, Math.min(MAX_EXPANDED_HEIGHT, area.height));
      const x = clamp(b.x, area.x, area.x + area.width - w);
      const y = clamp(b.y, area.y, area.y + area.height - h);
      store.config.window = { ...store.config.window, x, y, width: w, height: h };
      widgetWin.setBounds({ x, y, width: w, height: h }, true);
    }
  } finally {
    suppressBoundsTimer = setTimeout(() => {
      suppressBounds = false;
    }, 220);
  }
  store.saveConfig().catch(() => {});
  broadcast();
}

function showWidget() {
  if (!widgetWin || widgetWin.isDestroyed()) return;
  widgetWin.show();
  widgetWin.moveTop();
}

function hideWidget() {
  if (!widgetWin || widgetWin.isDestroyed()) return;
  widgetWin.hide();
  if (!trayBalloonShown && tray && process.platform === 'win32') {
    trayBalloonShown = true;
    try {
      tray.displayBalloon({ title: '浮光仍在后台运行', content: '点击托盘里的图标可以重新显示悬浮窗。' });
    } catch {
      /* ignore */
    }
  }
}

function toggleWidget() {
  if (!widgetWin || widgetWin.isDestroyed()) return;
  if (widgetWin.isVisible()) hideWidget();
  else showWidget();
}

// ---------------------------------------------------------------------------
// Settings window
// ---------------------------------------------------------------------------

function settingsOverlay(theme) {
  const t = THEME[theme] || THEME.light;
  return { color: t.overlay, symbolColor: t.symbol, height: 40 };
}

function openSettings(tab) {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    if (tab) settingsWin.webContents.send('navigate', { tab });
    return;
  }
  const theme = THEME[effectiveTheme()] || THEME.light;
  settingsWin = new BrowserWindow({
    width: 900,
    height: 680,
    minWidth: 800,
    minHeight: 580,
    show: false,
    title: '浮光 · 设置',
    icon: path.join(ASSETS, 'icon.ico'),
    backgroundColor: theme.settingsBg,
    titleBarStyle: 'hidden',
    titleBarOverlay: settingsOverlay(effectiveTheme()),
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });
  settingsWin.loadFile(SETTINGS_HTML);
  settingsWin.once('ready-to-show', () => {
    settingsWin.show();
    if (tab) settingsWin.webContents.send('navigate', { tab });
  });
  settingsWin.on('close', (e) => {
    if (isQuitting) return;
    e.preventDefault();
    settingsWin.hide();
  });
  settingsWin.on('closed', () => {
    settingsWin = null;
  });
}

function applyThemeToSettings() {
  if (!settingsWin || settingsWin.isDestroyed()) return;
  const resolved = effectiveTheme();
  const theme = THEME[resolved] || THEME.light;
  try {
    settingsWin.setTitleBarOverlay(settingsOverlay(resolved));
  } catch {
    /* ignore */
  }
  settingsWin.setBackgroundColor(theme.settingsBg);
}

// ---------------------------------------------------------------------------
// Tray
// ---------------------------------------------------------------------------

function createTray() {
  let img = nativeImage.createFromPath(path.join(ASSETS, 'tray.png'));
  if (img.isEmpty()) img = nativeImage.createFromPath(path.join(ASSETS, 'icon.png'));
  tray = new Tray(img.resize({ width: 16, height: 16 }));
  tray.setToolTip('浮光');
  tray.on('click', () => toggleWidget());
  updateTray();
}

function updateTray() {
  if (!tray || tray.isDestroyed()) return;
  let count = 0;
  try {
    count = computeOpenCount();
  } catch {
    /* ignore */
  }
  tray.setToolTip(count > 0 ? `浮光 · ${count} 项待办` : '浮光 · 暂无待办');
  const visible = !!(widgetWin && !widgetWin.isDestroyed() && widgetWin.isVisible());
  const menu = Menu.buildFromTemplate([
    { label: count > 0 ? `浮光 · ${count} 项待办` : '浮光 · 暂无待办', enabled: false },
    { type: 'separator' },
    { label: visible ? '隐藏悬浮窗' : '显示悬浮窗', click: () => toggleWidget() },
    { label: store.config.widget.collapsed ? '展开悬浮窗' : '收起为计数条', click: () => { showWidget(); applyCollapsed(!store.config.widget.collapsed); } },
    { label: '立即同步本地待办', enabled: store.config.sync.provider !== 'off', click: () => { syncNow({ manual: false }).catch(() => {}); } },
    { label: '刷新滴答清单', enabled: isDidaConnected(), click: () => { refreshDida({ reason: 'tray' }).catch(() => {}); } },
    { type: 'separator' },
    { label: '设置…', click: () => { showWidget(); openSettings(); } },
    {
      label: '开机自启',
      type: 'checkbox',
      checked: !!store.config.autoLaunch,
      click: (item) => {
        store.config.autoLaunch = !!item.checked;
        applyAutoLaunch();
        store.saveConfig().catch(() => {});
        broadcast();
      },
    },
    { type: 'separator' },
    { label: '退出浮光', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}

// ---------------------------------------------------------------------------
// Settings side effects: global shortcut, auto launch
// ---------------------------------------------------------------------------

function applyShortcut() {
  try {
    globalShortcut.unregisterAll();
  } catch {
    /* ignore */
  }
  runtime.shortcutRegistered = false;
  const accel = String(store.config.shortcut || '').trim();
  if (store.config.shortcutEnabled && accel) {
    try {
      runtime.shortcutRegistered = globalShortcut.register(accel, () => toggleWidget());
    } catch {
      runtime.shortcutRegistered = false;
    }
  }
}

function applyAutoLaunch() {
  try {
    const args = app.isPackaged ? [] : [app.getAppPath()];
    app.setLoginItemSettings({ openAtLogin: !!store.config.autoLaunch, path: process.execPath, args });
  } catch {
    /* non fatal */
  }
}

// ---------------------------------------------------------------------------
// Dida / TickTick integration
// ---------------------------------------------------------------------------

async function completeDidaAuth(code, creds) {
  const data = await didaExchangeCode({
    region: creds.region, clientId: creds.clientId, clientSecret: creds.clientSecret, code, redirectUri: creds.redirectUri,
  });
  const now = Date.now();
  const expiresIn = Number(data.expires_in) > 0 ? Number(data.expires_in) : 15552000; // 180 days
  store.setSecret('dida.accessToken', data.access_token);
  if (data.refresh_token) store.setSecret('dida.refreshToken', data.refresh_token);
  store.config.dida.connected = true;
  store.config.dida.authMode = 'oauth';
  store.config.dida.tokenObtainedAt = now;
  store.config.dida.tokenExpiresAt = now + expiresIn * 1000;
  runtime.dida.needsAuth = false;
  runtime.dida.lastError = null;
  await store.saveSecrets();
  await store.saveConfig();
  let summary = null;
  try {
    summary = await refreshDida({ reason: 'auth' });
  } catch (err) {
    runtime.dida.lastError = toMessage(err);
  }
  return summary;
}

function cancelDidaAuth() {
  didaAuthSeq++;
  if (runtime.didaAuth) {
    const a = runtime.didaAuth;
    runtime.didaAuth = null;
    runtime.dida.authPending = false;
    try {
      a.server.close();
    } catch {
      /* ignore */
    }
  }
}

async function didaAuthorize() {
  const cfg = store.config.dida;
  const clientId = cfg.clientId.trim();
  const clientSecret = store.getSecret('dida.clientSecret');
  if (!clientId) throw new AppError('请先填写应用 Client ID（在开发者中心创建应用后获得）');
  if (!clientSecret) throw new AppError('请先填写应用 Client Secret');
  const lp = parseLoopback(cfg.redirectUri);
  cancelDidaAuth();
  const seq = ++didaAuthSeq;
  const server = await startCallbackServer({
    port: lp.port, host: lp.host, path: lp.path, timeoutMs: 300000,
    successText: '滴答清单授权完成，可以关闭此页面并回到浮光。',
  });
  if (seq !== didaAuthSeq) {
    server.close();
    throw new AppError('已取消授权');
  }
  const state = crypto.randomBytes(12).toString('hex');
  runtime.didaAuth = { seq, server, state, redirectUri: cfg.redirectUri, region: cfg.region };
  runtime.lastDidaState = state;
  runtime.dida.authPending = true;
  runtime.dida.lastError = null;
  broadcast();
  const authUrl = didaAuthUrl({ region: cfg.region, clientId, redirectUri: cfg.redirectUri, state });
  shell.openExternal(authUrl).catch(() => {});

  server.waitForResult().then(async (result) => {
    if (!runtime.didaAuth || runtime.didaAuth.seq !== seq) return;
    runtime.didaAuth = null;
    runtime.dida.authPending = false;
    try {
      if (result.error) throw new AppError('授权未完成：' + (result.errorDescription || result.error));
      if (result.state && result.state !== state) throw new AppError('授权回调的 state 校验失败，请重新授权');
      const summary = await completeDidaAuth(result.code, { clientId, clientSecret, redirectUri: cfg.redirectUri, region: cfg.region });
      if (summary && summary.total >= 0) {
        const extra = summary.hidden ? `，按工作筛选隐藏 ${summary.hidden} 项` : '';
        sendToast(`滴答清单已连接：拉取到 ${summary.total} 项待办${extra}`, 'success', 4200);
      } else {
        sendToast('滴答清单已连接', 'success');
      }
    } catch (err) {
      runtime.dida.lastError = toMessage(err);
      sendToast('滴答清单授权失败：' + toMessage(err), 'error', 5200);
    }
    broadcast();
  }).catch((err) => {
    if (!runtime.didaAuth || runtime.didaAuth.seq !== seq) return;
    runtime.didaAuth = null;
    runtime.dida.authPending = false;
    const msg = toMessage(err);
    runtime.dida.lastError = msg;
    sendToast('滴答清单授权失败：' + msg, 'error', 5200);
    broadcast();
  });

  return { ok: true, authUrl, toast: '已打开浏览器授权页面，请在页面中确认授权' };
}

async function didaSubmitCallback(input) {
  const raw = String(input || '').trim();
  if (!raw) throw new AppError('请粘贴授权后浏览器地址栏里的完整链接（或其中的 code）');
  const cfg = store.config.dida;
  const clientId = cfg.clientId.trim();
  const clientSecret = store.getSecret('dida.clientSecret');
  if (!clientId || !clientSecret) throw new AppError('请先填写并保存 Client ID 与 Client Secret');
  let code = raw;
  let state = null;
  if (/^https?:\/\//i.test(raw) || raw.includes('code=')) {
    let u;
    try {
      u = new URL(raw, 'http://127.0.0.1/');
    } catch {
      throw new AppError('无法识别这个回调地址，请粘贴授权完成后浏览器地址栏的完整链接');
    }
    const err = u.searchParams.get('error');
    if (err) throw new AppError('授权未完成：' + (u.searchParams.get('error_description') || err));
    code = u.searchParams.get('code') || '';
    state = u.searchParams.get('state');
  }
  if (!code) throw new AppError('回调地址里没有 code 参数，请确认复制的是授权完成后的完整链接');
  if (runtime.didaAuth) {
    if (state && runtime.didaAuth.state && state !== runtime.didaAuth.state) {
      throw new AppError('回调地址的 state 与本次授权不匹配，请重新发起授权后再试');
    }
    cancelDidaAuth();
  } else if (state && runtime.lastDidaState && state !== runtime.lastDidaState) {
    throw new AppError('回调地址的 state 与本次授权不匹配，请重新发起授权后再试');
  }
  const summary = await completeDidaAuth(code, { clientId, clientSecret, redirectUri: cfg.redirectUri, region: cfg.region });
  broadcast();
  const extra = summary && summary.hidden ? `，按工作筛选隐藏 ${summary.hidden} 项` : '';
  return { ok: true, toast: summary && summary.total >= 0 ? `滴答清单已连接：拉取到 ${summary.total} 项待办${extra}` : '滴答清单已连接' };
}

async function refreshDida({ reason = 'manual' } = {}) {
  if (runtime.dida.syncing) return { ok: true, skipped: true, toast: '正在刷新滴答清单，请稍候' };
  const cfg = store.config.dida;
  const token = store.getSecret('dida.accessToken');
  if (!token) throw new AppError('尚未连接滴答清单，请先完成授权');
  if (cfg.tokenExpiresAt && Date.now() > cfg.tokenExpiresAt) {
    runtime.dida.needsAuth = true;
    broadcast();
    throw new AppError('滴答清单授权已过期，请重新授权');
  }
  runtime.dida.syncing = true;
  runtime.dida.lastAttemptAt = Date.now();
  broadcast();
  try {
    const client = new DidaClient({ region: cfg.region, accessToken: token });
    const res = await fetchAllDida(client);
    const doneIds = new Set(runtime.recentDone.map((r) => r.id));
    const tasks = res.tasks.filter((t) => !doneIds.has(t.id));
    store.setDidaMirror(res.lists, tasks);
    runtime.dida.lastError = null;
    runtime.dida.lastSyncAt = Date.now();
    runtime.dida.needsAuth = false;
    const fr = applyFilter(tasks, cfg.filter);
    const extra = fr.hidden.length ? `，按工作筛选隐藏 ${fr.hidden.length} 项` : '';
    return { ok: true, total: tasks.length, visible: fr.visible.length, hidden: fr.hidden.length, toast: `已刷新滴答清单：${tasks.length} 项待办${extra}` };
  } catch (err) {
    const msg = toMessage(err);
    runtime.dida.lastError = msg;
    if (err instanceof DidaApiError && err.status === 401) runtime.dida.needsAuth = true;
    throw new AppError(msg);
  } finally {
    runtime.dida.syncing = false;
    broadcast();
  }
}

async function didaDisconnect() {
  cancelDidaAuth();
  store.setSecret('dida.accessToken', '');
  store.setSecret('dida.refreshToken', '');
  store.config.dida.connected = false;
  store.config.dida.authMode = '';
  store.config.dida.tokenObtainedAt = 0;
  store.config.dida.tokenExpiresAt = 0;
  runtime.dida.needsAuth = false;
  runtime.dida.lastError = null;
  runtime.dida.lastSyncAt = 0;
  runtime.dida.syncing = false;
  runtime.recentDone = [];
  store.clearDidaMirror();
  await store.saveSecrets();
  await store.saveConfig();
  broadcast();
  return { ok: true, toast: '已断开滴答清单，镜像任务已清除（不会影响滴答清单里的数据）' };
}

// ---------------------------------------------------------------------------
// Sync engine
// ---------------------------------------------------------------------------

function makeProvider(provider) {
  const s = store.config.sync;
  switch (provider) {
    case 'folder':
      return new FolderProvider(s.folder);
    case 'webdav':
      return new WebDAVProvider({ ...s.webdav, password: store.getSecret('sync.webdav.password') });
    case 's3':
      return new S3Provider({
        ...s.s3,
        accessKeyId: store.getSecret('sync.s3.accessKeyId'),
        secretKey: store.getSecret('sync.s3.secretKey'),
      });
    case 'gdrive':
      return new GoogleDriveProvider(
        { ...s.gdrive, clientSecret: store.getSecret('sync.gdrive.clientSecret') },
        gdriveTokens(),
        saveGdriveTokens,
      );
    default:
      throw new AppError('未选择同步方式');
  }
}

function gdriveTokens() {
  const g = store.config.sync.gdrive;
  return {
    accessToken: store.getSecret('sync.gdrive.accessToken'),
    refreshToken: store.getSecret('sync.gdrive.refreshToken'),
    obtainedAt: Number(g.tokenObtainedAt) || 0,
    expiresIn: Number(g.tokenExpiresIn) || 0,
  };
}

async function saveGdriveTokens(t) {
  store.setSecret('sync.gdrive.accessToken', t.accessToken || '');
  if (t.refreshToken) store.setSecret('sync.gdrive.refreshToken', t.refreshToken);
  store.config.sync.gdrive.tokenObtainedAt = Number(t.obtainedAt) || 0;
  store.config.sync.gdrive.tokenExpiresIn = Number(t.expiresIn) || 0;
  await store.saveSecrets();
  await store.saveConfig();
}

async function syncNow({ manual = false } = {}) {
  if (!modOn('sync')) {
    if (manual) throw new AppError('「多端同步」模块未启用：请到「设置 → 模块」里打开');
    return { ok: false, skipped: true };
  }
  const provider = store.config.sync.provider;
  if (provider === 'off') {
    if (manual) throw new AppError('还没有选择同步方式，请先在「同步」里配置');
    return { ok: false, skipped: true };
  }
  if (runtime.sync.running) return { ok: true, skipped: true, toast: '正在同步中，请稍候' };
  runtime.sync.running = true;
  runtime.sync.lastAttemptAt = Date.now();
  runtime.sync.status = 'syncing';
  runtime.sync.lastError = null;
  broadcast();
  try {
    const p = makeProvider(provider);
    const remote = await p.pull();
    const localAll = store.tasks.map(normalizeTask).filter(Boolean);
    const localNotes = store.notes.map(normalizeNote).filter(Boolean);
    const localProjects = store.projects.map(normalizeProject).filter(Boolean);
    const merge = remote ? mergeTasks(localAll, remote.tasks) : { tasks: localAll, tookRemote: false, localNeedsPush: localAll.length > 0 };
    const mergeN = remote ? mergeNotes(localNotes, remote.notes || []) : { notes: localNotes, tookRemote: false, localNeedsPush: localNotes.length > 0 };
    const mergeP = remote ? mergeProjects(localProjects, remote.projects || []) : { projects: localProjects, tookRemote: false, localNeedsPush: localProjects.length > 0 };
    const tookRemote = !!merge.tookRemote || !!mergeN.tookRemote || !!mergeP.tookRemote;
    const needsPush = !!merge.localNeedsPush || !!mergeN.localNeedsPush || !!mergeP.localNeedsPush;
    let pushed = false;
    if (remote) {
      if (merge.tookRemote) store.replaceLocalTasks(merge.tasks);
      if (mergeN.tookRemote) store.replaceLocalNotes(mergeN.notes);
      if (mergeP.tookRemote) store.replaceLocalProjects(mergeP.projects);
      if (tookRemote) store.meta.localUpdatedAt = Date.now();
      if (needsPush) {
        const snap = buildSnapshot(merge.tasks, Date.now(), mergeN.notes, mergeP.projects);
        await p.push(snap);
        pushed = true;
        store.replaceLocalTasks(snap.tasks);
        store.replaceLocalNotes(snap.notes);
        store.replaceLocalProjects(snap.projects);
      }
    } else if (localAll.length > 0 || localNotes.length > 0 || localProjects.length > 0) {
      const snap = buildSnapshot(localAll, Date.now(), localNotes, localProjects);
      await p.push(snap);
      pushed = true;
      store.replaceLocalTasks(snap.tasks);
      store.replaceLocalNotes(snap.notes);
      store.replaceLocalProjects(snap.projects);
    }
    if (tookRemote || pushed) store.scheduleDataSave();
    runtime.sync.status = 'ok';
    runtime.sync.lastSyncAt = Date.now();
    runtime.sync.lastError = null;
    store.meta.syncLastAt = runtime.sync.lastSyncAt;
    const parts = [];
    if (pushed) parts.push('已上传本地改动');
    if (tookRemote) parts.push('已合并云端改动');
    if (!parts.length) parts.push('已是最新');
    return { ok: true, pushed, tookRemote, toast: '同步完成：' + parts.join('，') };
  } catch (err) {
    const msg = toMessage(err);
    runtime.sync.status = 'error';
    runtime.sync.lastError = msg;
    if (manual) throw new AppError(msg);
    return { ok: false, error: msg, silent: true };
  } finally {
    runtime.sync.running = false;
    broadcast();
  }
}

function scheduleAutoSync() {
  if (!store || !modOn('sync') || store.config.sync.provider === 'off') return;
  if (syncDebounceTimer) clearTimeout(syncDebounceTimer);
  syncDebounceTimer = setTimeout(() => {
    syncDebounceTimer = null;
    if (!net.isOnline() || runtime.sync.running) return;
    syncNow({ manual: false }).catch(() => {});
  }, 3500);
}

function tickSync() {
  if (!store || !modOn('sync') || store.config.sync.provider === 'off' || runtime.sync.running) return;
  if (!net.isOnline()) return;
  const interval = clamp(Number(store.config.sync.intervalMin) || 5, 1, 240) * 60000;
  if (Date.now() - (runtime.sync.lastAttemptAt || 0) >= interval) {
    syncNow({ manual: false }).catch(() => {});
  }
}

function tickDida() {
  if (!store) return;
  if (!modOn('dida')) return;
  if (runtime.dida.syncing || runtime.dida.authPending) return;
  if (!isDidaConnected()) return;
  if (!net.isOnline()) return;
  const interval = clamp(Number(store.config.dida.autoRefreshMin) || 10, 1, 240) * 60000;
  if (Date.now() - (runtime.dida.lastAttemptAt || 0) >= interval) {
    refreshDida({ reason: 'auto' }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// 团队协作（共享团队文件 floatdo-team.json，复用当前同步方式的连接信息）
// ---------------------------------------------------------------------------

/** 根据当前「多端同步」的方式 + 团队配置，构造读写团队文件的 Provider */
function makeTeamProvider() {
  const teamProv = (store.config.team && store.config.team.provider) || 'inherit';
  const prov = teamProv === 'folder' ? 'folder' : store.config.sync.provider;
  const s = store.config.sync;
  const teamPath = String(store.config.team.path || '').trim();
  if (prov === 'folder') {
    const dir = teamPath || (teamProv !== 'folder' ? s.folder.dir : '');
    if (!dir) throw new AppError('请先在「多端同步」里填写同步文件夹，或在团队协作里填写「团队文件夹」');
    const p = new FolderProvider({ dir }, 'floatdo-team.json');
    p.rawSnapshot = true; // 团队文件是 { dispatches: [] }，不做个人快照的 tasks 校验
    return p;
  }
  if (prov === 'webdav') {
    if (!s.webdav.url) throw new AppError('请先在「多端同步」里配置 WebDAV 地址与账号，团队协作会复用它们');
    const p = new WebDAVProvider({
      url: s.webdav.url, username: s.webdav.username, password: store.getSecret('sync.webdav.password'),
      allowSelfSigned: s.webdav.allowSelfSigned, remotePath: teamPath || '/floatdo/floatdo-team.json',
    });
    p.rawSnapshot = true;
    return p;
  }
  if (prov === 's3') {
    let prefix = teamPath || 'team/';
    prefix = prefix.replace(/^\/+/, '');
    if (prefix && !prefix.endsWith('/')) prefix += '/';
    const p = new S3Provider({
      endpoint: s.s3.endpoint, region: s.s3.region, bucket: s.s3.bucket, prefix,
      accessKeyId: store.getSecret('sync.s3.accessKeyId'), secretKey: store.getSecret('sync.s3.secretKey'),
      forcePathStyle: s.s3.forcePathStyle,
    }, 'floatdo-team.json');
    p.rawSnapshot = true;
    return p;
  }
  if (prov === 'gdrive') throw new AppError('团队协作暂不支持 Google Drive 直连，请把「多端同步」改为 文件夹 / WebDAV / S3 兼容');
  throw new AppError('团队协作需要先在「多端同步」里选好同步方式（文件夹 / WebDAV / S3 兼容）');
}

async function teamSyncNow({ manual = false } = {}) {
  const t = store.config.team;
  const myName = String(t.myName || '').trim();
  if (!t.enabled) {
    if (manual) throw new AppError('还没有开启团队协作，请先在「设置 → 团队协作」里打开');
    return { ok: false, skipped: true };
  }
  if (!myName) {
    if (manual) throw new AppError('请先填写「我的名字」，同事才能把任务派给你');
    return { ok: false, skipped: true };
  }
  if (runtime.team.running) return { ok: true, skipped: true, toast: '团队同步进行中，请稍候' };
  runtime.team.running = true;
  runtime.team.lastAttemptAt = Date.now();
  runtime.team.status = 'syncing';
  runtime.team.lastError = null;
  broadcast();
  try {
    const p = makeTeamProvider();
    const remote = await p.pull();
    let snapRemote = null;
    if (remote) {
      snapRemote = normalizeTeamSnapshot(remote);
      if (!snapRemote) throw new AppError('团队文件格式不正确（不是浮光团队文件），已停止同步以免覆盖');
    }
    const local = store.team.dispatches.map(normalizeDispatch).filter(Boolean);
    const merge = snapRemote
      ? mergeDispatches(local, snapRemote.dispatches)
      : { dispatches: local, tookRemote: false, localNeedsPush: local.length > 0 };
    let pushed = false;
    if (snapRemote) {
      if (merge.tookRemote) store.replaceDispatches(merge.dispatches);
      if (merge.localNeedsPush) {
        const snap = buildTeamSnapshot(merge.dispatches, Date.now());
        await p.push(snap);
        store.replaceDispatches(snap.dispatches);
        pushed = true;
      }
    } else if (local.length > 0) {
      const snap = buildTeamSnapshot(local, Date.now());
      await p.push(snap);
      store.replaceDispatches(snap.dispatches);
      pushed = true;
    }
    if (merge.tookRemote || pushed) store.scheduleDataSave();
    runtime.team.status = 'ok';
    runtime.team.lastSyncAt = Date.now();
    runtime.team.lastError = null;
    const parts = [];
    if (pushed) parts.push('已上传团队改动');
    if (merge.tookRemote) parts.push('已合并团队新动态');
    if (!parts.length) parts.push('已是最新');
    return { ok: true, pushed, tookRemote: merge.tookRemote, toast: '团队同步完成：' + parts.join('，') };
  } catch (err) {
    const msg = toMessage(err);
    runtime.team.status = 'error';
    runtime.team.lastError = msg;
    if (manual) throw new AppError(msg);
    return { ok: false, error: msg, silent: true };
  } finally {
    runtime.team.running = false;
    broadcast();
  }
}

function scheduleTeamSync() {
  if (!store || !modOn('team') || !store.config.team.enabled || !String(store.config.team.myName || '').trim()) return;
  if (teamDebounceTimer) clearTimeout(teamDebounceTimer);
  teamDebounceTimer = setTimeout(() => {
    teamDebounceTimer = null;
    if (!net.isOnline() || runtime.team.running) return;
    teamSyncNow({ manual: false }).catch(() => {});
  }, 2500);
}

function tickTeam() {
  if (!store || !modOn('team') || !store.config.team.enabled || runtime.team.running) return;
  if (!String(store.config.team.myName || '').trim()) return;
  if (!['folder', 'webdav', 's3'].includes(store.config.sync.provider)) return;
  if (!net.isOnline()) return;
  const interval = clamp(Number(store.config.team.intervalMin) || 5, 1, 240) * 60000;
  if (Date.now() - (runtime.team.lastAttemptAt || 0) >= interval) {
    teamSyncNow({ manual: false }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// 专注计时（专注模块：番茄钟）
// ---------------------------------------------------------------------------

let focusTimer = null;

/** 今天的专注记录存放在 data.json 的 meta.focus（跨天自动归零） */
function todayFocusMeta() {
  const today = todayStr();
  const f = store && store.meta ? store.meta.focus : null;
  if (!f || f.date !== today) return { date: today, count: 0, minutes: 0 };
  return { date: today, count: Number(f.count) || 0, minutes: Number(f.minutes) || 0 };
}

function focusState() {
  const meta = todayFocusMeta();
  const f = runtime.focus || {};
  const active = !!f.active;
  return {
    active,
    endsAt: active ? f.endsAt : 0,
    startedAt: active ? f.startedAt : 0,
    durationMin: active ? f.durationMin : 0,
    countToday: meta.count,
    minutesToday: meta.minutes,
  };
}

function stopFocusTimer() {
  if (focusTimer) {
    clearTimeout(focusTimer);
    focusTimer = null;
  }
}

function resetFocus() {
  stopFocusTimer();
  runtime.focus = { active: false, endsAt: 0, startedAt: 0, durationMin: 0 };
}

function focusComplete() {
  focusTimer = null;
  const f = runtime.focus;
  if (!f || !f.active) return;
  const mins = Number(f.durationMin) || 25;
  runtime.focus = { active: false, endsAt: 0, startedAt: 0, durationMin: 0 };
  const meta = todayFocusMeta();
  meta.count += 1;
  meta.minutes += mins;
  store.meta.focus = meta;
  store.scheduleDataSave();
  showSystemNotification('专注完成', `已完成 ${mins} 分钟专注，起来活动一下吧。今天第 ${meta.count} 个专注`);
  sendToast(`专注完成：${mins} 分钟。今天已完成 ${meta.count} 个专注`, 'success', 4200);
  broadcast();
}

// ---------------------------------------------------------------------------
// 到期提醒（桌面系统通知）
// ---------------------------------------------------------------------------

/** 通用系统通知（专注完成等） */
function showSystemNotification(title, body) {
  let shown = false;
  try {
    if (Notification.isSupported()) {
      const n = new Notification({ title, body, timeoutType: 'default' });
      n.on('click', () => showWidget());
      n.show();
      shown = true;
    }
  } catch (err) {
    console.warn('[floatdo] notification failed:', err && err.message);
  }
  if (!shown && tray) {
    try {
      tray.displayBalloon({ title, content: String(body || '') });
    } catch {
      /* ignore */
    }
  }
  return shown;
}

/** 提醒范围：本地未完成 + 通过工作筛选的滴答任务（被隐藏的任务不打扰） */
function reminderTasks() {
  const fr = applyFilter(modOn('dida') ? store.dida.tasks : [], store.config.filter);
  return [...localOpenTasks(), ...fr.visible];
}

function showTaskNotification(task, now) {
  let shown = false;
  try {
    if (Notification.isSupported()) {
      const { title, body } = reminderMessage(task, now);
      const n = new Notification({ title, body, timeoutType: 'default' });
      n.on('click', () => showWidget());
      n.show();
      shown = true;
    }
  } catch (err) {
    console.warn('[floatdo] notification failed:', err && err.message);
  }
  if (!shown && tray) {
    try {
      tray.displayBalloon({ title: '浮光提醒', content: String(task.title || '') });
    } catch {
      /* ignore */
    }
  }
  return shown;
}

function tickReminders() {
  if (!store || !store.config.reminders) return;
  const now = Date.now();
  const tasks = reminderTasks();
  pruneReminderKeys(runtime.reminded, tasks);
  const due = pickDueReminders(tasks, now, runtime.reminded);
  for (const item of due) {
    runtime.reminded.add(item.key);
    showTaskNotification(item.task, now);
  }
}

function cancelGdriveAuth() {
  gdriveAuthSeq++;
  if (runtime.gdriveAuth) {
    const a = runtime.gdriveAuth;
    runtime.gdriveAuth = null;
    runtime.gdrive.authPending = false;
    try {
      a.server.close();
    } catch {
      /* ignore */
    }
  }
}

async function gdriveAuthorize() {
  const g = store.config.sync.gdrive;
  const clientId = g.clientId.trim();
  const clientSecret = store.getSecret('sync.gdrive.clientSecret');
  if (!clientId) throw new AppError('请先填写 Google OAuth Client ID（在 Google Cloud 控制台创建「桌面应用」类型的 OAuth 客户端）');
  const lp = parseLoopback(g.redirectUri);
  cancelGdriveAuth();
  const seq = ++gdriveAuthSeq;
  const server = await startCallbackServer({
    port: lp.port, host: lp.host, path: lp.path, timeoutMs: 300000,
    successText: 'Google Drive 授权完成，可以关闭此页面并回到浮光。',
  });
  if (seq !== gdriveAuthSeq) {
    server.close();
    throw new AppError('已取消授权');
  }
  const { verifier, challenge } = makePkce();
  const state = crypto.randomBytes(12).toString('hex');
  runtime.gdriveAuth = { seq, server };
  runtime.gdrive.authPending = true;
  broadcast();
  const authUrl = gdriveAuthUrl({ clientId, redirectUri: g.redirectUri, codeChallenge: challenge, state });
  shell.openExternal(authUrl).catch(() => {});

  server.waitForResult().then(async (result) => {
    if (!runtime.gdriveAuth || runtime.gdriveAuth.seq !== seq) return;
    runtime.gdriveAuth = null;
    runtime.gdrive.authPending = false;
    try {
      if (result.error) throw new AppError('授权未完成：' + (result.errorDescription || result.error));
      if (result.state && result.state !== state) throw new AppError('授权回调的 state 校验失败，请重试');
      const data = await gdriveExchangeCode({
        clientId, clientSecret, code: result.code, redirectUri: g.redirectUri, codeVerifier: verifier,
      });
      await saveGdriveTokens({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        obtainedAt: Date.now(),
        expiresIn: data.expires_in || 3600,
      });
      runtime.sync.lastError = null;
      sendToast('Google Drive 授权成功，现在可以测试并同步了', 'success', 4200);
    } catch (err) {
      sendToast('Google Drive 授权失败：' + toMessage(err), 'error', 5600);
    }
    broadcast();
  }).catch((err) => {
    if (!runtime.gdriveAuth || runtime.gdriveAuth.seq !== seq) return;
    runtime.gdriveAuth = null;
    runtime.gdrive.authPending = false;
    sendToast('Google Drive 授权失败：' + toMessage(err), 'error', 5600);
    broadcast();
  });

  return { ok: true, authUrl, toast: '已打开浏览器授权页面，请选择要用于同步的 Google 账号' };
}

async function gdriveDisconnect() {
  cancelGdriveAuth();
  store.setSecret('sync.gdrive.accessToken', '');
  store.setSecret('sync.gdrive.refreshToken', '');
  store.config.sync.gdrive.tokenObtainedAt = 0;
  store.config.sync.gdrive.tokenExpiresIn = 0;
  await store.saveSecrets();
  await store.saveConfig();
  broadcast();
  return { ok: true, toast: '已断开 Google Drive 授权' };
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

function handle(channel, fn) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      const res = await fn(...args);
      if (res && typeof res === 'object' && 'ok' in res) return res;
      return { ok: true, ...(res && typeof res === 'object' ? res : {}) };
    } catch (err) {
      return { ok: false, error: toMessage(err) };
    }
  });
}

const ALLOWED_SECRET_SET = [
  'dida.clientSecret', 'sync.webdav.password', 'sync.s3.accessKeyId', 'sync.s3.secretKey', 'sync.gdrive.clientSecret',
  'ai.apiKey',
];

// ---------------------------------------------------------------------------
// AI workbench helpers
// ---------------------------------------------------------------------------

function aiCreds() {
  const a = store.config.ai || {};
  const baseUrl = a.baseUrl || '';
  let apiKey = store.getSecret('ai.apiKey');
  // 本机 Magpie 网关接受任意 key：用户没填时用 magpie-floatdo，方便在 Magpie 的用量里认出浮光
  if (!apiKey && isMagpieEndpoint(baseUrl)) apiKey = MAGPIE_DEFAULT_KEY;
  return { baseUrl, model: a.model, transcribeModel: a.transcribeModel || '', apiKey };
}

/** 本地 Ollama 之类不需要 API Key；其它服务需要填写 Key */
function aiConfigured() {
  const a = store.config.ai || {};
  const url = String(a.baseUrl || '').trim();
  const model = String(a.model || '').trim();
  if (!url || !model) return false;
  if (store.hasSecret('ai.apiKey')) return true;
  return /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(url);
}

/** 把此刻的工作台数据整理成给 AI 的只读上下文：未完成待办（已按工作筛选）、今天已完成、最近笔记 */
function aiContext() {
  const today = todayStr();
  const now = Date.now();
  const fr = applyFilter(store.dida.tasks, store.config.filter);
  const open = [...localOpenTasks().map((t) => ({ ...t, source: 'local', listName: null })), ...fr.visible];
  const tasks = open
    .map((t) => {
      const overdue = !!(t.due && (t.due < today || (t.due === today && t.dueAt && !t.allDay && new Date(t.dueAt).getTime() < now)));
      return {
        id: t.id, title: t.title, notes: t.notes || '', due: t.due || null, dueTime: t.dueTime || null,
        priority: t.priority || 0, listName: t.listName || null, source: t.source, overdue,
      };
    })
    .sort((a, b) => (b.overdue ? 1 : 0) - (a.overdue ? 1 : 0) || (b.priority || 0) - (a.priority || 0) || String(a.due || '9999-12-31').localeCompare(String(b.due || '9999-12-31')));
  const dayStart = startOfToday(now);
  const doneToday = [
    ...store.tasks.filter((t) => !t.deleted && t.done && t.doneAt && t.doneAt >= dayStart).map((t) => ({ title: t.title })),
    ...runtime.recentDone.filter((r) => r.completedAt >= dayStart).map((r) => ({ title: r.title })),
  ];
  const notes = store.notes
    .filter((n) => !n.deleted)
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, 6)
    .map((n) => ({ title: n.title, body: n.body }));
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
  return { today, weekday: weekdays[new Date().getDay()], tasks, doneToday, notes };
}

function aiPublicInfo() {
  const a = store.config.ai || {};
  return {
    provider: a.provider || 'openai',
    baseUrl: a.baseUrl || '',
    model: a.model || '',
    transcribeModel: a.transcribeModel || '',
    hasKey: store.hasSecret('ai.apiKey'),
    ready: aiConfigured(),
    presets: AI_PRESETS,
  };
}

function registerIpc() {
  handle('state:get', () => ({ ok: true, state: buildState() }));

  // ---- tasks ----
  handle('task:add', (payload = {}) => {
    const task = store.addTask(payload || {});
    broadcast();
    scheduleAutoSync();
    return { ok: true, id: task.id };
  });

  handle('task:update', (id, patch = {}) => {
    if (typeof id !== 'string' || id.startsWith('dida:')) throw new AppError('滴答清单的任务请在滴答清单里修改');
    if (id.startsWith('team:')) throw new AppError('团队派发的任务不能在这里改，请让发布人修改');
    store.updateTask(id, patch || {});
    broadcast();
    scheduleAutoSync();
    return { ok: true };
  });

  handle('task:delete', (id) => {
    if (typeof id !== 'string') throw new AppError('任务不存在');
    if (id.startsWith('dida:')) throw new AppError('滴答清单的任务请在滴答清单里删除，浮光不会改动它');
    if (id.startsWith('team:')) throw new AppError('团队派发的任务请让发布人在「设置 → 团队协作」里撤回');
    store.deleteTask(id);
    broadcast();
    scheduleAutoSync();
    return { ok: true };
  });

  handle('task:toggle', async (id, done) => {
    if (typeof id !== 'string') throw new AppError('任务不存在');
    if (id.startsWith('team:')) {
      const did = id.slice(5);
      store.setDispatchStatus(did, done ? 'done' : 'open');
      const d = store.team.dispatches.find((x) => x.id === did);
      broadcast();
      scheduleTeamSync();
      return { ok: true, toast: done ? `已完成${d && d.from ? `，回执会同步给 ${d.from}` : '，回执稍后同步给同事'}` : undefined };
    }
    if (id.startsWith('dida:')) {
      if (!done) return { ok: true };
      const t = store.dida.tasks.find((x) => x.id === id);
      if (!t) throw new AppError('任务已不存在，请刷新滴答清单');
      if (!isDidaConnected()) {
        runtime.dida.needsAuth = store.config.dida.connected ? true : runtime.dida.needsAuth;
        throw new AppError('滴答清单未连接或授权已过期，请到「设置 → 滴答清单」重新连接');
      }
      const client = new DidaClient({ region: store.config.dida.region, accessToken: store.getSecret('dida.accessToken') });
      try {
        await client.completeTask(t.remoteProjectId, t.remoteId);
      } catch (err) {
        const msg = toMessage(err);
        runtime.dida.lastError = msg;
        if (err instanceof DidaApiError && err.status === 401) runtime.dida.needsAuth = true;
        if (err instanceof DidaApiError && err.status === 404) refreshDida({ reason: 'background' }).catch(() => {});
        broadcast();
        throw new AppError('未完成：' + msg);
      }
      store.removeDidaTask(id);
      runtime.recentDone.unshift({
        id, title: t.title, listName: t.listName, listColor: t.listColor, completedAt: Date.now(),
      });
      runtime.recentDone = runtime.recentDone.slice(0, 50);
      broadcast();
      return { ok: true, toast: `已完成「${t.title.slice(0, 22)}」，并同步到滴答清单` };
    }
    store.setTaskDone(id, !!done);
    // 重复任务（重复模块）：完成后按规则生成下一次
    let spawned = null;
    if (done && modOn('repeat')) {
      const t = store.findLocalTask(id);
      if (t && t.repeat) {
        const nextDue = nextRepeatDue(t.due, t.repeat, todayStr());
        if (nextDue) {
          const nt = store.addTask({ title: t.title, notes: t.notes, priority: t.priority, assignee: t.assignee, repeat: t.repeat, due: nextDue });
          spawned = { id: nt.id, due: nextDue };
        }
      }
    }
    broadcast();
    scheduleAutoSync();
    return { ok: true, spawned, toast: spawned ? `已完成，已排好下一次（${spawned.due}）` : undefined };
  });

  // ---- 功能模块：项目（projects） ----
  handle('project:add', (payload = {}) => {
    requireModule('projects');
    const p = store.addProject(payload || {});
    broadcast();
    scheduleAutoSync();
    return { ok: true, id: p.id, toast: `已创建项目「${p.name}」` };
  });

  handle('project:update', (id, patch = {}) => {
    requireModule('projects');
    if (typeof id !== 'string') throw new AppError('项目不存在');
    store.updateProject(id, patch || {});
    broadcast();
    scheduleAutoSync();
    return { ok: true };
  });

  handle('project:delete', (id) => {
    requireModule('projects');
    if (typeof id !== 'string') throw new AppError('项目不存在');
    const moved = store.deleteProject(id);
    broadcast();
    scheduleAutoSync();
    return { ok: true, toast: moved ? `已删除项目，${moved} 项任务回到「未归属」` : '已删除项目' };
  });

  // ---- 功能模块：专注计时 / 习惯打卡 ----
  handle('focus:start', async (payload = {}) => {
    requireModule('focus');
    if (runtime.focus && runtime.focus.active) throw new AppError('正在专注中，先结束当前这一段');
    const wanted = Number(payload && payload.minutes);
    const minutes = [15, 25, 45, 60].includes(wanted) ? wanted : 25;
    const now = Date.now();
    runtime.focus = { active: true, startedAt: now, endsAt: now + minutes * 60000, durationMin: minutes };
    stopFocusTimer();
    focusTimer = setTimeout(focusComplete, minutes * 60000);
    broadcast();
    return { ok: true, toast: `开始专注 ${minutes} 分钟，加油` };
  });

  handle('focus:cancel', async () => {
    if (runtime.focus && runtime.focus.active) {
      resetFocus();
      broadcast();
      return { ok: true, toast: '已结束这一段专注' };
    }
    return { ok: true };
  });

  handle('habit:add', (payload = {}) => {
    requireModule('habits');
    const h = store.addHabit(payload && payload.name);
    broadcast();
    return { ok: true, id: h.id };
  });

  handle('habit:toggle', (id, date) => {
    requireModule('habits');
    if (typeof id !== 'string') throw new AppError('习惯不存在');
    const h = store.toggleHabit(id, date);
    broadcast();
    return { ok: true, records: h.records };
  });

  handle('habit:delete', (id) => {
    requireModule('habits');
    if (typeof id !== 'string') throw new AppError('习惯不存在');
    store.deleteHabit(id);
    broadcast();
    return { ok: true };
  });

  // ---- team collaboration ----
  handle('team:save', async (values = {}) => {
    const v = values && typeof values === 'object' ? values : {};
    store.setConfigPath('team.enabled', !!v.enabled);
    store.setConfigPath('team.myName', String(v.myName == null ? '' : v.myName).replace(/\s+/g, ' ').trim().slice(0, 40));
    store.setConfigPath('team.path', String(v.path == null ? '' : v.path).trim().slice(0, 300));
    store.setConfigPath('team.intervalMin', clamp(Number(v.intervalMin) || 5, 1, 240));
    if (v.provider === 'inherit' || v.provider === 'folder') {
      store.setConfigPath('team.provider', v.provider);
    }
    runtime.team.status = 'idle';
    runtime.team.lastError = null;
    runtime.team.lastAttemptAt = Date.now();
    await store.saveConfig();
    broadcast();
    if (store.config.team.enabled && String(store.config.team.myName || '').trim()) scheduleTeamSync();
    return { ok: true };
  });

  handle('team:test', async () => {
    requireModule('team');
    if (!String(store.config.team.myName || '').trim()) throw new AppError('请先填写「我的名字」');
    const p = makeTeamProvider();
    const msg = await p.test();
    return { ok: true, message: typeof msg === 'string' ? msg : '团队存储可读写' };
  });

  handle('team:sync', async () => {
    requireModule('team');
    return teamSyncNow({ manual: true });
  });

  handle('dispatch:add', (payload = {}) => {
    requireModule('team');
    if (!store.config.team.enabled) throw new AppError('请先在「设置 → 团队协作」开启团队协作');
    const myName = String(store.config.team.myName || '').trim();
    if (!myName) throw new AppError('请先在「设置 → 团队协作」填写「我的名字」');
    const title = String(payload.title == null ? '' : payload.title).trim();
    if (!title) throw new AppError('请填写要派发的任务内容');
    const assignee = String(payload.assignee == null ? '' : payload.assignee).trim();
    if (!assignee) throw new AppError('请填写负责人（同事的名字）');
    const d = store.addDispatch({ title, notes: payload.notes || '', assignee, from: myName, due: payload.due || null, priority: payload.priority || 0 });
    broadcast();
    scheduleTeamSync();
    return { ok: true, id: d.id, toast: `已派发给 ${assignee}，稍后自动同步给团队` };
  });

  handle('dispatch:update', (id, patch = {}) => {
    if (typeof id !== 'string') throw new AppError('派发不存在');
    store.updateDispatch(id, patch || {});
    broadcast();
    scheduleTeamSync();
    return { ok: true };
  });

  handle('dispatch:complete', (id, done) => {
    if (typeof id !== 'string') throw new AppError('派发不存在');
    store.setDispatchStatus(id, done ? 'done' : 'open');
    broadcast();
    scheduleTeamSync();
    return { ok: true };
  });

  handle('dispatch:delete', (id) => {
    if (typeof id !== 'string') throw new AppError('派发不存在');
    store.deleteDispatch(id);
    broadcast();
    scheduleTeamSync();
    return { ok: true, toast: '已撤回该派发' };
  });

  // ---- notes ----
  handle('note:add', (payload = {}) => {
    requireModule('notes');
    const note = store.addNote(payload || {});
    broadcast();
    scheduleAutoSync();
    return { ok: true, id: note.id };
  });

  handle('note:update', (id, patch = {}) => {
    requireModule('notes');
    if (typeof id !== 'string') throw new AppError('笔记不存在');
    store.updateNote(id, patch || {});
    broadcast();
    scheduleAutoSync();
    return { ok: true };
  });

  handle('note:delete', (id) => {
    requireModule('notes');
    if (typeof id !== 'string') throw new AppError('笔记不存在');
    store.deleteNote(id);
    broadcast();
    scheduleAutoSync();
    return { ok: true };
  });

  // ---- AI workbench ----
  function requireAi() {
    requireModule('ai');
    if (!aiConfigured()) {
      throw new AppError('尚未配置 AI 助手：请到「设置 → AI 助手」选择服务商，填写接口地址、模型和 API Key（本地 Ollama 可不填 Key）');
    }
  }

  handle('ai:chat', async (payload = {}) => {
    requireAi();
    const history = Array.isArray(payload.messages) ? payload.messages : [];
    const r = await aiChatOnce({ ...aiCreds(), messages: buildChatMessages(history, aiContext()) });
    return { ok: true, reply: r.content, model: r.model };
  });

  handle('ai:brief', async (kind) => {
    requireAi();
    const ctx = aiContext();
    if (!ctx.tasks.length && !ctx.doneToday.length && !ctx.notes.length) {
      throw new AppError('现在还没有待办或笔记，先记点内容再让 AI 总结吧');
    }
    const r = await aiChatOnce({ ...aiCreds(), messages: buildBriefMessages(ctx, kind === 'weekly' ? 'weekly' : 'brief') });
    return { ok: true, reply: r.content, model: r.model };
  });

  handle('ai:breakdown', async (payload = {}) => {
    requireAi();
    const ctx = aiContext();
    let target = null;
    if (payload && typeof payload.taskId === 'string') target = ctx.tasks.find((t) => t.id === payload.taskId) || null;
    if (!target) target = ctx.tasks[0] || null; // 最紧急的一条：逾期优先，其次优先级、到期日
    if (!target) throw new AppError('现在没有待办可以拆解，先添加一条任务吧');
    const r = await aiChatOnce({ ...aiCreds(), messages: buildBreakdownMessages(target, ctx), temperature: 0.2 });
    const items = parseBreakdown(r.content);
    if (!items.length) throw new AppError('AI 没有返回可用的步骤，请再试一次或换一个更擅长按格式输出的模型');
    return { ok: true, task: { id: target.id, title: target.title }, items };
  });

  handle('ai:polish', async (payload = {}) => {
    requireAi();
    const note = store.findNote(payload && payload.noteId);
    if (!note) throw new AppError('笔记不存在或已删除');
    if (!String(note.body || '').trim() && !String(note.title || '').trim()) throw new AppError('这篇笔记还是空的，先写点内容再让 AI 整理');
    const r = await aiChatOnce({ ...aiCreds(), messages: buildPolishMessages(note), temperature: 0.2 });
    const out = r.content.replace(/^```(?:markdown|md)?\s*/i, '').replace(/\s*```$/i, '').trim();
    return { ok: true, reply: out, title: titleFromReply(out) };
  });

  handle('ai:test', async () => {
    requireAi();
    // 不限制 max_tokens：推理类模型（如 Magpie 路由到的 deepseek / gpt 系）会先用 token 思考，限太小会得到空回复
    const r = await aiChatOnce({
      ...aiCreds(),
      messages: [{ role: 'user', content: '请只回复两个字：可用' }],
      timeoutMs: 45000,
      temperature: 0,
    });
    return { ok: true, reply: r.content, model: r.model };
  });

  // 从端点拉取模型列表（GET {baseUrl}/models）；设置页用来做下拉选择
  handle('ai:listModels', async (payload = {}) => {
    const saved = aiCreds();
    const baseUrl = typeof payload.baseUrl === 'string' && payload.baseUrl.trim() ? payload.baseUrl.trim() : saved.baseUrl;
    let apiKey = typeof payload.apiKey === 'string' ? payload.apiKey.trim() : '';
    if (!apiKey) {
      const sameAsSaved = String(baseUrl).trim() === String(saved.baseUrl || '').trim();
      apiKey = sameAsSaved ? saved.apiKey : isMagpieEndpoint(baseUrl) ? MAGPIE_DEFAULT_KEY : store.getSecret('ai.apiKey');
    }
    const r = await aiListModels({ baseUrl, apiKey });
    return { ok: true, ...r };
  });

  // 探测本机是否在运行 Magpie 网关（127.0.0.1:3425，读 ~/.config/magpie/settings.json 的端口）
  handle('ai:detectMagpie', async () => {
    const r = await aiDetectMagpie();
    return { ok: true, ...r };
  });

  handle('ai:audioPick', async () => {
    const parent = settingsWin && settingsWin.isVisible() ? settingsWin : widgetWin;
    const res = await dialog.showOpenDialog(parent, {
      title: '选择录音文件',
      properties: ['openFile'],
      filters: [{ name: '录音 / 音频', extensions: ['mp3', 'm4a', 'wav', 'ogg', 'oga', 'webm', 'mp4', 'flac', 'aac', 'amr', 'opus'] }],
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: true, canceled: true };
    return { ok: true, canceled: false, path: res.filePaths[0], name: path.basename(res.filePaths[0]) };
  });

  handle('ai:transcribe', async (payload = {}) => {
    requireModule('ai');
    const filePath = typeof payload.path === 'string' ? payload.path : '';
    if (!filePath) throw new AppError('请先选择一段录音文件');
    const creds = aiCreds();
    const r = await aiTranscribe({ baseUrl: creds.baseUrl, apiKey: creds.apiKey, model: creds.transcribeModel, filePath, language: 'zh' });
    if (!r.text) throw new AppError('没有识别出任何文字：录音可能太短或没有人声');
    return { ok: true, text: r.text, model: r.model };
  });

  handle('ai:meeting', async (payload = {}) => {
    requireAi();
    const transcript = String(payload.transcript == null ? '' : payload.transcript).trim();
    if (!transcript) throw new AppError('没有可分析的转写文字');
    const ctx = aiContext();
    const r = await aiChatOnce({ ...aiCreds(), messages: buildMeetingMessages(transcript, ctx), temperature: 0.2, timeoutMs: 90000 });
    const meeting = parseMeeting(r.content);
    if (!meeting) throw new AppError('AI 没有返回可用的会议纪要，请再试一次或换一个更擅长按格式输出的模型');
    return { ok: true, meeting, transcript };
  });

  // ---- config / secrets ----
  handle('config:set', async (pathStr, value) => {
    if (typeof pathStr !== 'string') throw new AppError('无效的设置项');
    if (pathStr === 'dida.redirectUri' || pathStr === 'sync.gdrive.redirectUri') parseLoopback(value);
    const prevRegion = store.config.dida.region;
    const prevClientId = store.config.dida.clientId;
    store.setConfigPath(pathStr, value);

    if (pathStr === 'dida.region' && store.config.dida.region !== prevRegion) {
      store.setSecret('dida.accessToken', '');
      store.setSecret('dida.refreshToken', '');
      store.config.dida.connected = false;
      store.config.dida.authMode = '';
      store.config.dida.tokenObtainedAt = 0;
      store.config.dida.tokenExpiresAt = 0;
      runtime.dida.needsAuth = false;
      runtime.dida.lastError = null;
      runtime.recentDone = [];
      store.clearDidaMirror();
      cancelDidaAuth();
      await store.saveSecrets();
    }
    if (pathStr === 'dida.clientId' && store.config.dida.clientId !== prevClientId) {
      // Changing the app invalidates the previous grant.
      store.setSecret('dida.accessToken', '');
      store.setSecret('dida.refreshToken', '');
      store.config.dida.connected = false;
      store.config.dida.authMode = '';
      store.config.dida.tokenObtainedAt = 0;
      store.config.dida.tokenExpiresAt = 0;
      runtime.dida.needsAuth = false;
      runtime.recentDone = [];
      store.clearDidaMirror();
      await store.saveSecrets();
    }
    if (pathStr === 'autoLaunch') applyAutoLaunch();
    if (pathStr === 'shortcut' || pathStr === 'shortcutEnabled') applyShortcut();
    if (pathStr === 'alwaysOnTop' && widgetWin && !widgetWin.isDestroyed()) {
      widgetWin.setAlwaysOnTop(!!store.config.alwaysOnTop, 'floating');
    }
    if (pathStr === 'opacity' && widgetWin && !widgetWin.isDestroyed()) {
      widgetWin.setOpacity(clamp(Number(store.config.opacity) || 1, 0.45, 1));
    }
    if (pathStr === 'theme') applyThemeToSettings();
    if (pathStr === 'reminders' && store.config.reminders) tickReminders();
    if (pathStr.startsWith('modules.')) {
      const mid = pathStr.slice('modules.'.length);
      // 关掉模块时顺手停掉它的后台状态：专注计时、滴答授权等待
      if (mid === 'focus' && !store.config.modules.focus) resetFocus();
      if (mid === 'dida' && !store.config.modules.dida) cancelDidaAuth();
    }
    if (pathStr === 'sync.provider') {
      runtime.sync.status = 'idle';
      runtime.sync.lastError = null;
      runtime.sync.running = false;
      // Give the user time to fill in the provider form before the first automatic attempt.
      runtime.sync.lastAttemptAt = Date.now();
    }
    await store.saveConfig();
    broadcast();
    return { ok: true };
  });

  handle('secret:set', async (key, value) => {
    if (!ALLOWED_SECRET_SET.includes(key)) throw new AppError('不允许修改的凭据项');
    store.setSecret(key, value);
    await store.saveSecrets();
    broadcast();
    return { ok: true };
  });

  // ---- widget window ----
  handle('widget:collapse', (flag) => {
    applyCollapsed(!!flag);
    return { ok: true };
  });
  handle('widget:hide', () => {
    hideWidget();
    return { ok: true };
  });
  handle('widget:setTab', async (tab) => {
    store.setConfigPath('widget.tab', tab);
    await store.saveConfig();
    broadcast();
    return { ok: true };
  });
  handle('widget:dragStart', () => {
    if (!widgetWin || widgetWin.isDestroyed()) return { ok: true };
    const b = widgetWin.getBounds();
    runtime.dragStart = { x: b.x, y: b.y, w: b.width, h: b.height };
    return { ok: true };
  });
  handle('widget:dragTo', (dx, dy) => {
    if (!widgetWin || widgetWin.isDestroyed() || !runtime.dragStart) return { ok: true };
    const s = runtime.dragStart;
    const area = displayFor(s.x + s.w / 2, s.y + s.h / 2).workArea;
    const x = clamp(Math.round(s.x + Number(dx || 0)), area.x - Math.round(s.w * 0.35), area.x + area.width - Math.round(s.w * 0.65));
    const y = clamp(Math.round(s.y + Number(dy || 0)), area.y, area.y + area.height - 36);
    suppressBounds = true;
    widgetWin.setPosition(x, y);
    return { ok: true };
  });
  handle('widget:dragEnd', async () => {
    runtime.dragStart = null;
    if (widgetWin && !widgetWin.isDestroyed()) {
      const b = widgetWin.getBounds();
      store.config.window = store.config.widget.collapsed
        ? { ...store.config.window, x: b.x, y: b.y }
        : { ...store.config.window, x: b.x, y: b.y, width: b.width, height: b.height };
      await store.saveConfig();
    }
    setTimeout(() => { suppressBounds = false; }, 120);
    return { ok: true };
  });
  handle('widget:resizeStart', () => {
    if (!widgetWin || widgetWin.isDestroyed()) return { ok: true };
    const b = widgetWin.getBounds();
    runtime.resizeStart = { w: b.width, h: b.height };
    return { ok: true };
  });
  handle('widget:resizeTo', (dw, dh) => {
    if (!widgetWin || widgetWin.isDestroyed() || !runtime.resizeStart) return { ok: true };
    const area = displayFor(widgetWin.getBounds().x, widgetWin.getBounds().y).workArea;
    const s = runtime.resizeStart;
    const w = clamp(Math.round(s.w + Number(dw || 0)), MIN_EXPANDED_WIDTH, Math.min(MAX_EXPANDED_WIDTH, area.width));
    const h = clamp(Math.round(s.h + Number(dh || 0)), MIN_EXPANDED_HEIGHT, Math.min(MAX_EXPANDED_HEIGHT, area.height));
    suppressBounds = true;
    widgetWin.setBounds({ x: widgetWin.getBounds().x, y: widgetWin.getBounds().y, width: w, height: h });
    return { ok: true };
  });
  handle('widget:resizeEnd', async () => {
    runtime.resizeStart = null;
    if (widgetWin && !widgetWin.isDestroyed() && !store.config.widget.collapsed) {
      const b = widgetWin.getBounds();
      store.config.window = { ...store.config.window, x: b.x, y: b.y, width: b.width, height: b.height };
      await store.saveConfig();
    }
    setTimeout(() => { suppressBounds = false; }, 120);
    return { ok: true };
  });

  // ---- settings ----
  handle('settings:open', (tab) => {
    openSettings(typeof tab === 'string' ? tab : undefined);
    return { ok: true };
  });

  // ---- dida ----
  handle('dida:saveCredentials', async (payload = {}) => {
    const p = payload || {};
    const region = p.region === 'intl' ? 'intl' : 'cn';
    const clientId = String(p.clientId || '').trim().slice(0, 200);
    const redirectUri = String(p.redirectUri || '').trim();
    parseLoopback(redirectUri);
    const prevRegion = store.config.dida.region;
    const prevClientId = store.config.dida.clientId;
    const prevHasSecret = store.hasSecret('dida.clientSecret');
    store.setConfigPath('dida.region', region);
    store.setConfigPath('dida.clientId', clientId);
    store.setConfigPath('dida.redirectUri', redirectUri);
    if (typeof p.clientSecret === 'string' && p.clientSecret !== '') {
      store.setSecret('dida.clientSecret', p.clientSecret.trim());
    }
    const changedApp = region !== prevRegion || clientId !== prevClientId;
    if (changedApp && (prevHasSecret || prevClientId)) {
      store.setSecret('dida.accessToken', '');
      store.setSecret('dida.refreshToken', '');
      store.config.dida.connected = false;
      store.config.dida.authMode = '';
      store.config.dida.tokenObtainedAt = 0;
      store.config.dida.tokenExpiresAt = 0;
      runtime.dida.needsAuth = false;
      runtime.dida.lastError = null;
      runtime.recentDone = [];
      store.clearDidaMirror();
      cancelDidaAuth();
    }
    await store.saveSecrets();
    await store.saveConfig();
    broadcast();
    return { ok: true };
  });

  handle('dida:authorize', async () => {
    requireModule('dida');
    const res = await didaAuthorize();
    return res;
  });

  handle('dida:cancelAuth', () => {
    cancelDidaAuth();
    broadcast();
    return { ok: true };
  });

  handle('dida:submitCallback', async (input) => {
    const res = await didaSubmitCallback(input);
    return res;
  });

  handle('dida:syncNow', async () => {
    requireModule('dida');
    const res = await refreshDida({ reason: 'manual' });
    return res;
  });

  handle('dida:disconnect', async () => didaDisconnect());

  // 直接用滴答清单网页版里生成的「API 口令」登录（不需要注册开发者应用）
  handle('dida:tokenLogin', async (payload = {}) => {
    requireModule('dida');
    const p = typeof payload === 'string' ? { token: payload } : payload || {};
    const token = String(p.token == null ? '' : p.token).trim().replace(/^Bearer\s+/i, '').trim();
    if (!token) throw new AppError('请先粘贴滴答清单网页版里生成的 API 口令');
    if (/\s/.test(token)) throw new AppError('API 口令中间不应该有空格或换行，请确认复制完整');
    if (token.length < 8) throw new AppError('API 口令看起来不完整，请重新复制');
    const region = p.region === 'intl' || p.region === 'cn' ? p.region : store.config.dida.region;
    if (region !== store.config.dida.region) {
      store.setConfigPath('dida.region', region);
      store.setSecret('dida.accessToken', '');
      store.setSecret('dida.refreshToken', '');
      store.config.dida.connected = false;
      store.config.dida.authMode = '';
      runtime.recentDone = [];
      store.clearDidaMirror();
      cancelDidaAuth();
    }
    const client = new DidaClient({ region, accessToken: token });
    let projects;
    try {
      projects = await client.listProjects();
    } catch (err) {
      if (err instanceof DidaApiError && err.status === 401) {
        throw new AppError('API 口令无效或已过期（401）：请确认复制完整，或到滴答清单网页版重新生成一个');
      }
      if (err instanceof DidaApiError && err.status === 403) {
        throw new AppError('这个 API 口令没有任务读写权限（403）：请确认它来自滴答清单网页版「设置 → 账户与安全 → API 口令」');
      }
      throw err;
    }
    const now = Date.now();
    store.setSecret('dida.accessToken', token);
    store.setSecret('dida.refreshToken', '');
    store.config.dida.connected = true;
    store.config.dida.authMode = 'token';
    store.config.dida.tokenObtainedAt = now;
    store.config.dida.tokenExpiresAt = 0; // API 口令不过期；失效时刷新会拿到 401 并提示重新登录
    runtime.dida.needsAuth = false;
    runtime.dida.lastError = null;
    await store.saveSecrets();
    await store.saveConfig();
    broadcast();
    let summary = null;
    try {
      summary = await refreshDida({ reason: 'token' });
    } catch (err) {
      runtime.dida.lastError = toMessage(err);
    }
    const extra = summary && summary.total >= 0 ? `：拉取到 ${summary.total} 项待办${summary.hidden ? `，按工作筛选隐藏 ${summary.hidden} 项` : ''}` : '';
    return { ok: true, projects: Array.isArray(projects) ? projects.length : 0, toast: `已用 API 口令连接滴答清单${extra}` };
  });

  handle('dida:openWeb', async () => {
    const url = store.config.dida.region === 'intl' ? 'https://ticktick.com/webapp/' : 'https://dida365.com/webapp/';
    await shell.openExternal(url);
    return { ok: true, url };
  });

  // ---- filter ----
  handle('filter:preview', (rules) => {
    const normalized = normalizeFilter(rules);
    const tasks = store.dida.tasks;
    const items = tasks.map((t) => {
      const e = evaluateTask(t, normalized);
      return {
        id: t.id,
        title: t.title,
        listId: t.listId,
        listName: t.listName,
        listColor: t.listColor,
        due: t.due,
        tags: t.tags || [],
        visible: e.visible,
        reason: e.reason,
      };
    });
    const visibleCount = items.filter((i) => i.visible).length;
    return { ok: true, total: tasks.length, visibleCount, hiddenCount: tasks.length - visibleCount, items };
  });

  // ---- sync ----
  handle('sync:save', async (provider, values, secrets) => {
    if (!PROVIDER_VALUE_KEYS[provider]) throw new AppError('未知的同步方式');
    if (provider === 'gdrive' && values && 'redirectUri' in values) parseLoopback(values.redirectUri);
    if (provider === 'webdav' && values && 'remotePath' in values) {
      const rp = String(values.remotePath || '').trim();
      if (!rp.startsWith('/')) throw new AppError('远程路径需以 / 开头，例如 /home/floatdo/floatdo-sync.json');
    }
    store.setProviderValues(provider, values || {});
    const allowedSecrets = {
      webdav: ['sync.webdav.password'],
      s3: ['sync.s3.accessKeyId', 'sync.s3.secretKey'],
      gdrive: ['sync.gdrive.clientSecret'],
      folder: [],
    }[provider];
    if (secrets && typeof secrets === 'object') {
      for (const key of allowedSecrets) {
        if (typeof secrets[key] === 'string' && secrets[key] !== '') store.setSecret(key, secrets[key]);
      }
    }
    runtime.sync.status = 'idle';
    runtime.sync.lastError = null;
    if (store.config.sync.provider === provider) runtime.sync.lastAttemptAt = Date.now();
    await store.saveSecrets();
    await store.saveConfig();
    broadcast();
    return { ok: true };
  });

  handle('sync:test', async (provider) => {
    if (!PROVIDER_VALUE_KEYS[provider]) throw new AppError('未知的同步方式');
    const p = makeProvider(provider);
    const message = await p.test();
    return { ok: true, message };
  });

  handle('sync:now', async () => {
    const res = await syncNow({ manual: true });
    return res;
  });

  handle('sync:gdriveAuthorize', async () => gdriveAuthorize());
  handle('sync:gdriveDisconnect', async () => gdriveDisconnect());

  // ---- data ----
  handle('data:export', async () => {
    const parent = settingsWin && settingsWin.isVisible() ? settingsWin : widgetWin;
    const res = await dialog.showSaveDialog(parent, {
      title: '导出浮光备份',
      defaultPath: `floatdo-backup-${todayStr()}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return { ok: true, canceled: true };
    const payload = {
      app: 'floatdo', kind: 'backup', version: 1, exportedAt: new Date().toISOString(),
      tasks: store.tasks, notes: store.notes, projects: store.projects, habits: store.habits, team: store.team, dida: store.dida, config: store.config,
    };
    await fsp.writeFile(res.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { ok: true, toast: '备份已导出（不包含任何密钥与授权令牌）' };
  });

  handle('data:import', async () => {
    const parent = settingsWin && settingsWin.isVisible() ? settingsWin : widgetWin;
    const res = await dialog.showOpenDialog(parent, {
      title: '导入浮光备份', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: true, canceled: true };
    let raw;
    try {
      raw = JSON.parse(await fsp.readFile(res.filePaths[0], 'utf8'));
    } catch {
      throw new AppError('这个文件不是有效的 JSON 备份');
    }
    if (!raw || !Array.isArray(raw.tasks)) throw new AppError('备份文件格式不正确：缺少 tasks 列表');
    if (raw.notes !== undefined && !Array.isArray(raw.notes)) throw new AppError('备份文件格式不正确：notes 应为列表');
    const merge = mergeTasks(store.tasks, raw.tasks);
    store.replaceLocalTasks(merge.tasks);
    const mergeN = mergeNotes(store.notes, Array.isArray(raw.notes) ? raw.notes : []);
    store.replaceLocalNotes(mergeN.notes);
    const mergeP = mergeProjects(store.projects, Array.isArray(raw.projects) ? raw.projects : []);
    store.replaceLocalProjects(mergeP.projects);
    const teamIncoming = raw.team && Array.isArray(raw.team.dispatches) ? raw.team.dispatches : [];
    if (teamIncoming.length) {
      const mergeD = mergeDispatches(store.team.dispatches, teamIncoming);
      store.replaceDispatches(mergeD.dispatches);
    }
    store.meta.localUpdatedAt = Date.now();
    await store.saveData();
    broadcast();
    scheduleAutoSync();
    const nTasks = store.tasks.filter((t) => !t.deleted).length;
    const nNotes = store.notes.filter((n) => !n.deleted).length;
    return { ok: true, toast: `已导入并合并本地待办 ${nTasks} 项${nNotes ? `、笔记 ${nNotes} 篇` : ''}` };
  });

  handle('data:clearCompleted', async () => {
    const n = store.clearCompleted();
    if (n) {
      await store.saveData();
      scheduleAutoSync();
    }
    broadcast();
    return { ok: true, toast: n ? `已清除 ${n} 项已完成的本地待办` : '没有需要清除的已完成待办' };
  });

  handle('clipboard:write', (text) => {
    clipboard.writeText(String(text == null ? '' : text));
    return { ok: true };
  });

  handle('dialog:chooseFolder', async (current) => {
    const parent = settingsWin && settingsWin.isVisible() ? settingsWin : undefined;
    const res = await dialog.showOpenDialog(parent, {
      title: '选择用于同步的文件夹',
      defaultPath: typeof current === 'string' && current ? current : undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: true, canceled: true };
    return { ok: true, path: res.filePaths[0] };
  });

  handle('app:openDataDir', async () => {
    const err = await shell.openPath(app.getPath('userData'));
    if (err) throw new AppError('无法打开数据文件夹：' + err);
    return { ok: true };
  });

  handle('app:quit', () => {
    setImmediate(() => app.quit());
    return { ok: true };
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

/** 从旧品牌数据目录（%APPDATA%\FloLight）迁移到新目录（%APPDATA%\FloLight），只在新目录不存在时复制一次。 */
function migrateLegacyDataDir() {
  if (process.env.FLOATDO_DATA_DIR) return;
  try {
    const newDir = app.getPath('userData');
    const oldDir = path.join(app.getPath('appData'), 'FloLight');
    if (newDir !== oldDir && !fs.existsSync(newDir) && fs.existsSync(oldDir)) {
      fs.cpSync(oldDir, newDir, { recursive: true });
    }
  } catch {
    /* 迁移失败不阻塞启动，用户仍可手动复制数据目录 */
  }
}

async function boot() {
  migrateLegacyDataDir();
  store = new Store(app.getPath('userData'));
  await store.load();
  runtime.dida.lastSyncAt = 0;
  runtime.sync.status = 'idle';

  registerIpc();
  createWidget();
  createTray();
  applyAutoLaunch();
  applyShortcut();
  registerIpcShortcuts();

  // Periodic ticks
  syncTickTimer = setInterval(tickSync, 20000);
  didaTickTimer = setInterval(tickDida, 20000);
  reminderTimer = setInterval(tickReminders, 20000);
  teamTickTimer = setInterval(tickTeam, 20000);
  setTimeout(tickReminders, 1500);

  nativeTheme.on('updated', () => {
    if (store && store.config.theme === 'system') {
      applyThemeToSettings();
      broadcast();
    }
  });

  powerMonitor.on('resume', () => {
    setTimeout(() => {
      tickSync();
      tickDida();
      tickReminders();
      tickTeam();
    }, 4000);
  });

  // Initial background sync (after the window is up) —— 关掉的模块不启动
  setTimeout(() => {
    if (modOn('sync') && store.config.sync.provider !== 'off' && net.isOnline()) syncNow({ manual: false }).catch(() => {});
  }, 1800);
  setTimeout(() => {
    if (modOn('dida') && isDidaConnected() && net.isOnline()) refreshDida({ reason: 'startup' }).catch(() => {});
  }, 1200);
  setTimeout(() => {
    if (modOn('team') && store.config.team.enabled && String(store.config.team.myName || '').trim() && net.isOnline()) {
      teamSyncNow({ manual: false }).catch(() => {});
    }
  }, 2600);

  broadcast();
}

function registerIpcShortcuts() {
  // Placeholder for future shortcuts.
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (widgetWin) {
      showWidget();
    }
  });

  app.whenReady().then(async () => {
    try {
      await boot();
    } catch (err) {
      console.error('[floatdo] boot failed', err);
      try {
        if (process.env.FLOATDO_DATA_DIR) fs.writeFileSync(path.join(process.env.FLOATDO_DATA_DIR, 'boot-error.txt'), String((err && err.stack) || err));
      } catch {
        /* ignore */
      }
      dialog.showErrorBox('浮光启动失败', toMessage(err));
      app.exit(1);
    }
  });

  app.on('activate', () => {
    if (widgetWin) showWidget();
  });

  app.on('window-all-closed', () => {
    // Resident in the tray: do not quit.
  });

  app.on('before-quit', (e) => {
    if (isQuitting) return;
    isQuitting = true;
    e.preventDefault();
    cleanup();
    const finish = () => app.exit(0);
    const timer = setTimeout(finish, 1500);
    (store ? store.flush() : Promise.resolve()).finally(() => {
      clearTimeout(timer);
      finish();
    });
  });
}

function cleanup() {
  for (const t of [syncTickTimer, didaTickTimer, reminderTimer, teamTickTimer, teamDebounceTimer, saveConfigTimer, syncDebounceTimer, trayUpdateTimer, boundsSaveTimer, collapsedPosTimer]) {
    if (t) clearTimeout(t);
  }
  stopFocusTimer();
  cancelDidaAuth();
  cancelGdriveAuth();
  try {
    globalShortcut.unregisterAll();
  } catch {
    /* ignore */
  }
}
