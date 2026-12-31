# 浮光轻量版 · FloLight Lite（Go + Wails，主力桌面端）

轻量版用 **Go + Wails v2 + 系统自带的 WebView2** 替代 Electron 的 Chromium + Node 外壳，是现在的**主力桌面端**：

- **体积与内存**：单文件 EXE 约 13 MB，空闲内存约 80–130 MB（内核由系统 WebView2 提供），启动快。
- **一套界面与数据**：界面仍是 `src/renderer` 下的原生 HTML/CSS/JS（零前端框架）；`config.json` / `data.json`、同步快照格式与字段语义与 Electron 版互通，数据目录相同。
- **运行零 Python**：后端、同步（WebDAV / S3 SigV4）、加密、托盘、快捷键、通知、MCP 全部是 Go 实现，无 CGO。

| | Electron 完整版 | 轻量版 Lite（主力） |
|---|---|---|
| 桌面壳 | Chromium + Node.js | 系统 WebView2 + 原生 Go 后端 |
| 发行体积 | 安装包约 117 MB / 绿色版压缩包约 149 MB | **单文件 EXE，约 13 MB（压缩包约 5 MB）** |
| 系统托盘 | 支持 | 支持（纯 Go Win32 `Shell_NotifyIconW`，右键菜单齐全） |
| 全局快捷键 | 支持 | 支持（`RegisterHotKey`，默认 `Ctrl+Alt+T`） |
| 开机自启 | 支持 | 支持（`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`） |
| 系统通知 | 支持 | 支持（`go-toast/v2`，到期提醒 + 专注完成） |
| 密钥存储 | `safeStorage`（DPAPI） | **DPAPI**（`CryptProtectData` / `CryptUnprotectData`） |
| 可选模块数 | 15 个（5 基础 + 10 扩展） | **16 个（5 基础 + 11 扩展，含可选 `mcp`）** |
| Google Drive 直连 | 支持 | 暂未内置（用文件夹 / WebDAV / S3 替代） |

产物：`dist/FloLight-Lite/FloLightLite.exe`（`npm run lite` 生成），压缩包 `dist/FloLight-Lite-1.0.0-win32-x64.zip`。

![轻量版待办](screenshots/lite-tasks.png)

| 看板 | 统计复盘 |
|---|---|
| ![看板](screenshots/lite-board.png) | ![统计](screenshots/lite-insights.png) |

## 工作原理

- **一套界面**：`scripts/build-lite.js` 把 `src/renderer/widget`、`settings` 和共享桥 `shared/bridge.js` 同步到 `lite/frontend/dist`（复制同目录 `bridge.js` 后通过 `//go:embed` 打进 exe）。Electron 版 preload 已存在时 `bridge.js` 自动跳过；轻量版则由 `bridge.js` 提供**同样的 `window.floatdo` API**。
- **单一 IPC 入口**：`bridge.js` 每次调用打包为 `Backend.Call(channel, argsJSON)`；Go 侧 `lite/app.go` 的 `dispatch()` 按 Electron 版相同的 channel 名分发，状态通过 Wails 事件 `state` / `toast` 推送。
- **同一份数据**：`lite/store.go` 直接读写 `config.json` / `data.json`（LWW + 删除墓碑），同步文件同为 `floatdo-sync.json`、团队文件同为 `floatdo-team.json`。默认目录 `%APPDATA%\FloLight`（可用环境变量 `FLOATDO_DATA_DIR` 覆盖，做便携或隔离测试）。首次启动若新目录不存在且发现旧品牌目录 `%APPDATA%\FloatDo`，会自动复制迁移（跳过 WebView2 缓存）。
- **单窗口**：Wails v2 只有一个窗口，打开设置页时把同一窗口放大到 1060×760 并加载 `/settings/index.html?tab=…`；右上角「← 返回浮光」恢复原浮窗尺寸（若之前是收起状态则恢复为计数条）。

## 已支持能力

### 1. 基础与扩展模块（16 个，按需激活）

- **基础模块（默认开）**：滴答清单、多端同步、AI 助手、笔记、团队协作。
- **扩展模块（默认全关）**：专注计时、习惯打卡、重复任务、四象限矩阵、多项目（`projects`）、看板视图（`kanban`）、子任务清单（`subtasks`）、标签（`tags`）、统计复盘（`insights`）、逾期顺延（`carry`）、**本地 MCP 服务（`mcp`）**。
- 模块关闭后：对应入口、视图、标签、后台任务和 IPC（或 MCP HTTP 端口）立即失效，数据保留。

