// backend/src/models/AccessGrant.js
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const schema = new mongoose.Schema(
  {
    projectId: { type: String, required: true, index: true },
    fileId: { type: ObjectId, required: true }, // a file, or a folder (which covers everything inside)
    userId: { type: ObjectId, required: true },
    grantedBy: { type: ObjectId, required: true },
    hours: { type: Number, required: true },
    expiresAt: { type: Date, required: true },
    expiredNotified: { type: Boolean, default: false },
  },
  { timestamps: true } // createdAt = when this person was FIRST given access (used when a host leaves)
);

// One record per person per item. Granting again just extends the time.
schema.index({ fileId: 1, userId: 1 }, { unique: true });
schema.index({ userId: 1, projectId: 1, expiresAt: 1 });
schema.index({ expiresAt: 1, expiredNotified: 1 });

export default mongoose.models.AccessGrant || mongoose.model('AccessGrant', schema);