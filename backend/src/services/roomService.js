// backend/src/services/roomService.js
import '../config/env.js'; // make sure backend/.env is loaded before reading it below
import crypto from 'crypto';
import mongoose from 'mongoose';
import Room from '../models/Room.js';
import Project from '../models/Project.js';
import User from '../models/User.js';

// ---- Rules (change them here) -------------------------------------------------------
// Codes use 32 characters with no look-alikes (no 0/O, 1/I)
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 8;
// Idle time before a code expires. For testing, set ROOM_CODE_TTL_MINUTES=1 in backend/.env.
export const CODE_IDLE_MS = (Number(process.env.ROOM_CODE_TTL_MINUTES) || 120) * 60 * 1000;
export const MAX_MEMBERS = 50;
export const MAX_OWNED_ROOMS = 10;
export const MAX_PROJECTS = 20; // projects one person can create
// --------------------------------------------------------------------------------------

export const httpError = (status, message) => Object.assign(new Error(message), { status });

export function generateCode() {
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    out += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  }
  return out;
}

export const normalizeCode = (input) =>
  String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const formatCode = (code) => `${code.slice(0, 4)}-${code.slice(4)}`;

const newExpiry = () => new Date(Date.now() + CODE_IDLE_MS);

// ---- Who is in a room right now ------------------------------------------------------
// Kept in memory. Each open workspace holds a live-updates connection, which counts
// as "in the room". After a backend restart this fills up again as browsers reconnect.
const presence = new Map(); // roomId -> Map(userId -> number of open connections)

function joinersOnline(roomId, ownerId) {
  const users = presence.get(roomId);
  if (!users) return 0;
  let count = 0;
  for (const uid of users.keys()) {
    if (uid !== String(ownerId)) count += 1;
  }
  return count;
}

export const isOnline = (roomId, userId) => presence.get(roomId)?.has(String(userId)) ?? false;

// `res` is the live-updates response. When it closes, the person has left the workspace.
export function trackPresence(room, userId, res) {
  const roomId = room._id.toString();
  const uid = String(userId);

  let users = presence.get(roomId);
  if (!users) {
    users = new Map();
    presence.set(roomId, users);
  }
  users.set(uid, (users.get(uid) || 0) + 1);

  let closed = false;
  res.on('close', () => {
    if (closed) return;
    closed = true;

    const remaining = (users.get(uid) || 1) - 1;
    if (remaining <= 0) users.delete(uid);
    else users.set(uid, remaining);
    if (users.size === 0 && presence.get(roomId) === users) presence.delete(roomId);

    // The last joiner just left: the 2-hour idle clock starts again
    if (uid !== String(room.ownerId) && joinersOnline(roomId, room.ownerId) === 0) {
      Room.updateOne({ _id: room._id }, { $set: { codeExpiresAt: newExpiry() } }).catch((err) =>
        console.error('Could not restart the code timer:', err.message)
      );
    }
  });
}

// ---- The code: valid, in use, or expired ---------------------------------------------
export function codeState(room, now = Date.now()) {
  const onlineJoiners = joinersOnline(room._id.toString(), room.ownerId);
  const inUse = onlineJoiners > 0;
  const expired = !inUse && room.codeExpiresAt.getTime() <= now;
  return {
    inUse,
    expired,
    onlineJoiners,
    expiresAt: room.codeExpiresAt,
    // Your rule: a new code only once the old one expired AND nobody is in the room
    canRegenerate: !inUse && expired,
  };
}

// ---- What the browser gets to see ----------------------------------------------------
export async function loadNames(userIds) {
  const ids = [...new Set(userIds.map((id) => String(id)))];
  const users = await User.find({ _id: { $in: ids } }).select('name');
  return new Map(users.map((u) => [u._id.toString(), u.name]));
}

export async function loadProjectNames(projectIds) {
  const ids = [
    ...new Set(projectIds.filter((id) => id && mongoose.isValidObjectId(id)).map(String)),
  ];
  if (ids.length === 0) return new Map();
  const projects = await Project.find({ _id: { $in: ids } }).select('name');
  return new Map(projects.map((p) => [p._id.toString(), p.name]));
}

export function roomView(room, userId, names, projectNames, { detailed = false } = {}) {
  const uid = String(userId);
  const roomId = room._id.toString();
  const ownerId = room.ownerId.toString();
  const isOwner = ownerId === uid;

  const view = {
    id: roomId,
    name: room.name,
    projectId: room.projectId ?? null,
    projectName: room.projectId ? projectNames.get(room.projectId) ?? null : null,
    isOwner,
    ownerName: names.get(ownerId) ?? 'Unknown',
    memberCount: room.members.length,
    createdAt: room.createdAt,
  };
  if (!detailed) return view;

  view.members = room.members.map((m) => {
    const id = m.userId.toString();
    return {
      id,
      name: names.get(id) ?? 'Unknown',
      isOwner: id === ownerId,
      online: isOnline(roomId, id),
    };
  });
  view.serverTime = Date.now(); // lets the browser's countdown ignore clock differences

  if (isOwner) {
    const state = codeState(room);
    view.code = {
      value: room.code,
      formatted: formatCode(room.code),
      expiresAt: state.expiresAt,
      inUse: state.inUse,
      expired: state.expired,
      onlineJoiners: state.onlineJoiners,
      canRegenerate: state.canRegenerate,
    };
  }
  return view;
}

