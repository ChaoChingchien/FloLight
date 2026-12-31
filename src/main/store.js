'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const { safeStorage } = require('electron');
const { DEFAULT_FILTER, normalizeFilter } = require('./dida/filter');
const {
  normalizeTask, normalizeNote, normalizeProject, normalizeTags, normalizeChecklist, PROJECT_COLORS, cleanProjectColor,
} = require('./sync/merge');
const { normalizeDispatch } = require('./team');
const { isDateStr, todayStr, REPEAT_OPTIONS } = require('./util/dates');

const DEFAULT_CONFIG = {
  theme: 'light',
  opacity: 1,
  alwaysOnTop: true,
  autoLaunch: false,
  reminders: true,
  shortcutEnabled: true,
  shortcut: 'CommandOrControl+Alt+T',
  window: { x: null, y: null, width: 364, height: 560 },
  widget: { collapsed: false, tab: 'all' },
  dida: {
    region: 'cn',
    clientId: '',
    redirectUri: 'http://127.0.0.1:53682/callback',
    autoRefreshMin: 10,
    connected: false,
    /** 连接方式：'' 未连接 · 'oauth' 开放平台应用授权 · 'token' 网页版 API 口令 */
    authMode: '',
    tokenObtainedAt: 0,
    tokenExpiresAt: 0,
  },
  filter: { ...DEFAULT_FILTER },
  ai: {
    provider: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    transcribeModel: 'whisper-1',
  },
  team: {
    enabled: false,
    myName: '',
    path: '',
    provider: 'inherit',
    intervalMin: 5,
  },
  /** 功能模块开关：关掉的模块在浮窗 / 设置 / 后台调度里完全不出现（见 src/main/modules.js） */
  modules: {
    dida: true,
    sync: true,
    ai: true,
    notes: true,
    team: true,
    focus: false,
    habits: false,
    repeat: false,
    matrix: false,
    projects: false,
    kanban: false,
    subtasks: false,
    tags: false,
    insights: false,
    carry: false,
  },
  sync: {
    provider: 'off',
    intervalMin: 5,
    folder: { dir: '' },
    webdav: { url: '', username: '', remotePath: '/floatdo/floatdo-sync.json', allowSelfSigned: false },
    s3: { endpoint: '', region: 'auto', bucket: '', prefix: 'floatdo/', forcePathStyle: true },
    gdrive: { clientId: '', redirectUri: 'http://127.0.0.1:53683/callback', tokenObtainedAt: 0, tokenExpiresIn: 0 },
  },
};

const SECRET_KEYS = [
  'dida.clientSecret',
  'dida.accessToken',
  'dida.refreshToken',
  'sync.webdav.password',
  'sync.s3.accessKeyId',
  'sync.s3.secretKey',
  'sync.gdrive.clientSecret',
  'sync.gdrive.accessToken',
  'sync.gdrive.refreshToken',
  'ai.apiKey',
];

/** Paths the renderer is allowed to change through config:set. */
const ALLOWED_CONFIG_PREFIXES = [
  'theme',
  'opacity',
  'alwaysOnTop',
  'autoLaunch',
  'reminders',
  'shortcutEnabled',
  'shortcut',
  'widget',
  'filter',
  'dida.region',
  'dida.clientId',
  'dida.redirectUri',
  'dida.autoRefreshMin',
  'dida.authMode',
  'ai.provider',
  'ai.baseUrl',
  'ai.model',
  'ai.transcribeModel',
  'team.enabled',
  'team.myName',
  'team.path',
  'team.intervalMin',
  'team.provider',
  'modules',
  'sync.provider',
  'sync.intervalMin',
  'sync.folder',
  'sync.webdav',
  'sync.s3',
  'sync.gdrive',
];

const PROVIDER_VALUE_KEYS = {
  folder: ['dir'],
  webdav: ['url', 'username', 'remotePath', 'allowSelfSigned'],
  s3: ['endpoint', 'region', 'bucket', 'prefix', 'forcePathStyle'],
  gdrive: ['clientId', 'redirectUri'],
};

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function mergeWithDefaults(defaults, loaded) {
  if (Array.isArray(defaults)) return Array.isArray(loaded) ? loaded : clone(defaults);
  if (defaults && typeof defaults === 'object') {
    const out = {};
    const src = loaded && typeof loaded === 'object' ? loaded : {};
    for (const key of Object.keys(defaults)) out[key] = mergeWithDefaults(defaults[key], src[key]);
    return out;
  }
  if (defaults === null) return loaded === undefined ? null : loaded;
  return typeof loaded === typeof defaults ? loaded : defaults;
}

