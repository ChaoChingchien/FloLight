/* FloLight settings renderer — talks to the main process only through window.floatdo. */
(() => {
  'use strict';

  const api = window.floatdo;
  const $ = (id) => document.getElementById(id);
  const qsa = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const TABS = {
    general: ['常规', '外观、置顶、快捷键与开机启动'],
    dida: ['滴答清单', '连接滴答清单 / TickTick，把工作清单浮在桌面上'],
    filter: ['工作筛选', '决定哪些滴答清单任务有资格出现在浮窗里'],
    sync: ['多端同步', '让几台电脑（和手机）共享浮光里的本地待办与笔记'],
    team: ['团队协作', '和同事共用一份团队文件：互相派发任务、回执进度，不用服务器'],
    ai: ['AI 助手', '接入你自己的大模型，让 AI 帮你排优先级、拆任务、整理笔记'],
    modules: ['模块', '按需开启功能：不想要的模块关掉后，像没装过一样'],
    data: ['数据', '备份、清理与程序信息'],
  };

  const PROVIDER_LABEL = {
    off: '关闭同步',
    folder: '本地文件夹',
    webdav: '群晖 WebDAV / NAS',
    s3: 'S3 兼容存储',
    gdrive: 'Google Drive 直连',
  };

  const DEV_URL = {
    cn: 'https://developer.dida365.com/manage',
    intl: 'https://developer.ticktick.com/manage',
  };

  let state = null;
  const ui = {
    tab: 'general',
    preview: null,
    previewSeq: 0,
    previewTimer: null,
    didaAuthUrl: '',
    gdAuthUrl: '',
    opacityTimer: null,
    toastTimer: null,
    magpie: null,
    magpieChecked: false,
    magpieChecking: false,
    aiModels: { chat: [], transcription: [], total: 0 },
    aiFetching: false,
  };

  // ---------------------------------------------------------------------
  // Generic helpers
  // ---------------------------------------------------------------------
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === null || v === undefined || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k in el) el[k] = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    for (const c of children.flat(4)) {
      if (c === null || c === undefined || c === false) continue;
      el.append(c.nodeType ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  function showToast(message, type = 'info', duration = 2800) {
    if (!message) return;
    const el = $('toast');
    if (ui.toastTimer) {
      clearTimeout(ui.toastTimer);
      ui.toastTimer = null;
    }
    el.textContent = message;
    el.className = `toast show ${type}`;
    ui.toastTimer = setTimeout(() => {
      ui.toastTimer = null;
      el.className = 'toast';
    }, duration);
  }

  /** Invoke wrapper: shows a toast for failures unless silent. */
  async function call(promise, { silent = false, duration = 4400 } = {}) {
    let res;
    try {
      res = await promise;
    } catch (err) {
      res = { ok: false, error: err && err.message ? err.message : String(err) };
    }
    if (!res || typeof res !== 'object') res = { ok: false, error: '未收到响应' };
    if (!res.ok && !silent) showToast(res.error || '操作失败', 'error', duration);
    return res;
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  function fmtDateTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const now = new Date();
    const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
    if (d.toDateString() === now.toDateString()) return `今天 ${hm}`;
    return `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
  }

  function setValue(el, val, force = false) {
    if (!el) return;
    if (!force && (el === document.activeElement || el.dataset.dirty === '1')) return;
    const v = val == null ? '' : String(val);
    if (el.value !== v) el.value = v;
  }

  function setChecked(el, val) {
    if (el) el.checked = !!val;
  }

  function setSelectValue(sel, val) {
    if (!sel) return;
    const v = String(val);
    if (!Array.from(sel.options).some((o) => o.value === v)) {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = `${v} 分钟`;
      sel.append(opt);
    }
    sel.value = v;
  }

  function clearDirty(root) {
    qsa('[data-dirty="1"]', root).forEach((el) => delete el.dataset.dirty);
  }

  // ---------------------------------------------------------------------
  // Tabs
  // ---------------------------------------------------------------------
  function setTab(tab) {
    if (!TABS[tab]) tab = 'general';
    ui.tab = tab;
    for (const b of qsa('#nav .nav-item')) b.classList.toggle('active', b.dataset.tab === tab);
    for (const p of qsa('.page')) p.hidden = p.dataset.page !== tab;
    $('pageTitle').textContent = TABS[tab][0];
    $('pageSubtitle').textContent = TABS[tab][1];
    document.title = `浮光 · 设置 — ${TABS[tab][0]}`;
    $('content').scrollTop = 0;
    if (tab === 'filter') {
      renderFilter();
      refreshPreview();
    }
    if (tab === 'ai') {
      // 每次打开 AI 页都重新探测一下本机 Magpie（可能刚启动）
      ui.magpieChecked = false;
      detectMagpie();
    }
  }

  // ---------------------------------------------------------------------
  // Top-level render
  // ---------------------------------------------------------------------
  function renderAll() {
    if (!state) return;
    document.documentElement.dataset.theme = state.theme || state.config.theme;
    document.title = `浮光 · 设置 — ${TABS[ui.tab][0]}`;
    renderNavDots();
    renderGeneral();
    renderDida();
    renderFilter();
    renderSync();
    renderTeam();
    renderAi();
    renderModules();
    renderData();
  }

  function renderNavDots() {
    const d = state.dida;
    const dd = $('navDotDida');
    if (d.needsAuth || (d.hasToken && !d.connected)) {
      dd.hidden = false;
      dd.className = 'nav-dot err';
    } else if (d.connected && d.lastError) {
      dd.hidden = false;
      dd.className = 'nav-dot warn';
    } else {
      dd.hidden = true;
    }
    const sd = $('navDotSync');
    if (state.sync.provider !== 'off' && state.sync.status === 'error') {
      sd.hidden = false;
      sd.className = 'nav-dot err';
    } else {
      sd.hidden = true;
    }
  }

  // ---------------------------------------------------------------------
  // General page
  // ---------------------------------------------------------------------
  function renderGeneral() {
    const cfg = state.config;
    for (const b of qsa('.theme-opt')) {
      const active = b.dataset.themeSet === cfg.theme;
      b.classList.toggle('active', active);
      b.setAttribute('aria-checked', active ? 'true' : 'false');
    }
    const op = Math.round((Number(cfg.opacity) || 1) * 100);
    setValue($('opacityRange'), op);
    $('opacityVal').textContent = `${op}%`;
    setChecked($('tgTop'), cfg.alwaysOnTop);
    setChecked($('tgShortcut'), cfg.shortcutEnabled);
    setChecked($('tgAutoLaunch'), cfg.autoLaunch);
    setChecked($('tgReminders'), cfg.reminders !== false);
    setValue($('shortcutInput'), cfg.shortcut);
    const st = $('shortcutStatus');
    if (!cfg.shortcutEnabled) {
      st.textContent = '全局快捷键已关闭';
      st.className = 'field-hint';
    } else if (state.runtime.shortcutRegistered) {
      st.textContent = `已生效：${cfg.shortcut}`;
      st.className = 'field-hint text-ok';
    } else {
      st.textContent = '注册失败：快捷键格式不正确，或已被其他程序占用（换个组合试试）';
      st.className = 'field-hint text-err';
    }
  }

  function bindGeneral() {
    for (const b of qsa('.theme-opt')) {
      b.addEventListener('click', async () => {
        if (!state || state.config.theme === b.dataset.themeSet) return;
        await call(api.configSet('theme', b.dataset.themeSet));
      });
    }
    $('opacityRange').addEventListener('input', () => {
      const v = Number($('opacityRange').value);
      $('opacityVal').textContent = `${v}%`;
      if (ui.opacityTimer) clearTimeout(ui.opacityTimer);
      ui.opacityTimer = setTimeout(() => {
        ui.opacityTimer = null;
        call(api.configSet('opacity', v / 100), { silent: true });
      }, 110);
    });
    $('tgTop').addEventListener('change', (e) => call(api.configSet('alwaysOnTop', e.target.checked)));
    $('tgAutoLaunch').addEventListener('change', (e) => call(api.configSet('autoLaunch', e.target.checked)));
    $('tgReminders').addEventListener('change', (e) => call(api.configSet('reminders', e.target.checked)));
    $('tgShortcut').addEventListener('change', (e) => call(api.configSet('shortcutEnabled', e.target.checked)));
    $('btnSaveShortcut').addEventListener('click', async () => {
      const val = $('shortcutInput').value.trim();
      if (!val) {
        showToast('请先输入快捷键组合，例如 CommandOrControl+Alt+T', 'error');
        $('shortcutInput').focus();
        return;
      }
      const res = await call(api.configSet('shortcut', val));
      if (!res.ok) return;
      delete $('shortcutInput').dataset.dirty;
      renderGeneral();
      if (state.config.shortcutEnabled) {
        if (state.runtime.shortcutRegistered) showToast(`快捷键已生效：${state.config.shortcut}`, 'success');
        else showToast('快捷键注册失败：格式无效或已被其他程序占用', 'error', 4200);
      } else {
        showToast('已保存，但全局快捷键目前是关闭状态', 'info');
      }
    });
  }

  // ---------------------------------------------------------------------
  // Dida page
  // ---------------------------------------------------------------------
  function didaStatusInfo() {
    const d = state.dida;
    if (d.authPending) {
      return { cls: 'busy', title: '等待授权…', parts: ['请在浏览器里完成授权，完成后会自动回到浮光。'] };
    }
    if (d.connected) {
      const parts = [];
      parts.push(d.syncing ? '正在刷新任务…' : `上次刷新 ${d.lastSyncAt ? fmtDateTime(d.lastSyncAt) : '尚未刷新'}`);
      if (d.lastSyncAt) parts.push(`共 ${d.totalTasks} 项待办：显示 ${d.visibleCount} 项，隐藏 ${d.hiddenCount} 项`);
      if (d.tokenExpiresAt) {
        const e = new Date(d.tokenExpiresAt);
        parts.push(`授权有效期至 ${e.getFullYear()}年${e.getMonth() + 1}月${e.getDate()}日`);
      }
      if (d.authMode === 'token') parts.push('API 口令登录');
      const info = { cls: 'ok', title: d.authMode === 'token' ? '已连接滴答清单（API 口令）' : '已连接滴答清单', parts, error: d.lastError || null };
      return info;
    }
    if (d.hasToken || d.needsAuth) {
      const byToken = d.authMode === 'token';
      return {
        cls: 'err',
        title: d.needsAuth ? (byToken ? 'API 口令已失效，请重新登录' : '授权已失效，需要重新授权') : '未连接滴答清单',
        parts: [d.lastError || (byToken ? '请重新粘贴一个有效的 API 口令，或点上方「断开连接」后重新登录。' : '请重新粘贴 API 口令，或点「重新授权」重新登录滴答清单。')],
        error: d.lastError && !d.needsAuth ? d.lastError : null,
      };
    }
    return {
      cls: '',
      title: '未连接滴答清单',
      parts: ['用上面「方式一」粘贴 API 口令即可直接登录（推荐，免申请应用）；也可以填「方式二」的应用凭据走 OAuth 授权。'],
    };
  }

  function renderDida() {
    const d = state.dida;
    const cfg = state.config.dida;
    const info = didaStatusInfo();
    $('didaDot').className = `status-dot ${info.cls}`.trim();
    $('didaStatusTitle').textContent = info.title;
    const sub = $('didaStatusSub');
    sub.textContent = '';
    info.parts.forEach((p, i) => {
      if (i > 0) sub.append(h('span', { class: 'sep' }, '·'));
      sub.append(document.createTextNode(p));
    });
    if (info.error) sub.append(h('span', { class: 'text-err' }, `（${info.error}）`));

    const btnRefresh = $('btnDidaRefresh');
    btnRefresh.disabled = !d.connected || d.syncing || d.authPending;
    btnRefresh.textContent = d.syncing ? '刷新中…' : '立即刷新';
    $('btnDidaReauth').hidden = !(d.hasCredentials || d.hasToken);
    $('btnDidaDisconnect').hidden = !(d.hasToken || d.connected);

    $('didaAuthBanner').hidden = !d.authPending;
    $('btnDidaCopyUrl').disabled = !ui.didaAuthUrl;
    $('btnDidaOpenUrl').disabled = !ui.didaAuthUrl;

    for (const b of qsa('#didaRegionSeg button')) b.classList.toggle('active', b.dataset.value === cfg.region);
    setValue($('didaClientId'), cfg.clientId);
    setValue($('didaRedirect'), cfg.redirectUri);
    const secret = $('didaClientSecret');
    if (secret.dataset.dirty !== '1') secret.value = '';
    secret.placeholder = d.hasClientSecret ? '已保存（留空保持不变）' : '在开发者中心创建应用后获得';
    $('didaSecretHint').textContent = d.hasClientSecret
      ? `Client Secret 已加密保存在本机${state.secureStorage ? '（系统加密存储）' : ''}。要更换时直接输入新的 Secret 再保存。`
      : '还没有保存 Client Secret。';
    $('didaDevUrl').textContent = DEV_URL[cfg.region];
    $('didaRedirectEcho').textContent = cfg.redirectUri;
    setSelectValue($('didaRefreshSel'), cfg.autoRefreshMin);

    // 方式一：API 口令直接登录
    const tok = $('didaToken');
    if (tok) {
      tok.placeholder = d.hasToken ? '已连接（粘贴新的 API 口令可覆盖）' : '粘贴从滴答清单网页版复制的 API 口令';
      const th = $('didaTokenHint');
      if (d.hasToken && d.authMode === 'token') {
        th.textContent = `当前已用 API 口令连接，口令加密保存在本机${state.secureStorage ? '（系统加密存储）' : ''}。要更换时粘贴新的口令，再点「用口令直接登录」。`;
        th.className = 'field-hint text-ok';
      } else if (d.hasToken) {
        th.textContent = '当前是通过 OAuth 授权连接的；用 API 口令登录会切换成口令方式并覆盖现有授权。';
        th.className = 'field-hint';
      } else {
        th.textContent = '还没有连接。口令只保存在这台电脑上，不会上传到别处。';
        th.className = 'field-hint';
      }
    }
  }

  function collectDidaForm(overrides = {}) {
    return {
      region: overrides.region || state.config.dida.region,
      clientId: $('didaClientId').value.trim(),
      redirectUri: $('didaRedirect').value.trim(),
      clientSecret: $('didaClientSecret').value,
    };
  }

  async function saveDidaCreds(overrides = {}) {
    const payload = collectDidaForm(overrides);
    if (!payload.clientId) {
      showToast('请填写 Client ID', 'error');
      $('didaClientId').focus();
      return false;
    }
    const res = await call(api.dida.saveCredentials(payload));
    if (!res.ok) return false;
    $('didaClientSecret').value = '';
    clearDirty($('didaClientSecret').closest('.card'));
    return true;
  }

  async function didaAuthorizeFlow() {
    const clientId = $('didaClientId').value.trim();
    const hasSecret = state.dida.hasClientSecret || $('didaClientSecret').value.trim() !== '';
    if (!clientId) {
      showToast('请先填写 Client ID', 'error');
      $('didaClientId').focus();
      return;
    }
    if (!hasSecret) {
      showToast('请先填写 Client Secret', 'error');
      $('didaClientSecret').focus();
      return;
    }
    const res = await call(api.dida.authorize());
    if (!res.ok) return;
    ui.didaAuthUrl = res.authUrl || '';
    if (res.toast) showToast(res.toast, 'info', 3600);
  }

  /** 用滴答清单网页版生成的 API 口令直接登录（不用申请开发者应用） */
  async function didaTokenLoginFlow() {
    const input = $('didaToken');
    const out = $('didaTokenResult');
    const raw = input.value.trim();
    if (!raw) {
      showToast('请先粘贴滴答清单网页版里的 API 口令', 'error', 2600);
      input.focus();
      return;
    }
    if (ui.didaTokenBusy) return;
    ui.didaTokenBusy = true;
    const btn = $('btnDidaTokenLogin');
    const prev = btn.textContent;
    btn.disabled = true;
    btn.textContent = '正在验证口令…';
    out.textContent = '';
    out.className = 'field-hint';
    const res = await call(api.dida.tokenLogin({ token: raw, region: state ? state.config.dida.region : 'cn' }), { silent: true });
    ui.didaTokenBusy = false;
    btn.disabled = false;
    btn.textContent = prev;
    if (res.ok) {
      input.value = '';
      ui.didaAuthUrl = '';
      if (res.toast) showToast(res.toast, 'success', 4000);
    } else {
      out.textContent = res.error || '登录失败';
      out.className = 'field-hint text-err';
      showToast(res.error || '登录失败', 'error', 4200);
    }
  }

  function bindDida() {
    for (const b of qsa('#didaRegionSeg button')) {
      b.addEventListener('click', async () => {
        if (!state || b.dataset.value === state.config.dida.region) return;
        let res;
        if (!$('didaClientId').value.trim()) {
          // 还没填 OAuth 应用凭据时，直接切换账号版本（例如改用 API 口令登录国际版）
          res = await call(api.configSet('dida.region', b.dataset.value));
        } else {
          res = await saveDidaCreds({ region: b.dataset.value });
        }
        if (res && res.ok !== false) showToast(b.dataset.value === 'intl' ? '已切换到 TickTick 国际版' : '已切换到滴答清单国内版', 'success', 2200);
      });
    }
    $('btnDidaTokenLogin').addEventListener('click', didaTokenLoginFlow);
    $('didaToken').addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        didaTokenLoginFlow();
      }
    });
    $('btnDidaOpenWeb').addEventListener('click', async () => {
      const res = await call(api.dida.openWeb());
      if (!res.ok) showToast(res.error || '无法打开浏览器', 'error', 2400);
    });
    $('btnDidaSave').addEventListener('click', async () => {
      const ok = await saveDidaCreds();
      if (ok) showToast('凭据已保存', 'success', 2000);
    });
    $('btnDidaSaveAuth').addEventListener('click', async () => {
      const ok = await saveDidaCreds();
      if (!ok) return;
      await didaAuthorizeFlow();
    });
    $('btnDidaReauth').addEventListener('click', didaAuthorizeFlow);
    $('btnDidaRefresh').addEventListener('click', async () => {
      const res = await call(api.dida.syncNow());
      if (res.ok && res.toast) showToast(res.toast, 'success', 3200);
    });
    $('btnDidaDisconnect').addEventListener('click', async () => {
      if (!window.confirm('确定断开滴答清单吗？浮窗里来自滴答清单的任务会被清除，但不会影响滴答清单里的数据。')) return;
      ui.didaAuthUrl = '';
      const res = await call(api.dida.disconnect());
      if (res.ok && res.toast) showToast(res.toast, 'success', 3400);
    });
    $('btnCopyDidaRedirect').addEventListener('click', async () => {
      await api.copyText(state.config.dida.redirectUri);
      showToast('回调地址已复制', 'success', 1800);
    });
    $('btnDidaCopyUrl').addEventListener('click', async () => {
      if (!ui.didaAuthUrl) return;
      await api.copyText(ui.didaAuthUrl);
      showToast('授权链接已复制，粘贴到浏览器打开即可', 'success', 2400);
    });
    $('btnDidaOpenUrl').addEventListener('click', () => {
      // Re-run authorize to reopen the browser with a fresh URL (old state may expire).
      didaAuthorizeFlow();
    });
    $('btnDidaCancelAuth').addEventListener('click', async () => {
      ui.didaAuthUrl = '';
      await api.dida.cancelAuth();
      showToast('已取消授权', 'info', 1800);
    });
    $('btnDidaPasteSubmit').addEventListener('click', async () => {
      const input = $('didaPasteInput');
      const raw = input.value.trim();
      if (!raw) {
        showToast('请先粘贴回调链接或 code', 'error');
        input.focus();
        return;
      }
      const res = await call(api.dida.submitCallback(raw));
      if (res.ok) {
        input.value = '';
        ui.didaAuthUrl = '';
        if (res.toast) showToast(res.toast, 'success', 3800);
      }
    });
    $('didaPasteInput').addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        $('btnDidaPasteSubmit').click();
      }
    });
    $('didaRefreshSel').addEventListener('change', (e) => {
      call(api.configSet('dida.autoRefreshMin', Number(e.target.value)));
    });
  }

  // ---------------------------------------------------------------------
  // Filter page
  // ---------------------------------------------------------------------
  const CHIP_KEYS = [
    ['excludeKeywords', 'chipsExcludeKeywords', 'exclude'],
    ['includeKeywords', 'chipsIncludeKeywords', 'include'],
    ['excludeTags', 'chipsExcludeTags', 'exclude'],
    ['includeTags', 'chipsIncludeTags', 'include'],
  ];

  function listCounts() {
    const counts = {};
    if (ui.preview && Array.isArray(ui.preview.items)) {
      for (const it of ui.preview.items) counts[it.listId] = (counts[it.listId] || 0) + 1;
    }
    return counts;
  }

  function renderProjectChips() {
    const f = state.config.filter;
    const wrap = $('filterProjects');
    wrap.textContent = '';
    const lists = state.dida.lists || [];
    if (!lists.length) {
      wrap.append(h('div', { class: 'field-hint' }, '还没有清单数据。连接滴答清单并刷新后，这里会列出你的清单。'));
      return;
    }
    const counts = listCounts();
    for (const l of lists) {
      const selected = f.projects.includes(l.id);
      const mode = f.projectMode;
      let tip;
      if (mode === 'exclude') tip = selected ? '点击取消隐藏这个清单' : '点击隐藏这个清单';
      else tip = selected ? '点击取消选中' : '点击只显示这个清单';
      const b = h(
        'button',
        {
          class: `list-chip ${mode}${selected ? ' selected' : ''}`,
          title: tip,
          dataset: { listId: l.id },
          onclick: () => toggleProject(l.id),
        },
        (() => {
          const d = h('span', { class: 'dot' });
          d.style.background = l.color || '#8A8F98';
          return d;
        })(),
        h('span', { class: 'name' }, l.name),
        h('span', { class: 'cnt' }, String(counts[l.id] || 0)),
        h('span', { class: 'tick' }, '✓'),
      );
      wrap.append(b);
    }
  }

  function renderChips() {
    const f = state.config.filter;
    for (const [key, containerId, tone] of CHIP_KEYS) {
      const box = $(containerId);
      box.textContent = '';
      for (const val of f[key] || []) {
        box.append(
          h(
            'span',
            { class: `chip ${tone}` },
            h('span', {}, key.endsWith('Tags') ? `#${val}` : val),
            h('button', { class: 'chip-x', title: '移除', 'aria-label': `移除 ${val}`, onclick: () => removeChip(key, val) }, '×'),
          ),
        );
      }
    }
  }

  function renderFilter() {
    if (!state) return;
    const f = state.config.filter;
    for (const b of qsa('#filterModeSeg button')) b.classList.toggle('active', b.dataset.value === f.projectMode);
    $('filterProjectDesc').textContent =
      f.projectMode === 'exclude'
        ? '勾选的清单不会出现在浮窗里。适合把「生活」「购物」「习惯」这类清单勾掉，只留工作。'
        : '只显示勾选的清单，其余全部隐藏。适合只把「工作」「项目」这些清单放上桌面。';
    renderProjectChips();
    const hint = $('filterProjectsHint');
    const lists = state.dida.lists || [];
    if (!lists.length) hint.textContent = '提示：在「滴答清单」页连接并刷新后，这里会列出你的清单。';
    else if (f.projectMode === 'include' && f.projects.length === 0) hint.textContent = '当前一个清单都没勾选：滴答清单的任务全部不会显示。请勾选要放上桌面的工作清单。';
    else if (f.projectMode === 'exclude' && f.projects.length === 0) hint.textContent = '当前没有隐藏任何清单：滴答清单的任务（经过下面的关键词 / 标签规则后）都会显示。';
    else if (f.projectMode === 'include') hint.textContent = `只显示勾选的 ${f.projects.length} 个清单里的任务。`;
    else hint.textContent = `已隐藏 ${f.projects.length} 个清单。`;
    renderChips();
    setChecked($('tgHideUndated'), f.hideUndated);
    renderPreview();
  }

  async function updateFilter(patch) {
    if (!state) return;
    const next = { ...state.config.filter, ...patch };
    state.config.filter = next; // optimistic, so controls feel instant
    renderFilter();
    refreshPreview();
    const res = await call(api.configSet('filter', next), { silent: true });
    if (!res.ok) showToast(res.error || '保存筛选规则失败', 'error', 3600);
  }

  function toggleProject(id) {
    if (!state) return;
    const cur = state.config.filter.projects || [];
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    updateFilter({ projects: next });
  }

  function removeChip(key, val) {
    const cur = state.config.filter[key] || [];
    updateFilter({ [key]: cur.filter((x) => x !== val) });
  }

  function commitChipInput(input) {
    if (!state) return;
    const key = input.dataset.key;
    const raw = input.value;
    if (!key || !raw.trim()) {
      input.value = '';
      return;
    }
    const items = raw
      .split(/[,，;；\n]+/)
      .map((s) => s.trim().replace(key.endsWith('Tags') ? /^#+/ : /^$/, ''))
      .filter(Boolean);
    input.value = '';
    if (!items.length) return;
    const cur = state.config.filter[key] || [];
    const next = [...cur];
    for (const it of items) {
      if (!next.some((x) => x.toLowerCase() === it.toLowerCase())) next.push(it);
    }
    if (next.length !== cur.length) updateFilter({ [key]: next });
  }

  function refreshPreview() {
    if (ui.previewTimer) clearTimeout(ui.previewTimer);
    ui.previewTimer = setTimeout(async () => {
      ui.previewTimer = null;
      if (!state) return;
      const seq = ++ui.previewSeq;
      const rules = state.config.filter;
      let res;
      try {
        res = await api.filterPreview(rules);
      } catch {
        return;
      }
      if (seq !== ui.previewSeq || !res || !res.ok) return;
      ui.preview = res;
      renderPreview();
      renderProjectChips();
      const f = state.config.filter;
      const hint = $('filterProjectsHint');
      if ((state.dida.lists || []).length) {
        if (f.projectMode === 'include' && f.projects.length === 0) hint.textContent = '当前一个清单都没勾选：滴答清单的任务全部不会显示。请勾选要放上桌面的工作清单。';
        else if (f.projectMode === 'exclude' && f.projects.length === 0) hint.textContent = '当前没有隐藏任何清单：滴答清单的任务（经过下面的关键词 / 标签规则后）都会显示。';
        else if (f.projectMode === 'include') hint.textContent = `只显示勾选的 ${f.projects.length} 个清单里的任务。`;
        else hint.textContent = `已隐藏 ${f.projects.length} 个清单。`;
      }
    }, 90);
  }

  function renderPreview() {
    const box = $('previewList');
    const p = ui.preview;
    box.textContent = '';
    if (!p) {
      $('pvVisible').textContent = '显示 0 项';
      $('pvHidden').textContent = '隐藏 0 项';
      $('pvTotal').textContent = '';
      box.append(h('div', { class: 'preview-empty' }, '正在读取滴答清单任务…'));
      return;
    }
    $('pvVisible').textContent = `显示 ${p.visibleCount} 项`;
    $('pvHidden').textContent = `隐藏 ${p.hiddenCount} 项`;
    $('pvTotal').textContent = `共 ${p.total} 项滴答清单待办`;
    if (!p.items.length) {
      const d = state.dida;
      const tip = d.connected
        ? '滴答清单里还没有未完成的任务（或在「滴答清单」页点「立即刷新」同步一次）。'
        : '还没有从滴答清单拉取到任务。先到「滴答清单」页完成连接并刷新，再回来调整筛选。';
      box.append(h('div', { class: 'preview-empty' }, tip));
      return;
    }
    const sorted = [...p.items].sort((a, b) => Number(b.visible) - Number(a.visible));
    for (const it of sorted) {
      const dot = h('i');
      dot.style.background = it.listColor || '#8A8F98';
      const row = h(
        'div',
        { class: `preview-item${it.visible ? '' : ' is-hidden'}` },
        h('span', { class: 'p-state' }, it.visible ? '显示' : '隐藏'),
        h('span', { class: 'p-title', title: it.title }, it.title),
        h('span', { class: 'p-list', title: it.listName }, dot, h('span', {}, it.listName)),
      );
      if (!it.visible && it.reason) row.append(h('span', { class: 'p-reason', title: it.reason }, it.reason));
      box.append(row);
    }
  }

  function bindFilter() {
    for (const b of qsa('#filterModeSeg button')) {
      b.addEventListener('click', () => {
        if (!state || state.config.filter.projectMode === b.dataset.value) return;
        updateFilter({ projectMode: b.dataset.value });
      });
    }
    for (const input of qsa('.chip-input')) {
      input.addEventListener('keydown', (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter' || e.key === ',' || e.key === '，') {
          e.preventDefault();
          commitChipInput(input);
        } else if (e.key === 'Backspace' && input.value === '') {
          const key = input.dataset.key;
          const cur = state.config.filter[key] || [];
          if (cur.length) updateFilter({ [key]: cur.slice(0, -1) });
        }
      });
      input.addEventListener('blur', () => {
        if (input.value.trim()) commitChipInput(input);
      });
    }
    $('tgHideUndated').addEventListener('change', (e) => updateFilter({ hideUndated: e.target.checked }));
    $('btnResetFilter').addEventListener('click', () => {
      updateFilter({
        projectMode: 'exclude',
        projects: [],
        excludeKeywords: [],
        includeKeywords: [],
        excludeTags: [],
        includeTags: [],
        hideUndated: false,
      });
      showToast('已恢复默认筛选', 'success', 1800);
    });
  }

  // ---------------------------------------------------------------------
  // Sync page
  // ---------------------------------------------------------------------
  function syncStatusInfo() {
    const s = state.sync;
    const label = PROVIDER_LABEL[s.provider] || s.provider;
    if (s.provider === 'off') {
      return { cls: '', title: '未开启同步', parts: ['本地待办只保存在这台电脑。选择一种同步方式后，可以让几台电脑共享同一份工作清单。'] };
    }
    if (s.status === 'syncing' || s.running) {
      return { cls: 'busy', title: `正在同步（${label}）…`, parts: ['正在读取云端并合并本地改动。'] };
    }
    if (s.status === 'ok') {
      return { cls: 'ok', title: `同步正常 · ${label}`, parts: [`上次同步 ${s.lastSyncAt ? fmtDateTime(s.lastSyncAt) : '刚刚'}`] };
    }
    if (s.status === 'error') {
      return { cls: 'err', title: `同步失败 · ${label}`, parts: [s.lastError || '未知错误'], error: true };
    }
    return { cls: 'warn', title: `尚未同步 · ${label}`, parts: ['填好下面的配置，点「保存并测试」通过后再点「立即同步」；之后会自动同步。'] };
  }

  function renderSync() {
    const cfg = state.config;
    const s = cfg.sync;
    const sel = s.provider;
    for (const b of qsa('#providers .provider')) {
      const active = b.dataset.provider === sel;
      b.classList.toggle('active', active);
      b.setAttribute('aria-checked', active ? 'true' : 'false');
    }
    for (const f of qsa('[data-form]')) f.hidden = f.dataset.form !== sel;

    // fill forms (values survive through dirty flags / focus checks)
    if (sel === 'folder') {
      setValue($('folderDir'), s.folder.dir);
    } else if (sel === 'webdav') {
      setValue($('davUrl'), s.webdav.url);
      setValue($('davUser'), s.webdav.username);
      setValue($('davPath'), s.webdav.remotePath);
      setChecked($('davSelfSigned'), s.webdav.allowSelfSigned);
      const pass = $('davPass');
      if (pass.dataset.dirty !== '1') pass.value = '';
      pass.placeholder = state.secrets.webdavPassword ? '已保存（留空保持不变）' : '群晖 DSM 密码';
      $('davPassHint').textContent = state.secrets.webdavPassword
        ? `密码已加密保存在本机${state.secureStorage ? '（系统加密存储）' : ''}；留空表示保持不变。`
        : '';
    } else if (sel === 's3') {
      setValue($('s3Endpoint'), s.s3.endpoint);
      setValue($('s3Region'), s.s3.region);
      setValue($('s3Bucket'), s.s3.bucket);
      setValue($('s3Prefix'), s.s3.prefix);
      setChecked($('s3PathStyle'), s.s3.forcePathStyle);
      const key = $('s3Key');
      const sec = $('s3Secret');
      if (key.dataset.dirty !== '1') key.value = '';
      if (sec.dataset.dirty !== '1') sec.value = '';
      const saved = state.secrets.s3AccessKeyId || state.secrets.s3SecretKey;
      key.placeholder = state.secrets.s3AccessKeyId ? '已保存（留空保持不变）' : '访问密钥 ID';
      sec.placeholder = state.secrets.s3SecretKey ? '已保存（留空保持不变）' : '访问密钥 Secret';
      $('s3SecretHint').textContent = saved
        ? `密钥已加密保存在本机${state.secureStorage ? '（系统加密存储）' : ''}；留空保持不变，输入新的会覆盖已保存的值。`
        : '建议使用只授权该存储桶读写的子账号密钥，不要直接填主账号密钥。';
    } else if (sel === 'gdrive') {
      setValue($('gdClientId'), s.gdrive.clientId);
      setValue($('gdRedirect'), s.gdrive.redirectUri);
      const sec = $('gdClientSecret');
      if (sec.dataset.dirty !== '1') sec.value = '';
      sec.placeholder = state.secrets.gdriveClientSecret ? '已保存（留空保持不变）' : '创建 OAuth 客户端后获得';
      $('gdSecretHint').textContent = state.secrets.gdriveClientSecret
        ? `Client Secret 已加密保存在本机${state.secureStorage ? '（系统加密存储）' : ''}；留空表示保持不变。`
        : '';
      const g = state.sync.gdrive;
      if (g.authPending) {
        $('gdDot').className = 'status-dot busy';
        $('gdStatusTitle').textContent = '等待 Google 授权…';
        $('gdStatusSub').textContent = '请在浏览器里选择账号并同意授权。';
      } else if (g.connected) {
        $('gdDot').className = 'status-dot ok';
        $('gdStatusTitle').textContent = '已授权 Google Drive';
        $('gdStatusSub').textContent = '同步文件位于 Google Drive 根目录：floatdo-sync.json';
      } else {
        $('gdDot').className = 'status-dot';
        $('gdStatusTitle').textContent = '未授权';
        $('gdStatusSub').textContent = '填好 Client ID / Secret 后点「保存并授权」。';
      }
      $('btnGdDisconnect').hidden = !(g.connected || g.hasRefreshToken);
      $('btnGdSaveAuth').textContent = g.connected ? '重新授权' : '保存并授权';
    }

    // status card
    const info = syncStatusInfo();
    $('syncDot').className = `status-dot ${info.cls}`.trim();
    $('syncStatusTitle').textContent = info.title;
    const sub = $('syncStatusSub');
    sub.textContent = '';
    sub.append(document.createTextNode(info.parts[0] || ''));
    if (info.cls === 'err') sub.className = 'status-sub';
    else sub.className = 'status-sub';
    setSelectValue($('syncIntervalSel'), s.intervalMin);
    const btn = $('btnSyncNow');
    btn.disabled = sel === 'off' || state.sync.running;
    btn.textContent = state.sync.running ? '同步中…' : '立即同步';
  }

  function collectProvider(provider) {
    if (provider === 'folder') {
      return { values: { dir: $('folderDir').value.trim() }, secrets: {} };
    }
    if (provider === 'webdav') {
      return {
        values: {
          url: $('davUrl').value.trim(),
          username: $('davUser').value.trim(),
          remotePath: $('davPath').value.trim(),
          allowSelfSigned: $('davSelfSigned').checked,
        },
        secrets: { 'sync.webdav.password': $('davPass').value },
      };
    }
    if (provider === 's3') {
      return {
        values: {
          endpoint: $('s3Endpoint').value.trim(),
          region: $('s3Region').value.trim() || 'auto',
          bucket: $('s3Bucket').value.trim(),
          prefix: $('s3Prefix').value.trim(),
          forcePathStyle: $('s3PathStyle').checked,
        },
        secrets: { 'sync.s3.accessKeyId': $('s3Key').value.trim(), 'sync.s3.secretKey': $('s3Secret').value },
      };
    }
    if (provider === 'gdrive') {
      return {
        values: { clientId: $('gdClientId').value.trim(), redirectUri: $('gdRedirect').value.trim() },
        secrets: { 'sync.gdrive.clientSecret': $('gdClientSecret').value },
      };
    }
    return { values: {}, secrets: {} };
  }

  function setResult(provider, tone, message) {
    const el = $(`res-${provider}`);
    if (!el) return;
    if (!message) {
      el.className = 'result-line';
      el.textContent = '';
      return;
    }
    el.className = `result-line show ${tone}`;
    el.textContent = message;
  }

  function validateProvider(provider, values) {
    if (provider === 'folder' && !values.dir) return '请填写或选择同步文件夹';
    if (provider === 'webdav') {
      if (!values.url) return '请填写 WebDAV 服务器地址';
      if (!/^https?:\/\//i.test(values.url)) return '服务器地址需要以 http:// 或 https:// 开头';
      if (!values.username) return '请填写用户名';
      if (!values.remotePath) return '请填写远程文件路径，例如 /home/floatdo/floatdo-sync.json';
    }
    if (provider === 's3') {
      if (!values.bucket) return '请填写存储桶（Bucket）名称';
      const hasSaved = state.secrets.s3AccessKeyId && state.secrets.s3SecretKey;
      if (!hasSaved && values.bucket && (!$('s3Key').value.trim() || !$('s3Secret').value)) {
        return '请填写 Access Key ID 与 Secret Access Key';
      }
      if (values.endpoint && !/^https?:\/\//i.test(values.endpoint)) return 'Endpoint 需要以 https:// 或 http:// 开头';
    }
    if (provider === 'gdrive') {
      if (!values.clientId) return '请填写 Google OAuth Client ID';
    }
    return null;
  }

  function clearProviderDirty(provider) {
    const form = document.querySelector(`[data-form="${provider}"]`);
    if (!form) return;
    for (const el of qsa('input, select, textarea', form)) {
      delete el.dataset.dirty;
      if (el.type === 'password') el.value = '';
    }
  }

  async function saveProvider(provider, { test = true } = {}) {
    const { values, secrets } = collectProvider(provider);
    const err = validateProvider(provider, values);
    if (err) {
      setResult(provider, 'err', err);
      showToast(err, 'error', 3600);
      return false;
    }
    setResult(provider, 'busy', '正在保存…');
    let r;
    try {
      r = await api.sync.save(provider, values, secrets);
    } catch (e) {
      r = { ok: false, error: e && e.message ? e.message : String(e) };
    }
    if (!r.ok) {
      setResult(provider, 'err', r.error || '保存失败');
      showToast(r.error || '保存失败', 'error', 4200);
      return false;
    }
    clearProviderDirty(provider);
    if (!test) {
      setResult(provider, '', '');
      return true;
    }
    setResult(provider, 'busy', '配置已保存，正在测试连接…');
    let t;
    try {
      t = await api.sync.test(provider);
    } catch (e) {
      t = { ok: false, error: e && e.message ? e.message : String(e) };
    }
    if (t.ok) {
      setResult(provider, 'ok', `✓ ${t.message}`);
      showToast('连接测试通过', 'success', 2400);
      return true;
    }
    setResult(provider, 'err', `✗ ${t.error || '连接测试失败'}`);
    showToast(t.error || '连接测试失败', 'error', 4800);
    return false;
  }

  async function doSyncNow(providerFirst) {
    if (providerFirst) {
      const ok = await saveProvider(providerFirst, { test: false });
      if (!ok) return;
    }
    let res;
    try {
      res = await api.sync.now();
    } catch (e) {
      res = { ok: false, error: e && e.message ? e.message : String(e) };
    }
    if (!res.ok) {
      showToast(res.error || '同步失败', 'error', 4800);
      return;
    }
    if (res.toast) showToast(res.toast, 'success', 3000);
  }

  async function gdSaveAndAuthorize() {
    const clientId = $('gdClientId').value.trim();
    if (!clientId) {
      showToast('请先填写 Google OAuth Client ID', 'error');
      $('gdClientId').focus();
      return;
    }
    if (!state.secrets.gdriveClientSecret && !$('gdClientSecret').value.trim()) {
      showToast('请填写 Google OAuth Client Secret', 'error');
      $('gdClientSecret').focus();
      return;
    }
    const ok = await saveProvider('gdrive', { test: false });
    if (!ok) return;
    let res;
    try {
      res = await api.sync.gdriveAuthorize();
    } catch (e) {
      res = { ok: false, error: e && e.message ? e.message : String(e) };
    }
    if (!res.ok) {
      showToast(res.error || '无法发起 Google 授权', 'error', 4600);
      return;
    }
    ui.gdAuthUrl = res.authUrl || '';
    if (res.toast) showToast(res.toast, 'info', 3600);
  }

  function bindSync() {
    for (const b of qsa('#providers .provider')) {
      b.addEventListener('click', async () => {
        if (!state || state.config.sync.provider === b.dataset.provider) return;
        await call(api.configSet('sync.provider', b.dataset.provider));
      });
    }
    $('btnFolderPick').addEventListener('click', async () => {
      const res = await call(api.chooseFolder($('folderDir').value.trim()));
      if (res.ok && res.path) {
        const input = $('folderDir');
        input.value = res.path;
        input.dataset.dirty = '1';
      }
    });
    for (const b of qsa('[data-save-test]')) {
      b.addEventListener('click', () => saveProvider(b.dataset.saveTest, { test: true }));
    }
    for (const b of qsa('[data-sync-now]')) {
      b.addEventListener('click', () => doSyncNow(b.dataset.syncNow));
    }
    $('btnSyncNow').addEventListener('click', () => doSyncNow(null));
    $('btnGdSaveAuth').addEventListener('click', gdSaveAndAuthorize);
    $('btnGdDisconnect').addEventListener('click', async () => {
      if (!window.confirm('确定断开 Google Drive 授权吗？云端已同步的文件不会被删除。')) return;
      ui.gdAuthUrl = '';
      const res = await call(api.sync.gdriveDisconnect());
      if (res.ok && res.toast) showToast(res.toast, 'success', 3000);
    });
    $('btnCopyGdRedirect').addEventListener('click', async () => {
      await api.copyText(state.config.sync.gdrive.redirectUri);
      showToast('回调地址已复制', 'success', 1800);
    });
    $('syncIntervalSel').addEventListener('change', (e) => {
      call(api.configSet('sync.intervalMin', Number(e.target.value)));
    });
  }

  // ---------------------------------------------------------------------
  // Team page
  // ---------------------------------------------------------------------
  function currentTeamFormProvider() {
    const sel = $('teamProviderSel');
    const tp = sel && sel.value ? sel.value : 'inherit';
    return tp;
  }

  function teamPathHint() {
    const tp = currentTeamFormProvider();
    const prov = (state.sync && state.sync.provider) || 'off';
    if (tp === 'folder') {
      return '独立共享文件夹：floatdo-team.json 会直接放在所选目录里。同事的电脑选「独立共享文件夹」并填完全相同的路径（如群晖 Drive 共享目录或 \\\\NAS\\共享\\团队）即可互联，与个人多端同步互不干扰。';
    }
    if (tp === 'webdav') {
      return '独立团队 WebDAV：所有成员填同一个服务器地址、账号，以及同一个团队文件远程路径（默认 /floatdo/floatdo-team.json）；首次保存会自动创建上级目录。';
    }
    if (tp === 's3') {
      return '独立团队 S3：所有成员指向同一个 Endpoint / Bucket，并填相同的前缀（默认 team/，会在该前缀下读写 floatdo-team.json）与同一套密钥。';
    }
    if (prov === 'folder') return '跟随多端同步（本地文件夹）。留空 = 团队文件放在与个人同步相同的文件夹；也可填另一个团队共享目录。';
    if (prov === 'webdav') return '跟随多端同步（WebDAV）。填团队文件在服务器上的远程路径，例如 /团队/floatdo-team.json；每位成员都填同一个路径。';
    if (prov === 's3') return '跟随多端同步（S3）。填团队文件的 key 前缀，例如 team/；所有成员要指向同一个 Bucket 与同一个前缀。';
    if (prov === 'gdrive') return '当前个人同步是 Google Drive 直连，暂不支持团队文件；请改用「独立共享文件夹」或独立 WebDAV / S3。';
    return '个人多端同步当前是「关闭」状态。若不想配置个人同步，建议把上面「团队存储方式」改为「独立共享文件夹」直接选科室共享目录。';
  }

  function syncTeamProviderUI() {
    const t = (state && state.team) || {};
    const tp = currentTeamFormProvider();
    if ($('teamWebdavFields')) $('teamWebdavFields').hidden = tp !== 'webdav';
    if ($('teamS3Fields')) $('teamS3Fields').hidden = tp !== 's3';
    if ($('btnTeamPathPick')) $('btnTeamPathPick').hidden = tp !== 'folder';
    const prov = (state.sync && state.sync.provider) || 'off';
    const label = $('teamPathLabel');
    const inp = $('teamPath');
    if (tp === 'folder') {
      label.textContent = '团队共享文件夹';
      inp.placeholder = '\\\\NAS\\科室共享\\浮光团队 或 D:\\团队同步\\科室';
    } else if (tp === 'webdav' || (tp === 'inherit' && prov === 'webdav')) {
      label.textContent = '团队文件远程路径（WebDAV）';
      inp.placeholder = '/团队/floatdo-team.json';
    } else if (tp === 's3' || (tp === 'inherit' && prov === 's3')) {
      label.textContent = '团队文件 key 前缀（S3）';
      inp.placeholder = 'team/';
    } else {
      label.textContent = '团队文件位置（可选）';
      inp.placeholder = '（留空 = 使用默认团队文件路径）';
    }
    if ($('teamPathHint')) $('teamPathHint').textContent = teamPathHint();
  }

  function renderTeam() {
    if (!state || !state.team) return;
    const t = state.team;
    if ($('tpOptWebdav')) $('tpOptWebdav').hidden = !api.lite;
    if ($('tpOptS3')) $('tpOptS3').hidden = !api.lite;
    setChecked($('tgTeam'), t.enabled);
    setValue($('teamName'), t.myName || '');
    setValue($('teamPath'), t.path || '');
    const tp = t.teamProvider || 'inherit';
    if ($('teamProviderSel') && document.activeElement !== $('teamProviderSel') && $('teamProviderSel').dataset.dirty !== '1') {
      $('teamProviderSel').value = (!api.lite && tp !== 'folder') ? 'inherit' : tp;
    }
    const tw = t.webdav || {};
    setValue($('twUrl'), tw.url || '');
    setValue($('twUser'), tw.username || '');
    setChecked($('twInsecure'), !!tw.allowSelfSigned);
    if ($('twPassHint')) $('twPassHint').textContent = tw.hasPassword ? '已保存密码；输入新密码并保存可覆盖，留空保持不变。' : '尚未设置密码；将用系统加密保存在本机。';
    if ($('twPass') && $('twPass').dataset.dirty !== '1') $('twPass').placeholder = tw.hasPassword ? '已保存（留空不修改）' : '请输入密码';
    const ts = t.s3 || {};
    setValue($('tsEndpoint'), ts.endpoint || '');
    setValue($('tsRegion'), ts.region || 'auto');
    setValue($('tsBucket'), ts.bucket || '');
    setChecked($('tsForcePath'), !!ts.forcePathStyle);
    if ($('tsAk') && $('tsAk').dataset.dirty !== '1') $('tsAk').placeholder = ts.hasAccessKeyId ? '已保存（留空不修改）' : '请输入 Access Key ID';
    if ($('tsSk') && $('tsSk').dataset.dirty !== '1') $('tsSk').placeholder = ts.hasSecretKey ? '已保存（留空不修改）' : '请输入 Secret Key';

    const sel = $('teamIntervalSel');
    if (!Array.from(sel.options).some((o) => o.value === String(t.intervalMin))) {
      const o = document.createElement('option');
      o.value = String(t.intervalMin);
      o.textContent = `${t.intervalMin} 分钟`;
      sel.append(o);
    }
    sel.value = String(t.intervalMin || 5);
    syncTeamProviderUI();

    let st = '';
    let cls = 'text-muted';
    if (!t.enabled) st = '团队协作未开启。';
    else if (t.status === 'syncing' || t.running) st = '团队同步中…';
    else if (t.lastError) {
      st = `团队同步失败：${t.lastError}`;
      cls = 'text-err';
    } else if (t.lastSyncAt) {
      st = `团队同步正常 · 上次 ${fmtDateTime(t.lastSyncAt)} · 派给我 ${t.stats.toMe} 条 / 我派出 ${t.stats.byMe} 条`;
      cls = 'text-ok';
    } else st = '尚未同步：填好名字后点「立即同步」。';
    const sr = $('teamResult');
    sr.textContent = st;
    sr.className = `field-hint ${cls}`;

    const dl = $('teamMembers');
    dl.textContent = '';
    for (const m of t.members || []) {
      if (m === t.myName) continue;
      const o = document.createElement('option');
      o.value = m;
      dl.append(o);
    }

    const wrap = $('teamList');
    wrap.textContent = '';
    const list = t.dispatches || [];
    if (!list.length) {
      wrap.append(h('div', { class: 'field-hint text-muted' }, '还没有团队派发。在上面「发布派发」一条，或者等同事同步过来。'));
      return;
    }
    for (const d of list) {
      const mine = !!t.myName && d.from === t.myName;
      const toMe = !!t.myName && d.assignee === t.myName;
      const row = h('div', { class: `team-item${d.status === 'done' ? ' done' : ''}` });
      const main = h('div', { class: 'team-main' });
      const line1 = h('div', { class: 'team-title-row' });
      line1.append(h('span', { class: `team-state ${d.status === 'done' ? 'done' : 'open'}` }, d.status === 'done' ? '已完成' : '待处理'));
      line1.append(h('span', { class: 'team-item-title' }, d.title));
      main.append(line1);
      const bits = [`派给 ${d.assignee || '（未指定）'}`];
      if (d.from) bits.push(`来自 ${d.from}`);
      if (d.due) bits.push(`截止 ${d.due}`);
      if (d.priority >= 2) bits.push(d.priority >= 3 ? '高优先级' : '中优先级');
      if (d.status === 'done' && d.doneAt) bits.push(`${fmtDateTime(d.doneAt)} 完成`);
      bits.push(mine ? '我发布的' : toMe ? '派给我的' : '团队动态');
      main.append(h('div', { class: 'team-meta' }, bits.join(' · ')));
      row.append(main);

      const acts = h('div', { class: 'team-acts' });
      if (toMe && d.status === 'open') {
        acts.append(
          h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => { const r = await call(api.team.completeDispatch(d.id, true)); if (r.ok) showToast('已标记完成', 'success', 1800); } }, '标记完成'),
        );
      }
      if (toMe && d.status === 'done') {
        acts.append(
          h('button', { class: 'btn btn-ghost btn-sm', onclick: async () => { const r = await call(api.team.completeDispatch(d.id, false)); if (r.ok) showToast('已重新打开', 'success', 1800); } }, '重新打开'),
        );
      }
      if (mine) {
        acts.append(
          h('button', { class: 'btn btn-ghost btn-sm danger-ghost', onclick: async () => { if (!window.confirm(`撤回派发给 ${d.assignee} 的任务「${d.title}」？`)) return; const r = await call(api.team.deleteDispatch(d.id)); if (r.ok && r.toast) showToast(r.toast, 'success', 2000); } }, '撤回'),
        );
      }
      if (acts.childNodes.length) row.append(acts);
      wrap.append(row);
    }
  }

  function collectTeamForm() {
    const provider = currentTeamFormProvider();
    const v = {
      enabled: $('tgTeam').checked,
      myName: $('teamName').value.trim(),
      path: $('teamPath').value.trim(),
      intervalMin: Number($('teamIntervalSel').value) || 5,
      provider: api.lite ? provider : (provider === 'folder' ? 'folder' : 'inherit'),
    };
    if (api.lite) {
      v.webdav = {
        url: $('twUrl').value.trim(),
        username: $('twUser').value.trim(),
        allowSelfSigned: $('twInsecure').checked,
      };
      v.s3 = {
        endpoint: $('tsEndpoint').value.trim(),
        region: $('tsRegion').value.trim() || 'auto',
        bucket: $('tsBucket').value.trim(),
        forcePathStyle: $('tsForcePath').checked,
      };
      v.secrets = {
        webdavPassword: $('twPass').value,
        s3AccessKeyId: $('tsAk').value,
        s3SecretKey: $('tsSk').value,
      };
    }
    return v;
  }

  async function saveTeam({ silent = false } = {}) {
    const v = collectTeamForm();
    if (v.enabled && !v.myName) {
      showToast('请先填写「我的名字」', 'error');
      $('teamName').focus();
      return { ok: false };
    }
    if (v.enabled && v.provider === 'folder' && !v.path) {
      showToast('请选择团队共享文件夹', 'error');
      $('teamPath').focus();
      return { ok: false };
    }
    if (v.provider === 'webdav') {
      const url = $('twUrl').value.trim();
      if (url && !/^https?:\/\//i.test(url)) {
        showToast('团队 WebDAV 地址需以 http:// 或 https:// 开头', 'error');
        return { ok: false };
      }
    }
    const r = await call(api.team.save(v), { silent });
    if (!r.ok) return r;
    for (const id of ['teamName', 'teamPath', 'teamProviderSel', 'twUrl', 'twUser', 'tsEndpoint', 'tsRegion', 'tsBucket']) {
      if ($(id)) delete $(id).dataset.dirty;
    }
    if (api.lite) {
      $('twPass').value = '';
      $('tsAk').value = '';
      $('tsSk').value = '';
    }
    if (!silent) showToast('团队协作设置已保存', 'success', 2000);
    return r;
  }

  function bindTeam() {
    $('btnTeamSave').addEventListener('click', () => saveTeam());
    if ($('teamProviderSel')) {
      $('teamProviderSel').addEventListener('change', () => {
        $('teamProviderSel').dataset.dirty = '1';
        syncTeamProviderUI();
      });
    }
    if ($('btnTeamPathPick')) {
      $('btnTeamPathPick').addEventListener('click', async () => {
        const res = await call(api.chooseFolder($('teamPath').value.trim()), { silent: true });
        if (res && res.ok && res.path) {
          const input = $('teamPath');
          input.value = res.path;
          input.dataset.dirty = '1';
        }
      });
    }
    $('btnTeamTest').addEventListener('click', async () => {
      const saved = await saveTeam({ silent: true });
      if (!saved.ok) return;
      const el = $('teamResult');
      el.textContent = '正在测试团队存储…';
      el.className = 'field-hint text-muted';
      const r = await call(api.team.test(), { silent: true });
      if (r.ok) {
        el.textContent = `团队存储可用：${r.message || '可读写'}`;
        el.className = 'field-hint text-ok';
      } else {
        el.textContent = r.error || '测试失败';
        el.className = 'field-hint text-err';
      }
    });
    $('btnTeamSync').addEventListener('click', async () => {
      const saved = await saveTeam({ silent: true });
      if (!saved.ok) return;
      const r = await call(api.team.sync());
      if (r.ok && r.toast) showToast(r.toast, 'success', 2600);
    });
    $('btnDispatchAdd').addEventListener('click', async () => {
      const title = $('dpTitle').value.trim();
      const assignee = $('dpAssignee').value.trim();
      if (!title) {
        showToast('请填写要派发的任务内容', 'error');
        $('dpTitle').focus();
        return;
      }
      if (!assignee) {
        showToast('请填写负责人（同事的名字）', 'error');
        $('dpAssignee').focus();
        return;
      }
      const res = await call(api.team.addDispatch({ title, assignee, due: $('dpDue').value || null, priority: Number($('dpPriority').value) || 0, notes: $('dpNotes') ? $('dpNotes').value.trim() : '' }));
      if (!res.ok) return;
      $('dpTitle').value = '';
      $('dpDue').value = '';
      $('dpPriority').value = '0';
      if ($('dpNotes')) $('dpNotes').value = '';
      if (res.toast) showToast(res.toast, 'success', 2400);
    });
  }

  // ---------------------------------------------------------------------
  // AI page
  // ---------------------------------------------------------------------
  function renderAi() {
    if (!state || !state.ai) return;
    const a = state.ai;
    const presets = a.presets || {};
    const sel = $('aiProvider');
    if (sel.options.length !== Object.keys(presets).length) {
      sel.textContent = '';
      for (const [key, p] of Object.entries(presets)) {
        const o = document.createElement('option');
        o.value = key;
        o.textContent = p.label;
        sel.append(o);
      }
    }
    setSelectValue(sel, a.provider || 'openai');
    setValue($('aiBaseUrl'), a.baseUrl || '');
    setValue($('aiModel'), a.model || '');
    setValue($('aiTranscribeModel'), a.transcribeModel || '');
    const kh = $('aiKeyHint');
    if (a.hasKey) {
      kh.textContent = `API Key 已加密保存在本机${state.secureStorage ? '（系统加密存储）' : ''}；留空表示保持不变，输入新的会覆盖。`;
      kh.className = 'field-hint';
    } else if (a.ready) {
      kh.textContent = '当前是本地服务（localhost），不需要 API Key 也能用。';
      kh.className = 'field-hint text-ok';
    } else {
      kh.textContent = '还没有保存 API Key。';
      kh.className = 'field-hint';
    }
    $('aiApiKey').placeholder = a.hasKey ? '已保存（留空保持不变）' : 'sk-……（Magpie、Ollama 等本地服务可留空）';
    if (!ui.magpieChecked) detectMagpie();
    else renderMagpieBanner();
  }

  const MAGPIE_PROVIDER = 'magpie';

  /** 探测本机是否在运行 Magpie 网关（127.0.0.1:3425） */
  async function detectMagpie() {
    if (ui.magpieChecking) return;
    ui.magpieChecked = true;
    ui.magpieChecking = true;
    let res = null;
    try {
      res = await api.ai.detectMagpie();
    } catch {
      res = null;
    }
    ui.magpieChecking = false;
    ui.magpie = res && res.ok && res.found ? res : null;
    renderMagpieBanner();
  }

  function renderMagpieBanner() {
    const banner = $('magpieBanner');
    if (!banner || !state || !state.ai) return;
    const provider = ($('aiProvider') && $('aiProvider').value) || state.ai.provider;
    const m = ui.magpie;
    if (m) {
      banner.hidden = false;
      $('magpieBannerTitle').textContent = `检测到本机正在运行 Magpie${m.version ? ' v' + m.version : ''}`;
      $('magpieBannerText').textContent =
        `网关地址 ${m.baseUrl}：你在 Magpie 里配置好的模型（对话、语音转写等）都可以直接用，不用再填 API Key。` +
        (provider === MAGPIE_PROVIDER ? ' 当前已选择 Magpie，点下方「从端点拉取模型」可重新获取模型列表。' : '');
      $('btnMagpieUse').hidden = provider === MAGPIE_PROVIDER;
    } else if (provider === MAGPIE_PROVIDER) {
      banner.hidden = false;
      $('magpieBannerTitle').textContent = '没有检测到本机 Magpie';
      $('magpieBannerText').textContent =
        '请确认 Magpie 正在运行（默认网关 127.0.0.1:3425）后点「重新检测」。如果你在 Magpie 里改了端口，把上面的接口地址改成实际端口即可。';
      $('btnMagpieUse').hidden = true;
    } else {
      banner.hidden = true;
    }
  }

  /** 一键填入本机 Magpie 并拉取模型（自动选一个对话模型和一个转写模型） */
  async function useMagpie() {
    const m = ui.magpie;
    if (!m) return;
    setSelectValue($('aiProvider'), MAGPIE_PROVIDER);
    setValue($('aiBaseUrl'), m.baseUrl, true);
    delete $('aiBaseUrl').dataset.dirty;
    $('aiResult').textContent = '';
    $('aiFetchResult').textContent = '';
    renderMagpieBanner();
    await fetchAiModels({ autoPick: true, quiet: false });
    if (!ui.aiModels.total) {
      // 没拉到模型时也先把地址填好，让用户能看到并手动点「保存」
      saveAi({ silent: true }).then(() => {}, () => {});
    }
  }

  function fillPick(sel, ids) {
    if (!sel) return;
    sel.textContent = '';
    if (!ids.length) {
      sel.hidden = true;
      return;
    }
    const first = document.createElement('option');
    first.value = '';
    first.textContent = `从列表选择（共 ${ids.length} 个）…`;
    sel.append(first);
    for (const id of ids) {
      const o = document.createElement('option');
      o.value = id;
      o.textContent = id;
      sel.append(o);
    }
    sel.value = '';
    sel.hidden = false;
  }

  /** 从当前填写的端点拉取模型列表：GET {baseUrl}/models（Magpie 会连语音转写模型一起返回） */
  async function fetchAiModels({ autoPick = false, quiet = false } = {}) {
    if (ui.aiFetching) return;
    const f = collectAiForm();
    if (!f.baseUrl) {
      if (!quiet) showToast('请先填写接口地址（Base URL）', 'error', 2600);
      return;
    }
    const out = $('aiFetchResult');
    ui.aiFetching = true;
    out.textContent = '正在从端点拉取模型列表…';
    out.className = 'field-hint text-muted';
    let res;
    try {
      res = await api.ai.listModels({ baseUrl: f.baseUrl, apiKey: f.apiKey, provider: f.provider });
    } catch (e) {
      res = { ok: false, error: e && e.message ? e.message : String(e) };
    }
    ui.aiFetching = false;
    if (!res || !res.ok) {
      out.textContent = (res && res.error) || '拉取模型列表失败';
      out.className = 'field-hint text-err';
      if (!quiet) showToast(out.textContent, 'error', 4200);
      return;
    }
    const chatIds = Array.isArray(res.chat) ? res.chat : [];
    const sttIds = Array.isArray(res.transcription) ? res.transcription : [];
    ui.aiModels = { chat: chatIds, transcription: sttIds, total: Number(res.total) || 0 };

    const dlChat = $('aiModelList');
    dlChat.textContent = '';
    for (const id of chatIds) {
      const o = document.createElement('option');
      o.value = id;
      dlChat.append(o);
    }
    const dlStt = $('aiTranscribeList');
    dlStt.textContent = '';
    for (const id of sttIds) {
      const o = document.createElement('option');
      o.value = id;
      dlStt.append(o);
    }
    fillPick($('aiModelPick'), chatIds);
    fillPick($('aiTranscribePick'), sttIds);

    if (chatIds.length && (autoPick || !$('aiModel').value.trim())) setValue($('aiModel'), chatIds[0], true);
    if (sttIds.length && (autoPick || !$('aiTranscribeModel').value.trim())) setValue($('aiTranscribeModel'), sttIds[0], true);

    out.textContent =
      `已拉取 ${ui.aiModels.total} 个模型：对话 ${chatIds.length} 个` +
      (sttIds.length ? `，语音转写 ${sttIds.length} 个（${sttIds.join('、')}）` : '（未发现语音转写模型）');
    out.className = 'field-hint text-ok';
    if (!quiet) showToast('模型列表已更新', 'success', 1800);
  }

  function collectAiForm() {
    return {
      provider: $('aiProvider').value,
      baseUrl: $('aiBaseUrl').value.trim(),
      model: $('aiModel').value.trim(),
      transcribeModel: $('aiTranscribeModel').value.trim(),
      apiKey: $('aiApiKey').value.trim(),
    };
  }

  async function saveAi({ silent = false } = {}) {
    const f = collectAiForm();
    if (!f.baseUrl) {
      showToast('请填写接口地址（Base URL）', 'error');
      $('aiBaseUrl').focus();
      return { ok: false };
    }
    if (!/^https?:\/\//i.test(f.baseUrl)) {
      showToast('接口地址需要以 http:// 或 https:// 开头', 'error');
      $('aiBaseUrl').focus();
      return { ok: false };
    }
    if (!f.model) {
      showToast('请填写模型名称', 'error');
      $('aiModel').focus();
      return { ok: false };
    }
    for (const [k, v] of [['ai.provider', f.provider], ['ai.baseUrl', f.baseUrl], ['ai.model', f.model], ['ai.transcribeModel', f.transcribeModel]]) {
      const r = await call(api.configSet(k, v), { silent });
      if (!r.ok) return r;
    }
    if (f.apiKey) {
      const r = await call(api.secretSet('ai.apiKey', f.apiKey), { silent });
      if (!r.ok) return r;
    }
    for (const id of ['aiBaseUrl', 'aiModel', 'aiTranscribeModel', 'aiApiKey']) delete $(id).dataset.dirty;
    $('aiApiKey').value = '';
    if (!silent) showToast('已保存 AI 配置', 'success', 2000);
    return { ok: true };
  }

  function bindAi() {
    $('aiProvider').addEventListener('change', () => {
      const presets = (state && state.ai && state.ai.presets) || {};
      const key = $('aiProvider').value;
      const p = presets[key];
      if (p && p.baseUrl) {
        setValue($('aiBaseUrl'), p.baseUrl, true);
        setValue($('aiModel'), p.model, true);
        setValue($('aiTranscribeModel'), p.transcribeModel || '', true);
        delete $('aiBaseUrl').dataset.dirty;
        delete $('aiModel').dataset.dirty;
        delete $('aiTranscribeModel').dataset.dirty;
        $('aiResult').textContent = '';
        $('aiFetchResult').textContent = '';
        $('aiFetchResult').className = 'field-hint';
      }
      renderMagpieBanner();
      if (key === MAGPIE_PROVIDER) {
        // 选中 Magpie：用探测到的实际地址，顺手把模型列表拉回来并自动挑好模型
        if (ui.magpie) setValue($('aiBaseUrl'), ui.magpie.baseUrl, true);
        if (ui.magpie) {
          fetchAiModels({ autoPick: true, quiet: true }).then(() => {
            if ($('aiFetchResult').classList.contains('text-err')) showToast($('aiFetchResult').textContent, 'error', 3600);
          });
        } else {
          detectMagpie().then(() => {
            if (ui.magpie) {
              setValue($('aiBaseUrl'), ui.magpie.baseUrl, true);
              fetchAiModels({ autoPick: true, quiet: true });
            }
          });
        }
      }
    });
    $('btnAiFetchModels').addEventListener('click', () => fetchAiModels({ autoPick: false, quiet: false }));
    $('btnMagpieUse').addEventListener('click', () => useMagpie());
    $('btnMagpieRecheck').addEventListener('click', () => {
      ui.magpieChecked = false;
      detectMagpie().then(() => {
        if (ui.magpie) showToast(`发现本机 Magpie${ui.magpie.version ? ' v' + ui.magpie.version : ''}`, 'success', 2400);
        else showToast('没有检测到本机 Magpie（默认端口 3425）', 'info', 2600);
      });
    });
    $('aiModelPick').addEventListener('change', (e) => {
      const v = e.target.value;
      if (v) {
        setValue($('aiModel'), v, true);
        delete $('aiModel').dataset.dirty;
      }
    });
    $('aiTranscribePick').addEventListener('change', (e) => {
      const v = e.target.value;
      if (v) {
        setValue($('aiTranscribeModel'), v, true);
        delete $('aiTranscribeModel').dataset.dirty;
      }
    });
    $('btnAiSave').addEventListener('click', () => saveAi());
    $('btnAiTest').addEventListener('click', async () => {
      const el = $('aiResult');
      el.textContent = '正在保存并测试连接…';
      el.className = 'field-hint text-muted';
      const saved = await saveAi({ silent: true });
      if (!saved.ok) {
        el.textContent = '保存失败，请检查填写内容';
        el.className = 'field-hint text-err';
        return;
      }
      const res = await call(api.ai.test(), { silent: true });
      if (res.ok) {
        el.textContent = `连接成功，模型回复「${String(res.reply || '').slice(0, 24)}」`;
        el.className = 'field-hint text-ok';
      } else {
        el.textContent = res.error || '测试失败';
        el.className = 'field-hint text-err';
      }
    });
  }

  // ---------------------------------------------------------------------
  // Modules page（按需激活：这里只是开关，关掉的模块在浮窗 / 设置 / 后台都不出现）
  // ---------------------------------------------------------------------

  function moduleCard(m) {
    const item = h('div', { class: `module-item${m.on ? ' on' : ''}`, dataset: { id: m.id } });
    const nameRow = h('div', { class: 'module-name' }, m.name);
    if (m.kind === 'ext') nameRow.append(h('span', { class: 'module-badge' }, '扩展'));
    if (!m.on) nameRow.append(h('span', { class: 'module-off' }, '已隐藏'));
    item.append(h('div', { class: 'module-main' }, nameRow, h('div', { class: 'module-desc' }, m.desc)));
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = !!m.on;
    input.dataset.moduleToggle = m.id;
    input.setAttribute('aria-label', `启用或关闭「${m.name}」`);
    item.append(
      h('div', { class: 'module-ctl' }, h('label', { class: 'switch' }, input, h('span', { class: 'track' }))),
    );
    return item;
  }

  function renderModules() {
    if (!state || !state.moduleList) return;
    const mods = state.modules || {};
    const baseEl = $('moduleListBase');
    const extEl = $('moduleListExt');
    if (!baseEl || !extEl) return;
    baseEl.textContent = '';
    extEl.textContent = '';
    for (const m of state.moduleList) {
      const on = mods[m.id] !== undefined ? !!mods[m.id] : !!m.on;
      (m.kind === 'ext' ? extEl : baseEl).append(moduleCard({ ...m, on }));
    }
    renderMcpCard(mods);
    const footStamp = $('sideBuildStamp');
    if (footStamp) {
      const rt = (state && state.runtime) || {};
      const stamp = String(rt.buildStamp || '').replace('.', ' ').replace(/^(\d{4})(\d{2})(\d{2}) /, '$1-$2-$3 ');
      footStamp.textContent = `v${rt.version || ''} · ${stamp && stamp !== '' ? '构建 ' + stamp : '开发构建'}`;
    }
    // 关掉的模块：设置页导航里对应入口一起隐藏；如果正停在那一页就退回「常规」
    let currentHidden = false;
    for (const b of qsa('#nav .nav-item')) {
      const mid = b.dataset.module;
      if (!mid) continue;
      const off = mods[mid] !== undefined ? !mods[mid] : false;
      b.hidden = off;
      if (off && b.dataset.tab === ui.tab) currentHidden = true;
    }
    if (currentHidden) setTab('general');
  }

  function renderMcpCard(mods) {
    const card = $('mcpCard');
    if (!card) return;
    const listed = (state.moduleList || []).some((m) => m.id === 'mcp');
    const on = listed && !!mods.mcp;
    card.hidden = !on;
    if (!on) return;
    const m = state.mcp || {};
    setValue($('mcpUrl'), m.url || `http://127.0.0.1:${m.port || 38471}/mcp`);
    setValue($('mcpToken'), m.token || '');
    const st = $('mcpStatus');
    if (st) {
      st.textContent = m.running ? '服务运行中（仅监听 127.0.0.1）' : '服务未运行：请检查端口是否被占用';
      st.className = `field-hint ${m.running ? 'text-ok' : 'text-err'}`;
    }
  }

  function bindModules() {
    const copyBtn = $('btnCopyMcpToken');
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        const v = ($('mcpToken') && $('mcpToken').value) || '';
        if (!v) return;
        await api.copyText(v);
        showToast('已复制 MCP Token', 'success', 2000);
      });
    }
    const copyUrl = $('btnCopyMcpUrl');
    if (copyUrl) {
      copyUrl.addEventListener('click', async () => {
        const v = ($('mcpUrl') && $('mcpUrl').value) || '';
        if (!v) return;
        await api.copyText(v);
        showToast('已复制 MCP 接口地址', 'success', 2000);
      });
    }
    const rotate = $('btnRotateMcpToken');
    if (rotate) {
      rotate.addEventListener('click', async () => {
        if (!window.confirm('重新生成后旧 Token 会立即失效，正在使用它的客户端需要更新配置。继续吗？')) return;
        const res = await call(api.mcp.rotateToken(), { silent: true });
        if (res.ok) showToast(res.toast || '已重新生成 MCP Token', 'success', 2400);
      });
    }
    for (const el of [$('moduleListBase'), $('moduleListExt')]) {
      if (!el) continue;
      el.addEventListener('change', async (e) => {
        const t = e.target;
        if (!t || !t.dataset || !t.dataset.moduleToggle) return;
        const id = t.dataset.moduleToggle;
        const next = !!t.checked;
        const name = String(t.getAttribute('aria-label') || '').replace(/^启用或关闭/, '').replace(/[「」]/g, '');
        t.disabled = true;
        const res = await call(api.configSet(`modules.${id}`, next), { silent: true });
        t.disabled = false;
        if (!res.ok) {
          t.checked = !next;
          showToast(res.error || '操作失败', 'error', 2800);
          return;
        }
        showToast(next ? `已开启「${name}」` : `已关闭「${name}」：入口已隐藏，数据保留`, next ? 'success' : 'info', 2600);
      });
    }
  }

  // ---------------------------------------------------------------------
  // Data page
  // ---------------------------------------------------------------------
  function renderData() {
    const st = state.stats || {};
    $('statLocal').textContent = String(st.localOpen || 0);
    $('statDone').textContent = String(st.localDone || 0);
    $('statDida').textContent = String(st.didaTotal || 0);
    $('statHidden').textContent = String(st.hidden || 0);
    $('secureWarn').hidden = !!state.secureStorage;
    $('dataDir').textContent = state.runtime.dataDir || '';
    $('aboutVersion').textContent = `v${state.runtime.version}`;
  }

  function bindData() {
    $('btnExport').addEventListener('click', async () => {
      const res = await call(api.dataExport());
      if (res.ok && res.toast) showToast(res.toast, 'success', 3000);
    });
    $('btnImport').addEventListener('click', async () => {
      const res = await call(api.dataImport());
      if (res.ok && res.toast) showToast(res.toast, 'success', 3600);
    });
    $('btnClearDone').addEventListener('click', async () => {
      const n = (state.stats && state.stats.localDone) || 0;
      if (!n) {
        showToast('没有已完成的本地待办', 'info', 1800);
        return;
      }
      if (!window.confirm(`确定清除 ${n} 项已完成的本地待办吗？清除后其他设备同步时也会移除。`)) return;
      const res = await call(api.clearCompleted());
      if (res.ok && res.toast) showToast(res.toast, 'success', 2800);
    });
    $('btnCopyDataDir').addEventListener('click', async () => {
      await api.copyText(state.runtime.dataDir || '');
      showToast('数据目录已复制', 'success', 1800);
    });
    $('btnOpenDataDir').addEventListener('click', async () => {
      await call(api.openDataDir());
    });
    $('btnQuit').addEventListener('click', async () => {
      if (!window.confirm('确定完全退出浮光吗？退出后不会再自动刷新滴答清单或同步，直到你再次打开它。')) return;
      await api.quit();
    });
  }

  // ---------------------------------------------------------------------
  // Global events + boot
  // ---------------------------------------------------------------------
  function bindGlobal() {
    for (const b of qsa('#nav .nav-item')) {
      b.addEventListener('click', () => setTab(b.dataset.tab));
    }
    // Track manual edits so background state pushes never overwrite what is being typed.
    document.addEventListener('input', (e) => {
      const t = e.target;
      if (!t || !t.matches) return;
      if (t.matches('input[type="text"], input[type="password"], textarea') && !t.classList.contains('chip-input') && t.id !== 'didaPasteInput') {
        t.dataset.dirty = '1';
      }
    });
  }

  function applyState(s) {
    state = s;
    renderAll();
    if (ui.tab === 'filter') refreshPreview();
    else if (!ui.preview) refreshPreview();
  }

  async function init() {
    bindGlobal();
    bindGeneral();
    bindDida();
    bindFilter();
    bindSync();
    bindTeam();
    bindAi();
    bindModules();
    bindData();
    // 支持从 URL 指定初始页签（轻量版单窗口内导航：settings/index.html?tab=modules）
    let startTab = 'general';
    try {
      const q = new URLSearchParams(window.location.search).get('tab');
      if (q && TABS[q]) startTab = q;
    } catch {
      /* ignore */
    }
    setTab(startTab);

    api.onState((s) => {
      try {
        applyState(s);
      } catch (err) {
        console.error('render failed', err);
      }
    });
    api.onToast((t) => {
      if (t && t.message) showToast(t.message, t.type || 'info', t.duration || 2800);
    });
    api.onNavigate((p) => {
      if (p && p.tab) setTab(p.tab);
    });

    const res = await api.getState();
    if (res && res.ok && res.state) applyState(res.state);
  }

  init();
})();
