'use strict';

/**
 * AI 工作台：OpenAI 兼容的 Chat Completions 客户端 + 提示词构造（纯函数，便于单测）。
 * 用户自带 API Key（保存在本机 safeStorage 里），请求直接发往用户填写的 Base URL，不经过任何中转服务。
 */

const { parseDateStr, todayStr } = require('./util/dates');

/** 本机 Magpie 网关（https://usemagpie.ai）默认地址、端口与调用标识 */
const MAGPIE_DEFAULT_PORT = 3425;
const MAGPIE_DEFAULT_BASE = `http://127.0.0.1:${MAGPIE_DEFAULT_PORT}/v1`;
/** 本机 Magpie 接受任意 key，用它把浮签的调用记在 floatdo 名下（方便在 Magpie 用量里区分） */
const MAGPIE_DEFAULT_KEY = 'magpie-floatdo';

/** 常见 OpenAI 兼容服务预设（设置页用来一键填充 Base URL 与默认模型） */
const AI_PRESETS = {
  magpie: { label: 'Magpie（本机网关 · 推荐）', baseUrl: MAGPIE_DEFAULT_BASE, model: '', transcribeModel: '' },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', transcribeModel: 'whisper-1' },
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat', transcribeModel: '' },
  dashscope: { label: '通义千问（阿里云百炼）', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus', transcribeModel: '' },
  moonshot: { label: 'Kimi（月之暗面）', baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k', transcribeModel: '' },
  zhipu: { label: '智谱 GLM', baseUrl: 'https://open.bigmodel.cn/api/paas/v4', model: 'glm-4-flash', transcribeModel: '' },
  ollama: { label: 'Ollama 本地模型', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b', transcribeModel: '' },
  groq: { label: 'Groq（含 Whisper 转写）', baseUrl: 'https://api.groq.com/openai/v1', model: 'llama-3.3-70b-versatile', transcribeModel: 'whisper-large-v3-turbo' },
  custom: { label: '自定义（OpenAI 兼容）', baseUrl: '', model: '', transcribeModel: '' },
};

class AiError extends Error {
  constructor(message, code = 'ai_error') {
    super(message);
    this.name = 'AiError';
    this.code = code;
  }
}

function normalizeBaseUrl(raw) {
  let u = String(raw == null ? '' : raw).trim();
  if (!u) throw new AiError('请先在「设置 → AI 助手」填写接口地址（Base URL）');
  u = u.replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(u)) throw new AiError('接口地址需要以 http:// 或 https:// 开头');
  return u;
}

function chatCompletionsUrl(baseUrl) {
  const b = normalizeBaseUrl(baseUrl);
  return /\/chat\/completions$/i.test(b) ? b : `${b}/chat/completions`;
}

function parseBaseUrl(raw) {
  try {
    return new URL(normalizeBaseUrl(raw));
  } catch {
    return null;
  }
}

/** 是否指向本机（127.0.0.1 / localhost / ::1）——本机服务通常不需要 API Key */
function isLocalEndpoint(raw) {
  const u = parseBaseUrl(raw);
  if (!u) return false;
  return ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(u.hostname);
}

/** 是否指向本机 Magpie 网关（本机地址 + 默认端口 3425） */
function isMagpieEndpoint(raw) {
  const u = parseBaseUrl(raw);
  if (!u) return false;
  if (!['127.0.0.1', 'localhost', '[::1]', '::1'].includes(u.hostname)) return false;
  return String(u.port || '80') === String(MAGPIE_DEFAULT_PORT);
}

function explainStatus(status, data, text) {
  const detail =
    (data && data.error && (data.error.message || (typeof data.error === 'string' ? data.error : ''))) ||
    (data && data.message) ||
    String(text || '').slice(0, 160);
  if (status === 401 || status === 403) return 'API Key 无效、已过期或没有权限（401/403），请到「设置 → AI 助手」检查';
  if (status === 404) return `接口地址或模型不存在（404）${detail ? '：' + detail : '，请检查 Base URL 和模型名'}`;
  if (status === 429) return '请求太频繁或账户额度不足（429），请稍后重试';
  if (status === 400) return `请求被拒绝（400）${detail ? '：' + detail : '，请检查模型名称是否正确'}`;
  if (status >= 500) return `AI 服务暂时不可用（${status}），请稍后重试`;
  return `AI 请求失败（${status}）${detail ? '：' + detail : ''}`;
}

/** 非 Magpie 的普通端点不会给模型标 kind，用常见命名猜哪些是语音转写模型 */
const TRANSCRIBE_MODEL_RE = /whisper|transcrib|sensevoice|paraformer|speech[-_ ]?to[-_ ]?text|(^|[/_-])asr([/_-]|$)|(^|[/_-])stt([/_-]|$)/i;

function explainModelsFailure(status, data, text) {
  const detail =
    (data && data.error && (data.error.message || (typeof data.error === 'string' ? data.error : ''))) ||
    (data && data.message) ||
    String(text || '').slice(0, 160);
  if (status === 401 || status === 403) return '拉取模型列表被拒绝（401/403）：请检查 API Key 是否正确、是否已保存';
  if (status === 404) return '这个接口地址没有 /models 接口（404）：可以直接手动填写模型名称';
  if (status >= 500) return `模型服务暂时不可用（${status}），请稍后重试`;
  return `拉取模型列表失败（${status}）${detail ? '：' + detail : ''}`;
}

/**
 * 从 OpenAI 兼容端点拉取模型列表：GET {baseUrl}/models。
 * 先尝试 `?kind=all`：Magpie 网关会返回全部种类（对话 / 语音 / 图像…）并带 kind 字段，
 * 这样能区分出对话模型与语音转写模型（kind === 'transcription'）；其它服务通常忽略该参数。
 * @returns {Promise<{models:Array<{id:string,kind:string,owner:string,name:string}>,chat:string[],transcription:string[],total:number}>}
 */
async function listModels({ baseUrl, apiKey, timeoutMs = 15000, fetchImpl } = {}) {
  const doFetch = fetchImpl || globalThis.fetch;
  const b = normalizeBaseUrl(baseUrl);
  const base = b.replace(/\/models$/i, '');
  const headers = { accept: 'application/json' };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const timeout = Math.max(3000, Number(timeoutMs) || 15000);

  async function get(url) {
    let res;
    try {
      const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeout) : undefined;
      res = await doFetch(url, { method: 'GET', headers, signal });
    } catch (err) {
      const name = err && err.name;
      if (name === 'TimeoutError' || name === 'AbortError') {
        throw new AiError(`拉取模型列表超时（${Math.round(timeout / 1000)} 秒）：请确认本地服务已启动，或接口地址可以访问`, 'ai_models_timeout');
      }
      throw new AiError(`无法连接接口地址：请确认服务已启动且 Base URL 正确（${base}）`, 'ai_models_network');
    }
    let text = '';
    try {
      text = await res.text();
    } catch {
      text = '';
    }
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { res, data, text };
  }

  let r = await get(`${base}/models?kind=all`);
  if (!r.res.ok) {
    // 个别服务会对未知查询参数报错，退回不带参数的 /models 再试一次
    const fallback = await get(`${base}/models`);
    if (fallback.res.ok) r = fallback;
    else throw new AiError(explainModelsFailure(r.res.status, r.data, r.text), `ai_models_http_${r.res.status}`);
  }
  const rawList = Array.isArray(r.data)
    ? r.data
    : r.data && (Array.isArray(r.data.data) ? r.data.data : Array.isArray(r.data.models) ? r.data.models : null);
  if (!rawList) throw new AiError('模型列表接口返回了无法识别的内容（需要是 OpenAI 兼容的 GET /models）', 'ai_models_format');

  const seen = new Set();
  const models = [];
  let hasKind = false;
  for (const item of rawList) {
    const obj = typeof item === 'string' ? { id: item } : item && typeof item === 'object' ? item : null;
    if (!obj) continue;
    const id = String(obj.id || obj.name || obj.model || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const rawKind = typeof obj.kind === 'string' && obj.kind ? obj.kind : '';
    if (rawKind) hasKind = true;
    models.push({
      id,
      kind: rawKind || 'chat',
      owner: String(obj.owned_by || obj.owner || obj.provider || ''),
      name: String(obj.display_name || obj.displayName || obj.magpie_label || ''),
    });
  }
  const chat = [];
  const transcription = [];
  for (const m of models) {
    if (m.kind === 'transcription' || (!hasKind && TRANSCRIBE_MODEL_RE.test(m.id))) transcription.push(m.id);
    if (m.kind === 'chat') chat.push(m.id);
  }
  return { models, chat, transcription, total: models.length };
}

async function magpiePortFromSettings() {
  const fs = require('node:fs/promises');
  const os = require('node:os');
  const path = require('node:path');
  const dirs = [];
  if (process.env.XDG_CONFIG_HOME) dirs.push(path.join(process.env.XDG_CONFIG_HOME, 'magpie'));
  try {
    dirs.push(path.join(os.homedir(), '.config', 'magpie'));
  } catch {
    /* ignore */
  }
  for (const dir of dirs) {
    try {
      const raw = JSON.parse(await fs.readFile(path.join(dir, 'settings.json'), 'utf8'));
      const p = Number(raw && raw.port);
      if (Number.isInteger(p) && p > 0 && p < 65536) return p;
    } catch {
      /* try next */
    }
  }
  return 0;
}

/**
 * 探测本机是否正在运行 Magpie 网关：GET http://127.0.0.1:<port>/api/hello → {"name":"magpie","version":…}
 * 端口优先读 Magpie 的 settings.json（~/.config/magpie/settings.json 的 port），否则用默认 3425。
 * 不抛错：没装 / 没启动都返回 { found: false }。
 * @returns {Promise<{found:boolean, version:string, port:number, baseUrl:string}>}
 */
async function detectMagpie({ fetchImpl, timeoutMs = 1500, ports } = {}) {
  const doFetch = fetchImpl || globalThis.fetch;
  const candidates = [];
  const cfgPort = await magpiePortFromSettings();
  const wanted = Array.isArray(ports) && ports.length ? ports : [cfgPort || MAGPIE_DEFAULT_PORT];
  for (const p of [...wanted, cfgPort, MAGPIE_DEFAULT_PORT]) {
    const port = Number(p);
    if (Number.isInteger(port) && port > 0 && port < 65536 && !candidates.includes(port)) candidates.push(port);
  }
  const timeout = Math.max(500, Number(timeoutMs) || 1500);
  for (const port of candidates) {
    try {
      const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeout) : undefined;
      const res = await doFetch(`http://127.0.0.1:${port}/api/hello`, { method: 'GET', headers: { accept: 'application/json' }, signal });
      if (!res.ok) continue;
      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }
      if (data && data.name === 'magpie') {
        return { found: true, version: String(data.version || ''), port, baseUrl: `http://127.0.0.1:${port}/v1` };
      }
    } catch {
      /* 该端口没有 Magpie，继续试下一个 */
    }
  }
  return { found: false, version: '', port: 0, baseUrl: MAGPIE_DEFAULT_BASE };
}

