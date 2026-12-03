// backend/src/middleware/roomAccess.js
import { findRoomForMember } from '../services/roomService.js';

// For /api/projects/:projectId/...: only members of the room that owns the project get in.
// Strangers get the same "not found" as a project that doesn't exist.
export async function requireProjectMember(req, res, next) {
  const room = await findRoomForMember(req.params.projectId, req.user.id);
  if (!room) return res.status(404).json({ message: 'Project not found.' });
  req.room = room;
  next();
}