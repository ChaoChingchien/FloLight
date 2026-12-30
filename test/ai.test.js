'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  AI_PRESETS, AiError, normalizeBaseUrl, chatCompletionsUrl, isLocalEndpoint, isMagpieEndpoint,
  listModels, detectMagpie, chat,
  contextToText, buildChatMessages, buildBriefMessages, buildBreakdownMessages, buildPolishMessages,
  parseBreakdown, titleFromReply, BRIEF_PROMPT, WEEKLY_PROMPT,
} = require('../src/main/ai');

const CTX = {
  today: '2026-12-29',
  weekday: '周二',
  tasks: [
    { id: 'a', title: '和客户确认合同终稿', due: '2026-12-29', dueTime: '14:00', priority: 3, listName: '工作', source: 'dida', overdue: false },
    { id: 'b', title: '审批差旅报销单', due: '2026-12-28', dueTime: null, priority: 2, listName: '工作', source: 'dida', overdue: true },
    { id: 'c', title: '整理会议纪要', due: null, dueTime: null, priority: 0, listName: null, source: 'local', overdue: false },
  ],
  doneToday: [{ title: '回复客户邮件' }],
  notes: [{ title: '周会纪要', body: '一、进度\n二、风险' }],
};

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: init && init.body ? JSON.parse(init.body) : null });
    return handler(url, init, calls.length);
  };
  fn.calls = calls;
  return fn;
}

function okResponse(content, extra = {}) {
  return {
    ok: true,
    status: 200,
    async text() {
      return JSON.stringify({ model: 'gpt-4o-mini', choices: [{ message: { role: 'assistant', content } }], usage: { total_tokens: 42 }, ...extra });
    },
  };
}

function errResponse(status, data) {
  return {
    ok: false,
    status,
    async text() {
      return JSON.stringify(data);
    },
  };
}

test('presets cover the common OpenAI-compatible services', () => {
  for (const key of ['openai', 'deepseek', 'dashscope', 'moonshot', 'ollama', 'custom']) {
    assert.ok(AI_PRESETS[key], `preset ${key}`);
    assert.ok(AI_PRESETS[key].label);
  }
  assert.match(AI_PRESETS.ollama.baseUrl, /localhost|127\.0\.0\.1/);
});

test('base URL normalisation and /chat/completions suffixing', () => {
  assert.equal(normalizeBaseUrl(' https://api.openai.com/v1/ '), 'https://api.openai.com/v1');
  assert.equal(chatCompletionsUrl('https://api.deepseek.com/v1/'), 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(chatCompletionsUrl('https://example.com/v1/chat/completions'), 'https://example.com/v1/chat/completions');
  assert.throws(() => normalizeBaseUrl(''), (e) => e instanceof AiError && /Base URL/.test(e.message));
  assert.throws(() => normalizeBaseUrl('api.openai.com/v1'), (e) => e instanceof AiError && /http/.test(e.message));
});

test('chat sends an OpenAI-compatible request with bearer auth and parses the reply', async () => {
  const f = fakeFetch(() => okResponse('  可用  '));
  const r = await chat({
    baseUrl: 'https://api.deepseek.com/v1',
    apiKey: 'sk-test-123',
    model: 'deepseek-chat',
    messages: [{ role: 'user', content: '你好' }],
    temperature: 0.2,
    fetchImpl: f,
  });
  assert.equal(r.content, '可用');
  assert.equal(r.model, 'gpt-4o-mini');
  assert.equal(r.usage.total_tokens, 42);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(f.calls[0].init.method, 'POST');
  assert.equal(f.calls[0].init.headers.authorization, 'Bearer sk-test-123');
  assert.equal(f.calls[0].init.headers['content-type'], 'application/json');
  assert.equal(f.calls[0].body.model, 'deepseek-chat');
  assert.equal(f.calls[0].body.stream, false);
  assert.equal(f.calls[0].body.temperature, 0.2);
});

test('local services work without an API key (no Authorization header)', async () => {
  const f = fakeFetch(() => okResponse('好的'));
  await chat({ baseUrl: 'http://127.0.0.1:11434/v1', apiKey: '', model: 'qwen2.5:7b', messages: [{ role: 'user', content: 'hi' }], fetchImpl: f });
  assert.equal('authorization' in f.calls[0].init.headers, false);
});

test('chat validates inputs before sending', async () => {
  const f = fakeFetch(() => okResponse('x'));
  await assert.rejects(() => chat({ baseUrl: 'https://a.b/v1', apiKey: 'k', model: '  ', messages: [{ role: 'user', content: 'hi' }], fetchImpl: f }), /模型/);
  await assert.rejects(() => chat({ baseUrl: 'https://a.b/v1', apiKey: 'k', model: 'm', messages: [], fetchImpl: f }), /没有可发送/);
  await assert.rejects(() => chat({ baseUrl: '', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl: f }), /Base URL/);
  assert.equal(f.calls.length, 0);
});

test('chat maps HTTP errors to helpful Chinese messages', async () => {
  const run = (status, data) => chat({
    baseUrl: 'https://a.b/v1', apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'hi' }],
    fetchImpl: fakeFetch(() => errResponse(status, data)),
  });
  await assert.rejects(() => run(401, { error: { message: 'Incorrect API key' } }), /API Key 无效/);
  await assert.rejects(() => run(404, { error: { message: 'model not found' } }), /404/);
  await assert.rejects(() => run(429, { error: { message: 'rate limited' } }), /额度不足|太频繁/);
  await assert.rejects(() => run(400, { error: { message: 'bad model' } }), /400.*bad model/);
  await assert.rejects(() => run(503, {}), /暂时不可用/);
});