/**
 * 调用 OpenAI 兼容的 /chat/completions（非流式）。
 * @returns {Promise<{content:string, model:string, usage:object|null}>}
 */
async function chat({ baseUrl, apiKey, model, messages, temperature = 0.3, timeoutMs = 60000, maxTokens, fetchImpl } = {}) {
  const doFetch = fetchImpl || globalThis.fetch;
  const url = chatCompletionsUrl(baseUrl);
  const m = String(model == null ? '' : model).trim();
  if (!m) throw new AiError('请先在「设置 → AI 助手」选择或填写模型名称');
  if (!Array.isArray(messages) || !messages.length) throw new AiError('没有可发送的内容');
  const headers = { 'content-type': 'application/json', accept: 'application/json' };
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;
  const payload = { model: m, messages, temperature, stream: false };
  if (maxTokens) payload.max_tokens = maxTokens;

  let res;
  try {
    const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(Math.max(5000, Number(timeoutMs) || 60000)) : undefined;
    res = await doFetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal });
  } catch (err) {
    const name = err && err.name;
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new AiError(`AI 服务响应超时（${Math.round((Number(timeoutMs) || 60000) / 1000)} 秒），请稍后重试或换一个更快的模型`);
    }
    throw new AiError('无法连接 AI 服务：请检查网络和接口地址（Base URL）是否正确');
  }

  let text = '';
  try {
    text = await res.text();
  } catch {
    text = '';
  }
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) throw new AiError(explainStatus(res.status, data, text), `ai_http_${res.status}`);

  const content = data && data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : null;
  if (typeof content !== 'string') throw new AiError('AI 返回了无法识别的内容，请确认接口兼容 OpenAI Chat Completions 格式');
  return { content: content.trim(), usage: (data && data.usage) || null, model: (data && data.model) || m };
}

