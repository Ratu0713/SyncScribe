// backend/src/models/Notification.js
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const schema = new mongoose.Schema(
  {
    projectId: { type: String, required: true },
    userId: { type: ObjectId, required: true }, // who receives it
    type: {
      type: String,
      required: true,
      enum: [
        'access_requested',
        'access_granted',
        'access_denied',
        'access_revoked',
        'access_expired',
        'host_changed',
      ],
    },
    fileId: { type: ObjectId, default: null },
    fileName: { type: String, default: '' },
    actorId: { type: ObjectId, default: null },
    actorName: { type: String, default: '' },
    requestId: { type: ObjectId, default: null },
    hours: { type: Number, default: null },
    note: { type: String, default: '' },
    readAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

schema.index({ userId: 1, projectId: 1, createdAt: -1 });
// Notifications are removed after 30 days
schema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export default mongoose.models.Notification || mongoose.model('Notification', schema);