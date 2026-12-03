// backend/src/services/accessBus.js
// A small message board that lets the access code tell the live-update and
// WebSocket code that something changed, without those files importing each other.
import { EventEmitter } from 'events';

export const accessBus = new EventEmitter();
accessBus.setMaxListeners(50);

// Access, hosts or grants changed in a project: everyone should look again
export const emitAccessChanged = (projectId) => accessBus.emit('changed', String(projectId));

// A new notification exists for this user
export const emitNotify = (projectId, userId) =>
  accessBus.emit('notify', String(projectId), String(userId));

// This user is no longer a member: close their connections
export const emitMemberRemoved = (projectId, userId) =>
  accessBus.emit('removed', String(projectId), String(userId));