'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { DidaClient, DidaApiError, regionInfo } = require('../src/main/dida/client');
const { fetchAllDida } = require('../src/main/dida/pull');
const { buildAuthorizeUrl, exchangeCode } = require('../src/main/dida/oauth');
const { startCallbackServer } = require('../src/main/util/callback-server');
const http = require('node:http');
const net = require('node:net');

function fakeFetch(handler) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    const r = await handler(String(url), init);
    return new Response(r.body === undefined ? '' : JSON.stringify(r.body), { status: r.status || 200, headers: r.headers || { 'content-type': 'application/json' } });
  };
  fn.calls = calls;
  return fn;
}

test('region endpoints', () => {
  assert.equal(regionInfo('cn').apiBase, 'https://api.dida365.com/open/v1');
  assert.equal(regionInfo('cn').authBase, 'https://dida365.com');
  assert.equal(regionInfo('intl').apiBase, 'https://api.ticktick.com/open/v1');
  assert.equal(regionInfo('intl').authBase, 'https://ticktick.com');
  assert.equal(regionInfo('nope').apiBase, regionInfo('cn').apiBase);
});

test('client sends bearer token and encoded project/task ids', async () => {
  const f = fakeFetch((url, init) => {
    if (url.endsWith('/project')) return { body: [{ id: 'p1', name: '工作' }] };
    if (url.includes('/data')) return { body: { tasks: [] } };
    if (url.endsWith('/complete')) return { status: 200, body: '' };
    return { status: 404, body: { errorCode: 'not_found' } };
  });
  const c = new DidaClient({ region: 'cn', accessToken: 'tok123', fetchImpl: f });
  const projects = await c.listProjects();
  assert.equal(projects.length, 1);
  await c.getProjectData('p/1');
  await c.completeTask('p 1', 't/2');
  assert.equal(f.calls[0].url, 'https://api.dida365.com/open/v1/project');
  assert.equal(f.calls[0].headers.Authorization, 'Bearer tok123');
  assert.equal(f.calls[1].url, 'https://api.dida365.com/open/v1/project/p%2F1/data');
  assert.equal(f.calls[2].method, 'POST');
  assert.equal(f.calls[2].url, 'https://api.dida365.com/open/v1/project/p%201/task/t%2F2/complete');
});

test('client error mapping: 401, rate limit, 404, network', async () => {
  const mk = (status, body) => new DidaClient({ accessToken: 't', fetchImpl: fakeFetch(() => ({ status, body })) });
  await assert.rejects(() => mk(401, { errorCode: 'unauthorized' }).listProjects(), (e) => e instanceof DidaApiError && e.status === 401 && /过期|撤销/.test(e.message));
  await assert.rejects(() => mk(500, { errorCode: 'exceed_query_limit' }).listProjects(), (e) => e.code === 'exceed_query_limit' && /限流/.test(e.message));
  await assert.rejects(() => mk(404, {}).getProjectData('x'), (e) => e.status === 404);
  const netErr = new DidaClient({ accessToken: 't', fetchImpl: async () => { throw Object.assign(new Error('boom'), { code: 'ECONNREFUSED' }); } });
  await assert.rejects(() => netErr.listProjects(), (e) => e.status === 0 && /无法连接/.test(e.message));
  const noToken = new DidaClient({ accessToken: '' });
  await assert.rejects(() => noToken.listProjects(), (e) => e.status === 401 && /尚未连接/.test(e.message));
});

test('buildAuthorizeUrl includes all OAuth params', () => {
  const url = new URL(buildAuthorizeUrl({ region: 'cn', clientId: 'cid', redirectUri: 'http://127.0.0.1:53682/callback', state: 'st' }));
  assert.equal(url.origin + url.pathname, 'https://dida365.com/oauth/authorize');
  assert.equal(url.searchParams.get('scope'), 'tasks:read tasks:write');
  assert.equal(url.searchParams.get('client_id'), 'cid');
  assert.equal(url.searchParams.get('state'), 'st');
  assert.equal(url.searchParams.get('redirect_uri'), 'http://127.0.0.1:53682/callback');
  assert.equal(url.searchParams.get('response_type'), 'code');
  const intl = new URL(buildAuthorizeUrl({ region: 'intl', clientId: 'c', redirectUri: 'http://127.0.0.1:1/cb', state: 's' }));
  assert.equal(intl.origin, 'https://ticktick.com');
});

