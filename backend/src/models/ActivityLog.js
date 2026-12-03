// backend/src/models/ActivityLog.js
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const schema = new mongoose.Schema(
  {
    projectId: { type: String, required: true },
    actorId: { type: ObjectId, default: null },
    actorName: { type: String, default: '' },
    action: {
      type: String,
      required: true,
      enum: [
        'file_created',
        'file_renamed',
        'file_deleted',
        'access_requested',
        'access_granted',
        'access_denied',
        'access_revoked',
        'host_changed',
      ],
    },
    fileId: { type: ObjectId, default: null },
    fileName: { type: String, default: '' },
    targetUserId: { type: ObjectId, default: null },
    targetName: { type: String, default: '' },
    hours: { type: Number, default: null },
    note: { type: String, default: '' },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

schema.index({ projectId: 1, createdAt: -1 });

export default mongoose.models.ActivityLog || mongoose.model('ActivityLog', schema);