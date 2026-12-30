'use strict';

/**
 * QA helper: capture screenshots of FloLight's Electron windows through the Chrome DevTools Protocol.
 *
 * Usage:
 *   node scripts/qa-shot.mjs <debugPort> <outDir> <what> [--target=regex] [--bg=#5b6b80] [--eval="js"] [--name=foo]
 *   what: "widget" | "settings" | "all"
 * The Electron app must have been started with --remote-debugging-port=<debugPort>.
 */
import fs from 'node:fs';
import path from 'node:path';

const [port, outDir, what = 'all'] = process.argv.slice(2);
const arg = (name, def = null) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : def;
};
const targetArg = arg('target');
const targetRe = targetArg ? new RegExp(targetArg) : null;
const bg = arg('bg');
const evalJs = arg('eval');
const nameOverride = arg('name');
const fullPage = arg('full', '0') === '1';

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function listTargets() {
  const res = await fetch(`http://127.0.0.1:${port}/json/list`);
  return (await res.json()).filter((t) => t.type === 'page');
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let seq = 0;
    const pending = new Map();
    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          return new Promise((res, rej) => {
            const id = ++seq;
            pending.set(id, { res, rej });
            ws.send(JSON.stringify({ id, method, params }));
          });
        },
        close() {
          try {
            ws.close();
          } catch {
            /* ignore */
          }
        },
      });
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message || JSON.stringify(msg.error)));
        else res(msg.result);
      }
    });
    ws.addEventListener('error', (e) => reject(new Error('ws error ' + (e.message || ''))));
  });
}

function parseHex(hex) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, a: 1 };
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true });
  await sleep(300);
  const targets = await listTargets();
  console.log('targets:', targets.map((t) => `${t.title} :: ${t.url.split('/').slice(-2).join('/')}`).join(' | '));
  for (const t of targets) {
    const isWidget = t.url.includes('widget/index.html');
    const isSettings = t.url.includes('settings/index.html');
    if (what === 'widget' && !isWidget) continue;
    if (what === 'settings' && !isSettings) continue;
    if (targetRe && !targetRe.test(t.url) && !targetRe.test(t.title)) continue;
    const client = await connect(t.webSocketDebuggerUrl);
    try {
      await client.send('Runtime.enable');
      await client.send('Page.enable');
      try {
        await client.send('Page.bringToFront');
      } catch {
        /* window may be hidden */
      }
      if (evalJs) {
        const r = await client.send('Runtime.evaluate', { expression: evalJs, awaitPromise: true, returnByValue: true });
        console.log('eval ->', JSON.stringify(r.result && (r.result.value !== undefined ? r.result.value : r.result.description || r.result)));
        if (r.exceptionDetails) console.log('eval exception:', r.exceptionDetails.text, r.exceptionDetails.exception && r.exceptionDetails.exception.description);
        await sleep(500);
      }
      if (process.argv.includes('--evals-only')) continue;
      const color = parseHex(bg);
      if (color) {
        await client.send('Emulation.setDefaultBackgroundColorOverride', { color });
      }
      await sleep(250);
      let clip;
      if (fullPage) {
        const metrics = await client.send('Page.getLayoutMetrics');
        const cs = metrics.cssContentSize || metrics.contentSize;
        clip = { x: 0, y: 0, width: Math.ceil(cs.width), height: Math.ceil(cs.height), scale: 1 };
      }
      const shot = await Promise.race([
        client.send('Page.captureScreenshot', {
          format: 'png',
          fromSurface: true,
          captureBeyondViewport: !!fullPage,
          ...(clip ? { clip } : {}),
        }),
        sleep(180000).then(() => {
          throw new Error('captureScreenshot timed out (window hidden or occluded?)');
        }),
      ]);
      const name = nameOverride || (isWidget ? 'widget' : isSettings ? 'settings' : 'page');
      const file = path.join(outDir, `${name}.png`);
      fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
      console.log('saved', file);
    } finally {
      client.close();
    }
  }
}

main().catch((err) => {
  console.error('qa-shot failed:', err.message);
  process.exit(1);
});
