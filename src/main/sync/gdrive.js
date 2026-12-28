'use strict';

const crypto = require('node:crypto');
const { AppError } = require('../util/errors');
const { normalizeSnapshot } = require('./merge');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FILE_NAME = 'floatdo-sync.json';

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function makePkce() {
  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function buildAuthUrl({ clientId, redirectUri, codeChallenge, state, loginHint }) {
  const u = new URL(AUTH_URL);
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', SCOPE);
  u.searchParams.set('code_challenge', codeChallenge);
  u.searchParams.set('code_challenge_method', 'S256');
  u.searchParams.set('access_type', 'offline');
  u.searchParams.set('prompt', 'consent');
  u.searchParams.set('state', state);
  if (loginHint) u.searchParams.set('login_hint', loginHint);
  return u.toString();
}

async function googleTokenRequest(params, fetchImpl = fetch) {
  const body = new URLSearchParams(params);
  let res;
  try {
    res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
  } catch (err) {
    throw new AppError('无法连接到 Google 授权服务：' + (err && err.message ? err.message : err));
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* ignore */
  }
  if (!res.ok) {
    const code = data && data.error;
    const desc = (data && data.error_description) || '';
    if (code === 'invalid_grant') throw new AppError('Google 授权已失效或已被撤销，请重新授权');
    if (code === 'redirect_uri_mismatch') throw new AppError('Google 回调地址不匹配：请确认 OAuth 客户端类型是「桌面应用」，并保留默认回调地址');
    if (code === 'invalid_client') throw new AppError('Google Client ID 或 Client Secret 不正确，请检查凭据');
    throw new AppError(`Google 授权失败：${desc || code || 'HTTP ' + res.status}`);
  }
  if (typeof (data && data.expires_in) === 'number' && typeof data.obtainedAt !== 'number') {
    data.obtainedAt = Date.now();
  }
  return data;
}

function exchangeCode({ clientId, clientSecret, code, redirectUri, codeVerifier, fetchImpl }) {
  const params = {
    client_id: clientId,
    code,
    code_verifier: codeVerifier,
    grant_type: 'authorization_code',
    redirect_uri: redirectUri,
  };
  if (clientSecret) params.client_secret = clientSecret;
  return googleTokenRequest(params, fetchImpl);
}

function refreshAccessToken({ clientId, clientSecret, refreshToken, fetchImpl }) {
  const params = { client_id: clientId, refresh_token: refreshToken, grant_type: 'refresh_token' };
  if (clientSecret) params.client_secret = clientSecret;
  return googleTokenRequest(params, fetchImpl);
}

function explainGoogle(status, data, what) {
  const msg = (data && data.error && (data.error.message || data.error.status)) || '';
  if (status === 401) return new AppError(`${what}失败：Google 授权已过期，请重新授权`);
  if (status === 403 && /has not been used|is disabled|accessNotConfigured/i.test(msg)) {
    return new AppError(`${what}失败：Google Cloud 项目尚未启用 Google Drive API，请到控制台启用后重试`);
  }
  if (status === 403) return new AppError(`${what}失败：Google Drive 拒绝访问（${msg || '403'}）`);
  if (status === 404) return new AppError(`${what}失败：云端同步文件不存在或已被删除`);
  return new AppError(`${what}失败：${msg || 'Google Drive 返回 HTTP ' + status}`);
}

/**
 * Google Drive provider (Drive API v3, drive.file scope, app-created file only).
 * `tokens` is mutated in place and persisted through `onTokens`.
 */
class GoogleDriveProvider {
  constructor(settings = {}, tokens = {}, onTokens = null, fetchImpl = fetch) {
    this.clientId = String(settings.clientId || '').trim();
    this.clientSecret = String(settings.clientSecret || '');
    this.tokens = tokens || {};
    this.onTokens = onTokens;
    this.fetch = fetchImpl;
    if (!this.clientId) throw new AppError('请先填写 Google OAuth Client ID 并完成授权');
  }

  _hasAuth() {
    return !!(this.tokens.refreshToken || this.tokens.accessToken);
  }

  _ensureAuthorized() {
    if (!this._hasAuth()) throw new AppError('尚未完成 Google Drive 授权，请先点击「授权 Google Drive」');
  }

  async _validAccessToken() {
    const t = this.tokens;
    const expiresAt = (t.obtainedAt || 0) + (t.expiresIn || 0) * 1000;
    if (t.accessToken && expiresAt > Date.now() + 60 * 1000) return t.accessToken;
    if (!t.refreshToken) throw new AppError('Google 授权已过期，请重新授权');
    const data = await refreshAccessToken({
      clientId: this.clientId,
      clientSecret: this.clientSecret,
      refreshToken: t.refreshToken,
      fetchImpl: this.fetch,
    });
    t.accessToken = data.access_token;
    t.obtainedAt = Date.now();
    t.expiresIn = data.expires_in || 3600;
    if (data.refresh_token) t.refreshToken = data.refresh_token;
    if (this.onTokens) await this.onTokens({ ...t });
    return t.accessToken;
  }

  async _drive(url, opts = {}, retry = true) {
    const token = await this._validAccessToken();
    let res;
    try {
      res = await this.fetch(url, {
        ...opts,
        headers: { ...(opts.headers || {}), Authorization: `Bearer ${token}` },
      });
    } catch (err) {
      throw new AppError('无法连接到 Google Drive：' + (err && err.message ? err.message : err));
    }
    if (res.status === 401 && retry) {
      // Force refresh once, then retry.
      this.tokens.obtainedAt = 0;
      this.tokens.expiresIn = 0;
      return this._drive(url, opts, false);
    }
    return res;
  }

  async _json(res, what) {
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* ignore */
    }
    if (!res.ok) throw explainGoogle(res.status, data, what);
    return data;
  }

  async _findFile() {
    const q = encodeURIComponent(`name = '${FILE_NAME}' and trashed = false`);
    const url = `${DRIVE_API}/files?q=${q}&spaces=drive&pageSize=10&orderBy=modifiedTime%20desc&fields=${encodeURIComponent('files(id,name,modifiedTime,size)')}`;
    const res = await this._drive(url);
    const data = await this._json(res, '查找云端文件');
    const files = (data && data.files) || [];
    return files.length ? files[0] : null;
  }

  async pull() {
    this._ensureAuthorized();
    const file = await this._findFile();
    if (!file) return null;
    const res = await this._drive(`${DRIVE_API}/files/${encodeURIComponent(file.id)}?alt=media`);
    if (res.status === 404) return null;
    if (!res.ok) await this._json(res, '下载云端数据');
    const text = await res.text();
    if (!text.trim()) return null;
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AppError('云端同步文件不是有效的 JSON，可能已损坏');
    }
    const snap = normalizeSnapshot(json);
    if (!snap) throw new AppError('云端同步文件格式不正确');
    return snap;
  }

  async push(snapshot) {
    this._ensureAuthorized();
    const body = JSON.stringify(snapshot);
    let file = await this._findFile();
    if (!file) {
      const res = await this._drive(`${DRIVE_API}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ name: FILE_NAME, mimeType: 'application/json' }),
      });
      const created = await this._json(res, '创建云端文件');
      file = { id: created.id };
    }
    const up = await this._drive(`${DRIVE_UPLOAD}/files/${encodeURIComponent(file.id)}?uploadType=media`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body,
    });
    if (!up.ok) await this._json(up, '上传云端数据');
  }

  async test() {
    this._ensureAuthorized();
    const file = await this._findFile();
    return file ? `Google Drive 连接正常，云端已有同步文件（最近更新 ${file.modifiedTime || '未知'}）` : 'Google Drive 连接正常，云端还没有同步文件（首次同步会自动创建）';
  }
}

module.exports = {
  GoogleDriveProvider,
  buildAuthUrl,
  exchangeCode,
  refreshAccessToken,
  makePkce,
  SCOPE,
  FILE_NAME,
  TOKEN_URL,
  DRIVE_API,
  DRIVE_UPLOAD,
};
