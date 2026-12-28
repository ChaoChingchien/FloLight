'use strict';

/** Default work-filter rules. Only applied to tasks mirrored from Dida/TickTick. */
const DEFAULT_FILTER = {
  // 'exclude' → hide tasks in the selected lists; 'include' → show ONLY tasks in the selected lists
  projectMode: 'exclude',
  projects: [],
  excludeKeywords: [],
  includeKeywords: [],
  excludeTags: [],
  includeTags: [],
  hideUndated: false,
};

function cleanList(arr, max = 60) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  const seen = new Set();
  for (const raw of arr) {
    if (typeof raw !== 'string') continue;
    const v = raw.trim().slice(0, 60);
    if (!v) continue;
    const k = v.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
}

function cleanTags(arr) {
  if (!Array.isArray(arr)) return [];
  return cleanList(arr.map((t) => (typeof t === 'string' ? t.replace(/^#+\s*/, '') : t)));
}

function normalizeFilter(input) {
  const src = input && typeof input === 'object' ? input : {};
  return {
    projectMode: src.projectMode === 'include' ? 'include' : 'exclude',
    projects: cleanList(src.projects),
    excludeKeywords: cleanList(src.excludeKeywords),
    includeKeywords: cleanList(src.includeKeywords),
    excludeTags: cleanTags(src.excludeTags),
    includeTags: cleanTags(src.includeTags),
    hideUndated: !!src.hideUndated,
  };
}

function haystack(task) {
  const tags = Array.isArray(task.tags) ? task.tags.join(' ') : '';
  return `${task.title || ''}\n${task.notes || ''}\n${tags}`.toLowerCase();
}

/**
 * Decide whether a mirrored Dida task should be visible.
 * @returns {{visible:boolean, reason:string|null, code:string|null}}
 */
function evaluateTask(task, rawRules) {
  const rules = normalizeFilter(rawRules);
  if (!task || task.source !== 'dida') return { visible: true, reason: null, code: null };

  const projectId = task.listId;
  const selected = new Set(rules.projects);
  if (rules.projectMode === 'include') {
    if (!selected.has(projectId)) {
      return { visible: false, reason: rules.projects.length ? '不在选中的清单里' : '未选择任何要显示的清单', code: 'project' };
    }
  } else if (selected.has(projectId)) {
    return { visible: false, reason: '所在清单已被隐藏', code: 'project' };
  }

  const tagsLower = (task.tags || []).map((t) => String(t).toLowerCase());
  const exTags = rules.excludeTags.map((t) => t.toLowerCase());
  const hitExTag = tagsLower.find((t) => exTags.includes(t));
  if (hitExTag !== undefined) {
    return { visible: false, reason: `含排除标签 #${task.tags[tagsLower.indexOf(hitExTag)]}`, code: 'excludeTag' };
  }
  if (rules.includeTags.length) {
    const inc = rules.includeTags.map((t) => t.toLowerCase());
    if (!tagsLower.some((t) => inc.includes(t))) {
      return { visible: false, reason: '没有包含指定的标签', code: 'includeTag' };
    }
  }

  const hay = haystack(task);
  const exKw = rules.excludeKeywords.find((k) => hay.includes(k.toLowerCase()));
  if (exKw) return { visible: false, reason: `含排除关键词「${exKw}」`, code: 'excludeKeyword' };
  if (rules.includeKeywords.length) {
    const hit = rules.includeKeywords.find((k) => hay.includes(k.toLowerCase()));
    if (!hit) return { visible: false, reason: '不含任何包含关键词', code: 'includeKeyword' };
  }

  if (rules.hideUndated && !task.due) {
    return { visible: false, reason: '没有截止日期', code: 'undated' };
  }
  return { visible: true, reason: null, code: null };
}

/**
 * Split mirrored Dida tasks into visible / hidden.
 * @returns {{visible:Array, hidden:Array<{task:object, reason:string, code:string}>}}
 */
function applyFilter(tasks, rules) {
  const visible = [];
  const hidden = [];
  for (const task of tasks || []) {
    const r = evaluateTask(task, rules);
    if (r.visible) visible.push(task);
    else hidden.push({ task, reason: r.reason, code: r.code });
  }
  return { visible, hidden };
}

module.exports = { DEFAULT_FILTER, normalizeFilter, evaluateTask, applyFilter, cleanList };