### 2. 本地待办、具体时刻与到期提醒

- **自然语言日期 + 时刻**：底部快速添加支持「今天 15:00 写周报」「明天 09:30 开会」「周五 18:00 发报告」，也支持先点日期按钮选日期、再在输入框写「15:00 开会」；会自动识别 `HH:MM`（同时支持中文冒号 `15：00`），把时刻从标题中剥离。任务行日期标签会显示 `今天 15:00`。
- **编辑时刻**：双击或点编辑按钮，编辑器里除了日期外还有 `HH:MM` 时间输入框；改日期或时刻会自动重算 `dueAt`（RFC3339，本地时区），清空时刻会同时清掉 `dueAt`。
- **系统到期提醒**：每 20 秒扫描一次本地未完成、带 `dueAt` 的任务，在「到期前 10 分钟 ~ 到期后 2 分钟」窗口内通过 Windows 系统通知弹一次（`go-toast/v2`）。以 `id@dueAt` 去重：改期产生新 `dueAt` 会再次提醒，完成或删除后自动清理提醒记录。开关位于「设置 → 常规 → 到期提醒」（默认开）。

### 3. `Ctrl+K` 快速搜索（跨待办与笔记）

- 浮窗内按 `Ctrl+K`（或点标题栏放大镜图标）弹出搜索层；输入时自动搜索**本机未完成任务、过滤后可见的滴答清单任务、笔记标题与正文**（各最多 20 条，不区分大小写）。
- 键盘操作：`↑` / `↓` 选择，`Enter` 打开（本机任务直接进编辑器，笔记直接打开对应笔记），`Esc` 或点击外部关闭。点「×」可清空当前关键词。

### 4. Windows 常驻体验

- **系统托盘**（`lite/tray_windows.go`，纯 Win32 API）：
  - 左键单击：显示 / 隐藏浮窗；
  - 右键菜单：`显示 / 隐藏浮光`、`收起为计数条 / 展开浮光`、`立即同步`、`设置…`、`退出浮光`。
  - 点浮窗右上角「×」、`Alt+F4` 关闭窗口或标题栏隐藏按钮：**隐藏到系统托盘**而不是退出，程序继续后台同步与提醒；彻底退出请用托盘「退出浮光」、数据页「退出浮光」或 `app:quit`。完全退出前会停止 MCP 服务、移除托盘图标并落盘数据。
- **收起计数条修复**：`handleCollapse` 在收起前先 `WindowSetMinSize(224, 68)` 再缩窗（Wails 默认 `MinWidth=300 / MinHeight=380` 否则会把胶囊窗口夹回大框，出现「胶囊悬在大白框中央」的现象）；展开前恢复 `MinSize(300, 380)`。收起时不会把胶囊窗口尺寸覆盖到展开尺寸记忆上。胶囊窗口 `224×68` DIP 含与展开卡片 `.card` 相同的 `inset: 10px` 透明外距（可见胶囊本体 `204×48` DIP），因此收起/展开时**可见左上角在屏幕上 0 像素偏移**。
- **全局快捷键**：Win32 `RegisterHotKey`（`MOD_NOREPEAT`），默认 `Ctrl+Alt+T`（配置存为 `CommandOrControl+Alt+T`，解析支持 `Ctrl/Alt/Shift/Win` 修饰键、`A–Z / 0–9 / F1–F24 / Space` 等普通键）。在「设置 → 常规 → 全局快捷键」修改组合或开关后会投递消息让托盘线程重新注册；注册成功显示「已生效：…」，被占用或格式错误会提示。如果快捷键开关被关掉则不会响应。
- **始终置顶**：启动时 `main.go` 的 `AlwaysOnTop` 与 `restoreWindow()` 都读取 `config.json` 的 `alwaysOnTop`，不再硬编码 `true`；运行中切换也会实时调用 `WindowSetAlwaysOnTop`。
- **开机自启**：写当前用户注册表 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 的 `FloLight` 值（带引号的 exe 全路径），不需要管理员权限；启动时按配置自动校正注册表项。
- **系统通知**：到期提醒与专注计时完成都会走 `go-toast/v2` 推送 Windows 通知，同时应用内也有轻提示。

### 5. 安全与数据保护

