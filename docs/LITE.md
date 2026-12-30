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
- **收起计数条修复**：`handleCollapse` 在收起前先 `WindowSetMinSize(204, 56)` 再缩窗（Wails 默认 `MinWidth=300 / MinHeight=380` 否则会把 204×56 夹回大框，出现「胶囊悬在大白框中央」的现象）；展开前恢复 `MinSize(300, 380)`。收起时不会把 204×56 覆盖到展开尺寸记忆上。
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
- **团队协作**：复用文件夹 / WebDAV / S3 的 `floatdo-team.json`，派发、回执、撤回、墓碑清理；团队快照同样带 `schemaVersion` 并保留未知字段。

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
3. **窗口尺寸上限与收起**：默认 `MinWidth=300 / MinHeight=380` 与 `MaxWidth=640 / MaxHeight=900` 是浮窗档；切到设置页前放宽到 `Min(860,620) / Max(2400,1600)`，收起成 204×56 计数条前必须先把 `MinSize` 降到 `(204,56)`，否则窗口会被最小尺寸夹住。
4. **Go 锁不可重入，网络调用绝不持锁**：`Store.mu` 内一律调用 `*Locked` 辅助函数（`hasSecretLocked`、`resolveModulesLocked`、`moduleOnLocked`…）；`p.Push` / `p.Pull` 等网络请求放到锁外执行。
5. **托盘 / 快捷键消息循环**：必须在一个 `runtime.LockOSThread()` 的 goroutine 上创建隐藏窗口并跑 `GetMessageW` 循环；`RegisterHotKey` 与托盘图标都在该窗口线程上操作，改配置时通过 `PostMessage` 通知线程内重新注册。
6. **浮窗拖动与透明边框（重要）**：
   - 展开态标题栏 `.hd` 与收起胶囊 `.pill` 用 CSS `--wails-draggable: drag`（交互按钮 `.mode-seg` / `.hd-actions` / `.pill-expand` 设为 `no-drag`）——Wails 会走 Windows 原生 `HTCAPTION` 移动循环，跟手且不经过前端 IPC，也不受 200% DPI 下「CSS 逻辑像素 vs Win32 物理像素」2 倍比例差影响。**不要只写 `-webkit-app-region: drag`**（那是 Chromium/Electron 私有属性，WebView2 里不生效）；也不要再用 `screenX` 差值喂给 `runtime.WindowSetPosition`（Wails 的 `SetPos` 接收物理像素且会把 Z 序改成 `HWND_TOP`）。
   - 原生拖动不触发前端 `dragEnd`，由 `positionWatchLoop`（400ms 轮询 + 稳定两拍判定）把新坐标写入 `config.json`。
   - 纯透明窗口三件套：`WebviewIsTransparent: true`、`WindowIsTranslucent: true` + `BackdropType: windows.None`（`DWMSBT_NONE`，不铺 Mica 方形底色）、`DisableFramelessWindowDecorations: true`（不调用 `ExtendFrameIntoClientArea(1px)` 画 DWM 外框）；并在 `startup` 里把 `DWMWA_BORDER_COLOR` 设为 `DWMWA_COLOR_NONE`（`0xFFFFFFFE`）。否则胶囊四周会跟着一个方形边框 / 底色块。
6. **冷启动白屏与调试**：生产版首次启动 WebView2 需要几秒；临时调试可 `go build -tags desktop,production,debug,devtools` 后按 `F12` 打开 DevTools。`lite/cmd/goshot` 是 QA 用的截图 / 坐标辅助小工具，不要用它来打扰日常使用者的桌面。