// ---------------------------------------------------------------------------
// 提示词构造（纯函数）
// ---------------------------------------------------------------------------

const SYSTEM_BASE = '你是「浮签」里的 AI 工作助理，帮助用户管理待办、梳理笔记、安排工作节奏。回答使用简体中文，简洁、具体、可执行，不要空话套话，不要编造不存在的数据。';

const BRIEF_PROMPT =
  '请根据我的待办和笔记，生成一份「今日工作简报」：\n1) 今天最该先做的 3 件事（各用一句话说明理由）；\n2) 逾期或临期的风险；\n3) 一条时间安排建议。\n用简短的 Markdown 列表输出，总字数控制在 260 字以内。';

const WEEKLY_PROMPT =
  '请生成一份「本周工作小结」：\n1) 本周完成情况概览；\n2) 仍未完成、需要关注的事项；\n3) 下周建议重点。\n用简短的 Markdown 列表输出，总字数控制在 300 字以内。';

const BREAKDOWN_SYSTEM =
  '你是任务拆解助手。把用户给出的任务拆成 3~6 个具体、可立即执行的小步骤，每一步都是一个能勾选完成的动作。只输出一个 JSON 数组，不要输出任何解释、前后缀或 Markdown 代码块标记。数组每一项的格式：{"title":"步骤标题（不超过 40 字）","due":"YYYY-MM-DD 或 null","priority":0-3 的整数}。priority 3 最高、0 为普通；due 不确定就填 null。';

