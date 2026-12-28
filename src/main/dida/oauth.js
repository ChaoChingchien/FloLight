'use strict';

const { AppError } = require('../util/errors');
const { regionInfo } = require('./client');

const SCOPE = 'tasks:read tasks:write';

function buildAuthorizeUrl({ region, clientId, redirectUri, state }) {
  const info = regionInfo(region);
  const u = new URL('/oauth/authorize', info.authBase);
  u.searchParams.set('scope', SCOPE);
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('state', state);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  return u.toString();
}

/**
 * Exchange the authorization code for an access token.
 * Dida/TickTick expects credentials via HTTP Basic auth (we also include
 * client_id in the form body, which some deployments accept as well).
 */
async function exchangeCode({ region, clientId, clientSecret, code, redirectUri, fetchImpl = fetch }) {
  const info = regionInfo(region);
  const params = new URLSearchParams();
  params.set('client_id', clientId);
  params.set('client_secret', clientSecret);
  params.set('code', code);
  params.set('grant_type', 'authorization_code');
  params.set('scope', SCOPE);
  params.set('redirect_uri', redirectUri);
  let res;
  try {
    res = await fetchImpl(`${info.authBase}/oauth/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64'),
      },
      body: params.toString(),
    });
  } catch (err) {
    throw new AppError('无法连接授权服务：' + (err && err.message ? err.message : err));
  }
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    /* ignore */
  }
  if (!res.ok || !data || !data.access_token) {
    const code2 = (data && (data.error || data.errorCode)) || `HTTP_${res.status}`;
    const desc = data && (data.error_description || data.message);
    if (code2 === 'invalid_grant') throw new AppError('授权码无效或已过期，请重新发起授权');
    if (code2 === 'invalid_client') throw new AppError('Client ID 或 Client Secret 不正确，请检查后重试');
    if (/redirect/i.test(String(code2) + String(desc || ''))) {
      throw new AppError('回调地址与开发者后台配置的不一致，请确认两处都是设置页显示的地址');
    }
    throw new AppError(`换取授权令牌失败：${desc || code2}`);
  }
  return data;
}

module.exports = { buildAuthorizeUrl, exchangeCode, SCOPE };
