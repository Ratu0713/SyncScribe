// backend/src/middleware/authMiddleware.js
import { authenticateToken } from '../services/authService.js';

// Only the live-updates stream may send the token in the URL,
// because EventSource cannot set headers.
const EVENTS_PATH = /^\/projects\/[^/]+\/events$/;

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  let token = header.startsWith('Bearer ') ? header.slice(7).trim() : null;

  if (!token && req.method === 'GET' && EVENTS_PATH.test(req.path)) {
    token = typeof req.query.token === 'string' ? req.query.token : null;
  }
  if (!token) return res.status(401).json({ message: 'Please log in.' });

  const user = await authenticateToken(token);
  if (!user) {
    return res.status(401).json({ message: 'Your session has expired. Please log in again.' });
  }

  req.user = { id: user._id.toString(), name: user.name, email: user.email };
  next();
}