const POLISH_SYSTEM =
  '你是笔记整理助手。把用户的笔记整理成结构清晰的 Markdown：第一行是一句话摘要（以「**摘要：**」开头），接着用要点列表（- ）保留原文的事实与细节，能从原文判断出的下一步行动用「- [ ] 」列出。不要编造原文没有的信息，不要输出与整理无关的废话。';

/** 把工作台上下文压成一段紧凑文本，附在 system 消息里 */
function contextToText(ctx = {}) {
  const today = ctx.today || todayStr();
  const tasks = Array.isArray(ctx.tasks) ? ctx.tasks : [];
  const doneToday = Array.isArray(ctx.doneToday) ? ctx.doneToday : [];
  const notes = Array.isArray(ctx.notes) ? ctx.notes : [];
  const lines = [`今天是 ${today}（${ctx.weekday || ''}）。`];
  lines.push('', '【未完成待办】');
  if (!tasks.length) lines.push('（暂无待办）');
  tasks.slice(0, 60).forEach((t) => {
    const bits = [];
    if (t.overdue) bits.push('已逾期');
    else if (t.due === today) bits.push('今天到期');
    else if (t.due) bits.push(`截止 ${t.due}`);
    else bits.push('无日期');
    if (t.dueTime) bits.push(`时刻 ${t.dueTime}`);
    if (t.priority >= 2) bits.push(t.priority >= 3 ? '高优先级' : '中优先级');
    if (t.listName) bits.push(`来自清单「${t.listName}」`);
    if (t.source === 'dida') bits.push('滴答清单任务');
    lines.push(`- ${t.title}${bits.length ? `（${bits.join('，')}）` : ''}`);
  });
  if (doneToday.length) {
    lines.push('', '【今天已完成】');
    doneToday.slice(0, 30).forEach((d) => lines.push(`- ${d.title}`));
  }
  if (notes.length) {
    lines.push('', '【最近笔记】');
    notes.slice(0, 6).forEach((n) => {
      const body = String(n.body || '').replace(/\s+/g, ' ').slice(0, 160);
      lines.push(`- 《${n.title || '未命名笔记'}》${body ? '：' + body : ''}`);
    });
  }
  return lines.join('\n');
}

