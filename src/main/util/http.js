'use strict';

const http = require('node:http');
const https = require('node:https');
const { AppError } = require('./errors');

/**
 * Minimal HTTP(S) request helper with redirects, timeout and optional
 * self-signed certificate tolerance. Used by the WebDAV provider.
 *
 * @returns {Promise<{status:number, headers:object, body:Buffer, text:string}>}
 */
function request(urlStr, options = {}) {
  const {
    method = 'GET',
    headers = {},
    body = null,
    timeoutMs = 20000,
    allowSelfSigned = false,
    maxRedirects = 4,
  } = options;

  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(urlStr);
    } catch {
      reject(new AppError('地址格式不正确：' + urlStr));
      return;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      reject(new AppError('仅支持 http/https 地址'));
      return;
    }
    const lib = u.protocol === 'https:' ? https : http;
    const finalHeaders = { ...headers };
    let payload = null;
    if (body !== null && body !== undefined && method !== 'GET' && method !== 'HEAD') {
      payload = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
      finalHeaders['Content-Length'] = payload.length;
    }
    const opts = {
      method,
      headers: finalHeaders,
      timeout: timeoutMs,
    };
    if (u.protocol === 'https:') opts.rejectUnauthorized = !allowSelfSigned;

    const req = lib.request(u, opts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const loc = res.headers.location;
        if ([301, 302, 303, 307, 308].includes(res.statusCode) && loc && maxRedirects > 0) {
          let nextUrl;
          try {
            nextUrl = new URL(loc, u);
          } catch {
            resolve({ status: res.statusCode, headers: res.headers, body: buf, text: buf.toString('utf8') });
            return;
          }
          const nextHeaders = { ...headers };
          if (nextUrl.origin !== u.origin) {
            for (const k of Object.keys(nextHeaders)) {
              if (/^authorization$/i.test(k)) delete nextHeaders[k];
            }
          }
          const nextMethod = res.statusCode === 303 ? 'GET' : method;
          request(nextUrl.toString(), {
            method: nextMethod,
            headers: nextHeaders,
            body: nextMethod === 'GET' || nextMethod === 'HEAD' ? null : body,
            timeoutMs,
            allowSelfSigned,
            maxRedirects: maxRedirects - 1,
          }).then(resolve, reject);
          return;
        }
        resolve({ status: res.statusCode, headers: res.headers, body: buf, text: buf.toString('utf8') });
      });
    });
    req.on('timeout', () => {
      const e = new Error('request timeout');
      e.code = 'ETIMEDOUT';
      req.destroy(e);
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

module.exports = { request };
