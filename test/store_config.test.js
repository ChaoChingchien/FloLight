'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { Store } = require('../src/main/store');

test('config allowlist accepts ai.transcribeModel and dida.authMode (renderer config:set)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'floatdo-store-'));
  try {
    const s = new Store(dir);
    await s.load();
    assert.equal(s.setConfigPath('ai.transcribeModel', 'minimax-code/MiniMax-Transcribe'), 'minimax-code/MiniMax-Transcribe');
    assert.equal(s.config.ai.transcribeModel, 'minimax-code/MiniMax-Transcribe');
    s.setConfigPath('dida.authMode', 'token');
    assert.equal(s.config.dida.authMode, 'token');
    // 令牌类字段仍然不能从渲染层直接写
    assert.throws(() => s.setConfigPath('dida.accessToken', 'x'), /不允许修改的设置项/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