async function writeAtomic(file, text) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, text, 'utf8');
  await fsp.rename(tmp, file);
}

/** 笔记没填标题时，取正文第一行当标题 */
function deriveNoteTitle(body) {
  const line = String(body || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
  return line.replace(/^#+\s*/, '').slice(0, 40) || '未命名笔记';
}

/** 习惯打卡（习惯模块）：{ id, name, records: ['YYYY-MM-DD', ...], createdAt, updatedAt } */
function normalizeHabit(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 80) : '';
  const name = String(raw.name == null ? '' : raw.name).replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!id || !name) return null;
  const records = Array.isArray(raw.records) ? [...new Set(raw.records.filter((d) => isDateStr(d)))].sort().slice(-400) : [];
  const now = Date.now();
  return {
    id,
    name,
    records,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
  };
}

class Store {
  constructor(dataDir) {
    this.dir = dataDir;
    this.configFile = path.join(dataDir, 'config.json');
    this.dataFile = path.join(dataDir, 'data.json');
    this.secretsFile = path.join(dataDir, 'secrets.dat');
    this.config = clone(DEFAULT_CONFIG);
    this.tasks = [];
    this.notes = [];
    this.projects = [];
    this.habits = [];
    this.team = { dispatches: [] };
    this.dida = { tasks: [], lists: [], fetchedAt: 0 };
    this.meta = {};
    this.secrets = {};
    this.secretsEncrypted = false;
    /** 系统级加密存储（Windows DPAPI / macOS Keychain）是否可用，load() 时探测 */
    this.secureStorage = false;
    this.dirty = false;
  }

  /** 系统级密钥加密当前是否可用（Electron 45 起为异步探测） */
  async encryptionAvailable() {
    try {
      const ok = await safeStorage.isAsyncEncryptionAvailable();
      this.secureStorage = !!ok;
      return this.secureStorage;
    } catch {
      this.secureStorage = false;
      return false;
    }
  }

