// backend/src/services/verificationService.js
import crypto from 'crypto';
import EmailVerification from '../models/EmailVerification.js';
import { sendVerificationEmail } from './emailService.js';
import { config } from '../config/env.js';

export const CODE_TTL_MINUTES = 10;
export const RESEND_COOLDOWN_SECONDS = 60;
export const MAX_ATTEMPTS = 5;

// Keyed hash: even with a copy of the database, the 6-digit codes can't be worked out offline
const hashCode = (userId, code) =>
  crypto.createHmac('sha256', config.jwtSecret).update(`${userId}:${code}`).digest('hex');

const generateCode = () => crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');

// Creates a new code and emails it, unless one was sent less than 60 seconds ago
export async function issueCode(user) {
  const existing = await EmailVerification.findOne({ userId: user._id });
  if (existing) {
    const elapsed = (Date.now() - existing.lastSentAt.getTime()) / 1000;
    if (elapsed < RESEND_COOLDOWN_SECONDS) {
      return { sent: false, retryAfter: Math.ceil(RESEND_COOLDOWN_SECONDS - elapsed) };
    }
  }

  const code = generateCode();
  const now = new Date();

  await EmailVerification.findOneAndUpdate(
    { userId: user._id },
    {
      codeHash: hashCode(user._id, code),
      expiresAt: new Date(now.getTime() + CODE_TTL_MINUTES * 60 * 1000),
      attempts: 0,
      lastSentAt: now,
    },
    { upsert: true, setDefaultsOnInsert: true }
  );

  try {
    await sendVerificationEmail(user.email, user.name, code);
  } catch (err) {
    // Nothing was sent, so don't make the user wait for the cooldown
    await EmailVerification.deleteOne({ userId: user._id });
    throw err;
  }

  return { sent: true, retryAfter: RESEND_COOLDOWN_SECONDS };
}

// Checks a code. On success the user is marked as verified.
export async function verifyCode(user, code) {
  const record = await EmailVerification.findOne({ userId: user._id });
  if (!record || record.expiresAt.getTime() < Date.now()) {
    return { ok: false, reason: 'EXPIRED' };
  }

  // Count this attempt first (atomically), so parallel guesses can't beat the limit
  const updated = await EmailVerification.findOneAndUpdate(
    { _id: record._id, attempts: { $lt: MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { new: true }
  );
  if (!updated) return { ok: false, reason: 'TOO_MANY' };

  const given = Buffer.from(hashCode(user._id, code), 'hex');
  const stored = Buffer.from(updated.codeHash, 'hex');

  if (given.length === stored.length && crypto.timingSafeEqual(given, stored)) {
    await EmailVerification.deleteOne({ _id: record._id });
    user.emailVerified = true;
    await user.save();
    return { ok: true };
  }

  return { ok: false, reason: 'WRONG', attemptsLeft: MAX_ATTEMPTS - updated.attempts };
}