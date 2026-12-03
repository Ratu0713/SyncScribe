// backend/src/app.js
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { config } from './config/env.js';
import authRoutes from './routes/auth.routes.js';
import roomRoutes from './routes/room.routes.js';
import fileRoutes from './routes/file.routes.js';
import permissionRoutes from './routes/permission.routes.js';
import { requireAuth } from './middleware/authMiddleware.js';
import { requireProjectMember } from './middleware/roomAccess.js';

const app = express();

app.disable('x-powered-by');
// Behind nginx or the AWS load balancer: use each user's real address for rate limits
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);
app.use(cors({ origin: config.clientOrigins }));
app.use(express.json());

// Health check for Docker and the AWS load balancer (no login needed)
app.get('/api/health', (req, res) => {
  const connected = mongoose.connection.readyState === 1;
  res.status(connected ? 200 : 503).json({ ok: connected });
});

// Open routes: register, verify, resend, login (and /me, which checks its own token)
app.use('/api/auth', authRoutes);

// Everything below needs a login
app.use('/api', requireAuth);

// Rooms: create, join, list, details
app.use('/api/rooms', roomRoutes);

// Anything inside a project needs membership in the room that owns it
app.use('/api/projects/:projectId', requireProjectMember);
app.use('/api', fileRoutes);
app.use('/api', permissionRoutes);

// Last stop for errors (Express 5 sends failed async routes here)
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ message: status >= 500 ? 'Internal server error' : err.message });
});

export default app;