test('exchangeCode posts form body with Basic auth and parses token', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify({ access_token: 'at', token_type: 'bearer', expires_in: 15552000 }), { status: 200 });
  };
  const data = await exchangeCode({ region: 'intl', clientId: 'cid', clientSecret: 'sec', code: 'CODE', redirectUri: 'http://127.0.0.1:53682/callback', fetchImpl });
  assert.equal(data.access_token, 'at');
  assert.equal(calls[0].url, 'https://ticktick.com/oauth/token');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.Authorization, 'Basic ' + Buffer.from('cid:sec').toString('base64'));
  const body = new URLSearchParams(calls[0].init.body);
  assert.equal(body.get('code'), 'CODE');
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(body.get('redirect_uri'), 'http://127.0.0.1:53682/callback');
  await assert.rejects(
    () => exchangeCode({ region: 'cn', clientId: 'c', clientSecret: 's', code: 'x', redirectUri: 'r', fetchImpl: async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 }) }),
    /授权码无效/,
  );
});

test('fetchAllDida pulls projects + inbox, skips NOTE projects/closed/done notes', async () => {
  const mockClient = {
    async listProjects() {
      return [
        { id: 'p1', name: '工作', color: '#111', kind: 'TASK' },
        { id: 'note1', name: '笔记', kind: 'NOTE' },
        { id: 'closed', name: '归档', closed: true },
        { id: 'p2', name: '生活', color: '#222' },
        { id: 'p3', name: '无权限', color: '#333' },
      ];
    },
    async getProjectData(id) {
      if (id === 'p3') throw new DidaApiError(403, 'forbidden', 'no');
      if (id === 'p1') return { tasks: [{ id: 't1', title: 'A', projectId: 'p1' }, { id: 't2', title: 'done', projectId: 'p1', status: 2 }, { id: 't3', title: 'note', projectId: 'p1', kind: 'NOTE' }] };
      return { tasks: [{ id: 't4', title: 'B', projectId: 'p2' }] };
    },
    async getInboxData() {
      return { project: { id: 'inbox-42' }, tasks: [{ id: 'i1', title: '收集', projectId: 'inbox-42' }] };
    },
  };
  const res = await fetchAllDida(mockClient, { spacingMs: 0 });
  assert.deepEqual(res.lists.map((l) => l.id), ['inbox', 'p1', 'p2']);
  assert.deepEqual(res.tasks.map((t) => t.id).sort(), ['dida:i1', 'dida:t1', 'dida:t4']);
  const inboxTask = res.tasks.find((t) => t.id === 'dida:i1');
  assert.equal(inboxTask.listId, 'inbox');
  assert.equal(inboxTask.listName, '收集箱');
  assert.equal(inboxTask.remoteProjectId, 'inbox-42');
});

test('fetchAllDida tolerates missing inbox endpoint and maps 401 from projects', async () => {
  const client = {
    listProjects: async () => [{ id: 'p1', name: 'W' }],
    getProjectData: async () => ({ tasks: [] }),
    getInboxData: async () => { throw new DidaApiError(404, 'nf', 'no'); },
  };
  const res = await fetchAllDida(client, { spacingMs: 0 });
  assert.equal(res.tasks.length, 0);
  assert.equal(res.lists.length, 1);

  const unauth = { listProjects: async () => { throw new DidaApiError(401, 'unauthorized', 'x'); }, getProjectData: async () => ({ tasks: [] }) };
  await assert.rejects(() => fetchAllDida(unauth, { spacingMs: 0 }), (e) => e.status === 401);
});

function freePort() {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => resolve(p));
    });
  });
}

test('callback server captures code and responds with an HTML page', async () => {
  const port = await freePort();
  const srv = await startCallbackServer({ port, timeoutMs: 5000 });
  assert.equal(srv.url, `http://127.0.0.1:${port}/callback`);
  const wait = srv.waitForResult();
  const res = await fetch(`http://127.0.0.1:${port}/callback?code=ABC123&state=st1`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.match(html, /授权成功/);
  const result = await wait;
  assert.equal(result.code, 'ABC123');
  assert.equal(result.state, 'st1');
});

test('callback server reports OAuth errors and handles cancellation', async () => {
  const p1 = await freePort();
  const s1 = await startCallbackServer({ port: p1, timeoutMs: 5000 });
  const w1 = s1.waitForResult();
  await fetch(`http://127.0.0.1:${p1}/callback?error=access_denied&error_description=user%20denied`);
  const r1 = await w1;
  assert.equal(r1.error, 'access_denied');
  assert.equal(r1.errorDescription, 'user denied');

  const p2 = await freePort();
  const s2 = await startCallbackServer({ port: p2, timeoutMs: 5000 });
  const w2 = s2.waitForResult();
  s2.close();
  await assert.rejects(() => w2, /已取消授权/);
});
