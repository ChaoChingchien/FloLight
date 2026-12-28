# 安卓端（手机）使用与打包说明

浮签的手机端是一套放在 `mobile/` 目录里的纯前端应用（原生 HTML / CSS / JS，无构建步骤），同一份代码有两种用法：

1. **PWA（免安装，立即用）**：把 `mobile/` 部署到任意 HTTPS 静态站点（或本机 `npx serve mobile`），Android Chrome 打开后菜单里选「添加到主屏幕 / 安装应用」，即可像 App 一样全屏使用，并支持离线打开（Service Worker 缓存外壳）。
2. **Capacitor 安卓壳（推荐长期使用）**：用 Capacitor 把同一份 `mobile/` 打进 APK。壳里的网络请求走原生 `CapacitorHttp`，**不受浏览器跨域（CORS）限制**——群晖 WebDAV、自建 MinIO 这类不返回 CORS 头的服务也能直接连。

## 手机上能做什么

- **待办**：添加（输入框开头写「今天 / 明天 / 后天」自动设截止日期）、勾选完成、点开改标题 / 日期 / 优先级、删除；按 逾期 / 今天 / 明天 / 以后 / 无日期 分组。
- **笔记**：添加、编辑（自动保存）、置顶、删除。
- **同步**：在「设置 → 同步设置」里选 **WebDAV**（群晖 NAS、坚果云等）或 **S3 兼容**（Cloudflare R2、AWS S3、MinIO 等），填好点「测试连接」→「立即同步」。
  - 与桌面端浮签共用同一个 `floatdo-sync.json`（文件格式完全一致：`tasks` + `notes`），合并规则相同（按 `updatedAt` 的 last-write-wins + 删除墓碑）；
  - 本地每有改动 3.5 秒后自动同步一次，打开 App 时自动拉取，并按设置的间隔定时同步；
  - 因此：**桌面端本地待办 + 笔记 ↔ 手机端** 双向互通；滴答清单任务仍在桌面端通过滴答账号展示（手机端直接用滴答 App 即可）。
- 数据只保存在手机本机（`localStorage`）和你自己的存储里，没有任何第三方服务器。

## 在手机浏览器里用 PWA 时的跨域提示

- **S3 / Cloudflare R2**：需要给存储桶加一条允许跨域的 CORS 规则（手机页面所在的域名访问 S3 时浏览器才会放行），例如 Cloudflare R2 → 存储桶 → Settings → CORS Policy：

  ```json
  [
    {
      "AllowedOrigins": ["*"],
      "AllowedMethods": ["GET", "PUT", "DELETE", "HEAD"],
      "AllowedHeaders": ["*"]
    }
  ]
  ```

- **群晖 WebDAV**：DSM 的 WebDAV Server 不返回 CORS 头，浏览器里直连一般会被拦。要连群晖，请用下面的 Capacitor 安卓壳（原生网络请求，无跨域问题）。

## 打包安卓 APK（Capacitor）

环境要求：Node.js 18+、Android Studio（含 Android SDK 34+ 与 JDK 17+）。

```bash
cd floatdo
npm install --save-dev @capacitor/cli @capacitor/core @capacitor/android
npx cap add android        # 首次执行：根据 capacitor.config.json 生成 android/ 原生工程
npx cap sync android       # 每次修改 mobile/ 后同步静态资源
npx cap open android       # 在 Android Studio 里点 Run，或 Build → Generate Signed App Bundle / APK
```

或者用命令行直接出调试包：

```bash
cd android
./gradlew assembleDebug    # Windows 下：gradlew.bat assembleDebug
# 产物：android/app/build/outputs/apk/debug/app-debug.apk
```

`android/` 原生工程体积较大、且依赖本机 Android SDK，所以仓库里**不提交**它（已加入 `.gitignore`），由 `npx cap add android` 一键生成即可；`capacitor.config.json` 已经配置好：
- `appId: cn.floatdo.mobile`，`appName: 浮签`，`webDir: mobile`
- 启用 `CapacitorHttp`（`mobile/app.js` 里的 `httpRequest()` 会优先使用它，从而绕过跨域）
- `androidScheme: https` 与 `allowMixedContent: true`（兼容 `http://192.168.x.x:5005` 这类内网 WebDAV / MinIO 地址）

## 验证状态说明

- `mobile/core.js` 的合并 / 快照逻辑与桌面端语义一致，并有 Node 单元测试（`test/mobile_core.test.js`）。
- 手机端界面与 Capacitor 打包流程**未在本仓库的 CI / 开发环境里完成真机或模拟器验证**（开发机只有 Android SDK 32 且没有 Gradle，无法编译 Capacitor 7 工程）；首次打包如遇 Gradle 版本、SDK 版本或 `CapacitorHttp` 插件名差异，请在 Android Studio 里按提示升级 Android SDK Platform 后重试，或提 Issue。
