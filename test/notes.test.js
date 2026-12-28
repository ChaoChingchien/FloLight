'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  normalizeNote, normalizeSnapshot, mergeNotes, mergeTasks, buildSnapshot,
} = require('../src/main/sync/merge');
const { FolderProvider } = require('../src/main/sync/folder');

const T0 = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

function note(id, over = {}) {
  return {
    id,
    title: `笔记 ${id}`,
    body: '',
    pinned: false,
    createdAt: T0,
    updatedAt: T0,
    deleted: false,
    deletedAt: null,
    ...over,
  };
}

test('normalizeNote rejects junk and clamps fields', () => {
  assert.equal(normalizeNote(null), null);
  assert.equal(normalizeNote('x'), null);
  assert.equal(normalizeNote({ title: '没有 id' }), null);
  assert.equal(normalizeNote({ id: 'empty' }), null, 'empty note without timestamps is dropped');
  const n = normalizeNote({ id: 'n1', title: 'a'.repeat(300), body: 'b'.repeat(30000), pinned: 1, createdAt: 5, updatedAt: 6 });
  assert.equal(n.title.length, 200);
  assert.equal(n.body.length, 20000);
  assert.equal(n.pinned, true);
  assert.equal(n.updatedAt, 6);
  assert.equal(normalizeNote({ id: 'n2', createdAt: 1 }).pinned, false);
});

test('normalizeSnapshot: old sync files without notes yield an empty notes array', () => {
  const old = normalizeSnapshot({ tasks: [note('t1')], updatedAt: 3 });
  assert.ok(old);
  assert.deepEqual(old.notes, []);
  const withNotes = normalizeSnapshot({
    tasks: [],
    notes: [note('a'), note('a', { title: 'dup' }), { id: 'b' }, null],
    updatedAt: 4,
  });
  assert.deepEqual(withNotes.notes.map((n) => n.id), ['a']);
  assert.equal(withNotes.notes[0].title, '笔记 a');
});

test('mergeNotes: newer remote edit wins and is taken over', () => {
  const local = [note('a', { body: '旧内容' })];
  const remote = [note('a', { body: '新内容', updatedAt: T0 + 10 })];
  const r = mergeNotes(local, remote);
  assert.equal(r.notes[0].body, '新内容');
  assert.equal(r.tookRemote, true);
  assert.equal(r.localNeedsPush, false);
});

test('mergeNotes: newer local edit wins and must be pushed', () => {
  const local = [note('a', { body: '本机刚写的', updatedAt: T0 + 20 })];
  const remote = [note('a', { body: '云端旧的', updatedAt: T0 + 10 })];
  const r = mergeNotes(local, remote);
  assert.equal(r.notes[0].body, '本机刚写的');
  assert.equal(r.localNeedsPush, true);
  assert.equal(r.tookRemote, false);
});

test('mergeNotes: notes only on one side are kept and the missing side gets flagged for push', () => {
  const localOnly = mergeNotes([note('local-1')], []);
  assert.equal(localOnly.localNeedsPush, true);
  assert.deepEqual(localOnly.notes.map((n) => n.id), ['local-1']);
  const remoteOnly = mergeNotes([], [note('remote-1')]);
  assert.equal(remoteOnly.tookRemote, true);
  assert.equal(remoteOnly.localNeedsPush, false);
  assert.deepEqual(remoteOnly.notes.map((n) => n.id), ['remote-1']);
});

test('mergeNotes: tombstones delete a note and a strictly newer edit can revive it', () => {
  const tomb = note('a', { deleted: true, deletedAt: T0 + 50, updatedAt: T0 + 50, title: '' });
  const r1 = mergeNotes([note('a')], [tomb]);
  assert.equal(r1.notes[0].deleted, true);

  const revived = note('a', { title: '又需要了', updatedAt: T0 + 60 });
  const r2 = mergeNotes([tomb], [revived]);
  assert.equal(r2.notes[0].deleted, false);
  assert.equal(r2.notes[0].title, '又需要了');
  assert.equal(r2.tookRemote, true);
});

