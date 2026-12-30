'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const {
  normalizeTask, normalizeProject, normalizeSnapshot, mergeTasks, mergeProjects, buildSnapshot,
} = require('../src/main/sync/merge');
const { MODULES, moduleOn } = require('../src/main/modules');
const { Store } = require('../src/main/store');
const Core = require('../mobile/core');

function makeTask(over = {}) {
  return {
    id: 't1', title: '写周报', notes: '', done: false, doneAt: null, due: null, priority: 0,
    assignee: '', repeat: '', projectId: '', status: '', createdAt: 1000, updatedAt: 1000, deleted: false, deletedAt: null, order: 1,
    ...over,
  };
}

function makeProject(over = {}) {
  return {
    id: 'p1', name: '项目 A', color: '#3B82F6', createdAt: 1000, updatedAt: 1000, deleted: false, deletedAt: null, order: 1,
    ...over,
  };
}

test('module registry: projects / kanban are optional extension modules, off by default', () => {
  const ids = MODULES.map((m) => m.id);
  assert.ok(ids.includes('projects'));
  assert.ok(ids.includes('kanban'));
  const p = MODULES.find((m) => m.id === 'projects');
  const k = MODULES.find((m) => m.id === 'kanban');
  assert.equal(p.kind, 'ext');
  assert.equal(k.kind, 'ext');
  assert.equal(moduleOn({}, 'projects'), false);
  assert.equal(moduleOn({}, 'kanban'), false);
  assert.equal(moduleOn({ modules: { kanban: true } }, 'kanban'), true);
  assert.ok(p.desc.length > 10 && k.desc.length > 10);
});

test('normalizeTask: keeps projectId/status, rejects junk status and overlong ids', () => {
  const t = normalizeTask(makeTask({ projectId: 'p1', status: 'doing' }));
  assert.equal(t.projectId, 'p1');
  assert.equal(t.status, 'doing');
  assert.equal(normalizeTask(makeTask({ status: 'done' })).status, '');
  assert.equal(normalizeTask(makeTask({ projectId: 123 })).projectId, '');
  assert.equal(normalizeTask(makeTask({ projectId: 'x'.repeat(200) })).projectId.length, 80);
});

