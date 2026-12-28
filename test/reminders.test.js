'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  pickDueReminders,
  pruneReminderKeys,
  reminderMessage,
  reminderKey,
  DEFAULT_LEAD_MS,
  DEFAULT_GRACE_MS,
} = require('../src/main/reminders');

const NOW = new Date(2026, 11, 29, 13, 50, 0).getTime();
const MIN = 60 * 1000;

function task(over = {}) {
  return {
    id: 'dida:a1',
    source: 'dida',
    title: '和客户确认合同终稿',
    notes: '',
    done: false,
    deleted: false,
    dueAt: NOW + 10 * MIN,
    listName: '工作',
    ...over,
  };
}

test('a timed task due within the lead window is picked once', () => {
  const t = task();
  const already = new Set();
  const first = pickDueReminders([t], NOW, already);
  assert.equal(first.length, 1);
  assert.equal(first[0].key, reminderKey(t));
  assert.equal(first[0].late, false);
  already.add(first[0].key);
  assert.equal(pickDueReminders([t], NOW + 1000, already).length, 0, 'must not remind twice');
});

test('lead window boundary: 10 minutes before fires, 10 minutes + 1s does not', () => {
  const t = task({ dueAt: NOW + DEFAULT_LEAD_MS });
  assert.equal(pickDueReminders([t], NOW).length, 1);
  assert.equal(pickDueReminders([t], NOW - 1000).length, 0);
});

test('grace window: a task overdue by less than grace still fires as late, beyond it does not', () => {
  const t = task({ dueAt: NOW - 30 * 1000 });
  const r = pickDueReminders([t], NOW);
  assert.equal(r.length, 1);
  assert.equal(r[0].late, true);
  assert.equal(pickDueReminders([t], NOW + DEFAULT_GRACE_MS + 1000).length, 0, 'stale overdue task is skipped');
});

test('all-day / undated / done / deleted tasks are ignored', () => {
  const list = [
    task({ id: 'dida:all-day', dueAt: null }),
    task({ id: 'dida:no-due', dueAt: undefined }),
    task({ id: 'dida:done', done: true }),
    task({ id: 'local:deleted', source: 'local', deleted: true }),
    task({ id: 'dida:far', dueAt: NOW + 3 * 60 * MIN }),
  ];
  assert.deepEqual(pickDueReminders(list, NOW, new Set()).map((x) => x.task.id), []);
});

test('rescheduling a task (new dueAt) produces a new key and fires again', () => {
  const t = task();
  const already = new Set([reminderKey(t)]);
  assert.equal(pickDueReminders([t], NOW, already).length, 0);
  const moved = task({ dueAt: NOW + 5 * MIN });
  const fired = pickDueReminders([moved], NOW, already);
  assert.equal(fired.length, 1);
  assert.notEqual(fired[0].key, reminderKey(t));
});

test('pruneReminderKeys drops records of completed, removed, rescheduled or hidden tasks', () => {
  const a = task({ id: 'dida:a' });
  const b = task({ id: 'dida:b' });
  const keys = new Set([reminderKey(a), reminderKey(b)]);
  pruneReminderKeys(keys, [task({ id: 'dida:a' })]); // b disappeared (completed / hidden / deleted / moved)
  assert.deepEqual([...keys], [reminderKey(a)]);
  pruneReminderKeys(keys, [task({ id: 'dida:a', done: true })]);
  assert.equal(keys.size, 0);
});

test('reminderMessage formats time, list name and remaining minutes', () => {
  const soon = reminderMessage(task({ dueAt: NOW + 10 * MIN }), NOW);
  assert.equal(soon.title, '即将到期：和客户确认合同终稿');
  assert.equal(soon.body, '14:00 到期 · 工作，还有约 10 分钟');

  const late = reminderMessage(task({ dueAt: NOW - 2 * MIN, notes: '带上合同' }), NOW);
  assert.equal(late.title, '已到时间：和客户确认合同终稿');
  assert.equal(late.body, '13:48 到期 · 工作\n带上合同');

  const local = reminderMessage({ id: 'local:1', source: 'local', title: '站会', dueAt: NOW + 2 * MIN }, NOW);
  assert.equal(local.body, '13:52 到期，还有约 2 分钟');
});
