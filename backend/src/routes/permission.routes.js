// backend/src/routes/permission.routes.js
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  computeAccessMap,
  ensureHostsOnce,
  requestAccess,
  decideRequest,
  revokeGrant,
  getFileAccess,
  listNotifications,
  markNotificationsRead,
} from '../services/permissionService.js';

const router = Router();
const str = (v) => (typeof v === 'string' ? v : '');

// Stop request spam: 30 requests per account every 15 minutes
const requestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  keyGenerator: (req) => req.user.id,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Too many requests. Please try again in a few minutes.' },
});

// What can I do with each file? (read-only, editable, host, time left)
router.get('/projects/:projectId/access', async (req, res) => {
  await ensureHostsOnce(req.params.projectId);
  res.json(await computeAccessMap(req.params.projectId, req.user.id));
});

// Details for one file: who hosts it, and for the host, who has access and who is waiting
router.get('/projects/:projectId/files/:fileId/access', async (req, res) => {
  res.json(await getFileAccess(req.params.projectId, req.user, req.params.fileId));
});

// Ask the host for edit access
router.post('/projects/:projectId/access-requests', requestLimiter, async (req, res) => {
  const result = await requestAccess(req.params.projectId, req.user, str(req.body?.fileId));
  res.status(201).json(result);
});

// The host approves for 6 or 12 hours
router.post('/projects/:projectId/access-requests/:requestId/approve', async (req, res) => {
  const result = await decideRequest(
    req.params.projectId,
    req.user,
    req.params.requestId,
    'approve',
    Number(req.body?.hours)
  );
  res.json(result);
});

// The host says no
router.post('/projects/:projectId/access-requests/:requestId/deny', async (req, res) => {
  const result = await decideRequest(req.params.projectId, req.user, req.params.requestId, 'deny');
  res.json(result);
});

// The host ends someone's access early
router.delete('/projects/:projectId/files/:fileId/grants/:userId', async (req, res) => {
  await revokeGrant(req.params.projectId, req.user, req.params.fileId, req.params.userId);
  res.json({ revoked: true });
});

// My notifications for this project
router.get('/projects/:projectId/notifications', async (req, res) => {
  res.json(await listNotifications(req.params.projectId, req.user.id));
});

router.post('/projects/:projectId/notifications/read', async (req, res) => {
  await markNotificationsRead(req.params.projectId, req.user.id);
  res.json({ ok: true });
});

export default router;