- **密钥 DPAPI 加密**（`lite/secrets_dpapi_windows.go` + `store.go`）：
  - `secrets.json` 保存为 `{"format":"dpapi","v":1,"data":"<base64>"}`，明文 JSON 经过 `CryptProtectData`（当前 Windows 用户密钥，`CRYPTPROTECT_UI_FORBIDDEN`）加密，换一台机器或换一个 Windows 账号无法解开。
  - **兼容旧明文**：如果读到旧版直接存放 `{"ai.apiKey":"..."}` 格式的 `secrets.json`，会自动正常读取，并在本次保存（首次打开即触发一次迁移写入）后改写为 DPAPI 格式。
  - **MCP Token 同样走 DPAPI**：`mcp.token` 已纳入密钥项，存在加密后的 `secrets.json` 中，不再写入 `config.json`（也不允许通过 `config:set mcp.token` 明文写入）。旧版 `config.json` 里的明文 `mcp.token` 会在启动时自动迁入 `secrets.json` 并清理配置；通过 `secret:set("mcp.token", ...)` 更新也会立即重启 MCP 服务生效。
  - **解密失败不破坏原文件**：若 `secrets.json` 无法在当前 Windows 用户下解密（损坏或来自别的机器），会标记 `secretsDecryptFailed` 并启动时给出错误提示，保留原文件不被 `flush()` 覆盖；只有用户主动重新写入密钥（或强制轮换 Token）后才恢复持久化写入。
  - 状态里 `secureStorage` 会真实反映是否由 DPAPI 保护；「设置 → 数据」页的明文警告横幅在 DPAPI 可用且生效时不再显示。
- **本地每日滚动备份**：每次写入 `data.json` 前，先把当前磁盘上的旧 `data.json` 快照复制到 `backups/data-YYYY-MM-DD.json`（同一天只保留当天第一次写入前的版本），并只保留按日期最新的 **7 份**（超出自动删除最旧的）。恢复时把备份文件内容复制回数据目录的 `data.json`（建议先退出浮光再覆盖）。
- **快照 `schemaVersion` 与未知字段保留**：
  - 同步快照与团队快照都写出 `schemaVersion: 2`（同时保留 `version: 1` 兼容旧客户端）；
  - `normTask / normNote / normProject / normDispatch` 以及快照规范化都会**保留不认识的字段**（包括任务内字段和快照顶层字段）；
  - 合并时若远端 `schemaVersion` 更高会保留更高值，推送前也会把远端未知顶层字段带回快照，避免轻量版新旧版本之间互相抹除新字段。
  - 任务字段 `dueTime` / `dueAt` / `allDay` 也已加入 Electron `merge.js` 与手机端 `mobile/core.js` 的透传列表，减少多端同步丢字段。

### 6. 同步、滴答、AI、团队

- **同步**：本地文件夹、群晖 WebDAV / NAS、S3 兼容存储（自实现 SigV4），手动同步 + 编辑后防抖自动同步 + 定时同步。同步上传 `p.Push(snap)` **在释放 `store.mu` 之后**执行，网络慢时不会卡住界面读写（有专门回归测试模拟阻塞 PUT）。
- **滴答清单**：网页版 API 口令直接登录、OAuth、拉取清单与任务、勾选回写、工作筛选（实时预览）。
- **AI 助手**：OpenAI 兼容对话、简报 / 周结、任务拆解、笔记整理、模型列表拉取、Magpie 探测、录音转写与会议纪要（行动项含负责人）。
- **团队协作**：共享文件 `floatdo-team.json`（`app: "floatdo-team"`、`schemaVersion: 2`，保留未知字段、墓碑 60 天清理），支持派发、完成回执、发布人编辑/撤回、成员视图与浮窗一级「团队」标签（详见下节）。

### 7. 团队协作（独立存储 + 浮窗一级视图）

- **一级入口**：展开浮窗后顶部切换条有「团队」标签（`data-mode="team"`，角标 `#teamBadge` 显示派给我的 `open` 数）。模块 `team` 是基础模块（`modules.team` 默认 `true`），但业务开关 `team.enabled` **默认 `false`**——模块开关和团队同步开关是两回事，升级后不会擅自替用户开启团队同步。`modules.team=false` 时：隐藏设置页「团队协作」导航与浮窗「团队」按钮、若当前停在团队视图自动退回待办视图、后台团队轮询停止、团队写 IPC 返回「模块未启用」（已存数据保留）。
- **浮窗「团队」页内功能**：
  - 状态条：未开启 / 同步中 / 正常（上次同步时间）/ 同步失败原因，带「立即同步」和跳设置按钮。
  - 未开启时内联三步引导：填名字 → 选存储方式（跟随多端同步 / 共享文件夹）→ 填路径（`api.chooseFolder` 浏览）→ 一键开启并立即同步。
  - 已开启时显示快速派发框（负责人带 `datalist` 成员候选、截止日期、优先级、标题回车提交、备注），下方四个子页签：`派给我` / `我派出的` / `全部` / `成员`（成员卡片含 open/done 统计与「查看任务」「派给他」）；卡片支持勾选完成回执、发布人行内编辑与撤回。
  - 输入保护：草稿存 `ui.teamDraft / ui.teamSetup / ui.teamEditDraft`，`oninput` 不触发重绘；后台同步广播重绘前记录 `data-tkey` 焦点与 selection、scrollTop，重绘后恢复，不会把正在输入的内容冲掉。
