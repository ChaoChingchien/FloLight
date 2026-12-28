'use strict';

const crypto = require('node:crypto');
const { DidaClient } = require('./client');
const { mapDidaTask } = require('./mapping');

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Pull every open task from Dida/TickTick.
 * Project data endpoints only return open tasks; the inbox is fetched separately
 * because it is not part of GET /project.
 */
async function fetchAllDida(client, { sleep = defaultSleep, spacingMs = 60 } = {}) {
  const rawProjects = await client.listProjects();
  const lists = [];
  const tasks = [];
  let first = true;

  for (const p of rawProjects) {
    if (!p || !p.id || p.closed) continue;
    if (String(p.kind || 'TASK').toUpperCase() === 'NOTE') continue;
    if (!first && spacingMs > 0) await sleep(spacingMs);
    first = false;
    let data;
    try {
      data = await client.getProjectData(p.id);
    } catch (err) {
      // A project that vanished or is not readable should not break the whole refresh.
      if (err && (err.status === 404 || err.status === 403)) continue;
      throw err;
    }
    const list = { id: String(p.id), name: p.name || '未命名清单', color: p.color || '#8A8F98', kind: 'TASK' };
    lists.push(list);
    for (const raw of (data && data.tasks) || []) {
      if (!raw || raw.status === 2) continue;
      if (String(raw.kind || '').toUpperCase() === 'NOTE') continue;
      const mapped = mapDidaTask(raw, list);
      if (mapped) tasks.push(mapped);
    }
  }

  // Inbox — optional endpoint, tolerate failures (older deployments may not expose it).
  try {
    const inbox = await client.getInboxData();
    const inboxTasks = ((inbox && inbox.tasks) || []).filter(
      (t) => t && t.status !== 2 && String(t.kind || '').toUpperCase() !== 'NOTE',
    );
    const realInboxId = (inbox && inbox.project && inbox.project.id) || (inboxTasks[0] && inboxTasks[0].projectId) || '';
    if (inboxTasks.length > 0 || realInboxId) {
      const list = { id: 'inbox', name: '收集箱', color: '#8A8F98', kind: 'TASK', inbox: true, realId: String(realInboxId) };
      lists.unshift(list);
      for (const raw of inboxTasks) {
        const mapped = mapDidaTask(raw, list);
        if (mapped) tasks.push(mapped);
      }
    }
  } catch (err) {
    if (!err || ![400, 403, 404, 405, 500].includes(err.status)) throw err;
  }

  return { lists, tasks, fetchedAt: Date.now() };
}

module.exports = { fetchAllDida };
