// frontend/src/services/roomService.js
import http from './http';
import { getCachedUser } from './authStore';

// Saved copies, kept per user, so the lobby and a room still open when you are offline.
// The room code is never saved on the device.
const keyFor = (suffix) => `syncscribe.${getCachedUser()?.id ?? 'anon'}.${suffix}`;

const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or unavailable */
  }
};

const withoutSecrets = (room) => {
  const { code, serverTime, ...safe } = room; // eslint-disable-line no-unused-vars
  return safe;
};

export async function listRooms() {
  try {
    const { data } = await http.get('/rooms');
    write(keyFor('rooms'), data.rooms);
    return { rooms: data.rooms, offline: false };
  } catch (err) {
    if (err.response) throw err; // the server answered with an error
    return { rooms: read(keyFor('rooms')) ?? [], offline: true }; // no connection
  }
}

export async function getRoom(roomId) {
  const { data } = await http.get(`/rooms/${roomId}`);
  write(keyFor(`room.${roomId}`), withoutSecrets(data.room));
  return data.room;
}

export const getCachedRoom = (roomId) => read(keyFor(`room.${roomId}`));

export function clearCachedRoom(roomId) {
  try {
    localStorage.removeItem(keyFor(`room.${roomId}`));
  } catch {
    /* ignore */
  }
}

export const createRoom = (name) => http.post('/rooms', { name }).then((r) => r.data.room);

export const joinRoom = (code) => http.post('/rooms/join', { code }).then((r) => r.data.room);

export const regenerateCode = (roomId) =>
  http.post(`/rooms/${roomId}/regenerate-code`).then((r) => r.data.room);

export const leaveRoom = (roomId) =>
  http.post(`/rooms/${roomId}/leave`).then(() => clearCachedRoom(roomId));

// ---- Projects (owner only) ----
export const listProjects = (roomId) =>
  http.get(`/rooms/${roomId}/projects`).then((r) => r.data.projects);

export const createProject = (roomId, name) =>
  http.post(`/rooms/${roomId}/project/create`, { name }).then((r) => r.data.room);

export const selectProject = (roomId, projectId) =>
  http.post(`/rooms/${roomId}/project/select`, { projectId }).then((r) => r.data.room);