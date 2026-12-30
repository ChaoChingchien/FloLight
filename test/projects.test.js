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
