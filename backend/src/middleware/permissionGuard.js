// backend/src/middleware/permissionGuard.js
import mongoose from 'mongoose';
import File from '../models/File.js';
import User from '../models/User.js';

// For routes that only the host of the file or folder may use (rename, delete)
export async function requireFileHost(req, res, next) {
  const { projectId, fileId } = req.params;
  if (!mongoose.isValidObjectId(fileId)) {
    return res.status(400).json({ message: 'Invalid file id' });
  }

  const file = await File.findOne({ _id: fileId, projectId });
  if (!file) return res.status(404).json({ message: 'File not found' });

  if (file.ownerId.toString() !== req.user.id) {
    const host = await User.findById(file.ownerId).select('name');
    return res
      .status(403)
      .json({ message: `Only the host (${host?.name ?? 'its host'}) can do that.` });
  }

  req.targetFile = file;
  next();
}