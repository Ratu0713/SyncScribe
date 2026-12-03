// backend/src/services/permissionService.js
import '../config/env.js'; // make sure backend/.env is loaded before reading it below
import mongoose from 'mongoose';
import File from '../models/File.js';
import Room from '../models/Room.js';
import User from '../models/User.js';
import AccessGrant from '../models/AccessGrant.js';
import AccessRequest from '../models/AccessRequest.js';
import Notification from '../models/Notification.js';
import { canEditFile } from './accessCheck.js';
import { notify } from './notificationService.js';
import { logActivity } from './activityLogService.js';
import { emitAccessChanged, emitMemberRemoved } from './accessBus.js';

// ---- Rules (change them here) ---------------------------------------------------------
export const ALLOWED_HOURS = [6, 12];
// One "hour" in milliseconds. For quick testing set ACCESS_HOUR_MS=10000 in backend/.env.
const HOUR_MS = Number(process.env.ACCESS_HOUR_MS) || 60 * 60 * 1000;
// ---------------------------------------------------------------------------------------

const httpError = (status, message) => Object.assign(new Error(message), { status });
const idStr = (v) => String(v);

async function userNames(userIds) {
  const ids = [...new Set(userIds.map(idStr))];
  if (ids.length === 0) return new Map();
  const users = await User.find({ _id: { $in: ids } }).select('name');
  return new Map(users.map((u) => [u._id.toString(), u.name]));
}

async function findFile(projectId, fileId) {
  if (!mongoose.isValidObjectId(fileId)) throw httpError(404, 'File not found.');
  const file = await File.findOne({ _id: fileId, projectId: String(projectId) });
  if (!file) throw httpError(404, 'File not found.');
  return file;
}

// ---- What can I do with each file? ----------------------------------------------------
export async function computeAccessMap(projectId, userId) {
  const me = idStr(userId);
  const [files, grants, requests] = await Promise.all([
    File.find({ projectId }).select('ownerId parentId').lean(),
    AccessGrant.find({ projectId, userId, expiresAt: { $gt: new Date() } })
      .select('fileId expiresAt')
      .lean(),
    AccessRequest.find({ projectId, requesterId: userId, status: 'pending' })
      .select('fileId')
      .lean(),
  ]);

  const byId = new Map(files.map((f) => [idStr(f._id), f]));
  const grantUntil = new Map(grants.map((g) => [idStr(g.fileId), g.expiresAt.getTime()]));
  const pending = new Set(requests.map((r) => idStr(r.fileId)));
  const names = await userNames(files.map((f) => f.ownerId));

  const items = {};
  for (const file of files) {
    let hostAbove = false;
    let latest = null;
    let current = file;
    for (let depth = 0; current && depth < 100; depth += 1) {
      if (idStr(current.ownerId) === me) hostAbove = true;
      const until = grantUntil.get(idStr(current._id));
      if (until && (latest === null || until > latest)) latest = until;
      current = current.parentId ? byId.get(idStr(current.parentId)) : null;
    }

    const via = hostAbove ? 'host' : latest !== null ? 'grant' : null;
    items[idStr(file._id)] = {
      hostId: idStr(file.ownerId),
      hostName: names.get(idStr(file.ownerId)) ?? 'Unknown',
      isHost: idStr(file.ownerId) === me,
      canEdit: via !== null,
      via,
      expiresAt: via === 'grant' ? new Date(latest).toISOString() : null,
      requestPending: pending.has(idStr(file._id)),
    };
  }
  return { serverTime: Date.now(), items };
}

