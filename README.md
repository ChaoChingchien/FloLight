# 浮签 FloatDo

> 常驻桌面的悬浮**工作台**：待办、笔记、AI 助手三合一。把**滴答清单**里属于工作的待办直接浮在桌面上，顺手勾掉；随手记笔记；把会议录音转成纪要、拆成待办并标好负责人；本地内容还能通过**同步文件夹 / 群晖 WebDAV / S3 / Google Drive** 在两台电脑与手机 / 平板之间同步。

打开滴答清单、等它加载、再点进清单……工作里真正要紧的待办往往就差这一下，于是就想干脆把它贴在桌面上。
浮签是一个 Windows 桌面悬浮小窗（Electron），无边框、始终置顶、不占任务栏，收起后只剩一条 204×56 的计数条；手机 / 平板端是同一套数据模型的 PWA + Capacitor 安卓壳（见 [docs/ANDROID.md](docs/ANDROID.md)）。

![浮窗主界面](docs/screenshots/widget-light.png)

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
- **录音 → 转写 → 纪要 → 任务布置**：在「AI → 录音纪要」里选一段会议 / 通话录音（mp3 / m4a / wav / ogg / webm / mp4，≤ 24 MB），或直接粘贴会议文字。浮签调用 OpenAI 兼容的 `/audio/transcriptions` 转写（whisper-1 / gpt-4o-mini-transcribe / Groq whisper 等），再由大模型整理出**摘要、决定、行动项**；每条行动项带**负责人**与截止日期，勾选后一键加入待办（自动带上 @负责人，随同步带到其它设备），也可以「复制派发清单」直接发给同事。
- **多端同步（四种方式任选）**：同步文件夹、群晖 WebDAV / NAS、S3 兼容存储（R2 / AWS / MinIO）、Google Drive 直连；本地待办与笔记都是 last-write-wins 合并（按 `updatedAt`，带删除墓碑），多台电脑改同一条不会互相覆盖。
- **手机 / 平板**：`mobile/` 目录是纯前端的手机端应用（待办 + 笔记 + WebDAV / S3 同步），可当 PWA 装到主屏幕，也可用 Capacitor 打成安卓 APK（壳内走原生网络请求，无跨域问题）。详见 [docs/ANDROID.md](docs/ANDROID.md)。
- **到期提醒**：滴答里带具体时刻的任务，到点前 10 分钟弹一次系统通知（被筛选隐藏的任务不提醒，可在设置里关闭）。
- **外观与效率**：浅色「暖纸」/ 深色「夜墨」/ 跟随系统三种主题、不透明度 45%–100%、全局快捷键（默认 `Ctrl+Alt+T` 显示/隐藏）、开机自启、数据导出 / 导入。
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

---

## 快速开始

