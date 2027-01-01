# 浮光 FloLight · 结构化任务书与验收记录

| 项目 | 内容 |
|---|---|
| 任务编号 | `floatdo-1.0` ／ 本次审计运行 `audit-2026-12-31` |
| 任务书版本 | v1.0（2026-12-31） |
| 仓库 | https://github.com/ChaoChingchien/FloLight （`main` 分支） |
| 验收方式 | 34 个节点检查点 + 1 个最终验收，共 **35 个检查点**，按 `N1 → N11 → 最终验收` 顺序逐项检查 |
| 最终状态 | **主链 35/35 通过**；按质量门记为 `completed_with_omissions`（唯一可选省略：未在真机 / 模拟器上启动 APK，见 §8） |
| 机器可读档案 | `.workbuddy/audit/`：`task-contract.json`、`task-graph.json`、`checkpoint-chain.json`、`evidence-ledger.json`、`verification-report.json`、`review-queue.json`、`run-manifest.json`、`final_report.md` |
| 后续轮次说明 | v1.0 记录第一轮 35 个检查点；此后新增的轻量版主力化（P0 修复、DPAPI、托盘、MCP 等）及收起计数条回归修复，逐项验收记录见 **§十**。§八、§九 中的历史数量（如测试数、扩展模块数）仅代表第一轮时点。 |

> 需求来源：本会话中用户依次提出的全部要求 —— 悬浮待办窗；Google Drive / 群晖 / S3 同步；滴答清单集成；工作筛选；修阴影；参考同类项目；按 `general-task-workflow` 补全并推送 GitHub；笔记与安卓端；AI 工作台；工作台缺口补充；录音转写 / 分析 / 任务拆分与布置；同事团队接入与派发；Magpie 服务商 / 从端点拉模型 / 滴答直接登录；关闭 Ollama 并将功能改为按需激活的模块；安卓 APK；以及本次「制定结构化任务书并逐项验收」。

---

## 一、任务目标

把「浮光 FloLight」交付为可长期常驻桌面的**个人与科室工作台**，并让每一项能力都能被独立验证：

1. **悬浮待办窗**：无边框透明、始终置顶、不占任务栏，可拖动缩放、位置记忆，收起为 204×56 计数条。
2. **滴答清单集成**：任务直接浮在桌面、勾选完成回写滴答；支持「API 口令直接登录」与 OAuth 两种方式。
3. **工作筛选**：按清单 / 关键词 / 标签 / 有无日期过滤掉生活类任务，规则即时生效、带实时预览。
4. **多端同步**：同步文件夹、群晖 WebDAV、S3 兼容存储、Google Drive 直连四种方式；本地待办与笔记按 `updatedAt` last-write-wins 合并（带删除墓碑）。
5. **笔记**：待办 / 笔记 / AI 三视图，快速记录、自动保存、置顶、删除、AI 整理。
6. **AI 工作台**：自带 Key 的 OpenAI 兼容客户端；内置 **Magpie 本机网关**（127.0.0.1:3425）预设与自动探测；支持**从端点拉取模型**（区分对话 / 语音转写）；今日简报、本周小结、任务拆解、自由提问、存为笔记。
7. **录音 → 转写 → 会议纪要 → 任务布置**：上传录音走 `/audio/transcriptions` 转写，产出摘要 / 决定 / 带负责人、截止日期、优先级的行动项，可一键加入待办、复制派发清单、派发到团队。
8. **团队协作**：同事接入同一份共享团队文件 `floatdo-team.json`，互相发布派发任务、勾选完成自动回执，不需要服务器。
9. **模块化按需激活**：基础模块默认开、扩展模块默认关；**不想要的模块关掉后，入口、视图、按钮、后台调度与 IPC 一起消失，数据保留**。
10. **安卓端**：手机端 PWA + Capacitor 8 安卓壳，一条命令 `npm run android` 产出可安装的 `dist/FloLight-android-debug.apk`。
11. **工程化交付**：README / 安卓说明 / 同类调研 / 参考项目、测试、CI、GitHub 公开仓库。

---

## 二、范围

### 2.1 范围内

| 领域 | 内容 |
|---|---|
| 桌面悬浮窗 | 无边框透明、置顶、不占任务栏、拖动、右下角缩放、位置尺寸记忆、收起计数条、浅色 / 深色 / 跟随系统主题、透明度、全局快捷键、开机自启、到期提醒 |
| 滴答清单 | 国内版 / 国际版切换；API 口令直接登录（推荐）；OAuth2 授权；清单与任务拉取；勾选完成回写；连接状态与错误提示 |
| 工作筛选 | 清单 include / exclude、排除 / 包含关键词、排除 / 包含标签、隐藏无日期；实时预览；浮窗「已隐藏 N 项」 |
| 多端同步 | 同步文件夹（可放 Google Drive / OneDrive / 群晖 Drive 同步目录）、WebDAV、S3 兼容（R2 / AWS / MinIO）、Google Drive 直连（PKCE）；自动同步（改动 3.5s 防抖）+ 定时同步；数据导出 / 导入 |
| 笔记 | 视图切换、新建、600ms 防抖自动保存、置顶、删除、AI 整理；随 `floatdo-sync.json` 的 `notes` 同步 |
| AI | OpenAI 兼容 Chat Completions；预设：Magpie、OpenAI、DeepSeek、通义千问、Kimi、智谱、Groq、Ollama、自定义；`GET /models` 拉取模型；Magpie `?kind=all` 识别转写模型；`/api/hello` 探测本机 Magpie |
| 录音纪要 | 音频选择（mp3 / m4a / wav / ogg / webm / mp4 ≤ 24MB）或粘贴会议文字；转写；纪要 JSON（标题 / 摘要 / 决定 / 行动项）；负责人识别；加入待办（`@负责人`）；复制派发清单；派发到团队 |
| 团队协作 | `floatdo-team.json` 复用文件夹 / WebDAV / S3；派发（负责人 / 截止 / 优先级）；接收方浮窗显示「来自 某某」；完成后回执；撤回；团队测试与同步状态 |
| 模块化 | 注册表 `src/main/modules.js`；设置页「模块」页；基础模块 5 个（滴答 / 同步 / AI / 笔记 / 团队）默认开；扩展模块 4 个（专注计时 / 习惯打卡 / 重复任务 / 四象限矩阵）默认关；关闭后 `requireModule` 拦截 IPC、后台定时器跳过、浮窗标签 / 设置导航隐藏、数据保留 |
| 手机 / 安卓 | `mobile/`（原生 HTML/CSS/JS，PWA 可离线）；`android/`（Capacitor 8.7.2、@capacitor/app 返回键、CapacitorHttp、明文 HTTP、浮光图标 / 启动图）；`scripts/build-android.js` 一键出包；`docs/ANDROID.md` |
| 交付 | 107 个自动化用例；桌面端 / 移动端 QA 日志与 23 张截图；README / ANDROID / FEATURES / REFERENCES / TASK-BOOK；LICENSE；GitHub Actions 跑测试；GitHub 仓库 |

### 2.2 不在范围（明确排除）

- 实时语音转写与说话人分离（diarization）；当前是**上传录音后整体转写 + 文本纪要分析**。
- 用户明确暂不加入的候选功能：全文搜索、已完成归档页、子任务 / 标签层级、日历周视图、看板、模板、倒数日、桌面便签 / 剪贴板收集、白噪音等 —— 只在 `docs/FEATURES.md` 列为候选，**没有实现**，符合「不想要就不加、按需激活」的原则。
- iOS、macOS / Linux 桌面端实测、应用商店上架、正式签名发布、APK 自动更新。
- 替用户注册滴答开放平台应用或代管第三方账号；**真实凭据**（滴答口令成功登录、Google Drive 授权、群晖 / S3 真桶）由用户在设置页自行填入后生效，自动化验收使用假服务 / 本机 Magpie。
- 安卓真机或模拟器安装启动验证（本机无设备）——列为可选省略。

---

## 三、交付物清单

| ID | 交付物 | 位置 | 优先级 | 状态 |
|---|---|---|---|---|
| D1 | 桌面工作台源码（主进程 / preload / 浮窗 / 设置页） | `src/` | P0 | ✅ 已交付 |
| D2 | 界面截图 23 张 | `docs/screenshots/` | P1 | ✅ 已交付 |
| D3 | 安卓原生工程 + 构建 / 图标脚本 | `android/`（48 个版本控制文件）、`scripts/build-android.js`、`scripts/make_android_icons.py` | P0 | ✅ 已交付 |
| D4 | 安卓 APK（3.96 MB，debug 签名） | `dist/FloLight-android-debug.apk`（不入库，可重建） | P0 | ✅ 已生成并校验 |
| D5 | 手机端 PWA 源码 | `mobile/` | P0 | ✅ 已交付 |
| D6 | 自动化测试（15 个文件、107 个用例） | `test/` | P0 | ✅ 107/107 通过 |
| D7 | 文档、协议、CI | `README.md`、`docs/ANDROID.md`、`docs/FEATURES.md`、`docs/REFERENCES.md`、`docs/TASK-BOOK.md`、`LICENSE`、`.github/workflows/test.yml` | P1 | ✅ 已交付 |
| D8 | GitHub 仓库 | https://github.com/ChaoChingchien/FloLight （`main`） | P0 | ✅ 已推送 |
| D9 | 验收档案（合同 / 任务图 / 检查点链 / 证据台账 / 验证报告 / 运行清单） | `.workbuddy/audit/`（本机） | P1 | ✅ 校验通过 |

---

## 四、约束、假设与需要补充的关键信息

### 4.1 约束