- **独立团队存储配置项**（`team.provider` 默认 `inherit`）：
  | 配置项 | 含义 / 默认值 |
  |---|---|
  | `team.provider` | `inherit`（跟随 `sync.provider`）/ `folder` / `webdav` / `s3`（独立 WebDAV / S3 设置页在轻量版开放） |
  | `team.myName` | 我的名字（去首尾空白、最多 40 字），同事派发时的 `assignee` / `from` 与之比对 |
  | `team.path` | `folder` 且 `provider=folder`：共享目录（留空且 `inherit` 时复用 `sync.folder.dir`）；`webdav`：远程 JSON 路径（默认 `/floatdo/floatdo-team.json`）；`s3`：key 前缀（默认 `team/`） |
  | `team.intervalMin` | 团队轮询间隔（分钟），夹取 `1..240`，默认 `5`；`shouldTeamSync` 按 `teamLastAttemptAt` 判断到期，不再固定每 60 秒全量同步 |
  | `team.webdav.url` / `.username` / `.allowSelfSigned` | 独立 WebDAV 连接参数（非敏感项在 `config.json`） |
  | `team.s3.endpoint` / `.region` / `.bucket` / `.forcePathStyle` | 独立 S3 连接参数（`region` 默认 `auto`，`forcePathStyle` 默认 `true`） |
- **团队密钥只存 DPAPI**：`team.webdav.password`、`team.s3.accessKeyId`、`team.s3.secretKey` 均在 `secretKeys` 白名单，只能通过 `secret:set` 或 `team:save` 的 `secrets` 子对象写入 `secrets.json`（DPAPI 加密）。`state.go` 的 `setConfigPath` 显式拒绝 `team.*` 下叶子名为 `password / secretKey / accessKeyId / token` 的写入，防止明文进 `config.json`。状态快照只回传 `hasPassword / hasAccessKeyId / hasSecretKey` 布尔标志。
- **WebDAV 目录自动创建**：`teamProvider.test()` 与 `push()` 会先对远程路径的各级父目录发 `MKCOL`（忽略已存在错误）再 PUT，首次连接尚未建目录时不会再因 409 失败。
- **并发安全**：`makeTeamProvider()` 在锁内复制配置与密码后释放 `store.mu`，网络 `pull/push/test` 均在锁外执行；`handleTeamSync` 用加锁的 `snapshotLocalDispatches()` 取本地副本，pull 返回后先合并远端快照，再与当前最新本地状态二次合并（`mergeByKey`），本地未出现在远端的记录也会补推（`needPushFromLocalNotOnRemote`）。后台轮询只读 `teamLastAttemptAt`，失败也按同一间隔退避重试。
- **通知去重基线**：`teamBaselineDone` 标记进程内首次成功同步只建基线、不对启动前已有任务弹通知；基线之后 `teamNewNotifications(before, after, myName)` 计算两类增量：新派给我（新增 `open` 或由非 `open` 变 `open` 且 `assignee == myName`）→ `a.notify("浮光团队 · 新任务（来自 X）", title)`；我派出的由 `open` 变 `done`（`from == myName`）→ `a.notify("浮光团队 · 完成回执（Y）", title)`。单批最多发 3 条逐条系统通知，并广播 toast。手动保存团队配置会重置 `teamLastAttemptAt=0` 使下次立即同步。
- **权限门控**：
  - `dispatch:update` / `dispatch:delete`：要求模块开启，且 `from` 非空时必须等于当前 `myName`（否则报「只有发布人（X）…」）。
  - `dispatch:complete` 与 `task:toggle` 的 `team:<id>` 分支 → `setDispatchStatus`：要求模块开启；`myName` 非空时当前用户必须是 `assignee` 或 `from`，否则报「请由本人完成回执」。
