'use strict';

/** 团队协作 v1：共享 floatdo-team.json 的数据规范化、LWW 合并、墓碑与「发布 → 接收 → 完成回执」端到端。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {
  normalizeDispatch, mergeDispatches, pruneDispatchTombstones, buildTeamSnapshot, normalizeTeamSnapshot, collectMembers,
} = require('../src/main/team');
const { FolderProvider } = require('../src/main/sync/folder');

const T0 = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

function disp(id, over = {}) {
  return { id, title: `派发 ${id}`, notes: '', assignee: '李四', from: '张三', due: null, priority: 0, status: 'open', createdAt: T0, updatedAt: T0, doneAt: null, deleted: false, deletedAt: null, ...over };
}

test('normalizeDispatch validates id/title/status/date/priority', () => {
  assert.equal(normalizeDispatch(null), null);
  assert.equal(normalizeDispatch({ title: '没有 id' }), null);
  assert.equal(normalizeDispatch({ id: 'x', title: '  ' }), null);
  const d = normalizeDispatch({ id: 'd1', title: '  写  周报 ', assignee: ' 李四 ', from: ' 张三 ', due: '2026-13-40', priority: 9, status: 'weird', createdAt: 5, updatedAt: 6 });
  assert.equal(d.title, '写 周报');
  assert.equal(d.assignee, '李四');
  assert.equal(d.from, '张三');
  assert.equal(d.due, null);
  assert.equal(d.priority, 0);
  assert.equal(d.status, 'open');
  assert.equal(normalizeDispatch(disp('d2', { due: '2026-12-31', status: 'done' })).status, 'done');
  const tomb = normalizeDispatch({ id: 'd3', title: '', deleted: true, deletedAt: T0, updatedAt: T0 });
  assert.equal(tomb.deleted, true);
  assert.equal(tomb.title, '（已撤回）');
});

test('mergeDispatches: newer update wins, local-only items require push, identical does not', () => {
  const local = [disp('a', { title: '旧标题' }), disp('b')];
  const remote = [disp('a', { title: '新标题', updatedAt: T0 + 10 }), disp('b')];
  const r = mergeDispatches(local, remote);
  assert.equal(r.dispatches.find((d) => d.id === 'a').title, '新标题');
  assert.equal(r.tookRemote, true);
  assert.equal(r.localNeedsPush, false);

  const localNewer = mergeDispatches([disp('a', { status: 'done', doneAt: T0 + 30, updatedAt: T0 + 30 })], [disp('a', { updatedAt: T0 + 20 })]);
  assert.equal(localNewer.dispatches[0].status, 'done');
  assert.equal(localNewer.localNeedsPush, true);

  const onlyLocal = mergeDispatches([disp('c')], []);
  assert.equal(onlyLocal.localNeedsPush, true);
  const onlyRemote = mergeDispatches([], [disp('c')]);
  assert.equal(onlyRemote.tookRemote, true);

  const same = mergeDispatches([disp('a', { updatedAt: T0 + 5 })], [disp('a', { updatedAt: T0 + 5 })]);
  assert.equal(same.localNeedsPush, false);
  assert.equal(same.tookRemote, false);
});

test('mergeDispatches: same timestamp but different assignee marks a push; tombstones delete and newer edit can reopen', () => {
  const r1 = mergeDispatches([disp('a', { assignee: '李四', updatedAt: T0 + 5 })], [disp('a', { assignee: '王五', updatedAt: T0 + 5 })]);
  assert.equal(r1.localNeedsPush, true);
  assert.equal(r1.dispatches[0].assignee, '李四');

  const tomb = disp('a', { deleted: true, deletedAt: T0 + 50, updatedAt: T0 + 50, title: '' });
  assert.equal(mergeDispatches([disp('a')], [tomb]).dispatches[0].deleted, true);
  assert.equal(mergeDispatches([tomb], [disp('a', { updatedAt: T0 + 60, title: '重新发布' })]).dispatches[0].deleted, false);
});

test('team snapshots prune old tombstones (60 days) and tolerate junk', () => {
  const now = T0 + 70 * DAY;
  const snap = buildTeamSnapshot(
    [disp('old', { deleted: true, deletedAt: now - 61 * DAY, updatedAt: now - 61 * DAY }), disp('fresh', { deleted: true, deletedAt: now - DAY, updatedAt: now - DAY }), disp('live')],
    now,
  );
  assert.equal(snap.app, 'floatdo-team');
  assert.deepEqual(snap.dispatches.map((d) => d.id).sort(), ['fresh', 'live']);
  assert.equal(pruneDispatchTombstones([], now).length, 0);

  assert.equal(normalizeTeamSnapshot(null), null);
  assert.equal(normalizeTeamSnapshot({ tasks: [] }), null);
  const back = normalizeTeamSnapshot({ dispatches: [disp('a'), disp('a', { title: 'dup' }), { id: 'b' }, null, 'x'] });
  assert.deepEqual(back.dispatches.map((d) => d.id), ['a']);
  assert.equal(back.dispatches[0].title, '派发 a');
});

test('collectMembers gathers assignees and senders, never empty, keeps my name first', () => {
  const members = collectMembers([disp('a', { assignee: '李四', from: '张三' }), disp('b', { assignee: '王五', from: '张三', deleted: true }), disp('c', { assignee: '李四', from: '' })], '张三');
  assert.deepEqual(members, ['张三', '李四']);
  assert.deepEqual(collectMembers([], ''), []);
});

test('team e2e via folder: 张三 publishes → 李四 receives & completes → 张三 sees the receipt', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'floatdo-team-'));
  try {
    const teamFile = 'floatdo-team.json';
    async function syncDevice(provider, localDispatches, now) {
      const remote = await provider.pull();
      const snapRemote = remote ? normalizeTeamSnapshot(remote) : null;
      const merge = snapRemote ? mergeDispatches(localDispatches, snapRemote.dispatches) : { dispatches: localDispatches, tookRemote: false, localNeedsPush: localDispatches.length > 0 };
      let pushed = false;
      let dispatches = merge.dispatches;
      if (snapRemote) {
        if (merge.localNeedsPush) {
          const snap = buildTeamSnapshot(merge.dispatches, now);
          await provider.push(snap);
          dispatches = snap.dispatches;
          pushed = true;
        }
      } else if (localDispatches.length) {
        const snap = buildTeamSnapshot(localDispatches, now);
        await provider.push(snap);
        dispatches = snap.dispatches;
        pushed = true;
      }
      return { dispatches, tookRemote: merge.tookRemote, pushed };
    }

    // 张三的电脑：发布一条派发给李四
    const zhang = new FolderProvider({ dir }, teamFile);
    const li = new FolderProvider({ dir }, teamFile);
    zhang.rawSnapshot = true;
    li.rawSnapshot = true;
    const d1 = disp('d1', { title: '周四前把报价单发给客户', assignee: '李四', from: '张三', due: '2026-12-31', priority: 2, createdAt: T0, updatedAt: T0 });
    let zhangState = await syncDevice(zhang, [d1], T0 + 1000);
    assert.equal(zhangState.pushed, true);

    // 李四的电脑：拉取后看到派给自己的任务
    let liState = await syncDevice(li, [], T0 + 2000);
    assert.equal(liState.tookRemote, true);
    const toLi = liState.dispatches.filter((d) => d.status === 'open' && d.assignee === '李四');
    assert.equal(toLi.length, 1);
    assert.equal(toLi[0].title, '周四前把报价单发给客户');

    // 李四完成并回执
    liState.dispatches = liState.dispatches.map((d) => (d.id === 'd1' ? { ...d, status: 'done', doneAt: T0 + 3000, updatedAt: T0 + 3000 } : d));
    liState = await syncDevice(li, liState.dispatches, T0 + 3000);
    assert.equal(liState.pushed, true);

    // 张三再同步：看到完成回执；李四的任务列表里不再有待办
    zhangState = await syncDevice(zhang, zhangState.dispatches, T0 + 4000);
    assert.equal(zhangState.tookRemote, true);
    assert.equal(zhangState.dispatches.find((d) => d.id === 'd1').status, 'done');
    assert.equal(zhangState.dispatches.filter((d) => d.assignee === '张三' && d.status === 'open').length, 0);

    // 张三撤回（墓碑）→ 李四同步后也看不到
    zhangState.dispatches = zhangState.dispatches.map((d) => (d.id === 'd1' ? { ...d, deleted: true, deletedAt: T0 + 5000, updatedAt: T0 + 5000 } : d));
    await syncDevice(zhang, zhangState.dispatches, T0 + 5000);
    liState = await syncDevice(li, liState.dispatches, T0 + 6000);
    assert.equal(liState.dispatches.find((d) => d.id === 'd1').deleted, true);

    // 文件确实是团队文件名，且与个人同步文件互不干扰
    const files = await fs.readdir(dir);
    assert.deepEqual(files, ['floatdo-team.json']);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