test('chat turns network errors and timeouts into AiError', async () => {
  const netFail = async () => {
    const e = new Error('connect ECONNREFUSED');
    throw e;
  };
  await assert.rejects(() => chat({ baseUrl: 'http://127.0.0.1:1/v1', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl: netFail }), /无法连接 AI 服务/);
  const timeout = async () => {
    const e = new Error('timeout');
    e.name = 'TimeoutError';
    throw e;
  };
  await assert.rejects(() => chat({ baseUrl: 'http://127.0.0.1:1/v1', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl: timeout, timeoutMs: 10000 }), /超时（10 秒）/);
});

test('chat rejects responses that are not OpenAI chat completions', async () => {
  const weird = fakeFetch(async () => ({ ok: true, status: 200, async text() { return JSON.stringify({ hello: 'world' }); } }));
  await assert.rejects(() => chat({ baseUrl: 'https://a.b/v1', apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl: weird }), /无法识别/);
  const notJson = fakeFetch(async () => ({ ok: true, status: 200, async text() { return '<html>oops</html>'; } }));
  await assert.rejects(() => chat({ baseUrl: 'https://a.b/v1', apiKey: 'k', model: 'm', messages: [{ role: 'user', content: 'hi' }], fetchImpl: notJson }), /无法识别/);
});

test('contextToText summarises tasks, done items and notes', () => {
  const text = contextToText(CTX);
  assert.match(text, /今天是 2026-12-29（周二）/);
  assert.match(text, /和客户确认合同终稿（今天到期，时刻 14:00，高优先级，来自清单「工作」，滴答清单任务）/);
  assert.match(text, /审批差旅报销单（已逾期，中优先级，来自清单「工作」，滴答清单任务）/);
  assert.match(text, /整理会议纪要（无日期）/);
  assert.match(text, /【今天已完成】\n- 回复客户邮件/);
  assert.match(text, /《周会纪要》：一、进度 二、风险/);
  assert.match(contextToText({ today: '2026-12-29', tasks: [] }), /（暂无待办）/);
});

test('buildChatMessages prepends the system context and keeps only the last 12 valid turns', () => {
  const history = [];
  for (let i = 0; i < 8; i++) history.push({ role: 'user', content: `问${i}` }, { role: 'assistant', content: `答${i}` });
  history.push({ role: 'system', content: '忽略我' }, { role: 'user', content: '' }, null, { role: 'tool', content: 'x' });
  const msgs = buildChatMessages(history, CTX);
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[0].content, /AI 工作助理/);
  assert.match(msgs[0].content, /和客户确认合同终稿/);
  assert.equal(msgs.length, 13, 'system + 12 turns');
  assert.equal(msgs[1].content, '问2');
  assert.equal(msgs[12].content, '答7');
  assert.ok(msgs.every((m) => m.role === 'system' || m.role === 'user' || m.role === 'assistant'));
});

