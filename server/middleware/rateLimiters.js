import { rateLimit } from 'express-rate-limit';
import { config } from '../config/env.js';

const passthrough = (req, res, next) => next();

function limiter(options) {
  if (config.rateLimit.disabled) return passthrough;
  return rateLimit({
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res, next, opts) =>
      res.status(opts.statusCode).json({ success: false, message: 'Too many attempts. Please wait a few minutes and try again.' }),
    ...options,
  });
}

/** Login: only failed attempts count towards the limit. */
export const loginLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: config.rateLimit.loginMax, skipSuccessfulRequests: true });

/**
 * Login, counted per account instead of per IP: password guessing spread over many IP addresses still
 * locks that one account for 15 minutes. Successful logins don't count, so the real owner is unaffected
 * unless the account is under attack.
 */
export const accountLoginLimiter = limiter({
  windowMs: 15 * 60 * 1000,
  limit: config.rateLimit.accountLoginMax,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const identifier = String(req.body?.identifier ?? '').trim().toLowerCase().slice(0, 254);
    const library = String(req.body?.libraryId ?? '').slice(0, 24);
    return `login:${req.path}:${library}:${identifier}`;
  },
  handler: (req, res, next, opts) =>
    res.status(opts.statusCode).json({
      success: false,
      code: 'ACCOUNT_LOCKED',
      message: 'Too many failed sign-in attempts for this account. Please wait 15 minutes or reset your password.',
    }),
});

/** Signup, forgot/reset password. */
export const authLimiter = limiter({ windowMs: 60 * 60 * 1000, limit: config.rateLimit.authMax });

/** General API protection. */
export const apiLimiter = limiter({ windowMs: 60 * 1000, limit: config.rateLimit.apiMax });

/** Profile photo / logo uploads and removals: stops a script from filling the storage bucket. */
export const uploadLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: config.rateLimit.uploadMax });

/** Public ID-card verification: generous for a scanner at a desk, but slows down token guessing. */
export const verifyLimiter = limiter({ windowMs: 60 * 1000, limit: config.rateLimit.verifyMax });

/** Fingerprint devices and the LAN bridge (machines, not people): generous but bounded per IP. */
export const deviceLimiter = limiter({ windowMs: 60 * 1000, limit: 300, handler: (req, res) => res.status(429).type('text/plain').send('Too many requests') });
export const bridgeLimiter = limiter({ windowMs: 60 * 1000, limit: 120 });
