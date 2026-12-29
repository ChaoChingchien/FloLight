# 同类开源项目调研

做浮签之前和之后，都翻了一遍 GitHub 上"桌面悬浮待办 / 便签"这一类开源项目，看看别人怎么做、哪些设计值得借鉴。
下面按"参考价值"排序，标注了每个项目我们实际借鉴了什么、哪些留作后续。

| 项目 | 技术栈 | 亮点 | 浮签借鉴了什么 |
|---|---|---|---|
| [BUG-gao/floating-todo](https://github.com/BUG-gao/floating-todo) | Tauri 2 + 原生 JS | 常驻桌面、半透明、始终置顶的跨平台悬浮待办；紧凑模式、全局快捷键、自然语言 + 提醒、每天打卡、开机自启、备份导入导出；还支持"钉在桌面层"（Win+D 仍可见）和鼠标穿透 | 紧凑形态（我们的"收起成计数条"）、全局快捷键、开机自启、导入导出、到期提醒 |
| [singharyan006/flost8](https://github.com/singharyan006/flost8) | Electron + Tailwind | 极简的 always-on-top 待办挂件：无边框透明、可拖动可缩放、明暗主题、托盘常驻、快捷键 | Electron 下透明无边框窗口 + 托盘 + 自定义拖动/缩放的实现范式 |
| [LeslieHoHoHo/TodoStickyNote](https://github.com/LeslieHoHoHo/TodoStickyNote) | Electron + electron-store | 截止时间三色分级、批量导入 `.txt`、字体缩放、浅色 / 深色 / **跟随系统**、自动清理已完成 | 主题增加"跟随系统"；导入 / 导出已有 JSON 方案 |
| [handsometaoa/minimal-todo](https://github.com/handsometaoa/minimal-todo) | Electron | 36px 贴边条、点开即记、失焦自动收回、**到点弹窗提醒**、左右停靠、多显示器 | 到点提醒：带具体时刻的任务到点前弹系统通知（本次加入） |
| [alanfloyd-dev/desktop-todo-widget](https://github.com/alanfloyd-dev/desktop-todo-widget) | Tauri + Vue 3 + SQLite | Sidebar / Floating / Desktop 三种窗口模式，Floating 可折叠成 56 DIP 的圆形 Orb；"顺延"（carry-over）保留历史 | 折叠形态的尺寸控制；顺延暂列后续 |
| [ylpxzx/electron-sticky-notes](https://github.com/ylpxzx/electron-sticky-notes) | Electron Forge + Vue 3 | 窗口靠近屏幕边缘自动吸附、软删除 / 恢复 / 永久删除、拖拽排序、背景色与透明度 | 软删除（我们用 `deleted` 墓碑同步删除）；边缘吸附列后续 |
| [suzike/sunmemo-windows](https://github.com/suzike/sunmemo-windows) | Electron | 晾衣绳式便签、文档悬停预览、**Markdown 实时备份**到本地文件、六主题 + 跟随系统深浅色 | 跟随系统主题；"自动写一份可读的 Markdown 备份"列后续 |
| [Lexiang-Xiong/Focus-Flow](https://github.com/Lexiang-Xiong/Focus-Flow) | Tauri + React | 浮动待办 + 番茄钟 + 工作区 + 多语言 | 暂不引入番茄钟，保持"轻" |
| [278690600-svg/CitrusTerm-Island](https://github.com/278690600-svg/CitrusTerm-Island) | Electron + 原生 JS | 屏幕顶部的"灵动岛"胶囊，便签 / 待办 / 剪贴板 / 专注计时；鼠标穿透、全局快捷键、托盘菜单 | 胶囊形态的视觉语言（计数条） |
| [xin137538265/ToDoList](https://github.com/xin137538265/ToDoList) | Tauri 2 | 玻璃拟态、透明度无级调节、置顶、托盘、自启、截止倒计时 | 透明度调节（浮签 45%–100%） |
| [plumqm/Todolist-demo](https://github.com/plumqm/Todolist-demo) | Electron + 小程序 + Supabase | 桌面透明挂件 + 手机端实时同步 | 多端同步思路：浮签不走自建后端，而是复用网盘 / NAS / S3 / Google Drive |

## 和它们相比，浮签的不同之处

上面这些项目基本都是**独立待办**或**便签**，浮签针对的是"已经在用滴答清单、但工作待办不想每次专门打开 App"的场景，所以多了三件事：

1. **滴答清单 Open API 双向集成**：OAuth 授权后拉取清单与待办，在浮窗里勾选即回写完成（不是只读镜像）。
2. **工作筛选**：按清单、关键词、标签、是否有日期过滤掉生活类任务，只留工作，且规则改动立即生效。
3. **多端同步不绑定账号**：本地新建的待办通过「同步文件夹 / 群晖 WebDAV / S3 兼容存储 / Google Drive 直连」在设备间合并（按 `updatedAt` 的 last-write-wins + 删除墓碑），手机端（PWA / Capacitor 安卓壳）也读写同一份同步文件。
4. **AI 工作台 + 录音纪要**：自带 API Key 的 OpenAI 兼容接入（简报 / 周报 / 拆解 / 整理 / 对话），以及「录音 → 转写 → 纪要 → 带负责人的行动项 → 派发」的一条龙；同类项目里少见把会议录音直接接到任务布置上的。
5. **团队协作（同事接入）**：不引入服务器和账号，靠一份共享的 `floatdo-team.json` 让同事之间互相派发任务、勾选完成并回执；这和「多端同步」共用同一套同步通道与合并规则。

## 看过但这次没有做的点（后续可扩展）

- 鼠标穿透 / 钉在桌面层（Win+D 仍可见）——需要 Win32 调用，Electron 里实现成本偏高。
- 窗口贴边吸附、拖拽排序、任务"顺延到明天"。
- 自动写一份 Markdown 备份到本地。
- 滴答任务的本地编辑 / 新建（当前为只读镜像 + 完成回写，受限于开放 API 的能力范围）。
- 移动端（目前靠滴答手机端 + 网盘同步覆盖）。
