import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { config } from '../config/env.js';
import { isObjectId } from '../utils/http.js';
import { safeEqual } from '../utils/security.js';

/**
 * QR payload format:  SLMS1.<studentId>.<libraryId>.<version>.<signature>
 * The signature is an HMAC-SHA256 (truncated to 192 bits) over the other parts using QR_SECRET.
 * No passwords or JWTs are embedded. Bumping the student's qrVersion revokes older printed codes.
 */
const PREFIX = 'SLMS1';

const sign = (data) => crypto.createHmac('sha256', config.qrSecret).update(data).digest('base64url').slice(0, 32);

export function buildQrPayload(student) {
  const body = `${PREFIX}.${student._id}.${student.library}.${student.qrVersion || 1}`;
  return `${body}.${sign(body)}`;
}

export function parseQrPayload(text) {
  const parts = String(text || '').trim().split('.');
  if (parts.length !== 5 || parts[0] !== PREFIX) return null;
  const [prefix, studentId, libraryId, version, signature] = parts;
  if (!isObjectId(studentId) || !isObjectId(libraryId) || !/^\d{1,6}$/.test(version)) return null;
  if (!safeEqual(signature, sign(`${prefix}.${studentId}.${libraryId}.${version}`))) return null;
  return { studentId, libraryId, version: Number(version) };
}

export function qrDataUrl(payload) {
  return QRCode.toDataURL(payload, { errorCorrectionLevel: 'M', margin: 2, width: 360, color: { dark: '#0F172A', light: '#FFFFFF' } });
}
