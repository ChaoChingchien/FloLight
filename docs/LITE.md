# 浮光轻量版 · FloLight Lite（Go + Wails）

Electron 版功能全，但 Chromium 运行时决定了安装包 100 MB+、常驻内存偏高。轻量版把桌面壳换成 **Go + Wails v2 + 系统自带的 WebView2**，**界面、数据文件、同步文件与 Electron 版完全复用**，只替换外壳与后端语言：

| | Electron 完整版 | 轻量版 Lite |
|---|---|---|
| 桌面壳 | Chromium + Node.js | 系统 WebView2 + 原生 Go 后端 |
| 发行体积 | 安装包约 117 MB / 绿色版压缩包约 149 MB | **单文件 EXE，约 13 MB（压缩包约 5 MB）** |
| 空闲内存（含 WebView2 子进程） | 约 150–250 MB | 约 80–130 MB（共用系统 WebView2，不再带一整套 Chromium） |
| 界面 | `src/renderer` 原生 HTML/CSS/JS | **同一套界面**（`src/renderer`，构建时拷贝进 `lite/frontend/dist`） |
| 后端语言 | Node.js（`src/main/*.js`） | Go（`lite/*.go`），无 Python、无 CGO |
| 手机端 / 安卓 APK | 保持不变（`mobile/` + Capacitor） | 保持不变 |

产物：`dist/FloLight-Lite/FloLightLite.exe`（`npm run lite` 生成），压缩包 `dist/FloLight-Lite-1.0.0-win32-x64.zip`。

![轻量版待办](screenshots/lite-tasks.png)

| 看板 | 统计复盘 |
|---|---|
| ![看板](screenshots/lite-board.png) | ![统计](screenshots/lite-insights.png) |

## 工作原理

- **一套界面**：`scripts/build-lite.js` 把 `src/renderer/widget`、`settings` 拷到 `lite/frontend/dist`（Wails `//go:embed` 打进 exe）。Electron 版通过 preload 注入 `window.floatdo`；轻量版由同目录的 `bridge.js` 提供**同样的 `window.floatdo` API**（Electron 下 preload 已存在时 bridge 自动跳过）。
- **单一 IPC 入口**：`bridge.js` 把每次调用打包成 `Backend.Call(channel, argsJSON)`；Go 侧 `lite/app.go` 的 `dispatch()` 按 Electron 版相同的 channel 名分发（`task:add`、`sync:now`、`ai:chat`…）。状态更新通过 Wails 事件 `state` / `toast` 推送。
- **同一份数据**：`lite/store.go` 直接读写 Electron 版的 `config.json` / `data.json` 字段与 LWW 合并语义（`projectId`、`status`、`tags`、`checklist`、`projects`、墓碑、30 天清理…），同步快照与手机端 / Electron 版互通。默认数据目录同为 `%APPDATA%\FloLight`，也可用 `FLOATDO_DATA_DIR` 指定（便携 / QA）。密钥在轻量版里存在 `secrets.json`（见下方限制）。
- **单窗口**：Wails v2 只有一个窗口，设置页不是新开窗口，而是把同一窗口放大到 1060×760 并导航到 `/settings/index.html?tab=…`；右上角「← 返回浮光」恢复浮窗尺寸与位置。

## 已支持（与 Electron 版对齐）

- **本地待办 / 笔记 / 项目管理**：新增、编辑、完成（含撤销）、删除、自然语言日期；笔记自动保存、置顶、删除；LWW 同步。
- **全部模块开关**（设置 → 模块）：滴答清单、多端同步、AI 助手、笔记、团队协作、专注计时、习惯打卡、重复任务、四象限矩阵、**多项目、看板视图、子任务清单、标签、统计复盘、逾期顺延**，共 15 个；关掉即从状态、IPC 与界面消失，数据保留。
- **同步**：本地文件夹、群晖 WebDAV / NAS、S3 兼容存储（自实现 SigV4，支持 R2 / MinIO 等），自动同步 + 手动同步 + 连接测试；测试覆盖文件夹同步往返与远端合并。
- **滴答清单**：网页版 API 口令直接登录、OAuth（本地回环回调或手动粘贴回调地址）、拉取清单与任务、勾选回写、工作筛选（实时预览规则一致）。
- **AI 助手**：OpenAI 兼容对话、今日简报 / 本周小结、任务拆解、笔记整理、连接测试、模型列表拉取（`/models?kind=all` 区分转写模型）、Magpie 本机网关探测、录音转写（`/audio/transcriptions`）与会议纪要 / 行动项 / 负责人解析。
- **团队协作**：复用文件夹 / WebDAV / S3 的 `floatdo-team.json`，派发、回执、撤回、60 天墓碑清理。
- **其他**：专注计时、习惯打卡、重复任务自动生成、到期顺延、数据导出 / 导入（JSON 备份）、清理已完成、复制到剪贴板、选择文件夹、打开数据目录、退出；「设置 → 常规 → 悬浮窗 → 始终置顶」开关在轻量版同样生效（关闭后调用 `WindowSetAlwaysOnTop(false)`）。
- **品牌更名与兼容**：原名「浮签 FloatDo」已改为「浮光 FloLight」；数据目录默认改为 `%APPDATA%\FloLight`，首次启动若发现旧目录 `%APPDATA%\FloatDo` 且新目录不存在会自动复制（跳过 WebView2 缓存）；`FLOATDO_DATA_DIR` 环境变量、同步文件名等内部标识保留以兼容已有数据。

