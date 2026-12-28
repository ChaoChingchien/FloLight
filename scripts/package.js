'use strict';

/**
 * 打包成可直接运行的绿色版目录（免安装，双击里面的可执行文件即可）：
 *
 *   npm run package                → dist/FloatDo-win32-x64/FloatDo.exe（Windows）
 *   npm run package -- --zip       → 额外生成 dist/FloatDo-<版本>-win32-x64.zip 方便分发
 *   npm run package -- --mac       → macOS .app
 *   npm run package -- --linux     → Linux 可执行文件
 *   npm run package -- --arm64     → 指定 arm64 架构
 *
 * 国内网络下载 Electron 预编译包较慢时，可以先设置镜像：
 *   set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
 */
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { packager } = require('@electron/packager');

const ROOT = path.join(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));

const args = new Set(process.argv.slice(2));
const appName = pkg.productName || 'FloatDo';

async function main() {
  const platform = args.has('--mac') ? 'darwin' : args.has('--linux') ? 'linux' : process.platform;
  const arch = args.has('--arm64') ? 'arm64' : process.arch;
  const icon = platform === 'darwin' || platform === 'linux'
    ? path.join(ROOT, 'assets', 'icon.png')
    : path.join(ROOT, 'assets', 'icon.ico');

  const outDir = path.join(ROOT, 'dist');
  console.log(`[package] ${appName} ${pkg.version} → ${platform}-${arch}`);

  const appPaths = await packager({
    dir: ROOT,
    out: outDir,
    name: appName,
    appVersion: pkg.version,
    platform,
    arch,
    icon,
    asar: true,
    overwrite: true,
    prune: true,
    // 只带运行必需的文件，测试 / 文档 / 开发依赖 / 本地 QA 产物不进包
    ignore: [
      /^\/dist($|\/)/,
      /^\/\.qa($|\/)/,
      /^\/\.workbuddy($|\/)/,
      /^\/\.github($|\/)/,
      /^\/\.git($|\/)/,
      /^\/docs($|\/)/,
      /^\/mobile($|\/)/,
      /^\/capacitor\.config\.json$/,
      /^\/test($|\/)/,
      /^\/scripts($|\/)/,
      /^\/\.task-.*$/,
      /^\/README\.md$/,
      /^\/LICENSE$/,
      /^\/\.gitignore$/,
      /^\/package-lock\.json$/,
      // 开发依赖（Electron 运行时本体与打包工具链）不复制进 resources/app，避免白白拷贝几百 MB
      /^\/node_modules\/\.bin($|\/)/,
      /^\/node_modules\/electron($|\/)/,
      /^\/node_modules\/@electron($|\/)/,
    ],
    win32metadata: {
      CompanyName: appName,
      FileDescription: pkg.description,
      ProductName: appName,
      InternalName: appName,
      OriginalFilename: `${appName}.exe`,
    },
  });

  if (!appPaths || !appPaths.length) throw new Error('未生成任何打包产物');
  const appDir = appPaths[0];
  console.log(`[package] 产物目录：${appDir}`);

  if (args.has('--zip')) {
    const zipName = `${appName}-${pkg.version}-${platform}-${arch}.zip`;
    const zipPath = path.join(outDir, zipName);
    try {
      fs.rmSync(zipPath, { force: true });
    } catch {
      /* ignore */
    }
    if (platform === 'win32') {
      execFileSync('powershell.exe', ['-NoProfile', '-Command', `Compress-Archive -Path "${appDir}" -DestinationPath "${zipPath}" -Force`], { stdio: 'inherit' });
    } else {
      execFileSync('zip', ['-rq', zipPath, path.basename(appDir)], { cwd: outDir, stdio: 'inherit' });
    }
    console.log(`[package] 压缩包：${zipPath}`);
  }
}

main().catch((err) => {
  console.error('[package] 打包失败：', err && err.message ? err.message : err);
  process.exit(1);
});
