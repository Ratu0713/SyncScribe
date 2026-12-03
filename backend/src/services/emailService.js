// backend/src/services/emailService.js
import nodemailer from 'nodemailer';
import { config } from '../config/env.js';

const { user, pass, from } = config.smtp;
const smtpReady = Boolean(user && pass);

if (!smtpReady && config.isProd) {
  throw new Error('SMTP_USER and SMTP_PASS must be set in production.');
}
if (!smtpReady) {
  console.warn(
    '[email] SMTP is not configured. Verification codes will be printed in this console instead of emailed.'
  );
}

const transporter = smtpReady
  ? nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user, pass },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
    })
  : null;

const escapeHtml = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

export async function sendVerificationEmail(to, name, code) {
  if (!transporter) {
    console.log(`\n[DEV] Verification code for ${to}: ${code}\n`);
    return;
  }

  await transporter.sendMail({
    from: from || `SyncScribe <${user}>`,
    to,
    subject: `${code} is your SyncScribe verification code`,
    text:
      `Hi ${name},\n\nYour SyncScribe verification code is ${code}.\n` +
      `It expires in 10 minutes.\n\nIf you didn't create an account, you can ignore this email.`,
    html:
      `<div style="font-family:Arial,sans-serif;max-width:420px;margin:auto">` +
      `<h2 style="margin-bottom:4px">SyncScribe</h2>` +
      `<p>Hi ${escapeHtml(name)}, your verification code is:</p>` +
      `<p style="font-size:32px;letter-spacing:8px;font-weight:bold;margin:16px 0">${code}</p>` +
      `<p style="color:#666">It expires in 10 minutes. If you didn't create an account, you can ignore this email.</p>` +
      `</div>`,
  });
}