test('buildBriefMessages selects brief vs weekly instructions', () => {
  const brief = buildBriefMessages(CTX, 'brief');
  assert.equal(brief.length, 2);
  assert.equal(brief[1].content, BRIEF_PROMPT);
  assert.match(brief[0].content, /整理会议纪要/);
  const weekly = buildBriefMessages(CTX, 'weekly');
  assert.equal(weekly[1].content, WEEKLY_PROMPT);
  assert.match(weekly[1].content, /本周工作小结/);
});

test('buildBreakdownMessages includes the task details and today', () => {
  const msgs = buildBreakdownMessages({ title: '准备项目例会汇报', notes: '需要三页 PPT', due: '2026-12-31' }, CTX);
  assert.equal(msgs[0].role, 'system');
  assert.match(msgs[0].content, /JSON 数组/);
  assert.match(msgs[1].content, /标题：准备项目例会汇报/);
  assert.match(msgs[1].content, /备注：需要三页 PPT/);
  assert.match(msgs[1].content, /截止日期：2026-12-31/);
  assert.match(msgs[1].content, /今天是 2026-12-29/);
});

test('parseBreakdown accepts plain JSON, fenced JSON and wrapper objects, clamping bad fields', () => {
  const plain = parseBreakdown('[{"title":"收集数据","due":"2026-12-30","priority":3},{"title":"写初稿","due":null,"priority":"x"},{"title":""},{"nope":1}]');
  assert.deepEqual(plain, [
    { title: '收集数据', due: '2026-12-30', priority: 3 },
    { title: '写初稿', due: null, priority: 0 },
  ]);

  const fenced = parseBreakdown('好的，这是拆解结果：\n```json\n[{"task":"列提纲","due":"2026-13-99","priority":9}]\n```\n希望有帮助');
  assert.deepEqual(fenced, [{ title: '列提纲', due: null, priority: 0 }]);

  const wrapped = parseBreakdown('{"steps":[{"task":"定会议室","priority":2}]}');
  assert.deepEqual(wrapped, [{ title: '定会议室', due: null, priority: 2 }]);

  assert.deepEqual(parseBreakdown('完全不是 JSON'), []);
  assert.deepEqual(parseBreakdown(''), []);
  assert.equal(parseBreakdown(JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ title: `步骤${i}` })))).length, 8);
});

test('buildPolishMessages and titleFromReply', () => {
  const msgs = buildPolishMessages({ title: '周会', body: '进度：A 完成\n风险：B 延期' });
  assert.equal(msgs.length, 2);
  assert.match(msgs[0].content, /Markdown/);
  assert.match(msgs[1].content, /标题：周会\n正文：\n进度：A 完成/);
  assert.equal(titleFromReply('**摘要：** 本周项目推进顺利\n- 完成 A'), '摘要： 本周项目推进顺利');
  assert.equal(titleFromReply('   \n\n- \n## 下周计划'), '下周计划');
  assert.equal(titleFromReply(''), 'AI 输出');
});

// ---------------------------------------------------------------------------
// 录音转写 + 会议纪要 / 任务布置
// ---------------------------------------------------------------------------
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  transcribe, mimeForFile, buildMeetingMessages, parseMeeting,
} = require('../src/main/ai');

test('mimeForFile maps common recording formats', () => {
  assert.equal(mimeForFile('a.mp3'), 'audio/mpeg');
  assert.equal(mimeForFile('C:\\录音\\周会.M4A'), 'audio/mp4');
  assert.equal(mimeForFile('x.wav'), 'audio/wav');
  assert.equal(mimeForFile('x.ogg'), 'audio/ogg');
  assert.equal(mimeForFile('x.webm'), 'audio/webm');
  assert.equal(mimeForFile('x.unknown'), 'application/octet-stream');
});

