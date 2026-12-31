'use strict';

/**
 * 构建轻量版 FloLight Lite（Go + Wails v2 + 系统 WebView2，复用同一套原生 HTML/CSS/JS 界面）。
 *
 * 用法：node scripts/build-lite.js
 * 前置：安装 Go 1.26+（与 lite/go.mod 的 go 指令一致）（脚本会自动在 PATH 以及 F:/tools/go/bin、C:/Program Files/Go/bin 里找 go）。
 * 产物：lite/build/FloLightLite.exe（约 14 MB），并复制到 dist/FloLight-Lite/FloLightLite.exe。
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const LITE = path.join(ROOT, 'lite');
const DIST_FE = path.join(LITE, 'frontend', 'dist');
const SRC_RENDERER = path.join(ROOT, 'src', 'renderer');

function log(msg) {
  console.log(`[lite] ${msg}`);
}

function findGo() {
  const candidates = [
    process.env.GO,
    'go',
    'F:/tools/go/bin/go.exe',
    'C:/Program Files/Go/bin/go.exe',
    'C:/Go/bin/go.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Go', 'bin', 'go.exe'),
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      const r = spawnSync(c, ['version'], { encoding: 'utf8' });
      if (r.status === 0 && /go version/.test(r.stdout || '')) return c;
    } catch {
      /* try next */
    }
  }
  return null;
}

function copyDir(src, dst) {
  fs.rmSync(dst, { recursive: true, force: true });
  fs.mkdirSync(dst, { recursive: true });
  fs.cpSync(src, dst, { recursive: true });
}

// 1. 同步前端资源（同一套渲染层，Electron 与轻量版共用）
log('同步前端资源到 lite/frontend/dist …');
const sharedBridge = path.join(SRC_RENDERER, 'shared', 'bridge.js');
if (fs.existsSync(sharedBridge)) {
  // 同目录加载，避免不同 WebView 对 ../ 路径解析不一致
  fs.copyFileSync(sharedBridge, path.join(SRC_RENDERER, 'widget', 'bridge.js'));
  fs.copyFileSync(sharedBridge, path.join(SRC_RENDERER, 'settings', 'bridge.js'));
}
copyDir(path.join(SRC_RENDERER, 'widget'), path.join(DIST_FE, 'widget'));
copyDir(path.join(SRC_RENDERER, 'settings'), path.join(DIST_FE, 'settings'));
fs.writeFileSync(
  path.join(DIST_FE, 'index.html'),
  '<!doctype html>\n<html lang="zh-CN"><head><meta charset="utf-8" /><title>浮光</title><script>location.replace("/widget/index.html");</script></head><body></body></html>\n',
);

// 2. 找 Go 工具链
const go = findGo();
if (!go) {
  console.error('找不到 Go 工具链：请安装 Go 1.26+ 并加入 PATH（或设置环境变量 GO 指向 go.exe）。');
  process.exit(1);
}
const nowD = new Date();
const pad2 = (n) => String(n).padStart(2, '0');
const buildStamp = `${nowD.getFullYear()}${pad2(nowD.getMonth() + 1)}${pad2(nowD.getDate())}.${pad2(nowD.getHours())}${pad2(nowD.getMinutes())}`;
const ver = spawnSync(go, ['version'], { encoding: 'utf8' }).stdout.trim();
log(`使用 ${ver}`);

// 3. 编译（production 模式嵌入前端资源；-H windowsgui 去掉控制台窗口）
const outExe = path.join(LITE, 'build', 'FloLightLite.exe');
fs.mkdirSync(path.dirname(outExe), { recursive: true });
const env = { ...process.env, GOFLAGS: '' };
if (!env.GOPROXY) env.GOPROXY = 'https://proxy.golang.org,direct';
const build = spawnSync(
  go,
  ['build', '-tags', 'desktop,production', '-ldflags', `-H windowsgui -s -w -X main.buildStamp=${buildStamp}`, '-o', outExe, '.'],
  { cwd: LITE, stdio: 'inherit', env },
);
if (build.status !== 0) {
  console.error('Go 编译失败');
  process.exit(build.status || 1);
}
const size = fs.statSync(outExe).size;
log(`编译完成：${path.relative(ROOT, outExe)}（${(size / 1024 / 1024).toFixed(1)} MB）`);

// 4. 放到 dist 目录，方便直接取用
const distDir = path.join(ROOT, 'dist', 'FloLight-Lite');
fs.mkdirSync(distDir, { recursive: true });
const distExe = path.join(distDir, 'FloLightLite.exe');
try {
  fs.copyFileSync(outExe, distExe);
  log(`已复制到 ${path.relative(ROOT, distExe)}`);
} catch (err) {
  // Windows 下正在运行的 exe 被锁定：把旧 exe 改名挪开（Windows 允许重命名正在运行的映像），再写入新版
  if (err && (err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES')) {
    const parked = path.join(distDir, `FloLightLite.running-${process.pid}.exe`);
    try {
      fs.renameSync(distExe, parked);
      fs.copyFileSync(outExe, distExe);
      log(`检测到旧版正在运行（已保留运行中的旧文件为 ${path.basename(parked)}），新版已写入 ${path.relative(ROOT, distExe)}`);
    } catch (inner) {
      console.error(`目标 EXE 正在运行且重命名失败：${inner.message}`);
      process.exit(1);
    }
  } else {
    throw err;
  }
}
// 顺手清理已不再被占用的历史 parked 文件（清理失败忽略）
for (const name of fs.readdirSync(distDir)) {
  if (name.startsWith('FloLightLite.running-') && name.endsWith('.exe')) {
    try { fs.unlinkSync(path.join(distDir, name)); } catch { /* still in use */ }
  }
}
