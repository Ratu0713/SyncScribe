// backend/src/services/notificationService.js
import Notification from '../models/Notification.js';
import { emitNotify } from './accessBus.js';

export async function notify({
  projectId,
  userId,
  type,
  fileId = null,
  fileName = '',
  actor = null,
  requestId = null,
  hours = null,
  note = '',
}) {
  try {
    await Notification.create({
      projectId: String(projectId),
      userId,
      type,
      fileId,
      fileName,
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? '',
      requestId,
      hours,
      note,
    });
    emitNotify(projectId, userId); // tells the person's open browser to look at its inbox
  } catch (err) {
    console.error('Could not save notification:', err.message);
  }
}