'use strict';

const {
  S3Client,
  GetObjectCommand,
  PutObjectCommand,
  DeleteObjectCommand,
} = require('@aws-sdk/client-s3');
const { AppError } = require('../util/errors');
const { normalizeSnapshot } = require('./merge');

const FILE_NAME = 'floatdo-sync.json';

function explainS3(err, what) {
  if (err instanceof AppError) return err;
  const name = err && (err.name || err.Code);
  const status = err && err.$metadata && err.$metadata.httpStatusCode;
  if (name === 'NoSuchBucket') return new AppError(`${what}失败：存储桶不存在（${err.input && err.input.Bucket ? err.input.Bucket : 'bucket'}），请检查存储桶名称和区域`);
  if (name === 'InvalidAccessKeyId') return new AppError(`${what}失败：Access Key ID 不正确或已失效`);
  if (name === 'SignatureDoesNotMatch') return new AppError(`${what}失败：Secret Access Key 不正确（签名不匹配）`);
  if (name === 'AccessDenied' || status === 403) return new AppError(`${what}失败：没有权限访问该存储桶（HTTP 403）`);
  if (name === 'NoSuchKey' || name === 'NotFound' || status === 404) return new AppError(`${what}失败：找不到目标对象（HTTP 404），请检查存储桶、区域和 Endpoint`);
  if (name === 'AuthorizationHeaderMalformed' || /region/i.test(err && err.message ? err.message : '')) {
    return new AppError(`${what}失败：区域（Region）可能填写不正确。${err && err.message ? err.message : ''}`);
  }
  if (name === 'PermanentRedirect' || name === 'WrongRegion') {
    return new AppError(`${what}失败：存储桶不在所填写的区域，请核对区域与 Endpoint`);
  }
  if (name === 'RequestTimeTooSkewed') return new AppError(`${what}失败：本机时间与服务器相差过大，请校准系统时间`);
  return new AppError(`${what}失败：${err && err.message ? err.message : err}`);
}

/**
 * S3-compatible object storage: AWS S3, Cloudflare R2, MinIO, 阿里云 OSS(S3 兼容),
 * 腾讯云 COS(S3 兼容), 七牛 Kodo 等.
 */
class S3Provider {
  constructor(settings = {}, fileName) {
    this.endpoint = String(settings.endpoint || '').trim().replace(/\/+$/, '');
    this.region = String(settings.region || 'auto').trim() || 'auto';
    this.bucket = String(settings.bucket || '').trim();
    this.prefix = String(settings.prefix || 'floatdo/').trim().replace(/^\/+/, '');
    if (this.prefix && !this.prefix.endsWith('/')) this.prefix += '/';
    this.fileName = fileName || FILE_NAME;
    this.accessKeyId = String(settings.accessKeyId || '').trim();
    this.secretAccessKey = String(settings.secretKey || '');
    this.forcePathStyle = settings.forcePathStyle !== false;
    if (!this.bucket) throw new AppError('请填写存储桶（Bucket）名称');
    if (!this.accessKeyId || !this.secretAccessKey) throw new AppError('请填写 Access Key ID 与 Secret Access Key');
    if (this.endpoint && !/^https?:\/\//i.test(this.endpoint)) {
      throw new AppError('Endpoint 需以 https:// 或 http:// 开头，例如 https://<账号ID>.r2.cloudflarestorage.com');
    }
    const cfg = {
      region: this.region,
      forcePathStyle: this.forcePathStyle,
      credentials: { accessKeyId: this.accessKeyId, secretAccessKey: this.secretAccessKey },
      requestHandler: { connectionTimeout: 10000, requestTimeout: 20000 },
      maxAttempts: 1,
      // Avoid aws-chunked bodies / extra checksum headers so every S3-compatible server accepts the PUT.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    };
    if (this.endpoint) cfg.endpoint = this.endpoint;
    this.client = new S3Client(cfg);
  }

  get key() {
    return `${this.prefix}${this.fileName}`;
  }

  async pull() {
    try {
      const res = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: this.key }));
      const text = await res.Body.transformToString('utf8');
      if (!text.trim()) return null;
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new AppError('云端同步文件不是有效的 JSON，可能已损坏');
      }
      if (this.rawSnapshot) {
        if (!json || typeof json !== 'object') throw new AppError('云端同步文件格式不正确');
        return json;
      }
      const snap = normalizeSnapshot(json);
      if (!snap) throw new AppError('云端同步文件格式不正确');
      return snap;
    } catch (err) {
      const name = err && err.name;
      const status = err && err.$metadata && err.$metadata.httpStatusCode;
      if (name === 'NoSuchBucket') throw explainS3(err, '读取云端数据');
      // Object missing on first run: the SDK reports NoSuchKey / NotFound / a bare 404.
      if (name === 'NoSuchKey' || name === 'NotFound' || status === 404) return null;
      throw explainS3(err, '读取云端数据');
    }
  }

  async push(snapshot) {
    try {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: this.key,
          Body: JSON.stringify(snapshot),
          ContentType: 'application/json; charset=utf-8',
        }),
      );
    } catch (err) {
      throw explainS3(err, '上传云端数据');
    }
  }

  async test() {
    const probeKey = `${this.prefix}.floatdo-probe-${Date.now()}.json`;
    try {
      await this.client.send(
        new PutObjectCommand({ Bucket: this.bucket, Key: probeKey, Body: '{"probe":1}', ContentType: 'application/json' }),
      );
    } catch (err) {
      throw explainS3(err, '写入测试对象');
    }
    try {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: probeKey }));
    } catch {
      /* probe cleanup failure is not fatal */
    }
    return `S3 连接正常，目标对象：${this.bucket}/${this.key}`;
  }
}

module.exports = { S3Provider, FILE_NAME };
