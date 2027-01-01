# 浮光 FloLight

> 常驻桌面的悬浮**工作台**：待办、笔记、AI 助手三合一。把**滴答清单**里属于工作的待办直接浮在桌面上，顺手勾掉；随手记笔记；把会议录音转成纪要、拆成待办并标好负责人；本地内容还能通过**同步文件夹 / 群晖 WebDAV / S3 / Google Drive** 在两台电脑与手机 / 平板之间同步。

打开滴答清单、等它加载、再点进清单……工作里真正要紧的待办往往就差这一下，于是就想干脆把它贴在桌面上。
浮光是一个 Windows 桌面悬浮小窗，无边框、始终置顶、不占任务栏，收起后只剩一条 204×56 的计数条；提供两种桌面壳：**Go + Wails 轻量版（主力）**（单文件 EXE 约 13 MB，托盘 / 通知 / 快捷键 / 自启 / DPAPI / MCP 齐全，见 [docs/LITE.md](docs/LITE.md)）与 **Electron 完整版**（多 Google Drive 直连与跟随系统主题）。手机 / 平板端是同一套数据模型的 PWA + Capacitor 安卓壳，**安卓 APK 已可用一条命令构建**（`npm run android`，见 [docs/ANDROID.md](docs/ANDROID.md)）。

> **关于名称**：本项目原名「浮签 FloatDo」，现已更名为**浮光 FloLight**（浮光跃金，取"浮在桌面上的一点时光"之意）。为不破坏已有数据与同步文件，内部标识保留不变：环境变量 `FLOATDO_DATA_DIR`、同步文件 `floatdo-sync.json` / `floatdo-team.json`、前端桥 `window.floatdo`、桌面 appId `cn.floatdo.desktop`、安卓包名 `cn.floatdo.mobile`；首次启动会把旧数据目录 `%APPDATA%\FloatDo` 自动复制到 `%APPDATA%\FloLight`。

![浮光 FloLight 浮窗](docs/screenshots/flolight-tasks.png)

| 收起成计数条 | 工作筛选（实时预览） |
|---|---|
| ![计数条](docs/screenshots/pill-light.png) | ![工作筛选](docs/screenshots/settings-filter.png) |

---

## 功能一览

- **悬浮窗常驻桌面**：无边框透明圆角卡片，始终置顶、不占任务栏、托盘常驻；可拖动、可拖右下角缩放，位置尺寸自动记住；点「−」收成计数条（显示待办数，超期时圆点变红），再点一下展开。顶部一键切换 **待办 / 笔记 / AI** 三个视图。
- **滴答清单集成（双向）**：通过滴答清单 / TickTick 开放 API 的 OAuth2 授权后，拉取你的清单和未完成任务显示在浮窗里；在浮窗里勾选完成会**回写**到滴答。支持国内版（滴答清单）与国际版（TickTick）。
- **工作筛选**：按「清单」「关键词」「标签」「是否有日期」四种规则过滤掉生活类任务，只留工作；规则改完立即生效，设置页带实时预览；浮窗底部会显示「已隐藏 N 项」。
- **本地待办**：输入即记，支持「今天 / 明天 / 后天 / 周X / 下周X」自然语言日期前缀、优先级（重要）、截止日期、**负责人（@张三）**、双击编辑、完成后可撤销；今天完成的进度条。
- **笔记**：待办视图旁一键切到「笔记」。快速记录、自动保存（600ms 防抖）、置顶、删除；随待办一起参与多端同步。
- **AI 工作台（自带 API Key）**：接入任意 OpenAI 兼容服务（OpenAI、DeepSeek、通义千问、Kimi、智谱、Groq、本地 Ollama…），请求从本机直发你填写的接口。
  - **今日简报 / 本周小结**：结合当前未完成待办、今天已完成和最近笔记生成优先级建议、逾期风险与时间安排；
  - **任务拆解**：把最紧急（或指定）的任务拆成 3~6 个可执行步骤，勾选后一键加入待办；
  - **笔记整理**：在笔记编辑器点「AI 整理」，把随手记的内容整理成带摘要和待办要点的 Markdown 并另存为新笔记；
  - **自由提问**：直接问「今天先做什么」，回复可复制或一键存为笔记。
- **录音 → 转写 → 纪要 → 任务布置**：在「AI → 录音纪要」里选一段会议 / 通话录音（mp3 / m4a / wav / ogg / webm / mp4，≤ 24 MB），或直接粘贴会议文字。浮光调用 OpenAI 兼容的 `/audio/transcriptions` 转写（whisper-1 / gpt-4o-mini-transcribe / Groq whisper 等），再由大模型整理出**摘要、决定、行动项**；每条行动项带**负责人**与截止日期，勾选后一键加入待办（自动带上 @负责人，随同步带到其它设备），也可以「复制派发清单」直接发给同事。
- **多端同步（四种方式任选）**：同步文件夹、群晖 WebDAV / NAS、S3 兼容存储（R2 / AWS / MinIO）、Google Drive 直连；本地待办与笔记都是 last-write-wins 合并（按 `updatedAt`，带删除墓碑），多台电脑改同一条不会互相覆盖。
- **手机 / 平板（安卓）**：`mobile/` 是纯前端手机端应用（待办 + 笔记 + WebDAV / S3 同步）；可用 Capacitor 8 打成安卓 APK（`npm run android` → `dist/FloLight-android-debug.apk`，壳内走原生网络请求免跨域，支持返回键、自适应图标与启动图），也可当 PWA 装到主屏幕。详见 [docs/ANDROID.md](docs/ANDROID.md)。
- **主力轻量版桌面（Go + Wails，约 13 MB）**：`lite/` 用 Go + 系统 WebView2 替换 Electron 外壳，**复用同一套界面与 `data.json` / 同步文件**，单文件 `dist/FloLight-Lite/FloLightLite.exe` 约 13 MB（`npm run lite` 构建，需 Go 1.26+）。支持系统托盘（右键显示/隐藏、收起/展开、同步、设置、退出；点 × 隐藏到托盘）、`Ctrl+Alt+T` 全局快捷键、开机自启、DPAPI 密钥加密、到期 / 专注系统通知、本地时刻（如 `今天 15:00`）、`Ctrl+K` 搜索、DPAPI 之外的每日 7 份滚动备份、`schemaVersion` 快照兼容与 16 个可选模块（含本地 `mcp` 服务）。仅未内置 Google Drive 直连与「跟随系统」主题。详见 [docs/LITE.md](docs/LITE.md)。
- **团队协作（同事接入 · 互相派发）**：不用服务器——同事们把同一个团队文件 `floatdo-team.json` 放到共享位置（群晖共享文件夹 / 共享 WebDAV 路径 / 共享 S3 前缀，复用「多端同步」的连接方式）。你「发布派发」给同事的任务会出现在对方浮窗的待办里（带「来自你」标记），对方勾选完成，回执自动同步回来；同事派给你的也会出现在你的浮窗里。会议纪要里的行动项可以一键「派发到团队」。同步合并同样是 LWW + 墓碑。
- **到期提醒与快速搜索**：滴答与轻量版本地带具体时刻的待办，到点前 10 分钟弹一次系统通知（被筛选隐藏的任务不提醒，可在设置里关闭）；浮窗按 `Ctrl+K`（或点放大镜图标）可跨待办与笔记快速检索，方向键选择、`Enter` 直接打开。
- **外观与效率**：浅色「暖纸」/ 深色「夜墨」/ 跟随系统三种主题、不透明度 45%–100%、**始终置顶开关**（「设置 → 常规 → 悬浮窗 → 始终置顶」，关掉后浮窗可被其它窗口盖住，Electron 版与轻量版都生效）、全局快捷键（默认 `Ctrl+Alt+T` 显示/隐藏）、开机自启、数据导出 / 导入。
- **数据在你手里**：全部数据保存在本机；密钥用系统级加密存储（Windows DPAPI / macOS 钥匙串）；无遥测、不经过任何第三方服务器（除你自己配置的同步目标、AI 服务和滴答官方 API）。

