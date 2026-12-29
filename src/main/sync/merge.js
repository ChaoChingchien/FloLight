'use strict';

const { parseDateStr, REPEAT_OPTIONS } = require('../util/dates');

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
    priority: [0, 1, 2, 3].includes(raw.priority) ? raw.priority : 0,
    assignee: typeof raw.assignee === 'string' ? raw.assignee.trim().slice(0, 40) : '',
    /** 重复规则（重复任务模块）：''=不重复 · daily / weekdays / weekly / monthly */
    repeat: REPEAT_OPTIONS.includes(raw.repeat) ? raw.repeat : '',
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

function normalizeSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tasks)) return null;
  const tasks = [];
  const seen = new Set();
  for (const t of raw.tasks) {
    const n = normalizeTask(t);
    if (!n || seen.has(n.id)) continue;
    seen.add(n.id);
    tasks.push(n);
  }
  // notes 是后加的字段：旧版同步文件没有 notes，按空数组处理
  const notes = [];
  const seenN = new Set();
  for (const x of Array.isArray(raw.notes) ? raw.notes : []) {
    const n = normalizeNote(x);
    if (!n || seenN.has(n.id)) continue;
    seenN.add(n.id);
    notes.push(n);
  }
  return {
    app: typeof raw.app === 'string' ? raw.app : 'floatdo',
    version: 1,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
    tasks,
    notes,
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
        if (lu > ru || l.deleted !== r.deleted || l.done !== r.done || l.title !== r.title || l.due !== r.due || l.priority !== r.priority || l.assignee !== r.assignee || l.repeat !== r.repeat) {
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

/** Drop tombstones older than `days` so the sync file does not grow forever. */
function pruneTombstones(tasks, now = Date.now(), days = 30) {
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  return tasks.filter((t) => !(t.deleted && (t.deletedAt || t.updatedAt || 0) < cutoff));
}

function buildSnapshot(tasks, now = Date.now(), notes = []) {
  const cleaned = pruneTombstones(
    tasks.map(normalizeTask).filter(Boolean),
    now,
  );
  const cleanedNotes = pruneTombstones(
    (notes || []).map(normalizeNote).filter(Boolean),
    now,
  );
  return { app: 'floatdo', version: 1, updatedAt: now, tasks: cleaned, notes: cleanedNotes };
}

module.exports = {
  normalizeTask, normalizeNote, normalizeSnapshot, mergeTasks, mergeNotes, pruneTombstones, buildSnapshot,
};
