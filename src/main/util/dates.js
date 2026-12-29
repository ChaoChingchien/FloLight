'use strict';

/** Local-time date helpers. All calendar dates are 'YYYY-MM-DD' strings. */

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toDateStr(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function isDateStr(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function todayStr(now = new Date()) {
  return toDateStr(now instanceof Date ? now : new Date(now));
}

/** Parse YYYY-MM-DD into a local-midnight Date. */
function parseDateStr(s) {
  if (!isDateStr(s)) return null;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}

function addDays(dateStr, n) {
  const dt = parseDateStr(dateStr);
  if (!dt) return dateStr;
  dt.setDate(dt.getDate() + n);
  return toDateStr(dt);
}

/**
 * Dida/TickTick dates look like "2019-11-13T03:00:00+0000" (offset without colon)
 * or sometimes with 'Z' / millis. Normalise before handing to Date.
 */
function parseDidaDate(str) {
  if (!str || typeof str !== 'string') return null;
  let s = str.trim();
  s = s.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  s = s.replace(/([+-]\d{2}:\d{2})(\.\d+)?$/, '$1');
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t);
}

/** 重复任务的可选规则（空字符串 = 不重复） */
const REPEAT_OPTIONS = ['', 'daily', 'weekdays', 'weekly', 'monthly'];

function addMonthsClamped(dateStr, n) {
  const dt = parseDateStr(dateStr);
  if (!dt) return dateStr;
  const y = dt.getFullYear();
  const m = dt.getMonth();
  const day = dt.getDate();
  const last = new Date(y, m + n + 1, 0).getDate();
  return toDateStr(new Date(y, m + n, Math.min(day, last)));
}

/**
 * 重复任务完成后，下一次的到期日：从 due（没填则从今天）往后推一个周期，
 * 并保证结果晚于今天（逾期很久的重复任务不会生成一个已过期的下一次）。
 * @param {string|null} due YYYY-MM-DD
 * @param {string} repeat daily | weekdays | weekly | monthly
 * @param {string} [today] YYYY-MM-DD
 * @returns {string|null}
 */
function nextRepeatDue(due, repeat, today = todayStr()) {
  if (!REPEAT_OPTIONS.includes(repeat) || !repeat) return null;
  const todayS = isDateStr(today) ? today : todayStr();
  const base = isDateStr(due) ? due : todayS;
  const step = (s) => {
    if (repeat === 'daily') return addDays(s, 1);
    if (repeat === 'weekly') return addDays(s, 7);
    if (repeat === 'monthly') return addMonthsClamped(s, 1);
    // weekdays：下一个周一到周五
    let d = addDays(s, 1);
    for (let i = 0; i < 7; i++) {
      const wd = parseDateStr(d).getDay();
      if (wd !== 0 && wd !== 6) return d;
      d = addDays(d, 1);
    }
    return d;
  };
  let next = step(base);
  for (let i = 0; i < 400 && next <= todayS; i++) next = step(next);
  return next;
}

module.exports = {
  pad2, toDateStr, isDateStr, todayStr, parseDateStr, addDays, parseDidaDate,
  REPEAT_OPTIONS, nextRepeatDue,
};