/** 自由对话：system（角色 + 工作台上下文）+ 最近若干轮历史 */
function buildChatMessages(history, ctx) {
  const sys = `${SYSTEM_BASE}\n\n以下是用户此刻的工作台数据（只读上下文，可直接引用）：\n${contextToText(ctx)}`;
  const turns = (Array.isArray(history) ? history : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-12)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 4000) }));
  return [{ role: 'system', content: sys }, ...turns];
}

/** 简报 / 周报：system（角色 + 上下文）+ 固定指令 */
function buildBriefMessages(ctx, kind = 'brief') {
  const sys = `${SYSTEM_BASE}\n\n以下是用户此刻的工作台数据（只读上下文，可直接引用）：\n${contextToText(ctx)}`;
  return [
    { role: 'system', content: sys },
    { role: 'user', content: kind === 'weekly' ? WEEKLY_PROMPT : BRIEF_PROMPT },
  ];
}

function buildBreakdownMessages(task, ctx = {}) {
  const today = ctx.today || todayStr();
  const parts = [`请拆解这条任务：`, `标题：${task.title || ''}`];
  if (task.notes) parts.push(`备注：${String(task.notes).slice(0, 500)}`);
  if (task.due) parts.push(`截止日期：${task.due}`);
  if (task.listName) parts.push(`所属清单：${task.listName}`);
  parts.push(`今天是 ${today}。`);
  return [
    { role: 'system', content: BREAKDOWN_SYSTEM },
    { role: 'user', content: parts.join('\n') },
  ];
}

function buildPolishMessages(note) {
  return [
    { role: 'system', content: POLISH_SYSTEM },
    { role: 'user', content: `标题：${note.title || '（无标题）'}\n正文：\n${String(note.body || '').slice(0, 8000)}` },
  ];
}

