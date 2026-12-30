'use strict';

/**
 * 打包成可直接运行的绿色版目录（免安装，双击里面的可执行文件即可）：
 *
 *   npm run package                → dist/FloLight-win32-x64/FloLight.exe（Windows）
 *   npm run package -- --zip       → 额外生成 dist/FloLight-<版本>-win32-x64.zip 方便分发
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
const appName = pkg.productName || 'FloLight';

function productionPackages() {
  // 用 npm 的 --omit=dev 依赖树算出「运行期真正需要」的包名集合；
  // 不用 packager 自带的 prune（对 scoped devDependencies 不可靠，会把 @capacitor 等打进包里）。
  const out = execFileSync('npm', ['ls', '--omit=dev', '--parseable', '--all'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32',
  });
  const set = new Set();
  for (const line of out.split(/\r?\n/)) {
    const idx = line.lastIndexOf('node_modules');
    if (idx === -1) continue;
    const segs = line.slice(idx + 'node_modules/'.length).replace(/\\/g, '/').split('/');
    if (!segs[0]) continue;
    set.add(segs[0].startsWith('@') ? `${segs[0]}/${segs[1]}` : segs[0]);
  }
  if (!set.size) throw new Error('无法计算生产依赖列表');
  return set;
}

async function main() {
  const platform = args.has('--mac') ? 'darwin' : args.has('--linux') ? 'linux' : process.platform;
  const arch = args.has('--arm64') ? 'arm64' : process.arch;
  const icon = platform === 'darwin' || platform === 'linux'
    ? path.join(ROOT, 'assets', 'icon.png')
    : path.join(ROOT, 'assets', 'icon.ico');

  const outDir = path.join(ROOT, 'dist');
  console.log(`[package] ${appName} ${pkg.version} → ${platform}-${arch}`);

  // 优先用本地缓存的 Electron 压缩包（.workbuddy/cache/electron），没有才联网下载
  const electronVersion = require(path.join(ROOT, 'node_modules', 'electron', 'package.json')).version;
  const zipDir = path.join(ROOT, '.workbuddy', 'cache', 'electron');
  const localZip = path.join(zipDir, `electron-v${electronVersion}-${platform}-${arch}.zip`);
  const useLocalZip = fs.existsSync(localZip);
  if (useLocalZip) console.log(`[package] 使用本地 Electron 运行时：${localZip}`);

  const prod = productionPackages();
  console.log(`[package] 生产依赖 ${prod.size} 个（其余 node_modules 不进包）`);

  // 精确白名单：只带 src / assets / package.json + 生产依赖；
  // android/、test/、docs/、scripts/、mobile/、.qa/ 与全部开发工具链都不进 app.asar
  const ignore = (rel) => {
    if (!rel || rel === '/') return false; // 根目录本身要保留，否则无法遍历子项
    if (/^\/(src|assets)(\/|$)/.test(rel)) return false;
    if (/^\/node_modules(\/(@[^/]+))?$/.test(rel)) return false; // node_modules / @scope 容器目录
    if (rel === '/package.json') return false;
    const m = /^\/node_modules\/(@[^/]+\/[^/]+|[^/]+)(\/|$)/.exec(rel);
    if (m) return !prod.has(m[1]);
    return true;
  };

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
    prune: false,
    ...(useLocalZip ? { electronZipDir: zipDir } : {}),
    ignore,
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
