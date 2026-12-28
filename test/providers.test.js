'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FolderProvider, FILE_NAME } = require('../src/main/sync/folder');
const { WebDAVProvider } = require('../src/main/sync/webdav');
const { S3Provider } = require('../src/main/sync/s3');
const { buildSnapshot } = require('../src/main/sync/merge');

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

const SNAP = buildSnapshot(
  [{ id: 'a', title: '写周报', createdAt: 1, updatedAt: 2, order: 1 }],
  123456789,
);

test('FolderProvider: test, missing file, push/pull roundtrip, corrupted file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floatdo-folder-'));
  const p = new FolderProvider({ dir: path.join(dir, 'sync') });
  const msg = await p.test();
  assert.match(msg, /可读写/);
  assert.equal(await p.pull(), null);
  await p.push(SNAP);
  assert.ok(fs.existsSync(path.join(dir, 'sync', FILE_NAME)));
  const back = await p.pull();
  assert.equal(back.tasks[0].title, '写周报');
  assert.equal(back.tasks[0].id, 'a');

  fs.writeFileSync(path.join(dir, 'sync', FILE_NAME), '{broken json');
  await assert.rejects(() => p.pull(), /不是有效的 JSON/);
  fs.writeFileSync(path.join(dir, 'sync', FILE_NAME), JSON.stringify({ hello: 1 }));
  await assert.rejects(() => p.pull(), /格式不正确/);
  fs.rmSync(dir, { recursive: true, force: true });
  assert.throws(() => new FolderProvider({ dir: '' }), /同步文件夹/);
});

async function startDav(opts = {}) {
  const { username = 'alice', password = 'secret' } = opts;
  const files = new Map();
  const dirs = new Set(['/']);
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://local');
    const p = decodeURIComponent(url.pathname);
    requests.push({ method: req.method, path: p });
    const expected = 'Basic ' + Buffer.from(`${username}:${password}`).toString('base64');
    if (req.headers.authorization !== expected) {
      res.writeHead(401);
      res.end();
      return;
    }
    if (req.method === 'MKCOL') {
      if (dirs.has(p)) {
        res.writeHead(405);
        res.end();
      } else {
        dirs.add(p);
        res.writeHead(201);
        res.end();
      }
      return;
    }
    if (req.method === 'PUT') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        files.set(p, Buffer.concat(chunks).toString('utf8'));
        res.writeHead(201);
        res.end();
      });
      return;
    }
    if (req.method === 'GET') {
      if (files.has(p)) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(files.get(p));
      } else {
        res.writeHead(404);
        res.end();
      }
      return;
    }
    if (req.method === 'DELETE') {
      files.delete(p);
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(405);
    res.end();
  });
  const port = await listen(server);
  return { server, files, dirs, requests, base: `http://127.0.0.1:${port}` };
}

test('WebDAVProvider: creates dirs, pushes, pulls and cleans up probe file', async () => {
  const dav = await startDav();
  try {
    const p = new WebDAVProvider({
      url: dav.base + '/', username: 'alice', password: 'secret', remotePath: '/home/floatdo/floatdo-sync.json',
    });
    assert.equal(await p.pull(), null);
    const msg = await p.test();
    assert.match(msg, /WebDAV 连接正常/);
    assert.ok(dav.dirs.has('/home') && dav.dirs.has('/home/floatdo'));
    // probe file cleaned up
    assert.deepEqual([...dav.files.keys()].filter((k) => k.includes('probe')), []);

    await p.push(SNAP);
    assert.ok(dav.files.has('/home/floatdo/floatdo-sync.json'));
    const back = await p.pull();
    assert.equal(back.tasks[0].title, '写周报');
    const put = dav.requests.filter((r) => r.method === 'PUT').find((r) => r.path === '/home/floatdo/floatdo-sync.json');
    assert.ok(put, 'sync file PUT should target the configured remote path');
  } finally {
    dav.server.close();
  }
});

