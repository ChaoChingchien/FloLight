'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mapDidaTask } = require('../src/main/dida/mapping');
const { parseDidaDate, todayStr, addDays, toDateStr, isDateStr } = require('../src/main/util/dates');

test('parseDidaDate handles +0000 offsets, colons, millis and Z', () => {
  assert.equal(parseDidaDate('2019-11-13T03:00:00+0000').toISOString(), '2019-11-13T03:00:00.000Z');
  assert.equal(parseDidaDate('2026-08-28T18:00:00+08:00').toISOString(), '2026-08-28T10:00:00.000Z');
  assert.equal(parseDidaDate('2026-08-28T18:00:00.123+0800').toISOString(), '2026-08-28T10:00:00.123Z');
  assert.equal(parseDidaDate('2026-08-28T10:00:00Z').toISOString(), '2026-08-28T10:00:00.000Z');
  assert.equal(parseDidaDate('not a date'), null);
  assert.equal(parseDidaDate(null), null);
});

test('date string helpers', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(isDateStr('2026-12-29'), true);
  assert.equal(isDateStr('2026-12-29T00:00:00'), false);
  const t = todayStr(new Date(2026, 11, 29, 23, 30));
  assert.equal(t, '2026-12-29');
  assert.equal(toDateStr(new Date(2026, 0, 5)), '2026-01-05');
});

test('mapDidaTask: timed task, priority mapping, tags and list info', () => {
  const raw = {
    id: 'abc', projectId: 'p1', title: '提交季度复盘', content: '记得附上数据',
    dueDate: '2026-12-30T18:00:00+0800', priority: 5, tags: ['工作', ' 复盘 ', ''],
    status: 0, sortOrder: 12, repeatFlag: 'RRULE:FREQ=WEEKLY;BYDAY=FR',
  };
  const m = mapDidaTask(raw, { id: 'p1', name: '工作', color: '#4A90E2' }, 1700000000000);
  assert.equal(m.id, 'dida:abc');
  assert.equal(m.source, 'dida');
  assert.equal(m.remoteId, 'abc');
  assert.equal(m.remoteProjectId, 'p1');
  assert.equal(m.title, '提交季度复盘');
  assert.equal(m.notes, '记得附上数据');
  assert.equal(m.due, '2026-12-30');
  assert.equal(m.allDay, false);
  assert.match(m.dueTime, /^\d{2}:\d{2}$/);
  assert.equal(new Date(m.dueAt).getTime(), new Date('2026-12-30T18:00:00+0800').getTime());
  assert.equal(m.priority, 3);
  assert.deepEqual(m.tags, ['工作', '复盘']);
  assert.equal(m.listId, 'p1');
  assert.equal(m.listName, '工作');
  assert.equal(m.listColor, '#4A90E2');
  assert.equal(m.repeat, true);
  assert.equal(m.done, false);
  assert.equal(m.due, toDateStr(new Date(m.dueAt)));
});

test('mapDidaTask: all-day tasks keep the calendar date without timezone shifting', () => {
  const raw = { id: 'd1', projectId: 'p', title: '年假', dueDate: '2026-12-31T00:00:00+0000', isAllDay: true, priority: 1 };
  const m = mapDidaTask(raw, { id: 'p', name: '个人', color: '#999' });
  assert.equal(m.due, '2026-12-31');
  assert.equal(m.allDay, true);
  assert.equal(m.dueAt, null);
  assert.equal(m.dueTime, null);
  assert.equal(m.priority, 1);
});

test('mapDidaTask: no due date, unknown priority, inbox realId fallback', () => {
  const raw = { id: 'x', title: '随手记', priority: 99 };
  const m = mapDidaTask(raw, { id: 'inbox', name: '收集箱', color: '#8A8F98', realId: 'inbox12345' });
  assert.equal(m.due, null);
  assert.equal(m.priority, 0);
  assert.equal(m.listId, 'inbox');
  assert.equal(m.listName, '收集箱');
  assert.equal(m.remoteProjectId, 'inbox12345');
  assert.equal(m.repeat, false);
  assert.equal(m.tags.length, 0);
  assert.equal(mapDidaTask(null, null), null);
  assert.equal(mapDidaTask({ title: 'no id' }, null), null);
});

test('mapDidaTask: raw.projectId takes precedence over list.realId for inbox tasks', () => {
  const m = mapDidaTask({ id: 'x', title: 't', projectId: 'inbox999' }, { id: 'inbox', name: '收集箱', realId: 'fallback' });
  assert.equal(m.remoteProjectId, 'inbox999');
  assert.equal(m.listId, 'inbox');
});
