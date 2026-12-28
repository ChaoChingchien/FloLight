'use strict';

/**
 * 手机端（mobile/core.js）与桌面端共享同一套同步文件格式和合并语义。
 * 这里验证：mobile/core.js 的 LWW 合并、墓碑、快照构建，以及与桌面端 merge.js 的输出一致。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const MobileCore = require('../mobile/core.js');
const DesktopMerge = require('../src/main/sync/merge.js');

const T0 = 1_800_000_000_000;

function task(id, over = {}) {
  return { id, title: `任务 ${id}`, notes: '', done: false, doneAt: null, due: null, priority: 0, createdAt: T0, updatedAt: T0, deleted: false, deletedAt: null, order: 0, ...over };
}
function note(id, over = {}) {
  return { id, title: `笔记 ${id}`, body: '', pinned: false, createdAt: T0, updatedAt: T0, deleted: false, deletedAt: null, ...over };
}

test('mobile core: normalisation tolerates junk and invalid dates', () => {
  assert.equal(MobileCore.normalizeTask(null), null);
  assert.equal(MobileCore.normalizeTask({ id: 'x', title: '' }), null);
  const t = MobileCore.normalizeTask({ id: 'a', title: '写周报', due: '2026-13-99', priority: 9, extra: 1 });
  assert.equal(t.due, null);
  assert.equal(t.priority, 0);
  assert.equal(MobileCore.normalizeTask({ id: 'b', title: 'ok', due: '2027-01-02', priority: 3 }).due, '2027-01-02');
  assert.equal(MobileCore.normalizeNote({ id: 'n' }), null);
  assert.equal(MobileCore.normalizeNote({ id: 'n', createdAt: 5 }).pinned, false);
});

test('mobile core: mergeTasks keeps the newer edit, tombstones stick, unchanged data does not trigger push', () => {
  const local = [task('a', { title: '旧' }), task('b', { done: true, doneAt: T0 + 5, updatedAt: T0 + 5 })];
  const remote = [task('a', { title: '新', updatedAt: T0 + 10 }), task('b', { done: true, doneAt: T0 + 5, updatedAt: T0 + 5 })];
  const r = MobileCore.mergeTasks(local, remote);
  assert.equal(r.tasks.find((x) => x.id === 'a').title, '新');
  assert.equal(r.tookRemote, true);
  assert.equal(r.localNeedsPush, false);

  const tomb = task('a', { deleted: true, deletedAt: T0 + 50, updatedAt: T0 + 50, title: '' });
  const r2 = MobileCore.mergeTasks([task('a', { updatedAt: T0 + 20 })], [tomb]);
  assert.equal(r2.tasks[0].deleted, true);

  const same = MobileCore.mergeTasks(remote, [...remote].reverse());
  assert.equal(same.localNeedsPush, false);
  assert.equal(same.tookRemote, false);
});

test('mobile core: mergeNotes is last-write-wins and flags a push only when local is ahead', () => {
  const local = [note('n1', { body: '本机新写的', updatedAt: T0 + 30 }), note('n2', { pinned: false })];
  const remote = [note('n1', { body: '云端旧的', updatedAt: T0 + 10 }), note('n2', { pinned: true, updatedAt: T0 + 20 }), note('n3')];
  const r = MobileCore.mergeNotes(local, remote);
  const byId = Object.fromEntries(r.notes.map((n) => [n.id, n]));
  assert.equal(byId.n1.body, '本机新写的');
  assert.equal(byId.n2.pinned, true);
  assert.equal(byId.n3.title, '笔记 n3');
  assert.equal(r.localNeedsPush, true);
  assert.equal(r.tookRemote, true);
});

test('mobile core: snapshot format is accepted by the desktop merge and vice versa', () => {
  const now = T0 + 1000;
  const snap = MobileCore.buildSnapshot(
    [task('a'), task('old', { deleted: true, deletedAt: now - 40 * 24 * 3600 * 1000, updatedAt: now - 40 * 24 * 3600 * 1000 })],
    now,
    [note('n1', { body: '你好，手机' })],
  );
  assert.deepEqual(snap.tasks.map((t) => t.id), ['a'], 'old tombstone pruned');
  const desktopView = DesktopMerge.normalizeSnapshot(snap);
  assert.ok(desktopView, 'desktop accepts the mobile snapshot');
  assert.equal(desktopView.notes.length, 1);
  assert.equal(desktopView.notes[0].body, '你好，手机');

  const desktopSnap = DesktopMerge.buildSnapshot([task('d1')], now, [note('dn', { title: '桌面笔记' })]);
  const mobileView = MobileCore.normalizeSnapshot(desktopSnap);
  assert.ok(mobileView, 'mobile accepts the desktop snapshot');
  assert.equal(mobileView.notes[0].title, '桌面笔记');
  assert.equal(mobileView.tasks[0].id, 'd1');
});

test('mobile core: two-way merge round-trip with desktop semantics (phone edit + desktop note)', () => {
  // 手机新增一条任务和一篇笔记 → 桌面合并
  const phoneSnap = MobileCore.buildSnapshot([task('p1', { title: '手机上记的待办', updatedAt: T0 + 5 })], T0 + 6, [note('pn1', { body: '手机笔记', updatedAt: T0 + 5 })]);
  const m1 = DesktopMerge.mergeTasks([task('d1', { updatedAt: T0 })], phoneSnap.tasks);
  const m2 = DesktopMerge.mergeNotes([note('dn1', { updatedAt: T0 })], phoneSnap.notes);
  assert.deepEqual(m1.tasks.map((t) => t.id).sort(), ['d1', 'p1']);
  assert.equal(m1.tookRemote, true);
  assert.equal(m1.localNeedsPush, true, 'desktop has its own task to push back');
  assert.deepEqual(m2.notes.map((n) => n.id).sort(), ['dn1', 'pn1']);

  // 桌面把合并结果写回 → 手机再合并（手机端此前只有 p1/pn1）
  const desktopSnap = DesktopMerge.buildSnapshot(m1.tasks, T0 + 10, m2.notes);
  const phoneTasks = MobileCore.mergeTasks([task('p1', { title: '手机上记的待办', updatedAt: T0 + 5 })], desktopSnap.tasks);
  const phoneNotes = MobileCore.mergeNotes([note('pn1', { body: '手机笔记', updatedAt: T0 + 5 })], desktopSnap.notes);
  assert.deepEqual(phoneTasks.tasks.map((t) => t.id).sort(), ['d1', 'p1']);
  assert.equal(phoneTasks.localNeedsPush, false);
  assert.equal(phoneTasks.tookRemote, true);
  assert.deepEqual(phoneNotes.notes.map((n) => n.id).sort(), ['dn1', 'pn1']);
});