---

## 截图

| 浅色 · 暖纸 | 笔记 |
|---|---|
| ![浅色浮窗](docs/screenshots/widget-light.png) | ![笔记](docs/screenshots/notes-light.png) |

| 笔记编辑（自动保存 + AI 整理） | AI 工作台（简报 / 拆解 / 录音纪要） |
|---|---|
| ![笔记编辑](docs/screenshots/note-editor.png) | ![AI 工作台](docs/screenshots/ai-workbench.png) |

| 设置 · 常规 | 设置 · AI 助手 |
|---|---|
| ![设置-常规](docs/screenshots/settings-general.png) | ![设置-AI助手](docs/screenshots/settings-ai.png) |

| 设置 · 滴答清单 | 设置 · 多端同步 |
|---|---|
| ![设置-滴答清单](docs/screenshots/settings-dida.png) | ![设置-同步](docs/screenshots/settings-sync.png) |

| 设置 · 团队协作 | 工作筛选（实时预览） |
|---|---|
| ![设置-团队协作](docs/screenshots/settings-team.png) | ![工作筛选](docs/screenshots/settings-filter.png) |

---

## 快速开始

环境要求：Windows 10 / 11，[Node.js](https://nodejs.org/) 18 及以上（开发时用的是 Node 22）。

```bash
git clone https://github.com/ChaoChingchien/FloLight.git
cd FloLight
npm install
npm start
```

> 国内网络下载 Electron 较慢时，可以先设置镜像再安装：
> `set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`（PowerShell：`$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"`）

首次启动后浮窗会出现在桌面右上角，托盘里也有图标。右键托盘图标可以：显示/隐藏、收起/展开、立即同步、刷新滴答清单、打开设置、勾选开机自启、退出。

### 打包发行版（Windows EXE 与安卓 APK）

当前机器上已经构建好以下成品（都在 `dist/`，不提交到 Git，可随时用命令重新生成）：

| 成品 | 路径 | 说明 |
|---|---|---|
| **Windows 安装包（EXE）** | `dist/desktop/FloLight-Setup-1.0.0.exe`（约 117 MB） | 双击安装：桌面「浮光」快捷方式 + 开始菜单 + 卸载程序；可自选安装目录（默认装在当前用户，不需要管理员权限） |
| **Windows 绿色版（EXE）** | `dist/FloLight-win32-x64/FloLight.exe` ／ 压缩包 `dist/FloLight-1.0.0-win32-x64.zip`（约 149 MB） | 解压即用、免安装：进入目录双击 `FloLight.exe` |
| **安卓正式版 APK** | `dist/FloLight-android-release.apk`（约 3.1 MB） | release 构建 + 本机 keystore 签名（v2/v3），推荐装到手机 |
| **安卓调试版 APK** | `dist/FloLight-android-debug.apk`（约 4.3 MB） | debug 签名，排查问题用 |
| **桌面轻量版 EXE** | `dist/FloLight-Lite/FloLightLite.exe`（约 13 MB）／ 压缩包 `dist/FloLight-Lite-1.0.0-win32-x64.zip`（约 5 MB） | Go + Wails + 系统 WebView2，单文件免安装；`npm run lite` 重新构建 |

重新生成：

```bash
# Windows 绿色版（首次用 --zip 时：本地已有 Electron 运行时则直接复用；国内下载慢可设 ELECTRON_MIRROR 镜像）
npm run package -- --zip          # → dist/FloLight-win32-x64/FloLight.exe + dist/FloLight-1.0.0-win32-x64.zip

# Windows 安装包（NSIS；首次会下载 NSIS 工具，国内可设 ELECTRON_BUILDER_BINARIES_MIRROR）
set ELECTRON_BUILDER_BINARIES_MIRROR=https://registry.npmmirror.com/-/binary/electron-builder-binaries/
npm run package:installer         # → dist/desktop/FloLight-Setup-1.0.0.exe

# 桌面轻量版（需要 Go 1.26+）
npm run lite

# 安卓 APK
npm run android                   # → dist/FloLight-android-debug.apk（调试版）
npm run android:release           # → dist/FloLight-android-release.apk（正式版，自动 zipalign + 签名）
```

> 说明：Windows EXE 没有购买代码签名证书，首次运行 SmartScreen 可能提示「未知发布者」→ 点「更多信息 → 仍要运行」即可。安卓正式版使用本机 keystore（`.workbuddy/keystore/floatdo-release.jks`，不入库，**请备份**），换 key 后需要先卸载旧版才能安装。

其它命令：

| 命令 | 作用 |
|---|---|
| `npm test` | 运行 118 个单元测试 / 端到端测试（无需 Electron 图形环境） |
| `npm run icons` | 用纯 Python 标准库重新生成 `assets/` 下的图标（需要 Python 3） |
| `npm run android:icons` | 重新生成安卓图标与启动图（修改图标后执行，再重打 APK） |
| `npm run lite` | 构建 Go + Wails 轻量版 → `dist/FloLight-Lite/FloLightLite.exe`（约 13 MB；需要 Go 1.26+，见 docs/LITE.md） |
| `npm run qa:lite` | 在**独立 Windows 桌面**运行轻量版 UI 端到端验收（拖动规则、10 次收放、设置往返、透明无边框、冷启动置顶/收起；不切用户桌面、不动鼠标键盘） |

---

## 配置指南

### 一、连接滴答清单（API 口令直接登录，约 1 分钟）

浮光通过滴答清单官方**开放 API** 读取任务。有两种接入方式——**推荐方式一，不用注册开发者应用**。

#### 方式一：用滴答清单网页版生成的「API 口令」直接登录（推荐）

1. 在浮光「设置 → 滴答清单」点「打开滴答清单网页版」（或自行打开 <https://dida365.com> / <https://ticktick.com>）并登录。
2. 点右上角头像 → **设置** → **账户与安全**，找到 **API 口令**（国际版叫 API Token），创建并复制。
3. 回到浮光设置页，把口令粘贴到「API 口令」输入框，点「用口令直接登录」——浮光会立即验证并拉取你的清单和未完成任务。
4. 口令只保存在这台电脑上（系统加密存储）；在网页版重新生成或撤销后旧口令失效，回来换一个即可。不再使用时点「断开连接」。

#### 方式二：开放平台应用授权（OAuth，可选，约 3 分钟）

如果你已经注册过滴答开发者应用，或想走 OAuth 授权：需要自己创建一个免费应用拿到 `Client ID` / `Client Secret`（它们只保存在你自己的电脑上）。

1. 打开开发者站点并登录：
   - 国内版（滴答清单）：<https://developer.dida365.com>
   - 国际版（TickTick）：<https://developer.ticktick.com>
2. 进入「管理应用 / Manage Apps」→「创建应用 / New App」。
3. 应用名称随意（例如 `浮光`），**回调地址（Redirect URI）** 填：
   ```
   http://127.0.0.1:53682/callback
   ```
   （必须与本机设置页里显示的回调地址完全一致；端口被占用时可以在设置里改成别的回环端口，两边同步修改即可。）
4. 创建后复制 **Client ID** 和 **Client Secret**。
5. 打开浮光「设置 → 滴答清单」：
   - 选择账号版本（国内版 / 国际版）；
   - 粘贴 Client ID、Client Secret，点「保存」；
   - 点「保存并授权」，浏览器会打开滴答的授权页，登录并点「同意」后会自动跳回本机回调并完成连接（最多等待 5 分钟）。
6. 如果浏览器没有自动跳回，或回调页打不开：授权页地址栏里会带着 `code=...`，把**整条地址**复制下来，粘贴到设置页底部的「手动粘贴回调地址 / code」里提交即可。
7. 连接成功后点「立即刷新」，浮窗里就会出现你的任务。之后浮光每 10 分钟自动刷新一次（可调），也可以在浮窗右上角点刷新按钮。

**说明与限制**

- 授权范围是 `tasks:read tasks:write`；令牌有效期约 180 天，到期前会自动续期，失效时设置页会提示「重新授权」。
- 滴答开放 API 限流约 100 次 / 分钟，浮光刷新时每个清单发一次请求，清单特别多时请把自动刷新间隔调大一些。
- 已关闭的清单、备注（NOTE）类清单、已完成任务不会显示（当天在浮窗里勾掉的任务会留在「今日已完成」里，可看到但不可撤销——因为滴答 API 没有取消完成的接口）。
- 滴答任务是**只读镜像 + 完成回写**：可以在浮窗里勾选完成，但不能在浮窗里改标题、改日期或删除（滴答开放 API 目前不支持这些操作）；这类修改请到滴答里做，刷新后同步过来。

### 二、工作筛选：只显示工作

「设置 → 工作筛选」里组合四种规则，**只作用于从滴答清单拉取的任务**，在浮窗里直接添加的本地待办永远显示：

| 规则 | 说明 |
|---|---|
| 按清单 | 「只显示所选清单」或「隐藏所选清单」二选一，点清单标签切换 |
| 排除关键词 | 标题或备注里包含任一关键词就隐藏（例如 `健身`、`买菜`） |
| 只显示含关键词 | 设置后只保留包含这些词的任务 |
| 排除 / 包含标签 | 按滴答任务的标签（`#标签`）过滤 |
| 隐藏没有日期的任务 | 一键隐藏所有没有截止日期的任务 |

设置页右侧（下方）会实时预览每条任务是「显示」还是「隐藏 · 原因」，浮窗底部的「已隐藏 N 项 · 查看筛选」点一下可直接跳到这个页面。

### 三、多端同步

在「设置 → 多端同步」选择一种方式，填好后点「保存并测试」，再点「立即同步」。之后每次本地待办有改动，3.5 秒后会自动合并上传一次，并按「自动同步间隔」定时拉取。

#### 1. 同步文件夹（最省事，推荐）

适用于这台电脑已经装了 Google Drive 桌面版、OneDrive、坚果云、群晖 Drive Client 等任意同步盘的场景：

- 填一个本地文件夹路径，例如 `D:\Google Drive\我的云端硬盘\FloLight` 或 `C:\Users\你\OneDrive\FloLight`；
- 浮光会在里面维护一个 `floatdo-sync.json`，由同步盘负责把它带到其它电脑；另一台电脑选同一个同步文件夹即可。

#### 2. 群晖 WebDAV / NAS

1. 在群晖 DSM 的「套件中心」安装并打开 **WebDAV Server**，启用 HTTPS（默认 5006）或 HTTP（默认 5005）；
2. 在浮光里填：
   - 地址：`https://nas.example.com:5006`（或内网 `http://192.168.1.10:5005`）
   - 用户名 / 密码：群晖 DSM 账号密码（建议在 DSM 里给浮光单独建一个账号，只授权它访问某个共享文件夹）
   - 远程文件路径：`/home/floatdo/floatdo-sync.json`（映射到 homes 目录）或 `/你的共享文件夹/floatdo/floatdo-sync.json`
   - 自签名证书的 NAS 打开「允许自签名证书」
3. 其它支持 WebDAV 的 NAS / 坚果云 / Nextcloud 同理。

#### 3. S3 兼容存储

适用于 AWS S3、Cloudflare R2、MinIO、阿里云 OSS 等提供 S3 协议的服务：

| 字段 | 示例 |
|---|---|
| Endpoint | 留空用 AWS S3；R2 形如 `https://<账号ID>.r2.cloudflarestorage.com`；MinIO 形如 `http://192.168.1.10:9000` |
| Region | R2 填 `auto`；AWS 填 `ap-northeast-1` 等 |
| Bucket / 前缀 | 存储桶名称 / `floatdo/` |
| Access Key ID / Secret | 对应服务商的控制台里创建 |
| Path-style 访问 | MinIO 一般需要打开；AWS S3、R2 用默认的关闭 |

建议单独建一个桶或前缀，并只授予该前缀的读写权限。

#### 4. Google Drive 直连

- **更省事的做法**：装了 Google Drive 桌面版的话，直接用上面的「同步文件夹」，把文件夹选到 Google Drive 目录里，不需要做下面的配置。
- **直连**：在 [Google Cloud Console](https://console.cloud.google.com/) 新建项目 → 启用 **Google Drive API** → 配置 OAuth 同意屏幕（External，测试模式下把自己加为测试用户）→ 创建「桌面应用」类型的 OAuth 客户端 → 在浮光里填 Client ID、Client Secret，回调地址保持 `http://127.0.0.1:53683/callback`（需与 Google 控制台里登记的一致）→ 点「保存并授权」。
- 浮光只申请 `drive.file` 权限：只能看到并修改**它自己创建**的 `floatdo-sync.json`，看不到你云盘里的其它文件。

### 四、到期提醒

- 对象：带具体时刻（`14:00` 这类）的未完成任务，目前来自滴答里设置了时间的任务；
- 时机：到点前 10 分钟提醒一次；如果电脑刚好在睡觉，到点后 2 分钟内醒来也会补一次「已到时间」；
- 不打扰：被工作筛选隐藏的任务、已完成 / 已删除的任务、改期后会按新时间重新计；
- 关闭：设置 → 常规 → 到期提醒；系统层面（专注助手 / 勿扰）可能会拦截通知。

### 五、笔记

- 顶部切到「笔记」：底部输入框回车即建一条笔记并直接打开编辑；没填标题时取正文第一行当标题。
- 编辑器里标题 / 正文自动保存（停止输入 600ms 后），列表按「置顶优先 → 最近修改」排序；`Esc` 保存并返回，`Ctrl+S` 立即保存。
- 笔记随本地待办一起同步：`floatdo-sync.json` 里的 `notes` 字段与桌面端、手机端共用同一套 LWW 合并与墓碑删除语义；旧版同步文件没有 `notes` 字段也能无缝合并。
- 「AI 整理」（需要先在 AI 助手页配置模型）：把当前笔记整理成带摘要和待办要点的 Markdown，并**另存为新笔记**（原文不会被改动）。

### 六、AI 工作台

打开「设置 → AI 助手」，任选服务商（Magpie 本机网关 / OpenAI / DeepSeek / 通义千问 / Kimi / 智谱 / Groq / Ollama 本地模型 / 自定义 OpenAI 兼容接口），确认 Base URL 与模型名，填上自己的 API Key，点「测试连接」即可。API Key 用系统加密存在本机 `secrets.dat`，请求从这台电脑直发你填写的接口。

#### 用本机 Magpie 一键接入（推荐，免 Key、含语音转写）

如果你电脑上跑着 [Magpie](https://usemagpie.ai)（本机 AI 网关，默认 `127.0.0.1:3425`，它把你在用的订阅/Key/本地模型统一成 OpenAI 兼容接口）：

1. 打开「设置 → AI 助手」，浮光会自动探测本机 Magpie，顶部出现「检测到本机正在运行 Magpie v…」横幅。
2. 点「一键使用本机 Magpie」：自动填好接口地址，并从网关拉取模型列表，自动选好一个对话模型和一个语音转写模型（如 `minimax-code/MiniMax-Transcribe`），再点「保存」「测试连接」即可。
3. 想换模型：点模型输入框或下方的「从列表选择」下拉，列表就是 Magpie 里当前可用的全部模型（`provider/model` 或 `auto/...` 路由组）；Magpie 里增删了模型，回来点「从端点拉取模型」刷新。
4. API Key 可以留空（本机 Magpie 接受任意 key，浮光默认用 `magpie-floatdo` 标识自己，方便在 Magpie 的用量里区分）。

#### 从端点拉取模型（所有服务商通用）

设置页「从端点拉取模型」会对当前填写的接口发 `GET {Base URL}/models`，把返回的模型列进输入框候选与下拉选择；对 Magpie 还会额外请求 `?kind=all`，自动把**语音转写模型**（`kind: transcription`）单独挑出来填进「语音转写模型」，不用手敲模型名。普通服务商没标 kind 时，会按 `whisper / transcribe / asr` 等命名猜哪些是转写模型。拉取失败会给出中文原因（地址不通、401、没有 `/models` 接口等）。

浮窗顶部切到「AI」：

| 指令 | 作用 |
|---|---|
| 今日简报 | 基于当前未完成待办、今天已完成、最近 6 篇笔记，生成今天最该先做的 3 件事、逾期/临期风险、时间安排建议 |
| 本周小结 | 本周完成情况、仍需关注的事项、下周建议重点 |
| 拆解任务 | 把最紧急的一条待办（逾期优先 → 优先级 → 到期日）拆成 3~6 个可执行步骤，勾选后「加入待办」 |
| 录音纪要 | 选一段录音（或粘贴文字）→ 转写 → 整理摘要与决定 → 拆出带**负责人**和截止日期的行动项 → 一键加入待办 / 复制派发清单 |
| 自由提问 | 输入框直接问，回答可「复制」或「存为笔记」 |

**录音纪要**说明：

- 转写走 OpenAI 兼容的 `POST {Base URL}/audio/transcriptions`（multipart 上传），所以需要服务商支持该接口：**本机 Magpie**（自带转写模型如 `minimax-code/MiniMax-Transcribe`，一键接入即可用）、OpenAI 的 `whisper-1` / `gpt-4o-mini-transcribe`、Groq 的 `whisper-large-v3-turbo`、SiliconFlow、或者本地的 whisper.cpp / faster-whisper server（填本地 Base URL 即可）；转写模型在「设置 → AI 助手 → 语音转写模型」里填写或从「从端点拉取模型」自动挑选（OpenAI / Groq 预设会自动填好）。本机 Ollama 只跑对话/向量模型，不提供语音转写；本机要离线转写可以装 whisper.cpp / faster-whisper 并填它们的本地地址。
- 录音文件只在你点击「开始转写并分析」时上传到你配置的服务；单个文件上限 24 MB。转写完成后，转写稿会一起交给同一个 AI 服务整理纪要。
- 行动项的负责人从转写内容里识别（「小王你来跟」「李四负责」等），识别不到就留空；加入待办后任务上会显示 `@负责人` 标签，同步到手机 / 另一台电脑也保留。
- 「复制派发清单」会生成一段纯文本（会议标题、摘要、决定、按负责人排列的行动项与截止日期），可以直接贴到微信 / 钉钉 / 飞书群里布置工作。
- 也可把会议记录 / 语音转出来的文字直接粘进文本框，跳过转写、只做纪要分析。

### 七、手机 / 平板（安卓）

`mobile/` 是一套零依赖的手机端页面（待办 + 笔记 + WebDAV / S3 同步），与桌面端共用 `floatdo-sync.json`：

- **安卓 APK（Capacitor 8 壳，已打包）**：直接安装 `dist/FloLight-android-release.apk`（约 3.1 MB，release 构建 + 本机签名）；排查问题可用 `dist/FloLight-android-debug.apk`。重新出包：`npm run android:release`（正式版）/ `npm run android`（调试版），会同步 `mobile/` 资源、调用 Gradle 出包并 (正式版) zipalign + 签名。壳内网络请求走原生 `CapacitorHttp`，群晖 WebDAV 等不返回 CORS 头的服务也能直连；已适配返回键（先关弹层 → 笔记退回待办 → 退出）、局域网明文 HTTP、自适应图标与暖纸启动图。
- **免安装（PWA）**：把 `mobile/` 部署到任意 HTTPS 静态站点（或 `npx serve mobile` 后配合内网穿透），Android Chrome 打开后「添加到主屏幕」，可离线打开。S3 / R2 需给存储桶配置 CORS 规则（见 [docs/ANDROID.md](docs/ANDROID.md)）。
- 同步设置里选 WebDAV 或 S3 后点「测试连接」「立即同步」；手机端每有改动 3.5 秒后自动同步，打开时也会自动拉取。
- 手机端只覆盖本地待办、笔记与同步；滴答清单镜像、AI 工作台、团队协作、专注 / 习惯等扩展模块在桌面端。
- 构建环境（Node 22+ / JDK 21 / Android SDK Platform 36 + Build-Tools 36.0.0）、详细步骤、CORS 规则与验证状态见 **[docs/ANDROID.md](docs/ANDROID.md)**。

| 待办 | 笔记 | 同步设置 | 笔记编辑 |
|---|---|---|---|
| ![手机-待办](docs/screenshots/mobile-tasks.png) | ![手机-笔记](docs/screenshots/mobile-notes.png) | ![手机-同步设置](docs/screenshots/mobile-settings.png) | ![手机-笔记编辑](docs/screenshots/mobile-note.png) |

### 八、团队协作：让同事的工作台接入进来

**思路**：不引入服务器、不做账号体系——大家把一份**团队文件** `floatdo-team.json` 放在都够得着的共享位置，就相当于一个「科室公告板」：谁派给谁的任务、有没有完成，全写在里面，各自同步、LWW 合并（和本地待办同一套规则，墓碑 60 天清理）。

**浮窗一级入口**：展开浮窗，点顶部切换条里的「**团队**」标签（不用进设置页就能完成日常协作；「团队」标签上的小圆点是派给你的未完成任务数）。团队模块默认开启，但**同步开关默认关闭**，只有你填好名字和存储并保存后才会开始同步。

**布置（每个人都要做一次）**：

1. 点开浮窗「团队」标签。第一次使用会直接显示三步引导：填**我的名字**（同事认得的名字，如 `张三`）→ 选存储方式 → 选共享位置 → 点「开启团队同步」。
2. **团队存储可以独立于个人「多端同步」**（个人同步设为 `off` 也不影响团队协作），支持四种方式：
   - **跟随多端同步（默认）**：复用「设置 → 多端同步」里已配好的文件夹 / WebDAV / S3 账号。对应路径含义：文件夹方式可填独立团队文件夹（留空则复用个人同步目录）；WebDAV 填远程 JSON 路径（默认 `/floatdo/floatdo-team.json`）；S3 填 key 前缀（默认 `team/`）。
   - **共享文件夹（轻量版独立支持）**：直接填大家都有的共享目录（群晖共享文件夹挂载盘、SMB 网络盘或同步盘目录），团队文件固定为该目录下的 `floatdo-team.json`，**无需开启个人多端同步**。浮窗引导里点「浏览…」即可选目录。
   - **独立 WebDAV（仅轻量版独立配置）**：单独填团队 WebDAV 地址、账号与密码，和个人同步互不影响。路径默认 `/floatdo/floatdo-team.json`；测试/推送会自动逐级 `MKCOL` 创建缺失的远程目录。
   - **独立 S3 / R2（仅轻量版独立配置）**：单独填 endpoint、region、bucket、AK/SK（默认路径样式开启），团队文件写入 `<前缀>floatdo-team.json`（前缀默认 `team/`）。
   - Google Drive 直连暂不支持团队文件。
3. 也可以在「设置 → 团队协作」里配置并点「测试团队存储」。密码、S3 AccessKey / SecretKey 均用 DPAPI 加密保存在 `secrets.json`（键 `team.webdav.password`、`team.s3.accessKeyId`、`team.s3.secretKey`），不会明文落 `config.json`。

**日常使用与回执通知**：

- 浮窗「团队」页直接有快速派发框：填负责人（带已有成员候选）、截止日期、优先级、标题（回车即发）与备注，也可以把浮窗「AI → 录音纪要」里的行动项点「派发到团队」。
- 四个子页签：**派给我**（待我完成）、**我派出的**、**全部**、**成员**（成员卡片显示手头未完成/已完成数量，可一键「派给他」）。
- **派给我的任务**出现在团队页，勾选即完成回执；个人待办区也会显示带「来自 某某」标记的团队任务。
- **新任务与完成回执系统通知**：首次同步只建立基线，不会把共享文件里已有的旧任务刷成一堆通知；此后收到**新派给我**的任务会弹「浮光团队 · 新任务（来自 X）」通知，我派出的任务被同事完成后会弹「浮光团队 · 完成回执（Y）」通知，同时界面弹 toast。单批最多逐条弹 3 条系统通知，防止一次涌入刷屏。
- **权限规则**：只有发布人本人能编辑或撤回自己的派发（撤回走墓碑同步，对方那边也会消失）；完成回执须由负责人或发布人操作（已填名字时不能把别人的任务代勾完成）。
- **并发与轮询安全**：按「团队同步间隔」（1~240 分钟，默认 5 分钟，可选 1 分钟档）轮询，不再无视间隔每 60 秒全量拉取。同步网络请求全程不持 `store.mu` 锁；拉取返回写回前会与最新本地状态二次合并，网络往返期间本地新增的派发不会被旧快照覆盖。团队快照 `app: 'floatdo-team'`、`schemaVersion: 2`，保留未知字段与更高 `schemaVersion`，墓碑 60 天清理。

**边界**：团队文件是明文 JSON，放在你们的共享存储里，安全边界由存储权限决定；派发内容与笔记一样会同步到团队文件，请勿放敏感凭据。

### 九、模块：按需激活（不想要就等于没加）

浮光只把「待办」当核心，其它能力全部拆成**可开关的模块**。打开「设置 → 模块」，每个模块一行、一个开关：

| 模块 | 类型 | 默认 | 关掉之后 |
|---|---|---|---|
| 滴答清单（含工作筛选） | 基础 | 开 | 不拉取滴答任务、隐藏「滴答清单 / 工作筛选」设置页与浮窗的滴答提示；本地待办照常 |
| 多端同步 | 基础 | 开 | 不再上传/下载、不跑自动同步；隐藏「多端同步」设置页与浮窗同步按钮 |
| AI 助手（含录音纪要、笔记整理） | 基础 | 开 | 隐藏「AI」视图、设置页与笔记里的「AI 整理」 |
| 笔记 | 基础 | 开 | 隐藏「笔记」视图（数据保留） |
| 团队协作 | 基础 | 开（模块开、同步开关 `team.enabled` 默认关） | 隐藏「团队协作」设置页导航与浮窗「团队」标签、退回待办视图，团队轮询停止且团队写接口拒绝执行（已存派发数据保留） |
| **专注计时（番茄钟）** | 扩展 | **关** | 浮窗的「专注」标签消失，计时与通知停止 |
| **习惯打卡** | 扩展 | **关** | 浮窗的「习惯」标签消失（习惯数据保留） |
| **重复任务** | 扩展 | **关** | 编辑器不再出现「重复」选项、任务行不再显示重复图标；完成后不再自动生成下一次 |
| **四象限矩阵** | 扩展 | **关** | 浮窗的「矩阵」标签消失 |
| **多项目** | 扩展 | **关** | 浮窗顶部项目筛选条消失（项目与任务归属数据保留）；新任务不再归属项目 |
| **看板视图** | 扩展 | **关** | 浮窗的「看板」标签消失（任务状态数据保留） |
| **子任务清单** | 扩展 | **关** | 任务行不再显示 `☑ 已完成/总数`，编辑器不出现步骤清单（步骤数据保留） |
| **标签** | 扩展 | **关** | 任务行不显示标签、顶部标签筛选条消失；快速添加不再解析 `#标签`（标签数据保留） |
| **统计复盘** | 扩展 | **关** | 浮窗的「统计」标签消失 |
| **逾期顺延** | 扩展 | **关** | 逾期任务行上的「今天 / 明天」快捷按钮消失 |
| **本地 MCP 服务（仅轻量版）** | 扩展 | **关** | `127.0.0.1` 上的 MCP HTTP 服务立即停止、端口释放（连接信息与 Token 数据保留） |

**规则**

- **关掉 = 没加**：对应的浮窗标签、设置页导航、按钮、后台定时器和 IPC 接口一起失效（直接调用会返回「模块未启用」）；界面上不会留下灰色不可用的入口。
- **数据不删**：重新打开模块，笔记 / 习惯 / 重复规则都还在。
- **默认不装扩展**：专注计时、习惯打卡、重复任务、四象限、多项目、看板、子任务、标签、统计复盘、逾期顺延、本地 MCP（轻量版）默认关闭，只保留原有体验（待办 / 笔记 / AI 等基础模块）；想要哪个开哪个，浮窗标题栏会自动把切换条排成第二行放得下。
- **子任务 / 标签 / 逾期顺延怎么用**：打开「子任务清单」后，编辑任务时可以在「子任务」里逐条添加步骤并勾选，任务行会显示 `☑ 1/2`；打开「标签」后，快速添加直接写 `#工作 #P1 !3`（`!1~!3` 或 `!低/中/高` 会设优先级），编辑任务时可改标签，上方出现标签筛选条；打开「逾期顺延」后，逾期任务右侧多出「今天」「明天」两个按钮，一键挪日期。统计复盘视图展示未完成 / 今日完成 / 逾期 / 累计完成、近 7 天完成柱状图和各项目进度。
- 扩展模块的数据说明：**专注记录与习惯打卡目前只保存在本机**（`data.json`），不参与多端同步；重复任务、项目归属（`projectId`）和看板状态（`status`）都是任务的字段，项目列表与任务一起随同步文件合并（LWW）。
- **本地 MCP（仅轻量版）**：打开「本地 MCP 服务」后，设置页会出现地址（默认 `http://127.0.0.1:38471/mcp`）与 Bearer Token 卡片，可一键复制或轮换；工具包括 `list_tasks` / `add_task` / `complete_task` / `list_notes` / `list_dispatches`；Token 用 DPAPI 存在 `secrets.json`（不进 `config.json`），仅监听本机并拒绝非本机 `Origin`，详见 [docs/LITE.md](docs/LITE.md#本地-mcp-服务可选模块-mcp默认关闭)。
- **多项目 + 看板怎么用**：打开「多项目」后，待办视图顶部出现项目筛选条（`+` 新建，选中项目后点 `×` 删除，任务会回到「未归属」）；编辑任务时可选择所属项目，在当前项目下新增任务会自动归属。再打开「看板视图」后，标题栏多出「看板」标签：本机待办按「待办 / 进行中 / 已完成」三列展示，拖拽卡片换列或点卡片上的「开始 / 完成 / 撤销」，顶部项目条可只看某个项目的看板。两个模块互相独立，只开其中一个也能用。

**截图**

| 模块开关（设置 → 模块） | 扩展模块（默认不装） |
|---|---|
| ![模块开关](docs/screenshots/modules-settings.png) | ![扩展模块](docs/screenshots/modules-settings-ext.png) |

| 多视图切换条（第二行） | 专注计时 | 习惯打卡 | 四象限矩阵 |
|---|---|---|---|
| ![多视图](docs/screenshots/modules-widget-tabs.png) | ![专注](docs/screenshots/module-focus.png) | ![习惯](docs/screenshots/module-habits.png) | ![矩阵](docs/screenshots/module-matrix.png) |

| 多项目（项目条 + 任务归属） | 看板视图（三列） |
|---|---|
| ![多项目](docs/screenshots/module-projects.png) | ![看板](docs/screenshots/module-kanban.png) |

想了解都有哪些同类产品、各自有什么功能、浮光下一步还能加什么（按优先级排好了），见 **[docs/FEATURES.md](docs/FEATURES.md)**。

---

## 使用小贴士

- **移动 / 缩放**：拖浮窗标题栏移动；拖右下角小三角缩放；位置和大小会被记住（换了显示器也会自动回到可见区域）。
- **收起**：点标题栏的「−」收成计数条；计数条上点右侧圆形按钮或任意空白处展开。
- **快速添加**：在底部输入框输入后在开头写日期，例如 `明天 提交报销单`、`周五 准备周报`、`下周一 例会`，会自动设好截止日期；旁边的日历按钮可以手动选日期；回车保存。
- **编辑本地待办**：鼠标移到任务上，点铅笔（或双击任务）编辑标题、日期、优先级；`Enter` 保存、`Esc` 取消。
- **完成**：点任务左侧圆圈。本地任务完成后会进入「今日已完成」，可以撤销；滴答任务完成后会调用滴答接口并回写。
- **全局快捷键**：默认 `Ctrl+Alt+T` 显示 / 隐藏浮窗，可在设置里修改；格式见设置页提示。
- **只隐藏不退出**：点浮窗右上角「×」只是隐藏到托盘，后台仍在刷新和同步；要完全退出请用托盘菜单或设置 → 数据 → 退出。

---

## 数据与隐私

- 数据目录：`%APPDATA%\FloLight`（开发模式 `npm start` 同样是这个目录；可用环境变量 `FLOATDO_DATA_DIR` 指定到其它目录，用于便携或多套配置）。
  - `config.json`：设置（主题、窗口位置、筛选规则、同步方式等；**不含密钥**）
  - `data.json`：本地待办、滴答任务镜像、已用清单
  - `secrets.dat`：Client Secret、访问令牌、WebDAV 密码、S3 密钥；优先使用系统加密（Windows DPAPI）保存，系统不可用时会降级为明文并在设置页给出警告
- 导出 / 导入：设置 → 数据 → 导出备份（JSON）/ 导入备份。
- 网络请求只发生在：滴答官方 API（`api.dida365.com` / `api.ticktick.com` 与对应的 OAuth 页面）、Google 的 OAuth / Drive API、以及你自己填写的 WebDAV / S3 地址。

---

## 项目结构

```
floatdo/
├─ src/
│  ├─ main/                   主进程
│  │  ├─ main.js              窗口、托盘、快捷键、IPC、同步 / 滴答 / 提醒 / AI 调度
│  │  ├─ store.js             配置 / 数据 / 密钥（safeStorage）持久化，本地待办与笔记 CRUD
│  │  ├─ ai.js                OpenAI 兼容客户端：对话、录音转写、提示词与解析（拆解 / 简报 / 纪要 / 笔记整理）
│  │  ├─ team.js              团队协作：派发任务的规范化、LWW 合并、墓碑、团队快照（floatdo-team.json）
│  │  ├─ reminders.js         到期提醒的纯函数（窗口判定、去重、文案）
│  │  ├─ dida/                滴答清单：OAuth、API 客户端、拉取、字段映射、筛选规则
│  │  ├─ sync/                merge 合并引擎（待办 + 笔记）与 Folder / WebDAV / S3 / Google Drive 四种 Provider
│  │  └─ util/                HTTP、日期、错误翻译、回环回调服务器
│  ├─ preload/preload.js      contextBridge 暴露 window.floatdo（contextIsolation 开启）
│  └─ renderer/
│     ├─ widget/              浮窗（待办 / 笔记 / AI 三视图）
│     └─ settings/            设置窗（常规 / 滴答清单 / 工作筛选 / 多端同步 / 团队协作 / AI 助手 / 数据）
├─ mobile/                    手机 / 平板端（原生 HTML/CSS/JS 的 PWA，也是 Capacitor 的 webDir）
│  ├─ index.html / mobile.css / app.js   待办、笔记、WebDAV 与 S3(R2) 同步（SigV4）
│  ├─ core.js                 与桌面端一致的 LWW 合并 + 墓碑 + 快照格式
│  └─ manifest.webmanifest / sw.js / icon.png
├─ capacitor.config.json      安卓壳（Capacitor）配置：启用 CapacitorHttp 免跨域、允许局域网明文 HTTP
├─ electron-builder.yml       Windows 安装包（NSIS）打包配置：输出 dist/desktop/FloLight-Setup-<版本>.exe
├─ android/                   Capacitor 安卓原生工程（Capacitor 8.7 / AGP 8.13 / compileSdk 36；包名 cn.floatdo.mobile，浮光图标与启动图，返回键处理）
│  └─ app/src/main/           清单、Java 入口、res（自适应图标 / 启动图）；assets/public 由 cap sync 从 mobile/ 复制（不入库）
├─ test/                      node:test 测试（筛选、合并、滴答、四种同步、Google Drive、提醒、笔记、AI、负责人、移动端核心）
├─ scripts/                   图标生成（桌面 + 安卓）、build-android.js / build-android-release.js 安卓出包、
│                             package.js Windows 绿色版、演示数据、QA 截图辅助（安装包由 electron-builder 按 yml 构建）
├─ assets/                    图标
├─ docs/                      参考项目调研 REFERENCES.md、安卓说明 ANDROID.md、README 用截图
└─ .github/workflows/test.yml CI：push / PR 时运行 npm test
```

---

## 开发与测试

```bash
npm test                         # 全部单元 / 端到端测试
node --test test/ai.test.js      # 只跑某一个文件
```

测试使用假的 `fetch` 与本地临时 HTTP 服务器（模拟 WebDAV / S3），不访问外网、不需要真实账号；AI 与录音转写用假的 OpenAI 兼容响应验证请求构造与解析。
`scripts/seed-demo.js` 可生成演示用数据目录（浮窗 QA 时用 `FLOATDO_DATA_DIR` 指向它）。

---

## 已知限制

- 仅在 **Windows 11** 上实际验证过；代码按跨平台写，但 macOS / Linux 未测试。
- Windows 绿色版 / 安装包没有购买代码签名，首次运行时 SmartScreen 可能提示「未知发布者」，选择「更多信息 → 仍要运行」即可；安卓正式版 APK 用本机自签名 keystore（`.workbuddy/keystore/`，不入库），换 key 或删除 key 后需先卸载旧版再安装。
- **手机端**：安卓 APK 已能构建（`npm run android`），手机端界面与 WebDAV 同步在 390×820 的 Chromium 窗口里按真机流程实测通过；但**未在真机或安卓模拟器上启动验证**（构建机无连接设备），APK 为 debug 签名，没有自动更新。构建步骤与 CORS 说明见 [docs/ANDROID.md](docs/ANDROID.md)。
- **AI 能力依赖你的模型服务**：浮光只负责构造提示词与解析 JSON，输出质量取决于所选模型；不支持 `/audio/transcriptions` 的服务商无法使用「录音纪要」的转写步骤（可直接粘贴会议文字）。
- 录音转写单文件上限 24 MB（约 25–50 分钟录音，取决于码率）；更长的会议请先压缩或分段。
- 滴答任务在浮窗中不能编辑 / 删除 / 新建（开放 API 限制）；滴答任务不会持久化到本地数据库，离线时只能看到上次拉取到的内容，已完成状态需联网才能回写。
- 本地待办目前只有「日期」没有「具体时刻」，所以到期提醒只覆盖滴答里带时刻的任务。
- 浮窗不支持多开；同一数据目录只允许一个实例运行（第二次启动会唤起已有窗口）。

---

## 路线图（作为一个"工作台"还缺什么）

已经有的：待办（本地 + 滴答镜像）、笔记、工作筛选、多端同步、AI 助手（简报 / 拆解 / 整理 / 对话）、录音转写与会议纪要、任务负责人、到期提醒、手机端（安卓 APK / PWA）。

还值得继续补的（按价值排序）：

1. **本地待办的"具体时刻"与提醒**：目前本地任务只有日期，滴答里带时刻的任务才有到期通知；给本地任务加时刻后，提醒、排序、「今天 14:00」标签都会更完整。
2. **全文搜索**：待办 + 笔记 + 同步进来的内容，一个搜索框（`Ctrl+K`）直达。
3. **已完成归档视图**：现在只能看到「今日已完成」，历史完成项在同步文件里保留 30 天后清理，可以做一个按周查看的归档页。
4. **派发渠道**：「复制派发清单」之外，直接发到企业微信 / 钉钉 / 飞书群机器人或生成邮件草稿。
5. **子任务与清单分组**：本地任务增加分组 / 标签 / 父子层级，配合工作筛选做"项目视图"。
6. **AI 语音实时转写与说话人区分**：当前是上传录音文件后整体转写；接入带 diarization 的服务可以区分"谁说了什么"。
7. **安卓端发布流水线**：APK 已能本地一键构建（`npm run android`），下一步可在 GitHub Actions 里加一条 Android 构建工作流、配置正式签名并把 APK 挂到 Release；手机端功能也可继续对齐桌面端（如滴答镜像只读视图、AI 简报）。
8. **每日自动备份**：定期把 `data.json` 另存一份可读副本（JSON / Markdown），误删或同步冲突时好恢复。
9. **团队协作增强**：新派发与完成回执的系统通知已实现；后续可加接收方回复进度 / 退回、多份团队文件（多科室 / 多项目）、按成员统计工作量与完成率。

---

## 参考与致谢

设计过程中参考了十多个同类开源桌面待办 / 悬浮窗项目（Electron、Tauri 都有），每个项目的亮点与浮光实际借鉴的点见 [docs/REFERENCES.md](docs/REFERENCES.md)。

## License

[MIT](LICENSE)
