/* FloLight widget renderer — vanilla JS, no framework, no network access. */
(() => {
  'use strict';

  const api = window.floatdo;
  const $ = (id) => document.getElementById(id);

  // ---------------------------------------------------------------------
  // Icons (trusted static SVG)
  // ---------------------------------------------------------------------
  const ICONS = {
    check: '<path d="M20 6 9 17l-5-5"/>',
    plus: '<path d="M5 12h14M12 5v14"/>',
    minus: '<path d="M5 12h14"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    sync: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
    gear: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    pencil: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6M14 11v6"/>',
    repeat: '<path d="m17 2 4 4-4 4"/><path d="M3 11v-1a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v1a4 4 0 0 1-4 4H3"/>',
    chevronDown: '<path d="m6 9 6 6 6-6"/>',
    pin: '<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3-1-6Z"/><path d="M12 15v6"/>',
    note: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 16h4"/>',
    send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
    spark: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"/><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  };

  function svg(name, size = 16, strokeWidth = 1.9) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
  }

  // ---------------------------------------------------------------------
  // DOM helpers
  // ---------------------------------------------------------------------
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k in el) {
          try {
            el[k] = v;
          } catch {
            el.setAttribute(k, v);
          }
        } else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const c of children.flat(4)) {
      if (c === null || c === undefined || c === false) continue;
      el.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  function btn(label, cls, onclick) {
    return h('button', { class: `btn ${cls}`, onclick }, label);
  }

  const EMPTY_ART = `
    <svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <rect x="26" y="12" width="54" height="60" rx="12" fill="var(--accent-soft)" transform="rotate(8 53 42)"/>
      <rect x="16" y="19" width="57" height="63" rx="13" fill="var(--card-solid)" stroke="var(--line-strong)" stroke-width="2"/>
      <rect x="28" y="34" width="25" height="5" rx="2.5" fill="var(--ink-3)" opacity=".42"/>
      <rect x="28" y="46" width="33" height="5" rx="2.5" fill="var(--ink-3)" opacity=".26"/>
      <rect x="28" y="58" width="19" height="5" rx="2.5" fill="var(--ink-3)" opacity=".18"/>
      <circle cx="70" cy="70" r="14" fill="var(--accent)"/>
      <path d="M64 70.2l4 4 8-8.5" stroke="var(--accent-ink)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;

  const els = {
    pill: $('pill'),
    pillText: $('pillText'),
    btnExpand: $('btnExpand'),
    modeSeg: $('modeSeg'),
    notesBar: $('notesBar'),
    notesHint: $('notesHint'),
    aiBar: $('aiBar'),
    aiHint: $('aiHint'),
    projectBar: $('projectBar'),
    tagBar: $('tagBar'),
    noteEditor: $('noteEditor'),
    neBack: $('neBack'),
    nePolish: $('nePolish'),
    neStatus: $('neStatus'),
    nePin: $('nePin'),
    neDelete: $('neDelete'),
    neTitle: $('neTitle'),
    neBody: $('neBody'),
    btnSync: $('btnSync'),
    syncIco: $('syncIco'),
    btnSettings: $('btnSettings'),
    btnCollapse: $('btnCollapse'),
    btnClose: $('btnClose'),
    tabs: $('tabs'),
    cntAll: $('cntAll'),
    cntToday: $('cntToday'),
    cntImportant: $('cntImportant'),
    progress: $('progress'),
    progressLabel: $('progressLabel'),
    progressBar: $('progressBar'),
    list: $('list'),
    btnDue: $('btnDue'),
    dueIco: $('dueIco'),
    dueLabel: $('dueLabel'),
    btnDueClear: $('btnDueClear'),
    quickAdd: $('quickAdd'),
    duePicker: $('duePicker'),
    btnAdd: $('btnAdd'),
    footnote: $('footnote'),
    grip: $('grip'),
    toast: $('toast'),
    btnSearch: $('btnSearch'),
    searchOverlay: $('searchOverlay'),
    searchInput: $('searchInput'),
    searchClear: $('searchClear'),
    searchResults: $('searchResults'),
    searchIco: $('searchIco'),
  };

  let state = null;
  const ui = {
    view: 'tasks',
    editingId: null,
    editDraft: null,
    due: null,
    doneExpanded: false,
    pending: new Set(),
    toastTimer: null,
    resetScroll: false,
    adding: false,
    noteId: null,
    noteDraft: null,
    noteTimer: null,
    noteDirty: false,
    noteStatus: '',
    noteStatusErr: false,
    noteSaving: null,
    noteBusy: false,
    aiMessages: [],
    aiBusy: false,
    aiStick: true,
    meeting: null,
    /** 多项目模块：当前项目筛选，'' = 全部 */
    projectId: '',
    projectAdding: false,
    projectDraft: '',
    /** 标签模块：当前标签筛选，'' = 全部 */
    tagFilter: '',
    /** 看板拖拽中的任务 */
    drag: null,
    boardBusy: false,
    /** Ctrl+K 快速搜索 */
    searchOpen: false,
    searchSeq: 0,
    searchTimer: null,
    searchResults: null,
    searchFlat: [],
    searchActive: 0,
    searchError: '',
  };

  // ---------------------------------------------------------------------
  // Date helpers
  // ---------------------------------------------------------------------
  const pad = (n) => String(n).padStart(2, '0');
  const WEEK = ['日', '一', '二', '三', '四', '五', '六'];

  function ymd(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function todayStr() {
    return ymd(new Date());
  }
  function parseYmd(s) {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  function dayDiff(a, b) {
    return Math.round((parseYmd(a) - parseYmd(b)) / 86400000);
  }
  function fmtTime(ts) {
    const d = new Date(ts);
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function fmtHeaderDate(d) {
    return `${d.getMonth() + 1}月${d.getDate()}日 周${WEEK[d.getDay()]}`;
  }

  function isOverdue(task, todayS, now) {
    if (!task.due) return false;
    const diff = dayDiff(task.due, todayS);
    if (diff < 0) return true;
    if (diff === 0 && task.dueAt && !task.allDay && new Date(task.dueAt).getTime() < now) return true;
    return false;
  }

  function groupOf(task, todayS, now) {
    if (!task.due) return 'none';
    const diff = dayDiff(task.due, todayS);
    if (diff < 0) return 'overdue';
    if (diff === 0) return isOverdue(task, todayS, now) ? 'overdue' : 'today';
    if (diff === 1) return 'tomorrow';
    return 'later';
  }

  function dueMeta(task, todayS, now) {
    if (!task.due) return null;
    const diff = dayDiff(task.due, todayS);
    const time = task.dueTime ? ` ${task.dueTime}` : '';
    if (diff < 0) return { label: `逾期 ${-diff} 天`, cls: 'overdue' };
    if (diff === 0) {
      return { label: `今天${time}`, cls: isOverdue(task, todayS, now) ? 'overdue' : 'today' };
    }
    if (diff === 1) return { label: `明天${time}`, cls: '' };
    const d = parseYmd(task.due);
    if (diff < 7) return { label: `周${WEEK[d.getDay()]}${time}`, cls: '' };
    const sameYear = d.getFullYear() === new Date().getFullYear();
    const date = sameYear ? `${d.getMonth() + 1}月${d.getDate()}日` : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
    return { label: date + time, cls: '' };
  }

  function cmpTask(a, b) {
    if ((b.priority || 0) !== (a.priority || 0)) return (b.priority || 0) - (a.priority || 0);
    const ad = a.due || '9999-99-99';
    const bd = b.due || '9999-99-99';
    if (ad !== bd) return ad < bd ? -1 : 1;
    const at = a.dueAt ? Date.parse(a.dueAt) : 0;
    const bt = b.dueAt ? Date.parse(b.dueAt) : 0;
    if (at !== bt) return at - bt;
    return (a.createdAt || 0) - (b.createdAt || 0);
  }

  const GROUP_ORDER = ['overdue', 'today', 'tomorrow', 'later', 'none'];
  const GROUP_TITLE = { overdue: '逾期', today: '今天', tomorrow: '明天', later: '以后', none: '无日期' };

  function buildGroups(tasks, todayS, now) {
    const buckets = { overdue: [], today: [], tomorrow: [], later: [], none: [] };
    for (const t of tasks) buckets[groupOf(t, todayS, now)].push(t);
    for (const k of GROUP_ORDER) buckets[k].sort(cmpTask);
    return GROUP_ORDER.filter((k) => buckets[k].length).map((k) => ({ key: k, title: GROUP_TITLE[k], tasks: buckets[k] }));
  }

  function parseNaturalDate(token) {
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    const add = (n) => {
      const d = new Date(base);
      d.setDate(d.getDate() + n);
      return ymd(d);
    };
    const fixed = { 今天: 0, 明天: 1, 后天: 2, 大后天: 3 };
    if (token in fixed) return add(fixed[token]);
    const m = token.match(/^(下下周|下周)?周([一二三四五六日天])$/);
    if (!m) return null;
    const idxMap = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 };
    const target = idxMap[m[2]];
    const mondayOffset = (base.getDay() + 6) % 7; // 0 = Monday
    if (!m[1]) {
      let diff = target - (mondayOffset + 1);
      if (diff < 0) diff += 7;
      return add(diff);
    }
    const weeks = m[1] === '下下周' ? 2 : 1;
    return add(7 - mondayOffset + (weeks - 1) * 7 + (target - 1));
  }

  // ---------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------
  function showToast(message, type = 'info', duration = 2400) {
    if (!message) return;
    if (ui.toastTimer) {
      clearTimeout(ui.toastTimer);
      ui.toastTimer = null;
    }
    els.toast.textContent = message;
    els.toast.className = `toast show ${type}`;
    ui.toastTimer = setTimeout(() => {
      ui.toastTimer = null;
      els.toast.className = 'toast';
    }, duration);
  }

  // ---------------------------------------------------------------------
  // Renderers
  // ---------------------------------------------------------------------
  /** 视图 → 对应模块（待办永远可用；其它视图跟随模块开关） */
  const VIEW_MODULE = { team: 'team', notes: 'notes', ai: 'ai', focus: 'focus', habits: 'habits', matrix: 'matrix', board: 'kanban', insights: 'insights' };
  const VIEW_LABEL = { team: '团队协作', notes: '笔记', ai: 'AI 助手', focus: '专注计时', habits: '习惯打卡', matrix: '四象限矩阵', board: '看板', insights: '统计复盘' };

  const PROJECT_COLORS = ['#D9552A', '#3B82F6', '#10B981', '#8B5CF6', '#F59E0B', '#EC4899', '#14B8A6', '#64748B'];
  function projectById(id) {
    return ((state && state.projects) || []).find((p) => p.id === id) || null;
  }
  /** 当前选中的项目是否还存在（被删掉或模块关闭时自动回到全部） */
  function activeProjectId() {
    if (!modOn('projects') || !ui.projectId) return '';
    return projectById(ui.projectId) ? ui.projectId : '';
  }

  function modOn(id) {
    return !!(state && state.modules && state.modules[id]);
  }

  function viewAllowed(view) {
    if (view === 'tasks') return true;
    const m = VIEW_MODULE[view];
    return !m || modOn(m);
  }

  function render() {
    if (!state) return;
    const cfg = state.config;
    document.documentElement.dataset.theme = state.theme || cfg.theme;
    document.body.classList.toggle('collapsed', !!cfg.widget.collapsed);
    let view = ui.view;
    if (!viewAllowed(view)) {
      // 所在模块被关掉了：退回待办视图
      ui.view = view = 'tasks';
      ui.resetScroll = true;
    }
    document.body.classList.toggle('view-team', view === 'team');
    document.body.classList.toggle('view-notes', view === 'notes');
    document.body.classList.toggle('view-ai', view === 'ai');
    document.body.classList.toggle('view-focus', view === 'focus');
    document.body.classList.toggle('view-habits', view === 'habits');
    document.body.classList.toggle('view-matrix', view === 'matrix');
    document.body.classList.toggle('view-board', view === 'board');
    document.body.classList.toggle('view-insights', view === 'insights');
    document.body.classList.toggle('editing-note', view === 'notes' && !!ui.noteId);
    els.projectBar.hidden = true;
    els.tagBar.hidden = true;

    const todayS = todayStr();
    const now = Date.now();
    const activeProj = projectById(activeProjectId());

    els.quickAdd.placeholder =
      view === 'notes'
        ? '记一条笔记，回车保存'
        : view === 'ai'
          ? '问 AI：今天先做什么？'
          : view === 'habits'
            ? '添加习惯（如：喝水），回车保存'
            : view === 'board'
              ? activeProj
                ? `添加到「${activeProj.name}」，回车保存`
                : '添加到看板，回车保存'
              : activeProj
                ? `添加到「${activeProj.name}」，回车保存`
                : modOn('tags')
                  ? '添加待办，支持 #标签 !1~!3'
                  : '添加工作待办，回车保存';
    els.btnAdd.innerHTML = svg(view === 'ai' ? 'send' : 'plus', 15, 2.3);
    renderSync();
    renderModeSeg();

    if (view === 'team') renderTeamView(todayS, now);
    else if (view === 'notes') renderNotesView(todayS, now);
    else if (view === 'ai') renderAiView();
    else if (view === 'focus') renderFocusView();
    else if (view === 'habits') renderHabitsView(todayS);
    else if (view === 'matrix') renderMatrixView(todayS, now);
    else if (view === 'board') renderBoardView(todayS, now);
    else if (view === 'insights') renderInsightsView();
    else renderTasksView(todayS, now);

    renderPill(todayS, now);
  }

  // ---------------------------------------------------------------------
  // Team collaboration view (一级「团队」视图)
  // ---------------------------------------------------------------------
  function refreshWidgetState() {
    return api.getState().then((res) => {
      if (res && res.ok && res.state) {
        state = res.state;
        render();
      }
    }).catch(() => {});
  }

  function tmSort(a, b) {
    const da = a.status === 'done' ? 1 : 0;
    const db = b.status === 'done' ? 1 : 0;
    if (da !== db) return da - db;
    const ua = Number(a.updatedAt) || 0;
    const ub = Number(b.updatedAt) || 0;
    return ub - ua;
  }

  function renderTeamView(todayS, now) {
    els.notesBar.hidden = true;
    els.aiBar.hidden = true;
    els.noteEditor.hidden = true;
    els.list.hidden = false;
    els.footnote.textContent = '';
    const prevScroll = els.list.scrollTop;

    // 保存正在输入的焦点与光标，避免后台同步广播重绘时打断打字
    let activeKey = ui.teamFocusKey || '';
    ui.teamFocusKey = '';
    let selStart = null;
    let selEnd = null;
    const act = document.activeElement;
    if (!activeKey && act && els.list.contains(act) && act.dataset && act.dataset.tkey) {
      activeKey = act.dataset.tkey;
      try {
        selStart = act.selectionStart;
        selEnd = act.selectionEnd;
      } catch {
        /* input types without selection */
      }
    }

    const t = (state && state.team) || {};
    const myName = t.myName || '';
    const dispatches = (t.dispatches || []).filter((d) => !d.deleted);
    const openToMe = myName ? dispatches.filter((d) => d.assignee === myName && d.status === 'open').length : 0;
    const openByMe = myName ? dispatches.filter((d) => d.from === myName && d.status === 'open').length : 0;
    els.footnote.textContent = myName
      ? `我是 ${myName} · 待我完成 ${openToMe} · 我派出待回执 ${openByMe}`
      : '团队派发 · 设置名字并选好共享位置即可与同事互派任务';

    if (!ui.teamDraft) ui.teamDraft = { title: '', assignee: '', due: '', priority: 0, notes: '' };
    if (!ui.teamSetup || !ui.teamSetupDirty) {
      ui.teamSetup = {
        myName,
        provider: t.teamProvider || 'inherit',
        path: t.path || '',
        intervalMin: Number(t.intervalMin) || 5,
      };
      ui.teamSetupDirty = false;
    }

    els.list.textContent = '';
    const wrap = h('div', { class: 'tm-view', id: 'teamView' });

    // 顶部状态条
    let statusText = '未开启';
    let statusCls = 'muted';
    if (t.enabled) {
      if (t.running || t.status === 'syncing') {
        statusText = '团队同步中…';
        statusCls = 'syncing';
      } else if (t.status === 'error') {
        statusText = '同步失败';
        statusCls = 'err';
      } else if (t.lastSyncAt) {
        statusText = `正常 · 上次 ${fmtTime(t.lastSyncAt)}`;
        statusCls = 'ok';
      } else {
        statusText = '已开启 · 待首次同步';
        statusCls = 'muted';
      }
    }
    const syncBtn = h('button', {
      class: 'btn btn-ghost tm-mini-btn',
      id: 'tmBtnSync',
      title: '立即拉取团队新任务并上传我的进度',
      disabled: !t.enabled || !!t.running,
      onclick: async () => {
        const r = await api.team.sync();
        if (r.ok) {
          if (r.toast && !r.skipped) showToast(r.toast, 'success', 2400);
        } else {
          showToast(r.error || '团队同步失败', 'error', 3600);
        }
        await refreshWidgetState();
      },
    }, '同步');
    wrap.append(
      h('div', { class: 'tm-top' },
        h('span', { class: `tm-status ${statusCls}`, title: t.lastError || statusText }, h('i', { class: 'tm-dot' }), statusText),
        h('div', { class: 'tm-top-acts' },
          syncBtn,
          h('button', { class: 'btn btn-ghost tm-mini-btn', onclick: () => api.openSettings('team') }, '设置'),
        ),
      ),
    );
    if (t.lastError && t.status === 'error') {
      wrap.append(h('div', { class: 'tm-err-line' }, t.lastError));
    }

    // 未开启或缺名字：直接在这里完成最简配置
    if (!t.enabled || !myName) {
      const s = ui.teamSetup;
      const provOptions = [
        h('option', { value: 'inherit' }, '跟随「多端同步」方式'),
        h('option', { value: 'folder' }, '共享文件夹（群晖 Drive / SMB 共享盘）'),
      ];
      const pathHint = s.provider === 'folder'
        ? '所有同事的电脑都指向这同一个文件夹（例如 \\\\NAS\\科室共享\\浮光团队），里面会自动生成 floatdo-team.json。'
        : '复用「设置 → 多端同步」里已配置的 文件夹 / WebDAV / S3 连接；团队文件可与个人文件分开填路径。';
      const nameInp = h('input', {
        class: 'tm-inp', 'data-tkey': 'setup-name', value: s.myName, maxlength: 40,
        placeholder: '例如：张三（同事派发时选的就是这个名字）', autocomplete: 'off',
        oninput: (e) => { s.myName = e.target.value; ui.teamSetupDirty = true; },
      });
      const provSel = h('select', {
        class: 'tm-inp', 'data-tkey': 'setup-provider',
        onchange: (e) => { s.provider = e.target.value; ui.teamSetupDirty = true; render(); },
      }, provOptions);
      provSel.value = s.provider === 'folder' ? 'folder' : 'inherit';
      const pathInp = h('input', {
        class: 'tm-inp tm-grow', 'data-tkey': 'setup-path', value: s.path, maxlength: 300,
        placeholder: s.provider === 'folder' ? '\\\\NAS\\科室共享\\浮光团队 或 D:\\团队同步\\科室' : '（可选）团队文件位置，留空按默认路径',
        autocomplete: 'off',
        oninput: (e) => { s.path = e.target.value; ui.teamSetupDirty = true; },
      });
      const pickBtn = h('button', {
        class: 'btn btn-ghost tm-mini-btn', type: 'button',
        onclick: async () => {
          const r = await api.chooseFolder(pathInp.value.trim());
          if (r && r.ok && r.path) {
            s.path = r.path;
            ui.teamSetupDirty = true;
            ui.teamFocusKey = 'setup-path';
            render();
          }
        },
      }, '浏览…');
      const saveBtn = h('button', {
        class: 'btn btn-primary tm-save-btn', id: 'tmBtnSetupSave', type: 'button',
        onclick: async () => {
          const my = String(s.myName || '').trim();
          if (!my) {
            showToast('请先填写「我的名字」，同事才能把任务派给你', 'info', 2800);
            nameInp.focus();
            return;
          }
          if (s.provider === 'folder' && !String(s.path || '').trim()) {
            showToast('请选择或填写团队共享文件夹路径', 'info', 2800);
            pathInp.focus();
            return;
          }
          saveBtn.disabled = true;
          const r = await api.team.save({
            enabled: true, myName: my, path: String(s.path || '').trim(),
            intervalMin: s.intervalMin, provider: s.provider,
          });
          saveBtn.disabled = false;
          if (!r.ok) {
            showToast(r.error || '开启团队协作失败', 'error', 3600);
            return;
          }
          ui.teamSetupDirty = false;
          ui.teamSetup = null;
          showToast('团队协作已开启，正在同步…', 'success', 2400);
          api.team.sync().then((sr) => {
            if (sr && sr.ok && sr.toast) showToast(sr.toast, 'success', 2400);
            refreshWidgetState();
          }).catch(() => {});
          await refreshWidgetState();
        },
      }, '开启团队协作');
      wrap.append(
        h('div', { class: 'tm-setup', id: 'tmSetup' },
          h('div', { class: 'tm-setup-title' }, '三步把科室 / 同事连起来'),
          h('div', { class: 'tm-setup-desc' }, '不装额外服务器：大家把团队文件放在同一个共享位置（群晖共享文件夹、WebDAV 或 S3），互相派发任务、实时回执完成进度。'),
          h('div', { class: 'tm-field-label' }, '我的名字'),
          nameInp,
          h('div', { class: 'tm-field-label' }, '团队存储位置'),
          provSel,
          h('div', { class: 'tm-row-line' }, pathInp, pickBtn),
          h('div', { class: 'tm-field-hint' }, pathHint),
          h('div', { class: 'tm-setup-acts' }, saveBtn),
        ),
      );
    } else {
      // 已开启：快速派发编辑器
      const d = ui.teamDraft;
      const members = t.members || [];
      const dl = h('datalist', { id: 'tmMemberList' }, members.map((m) => h('option', { value: m })));
      const assigneeInp = h('input', {
        class: 'tm-inp', 'data-tkey': 'dp-assignee', list: 'tmMemberList', value: d.assignee, maxlength: 40,
        placeholder: '派给谁（同事名字）', autocomplete: 'off',
        oninput: (e) => { d.assignee = e.target.value; },
      });
      const dueInp = h('input', {
        class: 'tm-inp tm-due', 'data-tkey': 'dp-due', type: 'date', value: d.due || '', title: '截止日期（可选）',
        onchange: (e) => { d.due = e.target.value; },
      });
      const priSel = h('select', {
        class: 'tm-inp tm-pri', 'data-tkey': 'dp-priority', title: '优先级',
        onchange: (e) => { d.priority = Number(e.target.value) || 0; },
      },
        h('option', { value: '0' }, '普通'),
        h('option', { value: '1' }, '低优先'),
        h('option', { value: '2' }, '中优先'),
        h('option', { value: '3' }, '高优先'),
      );
      priSel.value = String(d.priority || 0);

      const submitDispatch = async () => {
        const title = String(d.title || '').trim();
        const assignee = String(d.assignee || '').trim();
        if (!assignee) {
          showToast('请填写负责人（同事的名字）', 'info', 2400);
          assigneeInp.focus();
          return;
        }
        if (!title) {
          showToast('请填写要派发的任务内容', 'info', 2400);
          const el = wrap.querySelector('[data-tkey="dp-title"]');
          if (el) el.focus();
          return;
        }
        const r = await api.team.addDispatch({ title, assignee, due: d.due || null, priority: Number(d.priority) || 0, notes: d.notes || '' });
        if (!r.ok) {
          showToast(r.error || '派发失败', 'error', 3600);
          return;
        }
        d.title = '';
        d.notes = '';
        d.due = '';
        d.priority = 0;
        // 保留负责人方便连续派同一同事的多件事
        ui.teamTab = 'byMe';
        ui.teamFocusKey = 'dp-title';
        if (r.toast) showToast(r.toast, 'success', 2200);
        await refreshWidgetState();
      };

      const titleInp = h('input', {
        class: 'tm-inp tm-grow', 'data-tkey': 'dp-title', value: d.title, maxlength: 200,
        placeholder: '要派发什么任务？（回车直接派发）', autocomplete: 'off',
        oninput: (e) => { d.title = e.target.value; },
        onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); submitDispatch(); } },
      });
      const notesInp = h('input', {
        class: 'tm-inp', 'data-tkey': 'dp-notes', value: d.notes || '', maxlength: 500,
        placeholder: '补充说明 / 要求（可选）', autocomplete: 'off',
        oninput: (e) => { d.notes = e.target.value; },
      });
      const composer = h('div', { class: 'tm-composer', id: 'tmComposer' },
        h('div', { class: 'tm-row-line' }, assigneeInp, dueInp, priSel),
        h('div', { class: 'tm-row-line' },
          titleInp,
          h('button', { class: 'btn btn-primary tm-send-btn', id: 'tmBtnDispatch', type: 'button', onclick: submitDispatch }, '派发'),
        ),
        notesInp,
      );
      wrap.append(dl, composer);
    }

    // 子页签：派给我 / 我派出 / 全部 / 成员
    const tabDefs = [
      ['toMe', `派给我${openToMe ? ' ' + openToMe : ''}`],
      ['byMe', `我派出${openByMe ? ' ' + openByMe : ''}`],
      ['all', '全部'],
      ['members', '成员'],
    ];
    const curTab = tabDefs.some(([k]) => k === ui.teamTab) ? ui.teamTab : 'toMe';
    ui.teamTab = curTab;
    wrap.append(
      h('div', { class: 'tm-subtabs', id: 'tmSubtabs' },
        tabDefs.map(([key, label]) =>
          h('button', {
            class: `tm-subtab${curTab === key ? ' active' : ''}`,
            dataset: { ttab: key },
            onclick: () => { ui.teamTab = key; ui.teamMemberFilter = ''; render(); },
          }, label),
        ),
      ),
    );

    if (!t.enabled || !myName) {
      // 未开启时也展示本机已有的团队派发缓存，方便回看
    }
    if (curTab === 'members') {
      const stats = {};
      for (const name of (t.members || [])) stats[name] = { open: 0, done: 0 };
      for (const d of dispatches) {
        for (const nm of [d.assignee, d.from]) {
          if (nm) {
            if (!stats[nm]) stats[nm] = { open: 0, done: 0 };
          }
        }
        if (d.assignee && stats[d.assignee]) {
          if (d.status === 'done') stats[d.assignee].done++;
          else stats[d.assignee].open++;
        }
      }
      const box = h('div', { class: 'tm-members' });
      for (const [nm, st] of Object.entries(stats)) {
        box.append(
          h('div', { class: 'tm-member-card', dataset: { member: nm } },
            h('div', { class: 'tm-member-name' }, nm, nm === myName ? h('span', { class: 'tm-me-tag' }, '我') : null),
            h('div', { class: 'tm-member-stat' }, `手头待办 ${st.open} · 已完成 ${st.done}`),
            h('div', { class: 'tm-member-acts' },
              h('button', { class: 'btn btn-ghost tm-mini-btn', onclick: () => { ui.teamTab = 'all'; ui.teamMemberFilter = nm; render(); } }, '查看任务'),
              nm !== myName && t.enabled
                ? h('button', { class: 'btn btn-ghost tm-mini-btn', onclick: () => { ui.teamDraft.assignee = nm; ui.teamFocusKey = 'dp-title'; render(); showToast(`已填入负责人「${nm}」，在上方输入任务即可派发`, 'info', 2600); } }, '派给他')
                : null,
            ),
          ),
        );
      }
      if (!Object.keys(stats).length) box.append(h('div', { class: 'tm-empty' }, '还没有团队成员记录。同步一次或派发第一条任务后，出现过的同事会自动汇总到这里。'));
      wrap.append(box);
    } else {
      if (ui.teamMemberFilter) {
        const bar = h('div', { class: 'tm-filter-bar' },
          h('span', {}, `只看涉及「${ui.teamMemberFilter}」的任务`),
          h('button', { class: 'tm-link-btn', onclick: () => { ui.teamMemberFilter = ''; render(); } }, '清除筛选'),
        );
        wrap.append(bar);
      }
      let list = dispatches;
      if (curTab === 'toMe' && myName) list = list.filter((d) => d.assignee === myName);
      else if (curTab === 'byMe' && myName) list = list.filter((d) => d.from === myName);
      if (ui.teamMemberFilter) {
        const mf = ui.teamMemberFilter;
        list = list.filter((d) => d.assignee === mf || d.from === mf);
      }
      list = list.slice().sort(tmSort);
      if (!list.length) {
        const msg = !t.enabled
          ? '开启团队协作后，同事派给你的任务和你的回执会出现在这里。'
          : curTab === 'toMe'
            ? '暂时没有派给你的任务。同事派发时会自动出现在这里并弹系统通知。'
            : curTab === 'byMe'
              ? '你还没有派发过任务。在上面选好负责人、写下任务点「派发」试试。'
              : '团队里还没有派发记录。';
        wrap.append(h('div', { class: 'tm-empty' }, msg));
      } else {
        for (const item of list) wrap.append(renderTeamCard(item, myName, todayS));
      }
    }

    els.list.append(wrap);
    if (ui.resetScroll) {
      els.list.scrollTop = 0;
      ui.resetScroll = false;
    } else {
      els.list.scrollTop = prevScroll;
    }
    if (activeKey) {
      const target = els.list.querySelector(`[data-tkey="${activeKey}"]`);
      if (target) {
        try {
          target.focus({ preventScroll: true });
          if (selStart !== null && typeof target.setSelectionRange === 'function') target.setSelectionRange(selStart, selEnd);
        } catch {
          /* ignore */
        }
      }
    }
    void now;
  }

  function renderTeamCard(item, myName, todayS) {
    const done = item.status === 'done';
    const isPublisher = !!myName && item.from === myName;
    const canToggle = !!myName && (item.assignee === myName || item.from === myName);
    const card = h('div', {
      class: `tm-card${done ? ' done' : ''}`,
      dataset: { dispatchId: item.id },
    });

    if (ui.teamEditId === item.id && ui.teamEditDraft) {
      const ed = ui.teamEditDraft;
      const tInp = h('input', { class: 'tm-inp', 'data-tkey': `edit-title-${item.id}`, value: ed.title || '', oninput: (e) => { ed.title = e.target.value; } });
      const aInp = h('input', { class: 'tm-inp', 'data-tkey': `edit-assignee-${item.id}`, value: ed.assignee || '', oninput: (e) => { ed.assignee = e.target.value; } });
      const dInp = h('input', { class: 'tm-inp tm-due', type: 'date', 'data-tkey': `edit-due-${item.id}`, value: ed.due || '', onchange: (e) => { ed.due = e.target.value; } });
      const pSel = h('select', { class: 'tm-inp tm-pri', onchange: (e) => { ed.priority = Number(e.target.value) || 0; } },
        h('option', { value: '0' }, '普通'), h('option', { value: '1' }, '低优先'), h('option', { value: '2' }, '中优先'), h('option', { value: '3' }, '高优先'));
      pSel.value = String(ed.priority || 0);
      const nInp = h('input', { class: 'tm-inp', 'data-tkey': `edit-notes-${item.id}`, value: ed.notes || '', placeholder: '备注（可选）', oninput: (e) => { ed.notes = e.target.value; } });
      card.append(
        h('div', { class: 'tm-edit-form' },
          h('div', { class: 'tm-field-label' }, '任务内容'), tInp,
          h('div', { class: 'tm-row-line' }, aInp, dInp, pSel),
          nInp,
          h('div', { class: 'tm-edit-acts' },
            h('button', { class: 'btn btn-ghost tm-mini-btn', onclick: () => { ui.teamEditId = ''; ui.teamEditDraft = null; render(); } }, '取消'),
            h('button', {
              class: 'btn btn-primary tm-mini-btn',
              onclick: async () => {
                const r = await api.team.updateDispatch(item.id, { title: ed.title, assignee: ed.assignee, due: ed.due || null, priority: ed.priority, notes: ed.notes });
                if (!r.ok) { showToast(r.error || '保存失败', 'error', 3200); return; }
                ui.teamEditId = '';
                ui.teamEditDraft = null;
                showToast('派发已更新', 'success', 1800);
                await refreshWidgetState();
              },
            }, '保存修改'),
          ),
        ),
      );
      return card;
    }

    const top = h('div', { class: 'tm-card-top' });
    if (canToggle) {
      const chk = h('button', {
        class: `tm-check${done ? ' done' : ''}`,
        title: done ? '重新打开' : '标记完成并回执给发布人',
        'aria-label': done ? `重新打开：${item.title}` : `完成团队任务：${item.title}`,
        onclick: async () => {
          const r = await api.team.completeDispatch(item.id, !done);
          if (!r.ok) { showToast(r.error || '操作失败', 'error', 3000); return; }
          showToast(done ? '已重新打开' : `已完成，回执会同步给 ${item.from || '发布人'}`, 'success', 2200);
          await refreshWidgetState();
        },
      }, svg('check', 11, 3));
      top.append(chk);
    }
    top.append(h('div', { class: `tm-card-title${done ? ' done' : ''}` }, item.title));
    if (!canToggle) {
      top.append(h('span', { class: `tm-state-pill ${done ? 'done' : 'open'}` }, done ? '已完成' : '待处理'));
    }
    card.append(top);

    const metaBits = [];
    if (isPublisher) metaBits.push(`派给 ${item.assignee || '（未填）'}`);
    else metaBits.push(`来自 ${item.from || '团队'}`);
    if (item.due) {
      const overdue = !done && item.due < todayS;
      metaBits.push(overdue ? `已逾期 ${item.due.slice(5).replace('-', '/')}` : `截止 ${item.due.slice(5).replace('-', '/')}`);
    }
    if (Number(item.priority) >= 2) metaBits.push(Number(item.priority) >= 3 ? '高优先级' : '中优先级');
    if (done && item.doneAt) metaBits.push(`回执于 ${fmtTime(item.doneAt)}`);
    const metaLine = h('div', { class: 'tm-card-meta' });
    metaBits.forEach((txt, idx) => {
      const overdueNow = txt.indexOf('已逾期') === 0;
      const priNow = txt.indexOf('优先级') >= 0;
      metaLine.append(h('span', { class: overdueNow ? 'tm-overdue' : priNow ? 'tm-pri-tag' : '' }, txt));
      if (idx < metaBits.length - 1) metaLine.append(h('span', { class: 'tm-sep' }, '·'));
    });
    card.append(metaLine);
    if (item.notes) card.append(h('div', { class: 'tm-card-notes' }, item.notes));

    const acts = h('div', { class: 'tm-card-acts' });
    if (isPublisher && done) {
      acts.append(h('span', { class: 'tm-receipt-ok' }, `✓ ${item.assignee} 已回执完成`));
    }
    if (isPublisher) {
      acts.append(
        h('button', {
          class: 'tm-link-btn',
          onclick: () => {
            ui.teamEditId = item.id;
            ui.teamEditDraft = { title: item.title, assignee: item.assignee || '', due: item.due || '', priority: Number(item.priority) || 0, notes: item.notes || '' };
            render();
          },
        }, '编辑'),
        h('button', {
          class: 'tm-link-btn danger',
          onclick: async () => {
            if (!window.confirm(`撤回派发给 ${item.assignee} 的任务「${item.title}」？`)) return;
            const r = await api.team.deleteDispatch(item.id);
            if (!r.ok) { showToast(r.error || '撤回失败', 'error', 3000); return; }
            await refreshWidgetState();
          },
        }, '撤回'),
      );
    }
    if (acts.childNodes.length) card.append(acts);
    return card;
  }

  function renderModeSeg() {
    let visible = 0;
    for (const b of els.modeSeg.querySelectorAll('.mode-btn')) {
      const mode = b.dataset.mode;
      const allowed = viewAllowed(mode);
      b.hidden = !allowed;
      const active = allowed && mode === ui.view;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
      if (allowed) visible++;
      if (mode === 'team') {
        const t = (state && state.team) || {};
        const myName = t.myName || '';
        const badge = $('teamBadge');
        const openToMe = myName ? (t.dispatches || []).filter((d) => !d.deleted && d.status === 'open' && d.assignee === myName).length : 0;
        if (badge) {
          badge.hidden = openToMe === 0;
          badge.textContent = openToMe > 99 ? '99+' : String(openToMe);
        }
        b.title = openToMe ? `团队协作：有 ${openToMe} 条派给我的任务待完成` : '团队协作：互相派发任务、回执进度';
      }
    }
    // 可选模块开得多时，把切换条换到标题栏第二行，避免挤在一起
    document.body.classList.toggle('many-modes', visible > 3);
  }

  function renderTasksView(todayS, now) {
    els.notesBar.hidden = true;
    els.aiBar.hidden = true;
    els.noteEditor.hidden = true;
    els.list.hidden = false;
    renderTabs(todayS);
    renderProgress(todayS);
    if (modOn('projects')) renderProjectBar(els.projectBar);
    if (modOn('tags')) renderTagBar(els.tagBar);

    const prevScroll = els.list.scrollTop;
    const tab = state.config.widget.tab;
    const pid = activeProjectId();
    if (pid !== ui.projectId) ui.projectId = pid;
    let tasks = state.tasks;
    if (pid) tasks = tasks.filter((t) => t.source === 'local' && t.projectId === pid);
    if (modOn('tags') && ui.tagFilter && !allTags().includes(ui.tagFilter)) ui.tagFilter = '';
    if (modOn('tags') && ui.tagFilter) tasks = tasks.filter((t) => (t.tags || []).includes(ui.tagFilter));
    if (tab === 'today') tasks = tasks.filter((t) => t.due && t.due <= todayS);
    else if (tab === 'important') tasks = tasks.filter((t) => t.priority >= 2);

    for (const id of [...ui.pending]) {
      if (!state.tasks.some((t) => t.id === id)) ui.pending.delete(id);
    }
    if (ui.editingId && !state.tasks.some((t) => t.id === ui.editingId && t.source === 'local')) {
      ui.editingId = null;
      ui.editDraft = null;
    }

    els.list.textContent = '';
    if (!tasks.length) {
      els.list.append(renderEmpty(tab));
    } else {
      const frag = document.createDocumentFragment();
      for (const g of buildGroups(tasks, todayS, now)) {
        const gt = h('div', { class: `group-title${g.key === 'overdue' ? ' overdue' : ''}` });
        if (g.key === 'overdue') gt.append(h('span', { class: 'g-dot' }));
        gt.append(h('span', {}, g.title), h('span', { class: 'g-count' }, String(g.tasks.length)));
        frag.append(gt);
        for (const t of g.tasks) frag.append(renderTask(t, todayS, now));
      }
      els.list.append(frag);
    }
    if (tab !== 'important') {
      const doneSec = renderDoneSection();
      if (doneSec) els.list.append(doneSec);
    }

    els.list.scrollTop = ui.resetScroll ? 0 : prevScroll;
    ui.resetScroll = false;

    renderFootnote();

    if (ui.editingId) {
      const inp = els.list.querySelector('.editor input[type="text"]');
      if (inp && document.activeElement !== inp) {
        inp.focus();
        try {
          inp.setSelectionRange(inp.value.length, inp.value.length);
        } catch {
          /* ignore */
        }
      }
    }
  }

  // ---------------------------------------------------------------------
  // Notes view
  // ---------------------------------------------------------------------
  const NOTE_ART = `
    <svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <rect x="22" y="14" width="52" height="66" rx="12" fill="var(--accent-soft)" transform="rotate(7 48 47)"/>
      <rect x="20" y="16" width="54" height="66" rx="13" fill="var(--card-solid)" stroke="var(--line-strong)" stroke-width="2"/>
      <rect x="32" y="32" width="30" height="5" rx="2.5" fill="var(--ink-3)" opacity=".42"/>
      <rect x="32" y="44" width="26" height="5" rx="2.5" fill="var(--ink-3)" opacity=".26"/>
      <rect x="32" y="56" width="18" height="5" rx="2.5" fill="var(--ink-3)" opacity=".18"/>
      <path d="M64 58l12-12 5 5-12 12-6 1 1-6Z" fill="var(--accent)"/>
    </svg>`;

  function fmtNoteTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (sameDay) {
      const mins = Math.floor((Date.now() - ts) / 60000);
      if (mins <= 0) return '刚刚';
      return `今天 ${fmtTime(ts)}`;
    }
    const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (d.getFullYear() === yest.getFullYear() && d.getMonth() === yest.getMonth() && d.getDate() === yest.getDate()) return '昨天';
    if (d.getFullYear() === now.getFullYear()) return `${d.getMonth() + 1}月${d.getDate()}日`;
    return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
  }

  function renderNotesView(todayS, now) {
    els.footnote.textContent = '';
    els.nePolish.hidden = !modOn('ai');
    const notes = state.notes || [];
    els.notesHint.textContent = notes.length ? `共 ${notes.length} 篇` : '';
    els.notesBar.hidden = false;
    els.aiBar.hidden = true;

    if (ui.noteId) {
      const n = notes.find((x) => x.id === ui.noteId);
      if (!n) {
        // 笔记在别处被删除（同步合并）或已不存在：退出编辑
        if (ui.noteTimer) {
          clearTimeout(ui.noteTimer);
          ui.noteTimer = null;
        }
        ui.noteId = null;
        ui.noteDraft = null;
        document.body.classList.remove('editing-note');
        els.noteEditor.hidden = true;
        render();
        return;
      }
      els.noteEditor.hidden = false;
      els.list.hidden = true;
      // 只同步「置顶 / 删除」按钮的状态，绝不动输入框里正在输入的内容
      els.nePin.classList.toggle('on', !!n.pinned);
      els.nePin.title = n.pinned ? '取消置顶' : '置顶这篇笔记';
      els.nePolish.disabled = !!ui.noteBusy;
      els.nePolish.textContent = ui.noteBusy ? 'AI 整理中…' : 'AI 整理';
      els.neStatus.textContent = ui.noteStatus || '';
      els.neStatus.className = `ne-status${ui.noteStatusErr ? ' err' : ''}`;
      return;
    }

    els.noteEditor.hidden = true;
    els.list.hidden = false;
    const prevScroll = els.list.scrollTop;
    els.list.textContent = '';
    if (!notes.length) {
      els.list.append(renderNotesEmpty());
    } else {
      const frag = document.createDocumentFragment();
      for (const n of notes) frag.append(renderNoteCard(n));
      els.list.append(frag);
    }
    els.list.scrollTop = ui.resetScroll ? 0 : prevScroll;
    ui.resetScroll = false;
  }

  function renderNotesEmpty() {
    const wrap = h('div', { class: 'empty' });
    const art = h('div', { class: 'empty-art' });
    art.innerHTML = NOTE_ART;
    wrap.append(
      art,
      h('div', { class: 'empty-title' }, '随手记点东西'),
      h('div', { class: 'empty-sub' }, '会议纪要、临时信息、想法灵感都可以丢在这里。自动保存在本机，开启同步后跟随待办一起合并到其它设备。'),
      h(
        'div',
        { class: 'empty-actions' },
        h('button', { class: 'btn btn-primary', onclick: startNewNote }, '写第一条笔记'),
      ),
    );
    return wrap;
  }

  function renderNoteCard(n) {
    const title = n.title || deriveTitle(n.body);
    const preview = (n.body || '').trim();
    const pinBtn = h('button', {
      class: `mini-btn${n.pinned ? ' on' : ''}`,
      title: n.pinned ? '取消置顶' : '置顶',
      'aria-label': n.pinned ? '取消置顶' : '置顶笔记',
      onclick: (e) => {
        e.stopPropagation();
        toggleNotePin(n);
      },
    });
    pinBtn.innerHTML = svg('pin', 13, 2);
    const delBtn = h('button', {
      class: 'mini-btn danger',
      title: '删除笔记',
      'aria-label': '删除笔记',
      onclick: (e) => {
        e.stopPropagation();
        deleteNote(n);
      },
    });
    delBtn.innerHTML = svg('trash', 13, 2);

    const meta = h('div', { class: 'note-meta' });
    if (n.pinned) meta.append(h('span', { class: 'note-pinned-tag' }, '置顶'));
    meta.append(h('span', {}, fmtNoteTime(n.updatedAt)));

    return h(
      'div',
      { class: `note${n.pinned ? ' pinned' : ''}`, dataset: { id: n.id }, onclick: () => openNote(n.id) },
      h('div', { class: 'note-top' }, h('div', { class: 'note-title', title }, title), h('div', { class: 'note-actions' }, pinBtn, delBtn)),
      h('div', { class: `note-preview${preview ? '' : ' blank'}` }, preview || '（空白笔记，点开继续写）'),
      meta,
    );
  }

  /** 没填标题时，用正文第一行当标题（与主进程 deriveNoteTitle 的规则一致） */
  function deriveTitle(body) {
    const line = String(body || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean) || '';
    return line.replace(/^#+\s*/, '').slice(0, 40) || '未命名笔记';
  }

  // ---------------------------------------------------------------------
  // AI view
  // ---------------------------------------------------------------------
  const AI_ART = `
    <svg viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <rect x="18" y="22" width="60" height="46" rx="15" fill="var(--accent-soft)"/>
      <rect x="22" y="26" width="52" height="42" rx="13" fill="var(--card-solid)" stroke="var(--line-strong)" stroke-width="2"/>
      <path d="M36 47h10M36 54h16" stroke="var(--ink-3)" stroke-width="4" stroke-linecap="round" opacity=".45"/>
      <path d="M62 16l2.6 6.9L71.5 25.5l-6.9 2.6L62 35l-2.6-6.9L52.5 25.5l6.9-2.6L62 16Z" fill="var(--accent)"/>
      <path d="M76 40l1.5 4L81.5 45.5l-4 1.5L76 51l-1.5-4L70.5 45.5l4-1.5L76 40Z" fill="var(--accent)" opacity=".7"/>
    </svg>`;

  function aiReady() {
    return !!(state && state.ai && state.ai.ready);
  }

  function renderAiView() {
    els.footnote.textContent = '';
    els.notesBar.hidden = true;
    els.aiBar.hidden = false;
    els.noteEditor.hidden = true;
    els.list.hidden = false;
    const ai = (state && state.ai) || {};
    els.aiHint.textContent = ai.ready ? `· ${ai.model || '已配置'}` : '· 尚未配置';
    els.aiHint.className = `notes-hint${ai.ready ? '' : ' ai-warn'}`;

    const prevScroll = els.list.scrollTop;
    els.list.textContent = '';
    const wrap = h('div', { class: 'ai-wrap' });

    const chips = h('div', { class: 'ai-chips' });
    const chip = (label, title, onclick) => h('button', { class: 'ai-chip', title, onclick }, label);
    if (ai.ready) {
      chips.append(
        chip('今日简报', '根据当前待办与笔记生成今日工作简报', () => runAi('brief')),
        chip('本周小结', '总结本周完成情况与下周重点', () => runAi('weekly')),
        chip('拆解任务', '把最紧急的一条待办拆成可执行步骤', () => runAi('breakdown')),
        chip('录音纪要', '上传会议录音：转写 → 纪要 → 拆解行动项并标好负责人', () => openMeeting()),
      );
      if (ui.aiMessages.length || ui.meeting) {
        chips.append(
          chip('清空', '清空当前对话记录', () => {
            if (ui.aiBusy || (ui.meeting && ui.meeting.stage === 'busy')) return;
            ui.aiMessages = [];
            ui.meeting = null;
            render();
          }),
        );
      }
    }
    wrap.append(chips);

    if (ui.meeting) {
      wrap.append(renderMeetingPanel());
    } else if (!ai.ready) {
      wrap.append(renderAiSetup());
    } else if (!ui.aiMessages.length) {
      wrap.append(
        h(
          'div',
          { class: 'ai-intro' },
          '点上面的快捷指令，或者直接问：',
          h('br'),
          h('span', { class: 'ai-intro-ex' }, '「今天先做什么？」「帮我把这周的工作排出优先级」'),
        ),
      );
    }

    for (const m of ui.aiMessages) wrap.append(renderAiMessage(m));
    const meetBusyText = ui.meeting && ui.meeting.stage === 'busy' ? ui.meeting.busyText : '';
    if (ui.aiBusy || meetBusyText) {
      wrap.append(
        h(
          'div',
          { class: 'ai-msg assistant' },
          h('div', { class: 'ai-bubble' }, h('span', { class: 'ai-typing' }, h('i'), h('i'), h('i')), h('span', { class: 'ai-thinking' }, meetBusyText || 'AI 正在思考…')),
        ),
      );
    }
    els.list.append(wrap);
    els.list.scrollTop = ui.aiStick ? els.list.scrollHeight : prevScroll;
  }

  // ---------------------------------------------------------------------
  // 录音 → 转写 → 纪要 → 任务布置
  // ---------------------------------------------------------------------
  function openMeeting() {
    if (!aiReady()) {
      showToast('尚未配置 AI 助手，请先到设置里填写接口与 API Key', 'info', 2800);
      api.openSettings('ai');
      return;
    }
    ui.meeting = { stage: 'input', filePath: '', fileName: '', text: '', busyText: '' };
    ui.aiStick = true;
    render();
  }

  async function pickAudio() {
    if (!ui.meeting || ui.meeting.stage === 'busy') return;
    try {
      const res = await api.ai.audioPick();
      if (res && res.ok && !res.canceled && ui.meeting) {
        ui.meeting.filePath = res.path;
        ui.meeting.fileName = res.name || String(res.path).split(/[\\/]/).pop();
        render();
      }
    } catch (err) {
      showToast('无法打开文件选择框', 'error', 2400);
    }
  }

  function renderMeetingPanel() {
    const m = ui.meeting;
    const busy = m.stage === 'busy';
    const panel = h('div', { class: 'meet-panel' });
    panel.append(
      h('div', { class: 'meet-title' }, '录音 → 转写 → 纪要 → 布置'),
      h('div', { class: 'meet-sub' }, '选一段会议 / 通话录音（或把文字粘在下面）。AI 会转写成文字、整理纪要与决定，并把行动项拆成待办、标出负责人和截止日期。'),
    );

    const nameSpan = h('span', { class: `meet-file-name${m.fileName ? '' : ' muted'}` }, m.fileName || '支持 mp3 / m4a / wav / ogg / webm / mp4，≤ 24 MB');
    const pickBtn = h('button', { class: 'meet-chip-btn', disabled: busy, onclick: pickAudio }, m.fileName ? '重新选择' : '选择录音文件');
    const fileRow = h('div', { class: 'meet-file-row' }, pickBtn, nameSpan);

    const startBtn = h('button', { class: 'ai-add-btn meet-start', onclick: runMeeting }, '开始转写并分析');
    const cancelBtn = h('button', { class: 'ai-act', onclick: () => { if (busy) return; ui.meeting = null; render(); } }, '取消');
    const ta = h('textarea', {
      class: 'meet-text',
      rows: 3,
      placeholder: '没有录音也可以把会议文字粘贴到这里…',
      disabled: busy,
      oninput: (e) => {
        if (ui.meeting) ui.meeting.text = e.target.value;
        refreshStart();
      },
    });
    ta.value = m.text || '';
    const refreshStart = () => {
      startBtn.disabled = busy || !(m.filePath || String((ui.meeting && ui.meeting.text) || '').trim());
      pickBtn.disabled = busy;
      cancelBtn.disabled = busy;
    };
    refreshStart();
    panel.append(fileRow, ta, h('div', { class: 'meet-actions' }, startBtn, cancelBtn));
    return panel;
  }

  async function runMeeting() {
    if (!ui.meeting || ui.meeting.stage === 'busy') return;
    const m = ui.meeting;
    const typed = String(m.text || '').trim();
    if (!m.filePath && !typed) {
      showToast('先选择一段录音，或把会议文字粘贴进来', 'info', 2200);
      return;
    }
    ui.aiStick = true;
    let transcript = typed;
    try {
      if (m.filePath) {
        m.stage = 'busy';
        m.busyText = '正在转写录音…（取决于录音时长，可能需要几十秒）';
        render();
        const tr = await api.ai.transcribe({ path: m.filePath });
        if (!tr || !tr.ok) throw new Error((tr && tr.error) || '录音转写失败');
        transcript = String(tr.text || '').trim();
      }
      m.stage = 'busy';
      m.busyText = '正在整理纪要，并拆解行动项和负责人…';
      render();
      const mr = await api.ai.meeting({ transcript });
      if (!mr || !mr.ok) throw new Error((mr && mr.error) || '会议分析失败');
      const meeting = mr.meeting || {};
      ui.aiMessages.push({ role: 'user', content: m.filePath ? `🎙 会议录音「${m.fileName}」` : '📝 会议文字记录' });
      ui.aiMessages.push({
        role: 'assistant',
        kind: 'meeting',
        meeting,
        transcript: mr.transcript || transcript,
        items: (meeting.actions || []).map((a) => ({ ...a, checked: true })),
        adding: false,
        added: 0,
      });
      ui.meeting = null;
      render();
    } catch (err) {
      if (ui.meeting) {
        ui.meeting.stage = 'input';
        ui.meeting.busyText = '';
        if (!ui.meeting.text && transcript && !ui.meeting.filePath) ui.meeting.text = transcript;
      }
      showToast((err && err.message) || '处理失败', 'error', 4200);
      render();
    }
  }

  function meetingDispatchText(mt) {
    const lines = [`【会议派发】${mt.title || '会议纪要'}`];
    if (mt.summary) lines.push(mt.summary);
    if (mt.decisions && mt.decisions.length) {
      lines.push('');
      for (const d of mt.decisions) lines.push(`· 决定：${d}`);
    }
    const acts = mt.actions || [];
    if (acts.length) {
      lines.push('');
      acts.forEach((a, i) => {
        const who = a.assignee ? `${a.assignee}：` : '';
        const bits = [];
        if (a.due) bits.push(`截止 ${a.due}`);
        if (a.priority >= 2) bits.push(a.priority >= 3 ? '高优先级' : '中优先级');
        lines.push(`${i + 1}. ${who}${a.title}${bits.length ? `（${bits.join('，')}）` : ''}`);
      });
    }
    return lines.join('\n');
  }

  function renderMeetingMessage(m) {
    const mt = m.meeting || {};
    const bubble = h('div', { class: 'ai-bubble ai-meeting' });
    bubble.append(h('div', { class: 'meet-res-title' }, mt.title || '会议纪要'));
    if (mt.summary) bubble.append(h('p', { class: 'ai-p' }, mt.summary));
    if (mt.decisions && mt.decisions.length) {
      bubble.append(h('div', { class: 'ai-h' }, '决定 / 结论'));
      const ul = h('ul', { class: 'ai-list' });
      for (const d of mt.decisions) ul.append(h('li', {}, d));
      bubble.append(ul);
    }
    if (m.items && m.items.length) {
      bubble.append(h('div', { class: 'ai-h' }, `行动项 ${m.items.length} 条（勾选后加入待办，自动带负责人）`));
      const steps = h('div', { class: 'ai-steps' });
      const addBtn = h('button', { class: 'ai-add-btn' }, '加入待办');
      const copyBtn = h('button', { class: 'ai-act', onclick: async () => { await api.copyText(meetingDispatchText(mt)); showToast('已复制派发清单，可直接发给同事', 'success', 2400); } }, '复制派发清单');
      const refresh = () => {
        if (m.added) {
          addBtn.disabled = true;
          addBtn.textContent = `已加入 ${m.added} 条待办`;
        } else if (m.adding) {
          addBtn.disabled = true;
          addBtn.textContent = '正在加入…';
        } else {
          addBtn.disabled = false;
          addBtn.textContent = `加入待办（${m.items.filter((x) => x.checked).length}）`;
        }
      };
      addBtn.addEventListener('click', async () => {
        if (m.adding || m.added) return;
        const picked = m.items.filter((x) => x.checked && x.title);
        if (!picked.length) {
          showToast('先勾选要加入待办的行动项', 'info', 1800);
          return;
        }
        m.adding = true;
        refresh();
        let n = 0;
        for (const it of picked) {
          const res = await api.taskAdd({ title: it.title, due: it.due || null, priority: it.priority || 0, assignee: it.assignee || '' });
          if (res && res.ok) n++;
        }
        m.adding = false;
        m.added = n;
        refresh();
        if (n) showToast(`已把 ${n} 条行动项加入待办（带负责人和截止日期）`, 'success', 2600);
      });
      m.items.forEach((it) => {
        const cb = h('input', {
          type: 'checkbox',
          onchange: (e) => {
            it.checked = e.target.checked;
            row.classList.toggle('off', !it.checked);
            refresh();
          },
        });
        cb.checked = !!it.checked;
        const parts = [cb, h('span', { class: 'ai-step-title' }, it.title)];
        if (it.assignee) parts.push(h('span', { class: 'ai-step-who' }, `@${it.assignee}`));
        if (it.due) parts.push(h('span', { class: 'ai-step-meta' }, it.due.slice(5)));
        if (it.priority >= 2) parts.push(h('span', { class: 'ai-step-meta' }, it.priority >= 3 ? '高' : '中'));
        const row = h('label', { class: `ai-step${it.checked ? '' : ' off'}` }, ...parts);
        steps.append(row);
      });
      refresh();
      const dispatchBtn = h(
        'button',
        {
          class: 'ai-act ai-act-strong',
          onclick: async () => {
            const picked = m.items.filter((x) => x.checked && x.title && x.assignee);
            if (!picked.length) {
              showToast('这些行动项还没有负责人（@某人），先确认负责人再派发', 'info', 2600);
              return;
            }
            const info = (state && state.team) || {};
            if (!info.enabled || !info.myName) {
              showToast('请先在「设置 → 团队协作」开启团队协作并填写我的名字', 'info', 3000);
              api.openSettings('team');
              return;
            }
            let n = 0;
            for (const it of picked) {
              const r = await api.team.addDispatch({ title: it.title, assignee: it.assignee, due: it.due || null, priority: it.priority || 0 });
              if (r && r.ok) n++;
            }
            if (n) showToast(`已向团队派发 ${n} 条（${[...new Set(picked.map((x) => x.assignee))].join('、')}）`, 'success', 3000);
            else showToast('派发失败，请稍后重试', 'error', 2600);
          },
        },
        '派发到团队',
      );
      bubble.append(steps, h('div', { class: 'meet-btn-row' }, addBtn, dispatchBtn, copyBtn));
    } else if (mt.summary || (mt.decisions && mt.decisions.length)) {
      bubble.append(
        h('div', { class: 'meet-btn-row' }, h('button', { class: 'ai-act', onclick: () => saveAiAsNote({ content: meetingDispatchText(mt) }) }, '存为笔记')),
      );
    }
    if (m.transcript) {
      const det = h('details', { class: 'ai-transcript' });
      det.append(h('summary', {}, `查看转写稿（${String(m.transcript).length} 字）`), h('pre', {}, m.transcript));
      bubble.append(det);
    }
    return h('div', { class: 'ai-msg assistant' }, bubble);
  }

  function renderAiSetup() {
    const wrap = h('div', { class: 'empty ai-empty' });
    const art = h('div', { class: 'empty-art' });
    art.innerHTML = AI_ART;
    wrap.append(
      art,
      h('div', { class: 'empty-title' }, '让 AI 当你的工作搭档'),
      h('div', { class: 'empty-sub' }, '接入你自己的大模型（本机 Magpie 一键接入，也支持 OpenAI、DeepSeek、通义千问、Kimi、Ollama 等），浮光就能帮你排优先级、拆解任务、整理笔记与会议录音。'),
      h('div', { class: 'empty-actions' }, h('button', { class: 'btn btn-primary', onclick: () => api.openSettings('ai') }, '去配置 AI 助手')),
    );
    return wrap;
  }

  /** 极简 Markdown 渲染：段落、标题、无序/有序列表、任务清单、**加粗**、`代码` */
  function renderRich(text) {
    const frag = document.createDocumentFragment();
    const lines = String(text == null ? '' : text).replace(/\r\n/g, '\n').split('\n');
    let listEl = null;
    const inline = (parent, str) => {
      const parts = String(str || '').split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g);
      for (const p of parts) {
        if (!p) continue;
        if (p.startsWith('**') && p.endsWith('**') && p.length > 4) parent.append(h('strong', {}, p.slice(2, -2)));
        else if (p.startsWith('`') && p.endsWith('`') && p.length > 2) parent.append(h('code', {}, p.slice(1, -1)));
        else if (p.startsWith('[')) {
          const m = p.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
          if (m) parent.append(h('span', { class: 'ai-link' }, m[1]));
          else parent.append(document.createTextNode(p));
        } else parent.append(document.createTextNode(p));
      }
    };
    for (const raw of lines) {
      const line = raw.replace(/\s+$/, '');
      if (!line.trim()) {
        listEl = null;
        continue;
      }
      const taskM = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/);
      const ulM = line.match(/^\s*[-*•]\s+(.*)$/);
      const olM = line.match(/^\s*(\d+)[.、)]\s+(.*)$/);
      const hm = line.match(/^\s*(#{1,4})\s+(.*)$/);
      if (taskM || ulM || olM) {
        const tag = olM && !taskM && !ulM ? 'ol' : 'ul';
        if (!listEl || listEl.tagName.toLowerCase() !== tag) {
          listEl = h(tag, { class: 'ai-list' });
          frag.append(listEl);
        }
        const li = h('li', {});
        if (taskM) {
          li.className = 'ai-task';
          li.append(h('span', { class: `ai-box${taskM[1].trim() ? ' done' : ''}` }, taskM[1].trim() ? '✓' : ''), h('span', {}, ''));
          inline(li.lastChild, taskM[2]);
        } else {
          inline(li, olM && !ulM ? olM[2] : ulM[1]);
        }
        listEl.append(li);
      } else if (hm) {
        listEl = null;
        const hh = h('div', { class: 'ai-h' }, '');
        inline(hh, hm[2]);
        frag.append(hh);
      } else {
        listEl = null;
        const p = h('p', { class: 'ai-p' }, '');
        inline(p, line);
        frag.append(p);
      }
    }
    return frag;
  }

  function renderAiMessage(m) {
    if (m.role === 'user') {
      return h('div', { class: 'ai-msg user' }, h('div', { class: 'ai-bubble' }, m.content));
    }
    if (m.error) {
      return h(
        'div',
        { class: 'ai-msg assistant err' },
        h('div', { class: 'ai-bubble' }, m.content),
        h(
          'div',
          { class: 'ai-actions' },
          h('button', { class: 'ai-act', onclick: () => api.openSettings('ai') }, '检查 AI 设置'),
        ),
      );
    }
    if (m.kind === 'breakdown') return renderBreakdownMessage(m);
    if (m.kind === 'meeting') return renderMeetingMessage(m);
    const bubble = h('div', { class: 'ai-bubble' });
    bubble.append(renderRich(m.content));
    return h(
      'div',
      { class: 'ai-msg assistant' },
      bubble,
      h(
        'div',
        { class: 'ai-actions' },
        h(
          'button',
          {
            class: 'ai-act',
            onclick: async () => {
              await api.copyText(m.content);
              showToast('已复制', 'success', 1400);
            },
          },
          '复制',
        ),
        h('button', { class: 'ai-act', onclick: () => saveAiAsNote(m) }, '存为笔记'),
      ),
    );
  }

  function renderBreakdownMessage(m) {
    const bubble = h('div', { class: 'ai-bubble ai-breakdown' });
    bubble.append(h('div', { class: 'ai-breakdown-title' }, `拆解「${(m.task && m.task.title) || '任务'}」`));
    const steps = h('div', { class: 'ai-steps' });
    const updateBtn = () => {
      if (!m.added) btn.textContent = `加入待办（${m.items.filter((x) => x.checked).length}）`;
    };
    m.items.forEach((it) => {
      const cb = h('input', {
        type: 'checkbox',
        onchange: (e) => {
          it.checked = e.target.checked;
          updateBtn();
        },
      });
      cb.checked = !!it.checked;
      const metas = [];
      if (it.due) metas.push(h('span', { class: 'ai-step-meta' }, it.due));
      if (it.priority >= 2) metas.push(h('span', { class: 'ai-step-meta' }, it.priority >= 3 ? '高优先级' : '中优先级'));
      const row = h('label', { class: `ai-step${it.checked ? '' : ' off'}` }, cb, h('span', { class: 'ai-step-title' }, it.title), ...metas);
      steps.append(row);
    });
    const btn = h(
      'button',
      {
        class: 'ai-add-btn',
        onclick: async () => {
          if (m.adding || m.added) return;
          const picked = m.items.filter((x) => x.checked && x.title);
          if (!picked.length) {
            showToast('先勾选要加入待办的步骤', 'info', 1800);
            return;
          }
          m.adding = true;
          btn.disabled = true;
          btn.textContent = '正在加入…';
          let n = 0;
          for (const it of picked) {
            const res = await api.taskAdd({ title: it.title, due: it.due || null, priority: it.priority || 0 });
            if (res && res.ok) n++;
          }
          m.adding = false;
          m.added = n;
          btn.textContent = `已加入 ${n} 条待办`;
          if (n) showToast(`已把 ${n} 个步骤加入待办`, 'success', 2400);
        },
      },
      '加入待办',
    );
    updateBtn();
    if (m.added) {
      btn.disabled = true;
      btn.textContent = `已加入 ${m.added} 条待办`;
    } else if (m.adding) {
      btn.disabled = true;
      btn.textContent = '正在加入…';
    }
    bubble.append(steps, btn);
    return h('div', { class: 'ai-msg assistant' }, bubble);
  }

  async function saveAiAsNote(m) {
    const title = deriveTitle(m.content).slice(0, 40);
    const res = await api.noteAdd({ title, body: m.content });
    if (!res || !res.ok) {
      showToast((res && res.error) || '保存失败', 'error', 2600);
      return;
    }
    showToast('已存为笔记（在「笔记」里查看）', 'success', 2400);
  }

  async function runAi(kind) {
    if (!state || ui.aiBusy) return;
    if (!aiReady()) {
      api.openSettings('ai');
      return;
    }
    ui.aiStick = true;
    if (kind === 'brief' || kind === 'weekly') {
      ui.aiMessages.push({ role: 'user', content: kind === 'weekly' ? '帮我生成本周工作小结' : '帮我生成今日工作简报' });
      ui.aiBusy = true;
      render();
      const res = await api.ai.brief(kind);
      ui.aiBusy = false;
      if (res && res.ok) ui.aiMessages.push({ role: 'assistant', content: res.reply });
      else ui.aiMessages.push({ role: 'assistant', error: true, content: (res && res.error) || 'AI 请求失败' });
      render();
      return;
    }
    if (kind === 'breakdown') {
      ui.aiMessages.push({ role: 'user', content: '帮我拆解最紧急的那条任务' });
      ui.aiBusy = true;
      render();
      const res = await api.ai.breakdown({});
      ui.aiBusy = false;
      if (res && res.ok) {
        ui.aiMessages.push({
          role: 'assistant',
          kind: 'breakdown',
          task: res.task,
          items: (res.items || []).map((it) => ({ ...it, checked: true })),
          adding: false,
          added: 0,
          content: '',
        });
      } else {
        ui.aiMessages.push({ role: 'assistant', error: true, content: (res && res.error) || 'AI 请求失败' });
      }
      render();
    }
  }

  async function sendAi() {
    if (!state || ui.aiBusy) return;
    const text = els.quickAdd.value.trim();
    if (!text) {
      els.quickAdd.focus();
      return;
    }
    if (!aiReady()) {
      els.quickAdd.value = '';
      showToast('尚未配置 AI 助手，请先到设置里填写接口与 API Key', 'info', 3000);
      api.openSettings('ai');
      return;
    }
    els.quickAdd.value = '';
    ui.aiStick = true;
    ui.aiMessages.push({ role: 'user', content: text });
    ui.aiBusy = true;
    render();
    const history = ui.aiMessages
      .filter((m) => !m.error && m.kind !== 'breakdown' && typeof m.content === 'string' && m.content.trim())
      .map((m) => ({ role: m.role, content: m.content }));
    const res = await api.ai.chat({ messages: history });
    ui.aiBusy = false;
    if (res && res.ok) ui.aiMessages.push({ role: 'assistant', content: res.reply });
    else ui.aiMessages.push({ role: 'assistant', error: true, content: (res && res.error) || 'AI 请求失败' });
    render();
  }

  async function polishCurrentNote() {
    if (!state || ui.noteBusy || !ui.noteId) return;
    if (!aiReady()) {
      showToast('尚未配置 AI 助手，请先到设置里填写接口与 API Key', 'info', 3000);
      api.openSettings('ai');
      return;
    }
    await flushNote();
    const noteId = ui.noteId;
    ui.noteBusy = true;
    ui.noteStatus = 'AI 正在整理…';
    ui.noteStatusErr = false;
    render();
    const res = await api.ai.polish({ noteId });
    ui.noteBusy = false;
    if (!res || !res.ok) {
      ui.noteStatus = (res && res.error) || 'AI 整理失败';
      ui.noteStatusErr = true;
      render();
      showToast(ui.noteStatus, 'error', 3600);
      return;
    }
    const add = await api.noteAdd({ title: String(res.title || 'AI 整理').slice(0, 40), body: res.reply });
    if (ui.noteId === noteId) {
      ui.noteStatus = add && add.ok ? '已由 AI 整理并另存为新笔记' : 'AI 整理完成，但另存新笔记失败';
      ui.noteStatusErr = !(add && add.ok);
    }
    render();
    showToast(add && add.ok ? 'AI 已整理并另存为新笔记' : 'AI 整理结果保存失败', add && add.ok ? 'success' : 'error', 2600);
  }

  // ---------------------------------------------------------------------
  // 可选模块视图：专注计时 / 习惯打卡 / 四象限矩阵
  // ---------------------------------------------------------------------
  const FOCUS_CHOICES = [15, 25, 45, 60];

  function fmtClock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
  }

  function addDaysStr(dateStr, n) {
    const d = parseYmd(dateStr);
    d.setDate(d.getDate() + n);
    return ymd(d);
  }

  function renderFocusView() {
    els.notesBar.hidden = true;
    els.aiBar.hidden = true;
    els.noteEditor.hidden = true;
    els.list.hidden = false;
    els.list.textContent = '';
    els.footnote.textContent = '';
    const f = (state && state.focus) || {};
    const wrap = h('div', { class: 'focus-view' });
    if (f.active) {
      const left = Math.max(0, f.endsAt - Date.now());
      const pct = f.durationMin ? Math.max(0, Math.min(1, left / (f.durationMin * 60000))) : 0;
      const end = new Date(f.endsAt);
      const bar = h('i', { id: 'focusBar' });
      bar.style.width = `${Math.round(pct * 100)}%`;
      wrap.append(
        h('div', { class: 'focus-kicker' }, '专注中'),
        h('div', { class: 'focus-clock', id: 'focusClock' }, fmtClock(left)),
        h('div', { class: 'focus-track' }, bar),
        h('div', { class: 'focus-sub' }, `共 ${f.durationMin} 分钟 · 预计 ${pad(end.getHours())}:${pad(end.getMinutes())} 结束`),
        h(
          'div',
          { class: 'focus-actions' },
          h(
            'button',
            {
              class: 'btn btn-ghost',
              onclick: async () => {
                const res = await api.focus.cancel();
                if (res && !res.ok) showToast(res.error || '操作失败', 'error', 2400);
                else if (res && res.toast) showToast(res.toast, 'info', 2000);
              },
            },
            '放弃这一段',
          ),
        ),
      );
    } else {
      const choices = h('div', { class: 'focus-choices' });
      for (const m of FOCUS_CHOICES) {
        choices.append(
          h(
            'button',
            {
              class: 'focus-choice',
              onclick: async () => {
                const res = await api.focus.start(m);
                if (res && !res.ok) showToast(res.error || '无法开始专注', 'error', 2600);
                else if (res && res.toast) showToast(res.toast, 'success', 2200);
              },
            },
            `${m} 分钟`,
          ),
        );
      }
      wrap.append(
        h('div', { class: 'focus-kicker' }, '专注计时'),
        h('div', { class: 'focus-title' }, '选一段时间，专心做眼前这一件事'),
        choices,
        h('div', { class: 'focus-sub' }, '结束时浮光会弹系统通知；这一段里不打扰你'),
      );
    }
    const meta = [h('span', {}, `今天已完成 ${f.countToday || 0} 个专注`)];
    if (f.minutesToday) meta.push(h('span', {}, `共 ${f.minutesToday} 分钟`));
    wrap.append(h('div', { class: 'focus-stats' }, ...meta));
    els.list.append(wrap);
  }

  /** 连续打卡天数：今天已打卡从今天往前数；今天还没打就从昨天往前数（今天还没结束，不断签） */
  function habitStreak(records, today) {
    const set = new Set(records || []);
    let streak = 0;
    let cur = set.has(today) ? today : addDaysStr(today, -1);
    while (set.has(cur) && streak < 400) {
      streak++;
      cur = addDaysStr(cur, -1);
    }
    return streak;
  }

  function renderHabitsView(todayS) {
    els.notesBar.hidden = true;
    els.aiBar.hidden = true;
    els.noteEditor.hidden = true;
    els.list.hidden = false;
    els.list.textContent = '';
    els.footnote.textContent = '';
    const habits = (state && state.habits) || [];
    if (!habits.length) {
      els.list.append(
        h(
          'div',
          { class: 'empty habits-empty' },
          h('div', { class: 'empty-title' }, '还没有习惯'),
          h('div', { class: 'empty-sub' }, '在下面输入框添加一个，比如「喝水」「站起来走走」「下班前复盘 5 分钟」。每天完成后点一下圆圈打卡。'),
        ),
      );
      return;
    }
    const wrap = h('div', { class: 'habits-view' });
    const doneCount = habits.filter((x) => (x.records || []).includes(todayS)).length;
    wrap.append(h('div', { class: 'habits-summary' }, `今天已打卡 ${doneCount} / ${habits.length}`));
    for (const hb of habits) {
      const records = hb.records || [];
      const done = records.includes(todayS);
      const streak = habitStreak(records, todayS);
      const row = h('div', { class: `habit${done ? ' done' : ''}` });
      const checkBtn = h('button', {
        class: 'habit-check',
        title: done ? '取消今天的打卡' : '今天打卡',
        'aria-label': `打卡：${hb.name}`,
        onclick: async () => {
          const res = await api.habits.toggle(hb.id, todayS);
          if (res && !res.ok) showToast(res.error || '操作失败', 'error', 2400);
        },
      });
      checkBtn.innerHTML = svg('check', 11, 3.6);
      row.append(
        checkBtn,
        h(
          'div',
          { class: 'habit-main' },
          h('div', { class: 'habit-name' }, hb.name),
          h('div', { class: 'habit-meta' }, streak > 0 ? `连续 ${streak} 天` : '今天开始，连续第 1 天'),
        ),
      );
      const dots = h('div', { class: 'habit-dots', title: '最近 7 天' });
      for (let i = 6; i >= 0; i--) {
        const ds = addDaysStr(todayS, -i);
        dots.append(h('i', { class: `${records.includes(ds) ? 'on' : ''}${ds === todayS ? ' today' : ''}`, title: ds }));
      }
      row.append(dots);
      const delBtn = h('button', {
        class: 'mini-btn danger habit-del',
        title: '删除习惯',
        onclick: async () => {
          const res = await api.habits.remove(hb.id);
          if (res && !res.ok) showToast(res.error || '删除失败', 'error', 2400);
          else showToast('已删除习惯', 'info', 1600);
        },
      });
      delBtn.innerHTML = svg('x', 11, 2.4);
      row.append(delBtn);
      wrap.append(row);
    }
    wrap.append(h('div', { class: 'habits-tip' }, '习惯只保存在这台电脑上（暂不参与多端同步）'));
    els.list.append(wrap);
  }

  function renderMatrixView(todayS) {
    els.notesBar.hidden = true;
    els.aiBar.hidden = true;
    els.noteEditor.hidden = true;
    els.list.hidden = false;
    els.list.textContent = '';
    els.footnote.textContent = '';
    const tasks = (state && state.tasks) || [];
    const isUrgent = (t) => !!(t.due && t.due <= todayS);
    const isImportant = (t) => (t.priority || 0) >= 2;
    const quads = [
      { key: 'q1', title: '重要且紧急', hint: '马上做', items: [] },
      { key: 'q2', title: '重要不紧急', hint: '安排时间做', items: [] },
      { key: 'q3', title: '紧急不重要', hint: '快速处理', items: [] },
      { key: 'q4', title: '不重要不紧急', hint: '有空再做', items: [] },
    ];
    for (const t of tasks) {
      const i = isImportant(t) ? (isUrgent(t) ? 0 : 1) : isUrgent(t) ? 2 : 3;
      quads[i].items.push(t);
    }
    for (const q of quads) q.items.sort(cmpTask);
    const grid = h('div', { class: 'mx-grid' });
    for (const q of quads) {
      const cell = h('div', { class: `mx-cell mx-${q.key}` });
      cell.append(
        h('div', { class: 'mx-head' }, h('span', { class: 'mx-title' }, q.title), h('span', { class: 'mx-count' }, String(q.items.length))),
        h('div', { class: 'mx-hint' }, q.hint),
      );
      if (!q.items.length) cell.append(h('div', { class: 'mx-empty' }, '暂无任务'));
      for (const t of q.items.slice(0, 12)) {
        const chk = h('button', {
          class: 'mx-check',
          title: '标记完成',
          'aria-label': `标记完成：${t.title}`,
          onclick: (e) => {
            e.stopPropagation();
            onToggle(t, true);
          },
        });
        chk.innerHTML = svg('check', 9, 3.2);
        cell.append(
          h(
            'div',
            {
              class: 'mx-item',
              title: `${t.title}（点击回到待办列表）`,
              onclick: () => setView('tasks'),
            },
            chk,
            h('span', { class: 'mx-name' }, t.title),
          ),
        );
      }
      if (q.items.length > 12) cell.append(h('div', { class: 'mx-more' }, `还有 ${q.items.length - 12} 项`));
      grid.append(cell);
    }
    els.list.append(grid);
  }

  // ---------------------------------------------------------------------
  // 可选模块：多项目（项目筛选条）+ 看板视图（三列）
  // ---------------------------------------------------------------------
  function renderProjectBar(container) {
    container.textContent = '';
    container.hidden = false;
    const projects = state.projects || [];
    const counts = new Map();
    for (const t of state.tasks) {
      if (t.source === 'local' && t.projectId) counts.set(t.projectId, (counts.get(t.projectId) || 0) + 1);
    }
    const pid = activeProjectId();
    const mkChip = (id, label, color, count, active, deletable) => {
      const chip = h('button', {
        class: `project-chip${active ? ' active' : ''}`,
        title: deletable ? `项目：${label}（点 × 删除，任务会保留为未归属）` : label,
        onclick: () => {
          ui.projectId = id;
          ui.projectAdding = false;
          ui.projectDraft = '';
          render();
        },
      });
      if (color) {
        const dot = h('i', { class: 'project-dot' });
        dot.style.background = color;
        chip.append(dot);
      }
      chip.append(h('span', { class: 'project-name' }, label));
      if (count) chip.append(h('span', { class: 'project-count' }, String(count)));
      if (deletable) {
        const x = h('span', { class: 'project-x', title: '删除项目', 'aria-label': `删除项目：${label}` });
        x.textContent = '×';
        x.addEventListener('click', (e) => {
          e.stopPropagation();
          deleteProject(id);
        });
        chip.append(x);
      }
      return chip;
    };

    const chips = h('div', { class: 'project-chips' });
    chips.append(mkChip('', '全部', null, 0, pid === '', false));
    for (const p of projects) {
      chips.append(mkChip(p.id, p.name, p.color || PROJECT_COLORS[0], counts.get(p.id) || 0, pid === p.id, true));
    }
    if (ui.projectAdding) {
      const input = h('input', {
        class: 'project-new-input',
        type: 'text',
        maxlength: 60,
        placeholder: '项目名称',
        value: ui.projectDraft || '',
        oninput: (e) => {
          ui.projectDraft = e.target.value;
        },
        onkeydown: (e) => {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            submitNewProject();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            ui.projectAdding = false;
            ui.projectDraft = '';
            render();
          }
        },
      });
      const save = h('button', { class: 'project-add-save', title: '保存项目', onclick: () => submitNewProject() }, '保存');
      chips.append(input, save);
      setTimeout(() => {
        try {
          input.focus();
        } catch {
          /* ignore */
        }
      }, 20);
    } else {
      const add = h('button', {
        class: 'project-chip project-add',
        title: '新建项目',
        'aria-label': '新建项目',
        onclick: () => {
          ui.projectAdding = true;
          ui.projectDraft = '';
          render();
        },
      }, '+');
      chips.append(add);
    }
    container.append(chips);
  }

  async function submitNewProject() {
    const name = String(ui.projectDraft || '').replace(/\s+/g, ' ').trim();
    if (!name) {
      ui.projectAdding = false;
      ui.projectDraft = '';
      render();
      return;
    }
    const res = await api.projects.add({ name });
    if (!res || !res.ok) {
      showToast((res && res.error) || '创建失败', 'error', 2600);
      return;
    }
    ui.projectAdding = false;
    ui.projectDraft = '';
    if (res.id) ui.projectId = res.id;
    if (res.toast) showToast(res.toast, 'success', 2000);
    render();
  }

  async function deleteProject(id) {
    const res = await api.projects.remove(id);
    if (!res || !res.ok) {
      showToast((res && res.error) || '删除失败', 'error', 2600);
      return;
    }
    if (ui.projectId === id) ui.projectId = '';
    if (res.toast) showToast(res.toast, 'info', 2600);
  }

  const BOARD_COLS = [
    { key: 'todo', title: '待办' },
    { key: 'doing', title: '进行中' },
    { key: 'done', title: '已完成' },
  ];

  function boardStatusOf(t) {
    if (t.done) return 'done';
    return t.status === 'doing' ? 'doing' : 'todo';
  }

  async function moveBoardTask(id, from, to) {
    if (!id || !to || from === to || ui.boardBusy) return;
    ui.boardBusy = true;
    try {
      let res;
      if (to === 'done') {
        res = await api.taskToggle(id, true);
      } else if (from === 'done') {
        res = await api.taskToggle(id, false);
        if (res && res.ok) {
          const r2 = await api.taskUpdate(id, { status: to === 'doing' ? 'doing' : '' });
          if (r2 && !r2.ok) res = r2;
        }
      } else {
        res = await api.taskUpdate(id, { status: to === 'doing' ? 'doing' : '' });
      }
      if (res && !res.ok) showToast(res.error || '操作失败', 'error', 2800);
      else if (res && res.toast) showToast(res.toast, 'success', 2400);
    } finally {
      ui.boardBusy = false;
    }
  }

  function renderBoardCard(t, colKey, todayS, now) {
    const card = h('div', {
      class: `kb-card kb-card-${colKey}${ui.drag && ui.drag.id === t.id ? ' dragging' : ''}`,
      draggable: 'true',
      dataset: { id: t.id, status: colKey },
    });
    card.addEventListener('dragstart', (e) => {
      ui.drag = { id: t.id, from: colKey };
      try {
        e.dataTransfer.setData('text/plain', t.id);
        e.dataTransfer.effectAllowed = 'move';
      } catch {
        /* ignore */
      }
      card.classList.add('dragging');
    });
    card.addEventListener('dragend', () => {
      ui.drag = null;
      card.classList.remove('dragging');
    });
    card.append(h('div', { class: 'kb-card-title', title: t.notes || t.title }, t.title));
    const metas = h('div', { class: 'kb-card-meta' });
    if (modOn('projects') && t.projectId) {
      const p = projectById(t.projectId);
      if (p) {
        const dot = h('i');
        dot.style.background = p.color || PROJECT_COLORS[0];
        metas.append(h('span', { class: 'meta-project', title: `项目：${p.name}` }, dot, p.name));
      }
    }
    const meta = dueMeta(t, todayS, now);
    if (meta) metas.append(h('span', { class: `kb-due ${meta.cls || ''}` }, meta.label));
    if (t.assignee) metas.append(h('span', { class: 'kb-assignee' }, `@${t.assignee}`));
    if (metas.childNodes.length) card.append(metas);
    const nextKey = colKey === 'todo' ? 'doing' : colKey === 'doing' ? 'done' : 'todo';
    const label = colKey === 'todo' ? '开始' : colKey === 'doing' ? '完成' : '撤销';
    const actTitle = colKey === 'todo' ? '移到「进行中」' : colKey === 'doing' ? '标记完成' : '撤销完成，回到「待办」';
    const act = h('button', {
      class: 'kb-act',
      title: actTitle,
      'aria-label': actTitle,
      onclick: async (e) => {
        e.stopPropagation();
        await moveBoardTask(t.id, colKey, nextKey);
      },
    }, label);
    card.append(act);
    return card;
  }

  function renderBoardView(todayS, now) {
    els.notesBar.hidden = true;
    els.aiBar.hidden = true;
    els.noteEditor.hidden = true;
    els.list.hidden = false;
    els.list.textContent = '';
    els.footnote.textContent = '拖拽卡片换列，或点「开始 / 完成 / 撤销」';
    const pid = activeProjectId();
    if (pid !== ui.projectId) ui.projectId = pid;
    const wrap = h('div', { class: 'kb-view' });
    if (modOn('projects')) {
      const bar = h('div', { class: 'project-bar kb-projects' });
      wrap.append(bar);
      renderProjectBar(bar);
    }
    const open = state.tasks.filter((t) => t.source === 'local' && (!pid || t.projectId === pid));
    const done = (state.boardDone || []).filter((t) => !pid || t.projectId === pid);
    const buckets = { todo: [], doing: [], done: done.slice() };
    for (const t of open) buckets[boardStatusOf(t)].push(t);
    buckets.todo.sort(cmpTask);
    buckets.doing.sort(cmpTask);
    const cols = h('div', { class: 'kb-cols' });
    for (const c of BOARD_COLS) {
      const col = h('div', { class: `kb-col kb-col-${c.key}`, dataset: { status: c.key } });
      col.append(
        h('div', { class: 'kb-head' }, h('span', { class: 'kb-title' }, c.title), h('span', { class: 'kb-count' }, String(buckets[c.key].length))),
      );
      const cards = h('div', { class: 'kb-cards' });
      for (const t of buckets[c.key]) cards.append(renderBoardCard(t, c.key, todayS, now));
      if (!buckets[c.key].length) cards.append(h('div', { class: 'kb-empty' }, c.key === 'done' ? '还没有完成的任务' : '暂无任务'));
      col.append(cards);
      col.addEventListener('dragover', (e) => {
        e.preventDefault();
        try {
          e.dataTransfer.dropEffect = 'move';
        } catch {
          /* ignore */
        }
        col.classList.add('dragover');
      });
      col.addEventListener('dragleave', (e) => {
        if (!col.contains(e.relatedTarget)) col.classList.remove('dragover');
      });
      col.addEventListener('drop', (e) => {
        e.preventDefault();
        col.classList.remove('dragover');
        const d = ui.drag;
        ui.drag = null;
        let id = d && d.id;
        if (!id) {
          try {
            id = e.dataTransfer && e.dataTransfer.getData('text/plain');
          } catch {
            id = '';
          }
        }
        if (id) moveBoardTask(id, d ? d.from : '', c.key);
      });
      cols.append(col);
    }
    wrap.append(cols);
    els.list.append(wrap);
  }

  function renderSync() {
    if (!modOn('sync')) {
      els.btnSync.hidden = true;
      return;
    }
    els.btnSync.hidden = false;
    const provider = state.sync.provider;
    let status = 'idle';
    let title = '点击立即同步';
    if (provider === 'off') {
      status = 'off';
      title = '多端同步未开启 · 点击去配置';
    } else if (state.sync.status === 'syncing' || state.sync.running) {
      status = 'syncing';
      title = '正在同步…';
    } else if (state.sync.status === 'error') {
      status = 'error';
      title = `同步失败：${state.sync.lastError || '未知错误'} · 点击重试`;
    } else if (state.sync.status === 'ok') {
      status = 'ok';
      title = `已同步 ${state.sync.lastSyncAt ? fmtTime(state.sync.lastSyncAt) : ''} · 点击立即同步`.replace(/\s+/g, ' ');
    }
    els.btnSync.dataset.status = status;
    els.btnSync.title = title;
  }

  function renderTabs(todayS) {
    const tab = state.config.widget.tab;
    const all = state.tasks.length;
    const today = state.tasks.filter((t) => t.due && t.due <= todayS).length;
    const important = state.tasks.filter((t) => t.priority >= 2).length;
    els.cntAll.textContent = all ? String(all) : '';
    els.cntToday.textContent = today ? String(today) : '';
    els.cntImportant.textContent = important ? String(important) : '';
    for (const b of els.tabs.querySelectorAll('.tab')) {
      const active = b.dataset.tab === tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  function renderProgress(todayS) {
    const done = state.todayDone.length;
    const openToday = state.tasks.filter((t) => t.due && t.due <= todayS).length;
    const total = done + openToday;
    if (total === 0) {
      els.progress.hidden = true;
      return;
    }
    els.progress.hidden = false;
    els.progressLabel.textContent = `今日 ${done}/${total}`;
    const pct = Math.round((done / total) * 100);
    els.progressBar.style.width = (done > 0 ? Math.max(8, pct) : 0) + '%';
  }

  function renderEmpty(tab) {
    const wrap = h('div', { class: 'empty' });
    const art = h('div', { class: 'empty-art' });
    art.innerHTML = EMPTY_ART;
    wrap.append(art);
    const add = (title, sub, actions = []) => {
      wrap.append(h('div', { class: 'empty-title' }, title));
      if (sub) wrap.append(h('div', { class: 'empty-sub' }, sub));
      if (actions.length) wrap.append(h('div', { class: 'empty-actions' }, ...actions));
    };

    if (tab === 'today') {
      add('今天没有到期的待办', '切换到「全部」可以看看之后安排的事情。', [
        btn('查看全部', 'btn-ghost', () => switchTab('all')),
      ]);
      return wrap;
    }
    if (tab === 'important') {
      add('没有标记为重要的事', '在滴答清单里把优先级设为中或高，或者编辑本地待办设置优先级。');
      return wrap;
    }
    if (state.tasks.length === 0 && state.hiddenCount > 0) {
      add(
        '滴答清单里的任务都被筛选隐藏了',
        `当前「工作筛选」隐藏了 ${state.hiddenCount} 项。调整规则，只让属于工作的清单显示出来。`,
        [btn('调整工作筛选', 'btn-primary', () => api.openSettings('filter'))],
      );
      return wrap;
    }
    const d = state.dida;
    if (state.tasks.length === 0 && !d.connected) {
      const actions = [
        btn(d.needsAuth || d.hasToken ? '重新授权滴答清单' : '连接滴答清单', 'btn-primary', () => api.openSettings('dida')),
      ];
      if (!d.hasToken) actions.push(btn('配置同步', 'btn-ghost', () => api.openSettings('sync')));
      add('把工作待办放到桌面上', '在下方直接添加，或连接滴答清单，让工作清单一直浮在桌面。', actions);
      return wrap;
    }
    add('还没有待办', d.connected ? '在下方添加一条，或在滴答清单里新建任务，浮光会自动拉取。' : '在下方写下第一条工作待办吧。');
    return wrap;
  }

  function renderTask(task, todayS, now) {
    if (task.source === 'local' && ui.editingId === task.id) return renderEditor(task);
    const meta = dueMeta(task, todayS, now);
    const row = h('div', {
      class: `task pri-${task.priority || 0}${ui.pending.has(task.id) ? ' pending' : ''}`,
      dataset: { id: task.id },
    });
    const check = h('button', {
      class: 'check',
      title: task.source === 'team' ? '标记完成并回执给发布人' : '标记完成',
      'aria-label': `标记完成：${task.title}`,
      onclick: (e) => {
        e.stopPropagation();
        onToggle(task, true);
      },
    });
    check.innerHTML = svg('check', 11, 3.2);

    const metas = [];
    if (meta) metas.push(h('span', { class: `meta-due ${meta.cls || ''}` }, meta.label));
    if (task.assignee) metas.push(h('span', { class: 'meta-assignee', title: `负责人：${task.assignee}` }, `@${task.assignee}`));
    if (task.source === 'team') metas.push(h('span', { class: 'meta-team', title: `来自 ${task.from || '同事'} 的派发` }, `来自 ${task.from || '团队'}`));
    if (task.source === 'dida' && task.listName) {
      const dot = h('i');
      dot.style.background = task.listColor || '#8A8F98';
      metas.push(h('span', { class: 'meta-list', title: `滴答清单 · ${task.listName}` }, dot, task.listName));
    }
    if (task.repeat && modOn('repeat')) {
      const r = h('span', { class: 'meta-repeat', title: '重复任务' });
      r.innerHTML = svg('repeat', 10, 2.2);
      metas.push(r);
    }
    if (modOn('projects') && task.source === 'local' && task.projectId) {
      const p = projectById(task.projectId);
      if (p) {
        const dot = h('i');
        dot.style.background = p.color || PROJECT_COLORS[0];
        metas.push(h('span', { class: 'meta-project', title: `项目：${p.name}` }, dot, p.name));
      }
    }
    if (modOn('subtasks') && Array.isArray(task.checklist) && task.checklist.length) {
      const total = task.checklist.length;
      const doneN = task.checklist.filter((c) => c && c.done).length;
      metas.push(h('span', { class: `meta-subtasks${doneN === total ? ' all-done' : ''}`, title: `子任务：${doneN}/${total}` }, `☑ ${doneN}/${total}`));
    }
    const tags = task.tags || [];
    for (const tag of tags.slice(0, 3)) metas.push(h('span', { class: 'meta-tag' }, `#${tag}`));
    if (tags.length > 3) metas.push(h('span', { class: 'meta-tag' }, `+${tags.length - 3}`));

    const body = h(
      'div',
      { class: 'task-body' },
      h('div', { class: 'task-title', title: task.notes || undefined }, task.title),
      metas.length ? h('div', { class: 'task-meta' }, metas) : null,
    );
    row.append(check, body);

    if (task.source === 'local') {
      const editBtn = h('button', {
        class: 'mini-btn',
        title: '编辑',
        'aria-label': '编辑任务',
        onclick: (e) => {
          e.stopPropagation();
          startEdit(task);
        },
      });
      editBtn.innerHTML = svg('pencil', 13, 2);
      const delBtn = h('button', {
        class: 'mini-btn danger',
        title: '删除',
        'aria-label': '删除任务',
        onclick: (e) => {
          e.stopPropagation();
          onDelete(task);
        },
      });
      delBtn.innerHTML = svg('trash', 13, 2);
      const actions = [];
      if (modOn('carry') && task.due && task.due < todayS) {
        const toToday = h('button', {
          class: 'carry-btn',
          title: '把截止日期改到今天',
          onclick: (e) => {
            e.stopPropagation();
            postponeTask(task, todayS);
          },
        }, '今天');
        const toTomorrow = h('button', {
          class: 'carry-btn',
          title: '把截止日期顺延到明天',
          onclick: (e) => {
            e.stopPropagation();
            postponeTask(task, ymdAddDays(1));
          },
        }, '明天');
        actions.push(toToday, toTomorrow);
      }
      actions.push(editBtn, delBtn);
      row.append(h('div', { class: 'task-actions' }, actions));
      row.addEventListener('dblclick', () => startEdit(task));
    }
    return row;
  }

  function renderEditor(task) {
    const d = ui.editDraft;
    const title = h('input', {
      type: 'text',
      value: d.title,
      placeholder: '任务内容',
      maxlength: 200,
      oninput: (e) => {
        d.title = e.target.value;
      },
      onkeydown: (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          saveEdit(task.id);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancelEdit();
        }
      },
    });
    const date = h('input', {
      type: 'date',
      value: d.due || '',
      onchange: (e) => {
        d.due = e.target.value;
      },
    });
    const timeInput = h('input', {
      type: 'time',
      class: 'editor-time',
      title: '具体时刻（可选，到点会系统提醒）',
      value: d.dueTime || '',
      onchange: (e) => {
        d.dueTime = e.target.value;
      },
    });
    const sel = h('select', {
      onchange: (e) => {
        d.priority = Number(e.target.value);
      },
    });
    for (const [v, label] of [[0, '无优先级'], [1, '低优先级'], [2, '中优先级'], [3, '高优先级']]) {
      const o = document.createElement('option');
      o.value = String(v);
      o.textContent = label;
      if (v === d.priority) o.selected = true;
      sel.append(o);
    }
    const assignee = h('input', {
      type: 'text',
      value: d.assignee || '',
      placeholder: '负责人（可选）',
      maxlength: 40,
      class: 'editor-assignee',
      oninput: (e) => {
        d.assignee = e.target.value;
      },
      onkeydown: (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          saveEdit(task.id);
        }
      },
    });
    let projectSel = null;
    if (modOn('projects')) {
      projectSel = h('select', {
        class: 'editor-project',
        title: '所属项目',
        onchange: (e) => {
          d.projectId = e.target.value;
        },
      });
      const none = document.createElement('option');
      none.value = '';
      none.textContent = '未归属项目';
      if (!d.projectId) none.selected = true;
      projectSel.append(none);
      for (const p of state.projects || []) {
        const o = document.createElement('option');
        o.value = p.id;
        o.textContent = p.name;
        if (d.projectId === p.id) o.selected = true;
        projectSel.append(o);
      }
    }
    let repeatSel = null;
    if (modOn('repeat')) {
      repeatSel = h('select', {
        class: 'editor-repeat',
        title: '重复',
        onchange: (e) => {
          d.repeat = e.target.value;
        },
      });
      for (const [v, label] of [['', '不重复'], ['daily', '每天'], ['weekdays', '每个工作日'], ['weekly', '每周'], ['monthly', '每月']]) {
        const o = document.createElement('option');
        o.value = v;
        o.textContent = label;
        if ((d.repeat || '') === v) o.selected = true;
        repeatSel.append(o);
      }
    }
    let tagsInput = null;
    if (modOn('tags')) {
      tagsInput = h('input', {
        type: 'text',
        value: d.tags || '',
        placeholder: '标签：#工作 #P1（空格或逗号分隔）',
        maxlength: 160,
        class: 'editor-tags',
        oninput: (e) => {
          d.tags = e.target.value;
        },
        onkeydown: (e) => {
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            saveEdit(task.id);
          } else if (e.key === 'Escape') {
            e.preventDefault();
            cancelEdit();
          }
        },
      });
    }
    let checkBlock = null;
    if (modOn('subtasks')) {
      checkBlock = renderEditorChecklist(task);
    }
    const row = h('div', { class: 'editor-row' }, date, timeInput, sel);
    if (repeatSel) row.append(repeatSel);
    if (projectSel) row.append(projectSel);
    const actions = h(
      'div',
      { class: 'editor-actions' },
      h('button', { class: 'btn btn-text-danger', onclick: () => onDelete(task) }, '删除'),
      h('button', { class: 'btn btn-ghost', onclick: cancelEdit }, '取消'),
      h('button', { class: 'btn btn-primary', onclick: () => saveEdit(task.id) }, '保存'),
    );
    return h('div', { class: 'editor' }, title, row, assignee, tagsInput, checkBlock, actions);
  }

  /** 编辑器里的子任务清单：勾选 / 删除 / 添加（草稿态，保存任务时一并提交） */
  function renderEditorChecklist(task) {
    const d = ui.editDraft;
    const wrap = h('div', { class: 'editor-checklist' });
    wrap.append(h('div', { class: 'ec-title' }, `子任务（${(d.checklist || []).filter((c) => c.done).length}/${(d.checklist || []).length}）`));
    (d.checklist || []).forEach((c, idx) => {
      const cb = h('input', {
        type: 'checkbox',
        checked: !!c.done,
        onchange: (e) => {
          c.done = !!e.target.checked;
        },
      });
      const del = h('button', {
        class: 'ec-del',
        title: '删除这一步',
        'aria-label': '删除这一步',
        onclick: () => {
          d.checklist.splice(idx, 1);
          render();
        },
      }, '×');
      wrap.append(h('div', { class: `ec-row${c.done ? ' done' : ''}` }, cb, h('span', { class: 'ec-text' }, c.text), del));
    });
    const stepInput = h('input', {
      type: 'text',
      class: 'ec-input',
      placeholder: '添加一步，回车确认',
      maxlength: 200,
      value: d.newStep || '',
      oninput: (e) => {
        d.newStep = e.target.value;
      },
      onkeydown: (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          addEditStep();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancelEdit();
        }
      },
    });
    const addBtn = h('button', { class: 'ec-add', title: '添加子任务', onclick: () => addEditStep() }, '＋');
    wrap.append(h('div', { class: 'ec-add-row' }, stepInput, addBtn));
    return wrap;
  }

  function addEditStep() {
    const d = ui.editDraft;
    if (!d) return;
    const text = String(d.newStep || '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    if ((d.checklist || []).length >= 30) {
      showToast('子任务最多 30 条', 'info', 2000);
      return;
    }
    d.checklist.push({ id: `c${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`, text, done: false });
    d.newStep = '';
    render();
  }

  function parseTagInput(text) {
    const out = [];
    for (const raw of String(text || '').split(/[\s,，、]+/)) {
      const t = raw.replace(/^#+/, '').replace(/\s+/g, '').slice(0, 20);
      if (t && !out.includes(t)) out.push(t);
      if (out.length >= 8) break;
    }
    return out;
  }

  function allTags() {
    const set = new Set();
    for (const t of (state && state.tasks) || []) {
      for (const x of t.tags || []) set.add(x);
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  }

  function renderTagBar(container) {
    const tags = allTags();
    container.textContent = '';
    if (!tags.length) {
      container.hidden = true;
      return;
    }
    container.hidden = false;
    if (ui.tagFilter && !tags.includes(ui.tagFilter)) ui.tagFilter = '';
    const counts = new Map();
    for (const t of state.tasks) {
      for (const x of t.tags || []) counts.set(x, (counts.get(x) || 0) + 1);
    }
    const chips = h('div', { class: 'tag-chips' });
    const mk = (tag, label, count, active) =>
      h('button', {
        class: `tag-chip${active ? ' active' : ''}`,
        title: tag ? `只看 #${tag}` : '显示全部标签',
        onclick: () => {
          ui.tagFilter = ui.tagFilter === tag ? '' : tag;
          render();
        },
      }, label, count ? h('span', { class: 'tag-count' }, String(count)) : null);
    chips.append(mk('', '全部标签', 0, !ui.tagFilter));
    for (const t of tags) chips.append(mk(t, `#${t}`, counts.get(t) || 0, ui.tagFilter === t));
    container.append(chips);
  }

  async function postponeTask(task, date) {
    const res = await api.taskUpdate(task.id, { due: date });
    if (!res || !res.ok) {
      showToast((res && res.error) || '顺延失败', 'error', 2600);
      return;
    }
    showToast(date === todayStr() ? '已安排到今天' : '已顺延到明天', 'success', 1800);
  }

  function ymdAddDays(n) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + n);
    return ymd(d);
  }

  // ---------------------------------------------------------------------
  // 可选模块：统计复盘（insights）
  // ---------------------------------------------------------------------
  function renderInsightsView() {
    els.notesBar.hidden = true;
    els.aiBar.hidden = true;
    els.noteEditor.hidden = true;
    els.list.hidden = false;
    els.list.textContent = '';
    els.footnote.textContent = '';
    const ins = state.insights || { week: [], open: 0, done: 0, todayDone: 0, overdue: 0, projectStats: [] };
    const wrap = h('div', { class: 'ins-view' });
    const cards = [
      ['未完成', ins.open, ''],
      ['今日完成', ins.todayDone, 'ok'],
      ['逾期', ins.overdue, ins.overdue ? 'warn' : ''],
      ['累计完成', ins.done, ''],
    ];
    const grid = h('div', { class: 'ins-cards' });
    for (const [label, value, cls] of cards) {
      grid.append(h('div', { class: `ins-card ${cls}` }, h('div', { class: 'ins-value' }, String(value)), h('div', { class: 'ins-label' }, label)));
    }
    wrap.append(grid);

    const week = ins.week || [];
    const max = Math.max(1, ...week.map((d) => d.count));
    const chart = h('div', { class: 'ins-block' });
    chart.append(h('div', { class: 'ins-title' }, '近 7 天完成'));
    const bars = h('div', { class: 'ins-bars' });
    for (const d of week) {
      const bar = h('div', { class: 'ins-bar-col', title: `${d.date}：完成 ${d.count} 项` });
      const fill = h('div', { class: `ins-bar${d.count ? '' : ' zero'}` });
      fill.style.height = `${Math.max(4, Math.round((d.count / max) * 100))}%`;
      bar.append(h('span', { class: 'ins-bar-num' }, d.count ? String(d.count) : ''), h('div', { class: 'ins-bar-track' }, fill), h('span', { class: 'ins-bar-label' }, d.label));
      bars.append(bar);
    }
    chart.append(bars);
    wrap.append(chart);

    const pstats = ins.projectStats || [];
    const pb = h('div', { class: 'ins-block' });
    pb.append(h('div', { class: 'ins-title' }, '项目进度'));
    if (!pstats.length) {
      pb.append(h('div', { class: 'ins-empty' }, modOn('projects') ? '还没有项目，去待办视图的项目条里新建一个' : '开启「多项目」模块后，这里会显示各项目的进度'));
    }
    for (const p of pstats) {
      const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
      const row = h('div', { class: 'ins-proj' });
      const dot = h('i');
      dot.style.background = p.color || PROJECT_COLORS[0];
      const track = h('div', { class: 'ins-proj-track' }, h('i'));
      track.firstChild.style.width = `${pct}%`;
      track.firstChild.style.background = p.color || PROJECT_COLORS[0];
      row.append(
        h('div', { class: 'ins-proj-head' }, h('span', { class: 'meta-project' }, dot, p.name), h('span', { class: 'ins-proj-num' }, `未完成 ${p.open} · 已完成 ${p.done}`)),
        track,
      );
      pb.append(row);
    }
    wrap.append(pb);
    els.list.append(wrap);
  }

  function renderDoneSection() {
    const items = state.todayDone || [];
    if (!items.length) return null;
    const sec = h('div', { class: `done-section${ui.doneExpanded ? ' open' : ''}` });
    const chev = h('span', { class: 'chev' });
    chev.innerHTML = svg('chevronDown', 13, 2.2);
    const head = h(
      'button',
      {
        class: 'done-head',
        onclick: () => {
          ui.doneExpanded = !ui.doneExpanded;
          render();
        },
      },
      h('span', { class: 'done-dot' }),
      h('span', {}, `今日已完成 ${items.length} 项`),
      chev,
    );
    sec.append(head);
    if (ui.doneExpanded) {
      for (const item of items) {
        const chk = h('span', { class: 'done-check' });
        chk.innerHTML = svg('check', 9, 3.4);
        const title = h('span', { class: 'done-title', title: item.title }, item.title);
        const row = h('div', { class: 'done-item' }, chk, title);
        if (item.source === 'dida') {
          row.append(h('span', { class: 'done-src', title: '已完成并同步到滴答清单' }, item.listName || '滴答清单'));
        } else if (item.canUndo) {
          row.append(
            h(
              'button',
              {
                class: 'undo-btn',
                onclick: () => onToggle({ id: item.id, source: 'local' }, false),
              },
              '撤销',
            ),
          );
        }
        sec.append(row);
      }
    }
    return sec;
  }

  function fnBtn(label, onclick, cls = '') {
    return h('button', { class: `fn-btn ${cls}`.trim(), onclick }, label);
  }

  function renderFootnote() {
    els.footnote.textContent = '';
    // 标题栏留给「待办 / 笔记 / AI」切换，日期放在底部注脚里
    els.footnote.append(h('span', { class: 'fn-date' }, fmtHeaderDate(new Date())));
    const d = state.dida;
    if (!modOn('dida')) return;
    if ((d.needsAuth || (d.hasToken && !d.connected)) && state.tasks.length > 0) {
      els.footnote.append(h('span', { class: 'fn-sep' }, '·'));
      els.footnote.append(
        h('span', { class: 'fn-dot danger' }),
        h('span', { class: 'fn-text' }, '滴答清单授权已失效'),
        fnBtn('重新授权', () => api.openSettings('dida'), 'danger'),
      );
      return;
    }
    if (d.lastError && d.hasToken && d.connected) {
      els.footnote.append(h('span', { class: 'fn-sep' }, '·'));
      els.footnote.append(
        h('span', { class: 'fn-dot danger' }),
        h('span', { class: 'fn-text', title: d.lastError }, `滴答清单刷新失败：${d.lastError}`),
        fnBtn('重试', () => refreshDida(), 'danger'),
      );
      return;
    }
    if (state.hiddenCount > 0) {
      els.footnote.append(h('span', { class: 'fn-sep' }, '·'));
      els.footnote.append(
        h('span', { class: 'fn-text' }, `已按工作筛选隐藏 ${state.hiddenCount} 项`),
        fnBtn('查看筛选', () => api.openSettings('filter')),
      );
    }
  }

  function renderPill(todayS, now) {
    const open = state.tasks.length;
    els.pillText.textContent = '';
    els.pillText.classList.toggle('muted', open === 0);
    if (open === 0) {
      els.pillText.textContent = '暂无待办';
      return;
    }
    const overdue = state.tasks.some((t) => isOverdue(t, todayS, now));
    els.pillText.append(
      h('span', { class: `pill-flag${overdue ? ' danger' : ''}` }),
      h('span', {}, `${open} 项待办`),
    );
  }

  // ---------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------
  async function switchTab(tab) {
    if (!state || state.config.widget.tab === tab) return;
    ui.resetScroll = true;
    const res = await api.widgetSetTab(tab);
    if (!res.ok) showToast(res.error || '切换失败', 'error');
  }

  async function refreshDida() {
    const res = await api.dida.syncNow();
    if (!res.ok) showToast(res.error || '刷新失败', 'error', 3800);
    else if (res.toast) showToast(res.toast, res.skipped ? 'info' : 'success', 3000);
  }

  async function onSyncClick() {
    if (!state) return;
    if (state.sync.provider === 'off') {
      api.openSettings('sync');
      return;
    }
    const res = await api.sync.now();
    if (!res.ok) {
      showToast(res.error || '同步失败', 'error', 4200);
      return;
    }
    if (res.toast) showToast(res.toast, 'success', 2600);
  }

  async function onToggle(task, done) {
    if (ui.pending.has(task.id)) return;
    if (task.source === 'dida') {
      ui.pending.add(task.id);
      const row = els.list.querySelector(`.task[data-id="${CSS.escape(task.id)}"]`);
      if (row) row.classList.add('pending');
      const res = await api.taskToggle(task.id, true);
      ui.pending.delete(task.id);
      if (!res.ok) {
        showToast(res.error || '操作失败，任务未完成', 'error', 4200);
        render();
      } else if (res.toast) {
        showToast(res.toast, 'success', 2600);
      }
      return;
    }
    const res = await api.taskToggle(task.id, done);
    if (!res.ok) showToast(res.error || '操作失败', 'error', 3200);
    else if (res.toast) showToast(res.toast, 'success', 2600);
  }

  async function onDelete(task) {
    const res = await api.taskDelete(task.id);
    if (!res.ok) {
      showToast(res.error || '删除失败', 'error', 3200);
      return;
    }
    if (ui.editingId === task.id) {
      ui.editingId = null;
      ui.editDraft = null;
    }
    showToast('已删除', 'info', 1500);
    render();
  }

  function startEdit(task) {
    if (ui.editingId === task.id) return;
    ui.editingId = task.id;
    ui.editDraft = {
      title: task.title, due: task.due || '', dueTime: task.dueTime || '', priority: task.priority || 0, assignee: task.assignee || '',
      repeat: task.repeat || '', projectId: task.projectId || '',
      tags: (task.tags || []).join(' '),
      checklist: (task.checklist || []).map((c) => ({ id: c.id, text: c.text, done: !!c.done })),
      newStep: '',
    };
    render();
  }

  function cancelEdit() {
    ui.editingId = null;
    ui.editDraft = null;
    render();
  }

  async function saveEdit(id) {
    const d = ui.editDraft;
    if (!d) return;
    const title = d.title.replace(/\s+/g, ' ').trim();
    if (!title) {
      showToast('任务内容不能为空', 'error', 2000);
      return;
    }
    const patch = { title, due: d.due || null, dueTime: d.dueTime || '', priority: d.priority, assignee: (d.assignee || '').trim() };
    if (modOn('repeat')) patch.repeat = d.repeat || '';
    if (modOn('projects')) patch.projectId = d.projectId || '';
    if (modOn('tags')) patch.tags = parseTagInput(d.tags || '');
    if (modOn('subtasks')) patch.checklist = (d.checklist || []).filter((c) => c && String(c.text || '').trim());
    const res = await api.taskUpdate(id, patch);
    if (!res.ok) {
      showToast(res.error || '保存失败', 'error', 3000);
      return;
    }
    ui.editingId = null;
    ui.editDraft = null;
    render();
  }

  // ---------------------------------------------------------------------
  // Notes actions
  // ---------------------------------------------------------------------
  async function setView(view) {
    if (!state) return;
    const known = ['tasks', 'team', 'notes', 'ai', 'focus', 'habits', 'matrix', 'board', 'insights'];
    let next = known.includes(view) ? view : 'tasks';
    if (!viewAllowed(next)) {
      showToast(`「${VIEW_LABEL[next] || next}」模块没有启用：到「设置 → 模块」里打开`, 'info', 2800);
      next = 'tasks';
    }
    if (ui.view === next) return;
    if (ui.view === 'notes') await flushNote();
    ui.view = next;
    ui.resetScroll = true;
    ui.doneExpanded = false;
    render();
    if (next === 'team' && state.team && state.team.enabled && state.team.myName && !state.team.running) {
      const last = Number(state.team.lastSyncAt) || 0;
      if (Date.now() - last > 30000) api.team.sync().catch(() => {});
    }
  }

  function applyEditorFields(n) {
    els.neTitle.value = n.title || '';
    els.neBody.value = n.body || '';
    els.neStatus.textContent = ui.noteStatus || '';
    els.neStatus.className = `ne-status${ui.noteStatusErr ? ' err' : ''}`;
    els.nePin.classList.toggle('on', !!n.pinned);
    els.nePin.title = n.pinned ? '取消置顶' : '置顶这篇笔记';
  }

  function openNote(id) {
    const n = ((state && state.notes) || []).find((x) => x.id === id);
    if (!n) return;
    ui.noteId = id;
    ui.noteDraft = { title: n.title || '', body: n.body || '' };
    ui.noteDirty = false;
    ui.noteStatus = '已保存';
    ui.noteStatusErr = false;
    document.body.classList.add('editing-note');
    els.noteEditor.hidden = false;
    els.list.hidden = true;
    els.notesBar.hidden = false;
    applyEditorFields(n);
    setTimeout(() => {
      try {
        const len = els.neBody.value.length;
        els.neBody.focus();
        els.neBody.setSelectionRange(len, len);
      } catch {
        /* ignore */
      }
    }, 30);
  }

  async function saveNoteDraft() {
    if (!ui.noteId || !ui.noteDraft || !ui.noteDirty) return true;
    const id = ui.noteId;
    const draft = { title: ui.noteDraft.title, body: ui.noteDraft.body };
    ui.noteDirty = false;
    ui.noteSaving = api
      .noteUpdate(id, draft)
      .then((res) => {
        if (ui.noteId !== id) return true;
        if (!res || !res.ok) {
          ui.noteDirty = true;
          ui.noteStatus = (res && res.error) || '保存失败，请稍后重试';
          ui.noteStatusErr = true;
          render();
          return false;
        }
        ui.noteStatusErr = false;
        ui.noteStatus = `已保存 ${fmtTime(Date.now())}`;
        render();
        return true;
      })
      .catch(() => {
        if (ui.noteId === id) {
          ui.noteDirty = true;
          ui.noteStatus = '保存失败，请稍后重试';
          ui.noteStatusErr = true;
          render();
        }
        return false;
      })
      .finally(() => {
        ui.noteSaving = null;
      });
    return ui.noteSaving;
  }

  function onNoteInput() {
    if (!ui.noteId || !ui.noteDraft) return;
    ui.noteDraft.title = els.neTitle.value;
    ui.noteDraft.body = els.neBody.value;
    ui.noteDirty = true;
    ui.noteStatus = '正在保存…';
    ui.noteStatusErr = false;
    els.neStatus.textContent = ui.noteStatus;
    els.neStatus.className = 'ne-status';
    if (ui.noteTimer) clearTimeout(ui.noteTimer);
    ui.noteTimer = setTimeout(() => {
      ui.noteTimer = null;
      saveNoteDraft();
    }, 600);
  }

  async function flushNote() {
    if (ui.noteTimer) {
      clearTimeout(ui.noteTimer);
      ui.noteTimer = null;
    }
    if (ui.noteSaving) await ui.noteSaving;
    if (ui.noteDirty) await saveNoteDraft();
  }

  async function closeNoteEditor(immediate = false) {
    if (!immediate) await flushNote();
    if (ui.noteTimer) {
      clearTimeout(ui.noteTimer);
      ui.noteTimer = null;
    }
    ui.noteId = null;
    ui.noteDraft = null;
    ui.noteDirty = false;
    ui.noteStatus = '';
    ui.noteStatusErr = false;
    ui.resetScroll = true;
    render();
  }

  async function toggleNotePin(n) {
    const res = await api.noteUpdate(n.id, { pinned: !n.pinned });
    if (!res || !res.ok) showToast((res && res.error) || '操作失败', 'error', 2600);
  }

  async function deleteNote(n) {
    const title = n.title || deriveTitle(n.body);
    if (!window.confirm(`删除笔记「${title}」？`)) return;
    const res = await api.noteDelete(n.id);
    if (!res || !res.ok) {
      showToast((res && res.error) || '删除失败', 'error', 2600);
      return;
    }
    if (ui.noteId === n.id) {
      if (ui.noteTimer) {
        clearTimeout(ui.noteTimer);
        ui.noteTimer = null;
      }
      ui.noteId = null;
      ui.noteDraft = null;
      ui.noteDirty = false;
      ui.noteStatus = '';
    }
    showToast('已删除笔记', 'info', 1600);
    render();
  }

  async function submitNote() {
    const raw = els.quickAdd.value.replace(/^\s+|\s+$/g, '');
    if (!raw) {
      els.quickAdd.focus();
      return;
    }
    ui.adding = true;
    const res = await api.noteAdd({ title: '', body: raw });
    ui.adding = false;
    if (!res || !res.ok) {
      showToast((res && res.error) || '添加失败', 'error', 2800);
      return;
    }
    els.quickAdd.value = '';
    // 等主进程把新状态推过来，然后直接打开刚创建的笔记继续写
    try {
      const st = await api.getState();
      if (st && st.ok) state = st.state;
    } catch {
      /* ignore */
    }
    if (((state && state.notes) || []).some((n) => n.id === res.id)) openNote(res.id);
    else render();
  }

  // ---------------------------------------------------------------------
  // Quick add + due picker
  // ---------------------------------------------------------------------
  function updateDueUI() {
    const due = ui.due;
    els.btnDue.classList.toggle('active', !!due);
    els.btnDueClear.hidden = !due;
    els.duePicker.value = due || '';
    if (!due) {
      els.dueLabel.textContent = '日期';
      return;
    }
    const diff = dayDiff(due, todayStr());
    let label;
    if (diff === 0) label = '今天';
    else if (diff === 1) label = '明天';
    else if (diff === 2) label = '后天';
    else if (diff < 0) label = '已过期';
    else {
      const d = parseYmd(due);
      label = `${d.getMonth() + 1}月${d.getDate()}日`;
    }
    els.dueLabel.textContent = label;
  }

  async function submitAdd() {
    if (!state || ui.adding) return;
    if (ui.view === 'notes') return submitNote();
    if (ui.view === 'ai') return sendAi();
    if (ui.view === 'habits') {
      const name = els.quickAdd.value.replace(/\s+/g, ' ').trim();
      if (!name) {
        els.quickAdd.focus();
        return;
      }
      const res = await api.habits.add(name);
      if (!res || !res.ok) {
        showToast((res && res.error) || '添加失败', 'error', 2800);
        return;
      }
      els.quickAdd.value = '';
      els.quickAdd.focus();
      return;
    }
    if (ui.view === 'focus' || ui.view === 'matrix') return;
    let text = els.quickAdd.value.replace(/\s+/g, ' ').trim();
    if (!text) {
      els.quickAdd.focus();
      return;
    }
    let due = ui.due;
    let dueTime = null;
    const m = text.match(
      /^(今天|明天|后天|大后天|下下周[一二三四五六日天]|下周[一二三四五六日天]|周[一二三四五六日天]|星期[一二三四五六日天])(?:\s*(\d{1,2})[:：](\d{2}))?[\s,，]+(.+)$/,
    );
    if (m) {
      const parsed = parseNaturalDate(m[1]);
      if (parsed) {
        if (!due) due = parsed;
        if (m[2] !== undefined) {
          const hh = Number(m[2]);
          const mm = Number(m[3]);
          if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) dueTime = `${pad(hh)}:${pad(mm)}`;
        }
        text = m[4].trim();
      }
    } else if (due) {
      // 已经用日期按钮选好了日期，输入框里只写时刻也行：「15:00 开会」
      const tm = text.match(/^(\d{1,2})[:：](\d{2})[\s,，]+(.+)$/);
      if (tm) {
        const hh = Number(tm[1]);
        const mm = Number(tm[2]);
        if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
          dueTime = `${pad(hh)}:${pad(mm)}`;
          text = tm[3].trim();
        }
      }
    }
    let quickTags = [];
    let quickPriority = 0;
    if (modOn('tags')) {
      // 快速添加：#工作 #P1 → 标签；!1 / !2 / !3 → 低 / 中 / 高优先级（!高 也行）
      text = text
        .replace(/(^|\s)#([^\s#]+)/g, (_m, sp, tag) => {
          const t = tag.replace(/\s+/g, '').slice(0, 20);
          if (t && !quickTags.includes(t) && quickTags.length < 8) quickTags.push(t);
          return sp;
        })
        .replace(/(^|\s)!(高|中|低|[1-3])(?=\s|$)/g, (_m, sp, p) => {
          quickPriority = { 高: 3, 中: 2, 低: 1, 1: 1, 2: 2, 3: 3 }[p] || 0;
          return sp;
        })
        .replace(/\s+/g, ' ')
        .trim();
    }
    if (!text) {
      els.quickAdd.focus();
      return;
    }
    ui.adding = true;
    const payload = { title: text, due: due || null };
    if (dueTime) payload.dueTime = dueTime;
    if (modOn('projects')) {
      const pid = activeProjectId();
      if (pid) payload.projectId = pid;
    }
    if (modOn('tags')) {
      if (quickTags.length) payload.tags = quickTags;
      if (quickPriority) payload.priority = quickPriority;
    }
    const res = await api.taskAdd(payload);
    ui.adding = false;
    if (!res.ok) {
      showToast(res.error || '添加失败', 'error', 2800);
      return;
    }
    els.quickAdd.value = '';
    ui.due = null;
    updateDueUI();
    els.quickAdd.focus();
  }

  // ---------------------------------------------------------------------
  // Window interactions: pill drag, resize grip
  // ---------------------------------------------------------------------
  function bindPill() {
    if (api.lite) {
      // 轻量版（Wails）：胶囊拖动交给 CSS --wails-draggable: drag 的 Windows 原生移动循环，
      // 避免每帧走 IPC 的不跟手和 200% DPI 下 CSS 像素 vs 物理像素比例差。
      // 只有未发生位移、未丢失捕获的纯点击才展开浮窗，杜绝原生拖拽结束后合成 click 误展开。
      let downSX = 0;
      let downSY = 0;
      let maxDist = 0;
      let pressed = false;
      let cancelled = false;
      const onMove = (ev) => {
        if (!pressed) return;
        maxDist = Math.max(maxDist, Math.hypot(ev.screenX - downSX, ev.screenY - downSY));
      };
      const cleanup = () => {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointercancel', onCancel, true);
        window.removeEventListener('blur', onBlur, true);
      };
      const onCancel = () => {
        cancelled = true;
        cleanup();
      };
      const onBlur = () => {
        cancelled = true;
      };
      els.pill.addEventListener(
        'pointerdown',
        (e) => {
          if (e.button !== 0) return;
          pressed = true;
          cancelled = false;
          maxDist = 0;
          downSX = e.screenX;
          downSY = e.screenY;
          window.addEventListener('pointermove', onMove, true);
          window.addEventListener('pointercancel', onCancel, true);
          window.addEventListener('blur', onBlur, true);
        },
        true,
      );
      els.pill.addEventListener(
        'pointerup',
        () => {
          // 延迟到 click 事件之后再清理状态（同一次点击事件循环中 click 在 pointerup 后触发）
          setTimeout(() => {
            pressed = false;
            cleanup();
          }, 0);
        },
        true,
      );
      els.pill.addEventListener('click', (e) => {
        if (e.target.closest('#btnExpand')) return;
        const dist = Math.hypot(e.screenX - downSX, e.screenY - downSY);
        if (cancelled || maxDist > 8 || dist > 8) {
          pressed = false;
          cleanup();
          return;
        }
        if (state && state.config.widget.collapsed) api.widgetCollapse(false);
      });
      return;
    }
    els.pill.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('#btnExpand')) return;
      e.preventDefault();
      const startX = e.screenX;
      const startY = e.screenY;
      let moved = false;
      let raf = 0;
      let lastDx = 0;
      let lastDy = 0;
      let finished = false;
      api.widgetDragStart();
      const onMove = (ev) => {
        const dx = ev.screenX - startX;
        const dy = ev.screenY - startY;
        if (!moved && Math.hypot(dx, dy) > 4) moved = true;
        if (moved) {
          lastDx = dx;
          lastDy = dy;
          if (!raf) {
            raf = requestAnimationFrame(() => {
              raf = 0;
              api.widgetDragTo(lastDx, lastDy);
            });
          }
        }
      };
      const onUp = async (ev) => {
        if (ev && ev.button !== undefined && ev.button !== 0) return;
        if (finished) return;
        finished = true;
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (raf) cancelAnimationFrame(raf);
        if (moved) {
          await api.widgetDragTo(lastDx, lastDy);
          await api.widgetDragEnd();
        } else {
          await api.widgetDragEnd();
          if (state && state.config.widget.collapsed) api.widgetCollapse(false);
        }
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  function bindGrip() {
    els.grip.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      if (api.lite) {
        // 轻量版：与 Wails 内置 6px 边缘缩放完全相同的原生消息通道 resize:se-resize，
        // 避免走异步 Go 方法绑定（Backend.Call）导致 ReleaseCapture/PostMessage 延迟、鼠标捕获丢失而缩放失效。
        // 先清掉残留的 resizeEdge / shouldDrag 并阻止冒泡，防止 window 级 mousedown 监听器拿旧方向（如 s-resize）误缩放。
        if (window.wails && window.wails.flags) {
          window.wails.flags.resizeEdge = undefined;
          window.wails.flags.shouldDrag = false;
        }
        if (typeof window.WailsInvoke === 'function') {
          window.WailsInvoke('resize:se-resize');
        } else if (typeof api.widgetResizeNative === 'function') {
          api.widgetResizeNative();
        }
        return;
      }
      const startX = e.screenX;
      const startY = e.screenY;
      let raf = 0;
      let lastW = 0;
      let lastH = 0;
      let finished = false;
      api.widgetResizeStart();
      const onMove = (ev) => {
        lastW = ev.screenX - startX;
        lastH = ev.screenY - startY;
        if (!raf) {
          raf = requestAnimationFrame(() => {
            raf = 0;
            api.widgetResizeTo(lastW, lastH);
          });
        }
      };
      const onUp = async () => {
        if (finished) return;
        finished = true;
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        if (raf) cancelAnimationFrame(raf);
        await api.widgetResizeTo(lastW, lastH);
        await api.widgetResizeEnd();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  }

  // ---------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------
  // ---------------------------------------------------------------------
  // Ctrl+K 全局快速搜索（跨待办与笔记）
  // ---------------------------------------------------------------------
  function searchHay(t) {
    return [t && t.title, t && t.notes, ((t && t.tags) || []).join(' '), t && t.assignee].join('\n').toLowerCase();
  }

  function openSearch() {
    ui.searchOpen = true;
    ui.searchError = '';
    ui.searchResults = null;
    ui.searchFlat = [];
    ui.searchActive = 0;
    els.searchOverlay.hidden = false;
    document.body.classList.add('search-open');
    els.searchInput.value = '';
    els.searchClear.hidden = true;
    renderSearchResults();
    setTimeout(() => {
      try {
        els.searchInput.focus();
      } catch {
        /* ignore */
      }
    }, 20);
  }

  function closeSearch() {
    if (!ui.searchOpen) return;
    ui.searchOpen = false;
    if (ui.searchTimer) {
      clearTimeout(ui.searchTimer);
      ui.searchTimer = null;
    }
    els.searchOverlay.hidden = true;
    document.body.classList.remove('search-open');
    try {
      els.searchInput.blur();
    } catch {
      /* ignore */
    }
  }

  async function runSearch(raw) {
    const query = String(raw || '').trim();
    const seq = ++ui.searchSeq;
    if (!query) {
      ui.searchResults = null;
      ui.searchFlat = [];
      renderSearchResults();
      return;
    }
    let res;
    try {
      if (typeof api.search === 'function') {
        res = await api.search(query);
      } else {
        const lo = query.toLowerCase();
        const tasks = ((state && state.tasks) || []).filter((t) => searchHay(t).includes(lo)).slice(0, 20);
        const notes = ((state && state.notes) || [])
          .filter((n) => `${n.title || ''}\n${n.body || ''}`.toLowerCase().includes(lo))
          .slice(0, 20);
        res = { ok: true, results: { query, tasks, notes } };
      }
    } catch (err) {
      res = { ok: false, error: String((err && err.message) || err) };
    }
    if (seq !== ui.searchSeq) return;
    if (!res || !res.ok) {
      ui.searchError = (res && res.error) || '搜索失败';
      ui.searchResults = { query, tasks: [], notes: [] };
    } else {
      ui.searchError = '';
      ui.searchResults = res.results || { query, tasks: [], notes: [] };
    }
    ui.searchActive = 0;
    renderSearchResults();
  }

  function renderSearchResults() {
    const box = els.searchResults;
    if (!box) return;
    box.textContent = '';
    const q = els.searchInput.value.trim();
    if (!q) {
      ui.searchFlat = [];
      box.append(
        h('div', { class: 'search-empty' }, '输入关键词，跨本机待办、滴答清单任务与笔记搜索'),
        h('div', { class: 'search-tip' }, '试试搜项目名、标签、负责人或笔记里的一句话'),
      );
      return;
    }
    if (ui.searchError) {
      box.append(h('div', { class: 'search-empty' }, ui.searchError));
      return;
    }
    const res = ui.searchResults;
    if (!res) {
      box.append(h('div', { class: 'search-empty' }, '搜索中…'));
      return;
    }
    const tasks = res.tasks || [];
    const notes = res.notes || [];
    ui.searchFlat = [];
    if (!tasks.length && !notes.length) {
      box.append(h('div', { class: 'search-empty' }, `没有找到与「${q}」相关的待办或笔记`));
      return;
    }
    const addGroup = (title, count) => {
      box.append(h('div', { class: 'search-group' }, h('span', {}, title), h('span', { class: 'search-group-count' }, String(count))));
    };
    const addRow = (item, main, sub) => {
      const idx = ui.searchFlat.length;
      ui.searchFlat.push(item);
      const row = h(
        'button',
        {
          class: `search-row${idx === ui.searchActive ? ' active' : ''}`,
          type: 'button',
          dataset: { idx: String(idx) },
          onmouseenter: () => {
            if (ui.searchActive !== idx) {
              ui.searchActive = idx;
              updateSearchActive();
            }
          },
          onclick: () => openSearchResult(item),
        },
        h('span', { class: `search-kind ${item.kind}` }, item.kind === 'note' ? '笔记' : item.data.source === 'dida' ? '滴答' : '待办'),
        h('span', { class: 'search-main' }, h('span', { class: 'search-title' }, main), sub ? h('span', { class: 'search-sub' }, sub) : null),
      );
      box.append(row);
    };
    if (tasks.length) {
      addGroup('待办', tasks.length);
      for (const t of tasks) {
        const bits = [];
        if (t.due) bits.push(`${t.due}${t.dueTime ? ` ${t.dueTime}` : ''}`);
        else if (t.source === 'dida') bits.push('滴答清单');
        if (t.priority >= 3) bits.push('高优先级');
        if (t.assignee) bits.push(`@${t.assignee}`);
        if ((t.tags || []).length) bits.push((t.tags || []).map((x) => `#${x}`).join(' '));
        if (t.source === 'local' && t.notes) bits.push(t.notes.slice(0, 40));
        addRow({ kind: 'task', data: t }, t.title || '（无标题）', bits.join(' · '));
      }
    }
    if (notes.length) {
      addGroup('笔记', notes.length);
      for (const n of notes) {
        const preview = String(n.body || '').replace(/\s+/g, ' ').trim().slice(0, 56);
        addRow({ kind: 'note', data: n }, n.title || '（无标题笔记）', preview);
      }
    }
  }

  function updateSearchActive() {
    const rows = Array.from(els.searchResults.querySelectorAll('.search-row'));
    rows.forEach((r) => {
      const on = Number(r.dataset.idx) === ui.searchActive;
      r.classList.toggle('active', on);
      if (on && typeof r.scrollIntoView === 'function') {
        try {
          r.scrollIntoView({ block: 'nearest' });
        } catch {
          /* ignore */
        }
      }
    });
  }

  function moveSearch(delta) {
    const flat = ui.searchFlat || [];
    if (!flat.length) return;
    ui.searchActive = (ui.searchActive + delta + flat.length) % flat.length;
    updateSearchActive();
  }

  async function openSearchResult(item) {
    if (!item) return;
    closeSearch();
    if (item.kind === 'note') {
      await setView('notes');
      if (typeof openNote === 'function') openNote(item.data.id);
      return;
    }
    const t = item.data;
    ui.projectId = '';
    ui.tagFilter = '';
    if (state && state.config.widget.tab !== 'all') {
      try {
        await api.widgetSetTab('all');
      } catch {
        /* ignore */
      }
    }
    await setView('tasks');
    if (t.source === 'local') {
      const latest = ((state && state.tasks) || []).find((x) => x.id === t.id) || t;
      startEdit(latest);
    } else {
      showToast(`滴答清单任务：${t.title || ''}`, 'info', 2200);
    }
  }

  function bindEvents() {
    els.syncIco.innerHTML = svg('sync', 15.5, 2.05);
    if (els.btnSearch) els.btnSearch.innerHTML = svg('search', 15.5, 2.05);
    if (els.searchIco) els.searchIco.innerHTML = svg('search', 14, 2.2);
    els.btnSettings.innerHTML = svg('gear', 15.5, 1.85);
    els.btnCollapse.innerHTML = svg('minus', 15.5, 2.1);
    els.btnClose.innerHTML = svg('x', 15, 2.1);
    els.btnAdd.innerHTML = svg('plus', 15, 2.4);
    els.dueIco.innerHTML = svg('calendar', 13, 1.9);
    els.nePin.innerHTML = svg('pin', 14.5, 2);
    els.neDelete.innerHTML = svg('trash', 14.5, 2);

    els.modeSeg.addEventListener('click', (e) => {
      const b = e.target.closest('.mode-btn');
      if (b && b.dataset.mode) setView(b.dataset.mode);
    });
    els.neBack.addEventListener('click', () => closeNoteEditor());
    els.nePin.addEventListener('click', () => {
      const n = ((state && state.notes) || []).find((x) => x.id === ui.noteId);
      if (n) toggleNotePin(n);
    });
    els.neDelete.addEventListener('click', () => {
      const n = ((state && state.notes) || []).find((x) => x.id === ui.noteId);
      if (n) deleteNote(n);
    });
    els.neTitle.addEventListener('input', onNoteInput);
    els.neBody.addEventListener('input', onNoteInput);
    els.nePolish.addEventListener('click', () => polishCurrentNote());
    els.list.addEventListener('scroll', () => {
      if (ui.view !== 'ai') return;
      const el = els.list;
      ui.aiStick = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    });
    els.noteEditor.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        closeNoteEditor();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        flushNote();
      }
    });

    if (els.btnSearch) els.btnSearch.addEventListener('click', () => openSearch());
    if (els.searchOverlay) {
      els.searchOverlay.addEventListener('mousedown', (e) => {
        if (e.target === els.searchOverlay) closeSearch();
      });
      els.searchInput.addEventListener('input', () => {
        const v = els.searchInput.value;
        els.searchClear.hidden = !v;
        if (ui.searchTimer) clearTimeout(ui.searchTimer);
        ui.searchTimer = setTimeout(() => {
          ui.searchTimer = null;
          runSearch(els.searchInput.value);
        }, 90);
      });
      els.searchClear.addEventListener('click', () => {
        els.searchInput.value = '';
        els.searchClear.hidden = true;
        ui.searchResults = null;
        renderSearchResults();
        els.searchInput.focus();
      });
      els.searchInput.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') {
          e.preventDefault();
          closeSearch();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          moveSearch(1);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          moveSearch(-1);
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const flat = ui.searchFlat || [];
          if (flat.length) openSearchResult(flat[Math.min(ui.searchActive, flat.length - 1)]);
        }
      });
    }
    window.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        if (ui.searchOpen) closeSearch();
        else openSearch();
      } else if (e.key === 'Escape' && ui.searchOpen && e.target !== els.searchInput) {
        e.preventDefault();
        closeSearch();
      }
    });
    els.btnSettings.addEventListener('click', () => api.openSettings('general'));
    els.btnCollapse.addEventListener('click', () => api.widgetCollapse(true));
    els.btnClose.addEventListener('click', () => api.widgetHide());
    els.btnSync.addEventListener('click', onSyncClick);
    els.btnExpand.addEventListener('click', (e) => {
      e.stopPropagation();
      api.widgetCollapse(false);
    });

    els.tabs.addEventListener('click', (e) => {
      const b = e.target.closest('.tab');
      if (b && b.dataset.tab) switchTab(b.dataset.tab);
    });

    els.quickAdd.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        submitAdd();
      }
    });
    els.btnAdd.addEventListener('click', submitAdd);
    els.btnDue.addEventListener('click', () => {
      const p = els.duePicker;
      try {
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
    els.duePicker.addEventListener('change', () => {
      ui.due = els.duePicker.value || null;
      updateDueUI();
      els.quickAdd.focus();
    });
    els.btnDueClear.addEventListener('click', () => {
      ui.due = null;
      updateDueUI();
      els.quickAdd.focus();
    });

    bindPill();
    bindGrip();

    window.addEventListener('focus', () => {
      if (state && !ui.editingId && !ui.noteDirty) render();
    });
    // Refresh relative dates across midnight.
    setInterval(() => {
      if (state && !ui.editingId && !document.hidden) render();
    }, 60000);
    // 专注倒计时：每 500ms 只更新时钟文字与进度条，不整页重绘
    setInterval(() => {
      if (ui.view !== 'focus' || !state || !state.focus || !state.focus.active) return;
      const clock = document.getElementById('focusClock');
      if (!clock) return;
      const left = Math.max(0, state.focus.endsAt - Date.now());
      clock.textContent = fmtClock(left);
      const bar = document.getElementById('focusBar');
      if (bar && state.focus.durationMin) {
        bar.style.width = `${Math.round(Math.max(0, Math.min(1, left / (state.focus.durationMin * 60000))) * 100)}%`;
      }
    }, 500);
  }

  async function init() {
    bindEvents();
    updateDueUI();
    api.onState((s) => {
      state = s;
      render();
    });
    api.onToast((t) => {
      if (t && t.message) showToast(t.message, t.type || 'info', t.duration || 2800);
    });
    const res = await api.getState();
    if (res && res.ok && res.state) {
      state = res.state;
      render();
    }
    // First-run: focus quick add after a short delay so the caret is ready.
    setTimeout(() => {
      if (state && !state.config.widget.collapsed && ui.view === 'tasks' && !state.tasks.length) els.quickAdd.focus();
    }, 350);
  }

  init();
})();