  async load() {
    await fsp.mkdir(this.dir, { recursive: true });
    await this.encryptionAvailable();    // config
    try {
      const raw = JSON.parse(await fsp.readFile(this.configFile, 'utf8'));
      this.config = mergeWithDefaults(DEFAULT_CONFIG, raw);
    } catch {
      this.config = clone(DEFAULT_CONFIG);
    }
    // Normalise constrained values.
    this.config.filter = normalizeFilter(this.config.filter);
    this.config.opacity = Math.min(1, Math.max(0.45, Number(this.config.opacity) || 1));
    if (!['light', 'dark', 'system'].includes(this.config.theme)) this.config.theme = 'light';
    if (!['all', 'today', 'important'].includes(this.config.widget.tab)) this.config.widget.tab = 'all';
    this.config.widget.collapsed = !!this.config.widget.collapsed;
    this.config.window.width = Math.min(640, Math.max(300, Number(this.config.window.width) || 364));
    this.config.window.height = Math.min(900, Math.max(380, Number(this.config.window.height) || 560));

    // data
    try {
      const raw = JSON.parse(await fsp.readFile(this.dataFile, 'utf8'));
      this.tasks = Array.isArray(raw.tasks) ? raw.tasks.map(normalizeTask).filter(Boolean) : [];
      this.notes = Array.isArray(raw.notes) ? raw.notes.map(normalizeNote).filter(Boolean) : [];
      this.projects = Array.isArray(raw.projects) ? raw.projects.map(normalizeProject).filter(Boolean) : [];
      this.habits = Array.isArray(raw.habits) ? raw.habits.map(normalizeHabit).filter(Boolean) : [];
      this.team = {
        dispatches: raw.team && Array.isArray(raw.team.dispatches) ? raw.team.dispatches.map(normalizeDispatch).filter(Boolean) : [],
      };
      if (raw.dida && typeof raw.dida === 'object') {
        this.dida = {
          tasks: Array.isArray(raw.dida.tasks) ? raw.dida.tasks.filter((t) => t && typeof t.id === 'string') : [],
          lists: Array.isArray(raw.dida.lists) ? raw.dida.lists.filter((l) => l && typeof l.id === 'string') : [],
          fetchedAt: Number(raw.dida.fetchedAt) || 0,
        };
      }
      this.meta = raw.meta && typeof raw.meta === 'object' ? raw.meta : {};
    } catch {
      this.tasks = [];
      this.notes = [];
      this.projects = [];
      this.habits = [];
      this.team = { dispatches: [] };
      this.dida = { tasks: [], lists: [], fetchedAt: 0 };
      this.meta = {};
    }

    // secrets
    let reEncrypt = false;
    try {
      const file = JSON.parse(await fsp.readFile(this.secretsFile, 'utf8'));
      const buf = Buffer.from(String(file.data || ''), 'base64');
      let text = '';
      if (file.enc) {
        try {
          let dec = await safeStorage.decryptStringAsync(buf);
          // 系统密钥轮换后，文档要求再解一次拿到新密钥加密的明文
          for (let i = 0; i < 2 && dec && dec.shouldReEncrypt; i++) {
            dec = await safeStorage.decryptStringAsync(buf);
          }
          text = typeof dec === 'string' ? dec : (dec && dec.result) || '';
          reEncrypt = !!(dec && dec.shouldReEncrypt);
        } catch {
          text = '';
        }
      } else {
        text = buf.toString('utf8');
      }
      const obj = text ? JSON.parse(text) : {};
      this.secrets = obj && typeof obj === 'object' ? obj : {};
      this.secretsEncrypted = !!file.enc;
    } catch {
      this.secrets = {};
    }
    for (const k of Object.keys(this.secrets)) {
      if (!SECRET_KEYS.includes(k) || typeof this.secrets[k] !== 'string' || !this.secrets[k]) delete this.secrets[k];
    }
    if (reEncrypt && Object.keys(this.secrets).length) {
      try {
        await this.saveSecrets();
      } catch {
        /* 重写失败不影响本次使用 */
      }
    }
  }

  // ---------- persistence ----------

  async saveConfig() {
    await writeAtomic(this.configFile, JSON.stringify(this.config, null, 2));
  }

  async saveSecrets() {
    let enc = false;
    let buf;
    const text = JSON.stringify(this.secrets);
    try {
      if (this.secureStorage || (await this.encryptionAvailable())) {
        buf = await safeStorage.encryptStringAsync(text);
        enc = true;
      }
    } catch {
      enc = false;
    }
    if (!enc) buf = Buffer.from(text, 'utf8');
    this.secretsEncrypted = enc;
    await writeAtomic(this.secretsFile, JSON.stringify({ enc, data: buf.toString('base64') }));
  }

  async saveData() {
    this.dirty = false;
    const out = { version: 1, tasks: this.tasks, notes: this.notes, projects: this.projects, habits: this.habits, team: this.team, dida: this.dida, meta: this.meta };
    await writeAtomic(this.dataFile, JSON.stringify(out));
  }

  scheduleDataSave() {
    this.dirty = true;
    if (this._dataTimer) return;
    this._dataTimer = setTimeout(() => {
      this._dataTimer = null;
      this.saveData().catch(() => {});
    }, 120);
  }

  async flush() {
    if (this._dataTimer) {
      clearTimeout(this._dataTimer);
      this._dataTimer = null;
    }
    await this.saveConfig().catch(() => {});
    await this.saveSecrets().catch(() => {});
    await this.saveData().catch(() => {});
  }

  // ---------- config & secrets ----------

  isAllowedConfigPath(pathStr) {
    if (typeof pathStr !== 'string') return false;
    return ALLOWED_CONFIG_PREFIXES.some((p) => pathStr === p || pathStr.startsWith(p + '.'));
  }

