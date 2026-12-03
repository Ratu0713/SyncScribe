// frontend/src/services/projectEvents.js
// One live-updates connection per project per tab, shared by everything that needs it
// (the file tree, the permissions, the notification bell).
import http from './http';
import { getToken } from './authStore';

const EVENTS = ['tree', 'project', 'access', 'notify'];
const streams = new Map(); // projectId -> { es, listeners, firstOpen }

// handlers: { tree, project, access, notify, reconnected } (all optional)
export function subscribeProjectEvents(projectId, handlers) {
  let stream = streams.get(projectId);

  if (!stream) {
    const es = new EventSource(
      `${http.defaults.baseURL}/projects/${projectId}/events?token=${encodeURIComponent(getToken() ?? '')}`
    );
    stream = { es, listeners: new Set(), firstOpen: true };
    const current = stream;

    EVENTS.forEach((name) =>
      es.addEventListener(name, () => current.listeners.forEach((l) => l[name]?.()))
    );
    es.onopen = () => {
      if (current.firstOpen) {
        current.firstOpen = false;
        return;
      }
      current.listeners.forEach((l) => l.reconnected?.()); // came back: catch up on what we missed
    };
    streams.set(projectId, stream);
  }

  stream.listeners.add(handlers);
  const mine = stream;

  return () => {
    mine.listeners.delete(handlers);
    if (mine.listeners.size === 0) {
      mine.es.close();
      if (streams.get(projectId) === mine) streams.delete(projectId);
    }
  };
}