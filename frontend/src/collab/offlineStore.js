// frontend/src/collab/offlineStore.js
import { IndexeddbPersistence } from 'y-indexeddb';

export function setupOfflinePersistence(roomName, doc) {
  const provider = new IndexeddbPersistence(roomName, doc);

  const whenSynced = new Promise((resolve) => {
    provider.on('synced', () => {
      resolve();
    });
  });

  return {
    provider,
    whenSynced,
    destroy: () => provider.destroy()
  };
}