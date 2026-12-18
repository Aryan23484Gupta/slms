import crypto from 'node:crypto';
import { Attendance, AttendanceDevice, DevicePunch, Library, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { config } from '../config/env.js';
import { hashToken, randomToken } from '../utils/security.js';
import { zonedTimeToUtc } from '../utils/dates.js';
import { checkIn, checkOut, closeIfShiftOver } from './attendance.js';

/*
 * Fingerprint attendance (eSSL / ZKTeco and compatible machines).
 *
 * Two ways punches reach SLMS, both ending in processPunches():
 *   1. ADMS push ("Cloud Server" / "ADMS" in the device menu): the device calls /iclock/cdata itself.
 *   2. LAN bridge: bridge/slms-fingerprint-bridge.mjs on the library PC reads the device over the ZK
 *      protocol (TCP/UDP 4370) and posts the punches to /api/biometric/bridge/punches.
 *
 * Rules for every punch:
 *   - the device's user number (PIN) is matched to an enrolled student of the device's library, by
 *     member number or by the student's fingerprint ID (Library.biometric.matchBy);
 *   - the same punch uploaded twice is ignored (unique device + user + time);
 *   - repeat punches within Library.biometric.debounceSeconds are ignored ("duplicate");
 *   - first punch = check-in, next punch = check-out, with the same membership/shift rules as QR
 *     (checkIn/checkOut in services/attendance.js), tagged method 'fingerprint'.
 */

export const DEFAULT_DEBOUNCE_SECONDS = 60;
const FUTURE_TOLERANCE_MS = 10 * 60_000;

export function newBridgeKey() {
  const key = `slmsb_${randomToken(24)}`;
  return { key, hash: hashToken(key), hint: key.slice(-4) };
}

export function bridgeKeyMatches(device, key) {
  if (!device?.bridgeKeyHash || typeof key !== 'string' || !key) return false;
  const a = Buffer.from(device.bridgeKeyHash, 'hex');
  const b = Buffer.from(hashToken(key), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** "2026-12-18 09:05:31" (device local time = library timezone) -> Date. Also accepts ISO strings. */
export function parseDeviceTime(value, tz) {
  const s = String(value || '').trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (m) {
    const base = zonedTimeToUtc(m[1], `${m[2]}:${m[3]}`, tz);
    return new Date(base.getTime() + Number(m[4] || 0) * 1000);
  }
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

const VERIFY_TYPES = { 0: 'password', 1: 'fingerprint', 2: 'card', 3: 'password', 4: 'card', 15: 'face', 25: 'palm' };

/**
 * ATTLOG body sent by ADMS devices: one punch per line, tab separated:
 *   PIN \t YYYY-MM-DD HH:MM:SS \t status \t verify \t workcode \t ...
 */
export function parseAttlog(body, tz) {
  const punches = [];
  for (const raw of String(body || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split('\t');
    const pin = String(parts[0] || '').trim();
    const time = parseDeviceTime(parts[1], tz);
    if (!/^\d{1,9}$/.test(pin) || !time) continue;
    punches.push({ deviceUserId: pin.replace(/^0+(?=\d)/, ''), punchTime: time, verifyType: VERIFY_TYPES[Number(parts[3])] || (parts[3] ? `type ${parts[3]}` : undefined) });
  }
  return punches;
}

function biometricSettings(library) {
  const b = library?.biometric || {};
  return {
    enabled: b.enabled === true,
    matchBy: b.matchBy === 'fingerprintId' ? 'fingerprintId' : 'memberNo',
    debounceSeconds: Number(b.debounceSeconds) || DEFAULT_DEBOUNCE_SECONDS,
  };
}

/** The enrolled (not removed) student of this library whose device user number this is. */
export async function findStudentForDeviceUser(library, deviceUserId) {
  const { matchBy } = biometricSettings(library);
  const id = String(deviceUserId || '').replace(/^0+(?=\d)/, '');
  if (!/^\d{1,9}$/.test(id)) return null;
  const base = { library: library._id, role: 'student', 'enrollment.status': { $ne: 'removed' } };
  const query = matchBy === 'fingerprintId' ? { ...base, fingerprintId: id } : { ...base, memberNo: Number(id) };
  return User.findOne(query);
}

/** Saves the outcome of one punch on its DevicePunch record. */
const settle = (punch, fields) => DevicePunch.updateOne({ _id: punch._id }, { $set: fields });

async function processOne({ library, device, source, deviceUserId, punchTime, verifyType }, now) {
  let punch;
  try {
    punch = await DevicePunch.create({ library: library._id, device: device._id, deviceUserId, punchTime, verifyType, source, result: 'error', message: 'Processing' });
  } catch (err) {
    if (err?.code === 11000) return { result: 'already_received' };
    throw err;
  }
  const settings = biometricSettings(library);

  if (now - punchTime > config.biometric.maxPunchAgeHours * 3_600_000) {
    await settle(punch, { result: 'stale', message: `Older than ${config.biometric.maxPunchAgeHours} hours: not added to attendance` });
    return { result: 'stale' };
  }
  if (punchTime - now > FUTURE_TOLERANCE_MS) {
    await settle(punch, { result: 'rejected', code: 'DEVICE_CLOCK', message: "Punch time is in the future: check the device's date and time" });
    return { result: 'rejected' };
  }

  const student = await findStudentForDeviceUser(library, deviceUserId);
  if (!student) {
    const how = settings.matchBy === 'fingerprintId' ? 'fingerprint ID' : 'member number';
    await settle(punch, { result: 'unmatched', message: `No student with ${how} ${deviceUserId}` });
    return { result: 'unmatched' };
  }

  // Debounce: a second finger press seconds after the first is not a check-out.
  const windowMs = settings.debounceSeconds * 1000;
  const recent = await DevicePunch.exists({
    _id: { $ne: punch._id },
    library: library._id,
    student: student._id,
    result: { $in: ['check-in', 'check-out'] },
    punchTime: { $gt: new Date(punchTime.getTime() - windowMs), $lt: new Date(punchTime.getTime() + windowMs) },
  });
  if (recent) {
    await settle(punch, { student: student._id, result: 'duplicate', message: `Repeat punch within ${settings.debounceSeconds} seconds: ignored` });
    return { result: 'duplicate' };
  }

  try {
    await closeIfShiftOver(student._id, punchTime);
    const open = await Attendance.findOne({ student: student._id, status: 'in' }).select('library checkIn resumedAt').lean();
    if (open && String(open.library) === String(library._id)) {
      const startedAt = open.resumedAt || open.checkIn;
      if (punchTime <= startedAt) {
        await settle(punch, { student: student._id, result: 'duplicate', message: 'Earlier than the current check-in: ignored' });
        return { result: 'duplicate' };
      }
      if (punchTime - startedAt < windowMs) {
        await settle(punch, { student: student._id, result: 'duplicate', message: `Repeat punch within ${settings.debounceSeconds} seconds: ignored` });
        return { result: 'duplicate' };
      }
      const out = await checkOut({ library, student, method: 'fingerprint', at: punchTime, device: device._id });
      await settle(punch, { student: student._id, attendance: out.attendance?._id, result: 'check-out', message: `${student.name} checked out` });
      return { result: 'check-out', student, attendance: out.attendance };
    }
    const result = await checkIn({ library, student, method: 'fingerprint', at: punchTime, device: device._id });
    await settle(punch, { student: student._id, attendance: result.attendance?._id, result: 'check-in', message: `${student.name} checked in${result.shift ? ` (${result.shift.name})` : ''}` });
    return { result: 'check-in', student, attendance: result.attendance };
  } catch (err) {
    if (err instanceof ApiError || err?.status) {
      await settle(punch, { student: student._id, result: 'rejected', code: err.code, message: String(err.message || 'Not allowed').slice(0, 300) });
      return { result: 'rejected', code: err.code, message: err.message };
    }
    await settle(punch, { student: student._id, result: 'error', message: 'Server error while processing this punch' });
    throw err;
  }
}

/**
 * Turns device punches into attendance, oldest first. Returns per-result counts. Never throws for a
 * single bad punch (the device must get "OK" or it keeps re-sending the same log).
 */
export async function processPunches({ device, punches, source, now = new Date() }) {
  const library = await Library.findById(device.library);
  if (!library) throw ApiError.notFound('Library not found');
  const counts = { received: punches.length, 'check-in': 0, 'check-out': 0, duplicate: 0, unmatched: 0, rejected: 0, stale: 0, error: 0, already_received: 0 };
  const sorted = [...punches].sort((a, b) => a.punchTime - b.punchTime);
  if (!biometricSettings(library).enabled) {
    // Stored for the log, but attendance is only taken once the librarian turns fingerprint attendance on.
    for (const p of sorted) {
      try {
        await DevicePunch.create({ library: library._id, device: device._id, ...p, source, result: 'rejected', code: 'BIOMETRIC_OFF', message: 'Fingerprint attendance is turned off for this library' });
        counts.rejected += 1;
      } catch (err) {
        if (err?.code !== 11000) throw err;
        counts.already_received += 1;
      }
    }
  } else {
    for (const p of sorted) {
      try {
        const r = await processOne({ library, device, source, ...p }, now);
        counts[r.result] = (counts[r.result] || 0) + 1;
      } catch (err) {
        counts.error += 1;
        console.error('[biometric] punch failed', err.message);
      }
    }
  }
  const last = sorted.at(-1)?.punchTime;
  await AttendanceDevice.updateOne(
    { _id: device._id },
    { $set: { lastSeenAt: now, ...(last ? { lastPunchAt: last } : {}) }, $inc: { punchCount: punches.length - counts.already_received } },
  );
  return counts;
}

/** Device found by serial number for an ADMS push (must be registered, active and in ADMS mode). */
export async function findAdmsDevice(serialNumber) {
  const sn = String(serialNumber || '').trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,40}$/.test(sn)) return null;
  return AttendanceDevice.findOne({ serialNumber: sn, isActive: true, mode: 'adms' });
}
