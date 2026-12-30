'use strict';

/**
 * One-command signed Android release APK:
 *   1. npx cap sync android
 *   2. gradlew assembleRelease (unsigned, minify 关闭的 Capacitor release 构建)
 *   3. zipalign + apksigner（本机 keystore：.workbuddy/keystore/floatdo-release.jks）
 *   4. 输出 dist/FloLight-android-release.apk
 *
 * 用法：
 *   npm run android:release
 *   set FLOATDO_KS_PASS=...   # 可选：自定义 keystore 密码（默认 floatdo2026，首次运行会自动生成 keystore）
 *
 * 注意：keystore 与密码只保存在本机 .workbuddy/keystore/（不入库）。以后升级 App 必须用同一个 keystore 签名，
 * 否则手机会提示「应用未安装 / 签名不一致」，需要先卸载旧版。请备份 .workbuddy/keystore/。
 */

const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT, 'android');
const KEY_DIR = path.join(ROOT, '.workbuddy', 'keystore');
const KEYSTORE = process.env.FLOATDO_KS || path.join(KEY_DIR, 'floatdo-release.jks');
const KS_PASS = process.env.FLOATDO_KS_PASS || 'floatdo2026';
const KEY_ALIAS = process.env.FLOATDO_KEY_ALIAS || 'floatdo';
const OUT_APK = path.join(ROOT, 'dist', 'FloLight-android-release.apk');

function firstExisting(list) {
  return list.find((p) => p && fs.existsSync(p)) || '';
}

function resolveJavaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(process.env.JAVA_HOME)) return process.env.JAVA_HOME;
  return firstExisting([
    'C:/Program Files/Android/Android Studio/jbr',
    'C:/Program Files/Android/Android Studio/jre',
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Android Studio', 'jbr'),
    '/Applications/Android Studio.app/Contents/jbr/Contents/Home',
  ]);
}

function resolveSdk() {
  const local = process.env.LOCALAPPDATA || process.env.HOME || '';
  return firstExisting([
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    local ? path.join(local, 'Android', 'Sdk') : '',
    path.join(process.env.HOME || '', 'Library', 'Android', 'sdk'),
    path.join(process.env.HOME || '', 'Android', 'Sdk'),
  ]);
}

function resolveBuildTools(sdk) {
  const dir = path.join(sdk, 'build-tools');
  if (!fs.existsSync(dir)) return '';
  const versions = fs.readdirSync(dir).filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort((a, b) => {
    const pa = a.split('.').map(Number);
    const pb = b.split('.').map(Number);
    return pb[0] - pa[0] || pb[1] - pa[1] || pb[2] - pa[2];
  });
  for (const v of versions) {
    const bt = path.join(dir, v);
    if (fs.existsSync(path.join(bt, 'apksigner.bat')) || fs.existsSync(path.join(bt, 'apksigner'))) return bt;
  }
  return '';
}

function run(cmd, args, opts = {}) {
  console.log(`\n> ${cmd} ${args.join(' ')}`);
  const r = spawnSync(cmd, args, { stdio: 'inherit', cwd: ROOT, shell: process.platform === 'win32', ...opts });
  if (r.status !== 0) {
    console.error(`\n[build-android-release] 失败：${cmd} 退出码 ${r.status}`);
    process.exit(r.status || 1);
  }
}