test('WebDAVProvider: auth failure, 404 path handling, HTML response guard, validation', async () => {
  const dav = await startDav();
  try {
    const bad = new WebDAVProvider({ url: dav.base, username: 'alice', password: 'wrong', remotePath: '/x/y.json' });
    await assert.rejects(() => bad.pull(), /认证失败/);
    await assert.rejects(() => bad.test(), /认证失败/);

    const good = new WebDAVProvider({ url: dav.base, username: 'alice', password: 'secret', remotePath: '/x/y.json' });
    await good.test(); // creates /x
    dav.files.set('/x/y.json', '<html>login page</html>');
    await assert.rejects(() => good.pull(), /网页而不是同步文件/);

    assert.throws(() => new WebDAVProvider({ url: '', username: 'a', password: 'b' }), /WebDAV 地址/);
    assert.throws(() => new WebDAVProvider({ url: 'ftp://x', username: 'a', password: 'b' }), /WebDAV 地址/);
  } finally {
    dav.server.close();
  }
});

async function startFakeS3() {
  const objects = new Map();
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://local');
    const p = decodeURIComponent(url.pathname);
    requests.push({ method: req.method, path: p });
    const [, bucket, ...rest] = p.split('/');
    const key = rest.join('/');
    if (bucket === 'missing') {
      res.writeHead(404, { 'Content-Type': 'application/xml' });
      res.end('<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchBucket</Code><Message>The specified bucket does not exist</Message><BucketName>missing</BucketName><RequestId>r</RequestId></Error>');
      return;
    }
    if (req.method === 'PUT') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        objects.set(`${bucket}/${key}`, { body: Buffer.concat(chunks), type: req.headers['content-type'] || '' });
        res.writeHead(200, { ETag: '"abc"' });
        res.end();
      });
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const obj = objects.get(`${bucket}/${key}`);
      if (!obj) {
        res.writeHead(404, { 'Content-Type': 'application/xml' });
        res.end('<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code><Message>The specified key does not exist.</Message><Key>' + key + '</Key><RequestId>r</RequestId></Error>');
        return;
      }
      res.writeHead(200, { 'Content-Type': obj.type || 'application/json', 'Content-Length': obj.body.length, ETag: '"abc"' });
      res.end(req.method === 'GET' ? obj.body : undefined);
      return;
    }
    if (req.method === 'DELETE') {
      objects.delete(`${bucket}/${key}`);
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(405);
    res.end();
  });
  const port = await listen(server);
  return { server, objects, requests, base: `http://127.0.0.1:${port}` };
}

test('S3Provider: validation errors', () => {
  assert.throws(() => new S3Provider({ bucket: '', accessKeyId: 'a', secretKey: 'b' }), /存储桶/);
  assert.throws(() => new S3Provider({ bucket: 'b', accessKeyId: '', secretKey: '' }), /Access Key/);
  assert.throws(() => new S3Provider({ bucket: 'b', accessKeyId: 'a', secretKey: 'b', endpoint: 'ftp://x' }), /Endpoint/);
});

test('S3Provider: path-style push, pull, missing object, test() cleanup, missing bucket', async () => {
  const s3 = await startFakeS3();
  try {
    const p = new S3Provider({
      endpoint: s3.base, region: 'us-east-1', bucket: 'mybucket', prefix: 'floatdo/', accessKeyId: 'AKIDEXAMPLE', secretKey: 'SECRET', forcePathStyle: true,
    });
    assert.equal(p.key, 'floatdo/floatdo-sync.json');
    assert.equal(await p.pull(), null);

    await p.push(SNAP);
    assert.ok(s3.objects.has('mybucket/floatdo/floatdo-sync.json'));
    const putReq = s3.requests.find((r) => r.method === 'PUT');
    assert.equal(putReq.path, '/mybucket/floatdo/floatdo-sync.json');
    assert.match(s3.objects.get('mybucket/floatdo/floatdo-sync.json').type, /application\/json/);

    const back = await p.pull();
    assert.equal(back.tasks[0].title, '写周报');

    await p.test();
    assert.deepEqual([...s3.objects.keys()].filter((k) => k.includes('probe')), []);

    const missing = new S3Provider({
      endpoint: s3.base, region: 'us-east-1', bucket: 'missing', accessKeyId: 'AKIDEXAMPLE', secretKey: 'SECRET', forcePathStyle: true,
    });
    await assert.rejects(() => missing.pull(), /存储桶不存在/);
    await assert.rejects(() => missing.push(SNAP), /存储桶不存在/);
  } finally {
    s3.server.close();
  }
});