  /** Validate & set a config value by dotted path. Throws on bad input. */
  setConfigPath(pathStr, value) {
    if (!this.isAllowedConfigPath(pathStr)) throw new Error('不允许修改的设置项：' + pathStr);
    if (pathStr === 'filter') {
      this.config.filter = normalizeFilter(value);
      return this.config.filter;
    }
    const parts = pathStr.split('.');
    let defNode = DEFAULT_CONFIG;
    let cfgNode = this.config;
    for (let i = 0; i < parts.length - 1; i++) {
      const key = parts[i];
      if (!(key in defNode)) throw new Error('未知的设置项：' + pathStr);
      defNode = defNode[key];
      cfgNode = cfgNode[key];
    }
    const leaf = parts[parts.length - 1];
    if (!(leaf in defNode)) throw new Error('未知的设置项：' + pathStr);
    const def = defNode[leaf];
    let v = value;
    if (Array.isArray(def)) {
      if (!Array.isArray(v)) throw new Error('设置项格式不正确：' + pathStr);
      v = v.slice(0, 200).map((x) => String(x).slice(0, 300));
    } else if (typeof def === 'boolean') {
      v = !!v;
    } else if (typeof def === 'number') {
      v = Number(v);
      if (!Number.isFinite(v)) throw new Error('设置项需要是数字：' + pathStr);
      if (leaf === 'opacity') v = Math.min(1, Math.max(0.45, v));
      if (leaf === 'intervalMin' || leaf === 'autoRefreshMin') v = Math.min(240, Math.max(1, Math.round(v)));
      if (leaf === 'tokenObtainedAt' || leaf === 'tokenExpiresAt' || leaf === 'tokenExpiresIn') v = Math.max(0, Math.round(v));
    } else if (typeof def === 'string') {
      if (v === null || v === undefined) v = '';
      v = String(v).trim().slice(0, 1500);
    }
    if (pathStr === 'theme' && !['light', 'dark', 'system'].includes(v)) throw new Error('主题只能是 light、dark 或 system');
    if (pathStr === 'widget.collapsed') v = !!v;
    if (pathStr === 'widget.tab' && !['all', 'today', 'important'].includes(v)) throw new Error('无效的筛选页签');
    if (pathStr === 'widget') {
      const w = value && typeof value === 'object' ? value : {};
      if (w.tab && ['all', 'today', 'important'].includes(w.tab)) cfgNode.tab = w.tab;
      return;
    }
    if (pathStr === 'sync.s3.region' && !v) v = 'auto';
    if (pathStr === 'sync.s3.prefix') v = v.replace(/^\/+/, '');
    cfgNode[leaf] = v;
    return v;
  }

  setProviderValues(provider, values) {
    const keys = PROVIDER_VALUE_KEYS[provider];
    if (!keys) throw new Error('未知的同步方式');
    const clean = {};
    for (const k of keys) {
      if (values && k in values) clean[`sync.${provider}.${k}`] = values[k];
    }
    for (const [p, v] of Object.entries(clean)) this.setConfigPath(p, v);
  }

  getSecret(key) {
    return this.secrets[key] || '';
  }

  hasSecret(key) {
    return !!this.secrets[key];
  }

  setSecret(key, value) {
    if (!SECRET_KEYS.includes(key)) throw new Error('不允许保存的凭据项：' + key);
    if (value === null || value === undefined || value === '') {
      delete this.secrets[key];
    } else {
      this.secrets[key] = String(value).slice(0, 4096);
    }
  }

  // ---------- local tasks ----------

  _touch() {
    this.meta.localUpdatedAt = Date.now();
  }

