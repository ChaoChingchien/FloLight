# 浮签 FloatDo

> 常驻桌面的悬浮工作待办窗：把**滴答清单**里属于工作的待办直接浮在桌面上，顺手勾掉；生活类任务自动过滤掉；本地新建的待办还能通过**同步文件夹 / 群晖 WebDAV / S3 / Google Drive** 在多台电脑间同步。

打开滴答清单、等它加载、再点进清单……工作里真正要紧的待办往往就差这一下，于是就想干脆把它贴在桌面上。
浮签是一个 Windows 桌面悬浮小窗（Electron），无边框、始终置顶、不占任务栏，收起后只剩一条 204×56 的计数条。

![浮窗主界面](docs/screenshots/widget-light.png)

| 收起成计数条 | 工作筛选（实时预览） |
|---|---|
| ![计数条](docs/screenshots/pill-light.png) | ![工作筛选](docs/screenshots/settings-filter.png) |

---

## 功能一览

- **悬浮窗常驻桌面**：无边框透明圆角卡片，始终置顶、不占任务栏、托盘常驻；可拖动、可拖右下角缩放，位置尺寸自动记住；点「−」收成计数条（显示待办数，超期时圆点变红），再点一下展开。
- **滴答清单集成（双向）**：通过滴答清单 / TickTick 开放 API 的 OAuth2 授权后，拉取你的清单和未完成任务显示在浮窗里；在浮窗里勾选完成会**回写**到滴答。支持国内版（滴答清单）与国际版（TickTick）。
- **工作筛选**：按「清单」「关键词」「标签」「是否有日期」四种规则过滤掉生活类任务，只留工作；规则改完立即生效，设置页带实时预览；浮窗底部会显示「已隐藏 N 项」。
- **多端同步（四种方式任选）**：
  - **同步文件夹**（推荐）：把文件夹放进 Google Drive 桌面版、OneDrive、坚果云、群晖 Drive 的同步目录即可，不需要任何账号配置；
  - **群晖 WebDAV / NAS**：直接连群晖 DSM 的 WebDAV Server，或任意 WebDAV 服务；
  - **S3 兼容存储**：AWS S3、Cloudflare R2、MinIO、阿里云 OSS 的 S3 兼容接口等；
  - **Google Drive 直连**：填自己的 Google OAuth 客户端（PKCE），应用只读写自己创建的 `floatdo-sync.json`。
  本地任务的同步是 last-write-wins 合并（按 `updatedAt`，带删除墓碑），多台电脑改同一个任务不会互相覆盖。
- **本地待办**：输入即记，支持「今天 / 明天 / 后天 / 周X / 下周X」自然语言日期前缀、优先级（重要）、截止日期、双击编辑、完成后可撤销；今天完成的进度条。
- **到期提醒**：滴答里带具体时刻的任务，到点前 10 分钟弹一次系统通知（被筛选隐藏的任务不提醒，可在设置里关闭）。
- **外观与效率**：浅色「暖纸」/ 深色「夜墨」/ 跟随系统三种主题、不透明度 45%–100%、全局快捷键（默认 `Ctrl+Alt+T` 显示/隐藏）、开机自启（登录后静默启动）。
- **数据在你手里**：全部数据保存在本机；密钥用系统级加密存储（Windows DPAPI / macOS 钥匙串）；支持导出 / 导入 JSON、清除已完成；无遥测、不经过任何第三方服务器（除你自己配置的同步目标和滴答官方 API）。

---

## 截图

| 浅色 · 暖纸 | 设置 · 常规 |
|---|---|
| ![浅色浮窗](docs/screenshots/widget-light.png) | ![设置-常规](docs/screenshots/settings-general.png) |

| 设置 · 滴答清单 | 设置 · 多端同步（截图即将补充） |
|---|---|
| ![设置-滴答清单](docs/screenshots/settings-dida.png) | 见下方「多端同步」配置说明 |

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
│  │  ├─ main.js              窗口、托盘、快捷键、IPC、同步 / 滴答 / 提醒调度
│  │  ├─ store.js             配置 / 数据 / 密钥（safeStorage）持久化与本地任务 CRUD
│  │  ├─ reminders.js         到期提醒的纯函数（窗口判定、去重、文案）
│  │  ├─ dida/                滴答清单：OAuth、API 客户端、拉取、字段映射、筛选规则
│  │  ├─ sync/                merge 合并引擎 + Folder / WebDAV / S3 / Google Drive 四种 Provider
│  │  └─ util/                HTTP、日期、错误翻译、回环回调服务器
│  ├─ preload/preload.js      contextBridge 暴露 window.floatdo（contextIsolation 开启）
│  └─ renderer/
│     ├─ widget/              浮窗（index.html / widget.css / widget.js）
│     └─ settings/            设置窗（五个标签页：常规 / 滴答清单 / 工作筛选 / 多端同步 / 数据）
├─ test/                      node:test 测试（筛选、合并、滴答映射与客户端、各同步 Provider、Google Drive、提醒、文件夹同步端到端）
├─ scripts/                   图标生成、演示数据、打包、QA 截图辅助
├─ assets/                    图标
├─ docs/                      参考项目调研、README 用截图
└─ .github/workflows/test.yml CI：push / PR 时运行 npm test
```

---

## 开发与测试

```bash
npm test                         # 50 个测试
node --test test/filter.test.js  # 只跑某一个文件
```

测试使用假的 `fetch` 与本地临时 HTTP 服务器（模拟 WebDAV / S3），不访问外网、不需要真实账号。
`scripts/seed-demo.js` 可生成演示用数据目录（浮窗 QA 时用 `FLOATDO_DATA_DIR` 指向它）。

---

## 已知限制

- 仅在 **Windows 11** 上实际验证过；代码按跨平台写，但 macOS / Linux 未测试。
- 绿色版没有代码签名，首次运行时 Windows SmartScreen 可能提示「未知发布者」，选择「更多信息 → 仍要运行」即可。
- 滴答任务在浮窗中不能编辑 / 删除 / 新建（开放 API 限制）；滴答免费账号的开放 API 配额与限制以滴答官方为准。
- 滴答任务不会持久化到本地数据库（每次刷新以滴答为准），因此离线时只能看到上次拉取到的内容，已完成状态需联网才能回写。
- 浮窗不支持多开；同一数据目录只允许一个实例运行（第二次启动会唤起已有窗口）。

---

## 参考与致谢

设计过程中参考了十多个同类开源桌面待办 / 悬浮窗项目（Electron、Tauri 都有），每个项目的亮点与浮签实际借鉴的点见 [docs/REFERENCES.md](docs/REFERENCES.md)。

## License

[MIT](LICENSE)
