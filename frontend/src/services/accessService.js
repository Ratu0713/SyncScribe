// frontend/src/services/accessService.js
import http from './http';
import { getCachedUser } from './authStore';

// A saved copy of "what can I edit", so it still works offline. Kept per user.
const cacheKey = (projectId) => `syncscribe.${getCachedUser()?.id ?? 'anon'}.access.${projectId}`;

export function getCachedAccess(projectId) {
  try {
    return JSON.parse(localStorage.getItem(cacheKey(projectId)) || 'null');
  } catch {
    return null;
  }
}

export async function fetchAccess(projectId) {
  const { data } = await http.get(`/projects/${projectId}/access`);
  try {
    localStorage.setItem(cacheKey(projectId), JSON.stringify(data));
  } catch {
    /* storage full or unavailable */
  }
  return data;
}

export const fetchFileAccess = (projectId, fileId) =>
  http.get(`/projects/${projectId}/files/${fileId}/access`).then((r) => r.data);

export const requestAccess = (projectId, fileId) =>
  http.post(`/projects/${projectId}/access-requests`, { fileId }).then((r) => r.data);

export const approveRequest = (projectId, requestId, hours) =>
  http.post(`/projects/${projectId}/access-requests/${requestId}/approve`, { hours }).then((r) => r.data);

export const denyRequest = (projectId, requestId) =>
  http.post(`/projects/${projectId}/access-requests/${requestId}/deny`).then((r) => r.data);

export const revokeAccess = (projectId, fileId, userId) =>
  http.delete(`/projects/${projectId}/files/${fileId}/grants/${userId}`).then((r) => r.data);

export const fetchNotifications = (projectId) =>
  http.get(`/projects/${projectId}/notifications`).then((r) => r.data);

export const markNotificationsRead = (projectId) =>
  http.post(`/projects/${projectId}/notifications/read`).then((r) => r.data);