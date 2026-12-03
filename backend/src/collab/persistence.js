// backend/src/collab/persistence.js
import mongoose from 'mongoose';
import * as Y from 'yjs';

// Schema storing binary document updates per room
const DocumentUpdateSchema = new mongoose.Schema({
  room: { type: String, required: true, index: true },
  update: { type: Buffer, required: true },
  createdAt: { type: Date, default: Date.now }
});

const DocumentUpdate =
  mongoose.models.DocumentUpdate || mongoose.model('DocumentUpdate', DocumentUpdateSchema);

export const DB_LOAD_ORIGIN = 'db-load';

export async function loadDocument(roomName, ydoc) {
  const updates = await DocumentUpdate.find({ room: roomName }).sort({ createdAt: 1 });
  // The marker lets the sync server know these updates are already stored
  ydoc.transact(() => {
    for (const entry of updates) {
      Y.applyUpdate(ydoc, new Uint8Array(entry.update));
    }
  }, DB_LOAD_ORIGIN);
}

export async function persistUpdate(roomName, update) {
  await DocumentUpdate.create({
    room: roomName,
    update: Buffer.from(update)
  });
}
// Delete all saved Yjs updates for the given rooms (used when files are deleted)
export async function deleteDocuments(roomNames) {
  if (!roomNames.length) return;
  await DocumentUpdate.deleteMany({ room: { $in: roomNames } });
}