- 不引入服务器、不做账号体系：同步与团队协作只读写用户自己的存储（文件夹 / WebDAV / S3 / Google Drive）。
- 数据与密钥只存本机：密钥经 Electron `safeStorage` 加密；配置写入走路径白名单；除用户配置的同步目标、AI 服务与滴答官方接口外无第三方请求、无遥测。
- AI 请求由本机直发用户填写的 Base URL；API Key 不进日志、不出现在渲染层状态中。
- 不自动拉起 Ollama；本机服务探测只针对 Magpie 的 `/api/hello`。
- 模块原则：未确认的扩展默认不启用；关闭模块不删除数据。
- 安卓 APK 仅申请 `INTERNET` 权限；允许明文 HTTP 仅为连接局域网自建 WebDAV / MinIO；APK 为 debug 签名，不冒充正式发布。
- 验证边界如实披露：未在真机 / 模拟器启动、未用真实第三方凭据验证的，必须在文档与验收记录中写明。
- 仓库不提交 `node_modules`、`dist`、`.qa`、`.workbuddy`、Android 构建产物、`local.properties` 与任何密钥 / 个人数据。

### 4.2 假设

- 用户使用 Windows 11 桌面 + 安卓手机 / 平板；日常以群晖（WebDAV 或共享文件夹）或 S3 兼容存储同步。
- 滴答清单使用国内版（`api.dida365.com`），保留 TickTick 国际版切换；真实口令由用户本人填入。
- AI 日常使用本机 Magpie 网关（`127.0.0.1:3425`，自带 `minimax-code/MiniMax-Transcribe` 转写模型），也兼容自带 Key 的 OpenAI 兼容服务。
- 团队协作以共享文件 `floatdo-team.json` 为公告板，安全边界由共享目录 / 桶权限决定。
- 安卓端当前以 debug 签名 APK 侧载安装为交付方式；正式签名与商店发布属于后续可选工作。

### 4.3 需要补充的关键信息（非阻塞，不影响本次任务书与验收）

需求信息总体充足，任务书已按以上理解生成并完成验收。以下信息只有你本人能提供或决定，列出来供后续确认：

1. **真机验证**：是否要在安卓真机或模拟器上补做 APK 安装与启动验证？（当前唯一可选省略项）
2. **正式发布**：是否需要正式签名 APK、应用商店发布，或加一条 GitHub Actions 自动构建安卓包的流水线？
3. **Ollama 快捷方式**：启动文件夹里的 `Ollama.lnk` 创建于 2025-05-16（不是本次产生的）；本轮只结束了被探测拉起的 Ollama 进程并确认端口已关。是否要一并删除这个开机自启项？
4. **真实凭据**：滴答清单 API 口令成功登录、Google Drive 授权、群晖 / S3 真实账号同步，需要你填入自己的凭据后确认；如报错把提示发我。
5. **后续模块**：候选功能（子任务、全文搜索、日历、看板等）目前均未加入；以后想加哪个，再到「设置 → 模块」或告诉我按模块接入。

---

## 五、检查点总览（优先级 / 节点 / 状态）

| 节点 | 优先级 | 目标 | 检查点数 | 状态 |
|---|---|---|---|---|
| N1-widget | P0 | 桌面悬浮窗底座与效率能力 | 3（CP-W1 ~ W3） | ✅ passed |
| N2-dida | P0 | 滴答清单集成与 API 口令直接登录 | 3（CP-D1 ~ D3） | ✅ passed |
| N3-filter | P0 | 工作筛选规则与预览 | 2（CP-F1 ~ F2） | ✅ passed |
| N4-sync | P0 | 四种同步、合并引擎、密钥与白名单 | 3（CP-S1 ~ S3） | ✅ passed |
| N5-notes | P1 | 笔记与自动保存 / 同步 | 2（CP-N1 ~ N2） | ✅ passed |
| N6-ai | P0 | AI 工作台、Magpie、模型拉取（本轮修复 1 个 bug） | 4（CP-A1 ~ A4） | ✅ passed（rework 1 次） |
| N7-audio | P0 | 录音转写 → 会议纪要 → 任务布置 | 2（CP-U1 ~ U2） | ✅ passed |
| N8-team | P0 | 团队协作派发与回执 | 3（CP-T1 ~ T3） | ✅ passed |
| N9-modules | P0 | 模块化按需激活、4 个扩展模块、Ollama 关闭 | 4（CP-M1 ~ M4） | ✅ passed |
| N10-android | P0 | 手机 PWA + Capacitor 安卓 APK | 4（CP-AN1 ~ AN4） | ✅ passed |
| N11-delivery | P0 | 测试、文档、GitHub 发布与一致性 | 4（CP-DL1 ~ DL4） | ✅ passed |
| 最终验收 | — | 全量一致性、校验脚本与披露 | 1（FINAL-ACCEPTANCE） | ✅ passed |

> 合计 **35 个检查点，35/35 passed**。每个检查点的验收标准、发现的问题、所需修改与完成依据见下一节；原始输出见 `.workbuddy/audit/evidence/` 与 `.workbuddy/logs/`。

---

## 六、逐项检查记录

> 记录格式：检查点（验收标准）｜状态｜发现的问题 → 所需修改｜完成依据。

### N1-widget（P0 · 桌面悬浮窗底座）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| **CP-W1** 无边框透明置顶悬浮窗，可收起为 204×56 计数条并恢复，拖动 / 缩放 / 位置记忆在位 | ✅ passed | 无新增问题。 | `src/main/main.js:51-52` `COLLAPSED_WIDTH=204 / COLLAPSED_HEIGHT=56`，`:418-427` `frame:false / transparent:true / skipTaskbar:true / alwaysOnTop`；`qa-run.txt` 步骤 2-3 `eval -> "collapsed"` / `"expanded"`；截图 `widget-light.png`、`pill-light.png` |
| **CP-W2** 卡片与计数条阴影不再被窗口边界裁出灰边；主题（浅 / 深 / 跟随系统）、透明度、快捷键、开机自启可用 | ✅ passed | 历史问题（用户最初截图反馈）：计数条阴影被窗口边界裁出灰边 → 已缩短阴影外延并调整内边距，本次复核截图无灰边；`data-theme-set` 三档与 `#tgShortcut`、`#tgAutoLaunch` 在位。 | `qa-run.txt` 交互自检：`themeSystem {config:"system", resolved:"light", dom:"light"}`、`themeBack` 恢复 light、`remindersOff:false / remindersOn:true`；`widget.css` `--shadow / --shadow-pill` 定义；截图经图像查看确认 |
| **CP-W3** 到期提醒纯函数与开关有单测；快捷键 / 自启保存即生效 | ✅ passed | 无。 | `npm-test.txt` 107/107 通过（含 `test/reminders.test.js`）；`main.js:672 applyShortcut / :689 applyAutoLaunch / :1274 tickReminders`；`qa-run.txt` 提醒开关切换生效 |

### N2-dida（P0 · 滴答清单集成与直接登录）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| **CP-D1** 开放 API 客户端、OAuth、任务映射、错误翻译有单测 | ✅ passed | 无。 | `npm-test.txt` 含 `test/dida_client.test.js`、`test/dida_mapping.test.js` 通过；`dida/client.js:33 DidaClient / :85 listProjects / :90 getProjectData / :98 completeTask`；`dida/oauth.js:8 buildAuthorizeUrl / :24 exchangeCode` |
| **CP-D2** 「API 口令直接登录」空 / 无效口令返回中文错误且不写入令牌；OAuth 保留；勾选走 `completeTask` 回写 | ✅ passed | 无新增问题。验证边界：未用真实口令验证成功登录（需用户凭据）。 | `qa-run7.txt` 步骤 4：`empty → 请先粘贴滴答清单网页版里生成的 API 口令`、`bad → API 口令无效或已过期（401）…`、`after {connected:false, hasToken:false, authMode:""}`；`main.js:2001 handle('dida:tokenLogin') / :1975 handle('dida:authorize') / :1505 client.completeTask(...)` |
| **CP-D3** 设置页滴答清单引导（方式一 / 方式二、获取步骤、状态）与截图 | ✅ passed | 无。 | `settings/index.html`：`didaTokenCard / didaToken / btnDidaTokenLogin / btnDidaOpenWeb / didaTokenResult / didaAuthBanner / didaPasteFold`；`docs/screenshots/settings-dida.png`；README「一、连接滴答清单（API 口令直接登录，约 1 分钟）」 |

### N3-filter（P0 · 工作筛选）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| **CP-F1** 规则引擎覆盖清单 include/exclude、关键词、标签、隐藏无日期并返回隐藏原因；单测通过；`filter:preview` 可用 | ✅ passed | 历史问题：标签清洗先去重后去 `#` 导致重复项 → 已改为先去 `#` 再去重（`cleanTags`），测试通过。 | `npm-test.txt` 含 `test/filter.test.js` 通过；`dida/filter.js:59 evaluateTask`；`main.js:2061 handle('filter:preview')` |
| **CP-F2** 浮窗显示「已按工作筛选隐藏 N 项」并可跳转；设置页实时预览 | ✅ passed | 无。 | `qa-run.txt` `initial {visible:10, hidden:6}`；`qa-run6.txt` footnote「已按工作筛选隐藏 6 项 查看筛选」；`docs/screenshots/settings-filter.png` |

### N4-sync（P0 · 多端同步与数据安全）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| **CP-S1** 四种同步方式均实现 pull / push / test 且有测试 | ✅ passed | 历史问题：WebDAV `_urlFor` 路径拼接缺 `/`、S3 需兼容新校验头（`requestChecksumCalculation/Validation: 'WHEN_REQUIRED'`）→ 均已修复并由测试覆盖。验证边界：真实 NAS / S3 桶 / Google 账号需用户凭据。 | `src/main/sync/{folder,webdav,s3,gdrive}.js`；`main.js:2083 sync:save / :2111 sync:test / :2118 sync:now`；`npm-test.txt` 含 `providers.test.js`、`gdrive.test.js`、`folder_sync_e2e.test.js` 通过 |
| **CP-S2** LWW 合并 + 墓碑 + 30 天清理；`notes / assignee / repeat` 跨端保留 | ✅ passed | 无。 | `sync/merge.js:82 mergeTasks / :126 mergeNotes / :174 buildSnapshot`；`npm-test.txt` 含 `merge.test.js`、`notes.test.js`、`assignee_merge.test.js` 通过 |
| **CP-S3** 密钥 `safeStorage` 加密、配置白名单、导出 / 导入 | ✅ passed | 历史问题：配置白名单缺 `ai.transcribeModel` 导致设置页保存 AI 失败 → 已补白名单并加测试。 | `store.js` safeStorage 加解密；`main.js:2127 data:export / :2143 data:import`；`npm-test.txt` 含 `store_config.test.js` 通过 |

