/* FloLight mobile app — vanilla JS, 本地优先，手机浏览器 PWA / Capacitor 安卓壳通用 */
(function () {
  'use strict';

  const Core = window.FloatDoCore;
  const $ = (id) => document.getElementById(id);
  const capPlugins = (window.Capacitor && window.Capacitor.Plugins) || {};
  /** 是否运行在 Capacitor 安卓壳里（原生桥已注入） */
  const isNativeShell = !!(window.Capacitor && typeof window.Capacitor.isNativePlatform === 'function'
    ? window.Capacitor.isNativePlatform()
    : capPlugins.CapacitorHttp);
  const STORE_KEY = 'floatdo.mobile.v1';
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const todayStr = () => ymd(new Date());
  const uid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'm-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
  const CHECK_SVG = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';

  const EMPTY_TASKS_ART = `<svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
    <rect x="26" y="12" width="54" height="60" rx="12" fill="var(--accent-soft)" transform="rotate(8 53 42)"/>
    <rect x="16" y="19" width="57" height="63" rx="13" fill="var(--card)" stroke="var(--line-2)" stroke-width="2"/>
    <rect x="28" y="34" width="25" height="5" rx="2.5" fill="var(--ink-3)" opacity=".42"/>
    <rect x="28" y="46" width="33" height="5" rx="2.5" fill="var(--ink-3)" opacity=".26"/>
    <rect x="28" y="58" width="19" height="5" rx="2.5" fill="var(--ink-3)" opacity=".18"/>
    <circle cx="70" cy="70" r="14" fill="var(--accent)"/>
    <path d="M64 70.2l4 4 8-8.5" stroke="var(--accent-ink)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;

  const EMPTY_NOTES_ART = `<svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
    <rect x="22" y="14" width="52" height="66" rx="12" fill="var(--accent-soft)" transform="rotate(7 48 47)"/>
    <rect x="20" y="16" width="54" height="66" rx="13" fill="var(--card)" stroke="var(--line-2)" stroke-width="2"/>
    <rect x="32" y="32" width="30" height="5" rx="2.5" fill="var(--ink-3)" opacity=".42"/>
    <rect x="32" y="44" width="26" height="5" rx="2.5" fill="var(--ink-3)" opacity=".26"/>
    <rect x="32" y="56" width="18" height="5" rx="2.5" fill="var(--ink-3)" opacity=".18"/>
    <path d="M64 58l12-12 5 5-12 12-6 1 1-6Z" fill="var(--accent)"/>
  </svg>`;

  // ---------------------------------------------------------------------
  // State + storage
  // ---------------------------------------------------------------------
  function defaultSync() {
    return {
      provider: 'off',
      intervalMin: 10,
      lastSyncAt: 0,
      lastError: '',
      webdav: { url: '', username: '', password: '', remotePath: '/home/floatdo/floatdo-sync.json' },
      s3: { endpoint: '', region: 'auto', bucket: '', prefix: 'floatdo/', accessKeyId: '', secret: '', forcePathStyle: false },
    };
  }

  const state = { tasks: [], notes: [], projects: [], sync: defaultSync() };
  const ui = {
    view: 'tasks',
    due: null,
    editingTask: null,
    taskPriority: 0,
    editingNote: null,
    noteDirty: false,
    noteTimer: null,
    noteStatus: '',
    noteStatusErr: false,
    syncing: false,
    lastAttemptAt: 0,
    toastTimer: null,
  };

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      state.tasks = (Array.isArray(raw.tasks) ? raw.tasks : []).map(Core.normalizeTask).filter(Boolean);
      state.notes = (Array.isArray(raw.notes) ? raw.notes : []).map(Core.normalizeNote).filter(Boolean);
      state.projects = (Array.isArray(raw.projects) ? raw.projects : []).map(Core.normalizeProject).filter(Boolean);
      const s = raw.sync && typeof raw.sync === 'object' ? raw.sync : {};
      const d = defaultSync();
      state.sync = { ...d, ...s, webdav: { ...d.webdav, ...(s.webdav || {}) }, s3: { ...d.s3, ...(s.s3 || {}) } };
    } catch {
      /* 损坏的本地数据直接忽略，按空库启动 */
    }
  }

  function saveLocal() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ version: 1, tasks: state.tasks, notes: state.notes, projects: state.projects, sync: state.sync }));
    } catch {
      /* 隐私模式等场景下 localStorage 不可写，忽略 */
    }
  }

  function touch() {
    saveLocal();
    scheduleAutoSync();
  }

  // ---------------------------------------------------------------------
  // Small utilities
  // ---------------------------------------------------------------------
  function toast(msg, isErr) {
    const el = $('toast');
    el.textContent = msg;
    el.className = `toast show${isErr ? ' err' : ''}`;
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(() => {
      el.className = 'toast';
    }, isErr ? 3600 : 2200);
  }

  function parseYmd(s) {
    const p = s.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }

  function dayDiff(a, b) {
    return Math.round((parseYmd(a) - parseYmd(b)) / 86400000);
  }

  function fmtTime(ts) {
    const d = new Date(ts);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function fmtNoteTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) {
      const mins = Math.floor((Date.now() - ts) / 60000);
      return mins <= 0 ? '刚刚' : `今天 ${fmtTime(ts)}`;
    }
    if (dayDiff(todayStr(), ymd(d)) === 1) return '昨天';
    if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function deriveTitle(body) {
    const line = String(body || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
    return line.replace(/^#+\s*/, '').slice(0, 40) || '未命名笔记';
  }

  function dueLabel(due, today) {
    if (!due) return null;
    const diff = dayDiff(due, today);
    if (diff < 0) return { text: `逾期 ${-diff} 天`, cls: 'meta-overdue' };
    if (diff === 0) return { text: '今天', cls: 'meta-today' };
    if (diff === 1) return { text: '明天', cls: '' };
    if (diff === 2) return { text: '后天', cls: '' };
    const d = parseYmd(due);
    if (diff < 7) return { text: `周${WEEK[d.getDay()]}`, cls: '' };
    if (d.getFullYear() === new Date().getFullYear()) return { text: `${d.getMonth() + 1}月${d.getDate()}日`, cls: '' };
    return { text: `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`, cls: '' };
  }

  // ---------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------
  const main = () => $('main');

  function openTasks() {
    return state.tasks.filter((t) => !t.deleted && !t.done);
  }

  function visibleNotes() {
    return state.notes
      .filter((n) => !n.deleted)
      .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  function taskGroup(t, today) {
    if (!t.due) return 'none';
    if (t.due < today) return 'overdue';
    if (t.due === today) return 'today';
    return dayDiff(t.due, today) === 1 ? 'tomorrow' : 'later';
  }

  const GROUP_ORDER = ['overdue', 'today', 'tomorrow', 'later', 'none'];
  const GROUP_TITLE = { overdue: '逾期', today: '今天', tomorrow: '明天', later: '以后', none: '无日期' };

  function render() {
    for (const b of $('viewSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.view === ui.view);
    const input = $('addInput');
    input.placeholder = ui.view === 'notes' ? '记一条笔记，回车保存' : '添加待办，回车保存';
    $('btnDue').hidden = ui.view !== 'tasks';
    if (ui.view === 'notes') renderNotes();
    else renderTasks();
    updateSyncUI();
  }

  function renderTasks() {
    const today = todayStr();
    const tasks = openTasks();
    if (!tasks.length) {
      main().innerHTML = `<div class="empty"><div class="art">${EMPTY_TASKS_ART}</div><div class="t">把工作待办放到手机上</div><div class="s">在下方直接添加；在「设置」里连上同步后，<br/>桌面端浮光里的本地待办和笔记会自动出现在这里。</div></div>`;
      return;
    }
    let html = '';
    for (const g of GROUP_ORDER) {
      const list = tasks
        .filter((t) => taskGroup(t, today) === g)
        .sort((a, b) => (b.priority || 0) - (a.priority || 0) || String(a.due || '9999-12-31').localeCompare(String(b.due || '9999-12-31')) || (a.createdAt || 0) - (b.createdAt || 0));
      if (!list.length) continue;
      html += `<div class="group-title${g === 'overdue' ? ' overdue' : ''}"><span>${GROUP_TITLE[g]}</span><span class="count">${list.length}</span></div>`;
      for (const t of list) {
        const due = dueLabel(t.due, today);
        const metas = [];
        if (due) metas.push(`<span class="${due.cls}">${esc(due.text)}</span>`);
        if (t.priority >= 2) metas.push(`<span>${t.priority >= 3 ? '高优先级' : '中优先级'}</span>`);
        html += `<div class="task pri-${t.priority || 0}" data-id="${esc(t.id)}">
          <button class="check" data-act="done" aria-label="标记完成：${esc(t.title)}">${CHECK_SVG}</button>
          <div class="task-body"><div class="task-title">${esc(t.title)}</div>${metas.length ? `<div class="task-meta">${metas.join('')}</div>` : ''}</div>
        </div>`;
      }
    }
    main().innerHTML = html;
  }

  function renderNotes() {
    const notes = visibleNotes();
    if (!notes.length) {
      main().innerHTML = `<div class="empty"><div class="art">${EMPTY_NOTES_ART}</div><div class="t">随手记点东西</div><div class="s">在下方输入一条笔记并回车，内容会自动保存，<br/>开启同步后与桌面端浮光的笔记合并。</div></div>`;
      return;
    }
    let html = '';
    for (const n of notes) {
      const title = n.title || deriveTitle(n.body);
      const preview = (n.body || '').trim();
      html += `<div class="note${n.pinned ? ' pinned' : ''}" data-id="${esc(n.id)}">
        <div class="note-title-row"><div class="note-card-title">${esc(title)}</div>${n.pinned ? '<span class="note-pin-tag">置顶</span>' : ''}</div>
        <div class="note-preview${preview ? '' : ' blank'}">${preview ? esc(preview) : '（空白笔记，点开继续写）'}</div>
        <div class="note-meta">${esc(fmtNoteTime(n.updatedAt))}</div>
      </div>`;
    }
    main().innerHTML = html;
  }

  function updateSyncUI() {
    const btn = $('btnSync');
    const dot = $('syncDot');
    const s = state.sync;
    let st = 'off';
    let title = '同步未开启 · 点右上角齿轮去设置';
    if (s.provider !== 'off') {
      if (ui.syncing) {
        st = 'syncing';
        title = '正在同步…';
      } else if (s.lastError) {
        st = 'error';
        title = `同步失败：${s.lastError}（点齿轮查看）`;
      } else if (s.lastSyncAt) {
        st = 'ok';
        title = `上次同步 ${fmtNoteTime(s.lastSyncAt)} ${fmtTime(s.lastSyncAt)}`;
      } else {
        st = 'idle';
        title = '尚未同步 · 点齿轮里的「立即同步」';
      }
    }
    btn.dataset.state = st;
    btn.title = title;
    dot.dataset.state = st === 'off' || st === 'idle' ? '' : st;
  }

  // ---------------------------------------------------------------------
  // Tasks: add / complete / edit
  // ---------------------------------------------------------------------
  function updateDueBtn() {
    const b = $('btnDue');
    b.classList.toggle('active', !!ui.due);
    if (!ui.due) {
      b.textContent = '日期';
      return;
    }
    const l = dueLabel(ui.due, todayStr());
    b.textContent = l ? l.text : '日期';
  }

  function submitAdd() {
    const input = $('addInput');
    const raw = input.value;
    if (ui.view === 'notes') {
      const body = raw.replace(/^\s+|\s+$/g, '');
      if (!body) {
        input.focus();
        return;
      }
      const now = Date.now();
      const note = { id: uid(), title: deriveTitle(body), body, pinned: false, createdAt: now, updatedAt: now, deleted: false, deletedAt: null };
      state.notes.push(note);
      input.value = '';
      touch();
      openNoteSheet(note.id);
      return;
    }
    let text = raw.replace(/\s+/g, ' ').trim();
    if (!text) {
      input.focus();
      return;
    }
    let due = ui.due;
    const m = text.match(/^(今天|明天|后天)[\s,，]+(.+)$/);
    if (m) {
      const off = m[1] === '今天' ? 0 : m[1] === '明天' ? 1 : 2;
      const d = new Date();
      d.setDate(d.getDate() + off);
      if (!due) due = ymd(d);
      text = m[2].trim();
    }
    if (!text) return;
    const now = Date.now();
    state.tasks.push({
      id: uid(), title: text.slice(0, 300), notes: '', done: false, doneAt: null, due: due || null, priority: 0,
      createdAt: now, updatedAt: now, deleted: false, deletedAt: null, order: state.tasks.length + 1,
    });
    input.value = '';
    ui.due = null;
    updateDueBtn();
    touch();
    main().scrollTop = 0;
    render();
  }

  function completeTask(id) {
    const t = state.tasks.find((x) => x.id === id && !x.deleted && !x.done);
    if (!t) return;
    const now = Date.now();
    t.done = true;
    t.doneAt = now;
    t.updatedAt = now;
    touch();
    render();
    toast(`已完成「${t.title.slice(0, 16)}」`);
  }

  function openTaskSheet(id) {
    const t = state.tasks.find((x) => x.id === id && !x.deleted);
    if (!t) return;
    ui.editingTask = id;
    ui.taskPriority = t.priority || 0;
    $('tTitle').value = t.title;
    $('tDue').value = t.due || '';
    for (const b of $('tPriority').querySelectorAll('button')) b.classList.toggle('on', Number(b.dataset.p) === ui.taskPriority);
    $('taskSheet').hidden = false;
  }

  function closeTaskSheet() {
    $('taskSheet').hidden = true;
    ui.editingTask = null;
  }

  function saveTaskSheet() {
    const t = state.tasks.find((x) => x.id === ui.editingTask && !x.deleted);
    if (!t) return closeTaskSheet();
    const title = $('tTitle').value.replace(/\s+/g, ' ').trim();
    if (!title) {
      toast('待办内容不能为空', true);
      $('tTitle').focus();
      return;
    }
    const dueRaw = $('tDue').value;
    t.title = title.slice(0, 300);
    t.due = Core.isDateStr(dueRaw) ? dueRaw : null;
    t.priority = [0, 1, 2, 3].includes(ui.taskPriority) ? ui.taskPriority : 0;
    t.updatedAt = Date.now();
    closeTaskSheet();
    touch();
    render();
  }

  function deleteTaskFromSheet() {
    const t = state.tasks.find((x) => x.id === ui.editingTask && !x.deleted);
    if (!t) return closeTaskSheet();
    if (!window.confirm(`删除待办「${t.title}」？`)) return;
    const now = Date.now();
    t.deleted = true;
    t.deletedAt = now;
    t.updatedAt = now;
    closeTaskSheet();
    touch();
    render();
    toast('已删除');
  }

  // ---------------------------------------------------------------------
  // Notes: editor sheet with autosave
  // ---------------------------------------------------------------------
  function currentNote() {
    return state.notes.find((n) => n.id === ui.editingNote && !n.deleted) || null;
  }

  function setNoteStatus(text, isErr) {
    ui.noteStatus = text;
    ui.noteStatusErr = !!isErr;
    const el = $('noteStatus');
    el.textContent = text;
    el.className = `note-status${isErr ? ' err' : ''}`;
  }

  function openNoteSheet(id) {
    const n = state.notes.find((x) => x.id === id && !x.deleted);
    if (!n) return;
    ui.editingNote = id;
    ui.noteDirty = false;
    $('noteTitle').value = n.title || '';
    $('noteBody').value = n.body || '';
    $('notePin').classList.toggle('on', !!n.pinned);
    $('notePin').textContent = n.pinned ? '取消置顶' : '置顶';
    setNoteStatus('已保存', false);
    $('noteSheet').hidden = false;
    setTimeout(() => {
      try {
        $('noteBody').focus();
      } catch {
        /* ignore */
      }
    }, 40);
  }

  function saveNoteDraft() {
    if (ui.noteTimer) {
      clearTimeout(ui.noteTimer);
      ui.noteTimer = null;
    }
    const n = currentNote();
    if (!n || !ui.noteDirty) return;
    n.title = $('noteTitle').value.replace(/[ \t]+/g, ' ').trim().slice(0, 200);
    n.body = $('noteBody').value.slice(0, 20000);
    n.updatedAt = Date.now();
    ui.noteDirty = false;
    saveLocal();
    scheduleAutoSync();
    setNoteStatus(`已保存 ${fmtTime(Date.now())}`, false);
  }

  function onNoteInput() {
    if (!ui.editingNote) return;
    ui.noteDirty = true;
    setNoteStatus('正在保存…', false);
    if (ui.noteTimer) clearTimeout(ui.noteTimer);
    ui.noteTimer = setTimeout(saveNoteDraft, 600);
  }

  function closeNoteSheet() {
    saveNoteDraft();
    $('noteSheet').hidden = true;
    ui.editingNote = null;
    render();
  }

  function toggleNotePin() {
    const n = currentNote();
    if (!n) return;
    saveNoteDraft();
    n.pinned = !n.pinned;
    n.updatedAt = Date.now();
    $('notePin').classList.toggle('on', n.pinned);
    $('notePin').textContent = n.pinned ? '取消置顶' : '置顶';
    touch();
  }

  function deleteNoteFromSheet() {
    const n = currentNote();
    if (!n) return;
    if (!window.confirm(`删除笔记「${n.title || deriveTitle(n.body)}」？`)) return;
    if (ui.noteTimer) {
      clearTimeout(ui.noteTimer);
      ui.noteTimer = null;
    }
    ui.noteDirty = false;
    const now = Date.now();
    n.deleted = true;
    n.deletedAt = now;
    n.updatedAt = now;
    $('noteSheet').hidden = true;
    ui.editingNote = null;
    touch();
    render();
    toast('已删除笔记');
  }

  // ---------------------------------------------------------------------
  // Transport: fetch in browser / CapacitorHttp in the Android shell (no CORS)
  // ---------------------------------------------------------------------
  async function httpRequest(req) {
    const cap = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorHttp;
    if (cap && typeof cap.request === 'function') {
      try {
        const res = await cap.request({
          url: req.url,
          method: req.method || 'GET',
          headers: req.headers || {},
          data: req.body,
          responseType: 'text',
          connectTimeout: 20000,
          readTimeout: 30000,
        });
        const text = typeof res.data === 'string' ? res.data : res.data == null ? '' : JSON.stringify(res.data);
        return { status: res.status, text };
      } catch (err) {
        throw new Error(`无法连接：${(err && err.message) || '网络错误'}`);
      }
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    let res;
    try {
      res = await fetch(req.url, { method: req.method || 'GET', headers: req.headers || {}, body: req.body, signal: ctrl.signal });
    } catch (err) {
      clearTimeout(timer);
      if (err && err.name === 'AbortError') throw new Error('请求超时，请检查网络或地址是否正确');
      throw new Error(`无法连接（可能是跨域限制或网络不通）：${(err && err.message) || ''}`);
    }
    clearTimeout(timer);
    let text = '';
    try {
      text = await res.text();
    } catch {
      text = '';
    }
    return { status: res.status, text };
  }

  // ---------------------------------------------------------------------
  // WebDAV provider
  // ---------------------------------------------------------------------
  function basicAuth(user, pass) {
    const bytes = new TextEncoder().encode(`${user}:${pass}`);
    let bin = '';
    bytes.forEach((b) => {
      bin += String.fromCharCode(b);
    });
    return 'Basic ' + btoa(bin);
  }

  function webdavBase(cfg) {
    const base = String(cfg.webdav.url || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(base)) throw new Error('WebDAV 地址需要以 http:// 或 https:// 开头');
    return base;
  }

  function encodePath(p) {
    return '/' + String(p || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
  }

  function webdavFilePath(cfg) {
    let p = String(cfg.webdav.remotePath || '').trim() || '/home/floatdo/floatdo-sync.json';
    if (p[0] !== '/') p = '/' + p;
    return p;
  }

  function webdavHeaders(cfg, hasBody) {
    const h = { authorization: basicAuth(cfg.webdav.username || '', cfg.webdav.password || '') };
    if (hasBody) h['content-type'] = 'application/json; charset=utf-8';
    return h;
  }

  function webdavSend(cfg, method, urlPath, body) {
    return httpRequest({ method, url: webdavBase(cfg) + encodePath(urlPath), headers: webdavHeaders(cfg, body != null), body });
  }

  async function webdavEnsureParents(cfg, fullPath) {
    const segs = String(fullPath).split('/').filter(Boolean);
    segs.pop();
    let cur = '';
    for (const s of segs) {
      cur += '/' + s;
      try {
        await webdavSend(cfg, 'MKCOL', cur + '/');
      } catch {
        /* 已存在（405）或无权限时继续，由 PUT 的返回码给出结论 */
      }
    }
  }

  const webdavProvider = {
    async pull(cfg) {
      const file = webdavFilePath(cfg);
      const res = await webdavSend(cfg, 'GET', file);
      if (res.status === 404) return null;
      if (res.status === 401 || res.status === 403) throw new Error(`WebDAV 用户名或密码不正确（${res.status}）`);
      if (res.status !== 200) throw new Error(`WebDAV 读取失败（${res.status}）：${res.text.slice(0, 80)}`);
      if (/^\s*</.test(res.text)) throw new Error('WebDAV 返回了网页而不是同步文件：请检查地址与远程路径');
      let json;
      try {
        json = JSON.parse(res.text);
      } catch {
        throw new Error('同步文件不是有效的 JSON');
      }
      const snap = Core.normalizeSnapshot(json);
      if (!snap) throw new Error('同步文件格式不正确');
      return snap;
    },
    async push(cfg, snapshot) {
      const file = webdavFilePath(cfg);
      const body = JSON.stringify(snapshot, null, 2);
      let res = await webdavSend(cfg, 'PUT', file, body);
      if (res.status === 404 || res.status === 409) {
        await webdavEnsureParents(cfg, file);
        res = await webdavSend(cfg, 'PUT', file, body);
      }
      if (res.status !== 200 && res.status !== 201 && res.status !== 204) {
        throw new Error(`WebDAV 上传失败（${res.status}）：${res.status === 401 || res.status === 403 ? '用户名或密码不正确' : res.text.slice(0, 80)}`);
      }
    },
    async test(cfg) {
      const file = webdavFilePath(cfg);
      const dir = file.split('/').slice(0, -1).join('/') || '';
      const probe = `${dir}/.floatdo-probe-${Date.now()}.txt`;
      let res = await webdavSend(cfg, 'PUT', probe, 'ok');
      if (res.status === 404 || res.status === 409) {
        await webdavEnsureParents(cfg, probe);
        res = await webdavSend(cfg, 'PUT', probe, 'ok');
      }
      if (res.status !== 200 && res.status !== 201 && res.status !== 204) {
        throw new Error(res.status === 401 || res.status === 403 ? '用户名或密码不正确' : `无法写入（${res.status}）：${res.text.slice(0, 60)}`);
      }
      await webdavSend(cfg, 'DELETE', probe).catch(() => {});
      return 'WebDAV 可读写';
    },
  };

  // ---------------------------------------------------------------------
  // S3-compatible provider (AWS SigV4 via WebCrypto)
  // ---------------------------------------------------------------------
  const enc = new TextEncoder();
  async function sha256Hex(str) {
    const d = await crypto.subtle.digest('SHA-256', enc.encode(str));
    return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  async function hmacBytes(key, str) {
    const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(str)));
  }
  function toHex(bytes) {
    return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  function rfc3986(str) {
    return encodeURIComponent(str).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
  }
  function encodeKeyPath(key) {
    return key.split('/').map(rfc3986).join('/');
  }
  function s3Prefix(cfg) {
    let p = String(cfg.s3.prefix || '').trim().replace(/^\/+/, '');
    if (p && p[p.length - 1] !== '/') p += '/';
    return p;
  }
  function s3Key(cfg) {
    return s3Prefix(cfg) + 'floatdo-sync.json';
  }

  function s3Target(cfg, key) {
    const region = String(cfg.s3.region || '').trim() || 'auto';
    const endpointRaw = String(cfg.s3.endpoint || '').trim();
    const endpoint = endpointRaw || `https://s3.${region === 'auto' ? 'us-east-1' : region}.amazonaws.com`;
    if (!/^https?:\/\//i.test(endpoint)) throw new Error('Endpoint 需要以 http:// 或 https:// 开头');
    const u = new URL(endpoint);
    const bucket = String(cfg.s3.bucket || '').trim();
    if (!bucket) throw new Error('请填写 Bucket 名称');
    const pathKey = encodeKeyPath(key);
    if (cfg.s3.forcePathStyle) {
      const encBucket = rfc3986(bucket);
      return { url: `${u.origin}/${encBucket}/${pathKey}`, host: u.host, canonicalUri: `/${encBucket}/${pathKey}`, region };
    }
    return { url: `${u.protocol}//${bucket}.${u.host}/${pathKey}`, host: `${bucket}.${u.host}`, canonicalUri: `/${pathKey}`, region };
  }

  async function s3Request(cfg, method, key, body) {
    if (!window.crypto || !crypto.subtle) throw new Error('S3 直连需要 HTTPS 或安卓 App 环境（当前环境没有 WebCrypto）');
    const accessKey = String(cfg.s3.accessKeyId || '').trim();
    const secret = String(cfg.s3.secret || '').trim();
    if (!accessKey || !secret) throw new Error('请填写 Access Key ID 与 Secret Access Key');
    const t = s3Target(cfg, key);
    const bodyText = body == null ? '' : String(body);
    const payloadHash = await sha256Hex(bodyText);
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const headers = { host: t.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
    const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
    const canonicalHeaders = `host:${t.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const canonicalRequest = `${method}\n${t.canonicalUri}\n\n${canonicalHeaders}\n${signedHeaders}\n${payloadHash}`;
    const scope = `${dateStamp}/${t.region}/s3/aws4_request`;
    const stringToSign = `AWS4-HMAC-SHA256\n${amzDate}\n${scope}\n${await sha256Hex(canonicalRequest)}`;
    const kDate = await hmacBytes(enc.encode('AWS4' + secret), dateStamp);
    const kRegion = await hmacBytes(kDate, t.region);
    const kService = await hmacBytes(kRegion, 's3');
    const kSigning = await hmacBytes(kService, 'aws4_request');
    const signature = toHex(await hmacBytes(kSigning, stringToSign));
    const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
    return httpRequest({ method, url: t.url, headers: { ...headers, authorization }, body: bodyText || undefined });
  }

  function explainS3(res) {
    if (res.status === 403) return '密钥没有权限，或 Secret / Region 不正确（403）';
    const m = /<Message>([^<]+)<\/Message>/.exec(res.text || '') || /"message"\s*:\s*"([^"]+)"/.exec(res.text || '');
    if (m && m[1]) return m[1].slice(0, 80);
    return `HTTP ${res.status}`;
  }

  const s3Provider = {
    async pull(cfg) {
      const res = await s3Request(cfg, 'GET', s3Key(cfg));
      if (res.status === 200) {
        let json;
        try {
          json = JSON.parse(res.text);
        } catch {
          throw new Error('同步文件不是有效的 JSON');
        }
        const snap = Core.normalizeSnapshot(json);
        if (!snap) throw new Error('同步文件格式不正确');
        return snap;
      }
      if (res.status === 404) {
        if (/NoSuchBucket/i.test(res.text)) throw new Error(`存储桶不存在：${cfg.s3.bucket}`);
        return null;
      }
      throw new Error(`S3 读取失败（${res.status}）：${explainS3(res)}`);
    },
    async push(cfg, snapshot) {
      const res = await s3Request(cfg, 'PUT', s3Key(cfg), JSON.stringify(snapshot));
      if (res.status !== 200 && res.status !== 201 && res.status !== 204) throw new Error(`S3 上传失败（${res.status}）：${explainS3(res)}`);
    },
    async test(cfg) {
      const probe = `${s3Prefix(cfg)}.floatdo-probe-${Date.now()}.txt`;
      const put = await s3Request(cfg, 'PUT', probe, 'ok');
      if (put.status !== 200 && put.status !== 201 && put.status !== 204) throw new Error(`无法写入：${explainS3(put)}`);
      await s3Request(cfg, 'DELETE', probe).catch(() => {});
      return 'S3 存储桶可读写';
    },
  };

  // ---------------------------------------------------------------------
  // Sync engine
  // ---------------------------------------------------------------------
  function activeProvider() {
    if (state.sync.provider === 'webdav') return webdavProvider;
    if (state.sync.provider === 's3') return s3Provider;
    return null;
  }

  function renderSyncStatus(text, cls) {
    const el = $('syncStatus');
    if (!el) return;
    el.textContent = text || '';
    el.className = `sync-status${cls ? ' ' + cls : ''}`;
  }

  async function syncNow(manual) {
    if (ui.syncing) return;
    const prov = activeProvider();
    if (!prov) {
      if (manual) toast('还没有选择同步方式，先在设置里选择 WebDAV 或 S3');
      return;
    }
    ui.syncing = true;
    ui.lastAttemptAt = Date.now();
    state.sync.lastError = '';
    updateSyncUI();
    renderSyncStatus('正在同步…');
    try {
      const remote = await prov.pull(state.sync);
      const mt = Core.mergeTasks(state.tasks, remote ? remote.tasks : []);
      const mn = Core.mergeNotes(state.notes, remote ? remote.notes : []);
      const mp = Core.mergeProjects(state.projects, remote ? remote.projects : []);
      const tookRemote = mt.tookRemote || mn.tookRemote || mp.tookRemote;
      const needsPush = mt.localNeedsPush || mn.localNeedsPush || mp.localNeedsPush;
      let pushed = false;
      if (remote) {
        if (tookRemote) {
          state.tasks = mt.tasks;
          state.notes = mn.notes;
          state.projects = mp.projects;
        }
        if (needsPush) {
          const snap = Core.buildSnapshot(mt.tasks, Date.now(), mn.notes, mp.projects);
          await prov.push(state.sync, snap);
          state.tasks = snap.tasks;
          state.notes = snap.notes;
          state.projects = snap.projects;
          pushed = true;
        }
      } else if (mt.tasks.length || mn.notes.length || mp.projects.length) {
        const snap = Core.buildSnapshot(mt.tasks, Date.now(), mn.notes, mp.projects);
        await prov.push(state.sync, snap);
        state.tasks = snap.tasks;
        state.notes = snap.notes;
        state.projects = snap.projects;
        pushed = true;
      }
      state.sync.lastSyncAt = Date.now();
      state.sync.lastError = '';
      if (tookRemote || pushed) saveLocal();
      const parts = [];
      if (pushed) parts.push('已上传本地改动');
      if (tookRemote) parts.push('已合并云端改动');
      if (!parts.length) parts.push('已是最新');
      const msg = `同步完成：${parts.join('，')}`;
      renderSyncStatus(msg, 'ok');
      if (manual) toast(msg);
      if (tookRemote && !ui.editingNote) {
        // 外部改动合并进来：重画列表（正在编辑的笔记不会被覆盖）
        render();
      }
    } catch (err) {
      const msg = (err && err.message) || String(err);
      state.sync.lastError = msg;
      saveLocal();
      renderSyncStatus(msg, 'err');
      toast(msg, true);
    } finally {
      ui.syncing = false;
      updateSyncUI();
    }
  }

  let autoTimer = null;
  function scheduleAutoSync() {
    if (state.sync.provider === 'off') return;
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = setTimeout(() => {
      autoTimer = null;
      if (!ui.syncing && navigator.onLine !== false) syncNow(false);
    }, 3500);
  }

  setInterval(() => {
    if (state.sync.provider === 'off' || ui.syncing || document.visibilityState !== 'visible') return;
    const interval = Math.max(1, Number(state.sync.intervalMin) || 10) * 60000;
    if (Date.now() - Math.max(state.sync.lastSyncAt || 0, ui.lastAttemptAt || 0) >= interval) syncNow(false);
  }, 30000);

  // ---------------------------------------------------------------------
  // Settings sheet
  // ---------------------------------------------------------------------
  function renderProviderForm() {
    const p = state.sync.provider;
    for (const b of $('provSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.prov === p);
    $('formWebdav').hidden = p !== 'webdav';
    $('formS3').hidden = p !== 's3';
    $('intervalField').hidden = p === 'off';
  }

  function openSettings() {
    const s = state.sync;
    $('wdUrl').value = s.webdav.url || '';
    $('wdUser').value = s.webdav.username || '';
    $('wdPass').value = s.webdav.password || '';
    $('wdPath').value = s.webdav.remotePath || '/home/floatdo/floatdo-sync.json';
    $('s3Endpoint').value = s.s3.endpoint || '';
    $('s3Region').value = s.s3.region || 'auto';
    $('s3Bucket').value = s.s3.bucket || '';
    $('s3Prefix').value = s.s3.prefix || 'floatdo/';
    $('s3Key').value = s.s3.accessKeyId || '';
    $('s3Secret').value = s.s3.secret || '';
    $('s3PathStyle').checked = !!s.s3.forcePathStyle;
    $('intervalSel').value = String(s.intervalMin || 10);
    for (const b of $('provSeg').querySelectorAll('button')) b.classList.toggle('on', b.dataset.prov === s.provider);
    $('formWebdav').hidden = s.provider !== 'webdav';
    $('formS3').hidden = s.provider !== 's3';
    $('intervalField').hidden = s.provider === 'off';
    renderSyncStatus(s.lastError ? `上次同步失败：${s.lastError}` : s.lastSyncAt ? `上次同步：${fmtNoteTime(s.lastSyncAt)} ${fmtTime(s.lastSyncAt)}` : '尚未同步', s.lastError ? 'err' : '');
    $('settingsSheet').hidden = false;
  }

  function readSettingsForm() {
    const prov = ($('provSeg').querySelector('button.on') || {}).dataset ? $('provSeg').querySelector('button.on').dataset.prov : 'off';
    return {
      provider: prov,
      intervalMin: Number($('intervalSel').value) || 10,
      webdav: {
        url: $('wdUrl').value.trim(),
        username: $('wdUser').value.trim(),
        password: $('wdPass').value,
        remotePath: $('wdPath').value.trim() || '/home/floatdo/floatdo-sync.json',
      },
      s3: {
        endpoint: $('s3Endpoint').value.trim(),
        region: $('s3Region').value.trim() || 'auto',
        bucket: $('s3Bucket').value.trim(),
        prefix: $('s3Prefix').value.trim() || 'floatdo/',
        accessKeyId: $('s3Key').value.trim(),
        secret: $('s3Secret').value.trim(),
        forcePathStyle: $('s3PathStyle').checked,
      },
    };
  }

  function saveSettings(quiet) {
    const form = readSettingsForm();
    state.sync.provider = form.provider;
    state.sync.intervalMin = form.intervalMin;
    state.sync.webdav = form.webdav;
    state.sync.s3 = form.s3;
    saveLocal();
    updateSyncUI();
    if (!quiet) toast('已保存同步设置');
    return form;
  }

  async function testConnection() {
    const form = saveSettings(true);
    if (form.provider === 'off') {
      toast('请先选择同步方式');
      return;
    }
    const prov = activeProvider();
    renderSyncStatus('正在测试连接…');
    try {
      const msg = await prov.test(JSON.parse(JSON.stringify(state.sync)));
      renderSyncStatus(`连接成功：${msg}`, 'ok');
      toast(`连接成功：${msg}`);
    } catch (err) {
      const msg = (err && err.message) || String(err);
      renderSyncStatus(`连接失败：${msg}`, 'err');
      toast(`连接失败：${msg}`, true);
    }
  }

  // ---------------------------------------------------------------------
  // Events
  // ---------------------------------------------------------------------
  function bind() {
    $('viewSeg').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-view]');
      if (!b || b.dataset.view === ui.view) return;
      ui.view = b.dataset.view;
      main().scrollTop = 0;
      render();
    });

    $('addInput').addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        submitAdd();
      }
    });
    $('btnAdd').addEventListener('click', submitAdd);

    $('btnDue').addEventListener('click', () => {
      const p = $('dueInput');
      try {
        p.value = ui.due || '';
        if (typeof p.showPicker === 'function') p.showPicker();
        else p.click();
      } catch {
        try {
          p.focus();
          p.click();
        } catch {
          /* ignore */
        }
      }
    });
    $('dueInput').addEventListener('change', () => {
      ui.due = Core.isDateStr($('dueInput').value) ? $('dueInput').value : null;
      updateDueBtn();
      $('addInput').focus();
    });

    main().addEventListener('click', (e) => {
      const taskEl = e.target.closest('.task');
      if (taskEl) {
        if (e.target.closest('[data-act="done"]')) {
          completeTask(taskEl.dataset.id);
          return;
        }
        openTaskSheet(taskEl.dataset.id);
        return;
      }
      const noteEl = e.target.closest('.note');
      if (noteEl) openNoteSheet(noteEl.dataset.id);
    });

    // task sheet
    $('tPriority').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-p]');
      if (!b) return;
      ui.taskPriority = Number(b.dataset.p);
      for (const x of $('tPriority').querySelectorAll('button')) x.classList.toggle('on', x === b);
    });
    $('tSave').addEventListener('click', saveTaskSheet);
    $('tCancel').addEventListener('click', closeTaskSheet);
    $('tDelete').addEventListener('click', deleteTaskFromSheet);
    $('taskSheet').addEventListener('click', (e) => {
      if (e.target === $('taskSheet')) closeTaskSheet();
    });

    // note sheet
    $('noteBack').addEventListener('click', closeNoteSheet);
    $('notePin').addEventListener('click', toggleNotePin);
    $('noteDelete').addEventListener('click', deleteNoteFromSheet);
    $('noteTitle').addEventListener('input', onNoteInput);
    $('noteBody').addEventListener('input', onNoteInput);
    window.addEventListener('pagehide', () => saveNoteDraft());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        saveNoteDraft();
        if (ui.editingNote) closeNoteSheet();
      }
    });

    // settings sheet
    $('btnSettings').addEventListener('click', openSettings);
    $('settingsClose').addEventListener('click', () => {
      $('settingsSheet').hidden = true;
    });
    $('settingsSheet').addEventListener('click', (e) => {
      if (e.target === $('settingsSheet')) $('settingsSheet').hidden = true;
    });
    $('provSeg').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-prov]');
      if (!b) return;
      for (const x of $('provSeg').querySelectorAll('button')) x.classList.toggle('on', x === b);
      $('formWebdav').hidden = b.dataset.prov !== 'webdav';
      $('formS3').hidden = b.dataset.prov !== 's3';
      $('intervalField').hidden = b.dataset.prov === 'off';
    });
    $('btnSaveSync').addEventListener('click', () => saveSettings(false));
    $('btnTestSync').addEventListener('click', testConnection);
    $('btnSyncNow').addEventListener('click', async () => {
      saveSettings(true);
      await syncNow(true);
    });

    $('btnSync').addEventListener('click', async () => {
      if (state.sync.provider === 'off') {
        openSettings();
        return;
      }
      await syncNow(true);
    });
  }

  /** 安卓返回键：先关弹层，再从笔记退回待办，最后才是退出应用 */
  function bindAndroidBack() {
    const AppPlugin = capPlugins.App;
    if (!AppPlugin || typeof AppPlugin.addListener !== 'function') return;
    AppPlugin.addListener('backButton', () => {
      if (!$('taskSheet').hidden) return closeTaskSheet();
      if (!$('noteSheet').hidden) return closeNoteSheet();
      if (!$('settingsSheet').hidden) {
        $('settingsSheet').hidden = true;
        return;
      }
      if (ui.view !== 'tasks') {
        ui.view = 'tasks';
        main().scrollTop = 0;
        render();
        return;
      }
      if (typeof AppPlugin.exitApp === 'function') AppPlugin.exitApp();
    });
  }

  function init() {
    load();
    bind();
    render();
    updateSyncUI();
    // PWA：注册离线缓存（仅浏览器里的 https / localhost；安卓壳内资源已打包在 APK 里，不能再让 SW 缓存住旧版本）
    if (!isNativeShell && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js').catch(() => {});
      });
    }
    bindAndroidBack();
    // 首次打开且有同步配置时，自动拉取一次
    setTimeout(() => {
      if (state.sync.provider !== 'off' && navigator.onLine !== false) syncNow(false);
    }, 1200);
  }

  init();
})();
