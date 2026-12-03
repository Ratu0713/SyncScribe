// backend/src/config/env.js
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';

// Always read backend/.env, no matter which folder you start the server from
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

const isProd = process.env.NODE_ENV === 'production';

const jwtSecret = process.env.JWT_SECRET || '';
if (jwtSecret.length < 32) {
  throw new Error(
    'JWT_SECRET is missing or too short (use at least 32 characters). Add it to backend/.env.\n' +
      'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(48).toString(\'hex\'))"'
  );
}

export const config = {
  isProd,
  port: Number(process.env.PORT) || 5000,
  mongoUri: process.env.MONGO_URI || process.env.DB_URL ,
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  clientOrigins: (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  smtp: {
    user: process.env.SMTP_USER || '',
    pass: (process.env.SMTP_PASS || '').replace(/\s+/g, ''), // Google shows app passwords with spaces
    from: process.env.MAIL_FROM || '',
  },
};