### N5-notes（P1 · 笔记）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| **CP-N1** 笔记 CRUD、600ms 防抖自动保存、置顶、删除、同步合并有测试且 QA 通过 | ✅ passed | 无。 | `store.js:559 addNote / :584 updateNote / :596 deleteNote`；`npm-test.txt` 含 `notes.test.js` 通过；`qa-run4.txt` 步骤 3-5：`editing:true, notes:3` → `savedTitle:true, persistedBody:true, status:"已保存 04:22", backToList:true, cards:3` |
| **CP-N2** 笔记列表 / 编辑器界面正常并带置顶；AI 整理仅 AI 模块开启时显示 | ✅ passed | 历史问题：QA4 中 AI 视图点击无效导致笔记编辑测试脚本空指针 → 根因是 `setView` 只识别 `notes/tasks`，已修为三态（`0c76f07`），QA6 复测通过。 | 截图 `notes-light.png`、`note-editor.png`；`widget.js:86 nePolish / :429 els.nePolish.hidden = !modOn('ai')`；`qa-run6.txt` 重载后 `cards:2, titles:["周会纪要 · 12月29日","报价单要点"]` |

### N6-ai（P0 · AI 工作台与 Magpie）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| **CP-A1** OpenAI 兼容客户端 + Magpie 预设 / `listModels` / `detectMagpie` 有单测 | ✅ passed | 历史问题：`ai:test` 的 `max_tokens:16` 让推理模型返回空回复 → 已去掉上限；`ai.transcribeModel` 白名单已补。 | `ai.js` `AI_PRESETS.magpie`（`http://127.0.0.1:3425/v1`）、`detectMagpie:209`、`chat:244`、`listModels`；`npm-test.txt` 含 `test/ai.test.js` 27 个用例通过 |
| **CP-A2** 本机 Magpie 实测：检测版本、拉取模型、测试连接、转写 | ✅ passed | 无。验证边界：本机 Magpie 目前仅验证了静音 WAV 返回 `[No speech]` 的接口连通性。 | `qa-run7.txt` 步骤 1-3：`检测到本机正在运行 Magpie v0.1.7656`、`afterFetch {ok:true, provider:"magpie"}`、86 个模型（含 `minimax-code/MiniMax-Transcribe`）、转写 `{ok:true, text:"[No speech]"}`；`docs/screenshots/settings-ai.png` |
| **CP-A3** 浮窗 AI 视图：简报 / 提问 / 拆解加入待办实测通过 | ✅ passed | **发现并修复**：`widget.js` 的 `setView()` 只识别 `notes/tasks`，点「AI」被切回待办（QA4 步骤 7 异常）→ 改为 `notes / ai / tasks` 三态并补 `ai-actions`、团队徽标样式；QA6 复测通过。 | `qa-run6.txt` 步骤 1：`okView:true, bubbles:8, errors:0, breakdownAdd:"已加入 3 条待办", tasksBeforeBreakdown:10, tasksAfterBreakdown:13`；`docs/screenshots/ai-workbench.png` |
| **CP-A4** 会议提示词「明天」由 today 推导（跨年正确）；全量测试 107/107 | ✅ passed（第 2 次尝试） | **本轮审计新发现**：`buildMeetingMessages` 用 `new Date()` 算明天，传入 `today:'2026-12-29'` 时得到 `2027-01-01`，`npm test` 首次实测 105/106 失败 → 改为 `addDays(today, 1)` 并新增跨年回归用例。 | 修复：`src/main/ai.js` 引入 `addDays`；`test/ai.test.js` 新增 `buildMeetingMessages derives tomorrow from ctx.today (year rollover)`；`npm-test.txt` 重跑 `# tests 107 / # pass 107 / # fail 0` |

### N7-audio（P0 · 录音转写 → 会议纪要 → 任务布置）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| **CP-U1** 转写、会议纪要解析、笔记整理、任务拆解解析器均有单测 | ✅ passed | 无。 | `ai.js:452 transcribe / :510 buildMeetingMessages / :523 parseMeeting / :371 buildPolishMessages / :379 parseBreakdown`；`main.js:1771 ai:transcribe / :1781 ai:meeting / :1719 ai:polish / :1706 ai:breakdown`；`npm-test.txt` 通过 |
| **CP-U2** 会议纪要端到端：4 步、3 位负责人、加入 4 条带 @负责人 待办；可复制派发清单 / 派发到团队 | ✅ passed | 无。 | `qa-run6.txt` 步骤 1：`meetSteps:4, who:3, meetAddBtn:"已加入 4 条待办", tasksBeforeMeeting:13, tasksAfterMeeting:17, assigned:[…]`；`qa-run4.txt` 步骤 6：`meetingOk:true, actions:4, assignees:["小王","小王","李四",""]`；`widget.js:818 dispatchBtn「派发到团队」/ :768 meetingDispatchText` |

### N8-team（P0 · 团队协作）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| **CP-T1** 团队文件（复用文件夹 / WebDAV / S3）+ LWW + 墓碑 + 派发 / 回执 / 撤回，有单测与端到端 | ✅ passed | 无。 | `src/main/team.js` `normalizeDispatch:26 / normalizeTeamSnapshot:106`；`main.js:1587 team:save / :1602 team:test / :1610 team:sync / :1615 dispatch:add / :1638 dispatch:complete`；`npm-test.txt` 含 `team.test.js` 通过 |
| **CP-T2** 派发 2 条 + 合并外部 1 条；浮窗显示「来自 李四」；勾选回执 `peer-t1 done`；设置页「派给我 1 条 / 我派出 2 条」 | ✅ passed | 无。 | `qa-run6.txt` 步骤 3：`count:3`、`文件夹可读写`；步骤 4：`teamChips:["来自 李四"], peerStatus:"done", doneTodayHasTeam:true, openTeamLeft:0`；步骤 6：`团队同步正常 · 上次 今天 20:28 · 派给我 1 条 / 我派出 2 条`；`docs/screenshots/settings-team.png` |
| **CP-T3** README 团队协作布置步骤与边界说明 | ✅ passed | 无。 | `README.md:31`、`:253`「八、团队协作：让同事的工作台接入进来」章节 |

### N9-modules（P0 · 模块化按需激活）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| **CP-M1** 5 基础默认开 / 4 扩展默认关；`moduleOn` / `requireModule` / 白名单生效；单测通过 | ✅ passed | 无。 | `src/main/modules.js` `MODULES`（dida/sync/ai/notes/team `defaultOn:true`；focus/habits/repeat/matrix `defaultOn:false`）；`main.js` 14 处 `modOn()` 与 12+ 处 `requireModule()`；`npm-test.txt` 含 `modules.test.js` 通过 |
| **CP-M2** 默认 3 视图；开 4 扩展后 6 视图（第二行）；专注 15:00 / 取消、25 分钟 24:59；习惯打卡；每日重复生成明天；矩阵 3/2/1/5 | ✅ passed | **发现并修复**：① 新视图复用 `#list` 未清空导致重绘叠加（习惯出现两遍）→ 每个视图先清空容器；② `h()` 把 SVG 字符串当文本节点导致按钮显示「✓✓」→ 改 `innerHTML = svg(...)`；QA12 复测习惯 2 行、截图正常。 | `qa-run8.txt` 步骤 0/1/2/4/5；`qa-run11.txt` 步骤 1 `many-modes, segW:315`、步骤 3 `clock:"24:59"`；`qa-run12.txt` `rows:["喝水","站起来走走"]`；截图 `modules-widget-tabs.png`、`module-focus.png`、`module-habits.png`、`module-matrix.png` |
| **CP-M3** 关闭模块：入口 / 视图 / IPC / 后台全失效且数据保留、重开恢复；设置页模块页与截图齐全 | ✅ passed | 无。 | `qa-run8.txt` 步骤 7：`modes` 含 `notes(hidden)`、`notesCount:0`、`taskCount:5`、`didaVisible:0`、`noteAddErr:"「笔记」模块未启用：请到「设置 → 模块」里打开"`；步骤 8：`base:5, ext:4`；截图 `modules-settings.png`、`modules-settings-ext.png` |
| **CP-M4** Ollama 已停止；3425 仅 Magpie；既有 `Ollama.lnk` 未动并披露 | ✅ passed | 历史问题：此前探测本机模型时执行 `ollama list` 把 Ollama 服务拉起 → 已结束全部 Ollama 进程并确认 11434/11435 无监听；启动文件夹 `Ollama.lnk`（2025-05-16）不是本次产生，未改动并在待确认问题中列出。 | `.workbuddy/audit/evidence/env.txt`：进程列表无 ollama；监听仅 `127.0.0.1:3425`（Magpie PID 7496）；无 11434/11435 |