  addTask({ title, due, priority, notes, assignee, repeat, projectId, status, tags, checklist } = {}) {
    const t = String(title == null ? '' : title).replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!t) throw new Error('任务内容不能为空');
    const now = Date.now();
    const task = {
      id: crypto.randomUUID(),
      title: t,
      notes: typeof notes === 'string' ? notes.slice(0, 2000) : '',
      done: false,
      doneAt: null,
      due: isDateStr(due) ? due : null,
      priority: [0, 1, 2, 3].includes(priority) ? priority : 0,
      assignee: typeof assignee === 'string' ? assignee.replace(/\s+/g, ' ').trim().slice(0, 40) : '',
      repeat: REPEAT_OPTIONS.includes(repeat) ? repeat : '',
      projectId: typeof projectId === 'string' ? projectId.slice(0, 80) : '',
      status: ['todo', 'doing'].includes(status) ? status : '',
      tags: normalizeTags(tags),
      checklist: normalizeChecklist(checklist),
      createdAt: now,
      updatedAt: now,
      deleted: false,
      deletedAt: null,
      order: this.tasks.length ? Math.max(...this.tasks.map((x) => x.order || 0)) + 1 : 1,
    };
    this.tasks.push(task);
    this._touch();
    this.scheduleDataSave();
    return task;
  }

  findLocalTask(id) {
    return this.tasks.find((t) => t.id === id && !t.deleted) || null;
  }

  updateTask(id, patch = {}) {
    const t = this.findLocalTask(id);
    if (!t) throw new Error('任务不存在或已删除');
    if ('title' in patch) {
      const title = String(patch.title == null ? '' : patch.title).replace(/\s+/g, ' ').trim().slice(0, 300);
      if (!title) throw new Error('任务内容不能为空');
      t.title = title;
    }
    if ('notes' in patch) t.notes = String(patch.notes || '').slice(0, 2000);
    if ('due' in patch) t.due = isDateStr(patch.due) ? patch.due : null;
    if ('priority' in patch) t.priority = [0, 1, 2, 3].includes(patch.priority) ? patch.priority : 0;
    if ('assignee' in patch) t.assignee = typeof patch.assignee === 'string' ? patch.assignee.replace(/\s+/g, ' ').trim().slice(0, 40) : '';
    if ('repeat' in patch) t.repeat = REPEAT_OPTIONS.includes(patch.repeat) ? patch.repeat : '';
    if ('projectId' in patch) t.projectId = typeof patch.projectId === 'string' ? patch.projectId.slice(0, 80) : '';
    if ('status' in patch) t.status = ['todo', 'doing'].includes(patch.status) ? patch.status : '';
    if ('tags' in patch) t.tags = normalizeTags(patch.tags);
    if ('checklist' in patch) t.checklist = normalizeChecklist(patch.checklist);
    t.updatedAt = Date.now();
    this._touch();
    this.scheduleDataSave();
    return t;
  }

  setTaskDone(id, done) {
    const t = this.findLocalTask(id);
    if (!t) throw new Error('任务不存在或已删除');
    const now = Date.now();
    if (done) {
      t.done = true;
      t.doneAt = now;
    } else {
      t.done = false;
      t.doneAt = null;
    }
    t.updatedAt = now;
    this._touch();
    this.scheduleDataSave();
    return t;
  }

  // ---------- 习惯打卡（习惯模块） ----------

  addHabit(name) {
    const n = String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, 40);
    if (!n) throw new Error('习惯名称不能为空');
    if (this.habits.some((h) => h.name === n)) throw new Error('已经有同名的习惯了');
    const now = Date.now();
    const habit = { id: crypto.randomUUID(), name: n, records: [], createdAt: now, updatedAt: now };
    this.habits.push(habit);
    this.scheduleDataSave();
    return habit;
  }

  toggleHabit(id, date) {
    const h = this.habits.find((x) => x.id === id);
    if (!h) throw new Error('习惯不存在或已删除');
    const d = isDateStr(date) ? date : todayStr();
    const i = h.records.indexOf(d);
    if (i >= 0) h.records.splice(i, 1);
    else {
      h.records.push(d);
      h.records.sort();
    }
    h.updatedAt = Date.now();
    this.scheduleDataSave();
    return h;
  }

  deleteHabit(id) {
    const before = this.habits.length;
    this.habits = this.habits.filter((h) => h.id !== id);
    if (this.habits.length === before) throw new Error('习惯不存在或已删除');
    this.scheduleDataSave();
    return true;
  }

  deleteTask(id) {
    const t = this.findLocalTask(id);
    if (!t) throw new Error('任务不存在或已删除');
    const now = Date.now();
    t.deleted = true;
    t.deletedAt = now;
    t.updatedAt = now;
    this._touch();
    this.scheduleDataSave();
    return true;
  }

  /** Tombstone every completed local task so the deletion propagates through sync. */
  clearCompleted() {
    const now = Date.now();
    let n = 0;
    for (const t of this.tasks) {
      if (!t.deleted && t.done) {
        t.deleted = true;
        t.deletedAt = now;
        t.updatedAt = now;
        n++;
      }
    }
    if (n) {
      this._touch();
      this.scheduleDataSave();
    }
    return n;
  }

  replaceLocalTasks(list) {
    this.tasks = list.map(normalizeTask).filter(Boolean);
    this.scheduleDataSave();
  }

  // ---------- 项目（项目模块） ----------

  addProject({ name, color } = {}) {
    const n = String(name == null ? '' : name).replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!n) throw new Error('项目名称不能为空');
    if (this.projects.some((p) => !p.deleted && p.name === n)) throw new Error('已经有同名的项目了');
    const now = Date.now();
    const proj = {
      id: crypto.randomUUID(),
      name: n,
      color: cleanProjectColor(color || PROJECT_COLORS[this.projects.filter((p) => !p.deleted).length % PROJECT_COLORS.length]),
      createdAt: now,
      updatedAt: now,
      deleted: false,
      deletedAt: null,
      order: this.projects.length ? Math.max(...this.projects.map((p) => p.order || 0)) + 1 : 1,
    };
    this.projects.push(proj);
    this._touch();
    this.scheduleDataSave();
    return proj;
  }

  findProject(id) {
    return this.projects.find((p) => p.id === id && !p.deleted) || null;
  }

  updateProject(id, patch = {}) {
    const p = this.findProject(id);
    if (!p) throw new Error('项目不存在或已删除');
    if ('name' in patch) {
      const n = String(patch.name == null ? '' : patch.name).replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!n) throw new Error('项目名称不能为空');
      if (this.projects.some((x) => x.id !== id && !x.deleted && x.name === n)) throw new Error('已经有同名的项目了');
      p.name = n;
    }
    if ('color' in patch) p.color = cleanProjectColor(patch.color);
    p.updatedAt = Date.now();
    this._touch();
    this.scheduleDataSave();
    return p;
  }

  /** 删除项目：项目记为墓碑（参与同步），原本属于它的任务回到「未归属」，任务本身不删。 */
  deleteProject(id) {
    const p = this.findProject(id);
    if (!p) throw new Error('项目不存在或已删除');
    const now = Date.now();
    p.deleted = true;
    p.deletedAt = now;
    p.updatedAt = now;
    let moved = 0;
    for (const t of this.tasks) {
      if (!t.deleted && t.projectId === id) {
        t.projectId = '';
        t.updatedAt = now;
        moved++;
      }
    }
    this._touch();
    this.scheduleDataSave();
    return moved;
  }

  replaceLocalProjects(list) {
    this.projects = (list || []).map(normalizeProject).filter(Boolean);
    this.scheduleDataSave();
  }

  // ---------- local notes ----------

  addNote({ title, body } = {}) {
    const t = String(title == null ? '' : title).replace(/[ \t]+/g, ' ').trim().slice(0, 200);
    const b = String(body == null ? '' : body).slice(0, 20000);
    if (!t && !b.trim()) throw new Error('笔记内容不能为空');
    const now = Date.now();
    const note = {
      id: crypto.randomUUID(),
      title: t || deriveNoteTitle(b),
      body: b,
      pinned: false,
      createdAt: now,
      updatedAt: now,
      deleted: false,
      deletedAt: null,
    };
    this.notes.push(note);
    this._touch();
    this.scheduleDataSave();
    return note;
  }

  findNote(id) {
    return this.notes.find((n) => n.id === id && !n.deleted) || null;
  }

  updateNote(id, patch = {}) {
    const n = this.findNote(id);
    if (!n) throw new Error('笔记不存在或已删除');
    if ('title' in patch) n.title = String(patch.title == null ? '' : patch.title).replace(/[ \t]+/g, ' ').trim().slice(0, 200);
    if ('body' in patch) n.body = String(patch.body == null ? '' : patch.body).slice(0, 20000);
    if ('pinned' in patch) n.pinned = !!patch.pinned;
    n.updatedAt = Date.now();
    this._touch();
    this.scheduleDataSave();
    return n;
  }

  deleteNote(id) {
    const n = this.findNote(id);
    if (!n) throw new Error('笔记不存在或已删除');
    const now = Date.now();
    n.deleted = true;
    n.deletedAt = now;
    n.updatedAt = now;
    this._touch();
    this.scheduleDataSave();
    return true;
  }

  replaceLocalNotes(list) {
    this.notes = (list || []).map(normalizeNote).filter(Boolean);
    this.scheduleDataSave();
  }

  // ---------- team dispatches ----------

  addDispatch({ title, notes, assignee, from, due, priority } = {}) {
    const t = String(title == null ? '' : title).replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!t) throw new Error('派发内容不能为空');
    const now = Date.now();
    const d = {
      id: crypto.randomUUID(),
      title: t,
      notes: typeof notes === 'string' ? notes.slice(0, 2000) : '',
      assignee: String(assignee == null ? '' : assignee).replace(/\s+/g, ' ').trim().slice(0, 40),
      from: String(from == null ? '' : from).replace(/\s+/g, ' ').trim().slice(0, 40),
      due: isDateStr(due) ? due : null,
      priority: [0, 1, 2, 3].includes(priority) ? priority : 0,
      status: 'open',
      createdAt: now,
      updatedAt: now,
      doneAt: null,
      deleted: false,
      deletedAt: null,
    };
    this.team.dispatches.push(d);
    this.scheduleDataSave();
    return d;
  }

  findDispatch(id) {
    return this.team.dispatches.find((d) => d.id === id && !d.deleted) || null;
  }

  updateDispatch(id, patch = {}) {
    const d = this.findDispatch(id);
    if (!d) throw new Error('这条派发不存在或已被撤回');
    if ('title' in patch) {
      const t = String(patch.title == null ? '' : patch.title).replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!t) throw new Error('派发内容不能为空');
      d.title = t;
    }
    if ('notes' in patch) d.notes = String(patch.notes || '').slice(0, 2000);
    if ('assignee' in patch) d.assignee = String(patch.assignee == null ? '' : patch.assignee).replace(/\s+/g, ' ').trim().slice(0, 40);
    if ('due' in patch) d.due = isDateStr(patch.due) ? patch.due : null;
    if ('priority' in patch) d.priority = [0, 1, 2, 3].includes(patch.priority) ? patch.priority : 0;
    d.updatedAt = Date.now();
    this.scheduleDataSave();
    return d;
  }

  setDispatchStatus(id, status) {
    const d = this.findDispatch(id);
    if (!d) throw new Error('这条派发不存在或已被撤回');
    const now = Date.now();
    if (status === 'done') {
      d.status = 'done';
      d.doneAt = now;
    } else {
      d.status = 'open';
      d.doneAt = null;
    }
    d.updatedAt = now;
    this.scheduleDataSave();
    return d;
  }

  deleteDispatch(id) {
    const d = this.findDispatch(id);
    if (!d) throw new Error('这条派发不存在或已被撤回');
    const now = Date.now();
    d.deleted = true;
    d.deletedAt = now;
    d.updatedAt = now;
    this.scheduleDataSave();
    return true;
  }

  replaceDispatches(list) {
    this.team = { dispatches: (list || []).map(normalizeDispatch).filter(Boolean) };
    this.scheduleDataSave();
  }

  // ---------- dida mirror ----------

  setDidaMirror(lists, tasks) {
    this.dida = { lists: lists || [], tasks: tasks || [], fetchedAt: Date.now() };
    this.scheduleDataSave();
  }

  removeDidaTask(id) {
    const before = this.dida.tasks.length;
    this.dida.tasks = this.dida.tasks.filter((t) => t.id !== id);
    if (this.dida.tasks.length !== before) this.scheduleDataSave();
    return before !== this.dida.tasks.length;
  }

  clearDidaMirror() {
    this.dida = { tasks: [], lists: [], fetchedAt: 0 };
    this.scheduleDataSave();
  }
}

module.exports = {
  Store,
  DEFAULT_CONFIG,
  SECRET_KEYS,
  PROVIDER_VALUE_KEYS,
  ALLOWED_CONFIG_PREFIXES,
  todayStr,
};
