'use strict';

/**
 * Seed a data directory with realistic demo content (used for screenshots / manual QA).
 * Usage: node scripts/seed-demo.js <dataDir> [--empty] [--variant=name]
 */
const fs = require('node:fs');
const path = require('node:path');

const dataDir = path.resolve(process.argv[2] || path.join(__dirname, '..', '.qa', 'demo'));
const empty = process.argv.includes('--empty');
const variantArg = process.argv.find((a) => a.startsWith('--variant='));
const variant = variantArg ? variantArg.split('=')[1] : 'light';

fs.mkdirSync(dataDir, { recursive: true });

function ymd(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function addDays(n) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return d;
}
function at(dayOffset, h, m) {
  const d = addDays(dayOffset);
  d.setHours(h, m, 0, 0);
  return d;
}
const now = Date.now();

const lists = [
  { id: 'p_work', name: '工作', color: '#4A90E2', kind: 'TASK' },
  { id: 'p_study', name: '学习', color: '#57A773', kind: 'TASK' },
  { id: 'p_life', name: '生活', color: '#E57373', kind: 'TASK' },
  { id: 'inbox', name: '收集箱', color: '#8A8F98', kind: 'TASK', inbox: true },
];

function didaTask(o) {
  const timed = !!o.time;
  const dueDate = at(o.day, o.time ? o.time[0] : 0, o.time ? o.time[1] : 0);
  const list = lists.find((l) => l.id === o.list);
  return {
    id: `dida:${o.rid}`,
    source: 'dida',
    remoteId: o.rid,
    remoteProjectId: o.list === 'inbox' ? 'inbox-1001' : o.list,
    title: o.title,
    notes: o.notes || '',
    done: false,
    due: o.day === null ? null : ymd(dueDate),
    dueAt: timed ? dueDate.toISOString() : null,
    dueTime: timed ? `${String(o.time[0]).padStart(2, '0')}:${String(o.time[1]).padStart(2, '0')}` : null,
    allDay: !timed,
    priority: o.priority || 0,
    tags: o.tags || [],
    listId: list.id,
    listName: list.name,
    listColor: list.color,
    repeat: !!o.repeat,
    sortOrder: o.sort || 0,
    createdAt: now - 86400000 * 5,
    updatedAt: now - 3600000,
  };
}

const didaTasks = [
  didaTask({ rid: 'd1', list: 'p_work', title: '和客户确认合同终稿的交付时间', day: 0, time: [14, 0], priority: 3, tags: ['客户'], sort: 1 }),
  didaTask({ rid: 'd2', list: 'p_work', title: '准备周五项目例会的汇报材料', day: 2, priority: 2, tags: ['项目', '汇报'], sort: 2 }),
  didaTask({ rid: 'd3', list: 'p_work', title: '审批小王提交的差旅报销单', day: -1, priority: 2, tags: ['审批'], sort: 3 }),
  didaTask({ rid: 'd4', list: 'p_work', title: '回复产品需求评审的邮件', day: null, priority: 1, tags: ['沟通'], sort: 4 }),
  didaTask({ rid: 'd5', list: 'p_work', title: '整理 Q4 复盘数据看板', day: 5, priority: 1, tags: ['复盘'], sort: 5 }),
  didaTask({ rid: 'd6', list: 'p_work', title: '每周五下午四点同步项目风险清单', day: 4, priority: 0, tags: ['项目'], repeat: true, sort: 6 }),
  didaTask({ rid: 'd7', list: 'p_study', title: '读完《设计中的设计》第三章', day: 3, priority: 0, tags: ['阅读'], sort: 7 }),
  didaTask({ rid: 'd8', list: 'p_life', title: '超市采购：鸡蛋、牛奶、水果', day: 0, priority: 0, tags: ['采购'], sort: 8 }),
  didaTask({ rid: 'd9', list: 'p_life', title: '预约周末的牙医洗牙', day: 4, priority: 0, tags: [], sort: 9 }),
  didaTask({ rid: 'd10', list: 'p_life', title: '给爸妈挑生日礼物', day: null, priority: 0, tags: ['家庭'], sort: 10 }),
  didaTask({ rid: 'd11', list: 'inbox', title: '想学一下 Rust 写点小工具', day: null, priority: 0, tags: [], sort: 11 }),
  didaTask({ rid: 'd12', list: 'inbox', title: '周末去爬山（看天气）', day: null, priority: 0, tags: [], sort: 12 }),
];