### N10-android（P0 · 安卓端）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| **CP-AN1** mobile/ 纯前端 + `mobile_core` 单测通过；SW 网络优先；APK 内嵌资源与源码哈希一致 | ✅ passed | **修复隐患**：Capacitor 壳内 origin 为 `https://localhost`，SW cache-first 会把升级后的 APK 卡在旧版 → 壳内不注册 SW；PWA 的 `sw.js` 改为网络优先（CACHE v2）。 | `npm-test.txt` 含 `mobile_core.test.js` 通过；`mobile/sw.js` `CACHE='floatdo-mobile-v2'` 网络优先；`android-apk.txt` 5/5 `MATCH`（app.js / core.js / index.html / mobile.css / manifest.webmanifest） |
| **CP-AN2** Capacitor 8 原生工程入库；@capacitor/app 返回键、CapacitorHttp、明文 HTTP、图标 / 启动图、`npm run android` | ✅ passed | 无。 | `git ls-files android` = 48；`android-apk.txt`：`usesCleartextTraffic=true`、内嵌 `capacitor.config.json` `cleartext:true / CapacitorHttp.enabled:true`、`capacitor.plugins.json` 注册 `@capacitor/app`；`scripts/build-android.js`、`scripts/make_android_icons.py`、`ic_launcher_fg.xml` 在库；`docs/ANDROID.md` |
| **CP-AN3** APK 构建成功并静态校验（包名 / 应用名 / targetSdk / 权限 / 签名可装） | ✅ passed | **构建时遇到**：`npm run android` 首次增量构建报 Gradle `Cannot snapshot ... mergeDebugResources ... not a regular file` → 删除 `android/app/build/intermediates/incremental/debug/mergeDebugResources` 后重跑成功；已写入 `docs/ANDROID.md`「常见构建问题」。 | `android-build4.txt`：`BUILD SUCCESSFUL in 27s`、APK 3.96 MB、`exit=0`；`android-apk.txt` `aapt2 badging`：`cn.floatdo.mobile` / label `浮光` / targetSdk 36 / INTERNET；`dist/FloLight-android-debug.apk` sha256 `7c871d93…ff510` |
| **CP-AN4** 手机尺寸窗口重跑：跨年日期、分组、完成、优先级、笔记自动保存 / 置顶、WebDAV 测试 → 上传 → 合并 → 3.5s 自动同步 | ✅ passed | 无新增问题（本次 2026-12-31 00:04 重新实测）。 | `.workbuddy/audit/evidence/mobile-e2e.txt` 步骤 1-6：`due 2026-12-31 / null / 2027-01-01`、`groups [今天1, 明天1, 无日期1]`、`task pri-2`、`已保存 00:04`、`连接成功：WebDAV 可读写`、`已上传本地改动`、`已合并云端改动`、`localCount:5, msSinceLastSync:1966, lastError:""`，云端 5 待办 2 笔记 |

### N11-delivery（P0 · 测试、文档与发布）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| **CP-DL1** 全量测试通过（15 个测试文件、107 用例、0 失败） | ✅ passed | 审计首轮 `npm test` 为 105/106（`ai.test.js` 第 294 行跨天失败）→ 修复 `buildMeetingMessages` 后重跑 107/107（见 CP-A4）。 | `.workbuddy/audit/evidence/npm-test.txt`：`# tests 107 / # pass 107 / # fail 0 / exit=0`；`test/` 15 个 `*.test.js` |
| **CP-DL2** 文档与素材齐全（README 一至九章、ANDROID / FEATURES / REFERENCES / TASK-BOOK、LICENSE、CI、23 张截图） | ✅ passed | 无（本轮同步更新 README 测试数 106 → 107，并新增本任务书）。 | `deliverables.txt`（ls 输出）；`docs/screenshots` 23 张；`README.md` 418 行；`docs/TASK-BOOK.md` 本文件 |
| **CP-DL3** GitHub 发布：远端指向仓库、main 含全部提交、HEAD == origin/main、工作区干净 | ✅ passed | 无。 | `git remote -v` → `https://github.com/ChaoChingchien/FloLight.git`；提交链 `3ef26e7 → 8d6e355 → 0c76f07 → c71cb1a → 634ed0e → 41b7ad7 → <本次修复+任务书提交>`；`HEAD == origin/main`，`git status --short` 为空（`evidence/git.txt`） |
| **CP-DL4** 文档与实现 / 验收记录一致，验证边界如实披露 | ✅ passed | 无。 | `README.md:89`「运行 107 个单元测试 / 端到端测试」；README「已知限制」手机端条目；`docs/ANDROID.md`「验证状态」；本任务书 §8 与 `task-contract.json` 的 `exclusions / pending_questions` 一致 |

### 最终验收（FINAL-ACCEPTANCE）

| 检查点 | 状态 | 发现的问题 → 所需修改 | 完成依据 |
|---|---|---|---|
| 11 个节点、34 个节点检查点 + 本终检全部 passed；合同 / 证据台账 / 检查点链 / 验证报告 / 运行清单校验通过；限制与可选省略已披露 | ✅ passed | 无未决问题。 | `validate_task_contract.py` `valid:true`；`validate_checkpoint_chain.py --require-complete` `valid:true, complete:true, errors:[]`；`validate_evidence_ledger.py` `valid:true`；`check_run_manifest.py` `valid:true, status:"completed_with_omissions"`；本文件 §9 最终完成清单 |

---

## 七、本轮审计发现的问题与修复汇总

| 编号 | 发现 | 位置 | 修复 / 处理 | 复验 |
|---|---|---|---|---|
| **P-01（本轮新发现）** | `buildMeetingMessages(transcript, { today })` 的「明天」用 `new Date()` 取真实日期，跨天后与传入 `today` 矛盾（`2026-12-29` 的明天变成 `2027-01-01`），`npm test` 105/106 | `src/main/ai.js` `buildMeetingMessages` | 改为 `today = 合法 ctx.today \|\| todayStr()`、`tomorrow = addDays(today, 1)`；新增跨年回归用例；README 测试数 106 → 107 | `test/ai.test.js` 27/27；`npm test` 107/107 |
| P-02（历史，已修） | 点「AI」标签被切回待办，AI 工作台不可用（QA4 异常） | `src/renderer/widget/widget.js` `setView()` | 三态 `notes / ai / tasks` + 补齐 ai-actions / 团队徽标样式（提交 `0c76f07`） | QA6 `okView:true, errors:0` |
| P-03（历史，已修） | 计数条阴影被窗口边界裁出灰边（用户截图） | `widget.css` `--shadow-pill` / `.pill` / `.card` 内边距 | 缩短阴影外延、调整边距 | 截图复核无灰边 |
| P-04（历史，已修） | 习惯 / 矩阵视图重绘叠加、按钮把 SVG 当文本显示「✓✓」 | `widget.js` 新视图渲染 | 每视图先清空 `#list`；图标改 `innerHTML = svg(...)` | QA12 习惯 2 行；截图正常 |
| P-05（历史，已修） | 安卓壳内 SW cache-first 会卡住旧版；局域网 http WebDAV 被明文策略拦截 | `mobile/app.js`、`mobile/sw.js`、`capacitor.config.json`、`AndroidManifest.xml` | 壳内不注册 SW、PWA 改网络优先；`server.cleartext` + `usesCleartextTraffic="true"` | `android-apk.txt` 校验；`mobile-e2e.txt` 实测 |
| P-06（构建时偶发） | `npm run android` 增量构建报 `Cannot snapshot ... mergeDebugResources ... not a regular file` | Gradle 增量目录 | 删除 `android/app/build/intermediates/incremental/debug/mergeDebugResources` 后重跑成功，写入 `docs/ANDROID.md` 常见问题 | `android-build4.txt` `BUILD SUCCESSFUL` |
| P-07（历史，已修） | 配置白名单缺 `ai.transcribeModel` 导致保存 AI 设置失败；`ai:test` 的 `max_tokens:16` 让推理模型空回复；标签清洗顺序导致重复 | `store.js`、`main.js`、`filter.js` | 补白名单、去掉 token 上限、`cleanTags` 先去 `#` 再去重 | `store_config.test.js`、`ai.test.js`、`filter.test.js` 全过 |
| P-08（历史，已修） | Ollama 被探测拉起 | 本机进程（非代码缺陷） | 结束全部 Ollama 进程并确认 11434/11435 无监听；不自动拉起，不再用 CLI 探测 Ollama | `env.txt` |

---

## 八、验证边界、未执行项与已知限制

| 项 | 说明 | 归类 |
|---|---|---|
| 安卓真机 / 模拟器安装启动 | 本机 `adb devices` 为空、未安装模拟器镜像；APK 构建 + `aapt2` 静态校验 + 390×820 手机尺寸窗口完整流程实测已通过，但**未在真机或模拟器上启动** | **可选省略**（`run-manifest.omissions`） |
| 真实滴答清单口令成功登录 | 已验证空 / 无效口令的中文错误路径与不写入令牌；成功登录需要用户本人在设置页粘贴口令 | 验证边界（需用户凭据） |
| 真实 Google Drive 授权、群晖 WebDAV、S3 真桶 | 自动化以假服务器 / 本地假 WebDAV、假 S3、假 Google Drive 响应验证；真实账号需用户填写后确认 | 验证边界（需用户凭据） |
| 商用 AI Key / 非 Magpie 服务商 | 以假 OpenAI 兼容服务与请求构造单测验证；Magpie 本机网关实测通过 | 验证边界 |
| 录音转写真实语音内容质量 | Magpie 转写用静音 WAV 验证接口连通（返回 `[No speech]`）；真实语音转写质量取决于模型 | 验证边界 |
| APK 签名与自动更新 | debug 签名、无自动更新；`mobile/` 改动后需重新 `npm run android` 安装 | 已知限制 |
| 手机端功能范围 | 只含本地待办 + 笔记 + WebDAV / S3 同步；滴答镜像、AI、团队、扩展模块仅在桌面端 | 已知限制（README / ANDROID 已写明） |
| Ollama 启动项 | `Ollama.lnk`（2025-05-16）仍在启动文件夹，未本次产生；是否删除待用户确认 | 待确认问题 |
| 候选功能 | 第一轮时点未做子任务 / 搜索 / 看板；后续已按模块交付子任务、标签、看板、统计、搜索与可选 MCP（见 §九.2 后补充与 §十）；日历 / 甘特图仍未实现 | 已迭代更新（见 §十） |

---

## 九、最终完成清单

> 结论：**主链 35/35 检查点全部通过**；交付物齐全；`completed_with_omissions`（唯一可选省略 = 真机 / 模拟器启动验证，见 §8）。

### 9.1 检查点（35 / 35 ✅）

