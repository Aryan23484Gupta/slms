import { config } from '../config/env.js';

/**
 * SMS delivery. Providers:
 *  - twilio : Twilio REST API (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER)
 *  - webhook: POSTs { to, message } as JSON to SMS_WEBHOOK_URL (adapt to MSG91/Fast2SMS/etc. via a small relay)
 * With no provider configured messages are skipped (in-app notifications still work).
 */
export function isSmsEnabled() {
  const s = config.sms;
  if (s.provider === 'twilio') return Boolean(s.twilioSid && s.twilioToken && s.twilioFrom);
  if (s.provider === 'webhook') return Boolean(s.webhookUrl);
  return false;
}

export async function sendSms({ to, message }) {
  if (!to || !isSmsEnabled()) return { status: 'skipped' };
  const s = config.sms;
  const number = String(to).startsWith('+') ? String(to) : `+91${to}`;
  try {
    let res;
    if (s.provider === 'twilio') {
      res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${s.twilioSid}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${Buffer.from(`${s.twilioSid}:${s.twilioToken}`).toString('base64')}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ To: number, From: s.twilioFrom, Body: message.slice(0, 640) }),
      });
    } else {
      res = await fetch(s.webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(s.webhookToken ? { Authorization: `Bearer ${s.webhookToken}` } : {}) },
        body: JSON.stringify({ to: number, message: message.slice(0, 640) }),
      });
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { status: 'sent' };
  } catch (err) {
    console.error('[sms] send failed:', err.message);
    return { status: 'failed', error: err.message };
  }
}