- **Electron 完整版兼容**：`src/main/store.js` / `main.js` 支持 `team.provider` 为 `inherit` 或独立 `folder`（独立文件夹时无需个人同步开启），设置页隐藏独立 WebDAV/S3 选项；完整浮窗团队页与完整独立存储以 Lite 主力版为准。

## 本地 MCP 服务（可选模块 `mcp`，默认关闭）

开启路径：**设置 → 模块 → 本地 MCP 服务**。模块说明卡（仅在开启时出现）里会直接显示接口地址与 Bearer Token，可复制或「重新生成」（轮换后旧 Token 立即失效）。

- **网络与鉴权**：只监听 `127.0.0.1`（默认端口 `38471`，配置项 `mcp.port`），路径 `/mcp`，仅接受 HTTP `POST`（JSON-RPC 2.0）。所有请求必须带 `Authorization: Bearer <token>`，否则返回 `401`（`WWW-Authenticate: Bearer`）。若请求带 `Origin` 头，非本机来源（非 `localhost` / `127.0.0.1` / `[::1]`）直接返回 `403`；无 `Origin` 的本地客户端请求正常放行。服务设了 `ReadHeaderTimeout: 5s` / `WriteTimeout: 15s` 防慢连接挂住。关闭模块即关闭 HTTP Server 并释放端口。
- **支持的 MCP 方法**：`initialize`、`ping`、`notifications/*`、`tools/list`、`tools/call`（Streamable HTTP 的 JSON 响应模式；不支持 SSE 流式长连接）。
- **暴露的工具**：

| 工具名 | 参数 | 作用 |
|---|---|---|
| `list_tasks` | `include_done?`、`query?`、`limit?` | 读取待办（本机待办 + 过滤后可见的滴答任务；可带已完成过滤与关键词） |
| `add_task` | `title`（必填）、`notes?`、`due?`、`dueTime?`、`priority?`、`tags?` 等 | 新增本地待办（自动触发界面刷新与防抖同步） |
| `complete_task` | `id`（必填） | 把指定本地待办标记完成 |
| `list_notes` | 无 | 读取笔记（id / 标题 / 正文 / 置顶 / 更新时间） |
| `list_dispatches` | 无 | 查看团队派发（负责人、发布人、状态、截止日期等） |

客户端配置示例（支持 Streamable HTTP 的 MCP 客户端）：

```json
{
  "mcpServers": {
    "floatdo": {
      "url": "http://127.0.0.1:38471/mcp",
      "headers": {
        "Authorization": "Bearer 在设置模块页复制的Token"
      }
    }
  }
}
```

> 安全提示：Token 保存在 DPAPI 加密的 `secrets.json`（键 `mcp.token`）中，不在 `config.json` 里存明文。它只保护本地端口，不要把端口转发到局域网 / 公网；泄露后在模块页点「重新生成」即可。

## 轻量版暂未支持 / 已知差异

| 项目 | 说明 |
|---|---|
| Google Drive 直连 | 未在轻量版内置，选择时会提示改用文件夹 / WebDAV / S3（Google Drive 用户请暂用 Electron 完整版） |
| 主题「跟随系统」 | 轻量版按浅色渲染；手动浅色 / 深色切换正常 |
| 通知点击回跳 | 通知通过 `go-toast/v2` 系统通道发送；点击通知的精确回跳窗口行为取决于系统通知中心策略，托盘图标可随时把浮窗叫回 |
| 跨品牌同步未知字段 | `schemaVersion` + 未知字段保留在**轻量版之间**完整生效；若混用更旧版本的客户端做同步，旧端仍可能丢弃它不认识的字段 |
| 手机端 | 仍是原 PWA + Capacitor 安卓壳，与轻量版共用 `floatdo-sync.json` |

## 构建

前置：**Go 1.26+**（与 `lite/go.mod` 的 `go` 指令一致；构建脚本会在 `PATH`、`F:/tools/go/bin`、`C:/Program Files/Go/bin` 等位置找 `go.exe`，也可设环境变量 `GO`）。

```bash
npm run lite
# 等价于 node scripts/build-lite.js
```

运行：

```bash
dist/FloLight-Lite/FloLightLite.exe
# 便携 / 多配置 / QA：
FLOATDO_DATA_DIR=D:/floatdo-data dist/FloLight-Lite/FloLightLite.exe
```

脚本流程：同步 `src/renderer` 到 `lite/frontend/dist` → `go build -tags desktop,production -ldflags "-H windowsgui -s -w"` → 生成 `lite/build/FloLightLite.exe` 并复制到 `dist/FloLight-Lite/FloLightLite.exe`。首次编译需要联网拉取 Wails 等 Go 依赖（见 `lite/go.mod` / `go.sum`）。

