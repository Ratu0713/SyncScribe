// backend/src/collab/treeEvents.js
// The live-updates stream (Server-Sent Events). Browsers keep one open per project and
// hear when the tree changes, when access changes, and when they have a new notification.
import { accessBus } from '../services/accessBus.js';

const clients = new Map(); // projectId -> Set of { res, userId }

export function subscribeToTree(projectId, userId, req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  res.write(': connected\n\n');

  const entry = { res, userId: String(userId) };
  let set = clients.get(projectId);
  if (!set) {
    set = new Set();
    clients.set(projectId, set);
  }
  set.add(entry);

  // A small comment every 25s keeps proxies from closing an idle connection
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25000);

  res.on('close', () => {
    clearInterval(heartbeat);
    set.delete(entry);
    if (set.size === 0 && clients.get(projectId) === set) clients.delete(projectId);
  });
}

const eventMessage = (name, data = {}) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

export function broadcastEvent(projectId, name) {
  const set = clients.get(projectId);
  if (!set) return;
  const message = eventMessage(name, { at: Date.now() });
  for (const { res } of set) res.write(message);
}

export const broadcastTreeChanged = (projectId) => broadcastEvent(projectId, 'tree');

export function sendToUser(projectId, userId, name) {
  const set = clients.get(projectId);
  if (!set) return;
  const message = eventMessage(name, { at: Date.now() });
  for (const entry of set) {
    if (entry.userId === String(userId)) entry.res.write(message);
  }
}

// Sends one last event to everyone watching a project, then ends their streams.
// Used when a room switches to another project.
export function closeTreeClients(projectId, eventName = 'project') {
  const set = clients.get(projectId);
  if (!set) return;
  const message = eventMessage(eventName);
  for (const { res } of [...set]) {
    try {
      res.write(message);
      res.end();
    } catch {
      /* already closed */
    }
  }
}

// Ends the streams of one person (they left the room)
export function closeUserTreeClients(projectId, userId) {
  const set = clients.get(projectId);
  if (!set) return;
  for (const entry of [...set]) {
    if (entry.userId !== String(userId)) continue;
    try {
      entry.res.end();
    } catch {
      /* already closed */
    }
  }
}

accessBus.on('changed', (projectId) => broadcastEvent(projectId, 'access'));
accessBus.on('notify', (projectId, userId) => sendToUser(projectId, userId, 'notify'));
accessBus.on('removed', (projectId, userId) => closeUserTreeClients(projectId, userId));