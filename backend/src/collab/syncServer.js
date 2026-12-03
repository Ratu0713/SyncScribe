// backend/src/collab/syncServer.js
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import { loadDocument, persistUpdate, DB_LOAD_ORIGIN } from './persistence.js';
import { authenticateToken } from '../services/authService.js';
import { isProjectMember } from '../services/roomService.js';
import { WriteGate } from './readOnlyEnforcer.js';
import { accessBus } from '../services/accessBus.js';

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_PING = 2; // heartbeat
const MESSAGE_ACCESS = 3; // tells the browser whether it may edit this file
const docs = new Map();

// Tells one browser whether it may edit (and whether we just refused some of its changes)
function sendAccess(conn, canWrite, rejected = false) {
  if (conn.readyState !== 1) return;
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MESSAGE_ACCESS);
  encoding.writeVarUint(encoder, canWrite ? 1 : 0);
  encoding.writeVarUint(encoder, rejected ? 1 : 0);
  conn.send(encoding.toUint8Array(encoder));
}

function recheck(conn, gate) {
  gate
    .refresh()
    .then((changed) => {
      if (changed) sendAccess(conn, gate.canWrite, false);
    })
    .catch(() => {});
}

class WSSharedDoc {
  constructor(name) {
    this.name = name;
    this.doc = new Y.Doc();
    this.awareness = new awarenessProtocol.Awareness(this.doc);
    this.conns = new Map(); // connection -> awareness client IDs it controls
    this.gates = new Map(); // connection -> WriteGate
    this.initPromise = null;
    this.destroyed = false; // set when the file is deleted

    // Write-through to MongoDB whenever the document changes
    this.doc.on('update', async (update, origin) => {
      if (origin === DB_LOAD_ORIGIN || this.destroyed) return; // already stored, or file deleted

      try {
        await persistUpdate(this.name, update);
      } catch (err) {
        console.error('Failed to persist Yjs update to database:', err);
      }

      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      const message = encoding.toUint8Array(encoder);

      this.conns.forEach((_ids, conn) => {
        if (conn !== origin && conn.readyState === 1) {
          conn.send(message);
        }
      });
    });

    this.awareness.on('update', ({ added, updated, removed }, origin) => {
      // Remember which awareness IDs belong to which connection,
      // so they can be removed when that connection closes
      const ids = this.conns.get(origin);
      if (ids) {
        added.forEach((id) => ids.add(id));
        removed.forEach((id) => ids.delete(id));
      }

      const changedClients = added.concat(updated, removed);
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(this.awareness, changedClients)
      );
      const message = encoding.toUint8Array(encoder);

      this.conns.forEach((_ids, conn) => {
        if (conn !== origin && conn.readyState === 1) {
          conn.send(message);
        }
      });
    });
  }

  // Loads the stored document once, even if several clients connect at the same time
  init() {
    if (!this.initPromise) {
      this.initPromise = loadDocument(this.name, this.doc).catch((err) => {
        this.initPromise = null; // allow a retry on the next connection
        throw err;
      });
    }
    return this.initPromise;
  }
}

// Access changed in a project (approved, revoked, host changed): look again at every editor
accessBus.on('changed', (projectId) => {
  const prefix = `${projectId}:`;
  for (const [name, sharedDoc] of docs) {
    if (!name.startsWith(prefix)) continue;
    for (const [conn, gate] of sharedDoc.gates) recheck(conn, gate);
  }
});

// Someone left the room: close their editor connections
accessBus.on('removed', (projectId, userId) => {
  const prefix = `${projectId}:`;
  for (const [name, sharedDoc] of docs) {
    if (!name.startsWith(prefix)) continue;
    for (const [conn, gate] of [...sharedDoc.gates]) {
      if (gate.userId !== userId) continue;
      try {
        conn.close(4403, 'You left this room'); // 4403: the browser must not retry
      } catch {
        /* already closed */
      }
    }
  }
});

