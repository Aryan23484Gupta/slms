import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';

// Unambiguous characters (no 0/O/1/I/L) for human-friendly identifiers.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function randomCode(length = 6) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('hex');

export const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

export function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

export function hmacHex(secret, data) {
  return crypto.createHmac('sha256', secret).update(data).digest('hex');
}

/** Temporary password shown once to a librarian when they create/reset a student account. */
export function temporaryPassword() {
  return `${randomCode(4)}${crypto.randomInt(1000, 9999)}`.replace(/^(.)/, (c) => c.toLowerCase());
}

export function signAuthToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      lib: user.library ? String(user.library) : undefined,
      v: user.tokenVersion || 0,
    },
    config.jwtSecret,
    // jwtid: a random id per sign-in, so "Log out" can revoke this one token (see RevokedToken).
    { expiresIn: config.jwtExpiresIn, issuer: 'slms', algorithm: 'HS256', jwtid: randomToken(16) },
  );
}

export function verifyAuthToken(token) {
  return jwt.verify(token, config.jwtSecret, { issuer: 'slms', algorithms: ['HS256'] });
}
