'use strict';

const http = require('node:http');
const { AppError } = require('./errors');

const PAGE_STYLE = `
  <style>
    html,body{height:100%;margin:0}
    body{display:flex;align-items:center;justify-content:center;background:#f7f5f1;color:#22201d;
      font-family:"Segoe UI","Microsoft YaHei UI",system-ui,sans-serif}
    .box{max-width:420px;padding:36px 40px;background:#fff;border-radius:20px;
      box-shadow:0 12px 40px rgba(30,20,10,.10);text-align:center}
    .mark{width:52px;height:52px;border-radius:15px;margin:0 auto 18px;display:flex;align-items:center;
      justify-content:center;background:linear-gradient(180deg,#e4693c,#c4441c);color:#fff;font-size:28px}
    h1{font-size:19px;margin:0 0 8px;font-weight:600}
    p{font-size:13.5px;line-height:1.7;color:#6f6a63;margin:6px 0}
  </style>`;

function page(title, text) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${title}</title>${PAGE_STYLE}</head>
  <body><div class="box"><div class="mark">✓</div><h1>${title}</h1><p>${text}</p></div></body></html>`;
}

/**
 * Start a one-shot loopback listener for an OAuth redirect.
 * @param {{port:number, host?:string, path?:string, timeoutMs?:number, successText?:string}} opts
 */
function startCallbackServer(opts = {}) {
  const { port, host = '127.0.0.1', path = '/callback', timeoutMs = 5 * 60 * 1000, successText = '授权已完成，可以关闭此页面并回到浮光。' } = opts;
  if (!port) return Promise.reject(new AppError('缺少回调端口'));

  return new Promise((resolveStart, rejectStart) => {
    let settle;
    const resultPromise = new Promise((resolve, reject) => {
      settle = { resolve, reject };
    });
    // Avoid unhandled rejection warnings if nobody awaits yet.
    resultPromise.catch(() => {});

    let finished = false;
    let timer = null;

    const server = http.createServer((req, res) => {
      let u;
      try {
        u = new URL(req.url, `http://${host}:${port}`);
      } catch {
        res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Bad request');
        return;
      }
      if (u.pathname !== path) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }
      const q = u.searchParams;
      const err = q.get('error');
      const code = q.get('code');
      const state = q.get('state');
      if (err) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(page('授权未完成', '授权被取消或拒绝，请回到浮光重新发起授权。'));
        finish({ error: err, errorDescription: q.get('error_description') || err });
        return;
      }
      if (!code) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(page('没有拿到授权码', '请回到浮光重新发起授权，或使用手动粘贴回调地址。'));
        finish({ error: 'missing_code', errorDescription: '回调地址里没有 code 参数' });
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(page('授权成功', successText));
      finish({ code, state, rawUrl: u.toString() });
    });

    function finish(result) {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      settle.resolve(result);
      // Give the response a moment to flush before closing.
      setTimeout(() => {
        try {
          server.close();
        } catch {
          /* ignore */
        }
      }, 150);
    }

    server.on('error', (err) => {
      if (finished) return;
      finished = true;
      if (timer) clearTimeout(timer);
      if (err && err.code === 'EADDRINUSE') {
        rejectStart(new AppError(`本地回调端口 ${port} 被占用。请关闭占用该端口的程序后重试，或把开发者后台的回调地址与设置里的端口保持一致`));
      } else {
        rejectStart(new AppError('无法启动本地回调服务：' + (err && err.message ? err.message : err)));
      }
    });

    server.listen(port, host, () => {
      timer = setTimeout(() => {
        if (finished) return;
        finished = true;
        settle.reject(new AppError('授权等待超时（5 分钟），请重新发起授权'));
        try {
          server.close();
        } catch {
          /* ignore */
        }
      }, timeoutMs);
      resolveStart({
        url: `http://${host}:${port}${path}`,
        waitForResult: () => resultPromise,
        close: () => {
          if (finished) return;
          finished = true;
          if (timer) clearTimeout(timer);
          settle.reject(new AppError('已取消授权'));
          try {
            server.close();
          } catch {
            /* ignore */
          }
        },
      });
    });
  });
}

module.exports = { startCallbackServer };
