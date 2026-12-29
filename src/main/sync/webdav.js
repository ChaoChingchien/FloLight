'use strict';

const { request } = require('../util/http');
const { AppError } = require('../util/errors');
const { normalizeSnapshot } = require('./merge');

function encodePath(p) {
  return p
    .split('/')
    .filter((seg) => seg.length > 0)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function parseJson(res, what) {
  const ct = String(res.headers['content-type'] || '');
  if (!res.text || (!/json/i.test(ct) && !/^\s*[[{]/.test(res.text))) {
    throw new AppError(`${what}返回的不是 JSON（HTTP ${res.status}），请检查地址是否指向 WebDAV 服务`);
  }
  try {
    return JSON.parse(res.text);
  } catch {
    throw new AppError(`${what}返回的 JSON 无法解析，文件可能已损坏`);
  }
}

function explain(status, what) {
  if (status === 401) return new AppError(`${what}失败：WebDAV 认证失败，请检查用户名或密码（群晖请使用 DSM 账号密码）`);
  if (status === 403) return new AppError(`${what}失败：没有权限访问该路径（HTTP 403），请检查账号对目标文件夹的读写权限`);
  if (status === 404) return new AppError(`${what}失败：路径不存在（HTTP 404），请检查远程路径`);
  if (status === 409) return new AppError(`${what}失败：上级目录不存在且无法创建（HTTP 409），请先在群晖上建好文件夹，或换一个远程路径`);
  if (status === 507) return new AppError(`${what}失败：服务器存储空间不足（HTTP 507）`);
  return new AppError(`${what}失败：服务器返回 HTTP ${status}`);
}

/**
 * WebDAV provider — works with Synology WebDAV Server (port 5005/5006),
 * 坚果云, Nextcloud, Alist and most NAS boxes.
 */
class WebDAVProvider {
  constructor(settings = {}) {
    this.baseUrl = String(settings.url || '').trim().replace(/\/+$/, '');
    this.username = String(settings.username || '');
    this.password = String(settings.password || '');
    this.path = '/' + String(settings.remotePath || '/floatdo/floatdo-sync.json').trim().replace(/^\/+/, '');
    this.allowSelfSigned = !!settings.allowSelfSigned;
    this.timeoutMs = 20000;
    if (!/^https?:\/\//i.test(this.baseUrl)) {
      throw new AppError('请填写 WebDAV 地址，例如 http://192.168.1.10:5005 或 https://nas.example.com:5006');
    }
    if (this.path === '/' || !this.path) throw new AppError('请填写远程文件路径，例如 /home/floatdo/floatdo-sync.json');
  }

  _urlFor(segs) {
    return `${this.baseUrl}/${segs.map((s) => encodeURIComponent(s)).join('/')}`;
  }

  get fileUrl() {
    return `${this.baseUrl}${this.path.split('/').map((s) => encodeURIComponent(s)).join('/')}`;
  }

  _authHeader() {
    if (!this.username && !this.password) return {};
    return { Authorization: 'Basic ' + Buffer.from(`${this.username}:${this.password}`, 'utf8').toString('base64') };
  }

  async _req(method, url, headers = {}, body = null) {
    return request(url, {
      method,
      headers: { ...this._authHeader(), ...headers },
      body,
      timeoutMs: this.timeoutMs,
      allowSelfSigned: this.allowSelfSigned,
    });
  }

  async _ensureParents() {
    const segs = this.path.split('/').filter(Boolean);
    segs.pop(); // file name
    let acc = '';
    for (const seg of segs) {
      acc += '/' + seg;
      const url = `${this.baseUrl}${acc.split('/').map((s) => encodeURIComponent(s)).join('/')}`;
      const res = await this._req('MKCOL', url);
      // 201 created, 405 already exists, 301 (trailing slash redirect), 200 ok — all fine.
      if (![200, 201, 204, 301, 302, 405].includes(res.status)) {
        if ([401, 403].includes(res.status)) throw explain(res.status, '创建远程目录');
        // Other statuses: continue and let PUT report the real problem.
      }
    }
  }

  async pull() {
    const res = await this._req('GET', this.fileUrl, { 'Cache-Control': 'no-cache' });
    if (res.status === 404) return null;
    if (res.status === 200) {
      if (!res.text.trim()) return null;
      let json;
      try {
        json = JSON.parse(res.text);
      } catch {
        if (/<html/i.test(res.text)) throw new AppError('服务器返回了网页而不是同步文件，请检查地址与远程路径是否正确');
        throw new AppError('云端同步文件不是有效的 JSON，可能已损坏');
      }
      if (this.rawSnapshot) {
        if (!json || typeof json !== 'object') throw new AppError('云端同步文件格式不正确');
        return json;
      }
      const snap = normalizeSnapshot(json);
      if (!snap) throw new AppError('云端同步文件格式不正确');
      return snap;
    }
    throw explain(res.status, '读取云端数据');
  }

  async push(snapshot) {
    await this._ensureParents();
    const res = await this._req(
      'PUT',
      this.fileUrl,
      { 'Content-Type': 'application/json; charset=utf-8' },
      JSON.stringify(snapshot),
    );
    if (![200, 201, 204].includes(res.status)) throw explain(res.status, '上传云端数据');
  }

  async test() {
    const probeSegs = this.path.split('/').filter(Boolean);
    probeSegs.pop();
    probeSegs.push(`.floatdo-probe-${Date.now()}.json`);
    const probeUrl = this._urlFor(probeSegs);
    await this._ensureParents();
    const put = await this._req('PUT', probeUrl, { 'Content-Type': 'application/json' }, '{"probe":1}');
    if (![200, 201, 204].includes(put.status)) throw explain(put.status, '写入测试文件');
    const get = await this._req('GET', probeUrl, { 'Cache-Control': 'no-cache' });
    if (get.status !== 200) throw explain(get.status, '读回测试文件');
    await this._req('DELETE', probeUrl);
    return `WebDAV 连接正常，目标文件：${this.path}`;
  }
}

module.exports = { WebDAVProvider, encodePath };