## 测试

```bash
cd lite && go test ./...
npm test
```

`go test ./...` 覆盖：嵌入资源完整性、`buildState` 防死锁、任务 / 项目 / 子任务 / 标签 / 统计 CRUD 与状态门控、文件夹同步往返与合并、按日备份与 7 份滚动裁剪、DPAPI 加解密与旧明文迁移、`schemaVersion` 与未知字段保留（任务 / 笔记 / 快照 / 团队）、**同步网络上传期间不持有 store 锁**（模拟阻塞 PUT 同时并发 `state:get`）、`dueTime` / `dueAt` 计算与提醒窗口 / 去重 / 通知回调、搜索跨待办与笔记、**MCP 模块启停、端口释放、401 鉴权与 5 个工具调用**、`alwaysOnTop` 配置持久化、旧数据目录 `FloatDo` → `FloLight` 迁移、开机自启注册表写入 / 删除与快捷键字符串解析。

## 开发注意（Wails v2 的坑，后续维护会踩到）

1. **运行时只注入主页面**：`window.go` / `window.runtime` 只注入到以 `/` 或 `/index.html` 结尾的路径；入口是根 `index.html`（立即跳转 `/widget/index.html`），`bridge.js` 轮询等待 `window.go.main.Backend` 就绪。不要改用不带 `/index.html` 的任意路径。
2. **`bridge.js` 与页面同目录**：由 `scripts/build-lite.js` 复制，避免 `../` 路径解析差异。
3. **窗口尺寸上限与收起**：默认 `MinWidth=300 / MinHeight=380` 与 `MaxWidth=640 / MaxHeight=900` 是浮窗档；切到设置页前放宽到 `Min(860,620) / Max(2400,1600)`，收起胶囊前必须先把 `MinSize` 降到 `(224,68)`，否则窗口会被最小尺寸夹住。
4. **Go 锁不可重入，网络调用绝不持锁**：`Store.mu` 内一律调用 `*Locked` 辅助函数（`hasSecretLocked`、`resolveModulesLocked`、`moduleOnLocked`…）；`p.Push` / `p.Pull` 等网络请求放到锁外执行。
5. **托盘 / 快捷键消息循环**：必须在一个 `runtime.LockOSThread()` 的 goroutine 上创建隐藏窗口并跑 `GetMessageW` 循环；`RegisterHotKey` 与托盘图标都在该窗口线程上操作，改配置时通过 `PostMessage` 通知线程内重新注册。
   - **单实例与版本可辨识**：`main.go` 配置了 Wails `SingleInstanceLock`（`OnSecondInstanceLaunch` 调 `showWindow` 唤起已有窗口）——已运行时再次双击 EXE 只唤醒现有进程，避免两个进程写同一份 `data.json`；构建脚本通过 `-ldflags -X main.buildStamp=YYYYMMDD.HHMM` 注入构建时间戳，显示在「设置」左下角，排查「以为在跑新版实际跑旧进程」时先看它。