- [x] N1-widget：CP-W1 ✅　CP-W2 ✅　CP-W3 ✅
- [x] N2-dida：CP-D1 ✅　CP-D2 ✅　CP-D3 ✅
- [x] N3-filter：CP-F1 ✅　CP-F2 ✅
- [x] N4-sync：CP-S1 ✅　CP-S2 ✅　CP-S3 ✅
- [x] N5-notes：CP-N1 ✅　CP-N2 ✅
- [x] N6-ai：CP-A1 ✅　CP-A2 ✅　CP-A3 ✅　CP-A4 ✅（rework 1 次）
- [x] N7-audio：CP-U1 ✅　CP-U2 ✅
- [x] N8-team：CP-T1 ✅　CP-T2 ✅　CP-T3 ✅
- [x] N9-modules：CP-M1 ✅　CP-M2 ✅　CP-M3 ✅　CP-M4 ✅
- [x] N10-android：CP-AN1 ✅　CP-AN2 ✅　CP-AN3 ✅　CP-AN4 ✅
- [x] N11-delivery：CP-DL1 ✅　CP-DL2 ✅　CP-DL3 ✅　CP-DL4 ✅
- [x] FINAL-ACCEPTANCE ✅

### 9.2 需求 → 交付对照（最终完成清单）

- [x] 悬浮待办窗常驻桌面（置顶 / 拖动 / 缩放 / 收起计数条 / 位置记忆 / 主题 / 透明度 / 快捷键 / 自启）
- [x] 滴答清单集成：API 口令直接登录 + OAuth；拉取任务、勾选回写；空 / 无效口令中文提示
- [x] 工作筛选：清单 / 关键词 / 标签 / 无日期 + 实时预览 + 浮窗隐藏计数
- [x] 多端同步：文件夹 / 群晖 WebDAV / S3 兼容 / Google Drive 直连；LWW + 墓碑；导出 / 导入；密钥加密
- [x] 笔记：新建 / 自动保存 / 置顶 / 删除 / AI 整理 / 随同步
- [x] AI 工作台：OpenAI 兼容客户端 + Magpie 预设与自动探测 + 端点拉取模型；简报 / 小结 / 拆解 / 对话 / 存为笔记
- [x] 录音 → 转写 → 纪要（摘要 / 决定 / 行动项）→ 任务拆分与布置（@负责人 / 加入待办 / 复制派发清单 / 派发到团队）
- [x] 团队协作：同事接入共享团队文件、互相派发、完成回执、撤回
- [x] 模块化按需激活：基础 5 个默认开、扩展 4 个（专注 / 习惯 / 重复 / 矩阵）默认关；关闭即隐藏、数据保留
- [x] Ollama 已关闭，不再被自动拉起
- [x] 安卓端：Capacitor 8 原生工程、`npm run android`、`dist/FloLight-android-debug.apk`（3.96 MB）、手机尺寸窗口全流程实测
- [x] 测试 107/107 通过；README / ANDROID / FEATURES / REFERENCES / TASK-BOOK / LICENSE / CI / 23 张截图
- [x] GitHub 公开仓库已推送，工作区干净
- [x] 验收档案（合同 / 任务图 / 检查点链 / 证据台账 / 验证报告 / 运行清单）全部通过技能脚本校验

### 9.3 复现验收命令

```bash
cd FloLight
npm test                                  # 107 个用例
npm run android                           # 重新同步 mobile/ 并构建 APK → dist/FloLight-android-debug.apk

# 质量门校验（技能自带脚本）
SKILL="C:/Users/Admin/.workbuddy/skills/general-task-workflow/scripts"
python -B "$SKILL/validate_task_contract.py"   .workbuddy/audit/task-contract.json --json
python -B "$SKILL/validate_evidence_ledger.py" .workbuddy/audit/evidence-ledger.json --json
python -B "$SKILL/validate_checkpoint_chain.py" .workbuddy/audit/checkpoint-chain.json --require-complete --json
python -B "$SKILL/check_run_manifest.py"       .workbuddy/audit/run-manifest.json --json
```

---

*任务书完。验收档案与原始证据见 `.workbuddy/audit/`，实机 QA 原始日志见 `.workbuddy/logs/qa-run*.txt`。*

---

## 十、2026-12-31 轻量版主力化专项任务书与验收（第二轮）

> 本轮用户指定：以 `lite/`（Go + Wails）作为主力桌面端，逐项完成 P0 / P1 / P1–P2 清单，并最终运行 `cd lite && go test ./...` 与 `npm run lite` 验证。实施过程中用户反馈「点收起后浮窗变成大白框里一个胶囊」，亦纳入本轮修复。

### 10.1 目标、范围与优先级

- **目标**：让轻量版在不依赖 Electron / Python 的前提下独立承担日常主力桌面端，覆盖 P0 缺陷、密钥与数据安全、Windows 常驻体验、具体时刻提醒、快速搜索与本地 MCP。
- **范围内**：`lite/*.go`、`lite/*.go` 测试、`src/renderer`（widget / settings / shared bridge）共享改动，以及 `merge.js` / `mobile/core.js` 对新时间字段的同步透传，和 `docs/LITE.md`、`docs/TASK-BOOK.md`、`README.md` 三份文档。
- **范围外 / 不改**：不重写 Electron 为其它语言；不在 `mcp` 中加入写破坏性操作以外的任意文件访问；不实现甘特图；不主动改动用户正在使用的桌面鼠标键盘状态（后续最终验证全部离线命令行完成）。

### 10.2 检查点逐项验收

| 编号 | 优先级 | 检查项 | 状态 | 发现的问题 / 修改 / 完成依据 |
|---|---|---|---|---|
| CP-L1 | P0 | 旧数据目录迁移路径修正 | ✅ 通过 | 问题：`lite/app.go` 里 `oldDir` 被错写成 `"FloLight"`，永远不可能迁移。修改：改回 `"FloatDo"`。依据：单测 `TestLegacyDataDirMigration`（设置临时 APPDATA，预置 `FloatDo/config.json`，`newBackend` 后 `FloLight` 目录存在且配置已读入）。 |
| CP-L2 | P0 | 启动按配置决定置顶 | ✅ 通过 | 问题：`main.go` `AlwaysOnTop: true` 硬编码、`restoreWindow()` 不处理置顶。修改：`main.go` 用 `bk.store.alwaysOnTopEnabled()`，恢复窗口时调用 `WindowSetAlwaysOnTop`。依据：`TestAlwaysOnTopConfigHelper` 验证关闭后重启仍为 false。 |
| CP-L3 | P0 | 网络上传释放 store 锁 | ✅ 通过 | 问题：`sync.go` 持 `store.mu` 调 `p.Push(snap)`。修改：锁内只合并与构造快照，解锁后再 `p.Push`，成功后再加锁回写。依据：`TestSyncPushDoesNotHoldStoreLock` 用 httptest 阻塞 PUT，验证 `state:get` 在 1 秒内返回。 |
| CP-L4 | P0 | `secrets.json` DPAPI 加密与旧明文迁移 | ✅ 通过 | 新增 `secrets_dpapi_windows.go`（`CryptProtectData` / `CryptUnprotectData` + `CRYPTPROTECT_UI_FORBIDDEN`）；落盘为 `format=dpapi` base64 包装；读到旧明文自动读取并在首次保存迁移；`secureStorage` 状态同步。依据：`TestDPAPISecretsEncryptAndLegacyMigration`（磁盘无明文、重启可解密、明文文件迁移后不含旧 token）。 |
| CP-L5 | P0 | `data.json` 写入前每日滚动备份（7 份） | ✅ 通过 | `saveDataLocked()` 先执行 `ensureDailyBackupLocked()`，写入 `backups/data-YYYY-MM-DD.json`（每日首份旧快照），`pruneDataBackups` 裁剪至 7 份。依据：`TestDailyBackupRollingSeven`（备份里是写前 1 条任务版本；造 10 份后恰好留最新 7 份）。 |
| CP-L6 | P0 | 快照 `schemaVersion` 与未知字段保留 | ✅ 通过 | `buildSnapshot` / `normalizeSnapshot` / 团队快照写入 `schemaVersion: 2`；`normTask / normNote / normProject / normDispatch` 改为基于原对象克隆再覆写已知字段；推送前 `withSnapshotExtras` / `withTeamSnapshotExtras` 保留远端未知顶层字段与更高 `schemaVersion`。依据：`TestSnapshotSchemaVersionAndUnknownFields`、`TestFolderSyncPreservesUnknownSnapshotFields`（远端 `schemaVersion:3` 与 `futureTop` / `futureField` 全保留）。 |
| CP-L7 | P1 | 纯 Go 系统托盘与关闭到托盘 | ✅ 通过 | 新增 `lite/tray_windows.go`：独立 `LockOSThread` 线程跑 Win32 消息循环，`Shell_NotifyIconW` 注册图标；左键切换显示隐藏，右键菜单含 5 项要求动作；`onBeforeClose` 默认隐藏到托盘（`return true` 阻止退出），真正退出才落盘、移除图标。依据：实测点右上角 × 后可见窗口数为 0 且 `FloLightLite.exe` 进程继续存活（用户要求不抢鼠标后未再跑桌面模拟）。 |
| CP-L8 | P1 | 全局快捷键 `RegisterHotKey` | ✅ 通过 | 实现 `parseShortcut`（支持 CommandOrControl 等别名、功能键与修饰键校验）、`RegisterHotKey` + `MOD_NOREPEAT`，改 `shortcut` / `shortcutEnabled` 通过自定义窗口消息触发重新注册；`state.runtime.shortcutRegistered` 返回真实结果。依据：`TestShortcutParser`、设置页显示「已生效：…」、发送快捷键组合可切换窗口显隐（首次慢速注入 `keybd_event` 带间隔后稳定往返）。 |
| CP-L9 | P1 | 开机自启注册表 | ✅ 通过 | `syswin_windows.go` 使用 `golang.org/x/sys/windows/registry` 写 / 删 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 的 `FloLight` 值（带引号 exe 路径），`config:set autoLaunch` 立即应用，启动按配置校正。依据：`TestAutoLaunchRegistry`（在隔离测试键名 `Software\FloLightTestRun` 下验证写入、读取与删除后自清理，未在真实 Run 键残留测试项）。 |
| CP-L10 | P1 | Windows 通知（到期提醒 + 专注完成） | ✅ 通过 | 接入已有 `go-toast/v2`（`lite/syswin_windows.go`）；`focusComplete` 与 `tickReminders`（20 秒轮询，前 10 分钟 ~ 后 2 分钟窗口，`id@dueAt` 去重与清理）均发送系统通知。依据：`TestDueTimeFieldsAndReminders` 验证窗口、重复抑制、改期重提醒、完成不提醒与通知文案，并以拦截回调确认 `tickReminders` 只通知一次。 |
| CP-L11 | P1 | 本地待办具体时刻与自然语言解析 | ✅ 通过 | 数据层加 `dueTime`（`HH:MM` 规范化）/ `dueAt`（RFC3339 自动重算）/ `allDay`，进入合并 diff 字段；Electron `merge.js` 与手机端 `core.js` 同步透传。浮窗快速添加支持「今天 15:00 …」「明天 09:30 …」「已选日期 + 15:00 …」与中文冒号，编辑器加时间输入框；任务行显示时刻。依据：`TestDueTimeFieldsAndReminders` 与 JS 用例 `lite dueTime/dueAt fields survive normalizeTask and mergeTasks`。 |
| CP-L12 | P1–P2 | `Ctrl+K` 跨待办与笔记搜索 | ✅ 通过 | 后端 `search:query` + `store.search`（跨本机未完成任务、过滤后可见滴答任务、笔记标题/正文，各上限 20 条）；前端浮窗加放大镜按钮与 `Ctrl+K` 弹层（防抖、↑↓ 选择、Enter 打开、Esc 关闭；Electron 下无 `api.search` 时退回本地过滤）。依据：`TestSearchAcrossTasksAndNotes`；桌面实测搜索「合同」返回 2 条待办，回车直接进入对应任务编辑器（含时间框）。 |
| CP-L13 | P2 | 可选扩展模块 `mcp`（默认关） | ✅ 通过 | 注册模块 `mcp`（`ext` / `defaultOn:false`）；`lite/mcp.go` 实现 `127.0.0.1`（默认端口 38471，可配 `mcp.port`）+ `Authorization: Bearer` 恒定时间比较鉴权的 JSON-RPC MCP 服务（`initialize`、`ping`、`tools/list`、`tools/call`、通知 202）；工具含 `list_tasks`、`add_task`、`complete_task`、`list_notes`、`list_dispatches`；开启自动生成 Token，设置页「模块」出现 MCP 地址 / Token 卡片与「重新生成」。依据：`TestMCPModuleLifecycleAndTools`（默认关、开启有 token 与运行状态、无 token/错 token 均 401、5 工具调用生效、关模块后端口拒绝连接）。 |
| CP-L14 | 用户追加 | 收起成胶囊被大白框夹住 | ✅ 通过 | 问题：Wails `MinWidth/MinHeight = 300/380` 使 `handleCollapse` 的 `WindowSetSize(204,56)` 被夹回大窗口，胶囊悬在白底中央。修改：收起前先 `WindowSetMinSize(204,56)` 并记录展开尺寸，展开时恢复 `MinSize(300,380)`；启动与关闭设置页若处于收起态也会正确缩到胶囊。依据：实机点击收起后窗口矩形变为 408×112 物理像素（204×56 DIP），胶囊四边圆角与透明边距正常，点胶囊主体可展开回 364×600。 |
| CP-L15 | 交付 | 文档口径同步与指定构建验证 | ✅ 通过 | 更新 `docs/LITE.md`（重写为主力桌面版说明）、`docs/TASK-BOOK.md`（新增本节与历史说明）、`README.md`（主力定位、16/15 模块差异、时刻 / 搜索 / MCP 说明、Go 1.26+ 与测试数）。最终命令行验收：`cd lite && go test ./...` 通过（`floatdo-lite` ok）；`npm test` **118/118** 通过；`npm run lite` 通过，产出 `dist/FloLight-Lite/FloLightLite.exe`。 |

