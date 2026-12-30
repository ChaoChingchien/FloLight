# 安卓端（手机 / 平板）使用与打包说明

浮光的手机端是一套放在 `mobile/` 目录里的纯前端应用（原生 HTML / CSS / JS，无构建步骤），同一份代码有两种用法：

1. **安卓 APK（推荐，当前已打包）**：用 Capacitor 8 把 `mobile/` 打进安卓壳。仓库里已经带上了 `android/` 原生工程（Capacitor 模板 + 浮光图标 / 启动图 + 返回键处理），已经构建好两款可直接安装的成品：
   - `dist/FloLight-android-release.apk`（约 3.1 MB，**推荐**）：release 构建 + 本机自签名（v2/v3 签名），日常安装用这个；
   - `dist/FloLight-android-debug.apk`（约 4.3 MB）：debug 签名，排查问题用。

   重新出包：
   ```bash
   npm install
   npm run android:release   # 正式版（zipalign + 签名）→ dist/FloLight-android-release.apk
   npm run android           # 调试版 → dist/FloLight-android-debug.apk
   ```
2. **PWA（免安装）**：把 `mobile/` 部署到任意 HTTPS 静态站点（或本机 `npx serve mobile`），Android Chrome 打开后菜单里选「添加到主屏幕 / 安装应用」，即可像 App 一样全屏使用，并支持离线打开（Service Worker 缓存外壳）。

壳里的网络请求走原生 `CapacitorHttp`，**不受浏览器跨域（CORS）限制**——群晖 WebDAV、自建 MinIO 这类不返回 CORS 头的服务也能直接连。

## 装到手机

- 把 `dist/FloLight-android-release.apk` 发到手机（微信文件传输助手 / 数据线 / 网盘都行）→ 点开安装 → 系统提示「未知来源应用」时选择允许。（调试用 `dist/FloLight-android-debug.apk`，与正式版不能互相覆盖安装，需先卸载另一个。）
- 或者连上手机后：`adb install -r dist/FloLight-android-release.apk`。
- 首次打开后点右上角齿轮 → 选 **WebDAV**（群晖 / 坚果云等）或 **S3 / R2**，填地址与账号 → 「测试连接」→ 「保存」或「立即同步」。

## 手机上能做什么

- **待办**：添加（输入框开头写「今天 / 明天 / 后天」自动设截止日期）、勾选完成、点开改标题 / 日期 / 优先级、删除；按 逾期 / 今天 / 明天 / 以后 / 无日期 分组。
- **笔记**：添加（回车即打开编辑）、编辑（600ms 自动保存）、置顶、删除。
- **同步**：在「设置 → 同步设置」里选 **WebDAV**（群晖 NAS、坚果云等）或 **S3 兼容**（Cloudflare R2、AWS S3、MinIO 等），填好点「测试连接」→「立即同步」。
  - 与桌面端浮光共用同一个 `floatdo-sync.json`（文件格式完全一致：`tasks` + `notes`），合并规则相同（按 `updatedAt` 的 last-write-wins + 删除墓碑）；
  - 本地每有改动 3.5 秒后自动同步一次，打开 App 时自动拉取，并按设置的间隔定时同步；
  - 因此：**桌面端本地待办 + 笔记 ↔ 手机端** 双向互通；滴答清单任务仍在桌面端通过滴答账号展示（手机端直接用滴答 App 即可）。
- **安卓返回键**：先关掉打开的弹层（待办编辑 / 笔记编辑 / 同步设置）；在笔记列表按返回回到待办；再按才退出应用。
- **同步范围**：手机端只管本地待办、笔记与同步；滴答清单镜像、AI 工作台、团队协作、专注 / 习惯等扩展模块都在桌面端。
- 数据只保存在手机本机（`localStorage`）和你自己的存储里，没有任何第三方服务器；APK 只申请了 `INTERNET` 权限。

## 打包安卓 APK

### 环境要求

| 组件 | 版本 | 说明 |
|---|---|---|
| Node.js | 22+ | Capacitor 8 要求 `>=22`（Capacitor 9 要求 24+，本项目用 8.7.2） |
| JDK | 21 | Android Studio 自带的 JBR（`C:/Program Files/Android/Android Studio/jbr`）即可，脚本会自动找 |
| Android SDK | Platform 36 + Build-Tools 36.0.0 | 可用 `sdkmanager "platforms;android-36" "build-tools/36.0.0"` 安装（`cmdline-tools/latest/bin`） |
| Gradle | 8.14.3 | 由 `android/gradle/wrapper` 自动下载（为国内网络换成了腾讯云镜像，官方地址见文件内注释） |

