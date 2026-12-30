'use strict';

/**
 * 功能模块注册表：浮签的每一个非核心功能都是一个可开关的模块。
 * 关闭的模块在浮窗、设置页与后台调度里完全不出现——「不想要就等于没加」。
 * 关闭模块不会删除它的数据；重新打开后数据还在。
 */
const MODULES = [
  {
    id: 'dida', name: '滴答清单', kind: 'base', tab: 'dida', defaultOn: true,
    desc: '连接滴答清单 / TickTick，把工作清单里的未完成任务浮到桌面上，勾选完成自动回写。关掉后：浮窗不再拉取、不再显示滴答任务与筛选入口。',
  },
  {
    id: 'sync', name: '多端同步', kind: 'base', tab: 'sync', defaultOn: true,
    desc: '通过同步文件夹、群晖 WebDAV、S3 兼容存储或 Google Drive 在多台电脑 / 手机之间同步本地待办与笔记。关掉后：不再上传下载，其它设备照常工作。',
  },
  {
    id: 'ai', name: 'AI 助手', kind: 'base', tab: 'ai', defaultOn: true,
    desc: '接入 Magpie / OpenAI 兼容大模型：今日简报、任务拆解、笔记整理、录音纪要与自由提问。关掉后：浮窗的「AI」视图、笔记里的「AI 整理」和设置入口全部隐藏。',
  },
  {
    id: 'notes', name: '笔记', kind: 'base', tab: null, defaultOn: true,
    desc: '浮窗里的第二个视图：随手记、自动保存、置顶，跟待办一起同步。关掉后：只剩待办，笔记数据保留。',
  },
  {
    id: 'team', name: '团队协作', kind: 'base', tab: 'team', defaultOn: true,
    desc: '同事接入同一份团队文件，互相派发任务并回传完成回执（复用多端同步的存储）。关掉后：浮窗不显示「来自某某」的派发，也不再有团队同步。',
  },
  {
    id: 'focus', name: '专注计时（番茄钟）', kind: 'ext', tab: null, defaultOn: false,
    desc: '在浮窗里开始一段专注倒计时（15 / 25 / 45 / 60 分钟），结束时系统通知，并统计今天完成了几个专注。',
  },
  {
    id: 'habits', name: '习惯打卡', kind: 'ext', tab: null, defaultOn: false,
    desc: '在浮窗里维护每日习惯（喝水、站起来走走、复盘…），一键打卡，看连续打卡天数与最近 7 天记录。',
  },
  {
    id: 'repeat', name: '重复任务', kind: 'ext', tab: null, defaultOn: false,
    desc: '给本地待办设置重复（每天 / 工作日 / 每周 / 每月）；完成后自动生成下一次，适合周报、例会、固定巡检这类任务。',
  },
  {
    id: 'matrix', name: '四象限矩阵', kind: 'ext', tab: null, defaultOn: false,
    desc: '把当前待办按「重要 × 紧急」分到四个象限，一眼看清先做哪件事；在象限里也能直接勾选完成。',
  },
  {
    id: 'projects', name: '多项目', kind: 'ext', tab: null, defaultOn: false,
    desc: '给本地待办分组到不同项目：浮窗顶部出现项目筛选条，可新建 / 删除项目，任务可归属项目；新任务自动归到当前选中的项目。关掉后：项目条消失，任务按原样保留。',
  },
  {
    id: 'kanban', name: '看板视图', kind: 'ext', tab: null, defaultOn: false,
    desc: '浮窗新增「看板」视图：本机待办按「待办 / 进行中 / 已完成」三列展示，可拖拽或点按钮推进；配合「多项目」可只看某个项目的看板。',
  },
  {
    id: 'subtasks', name: '子任务清单', kind: 'ext', tab: null, defaultOn: false,
    desc: '给一条待办拆出可逐项勾选的步骤：任务行显示「已完成/总数」，编辑任务时增删步骤，全部勾完不会自动完成任务。关掉后：步骤数据保留、界面不显示。',
  },
  {
    id: 'tags', name: '标签', kind: 'ext', tab: null, defaultOn: false,
    desc: '给本地待办打 #标签：快速添加时直接写 #工作 #P1 会自动识别，编辑任务时可增删标签，上方出现标签筛选。关掉后：标签数据保留、不显示。',
  },
  {
    id: 'insights', name: '统计复盘', kind: 'ext', tab: null, defaultOn: false,
    desc: '浮窗新增「统计」视图：近 7 天完成趋势、当前未完成 / 逾期 / 今日完成数量，以及各项目的进度。',
  },
  {
    id: 'carry', name: '逾期顺延', kind: 'ext', tab: null, defaultOn: false,
    desc: '逾期的本机待办行上出现「今天 / 明天」快捷按钮，一键把日期挪到今天或明天，不用打开编辑器。',
  },
];

/** 某个模块当前是否启用（旧配置里没有 modules 字段时按默认值：基础模块开、扩展模块关） */
function moduleOn(config, id) {
  const m = config && config.modules;
  if (m && typeof m[id] === 'boolean') return m[id];
  const def = MODULES.find((x) => x.id === id);
  if (!def) return false;
  return def.defaultOn !== false && def.kind === 'base';
}

/** 解析出 { id: boolean } 的启用表 */
function resolveModules(config) {
  const out = {};
  for (const m of MODULES) out[m.id] = moduleOn(config, m.id);
  return out;
}

/** 给设置页用的模块清单（带当前开关状态） */
function moduleList(config) {
  return MODULES.map((m) => ({ ...m, on: moduleOn(config, m.id) }));
}

module.exports = { MODULES, moduleOn, resolveModules, moduleList };