function localTask(o, i) {
  return {
    id: `local-${o.id}`,
    title: o.title,
    notes: '',
    done: !!o.done,
    doneAt: o.done ? now - 1800000 : null,
    due: o.day === null ? null : ymd(addDays(o.day)),
    priority: o.priority || 0,
    createdAt: now - 3600000 * (20 - i),
    updatedAt: now - 3600000,
    deleted: false,
    deletedAt: null,
    order: i + 1,
  };
}

const localTasks = [
  localTask({ id: 'a', title: '把季度预算表更新到最新版本', day: 0, priority: 3 }, 1),
  localTask({ id: 'b', title: '给新同事开通代码仓库权限', day: 0, priority: 1 }, 2),
  localTask({ id: 'c', title: '整理客户拜访纪要，发给售前同事', day: 1, priority: 2 }, 3),
  localTask({ id: 'd', title: '看完安全合规培训视频', day: 4, priority: 0 }, 4),
  localTask({ id: 'e', title: '午休前回复完邮件', day: 0, priority: 0, done: true }, 5),
];

const config = {
  theme: variant,
  opacity: 1,
  alwaysOnTop: true,
  autoLaunch: false,
  shortcutEnabled: true,
  shortcut: 'CommandOrControl+Alt+T',
  window: { x: 90, y: 50, width: 364, height: 600 },
  widget: { collapsed: false, tab: 'all' },
  dida: {
    region: 'cn',
    clientId: '',
    redirectUri: 'http://127.0.0.1:53682/callback',
    autoRefreshMin: 10,
    connected: false,
    tokenObtainedAt: 0,
    tokenExpiresAt: 0,
  },
  filter: {
    projectMode: 'exclude',
    projects: ['p_life'],
    excludeKeywords: ['健身'],
    includeKeywords: [],
    excludeTags: [],
    includeTags: [],
    hideUndated: true,
  },
  sync: {
    provider: 'off',
    intervalMin: 5,
    folder: { dir: '' },
    webdav: { url: '', username: '', remotePath: '/home/floatdo/floatdo-sync.json', allowSelfSigned: false },
    s3: { endpoint: '', region: 'auto', bucket: '', prefix: 'floatdo/', forcePathStyle: true },
    gdrive: { clientId: '', redirectUri: 'http://127.0.0.1:53683/callback', tokenObtainedAt: 0, tokenExpiresIn: 0 },
  },
};

const notes = empty ? [] : [
  {
    id: 'n1',
    title: '周会纪要 · 12月29日',
    body: '一、本周进度\n- 合同终稿已提交法务\n- 报销流程上线时间待定\n\n二、风险\n- 客户交付时间可能顺延 3 天\n\n待办：\n- [ ] 跟法务确认条款\n- [ ] 周四前给客户答复',
    pinned: true,
    createdAt: now - 7200000,
    updatedAt: now - 3600000,
    deleted: false,
    deletedAt: null,
  },
  {
    id: 'n2',
    title: '报价单要点',
    body: '基础版：3.8 万/年\n专业版：6.5 万/年（含 2 次上门培训）\n折扣底线：85 折，超过需要找总监批',
    pinned: false,
    createdAt: now - 86400000 * 2,
    updatedAt: now - 86400000,
    deleted: false,
    deletedAt: null,
  },
];

const data = empty
  ? { version: 1, tasks: [], notes: [], dida: { tasks: [], lists: [], fetchedAt: 0 }, meta: {} }
  : { version: 1, tasks: localTasks, notes, dida: { tasks: didaTasks, lists, fetchedAt: now - 600000 }, meta: { localUpdatedAt: now } };

fs.writeFileSync(path.join(dataDir, 'config.json'), JSON.stringify(config, null, 2));
fs.writeFileSync(path.join(dataDir, 'data.json'), JSON.stringify(data));
console.log('seeded', dataDir, empty ? '(empty)' : `(${localTasks.length} local, ${didaTasks.length} dida, ${notes.length} notes)`);