// ---- Asking for access ----------------------------------------------------------------
export async function requestAccess(projectId, user, fileId) {
  const file = await findFile(projectId, fileId);

  if (idStr(file.ownerId) === user.id) throw httpError(400, 'You are the host of this item.');

  const access = await canEditFile(projectId, file._id, user.id);
  if (access.canEdit) throw httpError(409, 'You already have edit access to this item.');

  let request;
  try {
    request = await AccessRequest.create({
      projectId: String(projectId),
      fileId: file._id,
      fileName: file.name,
      requesterId: user.id,
      requesterName: user.name,
      hostId: file.ownerId,
    });
  } catch (err) {
    if (err.code === 11000) {
      throw httpError(409, 'You already asked for access. Waiting for the host to answer.');
    }
    throw err;
  }

  await notify({
    projectId,
    userId: file.ownerId,
    type: 'access_requested',
    fileId: file._id,
    fileName: file.name,
    actor: user,
    requestId: request._id,
  });
  await logActivity({
    projectId,
    actor: user,
    action: 'access_requested',
    fileId: file._id,
    fileName: file.name,
  });

  return { requestId: request._id.toString() };
}

// ---- The host answers -----------------------------------------------------------------
export async function decideRequest(projectId, host, requestId, decision, hours) {
  if (!mongoose.isValidObjectId(requestId)) throw httpError(404, 'This request is no longer available.');
  const approve = decision === 'approve';
  if (approve && !ALLOWED_HOURS.includes(hours)) {
    throw httpError(400, `Choose ${ALLOWED_HOURS.join(' or ')} hours.`);
  }

  // Claim the request first, so two quick clicks can't answer it twice
  const claimed = await AccessRequest.findOneAndUpdate(
    { _id: requestId, projectId: String(projectId), hostId: host.id, status: 'pending' },
    { $set: { status: approve ? 'approved' : 'denied', decidedAt: new Date(), ...(approve ? { hours } : {}) } },
    { new: true }
  );

  if (!claimed) {
    const existing = await AccessRequest.findOne({ _id: requestId, projectId: String(projectId) }).select(
      'status hostId'
    );
    if (!existing) throw httpError(404, 'This request is no longer available.');
    if (idStr(existing.hostId) !== host.id) throw httpError(403, 'Only the host can answer this request.');
    throw httpError(409, `This request was already ${existing.status}.`);
  }

  const file = await File.findOne({ _id: claimed.fileId, projectId: String(projectId) });
  if (!file || idStr(file.ownerId) !== host.id) {
    // The item was deleted or changed hands while we were deciding: put the request back
    await AccessRequest.updateOne(
      { _id: claimed._id },
      { $set: { status: 'pending' }, $unset: { decidedAt: 1, hours: 1 } }
    );
    throw httpError(409, 'This item changed in the meantime. Please refresh.');
  }

  const target = { id: idStr(claimed.requesterId), name: claimed.requesterName };

  if (approve) {
    await AccessGrant.findOneAndUpdate(
      { projectId: String(projectId), fileId: file._id, userId: claimed.requesterId },
      {
        $set: {
          grantedBy: host.id,
          hours,
          expiresAt: new Date(Date.now() + hours * HOUR_MS),
          expiredNotified: false,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    await notify({
      projectId,
      userId: claimed.requesterId,
      type: 'access_granted',
      fileId: file._id,
      fileName: file.name,
      actor: host,
      hours,
    });
    await logActivity({
      projectId,
      actor: host,
      action: 'access_granted',
      fileId: file._id,
      fileName: file.name,
      target,
      hours,
    });
    emitAccessChanged(projectId); // the editor becomes writable for them right away
  } else {
    await notify({
      projectId,
      userId: claimed.requesterId,
      type: 'access_denied',
      fileId: file._id,
      fileName: file.name,
      actor: host,
    });
    await logActivity({
      projectId,
      actor: host,
      action: 'access_denied',
      fileId: file._id,
      fileName: file.name,
      target,
    });
    emitAccessChanged(projectId);
  }

  return { status: claimed.status };
}

// ---- The host ends someone's access early ---------------------------------------------
export async function revokeGrant(projectId, host, fileId, targetUserId) {
  const file = await findFile(projectId, fileId);
  if (idStr(file.ownerId) !== host.id) throw httpError(403, 'Only the host can end access.');
  if (!mongoose.isValidObjectId(targetUserId)) throw httpError(404, 'That person has no active access.');

  const now = new Date();
  const grant = await AccessGrant.findOneAndUpdate(
    { projectId: String(projectId), fileId: file._id, userId: targetUserId, expiresAt: { $gt: now } },
    { $set: { expiresAt: now, expiredNotified: true } },
    { new: true }
  );
  if (!grant) throw httpError(404, 'That person has no active access to end.');

  const names = await userNames([targetUserId]);
  await notify({
    projectId,
    userId: targetUserId,
    type: 'access_revoked',
    fileId: file._id,
    fileName: file.name,
    actor: host,
  });
  await logActivity({
    projectId,
    actor: host,
    action: 'access_revoked',
    fileId: file._id,
    fileName: file.name,
    target: { id: targetUserId, name: names.get(idStr(targetUserId)) ?? '' },
  });
  emitAccessChanged(projectId);
}

// ---- Details for one file (the Access dialog) -----------------------------------------
export async function getFileAccess(projectId, user, fileId) {
  const file = await findFile(projectId, fileId);
  const isHost = idStr(file.ownerId) === user.id;

  const [access, pending, names] = await Promise.all([
    canEditFile(projectId, file._id, user.id),
    AccessRequest.exists({ fileId: file._id, requesterId: user.id, status: 'pending' }),
    userNames([file.ownerId]),
  ]);

  const result = {
    serverTime: Date.now(),
    file: { id: idStr(file._id), name: file.name, type: file.type },
    host: { id: idStr(file.ownerId), name: names.get(idStr(file.ownerId)) ?? 'Unknown', isMe: isHost },
    me: {
      canEdit: access.canEdit,
      via: access.via,
      expiresAt: access.via === 'grant' && access.until ? new Date(access.until).toISOString() : null,
      requestPending: Boolean(pending),
    },
  };

  if (isHost) {
    const [grants, requests] = await Promise.all([
      AccessGrant.find({ projectId: String(projectId), fileId: file._id, expiresAt: { $gt: new Date() } }).sort({
        expiresAt: 1,
      }),
      AccessRequest.find({ fileId: file._id, status: 'pending' }).sort({ createdAt: 1 }),
    ]);
    const grantNames = await userNames(grants.map((g) => g.userId));
    result.grants = grants.map((g) => ({
      userId: idStr(g.userId),
      name: grantNames.get(idStr(g.userId)) ?? 'Unknown',
      expiresAt: g.expiresAt.toISOString(),
      hours: g.hours,
    }));
    result.requests = requests.map((r) => ({
      id: idStr(r._id),
      requesterId: idStr(r.requesterId),
      name: r.requesterName,
      createdAt: r.createdAt,
    }));
  }
  return result;
}

// ---- Notifications --------------------------------------------------------------------
export async function listNotifications(projectId, userId) {
  const items = await Notification.find({ projectId: String(projectId), userId })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean();

  const requestIds = items.filter((n) => n.requestId).map((n) => n.requestId);
  const requests = requestIds.length
    ? await AccessRequest.find({ _id: { $in: requestIds } }).select('status hostId').lean()
    : [];
  const requestById = new Map(requests.map((r) => [idStr(r._id), r]));

  const unread = await Notification.countDocuments({ projectId: String(projectId), userId, readAt: null });

  return {
    unread,
    items: items.map((n) => {
      const request = n.requestId ? requestById.get(idStr(n.requestId)) : null;
      return {
        id: idStr(n._id),
        type: n.type,
        fileId: n.fileId ? idStr(n.fileId) : null,
        fileName: n.fileName,
        actorName: n.actorName,
        hours: n.hours,
        note: n.note,
        createdAt: n.createdAt,
        read: Boolean(n.readAt),
        request: n.requestId
          ? {
              id: idStr(n.requestId),
              status: request ? request.status : 'gone',
              actionable: Boolean(request && request.status === 'pending' && idStr(request.hostId) === idStr(userId)),
            }
          : null,
      };
    }),
  };
}

export async function markNotificationsRead(projectId, userId) {
  await Notification.updateMany(
    { projectId: String(projectId), userId, readAt: null },
    { $set: { readAt: new Date() } }
  );
}

// ---- When a host is no longer in the room ---------------------------------------------
// Every file or folder whose host is not a member of the room goes to:
//   1. the first person who was ever given access to it and is still a member, or
//   2. the earliest-joined member (normally the room owner).
export async function reassignOrphanedHosts(room, { leaverName = null } = {}) {
  if (!room?.projectId) return 0;
  const projectId = room.projectId;
  const memberIds = room.members.map((m) => idStr(m.userId));
  if (memberIds.length === 0) return 0;

  const orphaned = await File.find({ projectId, ownerId: { $nin: memberIds } });
  if (orphaned.length === 0) return 0;

  const grants = await AccessGrant.find({
    projectId,
    fileId: { $in: orphaned.map((f) => f._id) },
    userId: { $in: memberIds },
  })
    .sort({ createdAt: 1 })
    .select('fileId userId')
    .lean();

  const firstGrantee = new Map();
  for (const g of grants) {
    const key = idStr(g.fileId);
    if (!firstGrantee.has(key)) firstGrantee.set(key, idStr(g.userId));
  }
  const fallback = memberIds[0];

  const byNewHost = new Map(); // new host id -> files
  for (const file of orphaned) {
    const newHost = firstGrantee.get(idStr(file._id)) ?? fallback;
    await File.updateOne({ _id: file._id }, { $set: { ownerId: newHost } });
    // You can't ask yourself for access
    await AccessRequest.deleteMany({ fileId: file._id, requesterId: newHost, status: 'pending' });
    await AccessRequest.updateMany({ fileId: file._id, status: 'pending' }, { $set: { hostId: newHost } });

    if (!byNewHost.has(newHost)) byNewHost.set(newHost, []);
    byNewHost.get(newHost).push(file);
  }

  const names = await userNames([...byNewHost.keys()]);
  const why = leaverName ? `${leaverName} left the room` : 'its previous host is no longer in this room';

  for (const [hostId, files] of byNewHost) {
    const hostUser = { id: hostId, name: names.get(hostId) ?? '' };

    if (files.length > 10) {
      await notify({ projectId, userId: hostId, type: 'host_changed', fileName: `${files.length} items`, note: why });
    } else {
      for (const f of files) {
        await notify({ projectId, userId: hostId, type: 'host_changed', fileId: f._id, fileName: f.name, note: why });
      }
    }
    for (const f of files) {
      await logActivity({ projectId, actor: null, action: 'host_changed', fileId: f._id, fileName: f.name, target: hostUser, note: why });
    }

    // Requests that were waiting for the old host now wait for this person
    const pending = await AccessRequest.find({ fileId: { $in: files.map((f) => f._id) }, status: 'pending' });
    for (const r of pending) {
      await notify({
        projectId,
        userId: hostId,
        type: 'access_requested',
        fileId: r.fileId,
        fileName: r.fileName,
        actor: { id: r.requesterId, name: r.requesterName },
        requestId: r._id,
      });
    }
  }

  emitAccessChanged(projectId);
  return orphaned.length;
}

// Someone left the room: end their access, drop their requests, hand over what they hosted
export async function onMemberLeft(room, leaverId, leaverName) {
  if (room.projectId) {
    const now = new Date();
    await AccessGrant.updateMany(
      { projectId: room.projectId, userId: leaverId, expiresAt: { $gt: now } },
      { $set: { expiresAt: now, expiredNotified: true } }
    );
    await AccessRequest.deleteMany({ projectId: room.projectId, requesterId: leaverId });
    await reassignOrphanedHosts(room, { leaverName });
    emitMemberRemoved(room.projectId, leaverId);
  }
}

// Old files (from before hosts existed) may belong to nobody in the room.
// Fix that once per project each time the server starts.
const checkedProjects = new Set();

export async function ensureHostsOnce(projectId) {
  if (checkedProjects.has(projectId)) return;
  checkedProjects.add(projectId);
  const room = await Room.findOne({ projectId });
  if (room) await reassignOrphanedHosts(room);
}