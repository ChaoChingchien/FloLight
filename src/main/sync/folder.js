'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { AppError } = require('../util/errors');
const { normalizeSnapshot } = require('./merge');

const FILE_NAME = 'floatdo-sync.json';

/**
 * Sync through a folder that is already synced by a cloud client
 * (Google Drive for desktop, OneDrive, 坚果云, 群晖 Drive…).
 */
class FolderProvider {
  constructor(settings, fileName) {
    this.dir = String((settings && settings.dir) || '').trim();
    if (!this.dir) throw new AppError('请先填写同步文件夹路径');
    this.fileName = fileName || FILE_NAME;
  }

  get file() {
    return path.join(this.dir, this.fileName);
  }

  async pull() {
    let text;
    try {
      text = await fs.readFile(this.file, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
    if (!text.trim()) return null;
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new AppError(`同步文件不是有效的 JSON：${this.file}`);
    }
    if (this.rawSnapshot) {
      if (!json || typeof json !== 'object') throw new AppError(`同步文件格式不正确：${this.file}`);
      return json;
    }
    const snap = normalizeSnapshot(json);
    if (!snap) throw new AppError(`同步文件格式不正确：${this.file}`);
    return snap;
  }

  async push(snapshot) {
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = `${this.file}.${os.hostname()}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(snapshot, null, 2), 'utf8');
    await fs.rename(tmp, this.file);
  }

  async test() {
    await fs.mkdir(this.dir, { recursive: true });
    const probe = path.join(this.dir, `.floatdo-probe-${process.pid}.tmp`);
    await fs.writeFile(probe, 'ok', 'utf8');
    const back = await fs.readFile(probe, 'utf8');
    await fs.unlink(probe).catch(() => {});
    if (back !== 'ok') throw new AppError('写入成功但读取不一致，请检查文件夹是否可写');
    return `文件夹可读写：${this.dir}`;
  }
}

module.exports = { FolderProvider, FILE_NAME };