test('mergeNotes does not flag a push when both sides are already identical', () => {
  const a = [note('a', { updatedAt: T0 + 5 }), note('b', { pinned: true, updatedAt: T0 + 6 })];
  const b = [note('b', { pinned: true, updatedAt: T0 + 6 }), note('a', { updatedAt: T0 + 5 })];
  const r = mergeNotes(a, b);
  assert.equal(r.localNeedsPush, false);
  assert.equal(r.tookRemote, false);
  assert.deepEqual(r.notes.map((n) => n.id), ['a', 'b']);
});

test('buildSnapshot keeps recent note tombstones but prunes old ones, alongside tasks', () => {
  const now = T0 + 40 * DAY;
  const oldTomb = note('old', { deleted: true, deletedAt: now - 31 * DAY, updatedAt: now - 31 * DAY });
  const freshTomb = note('fresh', { deleted: true, deletedAt: now - DAY, updatedAt: now - DAY });
  const live = note('live', { body: '保留', updatedAt: now - DAY });
  const snap = buildSnapshot([{ id: 't1', title: '任务', createdAt: 1, updatedAt: 2 }], now, [oldTomb, freshTomb, live]);
  assert.deepEqual(snap.tasks.map((t) => t.id), ['t1']);
  assert.deepEqual(snap.notes.map((n) => n.id).sort(), ['fresh', 'live']);
});

test('folder sync end-to-end: notes travel with tasks between two devices', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'floatdo-notes-sync-'));
  try {
    const provider = new FolderProvider({ dir });
    async function sync(localTasks, localNotes, now) {
      const remote = await provider.pull();
      const mt = mergeTasks(localTasks, remote ? remote.tasks : []);
      const mn = mergeNotes(localNotes, remote ? remote.notes : []);
      const tookRemote = mt.tookRemote || mn.tookRemote;
      if (!remote || mt.localNeedsPush || mn.localNeedsPush) {
        const snap = buildSnapshot(mt.tasks, now, mn.notes);
        await provider.push(snap);
        return { tasks: snap.tasks, notes: snap.notes, tookRemote, pushed: true };
      }
      return { tasks: mt.tasks, notes: mn.notes, tookRemote, pushed: false };
    }

    // 设备 A：一篇笔记 + 一条待办
    const deviceA = await sync([{ id: 't1', title: '交周报', createdAt: 1, updatedAt: 2 }], [note('n1', { title: '周会纪要', body: '一、进度\n二、风险', updatedAt: T0 + 1 })], T0 + 10);
    assert.equal(deviceA.pushed, true);

    // 设备 B：空库同步后拿到 A 的笔记
    let deviceB = await sync([], [], T0 + 20);
    assert.equal(deviceB.notes.length, 1);
    assert.equal(deviceB.notes[0].title, '周会纪要');
    assert.equal(deviceB.tasks.length, 1);

    // 设备 B 修改笔记正文并置顶、删除后新建
    deviceB = await sync([], [
      note('n1', { title: '周会纪要', body: '一、进度\n二、风险\n三、下周计划', pinned: true, updatedAt: T0 + 30 }),
    ], T0 + 40);
    assert.equal(deviceB.pushed, true);

    // 设备 A 再次同步：合并到 B 的修改
    const deviceA2 = await sync(deviceA.tasks, deviceA.notes, T0 + 50);
    assert.equal(deviceA2.tookRemote, true);
    const merged = deviceA2.notes.find((n) => n.id === 'n1');
    assert.equal(merged.pinned, true);
    assert.match(merged.body, /下周计划/);

    // 设备 A 删除该笔记，设备 B 同步后也消失（墓碑传播）
    await sync(deviceA2.tasks, [note('n1', { deleted: true, deletedAt: T0 + 60, updatedAt: T0 + 60, title: '' })], T0 + 70);
    const deviceB2 = await sync(deviceB.tasks, deviceB.notes, T0 + 80);
    assert.equal(deviceB2.notes.find((n) => n.id === 'n1').deleted, true);
    assert.equal(deviceB2.notes.filter((n) => !n.deleted).length, 0);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
