'use strict';

const { parseDidaDate, pad2, isDateStr, toDateStr } = require('../util/dates');

const PRIORITY_MAP = { 0: 0, 1: 1, 3: 2, 5: 3 };

/**
 * Convert a raw Dida/TickTick task into FloLight's mirror shape.
 * @param {object} raw
 * @param {{id:string, name:string, color?:string, realId?:string}} list
 */
function mapDidaTask(raw, list, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const tags = Array.isArray(raw.tags) ? raw.tags.filter((t) => typeof t === 'string' && t.trim()).map((t) => t.trim()) : [];
  let due = null;
  let dueAt = null;
  let dueTime = null;
  let allDay = !!raw.isAllDay;
  if (typeof raw.dueDate === 'string' && raw.dueDate) {
    if (allDay) {
      const d = raw.dueDate.slice(0, 10);
      if (isDateStr(d)) due = d;
    } else {
      const dt = parseDidaDate(raw.dueDate);
      if (dt) {
        due = toDateStr(dt);
        dueAt = dt.toISOString();
        dueTime = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
      }
    }
  }
  const created = typeof raw.createdTime === 'string' ? parseDidaDate(raw.createdTime) : null;
  const modified = typeof raw.modifiedTime === 'string' ? parseDidaDate(raw.modifiedTime) : null;
  return {
    id: `dida:${raw.id}`,
    source: 'dida',
    remoteId: String(raw.id),
    remoteProjectId: String(raw.projectId || (list && (list.realId || list.id)) || ''),
    title: String(raw.title || '(无标题)').slice(0, 500),
    notes: typeof raw.content === 'string' ? raw.content.slice(0, 2000) : '',
    done: false,
    due,
    dueAt,
    dueTime,
    allDay,
    priority: PRIORITY_MAP[raw.priority] || 0,
    tags,
    listId: list ? list.id : String(raw.projectId || ''),
    listName: list ? list.name : '未分组',
    listColor: (list && list.color) || '#8A8F98',
    repeat: !!raw.repeatFlag,
    sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : 0,
    createdAt: created ? created.getTime() : now,
    updatedAt: modified ? modified.getTime() : now,
  };
}

module.exports = { mapDidaTask, PRIORITY_MAP };
