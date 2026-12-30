'use strict';

/**
 * One-command Android debug APK build:
 *   1. npx cap sync android   (copy mobile/ assets + plugin config into the native project)
 *   2. gradlew assembleDebug  (with JDK 21 from Android Studio's bundled JBR if JAVA_HOME is unset)
 *   3. copy the APK to dist/FloLight-android-debug.apk
 *
 * Usage: npm run android
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT, 'android');
const OUT_APK = path.join(ROOT, 'dist', 'FloLight-android-debug.apk');

function firstExisting(list) {
  return list.find((p) => p && fs.existsSync(p)) || '';
}

function resolveJavaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(process.env.JAVA_HOME)) return process.env.JAVA_HOME;
  const candidates = [
    'C:/Program Files/Android/Android Studio/jbr',
    'C:/Program Files/Android/Android Studio/jre',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Android Studio', 'jbr'),
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
  ];
  return firstExisting(candidates);
}

function resolveSdk() {
  const local = process.env.LOCALAPPDATA || process.env.HOME || '';
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    local ? path.join(local, 'Android', 'Sdk') : '',
    path.join(process.env.HOME || '', 'Library', 'Android', 'sdk'),
    path.join(process.env.HOME || '', 'Android', 'Sdk'),
  ];
  return firstExisting(candidates);
}

function run(cmd, args, opts = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: ROOT, shell: process.platform === 'win32', ...opts });
  if (r.status !== 0) {
    console.error(`\n[build-android] 失败：${cmd} 退出码 ${r.status}`);
    process.exit(r.status || 1);
  }
}

function main() {
  if (!fs.existsSync(ANDROID_DIR)) {
    console.error('[build-android] 找不到 android/ 工程：请先在项目根目录执行 npx cap add android');
    process.exit(1);
  }
  const javaHome = resolveJavaHome();
  const sdk = resolveSdk();
  if (!javaHome) {
    console.error('[build-android] 找不到 JDK（需要 JDK 17+）。请安装 Android Studio，或设置 JAVA_HOME 后重试。');
    process.exit(1);
  }
  if (!sdk) {
    console.error('[build-android] 找不到 Android SDK。请安装 Android Studio，或设置 ANDROID_HOME 后重试。');
    process.exit(1);
  }
  const env = { ...process.env, JAVA_HOME: javaHome, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk };
  console.log('[build-android] JAVA_HOME   =', javaHome);
  console.log('[build-android] ANDROID_HOME=', sdk);

  run('npx', ['cap', 'sync', 'android'], { env });
  const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
  run(gradlew, ['assembleDebug', '--no-daemon', '--console=plain'], { cwd: ANDROID_DIR, env });

  const apk = path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
  if (!fs.existsSync(apk)) {
    console.error('[build-android] 构建结束但没找到 APK：' + apk);
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(OUT_APK), { recursive: true });
  fs.copyFileSync(apk, OUT_APK);
  const mb = (fs.statSync(OUT_APK).size / 1024 / 1024).toFixed(2);
  console.log(`\n[build-android] APK 已生成：${OUT_APK} (${mb} MB)`);
  console.log('[build-android] 安装到手机：adb install -r dist/FloLight-android-debug.apk，或把 APK 发到手机点击安装。');
}

main();