test('normalizeProject: trims name, validates colour, requires name unless tombstone', () => {
  const p = normalizeProject({ id: 'p1', name: '  项目   A  ', color: 'red' });
  assert.equal(p.name, '项目 A');
  assert.match(p.color, /^#[0-9a-fA-F]{6}$/);
  assert.equal(p.color, '#D9552A');
  assert.equal(normalizeProject({ id: 'p2', name: '' }), null);
  const dead = normalizeProject({ id: 'p2', name: '', deleted: true, deletedAt: 5, updatedAt: 5 });
  assert.equal(dead.deleted, true);
});

test('snapshot: legacy files without projects load as [], projects survive round trip', () => {
  const legacy = normalizeSnapshot({ tasks: [makeTask()] });
  assert.deepEqual(legacy.projects, []);
  const snap = normalizeSnapshot({ tasks: [makeTask({ projectId: 'p1' })], projects: [makeProject()], notes: [] });
  assert.equal(snap.projects.length, 1);
  assert.equal(snap.projects[0].name, '项目 A');
  assert.equal(snap.tasks[0].projectId, 'p1');
  // 重复 id 去重
  const dup = normalizeSnapshot({ tasks: [], projects: [makeProject(), makeProject({ name: '重复' })] });
  assert.equal(dup.projects.length, 1);
});

test('mergeTasks: projectId / status changes need a push; newer remote wins', () => {
  const local = [makeTask({ projectId: 'p1', status: 'doing' })];
  const remoteOld = [makeTask({ projectId: '', status: '' })];
  const same = mergeTasks(local, remoteOld);
  assert.equal(same.localNeedsPush, true);
  assert.equal(same.tookRemote, false);
  assert.equal(same.tasks[0].projectId, 'p1');

  const remoteNew = [makeTask({ projectId: 'p2', status: 'doing', updatedAt: 2000 })];
  const win = mergeTasks(local, remoteNew);
  assert.equal(win.tookRemote, true);
  assert.equal(win.tasks[0].projectId, 'p2');
});

test('mergeProjects: LWW, local-only pushes, tombstones stick and prune after 30 days', () => {
  const local = [makeProject({ name: '旧名字' })];
  const remoteNew = [makeProject({ name: '新名字', updatedAt: 2000 })];
  const r = mergeProjects(local, remoteNew);
  assert.equal(r.tookRemote, true);
  assert.equal(r.projects[0].name, '新名字');

  const localOnly = mergeProjects([makeProject()], []);
  assert.equal(localOnly.localNeedsPush, true);
  assert.equal(localOnly.projects.length, 1);

  const remoteDeleted = mergeProjects([makeProject()], [makeProject({ deleted: true, deletedAt: 1500, updatedAt: 1500, name: '' })]);
  assert.equal(remoteDeleted.tookRemote, true);
  assert.equal(remoteDeleted.projects[0].deleted, true);

  const now = 10_000_000_000;
  const old = mergeProjects([], [makeProject({ deleted: true, deletedAt: 1, updatedAt: 1 })]).projects;
  assert.equal(buildSnapshot([], now, [], old).projects.length, 0);
  const fresh = mergeProjects([], [makeProject({ deleted: true, deletedAt: now - 1000, updatedAt: now - 1000, deleted: true })]).projects;
  assert.equal(buildSnapshot([], now, [], fresh).projects.length, 1);
  assert.deepEqual(buildSnapshot([], now).projects, []);
});

test('mobile core mirrors project merge semantics', () => {
  const snap = Core.normalizeSnapshot({ tasks: [makeTask({ projectId: 'p1', status: 'doing' })], projects: [makeProject()] });
  assert.equal(snap.projects.length, 1);
  assert.equal(snap.tasks[0].projectId, 'p1');
  assert.equal(snap.tasks[0].status, 'doing');
  const m = Core.mergeProjects([makeProject({ name: 'a' })], [makeProject({ name: 'b', updatedAt: 2000 })]);
  assert.equal(m.projects[0].name, 'b');
  const mt = Core.mergeTasks([makeTask({ projectId: 'p1' })], [makeTask({ projectId: '' })]);
  assert.equal(mt.localNeedsPush, true);
  const built = Core.buildSnapshot([makeTask({ projectId: 'p1' })], 5000, [], [makeProject()]);
  assert.equal(built.projects.length, 1);
  assert.equal(built.tasks[0].projectId, 'p1');
});

test('store: project CRUD, task assignment, delete moves tasks back to unassigned', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floatdo-proj-'));
  const s = new Store(dir);
  const p1 = s.addProject({ name: '项目 A', color: '#3B82F6' });
  assert.throws(() => s.addProject({ name: '项目 A' }), /同名/);
  assert.throws(() => s.addProject({ name: '  ' }), /不能为空/);
  const p2 = s.updateProject(p1.id, { name: '项目 A2', color: 'nope' });
  assert.equal(p2.name, '项目 A2');
  assert.equal(p2.color, '#D9552A');
  const t = s.addTask({ title: '任务一', projectId: p1.id, status: 'doing' });
  assert.equal(t.projectId, p1.id);
  assert.equal(t.status, 'doing');
  const t2 = s.addTask({ title: '任务二' });
  s.updateTask(t2.id, { projectId: p1.id });
  s.updateTask(t2.id, { status: 'todo' });
  assert.equal(s.findLocalTask(t2.id).projectId, p1.id);
  assert.equal(s.findLocalTask(t2.id).status, 'todo');
  s.setTaskDone(t.id, true);
  assert.equal(s.findLocalTask(t.id).done, true);
  s.setTaskDone(t.id, false);
  const moved = s.deleteProject(p1.id);
  assert.equal(moved, 2);
  assert.equal(s.findProject(p1.id), null);
  assert.equal(s.findLocalTask(t.id).projectId, '');
  assert.equal(s.findLocalTask(t2.id).projectId, '');
  assert.ok(s.findLocalTask(t.id), 'task itself is kept');
  const np = s.addProject({ name: '项目 B' });
  assert.notEqual(np.color, undefined);
  assert.equal(s.projects.filter((x) => !x.deleted).length, 1);
});

