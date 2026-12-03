// backend/src/services/activityLogService.js
import ActivityLog from '../models/ActivityLog.js';

// Writes one line in the project's history. A logging problem never breaks the real action.
export async function logActivity({
  projectId,
  actor = null,
  action,
  fileId = null,
  fileName = '',
  target = null,
  hours = null,
  note = '',
}) {
  try {
    await ActivityLog.create({
      projectId: String(projectId),
      actorId: actor?.id ?? null,
      actorName: actor?.name ?? '',
      action,
      fileId,
      fileName,
      targetUserId: target?.id ?? null,
      targetName: target?.name ?? '',
      hours,
      note,
    });
  } catch (err) {
    console.error('Could not write activity log:', err.message);
  }
}