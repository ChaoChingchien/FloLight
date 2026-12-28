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

module.exports = { pad2, toDateStr, isDateStr, todayStr, parseDateStr, addDays, parseDidaDate };