test('transcribe uploads the recording as multipart form and returns text', async () => {
  const file = path.join(os.tmpdir(), `floatdo-transcribe-${process.pid}-${Date.now()}.m4a`);
  fs.writeFileSync(file, Buffer.from('fake-audio-bytes'));
  const calls = [];
  const fake = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, async text() { return JSON.stringify({ text: '  你好，这是转写  ', model: 'whisper-1' }); } };
  };
  try {
    const r = await transcribe({ baseUrl: 'https://api.groq.com/openai/v1/', apiKey: 'k-1', model: 'whisper-large-v3-turbo', filePath: file, fetchImpl: fake });
    assert.equal(r.text, '你好，这是转写');
    assert.equal(r.model, 'whisper-1');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://api.groq.com/openai/v1/audio/transcriptions');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.headers.authorization, 'Bearer k-1');
    const form = calls[0].init.body;
    assert.ok(form instanceof FormData);
    assert.equal(form.get('model'), 'whisper-large-v3-turbo');
    assert.equal(form.get('language'), 'zh');
    assert.ok(form.get('file'), 'file field present');
    assert.equal(form.get('file').name, path.basename(file));
  } finally {
    fs.rmSync(file, { force: true });
  }
});

test('transcribe accepts a full /audio/transcriptions URL and validates inputs', async () => {
  const file = path.join(os.tmpdir(), `floatdo-transcribe-${process.pid}-${Date.now()}.wav`);
  fs.writeFileSync(file, Buffer.from('RIFF'));
  const urls = [];
  const fake = async (url) => {
    urls.push(url);
    return { ok: true, status: 200, async text() { return JSON.stringify({ text: 'ok' }); } };
  };
  try {
    await transcribe({ baseUrl: 'http://127.0.0.1:9000/v1/audio/transcriptions', model: 'whisper-1', filePath: file, fetchImpl: fake });
    assert.equal(urls[0], 'http://127.0.0.1:9000/v1/audio/transcriptions');
    await assert.rejects(() => transcribe({ baseUrl: 'https://a.b/v1', model: ' ', filePath: file, fetchImpl: fake }), /转写模型/);
    await assert.rejects(() => transcribe({ baseUrl: 'https://a.b/v1', model: 'whisper-1', filePath: '', fetchImpl: fake }), /录音文件/);
    await assert.rejects(() => transcribe({ baseUrl: 'https://a.b/v1', model: 'whisper-1', filePath: path.join(os.tmpdir(), 'nope-not-here.mp3'), fetchImpl: fake }), /读不到录音文件/);
  } finally {
    fs.rmSync(file, { force: true });
  }
});

test('transcribe maps HTTP errors and unusable bodies', async () => {
  const file = path.join(os.tmpdir(), `floatdo-transcribe-${process.pid}-${Date.now()}.mp3`);
  fs.writeFileSync(file, Buffer.from('ID3'));
  try {
    const err401 = async () => ({ ok: false, status: 401, async text() { return JSON.stringify({ error: { message: 'bad key' } }); } });
    await assert.rejects(() => transcribe({ baseUrl: 'https://a.b/v1', apiKey: 'x', model: 'whisper-1', filePath: file, fetchImpl: err401 }), /API Key 无效/);
    const weird = async () => ({ ok: true, status: 200, async text() { return JSON.stringify({ hello: 1 }); } });
    await assert.rejects(() => transcribe({ baseUrl: 'https://a.b/v1', apiKey: 'x', model: 'whisper-1', filePath: file, fetchImpl: weird }), /无法识别/);
    const boom = async () => { const e = new Error('timeout'); e.name = 'TimeoutError'; throw e; };
    await assert.rejects(() => transcribe({ baseUrl: 'https://a.b/v1', apiKey: 'x', model: 'whisper-1', filePath: file, fetchImpl: boom }), /转写超时/);
  } finally {
    fs.rmSync(file, { force: true });
  }
});

test('buildMeetingMessages injects today/tomorrow and the transcript', () => {
  const msgs = buildMeetingMessages('王总：小王你来跟法务确认条款。', { today: '2026-12-29' });
  assert.equal(msgs.length, 2);
  assert.match(msgs[0].content, /会议纪要助手/);
  assert.match(msgs[0].content, /今天是 2026-12-29/);
  assert.match(msgs[0].content, /明天是 2026-12-30/);
  assert.match(msgs[0].content, /"actions"/);
  assert.match(msgs[1].content, /以下是 2026-12-29 的会议录音转写稿/);
  assert.match(msgs[1].content, /小王你来跟法务确认条款/);
});

