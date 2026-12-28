'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  GoogleDriveProvider, buildAuthUrl, exchangeCode, makePkce, FILE_NAME,
} = require('../src/main/sync/gdrive');
const { buildSnapshot } = require('../src/main/sync/merge');

const SNAP = buildSnapshot([{ id: 'a', title: '写周报', createdAt: 1, updatedAt: 2 }], 999);

test('buildAuthUrl and PKCE', () => {
  const { verifier, challenge } = makePkce();
  assert.ok(verifier.length >= 40);
  assert.ok(challenge.length >= 40);
  assert.notEqual(verifier, challenge);
  const u = new URL(buildAuthUrl({ clientId: 'cid', redirectUri: 'http://127.0.0.1:53683/callback', codeChallenge: challenge, state: 's1' }));
  assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(u.searchParams.get('client_id'), 'cid');
  assert.equal(u.searchParams.get('response_type'), 'code');
  assert.equal(u.searchParams.get('scope'), 'https://www.googleapis.com/auth/drive.file');
  assert.equal(u.searchParams.get('code_challenge'), challenge);
  assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
  assert.equal(u.searchParams.get('access_type'), 'offline');
  assert.equal(u.searchParams.get('state'), 's1');
  assert.equal(u.searchParams.get('redirect_uri'), 'http://127.0.0.1:53683/callback');
});

test('exchangeCode sends PKCE verifier and surfaces Google errors', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ access_token: 'at', refresh_token: 'rt', expires_in: 3600 }), { status: 200 });
  };
  const data = await exchangeCode({ clientId: 'cid', clientSecret: 'sec', code: 'C', redirectUri: 'http://127.0.0.1:53683/callback', codeVerifier: 'ver', fetchImpl });
  assert.equal(data.refresh_token, 'rt');
  const body = new URLSearchParams(calls[0].init.body);
  assert.equal(body.get('code_verifier'), 'ver');
  assert.equal(body.get('client_secret'), 'sec');
  assert.equal(calls[0].url, 'https://oauth2.googleapis.com/token');
  await assert.rejects(
    () => exchangeCode({ clientId: 'c', clientSecret: 's', code: 'x', redirectUri: 'r', codeVerifier: 'v', fetchImpl: async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }) }),
    /授权已失效或已被撤销/,
  );
});

function makeDriveEnv() {
  const env = { files: [], seq: 0, calls: [], tokenCalls: 0, failNext: 0 };
  env.fetch = async (url, init = {}) => {
    const method = init.method || 'GET';
    env.calls.push({ url, method, headers: init.headers || {}, body: init.body });
    if (url === 'https://oauth2.googleapis.com/token') {
      env.tokenCalls++;
      const params = new URLSearchParams(init.body);
      if (params.get('grant_type') !== 'refresh_token') return new Response(JSON.stringify({ error: 'invalid_request' }), { status: 400 });
      return new Response(JSON.stringify({ access_token: 'fresh-at-' + env.tokenCalls, expires_in: 3600 }), { status: 200 });
    }
    if (env.failNext > 0) {
      env.failNext--;
      return new Response(JSON.stringify({ error: { message: 'Invalid Credentials' } }), { status: 401 });
    }
    const u = new URL(url);
    if (u.pathname === '/drive/v3/files' && method === 'GET') {
      return new Response(JSON.stringify({ files: env.files.map((f) => ({ id: f.id, name: f.name, modifiedTime: '2026-12-29T00:00:00Z' })) }), { status: 200 });
    }
    if (u.pathname === '/drive/v3/files' && method === 'POST') {
      const meta = JSON.parse(init.body);
      const f = { id: 'f' + ++env.seq, name: meta.name, content: '' };
      env.files.push(f);
      return new Response(JSON.stringify({ id: f.id }), { status: 200 });
    }
    const mUpload = u.pathname.match(/^\/upload\/drive\/v3\/files\/(.+)$/);
    if (mUpload && method === 'PATCH') {
      const f = env.files.find((x) => x.id === mUpload[1]);
      if (!f) return new Response(JSON.stringify({ error: { message: 'File not found' } }), { status: 404 });
      f.content = init.body;
      return new Response(JSON.stringify({ id: f.id }), { status: 200 });
    }
    const mGet = u.pathname.match(/^\/drive\/v3\/files\/(.+)$/);
    if (mGet && method === 'GET') {
      const f = env.files.find((x) => x.id === mGet[1]);
      if (!f) return new Response(JSON.stringify({ error: { message: 'File not found' } }), { status: 404 });
      return new Response(f.content, { status: 200 });
    }
    return new Response(JSON.stringify({ error: { message: 'unexpected ' + method + ' ' + url } }), { status: 500 });
  };
  return env;
}

