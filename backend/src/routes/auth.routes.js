// backend/src/routes/auth.routes.js
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import rateLimit from 'express-rate-limit';
import User from '../models/User.js';
import { signToken, publicUser } from '../services/authService.js';
import { issueCode, verifyCode, RESEND_COOLDOWN_SECONDS } from '../services/verificationService.js';
import { requireAuth } from '../middleware/authMiddleware.js';

const router = Router();

const BCRYPT_ROUNDS = 10;
// Used when the email is unknown, so "no such user" takes as long as "wrong password"
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Only plain strings are accepted (blocks tricks like sending {"$ne": ""} as an email)
const str = (v) => (typeof v === 'string' ? v : '');

// Slow down guessing: at most 100 POSTs per IP every 15 minutes
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Too many attempts. Please try again in a few minutes.' },
});
router.use((req, res, next) => (req.method === 'POST' ? limiter(req, res, next) : next()));

// Create an account and email a verification code
router.post('/register', async (req, res) => {
  const name = str(req.body?.name).trim();
  const email = str(req.body?.email).trim().toLowerCase();
  const password = str(req.body?.password);

  if (name.length < 2 || name.length > 50)
    return res.status(400).json({ message: 'Name must be 2 to 50 characters.' });
  if (!EMAIL_RE.test(email) || email.length > 254)
    return res.status(400).json({ message: 'Enter a valid email address.' });
  if (password.length < 8 || Buffer.byteLength(password) > 72)
    return res.status(400).json({ message: 'Password must be 8 to 72 characters.' });

  let user = await User.findOne({ email });
  if (user?.emailVerified) {
    return res
      .status(409)
      .json({ message: 'An account with this email already exists. Please log in.' });
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  if (user) {
    // Earlier sign-up that was never verified: let them start again
    user.name = name;
    user.passwordHash = passwordHash;
    await user.save();
  } else {
    try {
      user = await User.create({ name, email, passwordHash });
    } catch (err) {
      if (err.code === 11000) {
        return res.status(409).json({ message: 'An account with this email already exists.' });
      }
      throw err;
    }
  }

  try {
    const result = await issueCode(user);
    res.status(201).json({ email: user.email, sent: result.sent, retryAfter: result.retryAfter });
  } catch (err) {
    console.error('Could not send verification email:', err.message);
    res.status(502).json({
      message: 'Your account was created, but we could not send the email. Please try again in a moment.',
    });
  }
});

// Check the emailed code. On success the user is signed in.
router.post('/verify-email', async (req, res) => {
  const email = str(req.body?.email).trim().toLowerCase();
  const code = str(req.body?.code).trim();

  if (!/^\d{6}$/.test(code)) return res.status(400).json({ message: 'Enter the 6-digit code.' });

  const user = await User.findOne({ email });
  if (!user) return res.status(400).json({ message: 'Invalid or expired code.' });
  if (user.emailVerified)
    return res.status(409).json({ message: 'This email is already verified. Please log in.' });

  const result = await verifyCode(user, code);

  if (result.ok) return res.json({ token: signToken(user), user: publicUser(user) });

  if (result.reason === 'EXPIRED')
    return res.status(400).json({ message: 'This code has expired. Request a new one.' });
  if (result.reason === 'TOO_MANY')
    return res
      .status(429)
      .json({ message: 'Too many wrong attempts. Request a new code.', attemptsLeft: 0 });

  res.status(400).json({
    message: `Incorrect code. ${result.attemptsLeft} attempt${result.attemptsLeft === 1 ? '' : 's'} left.`,
    attemptsLeft: result.attemptsLeft,
  });
});

// Send a new code (at most once every 60 seconds)
router.post('/resend-code', async (req, res) => {
  const email = str(req.body?.email).trim().toLowerCase();
  const user = await User.findOne({ email });

  // Same answer for unknown or already-verified emails, so this can't be used to look people up
  if (!user || user.emailVerified) {
    return res.json({ sent: true, retryAfter: RESEND_COOLDOWN_SECONDS });
  }

  let result;
  try {
    result = await issueCode(user);
  } catch (err) {
    console.error('Could not send verification email:', err.message);
    return res.status(502).json({ message: 'Could not send the email. Please try again.' });
  }

  if (!result.sent) {
    return res.status(429).json({
      message: `Please wait ${result.retryAfter}s before requesting another code.`,
      retryAfter: result.retryAfter,
    });
  }
  res.json({ sent: true, retryAfter: result.retryAfter });
});

// Log in with email and password (verified accounts only)
router.post('/login', async (req, res) => {
  const email = str(req.body?.email).trim().toLowerCase();
  const password = str(req.body?.password);

  const user = await User.findOne({ email });
  const passwordOk = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);

  if (!user || !passwordOk) {
    return res.status(401).json({ message: 'Invalid email or password.' });
  }

  if (!user.emailVerified) {
    let retryAfter = 0;
    try {
      const result = await issueCode(user); // lost the first email? send a fresh one
      retryAfter = result.retryAfter;
    } catch (err) {
      console.error('Could not send verification email:', err.message);
    }
    return res.status(403).json({
      code: 'EMAIL_NOT_VERIFIED',
      message: 'Please verify your email first.',
      email: user.email,
      retryAfter,
    });
  }

  res.json({ token: signToken(user), user: publicUser(user) });
});

// Who am I? (the browser calls this to confirm a saved login is still valid)
router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

export default router;