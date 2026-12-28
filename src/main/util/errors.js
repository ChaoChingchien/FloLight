'use strict';

/** Error type whose message is safe and meaningful to show in the UI. */
class AppError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'AppError';
    this.code = code || 'APP_ERROR';
  }
}

/** Turn any thrown value into a short Chinese-friendly message. */
function toMessage(err) {
  if (!err) return '未知错误';
  if (err instanceof AppError) return err.message;
  const msg = String(err.message || err);
  const code = err.code || '';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return '无法解析服务器地址，请检查网络或地址是否填写正确';
  if (code === 'ECONNREFUSED') return '服务器拒绝连接，请检查地址、端口和网络';
  if (code === 'ETIMEDOUT' || code === 'TIMEOUT') return '连接超时，请检查网络后重试';
  if (code === 'ECONNRESET' || code === 'EPIPE') return '连接被中断，请稍后重试';
  if (['DEPTH_ZERO_SELF_SIGNED_CERT', 'SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED'].includes(code)) {
    return 'HTTPS 证书校验失败（自签名证书）。可在该同步方式里打开「允许自签名证书」后重试';
  }
  if (/certificate|self.signed/i.test(msg)) return 'HTTPS 证书校验失败（自签名证书）。可打开「允许自签名证书」后重试';
  if (code === 'ENOSPC') return '磁盘空间不足';
  if (code === 'EACCES' || code === 'EPERM') return '没有访问权限，请检查目录权限或换个位置';
  return msg;
}

module.exports = { AppError, toMessage };
