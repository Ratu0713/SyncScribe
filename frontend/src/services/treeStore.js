// frontend/src/services/treeStore.js
// Local (IndexedDB) copy of each project's file tree, plus a queue of
// changes made while offline. Kept separately for each logged-in user.
import { createStore, get, set } from 'idb-keyval';

const store = createStore('syncscribe-tree', 'kv');

// AuthContext sets this when someone logs in
let scope = 'anon';
export function setStoreScope(userId) {
  scope = userId || 'anon';
}
const key = (kind, projectId) => `${scope}:${kind}:${projectId}`;

export async function getCachedTree(projectId) {
  try {
    return (await get(key('tree', projectId), store)) ?? [];
  } catch {
    return [];
  }
}

export function saveCachedTree(projectId, nodes) {
  return set(key('tree', projectId), nodes, store);
}

export async function getQueue(projectId) {
  return (await get(key('queue', projectId), store)) ?? [];
}

// Every queue change goes through here, one at a time, so two quick
// actions can never overwrite each other.
let chain = Promise.resolve();

export function updateQueue(projectId, mutate) {
  const k = key('queue', projectId); // fixed now, even if the user changes before it runs
  const run = chain.catch(() => {}).then(async () => {
    const current = (await get(k, store)) ?? [];
    const next = mutate(current);
    await set(k, next, store);
    return next;
  });
  chain = run;
  return run;
}

// 24-hex-character id (same format as a MongoDB ObjectId), made in the browser
export function newObjectId() {
  const time = Math.floor(Date.now() / 1000).toString(16).padStart(8, '0');
  const random = Array.from(crypto.getRandomValues(new Uint8Array(8)))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return time + random;
}