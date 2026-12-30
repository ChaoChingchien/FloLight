'use strict';

const { parseDateStr, REPEAT_OPTIONS } = require('../util/dates');

/** Task status values used by the optional kanban module ('' = same as 'todo'). */
const STATUS_OPTIONS = ['', 'todo', 'doing'];
/** Project palette shared by desktop widget / settings; anything else falls back to the first colour. */
const PROJECT_COLORS = ['#D9552A', '#3B82F6', '#10B981', '#8B5CF6', '#F59E0B', '#EC4899', '#14B8A6', '#64748B'];

function cleanProjectColor(v) {
  return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : PROJECT_COLORS[0];
}

/** Shape a local task before it is written to or read from a sync snapshot. */
function normalizeTask(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  const title = typeof raw.title === 'string' ? raw.title.slice(0, 500) : '';
  if (!title && !raw.deleted) return null;
  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    id: raw.id.slice(0, 80),
    title,
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 5000) : '',
    done: !!raw.done,
    doneAt: raw.doneAt == null ? null : num(raw.doneAt, null),
    due: parseDateStr(raw.due) ? raw.due : null,
    /** 具体时刻（轻量版本地待办支持）：HH:MM 与对应的 RFC3339 时间点 */
    dueTime: typeof raw.dueTime === 'string' && /^([01]?\d|2[0-3]):[0-5]\d$/.test(raw.dueTime.trim())
      ? raw.dueTime.trim().padStart(5, '0')
      : null,
    dueAt: typeof raw.dueAt === 'string' && !Number.isNaN(Date.parse(raw.dueAt)) ? raw.dueAt : null,
    allDay: !!raw.allDay,
    priority: [0, 1, 2, 3].includes(raw.priority) ? raw.priority : 0,
    assignee: typeof raw.assignee === 'string' ? raw.assignee.trim().slice(0, 40) : '',
    /** 重复规则（重复任务模块）：''=不重复 · daily / weekdays / weekly / monthly */
    repeat: REPEAT_OPTIONS.includes(raw.repeat) ? raw.repeat : '',
    /** 所属项目（项目模块）：''=未归属 */
    projectId: typeof raw.projectId === 'string' ? raw.projectId.slice(0, 80) : '',
    /** 看板状态（看板模块）：'' 或 todo=待办 · doing=进行中；已完成由 done 表示 */
    status: ['todo', 'doing'].includes(raw.status) ? raw.status : '',
    /** 标签（标签模块） */
    tags: normalizeTags(raw.tags),
    /** 子任务 / 检查清单（子任务模块） */
    checklist: normalizeChecklist(raw.checklist),
    createdAt: num(raw.createdAt),
    updatedAt: num(raw.updatedAt),
    deleted: !!raw.deleted,
    deletedAt: raw.deletedAt == null ? null : num(raw.deletedAt, null),
    order: num(raw.order),
  };
}

/** 标签（标签模块）：去掉 # 前缀、去重、最多 8 个，每个最长 20 字。 */
function normalizeTags(raw) {
  const out = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const t = String(x == null ? '' : x).replace(/^#+/, '').replace(/\s+/g, '').slice(0, 20);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= 8) break;
  }
  return out;
}

/** 子任务 / 检查清单（子任务模块）：最多 30 条。 */
function normalizeChecklist(raw) {
  const out = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    if (!x || typeof x !== 'object') continue;
    const text = String(x.text == null ? '' : x.text).replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!text) continue;
    const id = typeof x.id === 'string' && x.id ? x.id.slice(0, 40) : `c${out.length + 1}`;
    out.push({ id, text, done: !!x.done });
    if (out.length >= 30) break;
  }
  return out;
}

/** Shape a local project (project-management module). */
function normalizeProject(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  const name = typeof raw.name === 'string' ? raw.name.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  if (!name && !raw.deleted) return null;
  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    id: raw.id.slice(0, 80),
    name,
    color: cleanProjectColor(raw.color),
    createdAt: num(raw.createdAt),
    updatedAt: num(raw.updatedAt),
    deleted: !!raw.deleted,
    deletedAt: raw.deletedAt == null ? null : num(raw.deletedAt, null),
    order: num(raw.order),
  };
}

/** Shape a local note before it is written to or read from a sync snapshot. */
function normalizeNote(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  const title = typeof raw.title === 'string' ? raw.title.slice(0, 200) : '';
  const body = typeof raw.body === 'string' ? raw.body.slice(0, 20000) : '';
  const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const createdAt = num(raw.createdAt);
  if (!title && !body && !raw.deleted && !createdAt) return null;
  return {
    id: raw.id.slice(0, 80),
    title,
    body,
    pinned: !!raw.pinned,
    createdAt,
    updatedAt: num(raw.updatedAt),
    deleted: !!raw.deleted,
    deletedAt: raw.deletedAt == null ? null : num(raw.deletedAt, null),
  };
}

function uniqueById(items, fn) {
  const out = [];
  const seen = new Set();
  for (const x of Array.isArray(items) ? items : []) {
    const n = fn(x);
    if (!n || seen.has(n.id)) continue;
    seen.add(n.id);
    out.push(n);
  }
  return out;
}

function normalizeSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tasks)) return null;
  const tasks = uniqueById(raw.tasks, normalizeTask);
  // notes / projects 是后加的字段：旧版同步文件没有时按空数组处理
  const notes = uniqueById(raw.notes, normalizeNote);
  const projects = uniqueById(raw.projects, normalizeProject);
  return {
    app: typeof raw.app === 'string' ? raw.app : 'floatdo',
    version: 1,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
    tasks,
    notes,
    projects,
  };
}

/**
 * Last-write-wins merge keyed by task id.
 * @returns {{tasks:Array, tookRemote:boolean, localNeedsPush:boolean}}
 */
