'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { MODULES, moduleOn, resolveModules, moduleList } = require('../src/main/modules');
const { nextRepeatDue, REPEAT_OPTIONS } = require('../src/main/util/dates');
const { Store } = require('../src/main/store');

function tmpStore() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floatdo-mod-'));
  const s = new Store(dir);
  return { s, dir };
}

// ---------------------------------------------------------------------------
// 模块注册表
// ---------------------------------------------------------------------------

test('module registry: base modules default on, extension modules default off', () => {
  const ids = MODULES.map((m) => m.id);
  for (const id of ['dida', 'sync', 'ai', 'notes', 'team', 'focus', 'habits', 'repeat', 'matrix']) {
    assert.ok(ids.includes(id), `module ${id} registered`);
  }
  // 旧配置里完全没有 modules 字段时：基础模块开、扩展模块关
  const legacy = {};
  assert.equal(moduleOn(legacy, 'dida'), true);
  assert.equal(moduleOn(legacy, 'ai'), true);
  assert.equal(moduleOn(legacy, 'focus'), false);
  assert.equal(moduleOn(legacy, 'habits'), false);
  assert.equal(moduleOn(legacy, 'matrix'), false);
  assert.equal(moduleOn(legacy, 'no-such-module'), false);
});

test('module registry: explicit switches win, resolveModules folds defaults, moduleList carries meta', () => {
  const cfg = { modules: { notes: false, focus: true, habits: false, ai: false } };
  assert.equal(moduleOn(cfg, 'notes'), false);
  assert.equal(moduleOn(cfg, 'focus'), true);
  assert.equal(moduleOn(cfg, 'sync'), true); // 未写时按默认
  const res = resolveModules(cfg);
  assert.equal(res.notes, false);
  assert.equal(res.focus, true);
  assert.equal(res.repeat, false);
  assert.equal(res.matrix, false);
  const list = moduleList(cfg);
  const focus = list.find((m) => m.id === 'focus');
  assert.equal(focus.on, true);
  assert.equal(focus.kind, 'ext');
  assert.ok(focus.name.includes('专注'));
  const notes = list.find((m) => m.id === 'notes');
  assert.equal(notes.on, false);
  for (const m of list) assert.ok(m.desc && m.desc.length > 10, `desc for ${m.id}`);
});

// ---------------------------------------------------------------------------
// 重复任务：下一次到期日
// ---------------------------------------------------------------------------

test('nextRepeatDue: daily / weekly / monthly / weekdays', () => {
  assert.deepEqual(REPEAT_OPTIONS, ['', 'daily', 'weekdays', 'weekly', 'monthly']);
  // 2026-12-29 是周二
  assert.equal(nextRepeatDue('2026-12-29', 'daily', '2026-12-29'), '2026-12-30');
  assert.equal(nextRepeatDue('2026-12-29', 'weekly', '2026-12-29'), '2027-01-05');
  assert.equal(nextRepeatDue('2026-12-29', 'monthly', '2026-12-29'), '2027-01-29');
  // 周五的下一个工作日是周一
  assert.equal(nextRepeatDue('2027-01-01', 'weekdays', '2027-01-01'), '2027-01-04');
  // 没填 due：从今天起算
  assert.equal(nextRepeatDue(null, 'daily', '2026-12-29'), '2026-12-30');
  // 逾期很久的重复任务：跳到今天之后，而不是生成一个已经过期的日期
  const far = nextRepeatDue('2026-01-05', 'weekly', '2026-12-29');
  assert.equal(far > '2026-12-29', true);
  assert.equal(new Date(far + 'T00:00:00').getDay(), 1); // 仍是周一
  // 每月 31 号：遇到短月收敛到当月最后一天
  assert.equal(nextRepeatDue('2027-01-31', 'monthly', '2027-01-31'), '2027-02-28');
  // 非法规则
  assert.equal(nextRepeatDue('2026-12-29', '', '2026-12-29'), null);
  assert.equal(nextRepeatDue('2026-12-29', 'yearly', '2026-12-29'), null);
});

// ---------------------------------------------------------------------------
// store：模块开关 / 习惯打卡 / 重复字段
// ---------------------------------------------------------------------------

test('store: config defaults turn extensions off and modules.<id> can be switched', async () => {
  const { s, dir } = tmpStore();
  try {
    await s.load();
    assert.equal(s.config.modules.dida, true);
    assert.equal(s.config.modules.focus, false);
    assert.equal(s.config.modules.habits, false);
    s.setConfigPath('modules.focus', true);
    s.setConfigPath('modules.habits', true);
    assert.equal(s.config.modules.focus, true);
    assert.equal(s.config.modules.habits, true);
    await assert.rejects(() => Promise.resolve().then(() => s.setConfigPath('modules.nope', true)), /未知的设置项/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('store: habits can be added, toggled per day, persisted and removed', async () => {
  const { s, dir } = tmpStore();
  try {
    await s.load();
    const h = s.addHabit('  喝  水 ');
    assert.equal(h.name, '喝 水');
    assert.deepEqual(h.records, []);
    assert.throws(() => s.addHabit('喝 水'), /同名/);
    assert.throws(() => s.addHabit('   '), /不能为空/);

    s.toggleHabit(h.id, '2026-12-29');
    s.toggleHabit(h.id, '2026-12-28');
    s.toggleHabit(h.id, '2026-12-28'); // 再点一次取消打卡
    assert.deepEqual(s.habits[0].records, ['2026-12-29']);

    await s.saveData();
    const s2 = new Store(dir);
    await s2.load();
    assert.equal(s2.habits.length, 1);
    assert.equal(s2.habits[0].name, '喝 水');
    assert.deepEqual(s2.habits[0].records, ['2026-12-29']);

    s2.toggleHabit(h.id, '2026-12-30');
    assert.deepEqual(s2.habits[0].records, ['2026-12-29', '2026-12-30']);

    s2.deleteHabit(h.id);
    assert.equal(s2.habits.length, 0);
    assert.throws(() => s2.deleteHabit('missing'), /不存在/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('store: repeat field is validated on add/update and survives data.json reload', async () => {
  const { s, dir } = tmpStore();
  try {
    await s.load();
    const t = s.addTask({ title: '每周一交周报', due: '2026-12-28', repeat: 'weekly' });
    assert.equal(t.repeat, 'weekly');
    const t2 = s.addTask({ title: '普通任务', repeat: 'yearly' });
    assert.equal(t2.repeat, '');
    s.updateTask(t.id, { repeat: 'monthly' });
    assert.equal(s.findLocalTask(t.id).repeat, 'monthly');
    s.updateTask(t.id, { repeat: '' });
    assert.equal(s.findLocalTask(t.id).repeat, '');
    s.updateTask(t.id, { repeat: 'daily' });
    await s.saveData();

    const s2 = new Store(dir);
    await s2.load();
    assert.equal(s2.findLocalTask(t.id).repeat, 'daily');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