test('GoogleDriveProvider: refresh, push creates & updates, pull, test', async () => {
  const env = makeDriveEnv();
  const saved = [];
  const tokens = { accessToken: 'expired', refreshToken: 'rt', obtainedAt: 0, expiresIn: 3600 };
  const p = new GoogleDriveProvider({ clientId: 'cid', clientSecret: 'sec' }, tokens, async (t) => saved.push(t), env.fetch);

  assert.equal(await p.pull(), null);
  assert.equal(env.tokenCalls, 1);
  assert.equal(tokens.accessToken, 'fresh-at-1');

  await p.push(SNAP);
  assert.equal(env.files.length, 1);
  assert.equal(env.files[0].name, FILE_NAME);
  assert.equal(JSON.parse(env.files[0].content).tasks[0].title, '写周报');
  const listCall = env.calls.find((c) => c.url.includes('/drive/v3/files?'));
  assert.equal(listCall.headers.Authorization, 'Bearer fresh-at-1');
  assert.match(decodeURIComponent(listCall.url), /name = 'floatdo-sync.json' and trashed = false/);

  // second push updates the existing file instead of creating another one
  await p.push(buildSnapshot([{ id: 'a', title: '写周报 v2', createdAt: 1, updatedAt: 5 }], 1000));
  assert.equal(env.files.length, 1);
  const back = await p.pull();
  assert.equal(back.tasks[0].title, '写周报 v2');

  // valid token (not expired now) must not trigger another refresh
  const tokenCallsBefore = env.tokenCalls;
  const msg = await p.test();
  assert.match(msg, /云端已有同步文件/);
  assert.equal(env.tokenCalls, tokenCallsBefore);
});

test('GoogleDriveProvider: retries once after 401 by refreshing token', async () => {
  const env = makeDriveEnv();
  const tokens = { accessToken: 'stale', refreshToken: 'rt', obtainedAt: Date.now(), expiresIn: 3600 };
  const p = new GoogleDriveProvider({ clientId: 'cid' }, tokens, async () => {}, env.fetch);
  env.failNext = 1;
  assert.equal(await p.pull(), null);
  assert.equal(env.tokenCalls, 1);
  assert.equal(tokens.accessToken, 'fresh-at-1');
});

test('GoogleDriveProvider: unauthenticated guard and API error messages', async () => {
  const env = makeDriveEnv();
  const p = new GoogleDriveProvider({ clientId: 'cid' }, {}, null, env.fetch);
  await assert.rejects(() => p.pull(), /尚未完成 Google Drive 授权/);
  assert.throws(() => new GoogleDriveProvider({}, {}, null, env.fetch), /Client ID/);

  const env2 = makeDriveEnv();
  env2.fetch = async (url) => {
    if (url.includes('oauth2')) return new Response(JSON.stringify({ access_token: 'x', expires_in: 3600 }), { status: 200 });
    return new Response(JSON.stringify({ error: { message: 'Google Drive API has not been used in project 123 before or it is disabled' } }), { status: 403 });
  };
  const p2 = new GoogleDriveProvider({ clientId: 'cid' }, { accessToken: 'a', refreshToken: 'r', obtainedAt: Date.now(), expiresIn: 3600 }, null, env2.fetch);
  await assert.rejects(() => p2.pull(), /尚未启用 Google Drive API/);
});