### 10.3 最终完成清单（本轮）

- [x] 3 个 P0 Bug 修复（旧目录 `FloatDo`、启动按配置置顶、上传前释放锁）
- [x] 数据保护（DPAPI 加密 + 旧明文迁移、按天保留 7 份备份、`schemaVersion` + 未知字段保留）
- [x] Windows 常驻（纯 Win32 托盘菜单、关闭隐藏到托盘、`RegisterHotKey`、HKCU Run 自启、`go-toast/v2` 通知）
- [x] 核心体验（本地时刻与到期提醒、`Ctrl+K` 搜索、默认关闭的 `mcp` 模块及设置页 Token 卡片）
- [x] 顺手修复用户报告的「收起变成大白框里胶囊」问题（最小尺寸限制）
- [x] `docs/LITE.md`、`docs/TASK-BOOK.md`、`README.md` 口径同步
- [x] 自动化与构建验证通过：`cd lite && go test ./...` 与 `npm run lite`

### 10.4 本轮验证边界

1. **不抢占用户鼠标键盘**：按用户明确要求，中途停止了在主桌面上的坐标模拟操作；最终验收全部通过 `go test ./...`、`npm test`、`npm run lite` 非 GUI 命令完成。
2. **托盘右键菜单人工点击项**：菜单构造与回调代码已实现；自动化覆盖托盘窗口消息（`WM_HOTKEY` 往返）与关闭隐藏，未在用户桌面逐项模拟点击菜单项（避免抢鼠标）。建议用户在托盘上亲自点一次右键确认。
3. **MCP 外部客户端实测**：已通过 HTTP 集成测试覆盖全部协议与工具调用；尚未用某个具体第三方 MCP 桌面客户端连入验证。客户端需支持 Streamable HTTP 的 JSON 响应模式。
4. **其它发行包**：本轮按要求以 `npm run lite` 构建轻量版；Electron NSIS 安装包与安卓 APK 未因本次轻量版改动重出。

---

## 十一、第三轮评审补丁复核（2026-12-31，`flolight-lite-r2-fixes.patch`）

外部评审补丁（9 个文件，`git apply --check` 干净通过）已在本机应用，并针对补丁边界额外补强后全部验证通过。

| 评审项 | 复核结果 |
|---|---|
| P0：`sync.go` / `team.go` 推送后用旧快照覆盖本地 | 已去掉 `Push` / `push` 完成后的 `replace*` 回写，慢上传期间新增的待办 / 派发不再被旧快照覆盖（`TestSyncPushDoesNotHoldStoreLock` 扩展断言通过） |
| P0：`handleCollapse` 锁外读写 `cfg.window` map | 已改为锁外只读窗口坐标/尺寸、加锁写回并保存 `config.json` |
| P0：`mcp.token` 迁入 DPAPI `secrets.json` 并清理 `config.json` 明文 | 已迁入 `secretKeys`；旧 `config.json` 明文 token 自动迁移并删除。补强：`defaultConfig` / `allowedConfigPrefixes` 移除 `mcp.token`（`config:set mcp.token` 直接拒绝），`secret:set("mcp.token", …)` 更新后自动重启 MCP 服务；`mcpPublicLocked` 从 `store.secrets` 供值，设置页 Token 卡片显示正常 |
| P1：`secretsDecryptFailed` 保护 | 解密失败置标记、不覆盖原 `secrets.json`（`TestDPAPIDecryptFailureDoesNotOverwrite`）。补强：MCP 模块开启时 `ensureMcpToken(false)` 不再清除该标记或写坏文件（仅本次内存用临时 token），新增 `TestMCPStartDoesNotOverwriteCorruptedSecrets` |
| P1：`CryptUnprotectData` 描述指针泄漏 | 已通过第 2 参传 `0`（不接收描述字符串）修复泄漏 |
| P1：MCP HTTP 超时与非本机 `Origin` 403 | `ReadHeaderTimeout: 5s`、`WriteTimeout: 15s`；非本机 `Origin` 返回 `403`、本机或无 `Origin` 放行（测试通过） |
| P1：托盘图标落盘与退出清理 | 图标改落数据目录并在内容变化时刷新；`removeIcon` 同时注销热键、销毁图标并投递 `wmAppQuit` 结束托盘消息循环；通知 `SetAppData` 复用同一路径 |

验证：`cd lite && go test ./...`（含无缓存 `-count=1`）全部通过，`npm run lite` 重新构建 `dist/FloLight-Lite/FloLightLite.exe`。全程命令行执行，未操作用户桌面鼠标键盘。

### 10.6 第四轮 UI 拖动与透明边框修复（2026-12-31）

| 用户反馈 | 根因与修复 | 验证 |
|---|---|---|
| 展开时标题栏无法拖动 | `.hd` 只写了 Electron 专有的 `-webkit-app-region: drag`，WebView2/Wails 不支持。补充 `.hd` / `.pill` 的 `--wails-draggable: drag` 与按钮区的 `no-drag`，走 Wails 原生 `HTCAPTION` 移动循环；原生拖动无前端回调，新增 `winPosTracker` + `positionWatchLoop` 在位置稳定后持久化 `x/y` | `TestWinPosTrackerSavesAfterNativeDragSettles`、`TestWidgetCSSDeclaresWailsNativeDragRegions` 通过 |
| 胶囊拖动「拖两倍距离走一倍」、不跟手 | 前端用 `e.screenX`（CSS DIP）差值调 `runtime.WindowSetPosition`（Wails `SetPos` 收物理像素，200% DPI 下缩小一半）且每帧 rAF+IPC。轻量版改用原生拖动循环（不走 IPC、DPI 自适应）；同时 `handleDragTo` 兜底改为按 `GetCursorPos` 物理位移 + Win32 `SetWindowPos`（`SWP_NOZORDER` 不丢置顶） | `TestDragTargetPhysicalUsesCursorDeltaNotCSSDelta` 通过 |
| 胶囊外始终有一个方框跟着 | ① `BackdropType` 默认 `Auto` 在 Windows 11 铺了 Mica 方形底色；② `DisableFramelessWindowDecorations: false` 触发 Wails `ExtendFrameIntoClientArea(1px)` 画 DWM 外框；③ 默认 `DWMWA_BORDER_COLOR` 描边。已改 `BackdropType: windows.None`、`DisableFramelessWindowDecorations: true` 并在启动时设 `DWMWA_BORDER_COLOR = DWMWA_COLOR_NONE` | 在**独立 Windows 桌面**（`CreateDesktopW` + `STARTUPINFO.Desktop`，不切用户桌面、不动鼠标键盘）启动新构建：`PrintWindow` 与 Win32 查询确认收起尺寸精确为 `204×56`、展开 `364×600`、`DWMWA_SYSTEMBACKDROP_TYPE=1`（无系统背景材质）、`WS_EX_NOREDIRECTIONBITMAP` 已启用 |