### 一键构建（推荐）

```bash
npm install
npm run android
```

`scripts/build-android.js` 会依次做三件事：`npx cap sync android`（把 `mobile/` 静态资源与插件配置同步进原生工程）→ `gradlew assembleDebug` → 把 APK 复制到 `dist/FloLight-android-debug.apk`。环境变量 `JAVA_HOME` / `ANDROID_HOME` 不用手动设，脚本会自动探测；设了则以你的为准。

### 正式版 APK（release 签名）

```bash
npm run android:release
```

`scripts/build-android-release.js` 会：`npx cap sync android` → `gradlew assembleRelease`（Capacitor 模板默认 `minifyEnabled false`，未签名）→ `zipalign -p -f 4` → `apksigner sign`（APK Signature Scheme v2/v3）→ 输出 `dist/FloLight-android-release.apk` 并打印证书指纹。

- **签名密钥**：`.workbuddy/keystore/floatdo-release.jks`（`.workbuddy/` 已在 .gitignore，**不会入库**；首次运行脚本会自动生成，alias `floatdo`，默认密码 `floatdo2026`，可用环境变量 `FLOATDO_KS` / `FLOATDO_KS_PASS` / `FLOATDO_KEY_ALIAS` 覆盖；生成时会把说明写到同目录 `README.txt`）。
- **务必备份这个 keystore**：以后升级 App 必须用同一个 key 签名；换 key 或删掉后，手机需先卸载旧版再安装（否则提示「应用未安装 / 签名不一致」）。
- 这是**自签名**（不是应用商店 / 付费代码签名证书）；个人与科室内部安装足够。要上架请用 Android Studio 配置正式签名。

### 手动构建 / Android Studio

```bash
npx cap sync android              # 每次改了 mobile/ 之后都要执行
cd android
./gradlew.bat assembleDebug       # Windows；macOS / Linux 用 ./gradlew
# 产物：android/app/build/outputs/apk/debug/app-debug.apk
```

也可以用 Android Studio 直接打开 `android/` 目录，点 Run，或 Build → Generate Signed App Bundle / APK（需要正式签名时）。

### 常见构建问题

- **`Cannot snapshot ... mergeDebugResources ... not a regular file`**：Gradle 增量资源合并目录偶发损坏（Windows 上被杀毒软件占用时也会出现）。重跑一次 `npm run android`，或删除 `android/app/build/intermediates/incremental` 后再跑即可（本次验证时遇到过一次，重试即通过）。
- **release 构建 `mergeReleaseResources` 报 `aapt2 ... Unexpected error during compile ... splash.png`**：aapt2 对「带全不透明 Alpha 通道的 PNG」启动图会在 release 资源编译时崩溃（debug 有时不触发）。`scripts/make_android_icons.py` 已改为输出 RGB（无 Alpha）启动图 PNG；如果替换过启动图后再次遇到，重新执行 `npm run android:icons` 再构建即可。
- **首次下载很慢**：Gradle 发行包已指向腾讯云镜像；Maven 依赖首次构建会从 Google / Maven Central 下载并缓存到 `~/.gradle`，之后构建约 30 秒。
- **`SDK location not found`**：确认 `ANDROID_HOME` 指向 SDK 目录，或在 `android/local.properties` 写入 `sdk.dir=...`（该文件不入库）。

### 改了图标 / 重新生成原生工程

- 图标、启动图由 `python scripts/make_android_icons.py` 生成（暖橙圆角方块 + 白色对勾；启动图为暖纸底色 + 居中图标；自适应图标前景是白色对勾的 vector）。
- `android/` 里的构建产物、`local.properties`、`assets/public`（同步时从 `mobile/` 复制）都在 `.gitignore` 里。如果删掉 `android/` 重新 `npx cap add android`，记得再跑一遍 `npm run android:icons` 并重新设置 `AndroidManifest.xml` 的 `usesCleartextTraffic`、`capacitor.config.json` 的 `server.cleartext`。

### 安卓壳做过的适配