test('tags & checklist: normalized, deduped, clamped; modules registered as ext/off', () => {
  const { normalizeTags, normalizeChecklist } = require('../src/main/sync/merge');
  const ids = MODULES.map((m) => m.id);
  for (const id of ['subtasks', 'tags', 'insights', 'carry']) {
    assert.ok(ids.includes(id), `module ${id} registered`);
    assert.equal(MODULES.find((m) => m.id === id).kind, 'ext');
    assert.equal(moduleOn({}, id), false);
  }
  assert.deepEqual(normalizeTags(['#工作', '工作', 'P1', '  ', '#A B', 'x'.repeat(50)]), ['工作', 'P1', 'AB', 'x'.repeat(20)]);
  assert.equal(normalizeTags(Array.from({ length: 20 }, (_, i) => 't' + i)).length, 8);
  assert.deepEqual(normalizeTags('nope'), []);
  const cl = normalizeChecklist([{ text: '  step  one  ', done: true }, { text: '' }, null, { id: 'k1', text: 'two' }, 'x']);
  assert.deepEqual(cl, [{ id: 'c1', text: 'step one', done: true }, { id: 'k1', text: 'two', done: false }]);
  assert.equal(normalizeChecklist(Array.from({ length: 40 }, (_, i) => ({ text: 's' + i }))).length, 30);

  const t = normalizeTask(makeTask({ tags: ['#A', 'B'], checklist: [{ text: 'x', done: false }] }));
  assert.deepEqual(t.tags, ['A', 'B']);
  assert.equal(t.checklist.length, 1);
  // 标签或步骤变化要触发推送
  const m = mergeTasks([makeTask({ tags: ['a'] })], [makeTask({ tags: [] })]);
  assert.equal(m.localNeedsPush, true);
  const m2 = mergeTasks([makeTask({ checklist: [{ id: 'c1', text: 'x', done: false }] })], [makeTask({ checklist: [] })]);
  assert.equal(m2.localNeedsPush, true);
  const m3 = mergeTasks([makeTask({ tags: ['a'] })], [makeTask({ tags: ['a'] })]);
  assert.equal(m3.localNeedsPush, false);
});

test('mobile core keeps tags/checklist and store saves them', () => {
  const t = Core.normalizeTask(makeTask({ tags: ['#工作', 'P1'], checklist: [{ text: '第一步', done: true }] }));
  assert.deepEqual(t.tags, ['工作', 'P1']);
  assert.equal(t.checklist[0].done, true);
  const snap = Core.buildSnapshot([t], 5000, [], []);
  assert.deepEqual(snap.tasks[0].tags, ['工作', 'P1']);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floatdo-tags-'));
  const s = new Store(dir);
  const task = s.addTask({ title: '带标签的任务', tags: ['#项目', '紧急'], checklist: [{ id: 'a', text: '第一步', done: false }] });
  assert.deepEqual(task.tags, ['项目', '紧急']);
  assert.equal(task.checklist.length, 1);
  s.updateTask(task.id, { tags: ['改'], checklist: [{ id: 'a', text: '改', done: true }] });
  assert.deepEqual(s.findLocalTask(task.id).tags, ['改']);
  assert.equal(s.findLocalTask(task.id).checklist[0].done, true);
});

test('lite dueTime/dueAt fields survive normalizeTask and mergeTasks (and mobile core)', () => {
  const t = normalizeTask(makeTask({ due: '2026-12-31', dueTime: '15:00', dueAt: '2026-12-31T15:00:00+08:00', allDay: false }));
  assert.equal(t.dueTime, '15:00');
  assert.equal(t.dueAt, '2026-12-31T15:00:00+08:00');
  assert.equal(t.allDay, false);
  const m = mergeTasks([t], [normalizeTask(makeTask({ due: '2026-12-31', dueTime: '16:30', dueAt: '2026-12-31T16:30:00+08:00', updatedAt: 2000 }))]);
  assert.equal(m.tasks[0].dueTime, '16:30');
  assert.equal(m.tookRemote, true);
  const localNewer = normalizeTask({ ...t, dueTime: '17:00', updatedAt: 3000 });
  const mPush = mergeTasks([localNewer], [t]);
  assert.equal(mPush.localNeedsPush, true);
  const mt = Core.normalizeTask(makeTask({ dueTime: '9:30', dueAt: '2026-12-31T09:30:00+08:00' }));
  assert.equal(mt.dueTime, '09:30');
  assert.equal(mt.dueAt, '2026-12-31T09:30:00+08:00');
});