/** 从模型回复里解析拆解出的步骤（容忍 ```json 代码块、前后废话、坏字段） */
function parseBreakdown(text) {
  let s = String(text == null ? '' : text).trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let arr = null;
  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  const candidates = [];
  if (start !== -1 && end > start) candidates.push(s.slice(start, end + 1));
  candidates.push(s);
  for (const c of candidates) {
    try {
      const v = JSON.parse(c);
      if (Array.isArray(v)) {
        arr = v;
        break;
      }
      if (v && Array.isArray(v.steps)) {
        arr = v.steps;
        break;
      }
      if (v && Array.isArray(v.tasks)) {
        arr = v.tasks;
        break;
      }
    } catch {
      /* try next */
    }
  }
  if (!arr) return [];
  const out = [];
  for (const raw of arr) {
    if (!raw || typeof raw !== 'object') continue;
    const title = String(raw.title != null ? raw.title : raw.task != null ? raw.task : raw.step != null ? raw.step : '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);
    if (!title) continue;
    const due = typeof raw.due === 'string' && parseDateStr(raw.due.trim()) ? raw.due.trim() : null;
    let priority = Number(raw.priority);
    if (![0, 1, 2, 3].includes(priority)) priority = 0;
    out.push({ title, due, priority });
    if (out.length >= 8) break;
  }
  return out;
}

/** 从 AI 回复里取一个笔记标题：第一条有内容的行，去掉 Markdown 标记 */
function titleFromReply(text) {
  const line =
    String(text || '')
      .split(/\r?\n/)
      .map((s) => s.replace(/[*#`>\-\[\]x\s]/gi, ' ').replace(/\s+/g, ' ').trim())
      .find((s) => s.length >= 2) || '';
  return line.slice(0, 30) || 'AI 输出';
}

// ---------------------------------------------------------------------------
// 录音转写（OpenAI 兼容 /audio/transcriptions）+ 会议纪要 / 任务布置
// ---------------------------------------------------------------------------

function mimeForFile(filePath) {
  const ext = String(filePath || '').toLowerCase().split('.').pop();
  const map = {
    mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', oga: 'audio/ogg',
    webm: 'audio/webm', flac: 'audio/flac', aac: 'audio/aac', amr: 'audio/amr', opus: 'audio/opus',
  };
  return map[ext] || 'application/octet-stream';
}

/**
 * 把本地录音文件发给 OpenAI 兼容的 /audio/transcriptions 接口转成文字。
 * 支持 OpenAI whisper-1 / gpt-4o-transcribe、Groq whisper、SiliconFlow、本地 whisper.cpp / faster-whisper server 等。
 */
async function transcribe({ baseUrl, apiKey, model, filePath, language = 'zh', timeoutMs = 180000, fetchImpl } = {}) {
  const fsp = require('node:fs/promises');
  const path = require('node:path');
  const doFetch = fetchImpl || globalThis.fetch;
  const b = normalizeBaseUrl(baseUrl);
  const url = /\/audio\/transcriptions$/i.test(b) ? b : `${b}/audio/transcriptions`;
  const m = String(model == null ? '' : model).trim();
  if (!m) {
    throw new AiError('还没有填写语音转写模型：请到「设置 → AI 助手」点「拉取模型」选择转写模型（如 Magpie 的 minimax-code/MiniMax-Transcribe、OpenAI 的 whisper-1、Groq 的 whisper-large-v3-turbo）');
  }
  if (!filePath) throw new AiError('请先选择一段录音文件');
  let buf;
  try {
    buf = await fsp.readFile(filePath);
  } catch {
    throw new AiError(`读不到录音文件：${path.basename(String(filePath))}`);
  }
  if (!buf.length) throw new AiError('录音文件是空的');
  if (buf.length > 24 * 1024 * 1024) throw new AiError('录音文件超过 24 MB，请压缩或切成小段后再试');

  const form = new FormData();
  form.append('file', new Blob([buf], { type: mimeForFile(filePath) }), path.basename(String(filePath)));
  form.append('model', m);
  if (language) form.append('language', language);
  form.append('response_format', 'json');
  const headers = {};
  if (apiKey) headers.authorization = `Bearer ${apiKey}`;

  let res;
  try {
    const signal = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(Math.max(10000, Number(timeoutMs) || 180000)) : undefined;
    res = await doFetch(url, { method: 'POST', headers, body: form, signal });
  } catch (err) {
    const name = err && err.name;
    if (name === 'TimeoutError' || name === 'AbortError') throw new AiError('转写超时了：录音较长时请稍后重试，或换一个更快的转写服务');
    throw new AiError('无法连接转写服务：请检查网络和接口地址（Base URL）是否正确');
  }
  let text = '';
  try {
    text = await res.text();
  } catch {
    text = '';
  }
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) throw new AiError(explainStatus(res.status, data, text), `ai_http_${res.status}`);
  const out = data && (typeof data.text === 'string' ? data.text : typeof data.result === 'string' ? data.result : typeof data.transcript === 'string' ? data.transcript : null);
  if (out == null) throw new AiError('转写服务返回了无法识别的内容（需要是 OpenAI /audio/transcriptions 兼容接口）');
  return { text: out.trim(), model: (data && data.model) || m };
}

const MEETING_SYSTEM_TEMPLATE =
  '你是会议纪要助手。根据用户的录音转写稿（可能有口语、错别字和语音识别误差，请合理纠正）输出一个 JSON 对象，不要输出任何解释、前后缀或 Markdown 代码块标记。JSON 结构：{"title":"会议主题（12 字以内）","summary":"3~5 句话的会议摘要","decisions":["明确的决定或结论，1~5 条"],"actions":[{"title":"可立即执行的待办（不超过 40 字，动词开头）","assignee":"负责人姓名或称呼，没提到就填空字符串","due":"YYYY-MM-DD 或 null","priority":0-3}]}。要求：actions 只提取明确要做的下一步行动，3~8 条；负责人从转写里识别（如「小王你来跟」「@张三」「李四负责」），没提到就留空字符串；due 能推断出日期就写具体日期（今天是 TODAY，明天是 TOMORROW），推断不出填 null；priority 3 最高、0 普通。';

function buildMeetingMessages(transcript, ctx = {}) {
  const today = ctx.today || todayStr();
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const pad2 = (n) => String(n).padStart(2, '0');
  const tomorrow = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const sys = MEETING_SYSTEM_TEMPLATE.replace('TODAY', today).replace('TOMORROW', tomorrow);
  const body = String(transcript == null ? '' : transcript).trim().slice(0, 20000);
  return [
    { role: 'system', content: sys },
    { role: 'user', content: `以下是 ${today} 的会议录音转写稿：\n\n${body}` },
  ];
}

/** 解析会议纪要 JSON（容忍 ```json 代码块、前后废话、缺字段、坏日期/优先级） */
function parseMeeting(text) {
  let s = String(text == null ? '' : text).trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  let obj = null;
  const candidates = [];
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a !== -1 && b > a) candidates.push(s.slice(a, b + 1));
  candidates.push(s);
  for (const c of candidates) {
    try {
      const v = JSON.parse(c);
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        obj = v;
        break;
      }
    } catch {
      /* try next */
    }
  }
  if (!obj) return null;
  const clean = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);
  const rawActions = Array.isArray(obj.actions) ? obj.actions : Array.isArray(obj.tasks) ? obj.tasks : Array.isArray(obj.todos) ? obj.todos : [];
  const actions = [];
  for (const raw of rawActions) {
    if (!raw) continue;
    const item = typeof raw === 'string' ? { title: raw } : raw;
    if (typeof item !== 'object') continue;
    const title = clean(item.title != null ? item.title : item.task != null ? item.task : item.content, 120);
    if (!title) continue;
    const assignee = clean(item.assignee != null ? item.assignee : item.owner != null ? item.owner : item.who, 40);
    const due = typeof item.due === 'string' && parseDateStr(item.due.trim()) ? item.due.trim() : null;
    let priority = Number(item.priority);
    if (![0, 1, 2, 3].includes(priority)) priority = 0;
    actions.push({ title, assignee, due, priority });
    if (actions.length >= 10) break;
  }
  const decisions = (Array.isArray(obj.decisions) ? obj.decisions : []).map((x) => clean(x, 160)).filter(Boolean).slice(0, 6);
  const title = clean(obj.title, 40);
  const summary = clean(obj.summary != null ? obj.summary : obj.abstract, 600);
  if (!title && !summary && !actions.length && !decisions.length) return null;
  return { title: title || '会议纪要', summary, decisions, actions };
}

module.exports = {
  AI_PRESETS,
  MAGPIE_DEFAULT_BASE,
  MAGPIE_DEFAULT_KEY,
  MAGPIE_DEFAULT_PORT,
  AiError,
  normalizeBaseUrl,
  chatCompletionsUrl,
  isLocalEndpoint,
  isMagpieEndpoint,
  explainStatus,
  listModels,
  detectMagpie,
  chat,
  mimeForFile,
  transcribe,
  contextToText,
  buildChatMessages,
  buildBriefMessages,
  buildBreakdownMessages,
  buildPolishMessages,
  buildMeetingMessages,
  parseBreakdown,
  parseMeeting,
  titleFromReply,
  BRIEF_PROMPT,
  WEEKLY_PROMPT,
};