function main() {
  if (!fs.existsSync(ANDROID_DIR)) {
    console.error('[build-android-release] 找不到 android/ 工程：请先在项目根目录执行 npx cap add android');
    process.exit(1);
  }
  const javaHome = resolveJavaHome();
  const sdk = resolveSdk();
  if (!javaHome || !sdk) {
    console.error('[build-android-release] 找不到 JDK 或 Android SDK（需要 JDK 17+ 与 Android SDK Platform 36 / Build-Tools 36）。');
    process.exit(1);
  }
  const buildTools = resolveBuildTools(sdk);
  if (!buildTools) {
    console.error('[build-android-release] 找不到 build-tools（需要 zipalign 与 apksigner）。');
    process.exit(1);
  }
  const env = { ...process.env, JAVA_HOME: javaHome, ANDROID_HOME: sdk, ANDROID_SDK_ROOT: sdk };
  const exe = (name) => path.join(buildTools, process.platform === 'win32' ? `${name}.bat` : name);
  const exeRaw = (name) => path.join(buildTools, process.platform === 'win32' ? `${name}.exe` : name);

  console.log('[build-android-release] JAVA_HOME   =', javaHome);
  console.log('[build-android-release] ANDROID_HOME=', sdk);
  console.log('[build-android-release] build-tools =', buildTools);

  // 1) 可选：自动生成 keystore（只在本机 .workbuddy/keystore/，不入库）
  if (!fs.existsSync(KEYSTORE)) {
    fs.mkdirSync(path.dirname(KEYSTORE), { recursive: true });
    const keytool = path.join(javaHome, 'bin', process.platform === 'win32' ? 'keytool.exe' : 'keytool');
    run(keytool, [
      '-genkeypair', '-keystore', KEYSTORE, '-storepass', KS_PASS, '-keypass', KS_PASS, '-alias', KEY_ALIAS,
      '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10000',
      '-dname', 'CN=FloLight, OU=FloLight, O=FloLight, L=Local, ST=Local, C=CN',
    ], { env });
    fs.writeFileSync(
      path.join(path.dirname(KEYSTORE), 'README.txt'),
      `FloLight Android 发布签名密钥（仅保存在本机，切勿提交到仓库或删除）\nkeystore: ${path.basename(KEYSTORE)}\nalias: ${KEY_ALIAS}\nstorepass / keypass: ${KS_PASS}\n以后升级 App 必须用同一个 keystore 签名；删掉或更换后需先卸载旧版再安装。\n`,
      'utf8',
    );
  }

  // 2) 同步手机端资源并构建 release（未签名）
  run('npx', ['cap', 'sync', 'android'], { env });
  const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
  run(gradlew, ['assembleRelease', '--no-daemon', '--console=plain'], { cwd: ANDROID_DIR, env });

  const unsigned = path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk');
  const signedBuilt = path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
  const input = fs.existsSync(unsigned) ? unsigned : signedBuilt;
  if (!fs.existsSync(input)) {
    console.error('[build-android-release] 构建结束但没找到 release APK：' + unsigned);
    process.exit(1);
  }

  // 3) zipalign + 签名
  fs.mkdirSync(path.dirname(OUT_APK), { recursive: true });
  const aligned = path.join(KEY_DIR, 'aligned-release.apk');
  fs.mkdirSync(KEY_DIR, { recursive: true });
  if (fs.existsSync(aligned)) fs.rmSync(aligned, { force: true });
  run(exeRaw('zipalign'), ['-p', '-f', '4', input, aligned], { env });
  if (fs.existsSync(OUT_APK)) fs.rmSync(OUT_APK, { force: true });
  run(exe('apksigner'), [
    'sign', '--ks', KEYSTORE, '--ks-key-alias', KEY_ALIAS,
    '--ks-pass', `pass:${KS_PASS}`, '--key-pass', `pass:${KS_PASS}`,
    '--out', OUT_APK, aligned,
  ], { env });
  fs.rmSync(aligned, { force: true });
  const idsig = `${OUT_APK}.idsig`;
  if (fs.existsSync(idsig)) fs.rmSync(idsig, { force: true });

  run(exe('apksigner'), ['verify', '--print-certs', OUT_APK], { env });
  const mb = (fs.statSync(OUT_APK).size / 1024 / 1024).toFixed(2);
  console.log(`\n[build-android-release] 已签名 APK：${OUT_APK} (${mb} MB)`);
  console.log('[build-android-release] 安装：adb install -r dist/FloLight-android-release.apk，或把 APK 发到手机点击安装。');
  console.log(`[build-android-release] 签名密钥：${KEYSTORE}（请备份；以后升级必须用同一 keystore）`);
}

main();
