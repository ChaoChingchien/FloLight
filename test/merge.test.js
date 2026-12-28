'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { mergeTasks, normalizeTask, normalizeSnapshot, pruneTombstones, buildSnapshot } = require('../src/main/sync/merge');

const base = { notes: '', done: false, doneAt: null, due: null, priority: 0, createdAt: 1000, deleted: false, deletedAt: null, order: 0 };

function task(over) {
  return { ...base, id: 't1', title: 'A', updatedAt: 1000, ...over };
}

test('normalizeTask rejects invalid records and clamps fields', () => {
  assert.equal(normalizeTask(null), null);
  assert.equal(normalizeTask({ id: 'x' }), null); // no title
  assert.equal(normalizeTask({ id: 'x', title: 'ok', deleted: true }).title, 'ok');
  const n = normalizeTask({ id: 'x', title: 'ok', priority: 99, due: '2026-13-99', updatedAt: 'nope' });
  assert.equal(n.priority, 0);
  assert.equal(n.due, null);
  assert.equal(n.updatedAt, 0);
});

test('mergeTasks: newer updatedAt wins, missing tasks are kept on both sides', () => {
  const local = [task({ id: 'a', title: 'local-a', updatedAt: 2000 }), task({ id: 'b', title: 'local-b', updatedAt: 1000 })];
  const remote = [task({ id: 'a', title: 'remote-a', updatedAt: 1000 }), task({ id: 'c', title: 'remote-c', updatedAt: 500 })];
  const res = mergeTasks(local, remote);
  const byId = Object.fromEntries(res.tasks.map((x) => [x.id, x]));
  assert.equal(byId.a.title, 'local-a');
  assert.equal(byId.b.title, 'local-b');
  assert.equal(byId.c.title, 'remote-c');
  assert.equal(res.tookRemote, true);
  assert.equal(res.localNeedsPush, true);
});

test('mergeTasks: remote newer wins and does not require a push when local is a subset', () => {
  const local = [task({ id: 'a', title: 'old', updatedAt: 1000 })];
  const remote = [task({ id: 'a', title: 'new', updatedAt: 2000 })];
  const res = mergeTasks(local, remote);
  assert.equal(res.tasks[0].title, 'new');
  assert.equal(res.tookRemote, true);
  assert.equal(res.localNeedsPush, false);
});

test('mergeTasks: identical data requires no push', () => {
  const t = task({ id: 'a', updatedAt: 1000 });
  const res = mergeTasks([t], [t]);
  assert.equal(res.tookRemote, false);
  assert.equal(res.localNeedsPush, false);
});

test('mergeTasks: deletion tombstone wins over older live task, newer local edit wins over older tombstone', () => {
  const live = task({ id: 'a', title: 'A', updatedAt: 1000 });
  const tomb = task({ id: 'a', title: 'A', deleted: true, deletedAt: 2000, updatedAt: 2000 });
  const r1 = mergeTasks([live], [tomb]);
  assert.equal(r1.tasks[0].deleted, true);
  assert.equal(r1.tookRemote, true);
  assert.equal(r1.localNeedsPush, false);

  // local kept the task (and edited it) after the remote tombstone was created
  const newerLive = task({ id: 'a', title: 'A2', updatedAt: 3000 });
  const r2 = mergeTasks([newerLive], [tomb]);
  assert.equal(r2.tasks[0].deleted, false);
  assert.equal(r2.tasks[0].title, 'A2');
  assert.equal(r2.tookRemote, false);
  assert.equal(r2.localNeedsPush, true);
});

test('mergeTasks: equal timestamps prefer local but flag push when content differs', () => {
  const l = task({ id: 'a', title: 'L', updatedAt: 1000 });
  const r = task({ id: 'a', title: 'R', updatedAt: 1000 });
  const res = mergeTasks([l], [r]);
  assert.equal(res.tasks[0].title, 'L');
  assert.equal(res.localNeedsPush, true);
  assert.equal(res.tookRemote, false);
});

test('normalizeSnapshot tolerates junk and duplicates', () => {
  assert.equal(normalizeSnapshot({}), null);
  assert.equal(normalizeSnapshot('x'), null);
  const snap = normalizeSnapshot({ tasks: [task({ id: 'a' }), task({ id: 'a', title: 'dup' }), { id: 'b' }, null, 5], updatedAt: 7 });
  assert.equal(snap.tasks.length, 1);
  assert.equal(snap.updatedAt, 7);
});

test('tombstones are pruned after 30 days in snapshots', () => {
  const now = 100 * 24 * 3600 * 1000;
  const old = task({ id: 'old', deleted: true, deletedAt: now - 31 * 24 * 3600 * 1000, updatedAt: now - 31 * 24 * 3600 * 1000 });
  const recent = task({ id: 'recent', deleted: true, deletedAt: now - 2 * 24 * 3600 * 1000, updatedAt: now - 2 * 24 * 3600 * 1000 });
  const live = task({ id: 'live', createdAt: 0, updatedAt: 10 });
  const kept = pruneTombstones([old, recent, live], now).map((x) => x.id);
  assert.deepEqual(kept, ['recent', 'live']);
  const snap = buildSnapshot([old, recent, live], now);
  assert.deepEqual(snap.tasks.map((x) => x.id).sort(), ['live', 'recent']);
  assert.equal(snap.app, 'floatdo');
});