// ---- Room actions --------------------------------------------------------------------
export async function createRoom(ownerId, name) {
  const owned = await Room.countDocuments({ ownerId });
  if (owned >= MAX_OWNED_ROOMS) {
    throw httpError(409, `You can own up to ${MAX_OWNED_ROOMS} rooms.`);
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const room = new Room({
      name,
      ownerId,
      code: generateCode(),
      codeExpiresAt: newExpiry(),
      members: [{ userId: ownerId }],
      // projectId stays null: the owner creates or picks the project next
    });

    try {
      await room.save();
      return room;
    } catch (err) {
      if (err.code === 11000 && err.keyPattern?.code) continue; // that code already exists, try another
      throw err;
    }
  }
  throw httpError(500, 'Could not create a room code. Please try again.');
}

export async function joinRoomWithCode(userId, rawCode) {
  const invalid = () => httpError(404, 'Invalid or expired code.'); // same message for both on purpose
  const code = normalizeCode(rawCode);
  if (code.length !== CODE_LENGTH) throw invalid();

  const room = await Room.findOne({ code });
  if (!room) throw invalid();

  const uid = String(userId);
  if (room.members.some((m) => m.userId.toString() === uid)) return room; // already in: just open it

  if (codeState(room).expired) throw invalid();
  if (room.members.length >= MAX_MEMBERS) throw httpError(409, 'This room is full.');

  // Atomic, so two quick requests can't add the same person twice
  const updated = await Room.findOneAndUpdate(
    { _id: room._id, 'members.userId': { $ne: userId } },
    { $push: { members: { userId } }, $set: { codeExpiresAt: newExpiry() } },
    { new: true }
  );
  return updated ?? (await Room.findById(room._id));
}

export async function regenerateCode(room) {
  const state = codeState(room);

  if (state.inUse) {
    throw httpError(
      409,
      `The code is in use: ${state.onlineJoiners} member${state.onlineJoiners === 1 ? ' is' : 's are'} in the room. ` +
        'You can generate a new code once everyone has left and the code has expired.'
    );
  }
  // To allow replacing a valid-but-unused code early, delete the next 3 lines.
  if (!state.expired) {
    throw httpError(409, 'The current code is still valid. You can generate a new one after it expires.');
  }

  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const updated = await Room.findOneAndUpdate(
        { _id: room._id, codeExpiresAt: room.codeExpiresAt }, // nothing changed in the meantime
        { code: generateCode(), codeExpiresAt: newExpiry() },
        { new: true }
      );
      if (!updated) throw httpError(409, 'The room just changed. Please try again.');
      return updated;
    } catch (err) {
      if (err.code === 11000 && err.keyPattern?.code) continue;
      throw err;
    }
  }
  throw httpError(500, 'Could not create a room code. Please try again.');
}

export async function leaveRoom(room, userId) {
  if (room.ownerId.toString() === String(userId)) {
    throw httpError(400, "You own this room, so you can't leave it.");
  }
  await Room.updateOne({ _id: room._id }, { $pull: { members: { userId } } });
}

// ---- Project actions (the owner's choice for a room) ---------------------------------

// The owner's projects, and which room (if any) each one is open in
export async function listProjectsForOwner(ownerId) {
  const projects = await Project.find({ ownerId }).sort({ updatedAt: -1 });
  const ids = projects.map((p) => p._id.toString());
  const rooms = ids.length ? await Room.find({ projectId: { $in: ids } }).select('name projectId') : [];
  const roomOf = new Map(rooms.map((r) => [r.projectId, { id: r._id.toString(), name: r.name }]));

  return projects.map((p) => ({
    id: p._id.toString(),
    name: p.name,
    createdAt: p.createdAt,
    attachedRoom: roomOf.get(p._id.toString()) ?? null,
  }));
}

// Makes the room work on this project. `previous` is the project it left (if any),
// so the route can tell the people who were on it.
async function attachProject(room, projectId) {
  const previous = room.projectId ?? null;
  let updated;
  try {
    updated = await Room.findOneAndUpdate(
      { _id: room._id, ownerId: room.ownerId },
      { $set: { projectId } },
      { new: true }
    );
  } catch (err) {
    if (err.code === 11000) {
      throw httpError(
        409,
        'That project is already open in another room. Switch that room to a different project first.'
      );
    }
    throw err;
  }
  if (!updated) throw httpError(404, 'Room not found.');
  return { room: updated, previous: previous && previous !== projectId ? previous : null };
}

export async function createProjectForRoom(room, userId, name) {
  const count = await Project.countDocuments({ ownerId: userId });
  if (count >= MAX_PROJECTS) {
    throw httpError(409, `You can create up to ${MAX_PROJECTS} projects.`);
  }

  let project;
  try {
    project = await Project.create({ name, ownerId: userId });
  } catch (err) {
    if (err.code === 11000) throw httpError(409, 'You already have a project with that name.');
    throw err;
  }

  try {
    return await attachProject(room, project._id.toString());
  } catch (err) {
    await Project.deleteOne({ _id: project._id }); // don't leave an unused project behind
    throw err;
  }
}

export async function selectProjectForRoom(room, userId, projectId) {
  if (!mongoose.isValidObjectId(projectId)) throw httpError(400, 'Invalid project.');

  // Only your own projects can be chosen
  const project = await Project.findOne({ _id: projectId, ownerId: userId });
  if (!project) throw httpError(404, 'Project not found.');

  if (room.projectId === project._id.toString()) return { room, previous: null }; // already the one
  return attachProject(room, project._id.toString());
}

// ---- Access checks (used by the middleware and the WebSocket server) -----------------
export async function findRoomForMember(projectId, userId) {
  if (!mongoose.isValidObjectId(userId)) return null;
  return Room.findOne({ projectId: String(projectId), 'members.userId': userId }).select(
    'ownerId projectId name'
  );
}

export async function isProjectMember(projectId, userId) {
  if (!mongoose.isValidObjectId(userId)) return false;
  return Boolean(await Room.exists({ projectId: String(projectId), 'members.userId': userId }));
}