// backend/src/models/Room.js
import mongoose from 'mongoose';

const memberSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    joinedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const roomSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 50 },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // The project this room is working on. null until the owner creates or picks one.
    projectId: { type: String, default: null },
    code: { type: String, required: true, unique: true },
    // When the code stops accepting new people (unless someone is in the room)
    codeExpiresAt: { type: Date, required: true },
    members: { type: [memberSchema], default: [] },
  },
  { timestamps: true }
);

roomSchema.index({ 'members.userId': 1 });

// A project can be open in only one room at a time (rooms with no project are not counted)
roomSchema.index(
  { projectId: 1 },
  { unique: true, partialFilterExpression: { projectId: { $type: 'string' } } }
);

export default mongoose.models.Room || mongoose.model('Room', roomSchema);