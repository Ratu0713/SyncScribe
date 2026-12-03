// frontend/src/collab/yjsProvider.js
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { setupOfflinePersistence } from "./offlineStore";
import { getToken, handleUnauthorized } from "../services/authStore";

const MESSAGE_SYNC = 0;
const MESSAGE_AWARENESS = 1;
const MESSAGE_PING = 2; // heartbeat
const MESSAGE_ACCESS = 3; // the server tells us whether we may edit this file

export function createYjsProvider(
  roomName,
  user,
  wsUrl = `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/ws`,
) {
  const doc = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(doc);
  const statusListeners = new Set();
  const accessListeners = new Set();

  let ws = null;
  let isDestroyed = false;
  let shouldReconnect = true;
  let reconnectTimeout = null;
  let pingInterval = null;
  let missedPongs = 0;

  let status = "disconnected";
  // canWrite: null until the server has told us. rejected: the server refused some of our changes.
  let access = { canWrite: null, rejected: false };

  const offlineStorage = setupOfflinePersistence(roomName, doc);

  const emitStatus = (newStatus) => {
    if (status !== newStatus) {
      status = newStatus;
      statusListeners.forEach((fn) => fn(status));
    }
  };

  awareness.setLocalStateField("user", {
    name: user?.name || "Anonymous",
    color: user?.color || "#3b82f6",
  });

  // Sending can fail (for example when the browser throttles the network): treat that as disconnected
  const safeSend = (uint8Array) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(uint8Array);
      } catch (err) {
        emitStatus("disconnected");
        if (ws) ws.close();
      }
    }
  };

  const sendSyncStep1 = () => {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MESSAGE_SYNC);
    syncProtocol.writeSyncStep1(encoder, doc);
    safeSend(encoding.toUint8Array(encoder));
  };

  const sendAwareness = () => {
    const awarenessEncoder = encoding.createEncoder();
    encoding.writeVarUint(awarenessEncoder, MESSAGE_AWARENESS);
    encoding.writeVarUint8Array(
      awarenessEncoder,
      awarenessProtocol.encodeAwarenessUpdate(awareness, [doc.clientID]),
    );
    safeSend(encoding.toUint8Array(awarenessEncoder));
  };

  // Heartbeat: if the network is cut, pings stop getting answers and we go to 'disconnected' quickly
  const startHeartbeat = () => {
    clearInterval(pingInterval);
    missedPongs = 0;

    pingInterval = setInterval(() => {
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        emitStatus("disconnected");
        return;
      }

      if (missedPongs >= 2) {
        emitStatus("disconnected");
        try {
          ws.close();
        } catch (_) {
          /* ignore */
        }
        return;
      }

      missedPongs++;
      const pingEncoder = encoding.createEncoder();
      encoding.writeVarUint(pingEncoder, MESSAGE_PING);
      safeSend(encoding.toUint8Array(pingEncoder));
    }, 2500);
  };

  const stopHeartbeat = () => {
    clearInterval(pingInterval);
    missedPongs = 0;
  };

  const connect = () => {
    if (isDestroyed || !shouldReconnect) return;

    clearTimeout(reconnectTimeout);

    // Never open a second socket while one is open or connecting
    if (
      ws &&
      (ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      emitStatus("disconnected");
      return;
    }

    emitStatus("syncing");

    let socket;
    try {
      socket = new WebSocket(
        `${wsUrl}?room=${encodeURIComponent(roomName)}&token=${encodeURIComponent(getToken() ?? "")}`,
      );
      socket.binaryType = "arraybuffer";
    } catch (err) {
      console.error("WebSocket connection error:", err);
      emitStatus("disconnected");
      return;
    }
    ws = socket;

    socket.onopen = () => {
      if (isDestroyed || socket !== ws) {
        socket.close();
        return;
      }
      emitStatus("connected");
      startHeartbeat();
      sendSyncStep1();
      sendAwareness();
    };

    socket.onmessage = (event) => {
      if (isDestroyed || socket !== ws) return;
      try {
        const decoder = decoding.createDecoder(new Uint8Array(event.data));
        const messageType = decoding.readVarUint(decoder);

        if (messageType === MESSAGE_PING) {
          missedPongs = 0;
          emitStatus("connected");
        } else if (messageType === MESSAGE_ACCESS) {
          // [canWrite 0/1][rejected 0/1]
          const canWrite = decoding.readVarUint(decoder) === 1;
          const rejected = decoding.readVarUint(decoder) === 1;
          access = { canWrite, rejected };
          accessListeners.forEach((fn) => fn(access));
        } else if (messageType === MESSAGE_SYNC) {
          const replyEncoder = encoding.createEncoder();
          encoding.writeVarUint(replyEncoder, MESSAGE_SYNC);
          syncProtocol.readSyncMessage(decoder, replyEncoder, doc, socket);
          if (encoding.length(replyEncoder) > 1) {
            safeSend(encoding.toUint8Array(replyEncoder));
          }
        } else if (messageType === MESSAGE_AWARENESS) {
          awarenessProtocol.applyAwarenessUpdate(
            awareness,
            decoding.readVarUint8Array(decoder),
            socket,
          );
        }
      } catch (err) {
        console.error("WS message handling error:", err);
      }
    };

    socket.onclose = (event) => {
      if (socket !== ws) return; // an old socket that was already replaced
      stopHeartbeat();
      emitStatus("disconnected");

      // The file was deleted, or we are no longer a member of this room: don't reconnect
      if (event && (event.code === 4404 || event.code === 4403)) {
        shouldReconnect = false;
        return;
      }

      // The server says our login is no longer valid: stop, and send the user to the login page
      if (event && event.code === 4401) {
        shouldReconnect = false;
        handleUnauthorized();
        return;
      }

      if (
        shouldReconnect &&
        (typeof navigator === "undefined" || navigator.onLine)
      ) {
        clearTimeout(reconnectTimeout);
        reconnectTimeout = setTimeout(connect, 2000);
      }
    };

    socket.onerror = () => {
      if (socket !== ws) return;
      stopHeartbeat();
      emitStatus("disconnected");
      socket.close();
    };
  };

  const handleBrowserOffline = () => {
    emitStatus("disconnected");
    if (ws) ws.close();
  };

  const handleBrowserOnline = () => {
    if (!isDestroyed && shouldReconnect) connect();
  };

  window.addEventListener("offline", handleBrowserOffline);
  window.addEventListener("online", handleBrowserOnline);

  // Connect once the local copy is loaded, but never wait forever
  // (IndexedDB can be blocked, for example in private browsing)
  Promise.race([
    offlineStorage.whenSynced,
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ]).then(() => {
    if (!isDestroyed) connect();
  });

  doc.on("update", (update, origin) => {
    if (origin !== ws && ws && ws.readyState === WebSocket.OPEN) {
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_SYNC);
      syncProtocol.writeUpdate(encoder, update);
      safeSend(encoding.toUint8Array(encoder));
    }
  });

  awareness.on("update", ({ added, updated, removed }, origin) => {
    if (origin !== ws && ws && ws.readyState === WebSocket.OPEN) {
      const changedClients = added.concat(updated, removed);
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MESSAGE_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients),
      );
      safeSend(encoding.toUint8Array(encoder));
    }
  });

  const onStatusChange = (fn) => {
    statusListeners.add(fn);
    fn(status);
    return () => statusListeners.delete(fn);
  };

  // fn({ canWrite, rejected }) is called whenever the server tells us about our edit access
  const onAccessChange = (fn) => {
    accessListeners.add(fn);
    if (access.canWrite !== null) fn(access);
    return () => accessListeners.delete(fn);
  };

  const disconnect = () => {
    isDestroyed = true;
    shouldReconnect = false;
    stopHeartbeat();
    clearTimeout(reconnectTimeout);

    window.removeEventListener("offline", handleBrowserOffline);
    window.removeEventListener("online", handleBrowserOnline);

    awarenessProtocol.removeAwarenessStates(
      awareness,
      [doc.clientID],
      "disconnect",
    );

    if (ws) {
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      ws.close();
      ws = null;
    }

    offlineStorage.destroy();
    doc.destroy();
    statusListeners.clear();
    accessListeners.clear();
  };

  return {
    doc,
    awareness,
    onStatusChange,
    getStatus: () => status,
    onAccessChange,
    getAccess: () => access,
    disconnect,
  };
}
