import mongoose from 'mongoose';

export function sendSuccess(res, data = null, message = 'OK', status = 200, extra = {}) {
  return res.status(status).json({ success: true, message, data, ...extra });
}

export function sendPaginated(res, items, { page, limit, total }, extra = {}) {
  return res.json({
    success: true,
    data: items,
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    ...extra,
  });
}

export function getPagination(query, { defaultLimit = 20, maxLimit = 100 } = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(query.limit, 10) || defaultLimit));
  return { page, limit, skip: (page - 1) * limit };
}

/** Parses `sort=field` / `sort=-field` against a whitelist map of { apiField: dbField }. */
export function getSort(query, allowed, fallback) {
  const raw = String(query.sort || '');
  const desc = raw.startsWith('-');
  const field = desc ? raw.slice(1) : raw;
  if (allowed[field]) return { [allowed[field]]: desc ? -1 : 1 };
  return fallback;
}

export const isObjectId = (value) => typeof value === 'string' && mongoose.isValidObjectId(value) && /^[a-f\d]{24}$/i.test(value);

export const toObjectId = (value) => new mongoose.Types.ObjectId(String(value));

export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function searchRegex(value) {
  return new RegExp(escapeRegex(String(value).trim().slice(0, 100)), 'i');
}

/** Normalises Indian mobile numbers: strips spaces, +91, leading 0. */
export function normalizePhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

export function pick(obj, keys) {
  const out = {};
  for (const key of keys) if (obj[key] !== undefined) out[key] = obj[key];
  return out;
}

export function setContentDisposition(res, filename) {
  const safe = filename.replace(/[^\w.-]+/g, '_');
  res.setHeader('Content-Disposition', `attachment; filename="${safe}"`);
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
}