function mergeTasks(localTasks = [], remoteTasks = []) {
  const localMap = new Map();
  for (const raw of localTasks) {
    const t = normalizeTask(raw);
    if (t) localMap.set(t.id, t);
  }
  const remoteMap = new Map();
  for (const raw of remoteTasks) {
    const t = normalizeTask(raw);
    if (t) remoteMap.set(t.id, t);
  }
  const ids = new Set([...localMap.keys(), ...remoteMap.keys()]);
  const out = [];
  let tookRemote = false;
  let localNeedsPush = false;

  for (const id of ids) {
    const l = localMap.get(id);
    const r = remoteMap.get(id);
    if (l && !r) {
      out.push(l);
      localNeedsPush = true;
    } else if (!l && r) {
      out.push(r);
      tookRemote = true;
    } else {
      const lu = l.updatedAt || 0;
      const ru = r.updatedAt || 0;
      if (ru > lu) {
        out.push(r);
        tookRemote = true;
      } else {
        out.push(l);
        if (
          lu > ru || l.deleted !== r.deleted || l.done !== r.done || l.title !== r.title || l.due !== r.due ||
          l.dueTime !== r.dueTime || l.dueAt !== r.dueAt ||
          l.priority !== r.priority || l.assignee !== r.assignee || l.repeat !== r.repeat ||
          l.projectId !== r.projectId || l.status !== r.status ||
          JSON.stringify(l.tags) !== JSON.stringify(r.tags) || JSON.stringify(l.checklist) !== JSON.stringify(r.checklist)
        ) {
          localNeedsPush = true;
        }
      }
    }
  }
  out.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.id.localeCompare(b.id));
  return { tasks: out, tookRemote, localNeedsPush };
}

/** Last-write-wins merge for notes (same rules as tasks: newer updatedAt wins, tombstones stick). */
function mergeNotes(localNotes = [], remoteNotes = []) {
  const localMap = new Map();
  for (const raw of localNotes) {
    const n = normalizeNote(raw);
    if (n) localMap.set(n.id, n);
  }
  const remoteMap = new Map();
  for (const raw of remoteNotes || []) {
    const n = normalizeNote(raw);
    if (n) remoteMap.set(n.id, n);
  }
  const ids = new Set([...localMap.keys(), ...remoteMap.keys()]);
  const out = [];
  let tookRemote = false;
  let localNeedsPush = false;
  for (const id of ids) {
    const l = localMap.get(id);
    const r = remoteMap.get(id);
    if (l && !r) {
      out.push(l);
      localNeedsPush = true;
    } else if (!l && r) {
      out.push(r);
      tookRemote = true;
    } else {
      const lu = l.updatedAt || 0;
      const ru = r.updatedAt || 0;
      if (ru > lu) {
        out.push(r);
        tookRemote = true;
      } else {
        out.push(l);
        if (lu > ru || l.deleted !== r.deleted || l.title !== r.title || l.body !== r.body || l.pinned !== r.pinned) {
          localNeedsPush = true;
        }
      }
    }
  }
  out.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.id.localeCompare(b.id));
  return { notes: out, tookRemote, localNeedsPush };
}

/** Last-write-wins merge for projects (same rules as notes). */
function mergeProjects(localProjects = [], remoteProjects = []) {
  const localMap = new Map();
  for (const raw of localProjects) {
    const p = normalizeProject(raw);
    if (p) localMap.set(p.id, p);
  }
  const remoteMap = new Map();
  for (const raw of remoteProjects || []) {
    const p = normalizeProject(raw);
    if (p) remoteMap.set(p.id, p);
  }
  const ids = new Set([...localMap.keys(), ...remoteMap.keys()]);
  const out = [];
  let tookRemote = false;
  let localNeedsPush = false;
  for (const id of ids) {
    const l = localMap.get(id);
    const r = remoteMap.get(id);
    if (l && !r) {
      out.push(l);
      localNeedsPush = true;
    } else if (!l && r) {
      out.push(r);
      tookRemote = true;
    } else {
      const lu = l.updatedAt || 0;
      const ru = r.updatedAt || 0;
      if (ru > lu) {
        out.push(r);
        tookRemote = true;
      } else {
        out.push(l);
        if (lu > ru || l.deleted !== r.deleted || l.name !== r.name || l.color !== r.color) localNeedsPush = true;
      }
    }
  }
  out.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.id.localeCompare(b.id));
  return { projects: out, tookRemote, localNeedsPush };
}

/** Drop tombstones older than `days` so the sync file does not grow forever. */
function pruneTombstones(tasks, now = Date.now(), days = 30) {
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  return tasks.filter((t) => !(t.deleted && (t.deletedAt || t.updatedAt || 0) < cutoff));
}

function buildSnapshot(tasks, now = Date.now(), notes = [], projects = []) {
  const cleaned = pruneTombstones(
    tasks.map(normalizeTask).filter(Boolean),
    now,
  );
  const cleanedNotes = pruneTombstones(
    (notes || []).map(normalizeNote).filter(Boolean),
    now,
  );
  const cleanedProjects = pruneTombstones(
    (projects || []).map(normalizeProject).filter(Boolean),
    now,
  );
  return {
    app: 'floatdo', version: 1, updatedAt: now,
    tasks: cleaned, notes: cleanedNotes, projects: cleanedProjects,
  };
}

module.exports = {
  STATUS_OPTIONS, PROJECT_COLORS, cleanProjectColor, normalizeTags, normalizeChecklist,
  normalizeTask, normalizeProject, normalizeNote, normalizeSnapshot,
  mergeTasks, mergeProjects, mergeNotes, pruneTombstones, buildSnapshot,
};