环境要求：Windows 10 / 11，[Node.js](https://nodejs.org/) 18 及以上（开发时用的是 Node 22）。

```bash
git clone <你的仓库地址> floatdo
cd floatdo
npm install
npm start
```

> 国内网络下载 Electron 较慢时，可以先设置镜像再安装：
> `set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`（PowerShell：`$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"`）

首次启动后浮窗会出现在桌面右上角，托盘里也有图标。右键托盘图标可以：显示/隐藏、收起/展开、立即同步、刷新滴答清单、打开设置、勾选开机自启、退出。

### 打包成绿色版（免安装）

```bash
npm run package            # 生成 dist/FloatDo-win32-x64/FloatDo.exe
npm run package -- --zip   # 额外生成 zip 方便拷贝分发
```

其它命令：

| 命令 | 作用 |
|---|---|
| `npm test` | 运行 50 个单元测试 / 端到端测试（无需 Electron 图形环境） |
| `npm run icons` | 用纯 Python 标准库重新生成 `assets/` 下的图标（需要 Python 3） |

---

## 配置指南

### 一、连接滴答清单（OAuth 授权，约 3 分钟）

浮签通过滴答清单官方**开放 API** 读取任务，因此需要你注册一个免费的应用来获得 `Client ID` / `Client Secret`（它们只保存在你自己的电脑上）。

1. 打开开发者站点并登录：
   - 国内版（滴答清单）：<https://developer.dida365.com>
   - 国际版（TickTick）：<https://developer.ticktick.com>
2. 进入「管理应用 / Manage Apps」→「创建应用 / New App」。
3. 应用名称随意（例如 `浮签`），**回调地址（Redirect URI）** 填：
   ```
   http://127.0.0.1:53682/callback
   ```
   （必须与本机设置页里显示的回调地址完全一致；端口被占用时可以在设置里改成别的回环端口，两边同步修改即可。）
4. 创建后复制 **Client ID** 和 **Client Secret**。
5. 打开浮签「设置 → 滴答清单」：
   - 选择账号版本（国内版 / 国际版）；
   - 粘贴 Client ID、Client Secret，点「保存」；
   - 点「保存并授权」，浏览器会打开滴答的授权页，登录并点「同意」后会自动跳回本机回调并完成连接（最多等待 5 分钟）。
6. 如果浏览器没有自动跳回，或回调页打不开：授权页地址栏里会带着 `code=...`，把**整条地址**复制下来，粘贴到设置页底部的「手动粘贴回调地址 / code」里提交即可。
7. 连接成功后点「立即刷新」，浮窗里就会出现你的任务。之后浮签每 10 分钟自动刷新一次（可调），也可以在浮窗右上角点刷新按钮。

**说明与限制**

- 授权范围是 `tasks:read tasks:write`；令牌有效期约 180 天，到期前会自动续期，失效时设置页会提示「重新授权」。
- 滴答开放 API 限流约 100 次 / 分钟，浮签刷新时每个清单发一次请求，清单特别多时请把自动刷新间隔调大一些。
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

- 填一个本地文件夹路径，例如 `D:\Google Drive\我的云端硬盘\FloatDo` 或 `C:\Users\你\OneDrive\FloatDo`；
- 浮签会在里面维护一个 `floatdo-sync.json`，由同步盘负责把它带到其它电脑；另一台电脑选同一个同步文件夹即可。

#### 2. 群晖 WebDAV / NAS

1. 在群晖 DSM 的「套件中心」安装并打开 **WebDAV Server**，启用 HTTPS（默认 5006）或 HTTP（默认 5005）；
2. 在浮签里填：
   - 地址：`https://nas.example.com:5006`（或内网 `http://192.168.1.10:5005`）
   - 用户名 / 密码：群晖 DSM 账号密码（建议在 DSM 里给浮签单独建一个账号，只授权它访问某个共享文件夹）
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
- **直连**：在 [Google Cloud Console](https://console.cloud.google.com/) 新建项目 → 启用 **Google Drive API** → 配置 OAuth 同意屏幕（External，测试模式下把自己加为测试用户）→ 创建「桌面应用」类型的 OAuth 客户端 → 在浮签里填 Client ID、Client Secret，回调地址保持 `http://127.0.0.1:53683/callback`（需与 Google 控制台里登记的一致）→ 点「保存并授权」。
- 浮签只申请 `drive.file` 权限：只能看到并修改**它自己创建**的 `floatdo-sync.json`，看不到你云盘里的其它文件。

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

打开「设置 → AI 助手」，任选服务商（OpenAI / DeepSeek / 通义千问 / Kimi / 智谱 / Groq / Ollama 本地模型 / 自定义 OpenAI 兼容接口），确认 Base URL 与模型名，填上自己的 API Key，点「测试连接」即可。API Key 用系统加密存在本机 `secrets.dat`，请求从这台电脑直发你填写的接口。

浮窗顶部切到「AI」：

| 指令 | 作用 |
|---|---|
| 今日简报 | 基于当前未完成待办、今天已完成、最近 6 篇笔记，生成今天最该先做的 3 件事、逾期/临期风险、时间安排建议 |
| 本周小结 | 本周完成情况、仍需关注的事项、下周建议重点 |
| 拆解任务 | 把最紧急的一条待办（逾期优先 → 优先级 → 到期日）拆成 3~6 个可执行步骤，勾选后「加入待办」 |
| 录音纪要 | 选一段录音（或粘贴文字）→ 转写 → 整理摘要与决定 → 拆出带**负责人**和截止日期的行动项 → 一键加入待办 / 复制派发清单 |
| 自由提问 | 输入框直接问，回答可「复制」或「存为笔记」 |

**录音纪要**说明：

- 转写走 OpenAI 兼容的 `POST {Base URL}/audio/transcriptions`（multipart 上传），所以需要服务商支持该接口：OpenAI 的 `whisper-1` / `gpt-4o-mini-transcribe`、Groq 的 `whisper-large-v3-turbo`、SiliconFlow、或者本地的 whisper.cpp / faster-whisper server（填本地 Base URL 即可）；在「设置 → AI 助手 → 语音转写模型」里填写转写模型名（OpenAI / Groq 预设会自动填好）。
- 录音文件只在你点击「开始转写并分析」时上传到你配置的服务；单个文件上限 24 MB。转写完成后，转写稿会一起交给同一个 AI 服务整理纪要。
- 行动项的负责人从转写内容里识别（「小王你来跟」「李四负责」等），识别不到就留空；加入待办后任务上会显示 `@负责人` 标签，同步到手机 / 另一台电脑也保留。
- 「复制派发清单」会生成一段纯文本（会议标题、摘要、决定、按负责人排列的行动项与截止日期），可以直接贴到微信 / 钉钉 / 飞书群里布置工作。
- 也可把会议记录 / 语音转出来的文字直接粘进文本框，跳过转写、只做纪要分析。

### 七、手机 / 平板（安卓）

`mobile/` 是一套零依赖的手机端页面（待办 + 笔记 + WebDAV / S3 同步），与桌面端共用 `floatdo-sync.json`：

- **免安装（PWA）**：把 `mobile/` 部署到任意 HTTPS 静态站点（或 `npx serve mobile` 后配合内网穿透），Android Chrome 打开后「添加到主屏幕」，可离线打开。S3 / R2 需给存储桶配置 CORS 规则（见 [docs/ANDROID.md](docs/ANDROID.md)）。
- **安卓 App（Capacitor 壳）**：`npm i -D @capacitor/cli @capacitor/android && npx cap add android && npx cap sync android && npx cap open android`，壳内网络请求走原生 `CapacitorHttp`，群晖 WebDAV 等不返回 CORS 头的服务也能直连。`capacitor.config.json` 已配置好。
- 同步设置里选 WebDAV 或 S3 后点「测试连接」「立即同步」；手机端每有改动 3.5 秒后自动同步，打开时也会自动拉取。
- 详细步骤、CORS 规则与当前验证状态见 **[docs/ANDROID.md](docs/ANDROID.md)**。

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

- 数据目录：`%APPDATA%\FloatDo`（开发模式 `npm start` 同样是这个目录；可用环境变量 `FLOATDO_DATA_DIR` 指定到其它目录，用于便携或多套配置）。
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
│  │  ├─ reminders.js         到期提醒的纯函数（窗口判定、去重、文案）
│  │  ├─ dida/                滴答清单：OAuth、API 客户端、拉取、字段映射、筛选规则
│  │  ├─ sync/                merge 合并引擎（待办 + 笔记）与 Folder / WebDAV / S3 / Google Drive 四种 Provider
│  │  └─ util/                HTTP、日期、错误翻译、回环回调服务器
│  ├─ preload/preload.js      contextBridge 暴露 window.floatdo（contextIsolation 开启）
│  └─ renderer/
│     ├─ widget/              浮窗（待办 / 笔记 / AI 三视图）
│     └─ settings/            设置窗（常规 / 滴答清单 / 工作筛选 / 多端同步 / AI 助手 / 数据）
├─ mobile/                    手机 / 平板端（原生 HTML/CSS/JS 的 PWA，也是 Capacitor 的 webDir）
│  ├─ index.html / mobile.css / app.js   待办、笔记、WebDAV 与 S3(R2) 同步（SigV4）
│  ├─ core.js                 与桌面端一致的 LWW 合并 + 墓碑 + 快照格式
│  └─ manifest.webmanifest / sw.js / icon.png
├─ capacitor.config.json      安卓壳（Capacitor）配置：启用 CapacitorHttp 免跨域
├─ test/                      node:test 测试（筛选、合并、滴答、四种同步、Google Drive、提醒、笔记、AI、负责人、移动端核心）
├─ scripts/                   图标生成、演示数据、打包、QA 截图辅助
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
- 绿色版没有代码签名，首次运行时 Windows SmartScreen 可能提示「未知发布者」，选择「更多信息 → 仍要运行」即可。
- **手机端**：`mobile/core.js` 的合并逻辑有单元测试，但 PWA 界面与 Capacitor 安卓工程**尚未在真机 / 模拟器上验证**（开发机缺少 Android SDK 34 与 Gradle，无法编译）。构建步骤与 CORS 说明见 [docs/ANDROID.md](docs/ANDROID.md)。
- **AI 能力依赖你的模型服务**：浮签只负责构造提示词与解析 JSON，输出质量取决于所选模型；不支持 `/audio/transcriptions` 的服务商无法使用「录音纪要」的转写步骤（可直接粘贴会议文字）。
- 录音转写单文件上限 24 MB（约 25–50 分钟录音，取决于码率）；更长的会议请先压缩或分段。
- 滴答任务在浮窗中不能编辑 / 删除 / 新建（开放 API 限制）；滴答任务不会持久化到本地数据库，离线时只能看到上次拉取到的内容，已完成状态需联网才能回写。
- 本地待办目前只有「日期」没有「具体时刻」，所以到期提醒只覆盖滴答里带时刻的任务。
- 浮窗不支持多开；同一数据目录只允许一个实例运行（第二次启动会唤起已有窗口）。

---

## 路线图（作为一个"工作台"还缺什么）

已经有的：待办（本地 + 滴答镜像）、笔记、工作筛选、多端同步、AI 助手（简报 / 拆解 / 整理 / 对话）、录音转写与会议纪要、任务负责人、到期提醒、手机端。

还值得继续补的（按价值排序）：

1. **本地待办的"具体时刻"与提醒**：目前本地任务只有日期，滴答里带时刻的任务才有到期通知；给本地任务加时刻后，提醒、排序、「今天 14:00」标签都会更完整。
2. **全文搜索**：待办 + 笔记 + 同步进来的内容，一个搜索框（`Ctrl+K`）直达。
3. **已完成归档视图**：现在只能看到「今日已完成」，历史完成项在同步文件里保留 30 天后清理，可以做一个按周查看的归档页。
4. **派发渠道**：「复制派发清单」之外，直接发到企业微信 / 钉钉 / 飞书群机器人或生成邮件草稿。
5. **子任务与清单分组**：本地任务增加分组 / 标签 / 父子层级，配合工作筛选做"项目视图"。
6. **AI 语音实时转写与说话人区分**：当前是上传录音文件后整体转写；接入带 diarization 的服务可以区分"谁说了什么"。
7. **安卓端产物**：本仓库提供 PWA 与 Capacitor 配置，但 APK 需要在装有 Android SDK 34+ 的机器上构建（见 docs/ANDROID.md）；后续可在 GitHub Actions 里加一条 Android 构建工作流并发布 Release。
8. **每日自动备份**：定期把 `data.json` 另存一份可读副本（JSON / Markdown），误删或同步冲突时好恢复。

---

## 参考与致谢

设计过程中参考了十多个同类开源桌面待办 / 悬浮窗项目（Electron、Tauri 都有），每个项目的亮点与浮签实际借鉴的点见 [docs/REFERENCES.md](docs/REFERENCES.md)。

## License

[MIT](LICENSE)
