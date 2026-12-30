# 浮光 FloLight · 结构化任务书与验收记录

| 项目 | 内容 |
|---|---|
| 任务编号 | `floatdo-1.0` ／ 本次审计运行 `audit-2026-12-31` |
| 任务书版本 | v1.0（2026-12-31） |
| 仓库 | https://github.com/ChaoChingchien/floatdo （`main` 分支） |
| 验收方式 | 34 个节点检查点 + 1 个最终验收，共 **35 个检查点**，按 `N1 → N11 → 最终验收` 顺序逐项检查 |
| 最终状态 | **主链 35/35 通过**；按质量门记为 `completed_with_omissions`（唯一可选省略：未在真机 / 模拟器上启动 APK，见 §8） |
| 机器可读档案 | `.workbuddy/audit/`：`task-contract.json`、`task-graph.json`、`checkpoint-chain.json`、`evidence-ledger.json`、`verification-report.json`、`review-queue.json`、`run-manifest.json`、`final_report.md` |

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
| D8 | GitHub 仓库 | https://github.com/ChaoChingchien/floatdo （`main`） | P0 | ✅ 已推送 |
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
| **CP-DL3** GitHub 发布：远端指向仓库、main 含全部提交、HEAD == origin/main、工作区干净 | ✅ passed | 无。 | `git remote -v` → `https://github.com/ChaoChingchien/floatdo.git`；提交链 `3ef26e7 → 8d6e355 → 0c76f07 → c71cb1a → 634ed0e → 41b7ad7 → <本次修复+任务书提交>`；`HEAD == origin/main`，`git status --short` 为空（`evidence/git.txt`） |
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
| 候选功能 | 子任务、搜索、日历、看板等均未实现（docs/FEATURES.md 列候选） | 明确排除（按需激活原则） |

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
cd floatdo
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
