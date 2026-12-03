// backend/src/routes/room.routes.js
import { Router } from 'express';
import mongoose from 'mongoose';
import { onMemberLeft, reassignOrphanedHosts } from '../services/permissionService.js';
import rateLimit from 'express-rate-limit';
import Room from '../models/Room.js';
import {
  httpError,
  loadNames,
  loadProjectNames,
  roomView,
  createRoom,
  joinRoomWithCode,
  regenerateCode,
  leaveRoom,
  listProjectsForOwner,
  createProjectForRoom,
  selectProjectForRoom,
} from '../services/roomService.js';
import { closeTreeClients } from '../collab/treeEvents.js';
import { closeProjectConnections } from '../collab/syncServer.js';

const router = Router();
const str = (v) => (typeof v === 'string' ? v : '');

// Stop people from guessing codes: 20 wrong codes per account every 15 minutes
const joinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => req.user.id,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Too many wrong codes. Please try again in a few minutes.' },
});

// Loads a room, but only if the logged-in user is a member
async function getMemberRoom(req) {
  const { roomId } = req.params;
  if (!mongoose.isValidObjectId(roomId)) throw httpError(404, 'Room not found.');
  const room = await Room.findOne({ _id: roomId, 'members.userId': req.user.id });
  if (!room) throw httpError(404, 'Room not found.');
  return room;
}

const requireOwner = (room, req, message) => {
  if (room.ownerId.toString() !== req.user.id) throw httpError(403, message);
};

const detailedView = async (room, userId) => {
  const [names, projectNames] = await Promise.all([
    loadNames([room.ownerId, ...room.members.map((m) => m.userId)]),
    loadProjectNames([room.projectId]),
  ]);
  return roomView(room, userId, names, projectNames, { detailed: true });
};

// The room moved to another project: tell everyone still on the old one, then cut them off
function projectLeft(previousProjectId) {
  if (!previousProjectId) return;
  closeTreeClients(previousProjectId, 'project'); // their browsers refresh and move to the new project
  closeProjectConnections(previousProjectId); // and their editor connections to the old files close
}

// My rooms
router.get('/', async (req, res) => {
  const rooms = await Room.find({ 'members.userId': req.user.id }).sort({ updatedAt: -1 });
  const [names, projectNames] = await Promise.all([
    loadNames(rooms.map((r) => r.ownerId)),
    loadProjectNames(rooms.map((r) => r.projectId)),
  ]);
  res.json({ rooms: rooms.map((r) => roomView(r, req.user.id, names, projectNames)) });
});

// Create a room (the creator becomes its owner)
router.post('/', async (req, res) => {
  const name = str(req.body?.name).trim();
  if (name.length < 2 || name.length > 50) {
    return res.status(400).json({ message: 'Room name must be 2 to 50 characters.' });
  }
  const room = await createRoom(req.user.id, name);
  res.status(201).json({ room: await detailedView(room, req.user.id) });
});

// Join a room with its code
router.post('/join', joinLimiter, async (req, res) => {
  const room = await joinRoomWithCode(req.user.id, req.body?.code);
  res.json({ room: await detailedView(room, req.user.id) });
});

// Room details (only the owner also gets the code and its status)
router.get('/:roomId', async (req, res) => {
  const room = await getMemberRoom(req);
  res.json({ room: await detailedView(room, req.user.id) });
});

// New code (owner only, and only when the old one expired and nobody is in the room)
router.post('/:roomId/regenerate-code', async (req, res) => {
  const room = await getMemberRoom(req);
  requireOwner(room, req, 'Only the room owner can generate a new code.');
  const updated = await regenerateCode(room);
  res.json({ room: await detailedView(updated, req.user.id) });
});

// Leave a room (members only)
// Leave a room (members only)
router.post('/:roomId/leave', async (req, res) => {
  const room = await getMemberRoom(req);
  await leaveRoom(room, req.user.id);

  const updated = await Room.findById(room._id);
  if (updated) await onMemberLeft(updated, req.user.id, req.user.name);

  res.json({ left: true });
});

// The owner's projects (to pick one for this room)
router.get('/:roomId/projects', async (req, res) => {
  const room = await getMemberRoom(req);
  requireOwner(room, req, 'Only the room owner can see and choose projects.');
  res.json({ projects: await listProjectsForOwner(req.user.id) });
});

// Create a new project and make this room work on it (owner only)
router.post('/:roomId/project/create', async (req, res) => {
  const room = await getMemberRoom(req);
  requireOwner(room, req, 'Only the room owner can create or choose the project.');

  const name = str(req.body?.name).trim();
  if (name.length < 2 || name.length > 50) {
    return res.status(400).json({ message: 'Project name must be 2 to 50 characters.' });
  }

  const { room: updated, previous } = await createProjectForRoom(room, req.user.id, name);
  projectLeft(previous);
  res.status(201).json({ room: await detailedView(updated, req.user.id) });
});

// Make this room work on one of the owner's existing projects (owner only)
router.post('/:roomId/project/select', async (req, res) => {
  const room = await getMemberRoom(req);
  requireOwner(room, req, 'Only the room owner can create or choose the project.');

  const { room: updated, previous } = await selectProjectForRoom(
    room,
    req.user.id,
    str(req.body?.projectId)
  );
  
  projectLeft(previous);
  res.json({ room: await detailedView(updated, req.user.id) });

  projectLeft(previous);
  await reassignOrphanedHosts(updated); // files whose host isn't in this room go to a member

});

export default router;