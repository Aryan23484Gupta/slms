import nodemailer from 'nodemailer';
import { config } from '../config/env.js';

let transporter = null;
/** Messages captured when EMAIL_TRANSPORT=memory (used by the automated tests). */
export const outbox = [];

export function isEmailEnabled() {
  const t = config.email.transport;
  return t === 'json' || t === 'memory' || (t === 'smtp' && Boolean(config.email.host));
}

function getTransporter() {
  if (transporter) return transporter;
  const { transport, host, port, secure, user, pass } = config.email;
  if (transport === 'json') transporter = nodemailer.createTransport({ jsonTransport: true });
  else if (transport === 'smtp' && host) {
    transporter = nodemailer.createTransport({ host, port, secure, auth: user ? { user, pass } : undefined });
  }
  return transporter;
}

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function renderEmail({ heading, body, actionUrl, actionLabel, footer }) {
  const paragraphs = String(body)
    .split(/\n{2,}/)
    .map((p) => `<p style="margin:0 0 12px;line-height:1.55">${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('');
  const button = actionUrl
    ? `<p style="margin:20px 0"><a href="${escapeHtml(actionUrl)}" style="background:#2563EB;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">${escapeHtml(actionLabel || 'Open')}</a></p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#F8FAFC;font-family:Segoe UI,Arial,sans-serif;color:#0F172A">
  <div style="max-width:560px;margin:24px auto;background:#fff;border:1px solid #E2E8F0;border-radius:8px;padding:24px">
    <div style="font-weight:600;color:#2563EB;margin-bottom:16px">Smart Library</div>
    <h2 style="font-size:18px;margin:0 0 12px">${escapeHtml(heading)}</h2>${paragraphs}${button}
    <p style="color:#64748B;font-size:12px;margin-top:24px">${escapeHtml(footer || 'This is an automated message from Smart Library Management System.')}</p>
  </div></body></html>`;
}

/** Sends an email. Returns { status: 'sent' | 'skipped' | 'failed' } and never throws. */
export async function sendEmail({ to, subject, text, html }) {
  if (!to) return { status: 'skipped' };
  if (config.email.transport === 'memory') {
    outbox.push({ to, subject, text, html, at: new Date() });
    return { status: 'sent' };
  }
  const t = getTransporter();
  if (!t) {
    // In development the message body is printed so links (e.g. password reset) can still be used.
    if (config.isProd) console.warn(`[email:not-configured] skipped "${subject}" to ${to}`);
    else if (!config.isTest) console.log(`[email:not-configured] to=${to} subject="${subject}"\n${text}\n`);
    return { status: 'skipped' };
  }
  try {
    const info = await t.sendMail({ from: config.email.from, to, subject, text, html });
    if (config.email.transport === 'json') console.log('[email:json]', info.message?.toString?.() ?? info.messageId);
    return { status: 'sent' };
  } catch (err) {
    console.error('[email] send failed:', err.message);
    return { status: 'failed', error: err.message };
  }
}

export async function verifyEmailTransport() {
  const t = getTransporter();
  if (!t || config.email.transport !== 'smtp') return { ok: isEmailEnabled(), transport: config.email.transport };
  try {
    await t.verify();
    return { ok: true, transport: 'smtp' };
  } catch (err) {
    return { ok: false, transport: 'smtp', error: err.message };
  }
}
