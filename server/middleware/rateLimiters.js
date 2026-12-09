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

/** Signup, forgot/reset password. */
export const authLimiter = limiter({ windowMs: 60 * 60 * 1000, limit: config.rateLimit.authMax });

/** General API protection. */
export const apiLimiter = limiter({ windowMs: 60 * 1000, limit: config.rateLimit.apiMax });

/** Profile photo / logo uploads and removals: stops a script from filling the storage bucket. */
export const uploadLimiter = limiter({ windowMs: 15 * 60 * 1000, limit: config.rateLimit.uploadMax });

/** Public ID-card verification: generous for a scanner at a desk, but slows down token guessing. */
export const verifyLimiter = limiter({ windowMs: 60 * 1000, limit: config.rateLimit.verifyMax });
