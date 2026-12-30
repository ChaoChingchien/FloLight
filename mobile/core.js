/* FloLight mobile core — 与桌面端 src/main/sync/merge.js 相同的同步语义（LWW 合并 + 删除墓碑）。
   浏览器里挂在 window.FloatDoCore，Node 里可 require 用于单测。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FloatDoCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function num(v, d) {
    return typeof v === 'number' && isFinite(v) ? v : d === undefined ? 0 : d;
  }

  function isDateStr(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var p = s.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
  }

  function normalizeTask(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
    var title = typeof raw.title === 'string' ? raw.title.slice(0, 500) : '';
    if (!title && !raw.deleted) return null;
    return {
      id: raw.id.slice(0, 80),
      title: title,
      notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 5000) : '',
      done: !!raw.done,
      doneAt: raw.doneAt == null ? null : num(raw.doneAt, null),
      due: isDateStr(raw.due) ? raw.due : null,
      dueTime: typeof raw.dueTime === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(raw.dueTime.trim()) ? ('0' + raw.dueTime.trim()).slice(-5) : null,
      dueAt: typeof raw.dueAt === 'string' && !isNaN(Date.parse(raw.dueAt)) ? raw.dueAt : null,
      allDay: !!raw.allDay,
      priority: [0, 1, 2, 3].indexOf(raw.priority) >= 0 ? raw.priority : 0,
      assignee: typeof raw.assignee === 'string' ? raw.assignee.trim().slice(0, 40) : '',
      repeat: ['daily', 'weekdays', 'weekly', 'monthly'].indexOf(raw.repeat) >= 0 ? raw.repeat : '',
      projectId: typeof raw.projectId === 'string' ? raw.projectId.slice(0, 80) : '',
      status: ['todo', 'doing'].indexOf(raw.status) >= 0 ? raw.status : '',
      tags: normalizeTags(raw.tags),
      checklist: normalizeChecklist(raw.checklist),
      createdAt: num(raw.createdAt),
      updatedAt: num(raw.updatedAt),
      deleted: !!raw.deleted,
      deletedAt: raw.deletedAt == null ? null : num(raw.deletedAt, null),
      order: num(raw.order),
    };
  }

  function normalizeNote(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
    var title = typeof raw.title === 'string' ? raw.title.slice(0, 200) : '';
    var body = typeof raw.body === 'string' ? raw.body.slice(0, 20000) : '';
    var createdAt = num(raw.createdAt);
    if (!title && !body && !raw.deleted && !createdAt) return null;
    return {
      id: raw.id.slice(0, 80),
      title: title,
      body: body,
      pinned: !!raw.pinned,
      createdAt: createdAt,
      updatedAt: num(raw.updatedAt),
      deleted: !!raw.deleted,
      deletedAt: raw.deletedAt == null ? null : num(raw.deletedAt, null),
    };
  }

  function normalizeTags(raw) {
    var out = [];
    (Array.isArray(raw) ? raw : []).forEach(function (x) {
      var t = String(x == null ? '' : x).replace(/^#+/, '').replace(/\s+/g, '').slice(0, 20);
      if (t && out.indexOf(t) < 0) out.push(t);
    });
    return out.slice(0, 8);
  }

  function normalizeChecklist(raw) {
    var out = [];
    (Array.isArray(raw) ? raw : []).forEach(function (x) {
      if (!x || typeof x !== 'object') return;
      var text = String(x.text == null ? '' : x.text).replace(/\s+/g, ' ').trim().slice(0, 200);
      if (!text) return;
      out.push({ id: typeof x.id === 'string' && x.id ? x.id.slice(0, 40) : 'c' + (out.length + 1), text: text, done: !!x.done });
    });
    return out.slice(0, 30);
  }

  function normalizeProject(raw) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
    var name = typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
    if (!name && !raw.deleted) return null;
    var color = typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color : '#D9552A';
    return {
      id: raw.id.slice(0, 80),
      name: name,
      color: color,
      createdAt: num(raw.createdAt),
      updatedAt: num(raw.updatedAt),
      deleted: !!raw.deleted,
      deletedAt: raw.deletedAt == null ? null : num(raw.deletedAt, null),
      order: num(raw.order),
    };
  }

  function normalizeList(items, fn) {
    var out = [];
    var seen = {};
    (Array.isArray(items) ? items : []).forEach(function (x) {
      var n = fn(x);
      if (!n || seen[n.id]) return;
      seen[n.id] = true;
      out.push(n);
    });
    return out;
  }

  function normalizeSnapshot(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tasks)) return null;
    return {
      app: typeof raw.app === 'string' ? raw.app : 'floatdo',
      version: 1,
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
      tasks: normalizeList(raw.tasks, normalizeTask),
      notes: normalizeList(raw.notes, normalizeNote),
      projects: normalizeList(raw.projects, normalizeProject),
    };
  }

  function mergeByKey(localList, remoteList, norm, fields) {
    var localMap = {};
    var remoteMap = {};
    (localList || []).forEach(function (x) {
      var n = norm(x);
      if (n) localMap[n.id] = n;
    });
    (remoteList || []).forEach(function (x) {
      var n = norm(x);
      if (n) remoteMap[n.id] = n;
    });
    var ids = {};
    Object.keys(localMap).forEach(function (k) { ids[k] = true; });
    Object.keys(remoteMap).forEach(function (k) { ids[k] = true; });
    var out = [];
    var tookRemote = false;
    var localNeedsPush = false;
    Object.keys(ids).forEach(function (id) {
      var l = localMap[id];
      var r = remoteMap[id];
      if (l && !r) {
        out.push(l);
        localNeedsPush = true;
      } else if (!l && r) {
        out.push(r);
        tookRemote = true;
      } else {
        var lu = l.updatedAt || 0;
        var ru = r.updatedAt || 0;
        if (ru > lu) {
          out.push(r);
          tookRemote = true;
        } else {
          out.push(l);
          var differs = lu > ru;
          for (var i = 0; i < fields.length && !differs; i++) differs = JSON.stringify(l[fields[i]]) !== JSON.stringify(r[fields[i]]);
          if (differs) localNeedsPush = true;
        }
      }
    });
    out.sort(function (a, b) {
      return (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id));
    });
    return { list: out, tookRemote: tookRemote, localNeedsPush: localNeedsPush };
  }

  function mergeTasks(localTasks, remoteTasks) {
    var r = mergeByKey(localTasks, remoteTasks, normalizeTask, ['deleted', 'done', 'title', 'due', 'dueTime', 'dueAt', 'priority', 'assignee', 'repeat', 'projectId', 'status', 'tags', 'checklist']);
    return { tasks: r.list, tookRemote: r.tookRemote, localNeedsPush: r.localNeedsPush };
  }

  function mergeNotes(localNotes, remoteNotes) {
    var r = mergeByKey(localNotes, remoteNotes, normalizeNote, ['deleted', 'title', 'body', 'pinned']);
    return { notes: r.list, tookRemote: r.tookRemote, localNeedsPush: r.localNeedsPush };
  }

  function mergeProjects(localProjects, remoteProjects) {
    var r = mergeByKey(localProjects, remoteProjects, normalizeProject, ['deleted', 'name', 'color']);
    return { projects: r.list, tookRemote: r.tookRemote, localNeedsPush: r.localNeedsPush };
  }

  function pruneTombstones(list, now, days) {
    var cutoff = (now || Date.now()) - (days || 30) * 24 * 60 * 60 * 1000;
    return (list || []).filter(function (t) {
      return !(t.deleted && (t.deletedAt || t.updatedAt || 0) < cutoff);
    });
  }

  function buildSnapshot(tasks, now, notes, projects) {
    return {
      app: 'floatdo',
      version: 1,
      updatedAt: now || Date.now(),
      tasks: pruneTombstones(normalizeList(tasks, normalizeTask), now || Date.now()),
      notes: pruneTombstones(normalizeList(notes || [], normalizeNote), now || Date.now()),
      projects: pruneTombstones(normalizeList(projects || [], normalizeProject), now || Date.now()),
    };
  }

  return {
    isDateStr: isDateStr,
    normalizeTask: normalizeTask,
    normalizeNote: normalizeNote,
    normalizeProject: normalizeProject,
    normalizeSnapshot: normalizeSnapshot,
    mergeTasks: mergeTasks,
    mergeNotes: mergeNotes,
    mergeProjects: mergeProjects,
    pruneTombstones: pruneTombstones,
    buildSnapshot: buildSnapshot,
  };
});
