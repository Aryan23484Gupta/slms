import { config } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { hmacHex, safeEqual } from '../utils/security.js';

/**
 * Razorpay integration (Orders API + Checkout). Enabled only when RAZORPAY_KEY_ID and
 * RAZORPAY_KEY_SECRET are configured. Card/UPI details never touch this server - Razorpay
 * Checkout collects them and we only receive order/payment IDs, which are verified server-side.
 */
const API = 'https://api.razorpay.com/v1';

export const isRazorpayEnabled = () => Boolean(config.razorpay.keyId && config.razorpay.keySecret);

function authHeader() {
  const { keyId, keySecret } = config.razorpay;
  return `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;
}

async function call(path, { method = 'GET', body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { Authorization: authHeader(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error('[razorpay]', method, path, res.status, data?.error?.description);
    throw new ApiError(502, data?.error?.description || 'Payment gateway request failed');
  }
  return data;
}

export function createOrder({ amount, receipt, notes }) {
  return call('/orders', { method: 'POST', body: { amount: Math.round(amount * 100), currency: 'INR', receipt, notes } });
}

export const fetchPayment = (paymentId) => call(`/payments/${encodeURIComponent(paymentId)}`);

export const capturePayment = (paymentId, amount) =>
  call(`/payments/${encodeURIComponent(paymentId)}/capture`, { method: 'POST', body: { amount: Math.round(amount * 100), currency: 'INR' } });

/** Checkout signature: HMAC_SHA256(order_id + "|" + payment_id, key_secret). */
export function verifyCheckoutSignature({ orderId, paymentId, signature }) {
  if (!orderId || !paymentId || !signature || !config.razorpay.keySecret) return false;
  return safeEqual(hmacHex(config.razorpay.keySecret, `${orderId}|${paymentId}`), signature);
}

/** Webhook signature: HMAC_SHA256(raw request body, webhook secret). */
export function verifyWebhookSignature(rawBody, signature) {
  if (!config.razorpay.webhookSecret || !signature) return false;
  return safeEqual(hmacHex(config.razorpay.webhookSecret, rawBody), signature);
}
