// backend/src/services/accessSweeper.js
// Every 30 seconds: find temporary access that just ended and tell the person.
import AccessGrant from '../models/AccessGrant.js';
import File from '../models/File.js';
import { notify } from './notificationService.js';
import { emitAccessChanged } from './accessBus.js';

export function startAccessSweeper() {
  const run = async () => {
    try {
      const due = await AccessGrant.find({
        expiresAt: { $lte: new Date() },
        expiredNotified: { $ne: true },
      }).limit(200);
      if (due.length === 0) return;

      const files = await File.find({ _id: { $in: due.map((g) => g.fileId) } }).select('name');
      const nameOf = new Map(files.map((f) => [f._id.toString(), f.name]));
      const projects = new Set();

      for (const grant of due) {
        // Claim it first, so it is only announced once
        const claimed = await AccessGrant.updateOne(
          { _id: grant._id, expiredNotified: { $ne: true } },
          { $set: { expiredNotified: true } }
        );
        if (claimed.modifiedCount === 0) continue;

        const fileName = nameOf.get(grant.fileId.toString());
        projects.add(grant.projectId);
        if (fileName) {
          await notify({
            projectId: grant.projectId,
            userId: grant.userId,
            type: 'access_expired',
            fileId: grant.fileId,
            fileName,
          });
        }
      }
      projects.forEach((projectId) => emitAccessChanged(projectId));
    } catch (err) {
      console.error('Access sweeper failed:', err.message);
    }
  };

  const timer = setInterval(run, 30000);
  timer.unref?.();
  run(); // also catches up on anything that ended while the server was off
  return timer;
}