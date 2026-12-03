// backend/src/services/authService.js
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { config } from '../config/env.js';
import User from '../models/User.js';

export function signToken(user) {
  return jwt.sign({ sub: user._id.toString() }, config.jwtSecret, {
    algorithm: 'HS256',
    expiresIn: config.jwtExpiresIn,
  });
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    return null;
  }
}

// Turns a token into a verified user (or null). Used by REST routes and WebSockets.
export async function authenticateToken(token) {
  if (!token || typeof token !== 'string') return null;
  const payload = verifyToken(token);
  if (!payload || !mongoose.isValidObjectId(payload.sub)) return null;

  const user = await User.findById(payload.sub).select('name email emailVerified');
  if (!user || !user.emailVerified) return null;
  return user;
}

export const publicUser = (user) => ({
  id: user._id.toString(),
  name: user.name,
  email: user.email,
});