## 轻量版暂未支持 / 已知差异

| 项目 | 说明 |
|---|---|
| Google Drive 直连 | 未在轻量版内置，设置里选择会提示改用文件夹 / WebDAV / S3 |
| 系统托盘 | Wails v2 没有内置托盘；浮窗的「隐藏」按钮改为**最小化到任务栏**，可从任务栏点回来；`Alt+F4` / 关闭会正常退出并落盘 |
| 到期提醒 / 专注完成系统通知 | 未接入 Windows 通知（应用内提示仍在），设置里的「到期提醒」开关不生效 |
| 开机自启 / 全局快捷键 | 设置页可改，但轻量版尚未接入系统（Electron 版可用） |
| 密钥存储 | 轻量版暂存 `secrets.json`（明文，位于用户数据目录）；Electron 版使用系统 DPAPI / 钥匙串 |
| 主题「跟随系统」 | 轻量版按浅色渲染（深色 / 浅色手动切换正常） |
| 手机端 | 仍使用原 PWA + Capacitor 安卓壳，与轻量版共用同步文件 |

> 选择建议：需要 Google Drive、托盘常驻、系统通知、开机自启 / 全局快捷键或不确定时，用 Electron 完整版；只需要一个**很小、启动快、内存低**的桌面悬浮待办，并且同步走文件夹 / WebDAV / S3，用轻量版。

## 构建

```bash
# 需要 Go 1.23+（脚本会自动在 PATH、F:/tools/go/bin、C:/Program Files/Go/bin 里找 go）
npm run lite
# 等价于 node scripts/build-lite.js
```

脚本流程：同步 `src/renderer` → `lite/frontend/dist` → `go build -tags desktop,production -ldflags "-H windowsgui -s -w"` → 输出 `lite/build/FloLightLite.exe` 并复制到 `dist/FloLight-Lite/FloLightLite.exe`。首次编译需联网拉取 Wails v2 及其依赖（已写入 `lite/go.mod` / `go.sum`）。

运行：

```bash
dist/FloLight-Lite/FloLightLite.exe
# 便携 / 多配置 / QA：
FLOATDO_DATA_DIR=D:/floatdo-data dist/FloLight-Lite/FloLightLite.exe
```

## 测试

```bash
cd lite && go test ./...     # Go 后端：状态构建（防死锁）、任务/项目/子任务/标签/统计、文件夹同步合并、周期规则、嵌入资源检查
npm test                     # 前端 / Electron 主进程 117 个用例（共享渲染层）
```

## 开发注意（Wails v2 的坑，后续维护会踩到）

1. **运行时只注入主页面**：`window.go` / `window.runtime` 只会被注入到路径以 `/` 或 `/index.html` 结尾的页面；因此轻量版的入口是根 `index.html`（立即跳转到 `/widget/index.html`），`bridge.js` 里用轮询等待 `window.go.main.Backend` 就绪。不要改用不带 `/index.html` 的任意路径，否则会拿不到绑定。
2. **桥接脚本放在页面同目录**：`bridge.js` 需要与 `widget/index.html`、`settings/index.html` 同级（`scripts/build-lite.js` 会自动复制），避免不同 WebView 对 `../` 相对路径解析不一致。
3. **窗口尺寸上限**：浮窗被限制在 300–640 × 380–900 DIP；切到设置页时要先 `WindowSetMaxSize(2400,1600)` 再放大，返回时恢复，否则设置页会被压成 640 宽。
4. **Go 锁不可重入**：`Store.mu` 内的辅助函数统一用 `*Locked` 版本（`hasSecretLocked`、`resolveModulesLocked`…），不要在持锁时调用会加锁的方法，否则 `state:get` 会卡死、前端一片空白。
5. **冷启动白屏**：生产版首次启动 WebView2 需要几秒，期间窗口是白的，属正常。
6. **调试**：临时用 `go build -tags desktop,production,debug,devtools` 构建，按 `F12` 可打开 WebView2 DevTools；`lite/cmd/goshot` 是 QA 用的纯 Go 桌面截图 / 点击小工具（不随发行版发布）。