- `capacitor.config.json`：启用 `CapacitorHttp`（原生网络请求，免跨域）、`server.androidScheme: "https"`、`server.cleartext: true`、`allowMixedContent: true`；
- `AndroidManifest.xml`：`android:usesCleartextTraffic="true"`，允许连 `http://192.168.x.x:5005` 这类局域网 WebDAV / MinIO；
- `@capacitor/app`：监听硬件返回键（关闭弹层 → 笔记退回待办 → 退出）；
- Service Worker 仅在浏览器 PWA 下注册；安卓壳里不再注册，避免 APK 升级后旧缓存把页面卡在上一版（PWA 的 `sw.js` 也已改成「网络优先、失败回退缓存」）；
- 应用名「浮光」、包名 `cn.floatdo.mobile`、版本 `1.0`，`minSdkVersion 24`（Android 7.0+）/ `targetSdkVersion 36`。

## PWA 方式（可选，免安装）

把 `mobile/` 部署到任意 HTTPS 静态站点，Android Chrome 打开后添加到主屏幕。浏览器直连存储服务时受 CORS 限制：

- **S3 / Cloudflare R2**：需要给存储桶加一条允许跨域的 CORS 规则，例如 Cloudflare R2 → 存储桶 → Settings → CORS Policy：

  ```json
  [
    {
      "AllowedOrigins": ["*"],
      "AllowedMethods": ["GET", "PUT", "DELETE", "HEAD"],
      "AllowedHeaders": ["*"]
    }
  ]
  ```

- **群晖 WebDAV**：DSM 的 WebDAV Server 不返回 CORS 头，浏览器里直连一般会被拦。要连群晖，请用上面的安卓 APK（原生网络请求，无跨域问题）。

## 验证状态

**已做**

- **构建**：`npm run android`（调试版）与 `npm run android:release`（正式版）均成功产出（Capacitor 8.7.2 / @capacitor/app 8.1.3 / AGP 8.13.0 / Gradle 8.14.3 / compileSdk 36 / minSdk 24）；用 `aapt2 dump badging` 核对过包名 `cn.floatdo.mobile`、应用名「浮光」、`INTERNET` 权限、`usesCleartextTraffic=true`、图标资源，以及 `assets/public` 里的手机端脚本是同步后的最新代码。
- **正式版签名**：`dist/FloLight-android-release.apk`（约 3.1 MB）经 `zipalign` + `apksigner` 签名，`apksigner verify` 返回 `Verifies`（v2 / v3 签名方案，SHA-256 指纹 `a3ee09ea…b8ce34ab`）。证书 DN 仍为 `CN=FloatDo`（沿用旧 keystore，保证已装旧版可直接覆盖升级；品牌显示名已是「浮光」）。
- **手机端界面与 WebDAV 同步**：在 390×820 的手机尺寸窗口里按真机流程实测通过 —— 添加「今天 / 明天」待办并正确分组、勾选完成、双击式点开编辑优先级；笔记新建 / 600ms 自动保存 / 置顶 / 返回列表；同步设置填 WebDAV → 测试连接「WebDAV 可读写」→ 立即同步「已上传本地改动」（云端出现 3 条待办 + 1 篇笔记）→ 模拟桌面端推送后再同步「已合并云端改动」（新任务与新笔记进入本地，本地改动保留）→ 本地新增待办后 3.5 秒自动同步到云端。截图见 `docs/screenshots/mobile-*.png`。
- **单元测试**：`mobile/core.js` 的合并 / 快照逻辑与桌面端语义一致，`test/mobile_core.test.js` 覆盖。

**未做 / 注意**

- **未在真机或 Android 模拟器上实际运行**：构建机没有连接安卓设备，也没有安装模拟器镜像；Capacitor 原生桥（`CapacitorHttp`、返回键）按官方文档接入，APK 已构建校验但未经真机启动验证。首次真机使用如遇兼容问题，请提 Issue。
- **自签名而非商店签名**：正式版 APK 用本机生成的 keystore 自签名（`.workbuddy/keystore/`，不入库），个人 / 科室侧载安装足够；要上架应用商店需用 Android Studio 配置正式签名证书。调试版 APK 仍为 debug 签名，与正式版不能互相覆盖安装。
- **没有自动更新**：`mobile/` 改动后需要重新 `npm run android:release`（或 `npm run android`）并重新安装；PWA 方式则是刷新即更新（网络优先缓存）。