另外 `scripts/build-lite.js` 增加兼容：构建时若目标 `dist` EXE 正被旧实例占用（Windows 文件锁），会先把旧 EXE 改名保留（不杀进程），再写入新版，避免构建失败或打扰正在运行的窗口。

### 10.7 第五轮 UI 问题综合修复与独立桌面全量验收（2026-12-31）

用户要求「把问题都调好」（涉及展开拖动、胶囊拖动跟手与方框、收起/展开与设置往返稳定性），同时严守「不抢用户鼠标键盘、在独立桌面跑」约束。本轮按 `general-task-workflow` 记录目标、验收条件与证据。

| 发现的问题 / 隐患 | 根因 | 修复与验证证据 |
|---|---|---|
| Wails `SetPos` 坐标偏移与 Z 序副作用 | Wails `ControlBase.SetPos` 会额外加 `workRect.Left/Top` 且传 `HWND_TOP`（`SetWindowPos` 未加 `SWP_NOZORDER`）；原 `restoreWindow` / `handleSettingsClose` 混用绝对屏幕坐标与 `WindowGetPosition` | 弃用 `runtime.WindowSetPosition` 做浮窗定位，统一 Win32 `SetWindowPos`（`SWP_NOZORDER`）与 `lite/geometry.go` 纯函数；`MonitorFromPoint` 改按 Win64 值传参打包（`packPointParam` 单测） |
| `SetWindowPos` 被最小尺寸系统夹回 `600×760` | 独立桌面轨迹日志证实：我们的 `408×112` `SetWindowPos` 发出 3ms 后被 Windows 按 `WM_GETMINMAXINFO` 的 `PtMinTrackSize` 夹回 `300×380` DIP（600×760 物理）——因为收起时漏改 Wails `fm.minWidth` 字段 | `applyPillWindow` 先 `runtime.WindowSetMinSize(204,56)` 更新字段（供 `WM_GETMINMAXINFO`），紧接着精确 Win32 `SetWindowPos`；展开恢复 `300×380` 字段后同样精确落位。10 次循环零漂移（`phase0.json` `noCycleDrift=true, allCollapseSizeOK=true`） |
| Wails `SetMinSize/SetMaxSize` 内部未缩放 `MoveWindow` | `ControlBase.SetMinSize` 直接把 DIP `clampedWidth` 传给物理像素 `MoveWindow` | 所有 Wails Min/Max 字段更新都后接一次精确 Win32 `SetWindowPos` 覆盖最终尺寸；设置页居中改为 DIP×DPI→物理像素后对工作区 `rcWork` 居中（实测 `centerErrX=0, centerErrY=0`） |
| 胶囊拖拽后偶发误展开 / `resizeEdge` 残留变缩放 | ① 原生拖动结束后 WebView 可能合成 `click`；② Wails 关闭 `enableResize` 后不清 `resizeEdge`，下一次 `mousedown` 被当成 `"resize:w-resize"` 触发原生缩放循环而非拖动 | `syncResizeJS` 同时清空 `resizeEdge` 和 `shouldDrag`；`bindPill` 记录 `maxDist` / `pointercancel` / `blur` 防误展开。实测 `resizeEdgeClearedOnCollapse=true`、`pillDragClickGuard=true` |
| 胶囊拖动误触 6px 边缘缩放 | 胶囊窗口外圈透明边距处在 Wails 6px 缩放热区内 | 胶囊态 `enableResize=false`（含 `OnDomReady` 250ms 后复校，抵御 Wails `navigationCompleted` 的覆盖）；`collapsedEdgeResizeDisabled=true` |
| 原生拖动/手柄/边缘缩放后尺寸位置不落盘 | 原生 `HTCAPTION` / `HTBOTTOMRIGHT` 循环不回调前端 `dragEnd` | `windowStateWatchLoop` + `geomTracker`（与最新 cfg 比较，跳过收起态与设置页）持久化；`qa:setwin` 移动/缩放后实测 `trackerSaved=true` |
| 关闭设置页后浮窗跳到设置页位置/尺寸 | `handleSettingsClose` 提前把 `inSettings` 置 false，监听器可在恢复几何前把设置页居中位置写进 `window.x/y` | 调换为先 `restoreWindow()` 再 `setInSettings(false)` 与删 `settingsOpen`；实测 `posRestoredNotSettingsCenter=true, sizeRestored=true`（`phase2.json`） |
| 设置页拖动/关闭入口体验 | 设置页缺轻量版专属返回/隐藏入口，原顶部注入条遮挡内容且背景色不随深色主题 | `.topbar` 与 `.side-brand` 原生拖动 + 主题适配的「← 返回浮光」「隐藏」按钮（`phase1.json` `ok=true`） |
| 透明胶囊外围方框 | 类背景刷为实色刷 + 系统背景材质/外框/圆角二次裁切 | `DWMWA_BORDER_COLOR=DWMWA_COLOR_NONE`、`DWMSBT_NONE`、NULL_BRUSH 类背景刷、`DWMWA_WINDOW_CORNER_PREFERENCE=DONOTROUND`、`WindowClassName=FloLightWidgetWindow` 精确找句柄。实测非客户区厚度左/上/右=0（`nonClientFrameGone=true`）、`backdropNone=true`、`PrintWindow` 胶囊截图 `collapsed-capsule.png` 外圈无方框 |

**验证结果（全部纯命令行 + 独立 Windows 桌面，零用户桌面键鼠注入）**：
- `npm run qa:lite` 连续两轮完整运行均 `allPassed=true`（证据 `evidence/`、`evidence-run2/`）。
- `cd lite && go test -count=1 ./...` 全部通过；`npm test` **118/118** 通过。
- `npm run lite` 构建通过：`dist/FloLight-Lite/FloLightLite.exe`（约 13.3 MB），且二进制字符串扫描确认不含 `qa:report` / `FloLightQADesk` 等测试代码；同步刷新 `dist/FloLight-Lite-1.0.0-win32-x64.zip`（约 5.2 MB）。
- 用户旧进程未擅自关闭；新版本在 `dist` 就绪，退出旧实例后打开即为新版。

### 10.8 第六轮边框根因闭环：旧进程未退出 + `DwmExtendFrameIntoClientArea(-1)` 白底（2026-12-31 18:50）

- **第一层原因（用户看到的一直是旧版）**：只读进程检查证实用户桌面上的浮光 PID 18260 是 02:52:38 启动的旧进程（映像路径 `FloLightLite.running-30176.exe`，`DWM SYSTEMBACKDROP_TYPE=0` 即 `DWMSBT_AUTO` 铺 Mica 方底），03:30 修复包从未被启动。已通过备份 `config.json`（`%APPDATA%\\FloLight\\backups\\pre-restart-20261231-183558`）后停旧进程、删除残留 `.running-*.exe`、启动新 EXE 完成切换；同时加入单实例锁（二次启动实测 exit 0 只留 1 个进程）与设置页左下角构建时间戳。
- **第二层原因（真正渲染根因）**：用户换新版后仍见圆角外白方块（截图 `Clipboard_Screenshot.png`），只读屏幕抓像素测得窗口 10px 透明边距处 RGB 为 `(255,255,255)`。对运行中窗口在线做 7 组 DWM 参数 A/B 对比实验，确认 **`DwmExtendFrameIntoClientArea(MARGINS{-1,-1,-1,-1})` 会在 WebView2 alpha=0 像素下垫一层纯玻璃白底**；改为 **`MARGINS{0,0,0,0}`**（并保留去 `WS_CAPTION`、`DWMSBT_NONE`、`NULL_BRUSH`）后，边距像素立刻变为后方桌面颜色。
- **真实桌面合成像素终验（非 PrintWindow）**：新实例在真实桌面运行后，BitBlt 抓屏对比窗外与窗口内透明边距：左边缘窗外 `(43,30,30)` vs 边距 `(50,37,37)/(49,37,36)`，上边缘窗外 `(247,247,247)` vs 边距 `(247,247,247)`——完全一致，`REAL DESKTOP TRANSPARENT PROOF PASS = true`。证据截图 `.workbuddy/audit/ui-fix-r5/evidence/live-transparent-proof.png`。
- **回归验证**：独立桌面 `npm run qa:lite` 全过（含 `noCaptionStyle=true`）、`go test -count=1 ./...` 通过、`npm test` 118/118 通过、`npm run lite` 出包通过。

### 10.9 后台常驻崩溃根治：`too many callback functions`（2026-12-31 19:00）

- **现象与根因**：后台运行的正式实例在运行 12 分 51 秒后退出（exit code 2），stderr 为 `fatal error: too many callback functions`，调用栈指向 `findMainWindowHWND()`（`frameless_windows.go`）由 `windowStateWatchLoop` 每 400ms 定时调用。原因是每次查找主窗口都执行一次 `syscall.NewCallback(EnumWindowsProc)`——Go 运行时的回调 trampoline 只增不减（上限约 2000 个），2000 ÷ 2.5 次/秒 ≈ 800 秒（13.3 分钟）后必崩。`go test` 与短时 `qa:lite` 都因运行时间短而未能暴露该长驻问题。
- **修复**：`findMainWindowHWND()` 改为纯 Win32 零回调实现——① 原子缓存 HWND 并用 `IsWindow` + PID + 类名校验；② 缓存未命中走 `FindWindowW(FloLightWidgetWindow)` 快路径；③ 仍未命中用 `GetTopWindow` + `GetWindow(GW_HWNDNEXT)` 沿 Z 序遍历兜底。`windowStateWatchLoop` 退出中直接 `return`。
- **回归测试**：新增 `TestFindMainWindowHWNDNoCallbackLeak`（`lite/callback_leak_windows_test.go`），强制冷缓存连续调用 5000 次（超过 2000 回调上限 2.5 倍）验证不崩溃，并实测建窗查找、缓存命中与销毁后旧句柄自动失效。
- **验证与部署**：`go test -count=1 ./...` 通过；独立桌面 `npm run qa:lite` 全部通过（`allPassed=true`）；`npm run lite` 构建通过并同步刷新 `dist/FloLight-Lite-1.0.0-win32-x64.zip`。备份用户 `config.json` 后替换桌面实例，新实例 PID 58188 运行正常，`dist/FloLight-Lite/` 下无 `.running-*.exe` 残留。