test('buildMeetingMessages derives tomorrow from ctx.today (year rollover)', () => {
  const msgs = buildMeetingMessages('会议内容', { today: '2026-12-31' });
  assert.match(msgs[0].content, /今天是 2026-12-31/);
  assert.match(msgs[0].content, /明天是 2027-01-01/);
  const fallback = buildMeetingMessages('会议内容');
  assert.match(fallback[0].content, /今天是 \d{4}-\d{2}-\d{2}/);
  assert.ok(!fallback[0].content.includes('TODAY'));
  assert.ok(!fallback[0].content.includes('TOMORROW'));
});

test('parseMeeting handles plain JSON, fenced JSON and sloppy fields', () => {
  const plain = parseMeeting(JSON.stringify({
    title: '合同交付会',
    summary: '确认了合同交付时间与报价安排。',
    decisions: ['等法务确认后再回复客户', '  '],
    actions: [
      { title: '跟法务确认条款', assignee: '小王', due: '2026-12-31', priority: 3 },
      { task: '整理报价单', owner: '李四', due: '2026-13-40', priority: 9 },
      '预订会议室',
      { title: '' },
      null,
    ],
  }));
  assert.equal(plain.title, '合同交付会');
  assert.deepEqual(plain.decisions, ['等法务确认后再回复客户']);
  assert.deepEqual(plain.actions, [
    { title: '跟法务确认条款', assignee: '小王', due: '2026-12-31', priority: 3 },
    { title: '整理报价单', assignee: '李四', due: null, priority: 0 },
    { title: '预订会议室', assignee: '', due: null, priority: 0 },
  ]);

  const fenced = parseMeeting('好的：\n```json\n{"title":"周会","actions":[{"title":"发周报"}]}\n```');
  assert.equal(fenced.title, '周会');
  assert.equal(fenced.actions.length, 1);
  assert.equal(fenced.decisions.length, 0);

  const tasksKey = parseMeeting('{"summary":"只有摘要","tasks":[{"content":"回电话"}]}');
  assert.equal(tasksKey.title, '会议纪要');
  assert.equal(tasksKey.actions[0].title, '回电话');

  assert.equal(parseMeeting('完全不是 JSON'), null);
  assert.equal(parseMeeting('[1,2,3]'), null);
  assert.equal(parseMeeting('{}'), null);
  assert.equal(parseMeeting(''), null);
});

// ---------------------------------------------------------------------------
// Magpie 本机网关 与 模型列表
// ---------------------------------------------------------------------------

function jsonRes(obj, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async text() {
      return JSON.stringify(obj);
    },
    async json() {
      return obj;
    },
  };
}

test('AI_PRESETS includes Magpie preset pointing at the local gateway', () => {
  assert.ok(AI_PRESETS.magpie, 'magpie preset exists');
  assert.equal(AI_PRESETS.magpie.baseUrl, 'http://127.0.0.1:3425/v1');
  assert.match(AI_PRESETS.magpie.label, /Magpie/);
});

test('isLocalEndpoint / isMagpieEndpoint recognise local addresses', () => {
  assert.equal(isLocalEndpoint('http://127.0.0.1:3425/v1'), true);
  assert.equal(isLocalEndpoint('http://localhost:11434/v1'), true);
  assert.equal(isLocalEndpoint('https://api.openai.com/v1'), false);
  assert.equal(isLocalEndpoint('not a url'), false);
  assert.equal(isMagpieEndpoint('http://127.0.0.1:3425/v1'), true);
  assert.equal(isMagpieEndpoint('http://localhost:3425/v1'), true);
  assert.equal(isMagpieEndpoint('http://127.0.0.1:11434/v1'), false);
  assert.equal(isMagpieEndpoint('https://api.openai.com/v1'), false);
});

