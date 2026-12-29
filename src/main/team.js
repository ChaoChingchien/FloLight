'use strict';

/**
 * 团队协作 v1（共享团队文件）的纯函数：
 *  - 同事之间不经过任何服务器，而是把同一个「团队文件」（floatdo-team.json）放在大家都够得着的共享位置
 *    （群晖共享文件夹 / 共享 WebDAV 路径 / 共享 S3 前缀）；
 *  - 团队成员在里面「发布派发」任务（负责人 + 截止 + 优先级），被指派的人的工作台会看到并可以标记完成回执；
 *  - 合并规则与个人待办一致：按 updatedAt 的 last-write-wins + 删除墓碑（60 天后清理）。
 */

function num(v, d = 0) {
  return typeof v === 'number' && Number.isFinite(v) ? v : d;
}

function str(v, max) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function isDateStr(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const p = s.split('-').map(Number);
  const d = new Date(p[0], p[1] - 1, p[2]);
  return d.getFullYear() === p[0] && d.getMonth() === p[1] - 1 && d.getDate() === p[2];
}

function normalizeDispatch(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null;
  const title = str(raw.title, 200);
  if (!title && !raw.deleted) return null;
  return {
    id: raw.id.slice(0, 80),
    title: title || '（已撤回）',
    notes: typeof raw.notes === 'string' ? raw.notes.slice(0, 2000) : '',
    assignee: str(raw.assignee, 40),
    from: str(raw.from, 40),
    due: isDateStr(raw.due) ? raw.due : null,
    priority: [0, 1, 2, 3].includes(raw.priority) ? raw.priority : 0,
    status: raw.status === 'done' ? 'done' : 'open',
    createdAt: num(raw.createdAt),
    updatedAt: num(raw.updatedAt),
    doneAt: raw.doneAt == null ? null : num(raw.doneAt, null),
    deleted: !!raw.deleted,
    deletedAt: raw.deletedAt == null ? null : num(raw.deletedAt, null),
  };
}

const DIFF_FIELDS = ['deleted', 'title', 'notes', 'assignee', 'from', 'due', 'priority', 'status'];

function mergeDispatches(localList = [], remoteList = []) {
  const localMap = new Map();
  for (const raw of localList || []) {
    const d = normalizeDispatch(raw);
    if (d) localMap.set(d.id, d);
  }
  const remoteMap = new Map();
  for (const raw of remoteList || []) {
    const d = normalizeDispatch(raw);
    if (d) remoteMap.set(d.id, d);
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
        let differs = lu > ru;
        for (const f of DIFF_FIELDS) {
          if (!differs) differs = l[f] !== r[f];
        }
        if (differs) localNeedsPush = true;
      }
    }
  }
  out.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || a.id.localeCompare(b.id));
  return { dispatches: out, tookRemote, localNeedsPush };
}

function pruneDispatchTombstones(list, now = Date.now(), days = 60) {
  const cutoff = now - days * 24 * 60 * 60 * 1000;
  return (list || []).filter((d) => !(d.deleted && (d.deletedAt || d.updatedAt || 0) < cutoff));
}

function buildTeamSnapshot(dispatches, now = Date.now()) {
  const cleaned = pruneDispatchTombstones(
    (dispatches || []).map(normalizeDispatch).filter(Boolean),
    now,
  );
  return { app: 'floatdo-team', version: 1, updatedAt: now, dispatches: cleaned };
}

function normalizeTeamSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.dispatches)) return null;
  const seen = new Set();
  const dispatches = [];
  for (const x of raw.dispatches) {
    const d = normalizeDispatch(x);
    if (!d || seen.has(d.id)) continue;
    seen.add(d.id);
    dispatches.push(d);
  }
  return {
    app: typeof raw.app === 'string' ? raw.app : 'floatdo-team',
    version: 1,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
    dispatches,
  };
}

/** 从派发记录里汇总出现过的成员名字（负责人 + 发布人），用于设置页的负责人候选 */
function collectMembers(dispatches, myName = '') {
  const set = new Set();
  if (myName) set.add(myName);
  for (const d of dispatches || []) {
    if (d.deleted) continue;
    if (d.assignee) set.add(d.assignee);
    if (d.from) set.add(d.from);
  }
  return [...set];
}

module.exports = {
  normalizeDispatch,
  mergeDispatches,
  pruneDispatchTombstones,
  buildTeamSnapshot,
  normalizeTeamSnapshot,
  collectMembers,
};
