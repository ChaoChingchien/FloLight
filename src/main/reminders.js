'use strict';

/**
 * 到期提醒（纯函数部分，方便单测）。
 *
 * 规则（主进程每 20 秒扫一次）：
 *  - 只提醒带具体时刻（dueAt）的未完成任务；全天/无日期任务不打扰；
 *  - 在「到期前 leadMs」到「到期后 graceMs」这个窗口内提醒一次；
 *  - 已提醒过的任务以 `${id}@${dueAt}` 记录，任务改期（dueAt 变化）后会重新提醒；
 *  - 任务被完成、删除或被工作筛选隐藏后，对应记录会被清理。
 */

const DEFAULT_LEAD_MS = 10 * 60 * 1000;
const DEFAULT_GRACE_MS = 2 * 60 * 1000;

function reminderKey(task) {
  return `${task.id}@${Number(task.dueAt) || 0}`;
}

function isTimedOpenTask(task) {
  if (!task || task.deleted || task.done) return false;
  const due = Number(task.dueAt);
  return Number.isFinite(due) && due > 0;
}

function pickDueReminders(tasks, now, already = new Set(), opts = {}) {
  const leadMs = Number.isFinite(opts.leadMs) ? opts.leadMs : DEFAULT_LEAD_MS;
  const graceMs = Number.isFinite(opts.graceMs) ? opts.graceMs : DEFAULT_GRACE_MS;
  const out = [];
  for (const task of tasks || []) {
    if (!isTimedOpenTask(task)) continue;
    const dueAt = Number(task.dueAt);
    if (dueAt - now > leadMs) continue;
    if (now - dueAt > graceMs) continue;
    const key = reminderKey(task);
    if (already.has(key)) continue;
    out.push({ key, task, late: now > dueAt });
  }
  return out;
}

/** 清掉不再有效的提醒记录（任务被完成、删除、改期或隐藏），避免集合无限增长 */
function pruneReminderKeys(keys, tasks) {
  const live = new Set();
  for (const t of tasks || []) {
    if (isTimedOpenTask(t)) live.add(reminderKey(t));
  }
  for (const k of [...keys]) {
    if (!live.has(k)) keys.delete(k);
  }
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** 组装系统通知文案：{ title, body } */
function reminderMessage(task, now) {
  const dueAt = Number(task.dueAt) || 0;
  const d = new Date(dueAt);
  const hhmm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const where = task.source === 'dida' && task.listName ? ` · ${task.listName}` : '';
  const mins = Math.round((dueAt - now) / 60000);
  const late = now > dueAt;
  return {
    title: late ? `已到时间：${task.title}` : `即将到期：${task.title}`,
    body: late
      ? `${hhmm} 到期${where}${task.notes ? `\n${task.notes}` : ''}`
      : `${hhmm} 到期${where}，还有约 ${Math.max(1, mins)} 分钟${task.notes ? `\n${task.notes}` : ''}`,
  };
}

module.exports = {
  DEFAULT_LEAD_MS,
  DEFAULT_GRACE_MS,
  reminderKey,
  isTimedOpenTask,
  pickDueReminders,
  pruneReminderKeys,
  reminderMessage,
};
