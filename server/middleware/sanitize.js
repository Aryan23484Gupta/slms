import { ApiError } from '../utils/ApiError.js';

// Keys that MongoDB treats as query operators ($gt, $where...) or that can pollute Object.prototype.
const FORBIDDEN_KEY = /^\$|^(__proto__|constructor|prototype)$/;
const MAX_DEPTH = 20;

function findForbiddenKey(value, depth = 0) {
  if (value === null || typeof value !== 'object') return null;
  if (depth > MAX_DEPTH) return '(nesting too deep)';
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEY.test(key)) return key;
    const nested = findForbiddenKey(value[key], depth + 1);
    if (nested) return nested;
  }
  return null;
}

/**
 * Defence in depth against NoSQL operator injection and prototype pollution. Validators already check
 * the type of every field, but this refuses any request whose body or query string contains a key such
 * as "$ne", "$where" or "__proto__" before it can reach a controller or a database query.
 */
export function rejectOperatorKeys(req, res, next) {
  const key = findForbiddenKey(req.body) || findForbiddenKey(req.query);
  if (key) throw ApiError.badRequest('The request contains a field name that is not allowed', { code: 'INVALID_FIELD_NAME' });
  next();
}

export { findForbiddenKey };