### 10.10 右下角手柄缩放失效与收起后左上角跳动修复（2026-12-31 19:05）

| 用户反馈 | 根因 | 修复 | 验证证据 |
|---|---|---|---|
| 右下角的拖拽无效 | ① `.card` 有 `border-radius:20px; overflow:hidden`，手柄仅 `right:2px; bottom:2px; 18×18`，外下角离圆弧中心约 25px（超出 20px 半径）被圆角裁掉，点击落在卡片外区域；② 手柄走异步 `Backend.Call('widget:resizeNative')`，在后台 goroutine 执行 `ReleaseCapture`（非窗口属主线程）并延迟 `PostMessage`，鼠标捕获/按键状态已变，原生缩放循环立即退出 | 手柄内收到 `right/bottom:8px; 24×24`（四角均在圆角弧内）；轻量版 `bindGrip` 改为同步清 `resizeEdge/shouldDrag`、`stopPropagation()` 后直接调 `window.WailsInvoke('resize:se-resize')`，与 Wails 内置角缩放完全同一通道 | 独立桌面 E2E：`gripHitAllPoints=true`（3×3 网格 9 点 `elementFromPoint` 全为 grip），预置错误 `resizeEdge='s-resize'` 时按下 grip 只发出 `["resize:se-resize"]`，`gripNativeResizeOk=true` |
| 缩小之后左上角的边缘移动了 | 展开卡片 `.card` 为 `inset:10px`，收起胶囊 `.pill` 为 `inset:5px`；HWND 左上角没变，但可见圆角边缘从「内缩 10px」变成「内缩 5px」，每次收起/展开可见左上角向左上跳 5 CSS px（200% DPI 下 10 物理像素） | `.pill` 统一改为 `inset:10px`；胶囊窗口尺寸改为 `224×68` DIP（可见胶囊 `204×48` DIP，Electron `COLLAPSED_WIDTH/HEIGHT` 同步为 224/68） | 独立桌面 E2E 实测 `pillVisualTopLeftDelta = {dxPx: 0, dyPx: 0}`，`pillTopLeftAligned=true`；新增 Go 单测 `TestPillCardInsetAlignedAndConstantsSync` 锁定两端常量与 inset 一致 |

**验证与部署**：`cd lite && go test -count=1 ./...` 通过、`npm test` 118/118 通过、独立桌面 `npm run qa:lite` 全部通过（含新增 `gripNativeResizeOk`、`pillTopLeftAligned`）；`npm run lite` 出包并同步刷新 `dist/FloLight-Lite-1.0.0-win32-x64.zip`。备份配置到 `backups/pre-grip-fix-20261231-190347` 后替换桌面实例，新实例 PID 58280 运行正常。

### 10.11 团队协作主力化补齐：独立存储、浮窗一级视图、回执通知与并发权限安全（2026-12-31）

- **用户诉求**：“还需要团队功能。”排查确认原代码虽有基础 `team.go` 与设置页表单，但存在 7 个实际阻碍：
  1. 浮窗顶部切换条没有「团队」一级入口，日常派发/查看必须进设置页；
  2. 团队存储完全绑定个人 `sync.provider`（用户当前个人同步为 `off`，独立团队共享文件夹不可用）；
  3. `backgroundLoop` 每 60 秒无条件触发团队全量同步，无视 `team.intervalMin`；
  4. 收到同事新派发、或同事完成我派出的任务时没有系统通知；
  5. WebDAV `test()` 未先 `MKCOL` 父目录，首次测试报 409；`push` 目录层级也不完整；
  6. `handleTeamSync` 无锁读取本地派发列表，且 pull 网络往返期间用旧本地快照 `replaceDispatches` 覆盖写回，会丢掉网络期间本地新增的派发；
  7. `dispatch:update/delete/complete` 缺模块开关与发布人/负责人权限校验，设置页发布派发缺备注输入框。

**逐项落地与验收依据**：

| 改进项 | 实现要点 | 验收证据 |
|---|---|---|
| 浮窗一级「团队」视图 | `widget/index.html` 新增 `data-mode="team"` 按钮与 `#teamBadge`；`widget.js` 实现内联三步引导、快速派发框（负责人候选/截止/优先级/备注）、`toMe/byMe/all/members` 四子页签、成员卡片、完成勾选、发布人行内编辑与撤回；`data-tkey` 草稿 + 焦点/选区/滚动位置恢复，防后台广播清输入 | 独立桌面 E2E `team-check.json` 15 项子指标全 `true`，`runner.go` `teamViewOk: true` 且纳入 `allPassed` |
| 团队独立存储 | `team.provider` 支持 `inherit / folder / webdav / s3`（`team.webdav.*`、`team.s3.*`），个人 `sync.provider=off` 时独立 `folder` 可用；密码/AK/SK 存 DPAPI `secrets.json` 的 `team.webdav.password / team.s3.accessKeyId / team.s3.secretKey`，`config:set` 显式拒绝 `team.*` 下密钥叶子名 | `TestTeamIndependentFolderProviderWithoutPersonalSync`、`TestTeamConcurrentLocalDispatchSurvivesNetworkPull`（验证密码不落 `config.json`） |
| 设置页团队表单升级 | 新增存储方式下拉（Electron 隐藏独立 webdav/s3）、独立 WebDAV/S3 字段组、路径浏览按钮与按存储类型的路径提示、1 分钟间隔档、发布派发备注 `#dpNotes` | `npm test` 118/118 通过；设置页资源随 `npm run lite` 嵌入 |
| 回执与新任务通知 | `teamBaselineDone` 首次成功同步只建基线不刷屏；此后新派给我 / 我派出的被完成分别发「浮光团队 · 新任务（来自 X）」「浮光团队 · 完成回执（Y）」系统通知与 toast，单批系统通知上限 3 条 | `TestTeamTwoColleaguesExchangeReceiptAndNotifications`（基线不通知旧任务、王主任派任务通知小李、小李 `task:toggle` 完成回执通知王主任）、`TestShouldTeamSyncAndTeamNotificationsPure` |
| 按间隔轮询与 WebDAV MKCOL | `shouldTeamSync` 按 `teamLastAttemptAt` + `team.intervalMin`（1..240，默认 5）判断，失败同间隔退避；`test()` 与 `push()` 逐级 `MKCOL` 父目录 | `TestShouldTeamSyncAndTeamNotificationsPure`、`TestTeamConcurrentLocalDispatchSurvivesNetworkPull`（断言 WebDAV 请求含 `/dept`、`/dept/team` MKCOL） |
| 同步并发安全 | 配置在锁内克隆、网络请求在锁外；本地快照经 `snapshotLocalDispatches()` 加锁拷贝；pull 后与最新本地二次 `mergeByKey` 并补推远端缺失项 | `TestTeamConcurrentLocalDispatchSurvivesNetworkPull`（httptest 阻塞 GET 期间本地新增派发 B，最终本地与最后 PUT 快照均同时含 A、B） |
| 权限与模块门控 | `dispatch:update/delete` 校验 `requireModule("team")` 与 `from == myName`；`setDispatchStatus` 校验模块开启且（已设 `myName` 时）为 `assignee` 或 `from`；关模块后写接口拒绝、界面入口隐藏且数据保留 | `TestTeamTwoColleaguesExchangeReceiptAndNotifications` 权限段全通过；E2E `teamBtnHiddenOff` / `teamBtnBackOn` 为 `true` |

**最终质量门与部署**：
- `cd lite && go test -count=1 ./...` 全部通过（新增 `lite/team_v2_test.go` 4 个测试函数）。
- `npm test` **118/118** 通过。
- `npm run qa:lite`（Win32 `CreateDesktopW` 独立桌面，不 `SwitchDesktop`、零 `SendInput`/键鼠注入）全部通过：`allPassed: true`，`teamViewOk: true`（`team-check.json` 15/15 子项全 true），证据在 `.workbuddy/audit/ui-fix-r5/evidence/`。
- `npm run lite` 正式构建通过：`dist/FloLight-Lite/FloLightLite.exe`（14,016,000 字节，约 13.4 MB），同步刷新 `dist/FloLight-Lite-1.0.0-win32-x64.zip`（5,394,137 字节）。
- 替换桌面运行实例前先备份 `%APPDATA%\FloLight\config.json` 到 `backups\pre-team-v2-20261231-191648`，只停止旧实例 PID 58280 并把残留 `FloLightLite.running-61336.exe` 移入同一备份目录后启动新版。新实例 PID **54508**（映像 `dist\FloLight-Lite\FloLightLite.exe`，单进程，目录无 `.running-*` 残留），构建时间戳 **`20261231.1913`**。只读 Win32 复核：`WS_CAPTION=0`、`WS_THICKFRAME=1`、`WS_EX_TOPMOST` 与用户 `alwaysOnTop=true` 一致、`DWMSBT_NONE(1)`、`DWMWCP_DONOTROUND(1)`、扩展帧矩形与窗口矩形完全重合（非客户区外框厚度 0）、收起态 `448×136` 物理像素（200% DPI 下 `224×68` DIP）。正式 EXE 字符串扫描不含 `qa:seedincoming / qa:tempdir / qa:readteam / FloLightQADesk`，zip 内 EXE 与磁盘 SHA256 一致（`d41ac532…`）。**未改动用户的 `team.enabled=false`、`myName=""`、`sync.provider="off"`**，由用户在浮窗「团队」标签里自行填写名字和共享目录开启。
