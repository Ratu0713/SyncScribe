// backend/src/services/accessCheck.js
import mongoose from 'mongoose';
import File from '../models/File.js';
import AccessGrant from '../models/AccessGrant.js';

// Can this user edit this file's text right now?
// Yes if they host it or a folder above it, or hold an active grant on it or a folder above it.
// `until` is the moment the access ends (null when it never ends, like for a host).
export async function canEditFile(projectId, fileId, userId) {
  const none = { exists: false, canEdit: false, until: null, via: null };
  if (!mongoose.isValidObjectId(fileId) || !mongoose.isValidObjectId(userId)) return none;

  // The file, then its parent folder, then that folder's parent, and so on
  const chain = [];
  let currentId = fileId;
  for (let depth = 0; currentId && depth < 100; depth += 1) {
    const file = await File.findOne({ _id: currentId, projectId: String(projectId) })
      .select('ownerId parentId')
      .lean();
    if (!file) break;
    chain.push(file);
    currentId = file.parentId;
  }
  if (chain.length === 0) return none;

  const me = String(userId);
  if (chain.some((f) => String(f.ownerId) === me)) {
    return { exists: true, canEdit: true, until: null, via: 'host' };
  }

  const grants = await AccessGrant.find({
    projectId: String(projectId),
    userId,
    fileId: { $in: chain.map((f) => f._id) },
    expiresAt: { $gt: new Date() },
  })
    .select('expiresAt')
    .lean();

  if (grants.length > 0) {
    const latest = Math.max(...grants.map((g) => g.expiresAt.getTime()));
    return { exists: true, canEdit: true, until: latest, via: 'grant' };
  }
  return { exists: true, canEdit: false, until: null, via: null };
}