6. **浮窗拖动、缩放与透明边框（重要，改窗口代码前必读）**：
   - **原生拖动**：展开态标题栏 `.hd` 与收起胶囊 `.pill` 用 CSS `--wails-draggable: drag`（交互区 `.mode-seg`、`.hd-actions`、`.resize-grip`、`.pill-expand` 设为 `no-drag`）——Wails 运行时在 `mousedown` + 首次 `mousemove` 时发 `"drag"`，Go 侧 `ReleaseCapture()` + `PostMessage(WM_NCLBUTTONDOWN, HTCAPTION)` 走 Windows 原生移动循环。**不要只写 `-webkit-app-region: drag`**（Electron 私有属性，WebView2 不识别），也不要用 `screenX` 差值逐帧调 `WindowSetPosition`（Wails `SetPos` 会加 `workRect.Left/Top` 偏移且把 `hWndInsertAfter` 设为 `HWND_TOP`）。原生拖动后由 `windowStateWatchLoop` + `geomTracker`（400ms 轮询、位置稳定两拍后与最新配置比对）持久化。
   - **胶囊点击与拖动防冲突**：`--wails-draggable` 交给原生循环后，胶囊点击展开必须校验拖动距离（`maxDist <= 8`）且未收到 `blur` / `pointercancel`，否则拖拽结束后的合成 `click` 会误展开。
   - **Wails `enableResize` 与 `resizeEdge` 陷阱**：Wails 前端 6px 边缘缩放由 `window.wails.flags.enableResize` 控制，胶囊态必须设为 `false`，并且**同时把 `window.wails.flags.resizeEdge` 置为 `undefined`（`shouldDrag=false`）**——否则残留的 `resizeEdge` 会让下一次胶囊 `mousedown` 被 Wails 当成 `"resize:w-resize"` 而不是 `"drag"`。展开态右下角手柄在轻量版**直接同步调用 `window.WailsInvoke('resize:se-resize')`**（与 Wails 内置 6px 边缘缩放完全同一消息通道），按下前先清 `resizeEdge = undefined` 与 `shouldDrag = false` 并 `stopPropagation()`，防止 window 级监听器拿残留方向误缩放；**不要走异步 `Backend.Call` 包装的 `widget:resizeNative`**（后台 goroutine 里 `ReleaseCapture` 不在窗口属主线程且延迟到达导致鼠标捕获丢失，实测缩放无效）。手柄尺寸与位置须在 `.card` 的 20px 圆角弧内（当前 `right/bottom: 8px`、`24×24`），否则被 `.card` 的 `overflow:hidden` 圆角裁掉外下角点击区。也不要逐帧 `widget:resizeTo`。
   - **绝不用 Wails `WindowSetPosition` / 单独依赖 `WindowSetMinSize` 落尺寸**：Wails `winc` 的 `SetPos` 会额外加 `workRect.Left/Top`；`SetMinSize`/`SetMaxSize` 内部有一次**未按 DPI 缩放的 `MoveWindow`**（200% 下把 DIP 值当物理像素直接改小窗口）；而 **Win32 `SetWindowPos` 本身也会查询 `WM_GETMINMAXINFO` 并按 `PtMinTrackSize` 夹取尺寸**。正确顺序（见 `lite/app.go` `applyExpandedWindow` / `applyPillWindow` 与 `lite/geometry_windows.go`）：先用 `runtime.WindowSetMinSize` / `WindowSetMaxSize` 更新 `fm.minWidth` 等字段（胶囊态 min=`224×68`，展开态 min=`300×380`），随后**立刻用纯 Win32 `SetWindowPos`（物理像素、`SWP_NOZORDER` 不抢焦点不改 Z 序）写入精确尺寸与左上角**。设置页居中也要先把 DIP 尺寸按 `GetDpiForWindow/96` 换算成物理像素再对 `rcWork` 居中。
   - **坐标与尺寸约定**：`config.json` 的 `window.width/height` 存**展开态 DIP** 尺寸，`window.x/y` 存**展开态左上角物理屏幕像素**；胶囊收起位置与设置页居中尺寸都不写入该配置（设置页 `inSettings` / `settingsOpen` 期间监听器不保存）。`MonitorFromPoint` 在 Win64 ABI 下第一个参数是 `POINT` **按值打包**进一个 64 位寄存器（低 32 位 X、高 32 位 Y，用 `packPointParam`），传 `unsafe.Pointer` 会被当成坐标导致恒返回 0。
   - **纯透明无边框 + 类背景刷**：`WebviewIsTransparent: true`、`WindowIsTranslucent: true` + `BackdropType: windows.None`（`DWMSBT_NONE`）、`DisableFramelessWindowDecorations: true`；并在 `applyTransparentWindowFrame()` 里用 `SetWindowLongPtrW(GWL_STYLE)` **剥掉 `WS_CAPTION`**（保留 `WS_THICKFRAME` 供缩放循环）——实测 Windows 11 即使 `WM_NCCALCSIZE` 返回 0，`WS_OVERLAPPEDWINDOW` 仍可能残留 1px 外框线；同时把 `DwmExtendFrameIntoClientArea` 的 `MARGINS` **显式设为 `{0,0,0,0}`**（**严禁设 `{-1,-1,-1,-1}`**：实测 Win11 下 `-1` 会在 WebView2 alpha=0 像素下垫一层纯白玻璃底，圆角外出现白方块；设 `{0,0,0,0}` 才透出真实桌面像素）；启动与每次 `OnDomReady` 调 `applyTransparentWindowFrame()`（设 `DWMWA_BORDER_COLOR = DWMWA_COLOR_NONE`、`DWMSBT_NONE`、把类背景刷改为 `NULL_BRUSH` 防止擦背景时刷出方框、`DWMWA_WINDOW_CORNER_PREFERENCE = DONOTROUND` 避免 DWM 二次切圆角）。`WindowClassName` 固定为 `FloLightWidgetWindow`，查找句柄按类名+PID 匹配（不会误选文件对话框或托盘消息窗口）。**严禁在运行期循环或定时任务里用 `EnumWindows + syscall.NewCallback`**：Go 的 Windows 回调 trampoline 只分配不释放（进程上限约 2000 个），每 400ms 一次查找约 13 分钟就会触发 `fatal error: too many callback functions` 整进程崩溃；`findMainWindowHWND()` 必须用「原子缓存校验 + `FindWindowW` + `GetWindow` 遍历兜底」的零回调实现。
   - **Wails `OnDomReady` 注意**：它在独立 goroutine 执行且可能随重定向多次触发；Wails `navigationCompleted` 在其返回后还会执行 `enableResize = true`，所以 `onDomReady` 里做了 250ms 延迟复校。
