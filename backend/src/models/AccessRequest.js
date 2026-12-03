// backend/src/models/AccessRequest.js
import mongoose from 'mongoose';

const { ObjectId } = mongoose.Schema.Types;

const schema = new mongoose.Schema(
  {
    projectId: { type: String, required: true, index: true },
    fileId: { type: ObjectId, required: true },
    fileName: { type: String, default: '' },
    requesterId: { type: ObjectId, required: true },
    requesterName: { type: String, default: '' },
    hostId: { type: ObjectId, required: true }, // who must answer (changes if the host leaves)
    status: { type: String, enum: ['pending', 'approved', 'denied'], default: 'pending' },
    hours: { type: Number, default: null },
    decidedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// A person can have only one open request per item
schema.index(
  { fileId: 1, requesterId: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);
schema.index({ hostId: 1, status: 1 });
// Requests nobody answers disappear after 7 days (the person can ask again)
schema.index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 });

export default mongoose.models.AccessRequest || mongoose.model('AccessRequest', schema);