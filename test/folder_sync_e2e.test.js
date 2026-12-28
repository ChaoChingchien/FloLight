'use strict';

/**
 * 端到端：两台设备通过同一个「同步文件夹」交换待办（等价于把文件夹放在 Google Drive / OneDrive / 群晖 Drive 的同步目录里）。
 * 用真实的 FolderProvider + mergeTasks/buildSnapshot 走完整 pull → merge → push 流程。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { FolderProvider } = require('../src/main/sync/folder');
const { mergeTasks, buildSnapshot } = require('../src/main/sync/merge');

const T0 = 1_800_000_000_000;

function local(id, over = {}) {
  return {
    id,
    title: `任务 ${id}`,
    notes: '',
    done: false,
    doneAt: null,
    due: null,
    priority: 0,
    createdAt: T0,
    updatedAt: T0,
    deleted: false,
    deletedAt: null,
    order: 0,
    ...over,
  };
}

/** 与 main.js 的 syncNow 相同的合并策略：pull → merge → 需要时 push */
async function syncDevice(provider, localTasks, now) {
  const remote = await provider.pull();
  const res = mergeTasks(localTasks, remote ? remote.tasks : []);
  if (!remote || res.localNeedsPush) {
    await provider.push(buildSnapshot(res.tasks, now));
  }
  return res;
}

const openIds = (tasks) => tasks.filter((t) => !t.deleted && !t.done).map((t) => t.id).sort();

test('folder sync end-to-end: two devices converge, deletions and completions propagate', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'floatdo-sync-'));
  try {
    const shared = new FolderProvider({ dir });
    assert.match(await shared.test(), /可读写/, 'folder probe succeeds');
    assert.equal(await shared.pull(), null, 'empty folder has no snapshot yet');

    // 设备 A：两项待办，首次同步把快照推到文件夹
    const deviceA = new FolderProvider({ dir });
    let tasksA = [local('a1', { title: '写季度复盘' }), local('a2', { title: '给客户回电话' })];
    let res = await syncDevice(deviceA, tasksA, T0 + 1000);
    assert.equal(res.localNeedsPush, true);
    tasksA = res.tasks;

    // 设备 B：空库，同步后拿到 A 的两项
    const deviceB = new FolderProvider({ dir });
    let tasksB = [];
    res = await syncDevice(deviceB, tasksB, T0 + 2000);
    assert.equal(res.tookRemote, true);
    tasksB = res.tasks;
    assert.deepEqual(openIds(tasksB), ['a1', 'a2']);

    // 设备 B 上：新增 b1、完成 a2、删除 a1（写入墓碑）
    tasksB = [
      ...tasksB.map((t) => {
        if (t.id === 'a2') return { ...t, done: true, doneAt: T0 + 3000, updatedAt: T0 + 3000 };
        if (t.id === 'a1') return { ...t, deleted: true, deletedAt: T0 + 4000, updatedAt: T0 + 4000 };
        return t;
      }),
      local('b1', { title: '订周五的会议室', due: '2027-01-02', priority: 2, updatedAt: T0 + 5000 }),
    ];
    res = await syncDevice(deviceB, tasksB, T0 + 6000);
    assert.equal(res.localNeedsPush, true, 'B pushes its changes');
    tasksB = res.tasks;

    // 设备 A 再同步：拿到 B 的新增、完成和删除
    res = await syncDevice(deviceA, tasksA, T0 + 7000);
    assert.equal(res.localNeedsPush, false, 'A is fully up to date after pulling');
    tasksA = res.tasks;
    assert.deepEqual(openIds(tasksA), ['b1']);
    assert.equal(tasksA.find((t) => t.id === 'a1').deleted, true);
    assert.equal(tasksA.find((t) => t.id === 'a2').done, true);
    const b1 = tasksA.find((t) => t.id === 'b1');
    assert.equal(b1.due, '2027-01-02');
    assert.equal(b1.priority, 2);

    // 两台设备再次同步：没有新改动时不会再推送（不会来回写文件）
    const snapBefore = await fs.readFile(path.join(dir, 'floatdo-sync.json'), 'utf8');
    res = await syncDevice(deviceA, tasksA, T0 + 8000);
    assert.equal(res.localNeedsPush, false);
    assert.equal(res.tookRemote, false);
    const snapAfter = await fs.readFile(path.join(dir, 'floatdo-sync.json'), 'utf8');
    assert.equal(snapAfter, snapBefore, 'snapshot file untouched when nothing changed');
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