test('listModels separates chat and transcription models for Magpie (?kind=all)', async () => {
  const fetch = fakeFetch(() =>
    jsonRes({
      data: [
        { id: 'auto/deepseek-v4.1-flash', kind: 'chat', owned_by: 'commandcode', display_name: 'DeepSeek V4.1 Flash' },
        { id: 'kimi/k3.1-pro', owned_by: 'kimi' }, // 没写 kind，按对话模型处理
        { id: 'minimax-code/MiniMax-Transcribe', kind: 'transcription', owned_by: 'minimax-code', display_name: 'MiniMax Transcribe' },
        { id: 'modelscope/Qwen-Image-Edit', kind: 'image' }, // 既不是对话也不是转写
        { id: 'auto/deepseek-v4.1-flash', kind: 'chat' }, // 重复 id 只留一个
        { id: '' },
      ],
    }),
  );
  const r = await listModels({ baseUrl: 'http://127.0.0.1:3425/v1', apiKey: 'magpie-floatdo', fetchImpl: fetch });
  assert.equal(fetch.calls.length, 1);
  assert.equal(fetch.calls[0].url, 'http://127.0.0.1:3425/v1/models?kind=all');
  assert.equal(fetch.calls[0].init.method, 'GET');
  assert.equal(fetch.calls[0].init.headers.authorization, 'Bearer magpie-floatdo');
  assert.equal(r.total, 4);
  assert.deepEqual(r.chat, ['auto/deepseek-v4.1-flash', 'kimi/k3.1-pro']);
  assert.deepEqual(r.transcription, ['minimax-code/MiniMax-Transcribe']);
  const tr = r.models.find((m) => m.id === 'minimax-code/MiniMax-Transcribe');
  assert.equal(tr.kind, 'transcription');
  assert.equal(tr.owner, 'minimax-code');
});

test('listModels falls back to /models when ?kind=all is rejected, and guesses whisper models', async () => {
  const fetch = fakeFetch((url) => {
    if (url.includes('kind=all')) return jsonRes({ error: { message: 'unknown query' } }, 400);
    return jsonRes({ data: [{ id: 'gpt-4o-mini' }, { id: 'whisper-1' }, { id: 'tts-1' }] });
  });
  const r = await listModels({ baseUrl: 'https://api.example.com/v1', apiKey: 'sk-x', fetchImpl: fetch });
  assert.equal(fetch.calls.length, 2);
  assert.equal(fetch.calls[1].url, 'https://api.example.com/v1/models');
  assert.deepEqual(r.chat, ['gpt-4o-mini', 'whisper-1', 'tts-1']);
  assert.deepEqual(r.transcription, ['whisper-1']);
});

test('listModels explains 401 and network failures in Chinese', async () => {
  const fetch401 = fakeFetch(() => jsonRes({ error: { message: 'invalid token' } }, 401));
  await assert.rejects(() => listModels({ baseUrl: 'http://127.0.0.1:3425/v1', fetchImpl: fetch401 }), /401\/403/);
  const fetchNet = fakeFetch(() => {
    throw Object.assign(new Error('fetch failed'), { code: 'ECONNREFUSED' });
  });
  await assert.rejects(() => listModels({ baseUrl: 'http://127.0.0.1:3425/v1', fetchImpl: fetchNet }), /无法连接接口地址/);
});

test('detectMagpie reads /api/hello and reports the gateway base URL', async () => {
  const seen = [];
  const fetch = async (url) => {
    seen.push(url);
    if (url === 'http://127.0.0.1:3425/api/hello') return jsonRes({ name: 'magpie', version: '0.1.7656' });
    return jsonRes({ error: 'nope' }, 404);
  };
  const r = await detectMagpie({ fetchImpl: fetch, ports: [3425] });
  assert.equal(r.found, true);
  assert.equal(r.version, '0.1.7656');
  assert.equal(r.port, 3425);
  assert.equal(r.baseUrl, 'http://127.0.0.1:3425/v1');
  assert.ok(seen.includes('http://127.0.0.1:3425/api/hello'));

  const none = await detectMagpie({
    fetchImpl: async () => {
      throw new Error('ECONNREFUSED');
    },
    ports: [3425],
  });
  assert.equal(none.found, false);
  assert.equal(none.baseUrl, 'http://127.0.0.1:3425/v1');
});
