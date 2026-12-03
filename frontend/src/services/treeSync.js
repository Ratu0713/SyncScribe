// frontend/src/services/treeSync.js
import http from './http';
import { getQueue, updateQueue } from './treeStore';

// Show the server's tree plus any changes still waiting in the queue
export function applyPending(serverNodes, queue) {
  const nodes = serverNodes.map((n) => ({ ...n }));
  const byId = new Map(nodes.map((n) => [n._id, n]));
  const deleted = new Set();

  for (const op of queue) {
    if (op.type === 'create') {
      if (byId.has(op.nodeId)) continue; // server already has it
      const node = {
        _id: op.nodeId,
        projectId: op.projectId,
        parentId: op.parentId ?? null,
        name: op.name,
        type: op.nodeType,
        ownerId: null,
        pending: true,
      };
      nodes.push(node);
      byId.set(node._id, node);
    } else if (op.type === 'rename') {
      const node = byId.get(op.nodeId);
      if (node && node.name !== op.name) {
        node.name = op.name;
        node.pending = true;
      }
    } else if (op.type === 'delete') {
      deleted.add(op.nodeId);
    }
  }

  if (deleted.size === 0) return nodes;

  // Hide deleted items and everything inside them
  const childrenOf = new Map();
  for (const n of nodes) {
    const key = n.parentId ?? null;
    if (!childrenOf.has(key)) childrenOf.set(key, []);
    childrenOf.get(key).push(n._id);
  }
  const hidden = new Set();
  const stack = [...deleted];
  while (stack.length > 0) {
    const id = stack.pop();
    if (hidden.has(id)) continue;
    hidden.add(id);
    for (const child of childrenOf.get(id) ?? []) stack.push(child);
  }
  return nodes.filter((n) => !hidden.has(n._id));
}

// Errors that mean "try again later" (offline, server down, not logged in yet)
const isTransient = (status) =>
  !status || status >= 500 || [401, 408, 429].includes(status);

let flushing = false;

// Sends queued changes in order. Stops at the first temporary failure
// so the order is kept. Returns changes the server rejected for good.
export async function flushQueue(projectId) {
  if (flushing) return { errors: [], skipped: true };
  flushing = true;
  const errors = [];

  try {
    while (true) {
      const queue = await getQueue(projectId);
      const op = queue[0];
      if (!op) break;

      try {
        if (op.type === 'create') {
          await http.post(`/projects/${projectId}/files`, {
            _id: op.nodeId,
            name: op.name,
            type: op.nodeType,
            parentId: op.parentId ?? null,
          });
        } else if (op.type === 'rename') {
          await http.patch(`/projects/${projectId}/files/${op.nodeId}`, {
            name: op.name,
          });
        } else if (op.type === 'delete') {
          try {
            await http.delete(`/projects/${projectId}/files/${op.nodeId}`);
          } catch (err) {
            if (err.response?.status !== 404) throw err; // 404 = already deleted, fine
          }
        }
        await updateQueue(projectId, (q) => q.filter((o) => o.opId !== op.opId));
      } catch (err) {
        const status = err.response?.status;
        if (isTransient(status)) break; // keep it, retry later

        // The server said no (duplicate name, bad parent...). Retrying won't help.
        errors.push({
          op,
          message: err.response?.data?.message || `Rejected (${status})`,
        });
        await updateQueue(projectId, (q) => q.filter((o) => o.opId !== op.opId));
      }
    }
  } finally {
    flushing = false;
  }

  return { errors, skipped: false };
}