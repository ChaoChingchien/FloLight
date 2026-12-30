#!/usr/bin/env node
/**
 * 在独立 Windows 桌面（CreateDesktopW）运行轻量版 UI 端到端验收。
 * 全程不切用户的桌面、不发 OS 键鼠事件、不关闭用户正在运行的浮光进程。
 * 需要 Go 工具链；使用 -tags liteqa 编译专用测试二进制（正式 npm run lite 不含测试代码）。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const LITE = path.join(ROOT, 'lite');
const DIST_FE = path.join(LITE, 'frontend', 'dist');
const SRC_RENDERER = path.join(ROOT, 'src', 'renderer');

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

const go = findGo();
if (!go) {
  console.error('找不到 Go 工具链（可设置 GO 环境变量指向 go.exe）');
  process.exit(1);
}

// 1. 同步前端资源（与 build-lite.js 同一套来源）
fs.cpSync(path.join(SRC_RENDERER, 'widget'), path.join(DIST_FE, 'widget'), { recursive: true });
fs.cpSync(path.join(SRC_RENDERER, 'settings'), path.join(DIST_FE, 'settings'), { recursive: true });
fs.copyFileSync(path.join(SRC_RENDERER, 'shared', 'bridge.js'), path.join(DIST_FE, 'widget', 'bridge.js'));
fs.copyFileSync(path.join(SRC_RENDERER, 'shared', 'bridge.js'), path.join(DIST_FE, 'settings', 'bridge.js'));

// 2. 编译带 liteqa 标签的测试二进制与独立桌面运行器
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flolight-qa-build-'));
const qaExe = path.join(tmpDir, 'FloLightLite-qa.exe');
const runnerExe = path.join(tmpDir, 'qa-runner.exe');

console.log('[qa:lite] 编译 liteqa 测试二进制…');
const r1 = spawnSync(go, ['build', '-tags', 'desktop,production,liteqa', '-ldflags', '-H windowsgui -s -w', '-o', qaExe, '.'], {
  cwd: LITE,
  stdio: 'inherit',
});
if (r1.status !== 0) process.exit(r1.status || 1);

console.log('[qa:lite] 编译独立桌面运行器…');
const r2 = spawnSync(go, ['build', '-o', runnerExe, path.join(__dirname, 'qa-lite', 'runner.go')], {
  stdio: 'inherit',
});
if (r2.status !== 0) process.exit(r2.status || 1);

// 3. 运行验证，证据默认写到 .workbuddy/audit/ui-fix-r5/evidence（或命令行指定目录）
const outDir = path.resolve(process.argv[2] || path.join(ROOT, '.workbuddy', 'audit', 'ui-fix-r5', 'evidence'));
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

try {
  console.log(`[qa:lite] 在独立 Windows 桌面运行端到端验证（不切桌面、不动鼠标键盘）…`);
  const r3 = spawnSync(runnerExe, [qaExe, path.join(__dirname, 'qa-lite', 'ui-e2e.js'), outDir], {
    stdio: 'inherit',
    timeout: 180000,
  });
  if (r3.status !== 0) {
    console.error(`[qa:lite] 验证未全部通过，退出码 ${r3.status}，详见 ${outDir}`);
    process.exit(r3.status || 1);
  }
  console.log(`[qa:lite] 全部通过，证据与截图位于 ${outDir}`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