export function setupSyncServer(httpServer) {
  const wss = new WebSocketServer({ server: httpServer });

  // Temporary access ends by the clock: flip those editors to read-only
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const sharedDoc of docs.values()) {
      for (const [conn, gate] of sharedDoc.gates) {
        if (gate.until != null && now >= gate.until) recheck(conn, gate);
      }
    }
  }, 5000);
  sweep.unref?.();
  wss.on('close', () => clearInterval(sweep));

  wss.on('connection', (conn, req) => {
    const url = new URL(req.url, 'http://localhost');
    const roomName = url.searchParams.get('room');
    const token = url.searchParams.get('token');

    // Approve the connection, then load the document. Messages can arrive before this
    // finishes, so every handler below waits for `ready` instead of being added later.
    const ready = (async () => {
      const user = await authenticateToken(token);
      if (!user) {
        conn.close(4401, 'Unauthorized'); // 4401: the browser must not retry, it must log in
        throw new Error('unauthorized');
      }

      // The room name looks like "<projectId>:<fileId>"
      const separator = roomName ? roomName.indexOf(':') : -1;
      if (separator < 1) {
        conn.close(4400, 'Bad room name');
        throw new Error('bad room name');
      }
      const projectId = roomName.slice(0, separator);
      const fileId = roomName.slice(separator + 1);

      // Only members of the room that owns this project may connect
      if (!(await isProjectMember(projectId, user._id))) {
        conn.close(4403, 'Not a member of this room'); // 4403: the browser must not retry
        throw new Error('not a member');
      }

      // And only real files: made-up names no longer create empty documents
      const gate = new WriteGate({ projectId, fileId, userId: user._id.toString() });
      await gate.refresh();
      if (!gate.exists) {
        conn.close(4404, 'File not found'); // 4404: the browser must not retry
        throw new Error('file not found');
      }

      if (conn.readyState !== 1) throw new Error('closed before ready');

      let sharedDoc = docs.get(roomName);
      if (!sharedDoc) {
        sharedDoc = new WSSharedDoc(roomName);
        docs.set(roomName, sharedDoc);
      }

      sharedDoc.conns.set(conn, new Set());
      sharedDoc.gates.set(conn, gate);

      try {
        await sharedDoc.init();
      } catch (err) {
        sharedDoc.conns.delete(conn);
        sharedDoc.gates.delete(conn);
        console.error('Failed to load document:', err);
        conn.close(1011, 'Failed to load document');
        throw err;
      }
      return { sharedDoc, gate };
    })();
    ready.catch(() => {}); // failures are handled where `ready` is used

    conn.on('error', (err) => console.error('WebSocket error:', err.message));

    conn.on('message', async (message) => {
      let context;
      try {
        context = await ready;
      } catch {
        return; // not approved
      }
      const { sharedDoc, gate } = context;
      if (sharedDoc.destroyed) return;

      try {
        const decoder = decoding.createDecoder(new Uint8Array(message));
        const messageType = decoding.readVarUint(decoder);

        if (messageType === MESSAGE_PING) {
          const reply = encoding.createEncoder();
          encoding.writeVarUint(reply, MESSAGE_PING);
          if (conn.readyState === 1) {
            conn.send(encoding.toUint8Array(reply));
          }
        } else if (messageType === MESSAGE_SYNC) {
          // Reading is allowed for every member. Writing needs edit access.
          const innerType = decoding.peekVarUint(decoder);
          const isWrite =
            innerType === syncProtocol.messageYjsSyncStep2 ||
            innerType === syncProtocol.messageYjsUpdate;

          if (isWrite) {
            const changed = await gate.ensureFresh();
            if (changed) sendAccess(conn, gate.canWrite, false);
            if (!gate.canWrite) {
              // Drop the change, and (at most every 10s) tell the browser it was refused
              const now = Date.now();
              if (now - gate.lastRejectNotice > 10000) {
                gate.lastRejectNotice = now;
                sendAccess(conn, false, true);
              }
              return;
            }
          }

          const replyEncoder = encoding.createEncoder();
          encoding.writeVarUint(replyEncoder, MESSAGE_SYNC);
          syncProtocol.readSyncMessage(decoder, replyEncoder, sharedDoc.doc, conn);
          if (encoding.length(replyEncoder) > 1 && conn.readyState === 1) {
            conn.send(encoding.toUint8Array(replyEncoder));
          }
        } else if (messageType === MESSAGE_AWARENESS) {
          awarenessProtocol.applyAwarenessUpdate(
            sharedDoc.awareness,
            decoding.readVarUint8Array(decoder),
            conn
          );
        }
      } catch (err) {
        console.error('WebSocket handler error:', err);
      }
    });

    conn.on('close', () => {
      ready
        .then(({ sharedDoc }) => {
          const ids = sharedDoc.conns.get(conn);
          sharedDoc.conns.delete(conn);
          sharedDoc.gates.delete(conn);
          if (!sharedDoc.destroyed && ids && ids.size > 0) {
            awarenessProtocol.removeAwarenessStates(sharedDoc.awareness, Array.from(ids), null);
          }
        })
        .catch(() => {});
    });

    // Once approved and loaded: tell the browser whether it may edit, then send the document
    ready
      .then(({ sharedDoc, gate }) => {
        if (conn.readyState !== 1 || sharedDoc.destroyed) return;

        sendAccess(conn, gate.canWrite, false);

        const encoder = encoding.createEncoder();
        encoding.writeVarUint(encoder, MESSAGE_SYNC);
        syncProtocol.writeSyncStep1(encoder, sharedDoc.doc);
        conn.send(encoding.toUint8Array(encoder));

        const awarenessStates = sharedDoc.awareness.getStates();
        if (awarenessStates.size > 0) {
          const awarenessEncoder = encoding.createEncoder();
          encoding.writeVarUint(awarenessEncoder, MESSAGE_AWARENESS);
          encoding.writeVarUint8Array(
            awarenessEncoder,
            awarenessProtocol.encodeAwarenessUpdate(
              sharedDoc.awareness,
              Array.from(awarenessStates.keys())
            )
          );
          conn.send(encoding.toUint8Array(awarenessEncoder));
        }
      })
      .catch(() => {});
  });

  return wss;
}

// Called when files are deleted: disconnect everyone in those rooms and forget the documents
export function closeRooms(roomNames) {
  for (const name of roomNames) {
    const sharedDoc = docs.get(name);
    if (!sharedDoc) continue;

    sharedDoc.destroyed = true;
    docs.delete(name);

    for (const conn of sharedDoc.conns.keys()) {
      try {
        conn.close(4404, 'File deleted'); // 4404 tells the browser not to reconnect
      } catch {
        /* already closed */
      }
    }
    sharedDoc.conns.clear();
    sharedDoc.gates.clear();
    sharedDoc.awareness.destroy();
    sharedDoc.doc.destroy();
  }
}

// Called when a room switches to another project: disconnect everyone still on the old one.
// Code 4403 tells the browser not to reconnect.
export function closeProjectConnections(projectId) {
  const prefix = `${projectId}:`;
  for (const [name, sharedDoc] of docs) {
    if (!name.startsWith(prefix)) continue;
    for (const conn of [...sharedDoc.conns.keys()]) {
      try {
        conn.close(4403, 'This room switched to another project');
      } catch {
        /* already closed */
      }
    }
  }
}