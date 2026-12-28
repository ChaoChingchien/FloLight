'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { evaluateTask, applyFilter, normalizeFilter, DEFAULT_FILTER } = require('../src/main/dida/filter');

function t(over) {
  return {
    id: 'dida:1', source: 'dida', title: '写周报', notes: '', due: '2026-12-30', priority: 2,
    tags: [], listId: 'work', listName: '工作', listColor: '#f00', ...over,
  };
}

test('local tasks are never filtered', () => {
  const r = evaluateTask({ id: 'x', source: 'local', title: '交周报', listId: null }, { hideUndated: true, excludeKeywords: ['周报'] });
  assert.equal(r.visible, true);
});

test('exclude mode: nothing selected shows everything, selected list is hidden', () => {
  const task = t();
  assert.equal(evaluateTask(task, DEFAULT_FILTER).visible, true);
  const r = evaluateTask(task, { projectMode: 'exclude', projects: ['work'] });
  assert.equal(r.visible, false);
  assert.equal(r.code, 'project');
  assert.equal(evaluateTask(task, { projectMode: 'exclude', projects: ['life'] }).visible, true);
});

test('include mode: only selected lists show, empty selection hides everything', () => {
  const task = t();
  assert.equal(evaluateTask(task, { projectMode: 'include', projects: ['work'] }).visible, true);
  const none = evaluateTask(task, { projectMode: 'include', projects: [] });
  assert.equal(none.visible, false);
  assert.equal(none.code, 'project');
  assert.equal(evaluateTask(task, { projectMode: 'include', projects: ['life'] }).visible, false);
});

test('keywords match title, notes and tags case-insensitively', () => {
  const rules = { excludeKeywords: ['买菜', 'gym'] };
  assert.equal(evaluateTask(t({ title: '下班记得买菜' }), rules).visible, false);
  assert.equal(evaluateTask(t({ notes: '带 GYM 卡' }), rules).visible, false);
  assert.equal(evaluateTask(t({ tags: ['gym'] }), rules).visible, false);
  assert.equal(evaluateTask(t({ title: '写周报' }), rules).visible, true);
});

test('include keywords require at least one match', () => {
  const rules = { includeKeywords: ['项目', '客户'] };
  assert.equal(evaluateTask(t({ title: '客户回访' }), rules).visible, true);
  assert.equal(evaluateTask(t({ title: '整理桌面' }), rules).visible, false);
});

test('tags: exclude wins, include tags require one of them', () => {
  assert.equal(evaluateTask(t({ tags: ['生活'] }), { excludeTags: ['生活'] }).visible, false);
  assert.equal(evaluateTask(t({ tags: ['工作'] }), { excludeTags: ['生活'] }).visible, true);
  assert.equal(evaluateTask(t({ tags: ['工作', '重要'] }), { includeTags: ['工作'] }).visible, true);
  assert.equal(evaluateTask(t({ tags: [] }), { includeTags: ['工作'] }).visible, false);
  // exclude tag beats include tag
  assert.equal(evaluateTask(t({ tags: ['工作', '生活'] }), { includeTags: ['工作'], excludeTags: ['生活'] }).visible, false);
});

test('hideUndated hides only tasks without a due date', () => {
  const rules = { hideUndated: true };
  assert.equal(evaluateTask(t({ due: null }), rules).visible, false);
  assert.equal(evaluateTask(t({ due: '2026-12-30' }), rules).visible, true);
});

test('applyFilter splits visible and hidden with reasons', () => {
  const tasks = [
    t({ id: 'a', title: '写周报', listId: 'work' }),
    t({ id: 'b', title: '买菜', listId: 'life' }),
    t({ id: 'c', title: '健身', listId: 'life' }),
  ];
  const res = applyFilter(tasks, { projectMode: 'include', projects: ['work'] });
  assert.deepEqual(res.visible.map((x) => x.id), ['a']);
  assert.equal(res.hidden.length, 2);
  assert.ok(res.hidden.every((h) => h.reason === '不在选中的清单里'));
});

test('normalizeFilter trims, dedupes, strips # from tags and ignores junk', () => {
  const f = normalizeFilter({
    projectMode: 'weird',
    projects: [' a ', 'a', '', 5, null, 'b'],
    excludeKeywords: [' 买菜 ', '买菜', ''],
    excludeTags: ['#生活', '生活', ' 工作 '],
    includeTags: ['工作'],
    hideUndated: 1,
  });
  assert.equal(f.projectMode, 'exclude');
  assert.deepEqual(f.projects, ['a', 'b']);
  assert.deepEqual(f.excludeKeywords, ['买菜']);
  assert.deepEqual(f.excludeTags, ['生活', '工作']);
  assert.deepEqual(f.includeTags, ['工作']);
  assert.equal(f.hideUndated, true);
  assert.deepEqual(normalizeFilter(null), DEFAULT_FILTER);
});
