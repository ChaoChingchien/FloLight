'use strict';

/** 任务「负责人」字段：桌面端与手机端的规范化、LWW 合并都要保留它，并把它算进"本地是否有改动"。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const DesktopMerge = require('../src/main/sync/merge.js');
const MobileCore = require('../mobile/core.js');

const T0 = 1_800_000_000_000;

function task(over = {}) {
  return { id: 't1', title: '跟法务确认条款', notes: '', done: false, doneAt: null, due: null, priority: 2, assignee: '', createdAt: T0, updatedAt: T0, deleted: false, deletedAt: null, order: 0, ...over };
}

test('desktop normalizeTask keeps a trimmed assignee (max 40 chars) and defaults it to empty', () => {
  assert.equal(DesktopMerge.normalizeTask(task({ assignee: '  小王  ' })).assignee, '小王');
  assert.equal(DesktopMerge.normalizeTask(task({ assignee: 'x'.repeat(80) })).assignee.length, 40);
  assert.equal(DesktopMerge.normalizeTask(task()).assignee, '');
  assert.equal(DesktopMerge.normalizeTask(task({ assignee: 123 })).assignee, '');
});

test('desktop merge: assigning a task locally marks it for push; remote assignment is taken over', () => {
  const local = [task({ assignee: '小王', updatedAt: T0 + 10 })];
  const remote = [task({ assignee: '', updatedAt: T0 + 10 })];
  const r1 = DesktopMerge.mergeTasks(local, remote);
  assert.equal(r1.localNeedsPush, true, 'same timestamp but different assignee must be pushed');
  assert.equal(r1.tasks[0].assignee, '小王');

  const r2 = DesktopMerge.mergeTasks([task({ assignee: '' })], [task({ assignee: '李四', updatedAt: T0 + 20 })]);
  assert.equal(r2.tasks[0].assignee, '李四');
  assert.equal(r2.tookRemote, true);
});

test('mobile core keeps assignee through normalisation, merge and snapshots (compatible with desktop)', () => {
  assert.equal(MobileCore.normalizeTask(task({ assignee: ' 李四 ' })).assignee, '李四');
  const merged = MobileCore.mergeTasks([task({ assignee: '小王', updatedAt: T0 + 5 })], [task({ assignee: '', updatedAt: T0 })]);
  assert.equal(merged.tasks[0].assignee, '小王');
  assert.equal(merged.localNeedsPush, true);

  const snap = MobileCore.buildSnapshot([task({ assignee: '李四' })], T0 + 9, []);
  assert.equal(snap.tasks[0].assignee, '李四');
  const back = DesktopMerge.normalizeSnapshot(snap);
  assert.equal(back.tasks[0].assignee, '李四', 'desktop reads the assignee written by the phone');
});