7. **冷启动白屏与调试**：生产版首次启动 WebView2 需要几秒；临时调试可 `go build -tags desktop,production,debug,devtools` 后按 `F12` 打开 DevTools。**不要在用户桌面上用脚本模拟键鼠测试 UI**（抢鼠标、抢焦点）。标准 UI 验收用 `npm run qa:lite`（见下节）。


## 独立桌面 UI 自动化验收（`npm run qa:lite`）

不改用户正在运行的进程、不切桌面、不注入 OS 键鼠输入，即可完整验证浮窗几何与拖动规则：

- `npm run qa:lite` 会先同步前端资源，再用 `-tags liteqa` 编译专用测试二进制（测试钩子只在 `lite/qa_liteqa.go` 与 `lite/qa_hook.go` 下通过构建标签隔离，正式 `npm run lite` 产物**不包含**任何 QA 代码）和一个纯 Win32 独立桌面运行器（`scripts/qa-lite/runner.go`）。
- 运行器用 Win32 `CreateDesktopW` 新建独立 Windows 桌面并通过 `STARTUPINFO.Desktop` 在其上启动测试进程；**从不调用 `SwitchDesktop`**，也不调用 `SendInput` / `keybd_event` / `mouse_event`。
- 页面内的验证脚本（`scripts/qa-lite/ui-e2e.js`）只派发 DOM 合成事件并调用真实的 `window.floatdo` / Wails 桥，覆盖：
  1. `.hd` / `.pill` 与按钮的 `--wails-draggable` 计算值、Wails 运行时 `"drag"` 管线触发（按钮不触发）；
  2. 10 次真实收起/展开按钮与胶囊主体点击循环（200% DPI 下窗口物理尺寸精确为 `448×136` 与展开 `728×1200`，零漂移），且胶囊与卡片可见左上角屏幕坐标偏移为 `0`；
  3. `resizeEdge` 残留清理、胶囊拖拽后合成 `click` 不误展开；右下角手柄 9 点命中测试与 `WailsInvoke('resize:se-resize')` 通道断言（即使预置残留 `s-resize` 也不会误触发）；
  4. 非 IPC 窗口移动/缩放后 `config.json` 持久化，设置页居中（中心误差 0）与返回后位置尺寸精确恢复；
  5. 胶囊非客户区外框厚度为 0、`DWMSBT_NONE` 生效；以及**冷启动即为收起态且 `alwaysOnTop=false`** 时窗口精确落在 `224×68` DIP 且无 `WS_EX_TOPMOST`；
  6. **团队协作浮窗全流程**（`teamViewOk` 汇总，明细写入 `team-check.json`，共享目录用 `qa:tempdir` 建在临时目录，绝不碰用户数据）：浮窗内联三步引导保存并开启 → 出现快速派发框 → 派发任务（含备注）→ 共享目录 `floatdo-team.json` 写入 → 切到「我派出的」可见 → 通过测试钩子 `qa:seedincoming` 模拟同事派入 → 同步后「派给我」出现且角标正确 → 勾选完成回执同步回共享文件 → 关闭 `modules.team` 后浮窗「团队」按钮消失且接口拒绝、重新开启后恢复。注意 `qa:tempdir / qa:readteam / qa:seedincoming` 仅在 `-tags liteqa` 下编译，正式包不含。
- 默认证据输出目录 `.workbuddy/audit/ui-fix-r5/evidence`，也可运行 `node scripts/qa-lite.js <输出目录>` 自定义目录。`runner.go` 的 `allPassed` 会把 `teamViewOk` 与 `gripNativeResizeOk`、`pillTopLeftAligned` 等全部验收键一起纳入与运算。
