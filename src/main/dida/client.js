'use strict';

const { toMessage } = require('../util/errors');

const REGIONS = {
  cn: {
    label: '滴答清单（国内版）',
    apiBase: 'https://api.dida365.com/open/v1',
    authBase: 'https://dida365.com',
    developerUrl: 'https://developer.dida365.com/manage',
  },
  intl: {
    label: 'TickTick（国际版）',
    apiBase: 'https://api.ticktick.com/open/v1',
    authBase: 'https://ticktick.com',
    developerUrl: 'https://developer.ticktick.com/manage',
  },
};

function regionInfo(region) {
  return REGIONS[region] || REGIONS.cn;
}

class DidaApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'DidaApiError';
    this.status = status;
    this.code = code;
  }
}

class DidaClient {
  constructor({ region = 'cn', accessToken, fetchImpl = fetch, apiBase } = {}) {
    this.region = REGIONS[region] ? region : 'cn';
    this.accessToken = accessToken || '';
    this.fetch = fetchImpl;
    this.apiBase = (apiBase || regionInfo(this.region).apiBase).replace(/\/+$/, '');
  }

  async _req(method, apiPath, body) {
    if (!this.accessToken) {
      throw new DidaApiError(401, 'NO_TOKEN', '尚未连接滴答清单，请先完成授权');
    }
    const url = this.apiBase + apiPath;
    const headers = { Authorization: `Bearer ${this.accessToken}`, Accept: 'application/json' };
    const init = { method, headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await this.fetch(url, init);
    } catch (err) {
      throw new DidaApiError(0, 'NETWORK', '无法连接滴答清单：' + toMessage(err));
    }
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (res.ok) return data;
    const errCode = (data && (data.errorCode || data.error)) || `HTTP_${res.status}`;
    let message;
    if (res.status === 401) {
      message = '滴答清单授权已过期或被撤销，请重新授权';
    } else if (errCode === 'exceed_query_limit') {
      message = '滴答清单接口限流（每分钟 100 次），请约一分钟后再试';
    } else if (res.status === 403) {
      message = '滴答清单拒绝访问：应用没有该操作的权限（HTTP 403）';
    } else if (res.status === 404) {
      message = '清单或任务不存在（可能已在滴答清单中删除）';
    } else {
      message = `滴答清单接口出错（HTTP ${res.status}${errCode ? '，' + errCode : ''}）`;
    }
    throw new DidaApiError(res.status, errCode, message);
  }

  /** All non-closed lists visible to the user. Inbox is not included by the API. */
  async listProjects() {
    const data = await this._req('GET', '/project');
    return Array.isArray(data) ? data : [];
  }

  async getProjectData(projectId) {
    return (await this._req('GET', `/project/${encodeURIComponent(projectId)}/data`)) || { tasks: [] };
  }

  async getInboxData() {
    return (await this._req('GET', '/project/inbox/data')) || { tasks: [] };
  }

  async completeTask(projectId, taskId) {
    return this._req(
      'POST',
      `/project/${encodeURIComponent(projectId)}/task/${encodeURIComponent(taskId)}/complete`,
    );
  }

  async createTask(task) {
    return this._req('POST', '/task', task);
  }
}

module.exports = { DidaClient, DidaApiError, REGIONS, regionInfo };
