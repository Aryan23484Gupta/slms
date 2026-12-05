import { Attendance, Library } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { config } from '../config/env.js';
import { dateKey, minutesBetween, minutesOfDay, timeToMinutes } from '../utils/dates.js';
import { findEntryMembership } from './memberships.js';
import { isLibraryOpen, refreshSeatSummary } from './libraries.js';
import { occupySeatForCheckIn, releaseOccupiedSeat } from './seats.js';

const HOUR_MS = 3_600_000;

function withinPlanHours(membership, library, at) {
  const rules = membership?.planSnapshot?.accessRules;
  if (!rules || rules.fullDay !== false || !rules.startTime || !rules.endTime) return true;
  const now = minutesOfDay(at, library.timezone);
  const start = timeToMinutes(rules.startTime);
  const end = timeToMinutes(rules.endTime);
  return end > start ? now >= start && now < end : now >= start || now < end;
}

async function closeSession(session, { library, at, actor, autoClosed = false }) {
  const durationMinutes = minutesBetween(session.checkIn, at);
  const closed = await Attendance.findOneAndUpdate(
    { _id: session._id, status: 'in' },
    { $set: { status: 'out', checkOut: at, durationMinutes, checkedOutBy: actor?._id, autoClosed } },
    { returnDocument: 'after' },
  );
  if (closed) await releaseOccupiedSeat({ library, studentId: session.student });
  return closed;
}

/** Closes sessions left open longer than the library's maximum session length (forgotten check-outs). */
export async function closeStaleSession(student, library, now = new Date()) {
  const open = await Attendance.findOne({ student: student._id, status: 'in' });
  if (!open) return null;
  const maxMs = (library.settings?.maxSessionHours || 16) * HOUR_MS;
  if (now - open.checkIn < maxMs) return null;
  const owner = String(open.library) === String(library._id) ? library : await Library.findById(open.library);
  return closeSession(open, { library: owner, at: new Date(open.checkIn.getTime() + maxMs), autoClosed: true });
}

export async function checkIn({ library, student, method = 'manual', actor, seatId }) {
  if (String(student.library) !== String(library._id)) throw ApiError.forbidden('This student is not registered with your library', { code: 'WRONG_LIBRARY' });
  if (!student.isActive) throw ApiError.forbidden(`${student.name}'s account is deactivated`, { code: 'ACCOUNT_INACTIVE' });
  if (student.enrollment?.status === 'removed') throw ApiError.forbidden(`${student.name} has been removed from this library`, { code: 'STUDENT_REMOVED' });

  const now = new Date();
  const settings = library.settings || {};
  if (settings.restrictToOpeningHours && !isLibraryOpen(library, now)) {
    throw ApiError.forbidden('The library is closed right now', { code: 'LIBRARY_CLOSED' });
  }

  const membership = await findEntryMembership(student._id, { graceDays: settings.gracePeriodDays || 0, at: now });
  if (!membership && settings.requireActiveMembership !== false) {
    throw ApiError.forbidden(`${student.name} has no active membership. Please renew to allow entry.`, { code: 'MEMBERSHIP_INACTIVE' });
  }
  if (membership && !withinPlanHours(membership, library, now)) {
    const r = membership.planSnapshot.accessRules;
    throw ApiError.forbidden(`The ${membership.planSnapshot.name} plan allows entry between ${r.startTime} and ${r.endTime}`, { code: 'OUTSIDE_PLAN_HOURS' });
  }

  const stale = await closeStaleSession(student, library, now);

  let attendance;
  try {
    attendance = await Attendance.create({
      library: library._id,
      student: student._id,
      membership: membership?._id,
      date: dateKey(now, library.timezone),
      checkIn: now,
      status: 'in',
      method,
      checkedInBy: actor?._id,
    });
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict(`${student.name} is already checked in`, { code: 'ALREADY_CHECKED_IN' });
    throw err;
  }

  let seat;
  try {
    seat = await occupySeatForCheckIn({ library, student, attendance, seatId });
  } catch (err) {
    await Attendance.deleteOne({ _id: attendance._id }); // roll back the check-in
    throw err;
  }
  if (seat) {
    attendance.seat = seat._id;
    attendance.seatNumber = seat.number;
    await attendance.save();
  }
  if (seat || stale?.seat) await refreshSeatSummary(library._id);
  return { action: 'check-in', attendance, seat, membership };
}

export async function checkOut({ library, student, actor }) {
  const open = await Attendance.findOne({ library: library._id, student: student._id, status: 'in' });
  if (!open) throw ApiError.badRequest(`${student.name} is not checked in`, { code: 'NOT_CHECKED_IN' });
  const closed = await closeSession(open, { library, at: new Date(), actor });
  if (!closed) throw ApiError.conflict(`${student.name} was already checked out`, { code: 'NOT_CHECKED_IN' });
  if (open.seat) await refreshSeatSummary(library._id);
  return { action: 'check-out', attendance: closed };
}

/**
 * QR "auto" mode decides between check-in and check-out. A cooldown stops a code that stays in
 * front of the camera from immediately reversing the previous scan.
 */
export async function scanAction({ library, student, requested = 'auto', actor, seatId }) {
  const open = await Attendance.findOne({ student: student._id, status: 'in' });
  if (requested === 'check-in') return checkIn({ library, student, method: 'qr', actor, seatId });
  if (requested === 'check-out') return checkOut({ library, student, actor });

  const cooldownMs = config.scanCooldownSeconds * 1000;
  const now = Date.now();
  if (open) {
    if (now - open.checkIn.getTime() < cooldownMs) {
      throw ApiError.conflict(`${student.name} just checked in`, { code: 'DUPLICATE_SCAN' });
    }
    return checkOut({ library, student, actor });
  }
  const last = await Attendance.findOne({ student: student._id, status: 'out' }).sort({ checkOut: -1 }).select('checkOut').lean();
  if (last?.checkOut && now - last.checkOut.getTime() < cooldownMs) {
    throw ApiError.conflict(`${student.name} just checked out`, { code: 'DUPLICATE_SCAN' });
  }
  return checkIn({ library, student, method: 'qr', actor, seatId });
}

/** Scheduler: auto-close every session open longer than its library's maxSessionHours. */
export async function closeAllStaleSessions(now = new Date()) {
  const libraryIds = await Attendance.distinct('library', { status: 'in', checkIn: { $lt: new Date(now - HOUR_MS) } });
  let closed = 0;
  for (const libraryId of libraryIds) {
    const library = await Library.findById(libraryId);
    if (!library) continue;
    const maxMs = (library.settings?.maxSessionHours || 16) * HOUR_MS;
    const stale = await Attendance.find({ library: libraryId, status: 'in', checkIn: { $lt: new Date(now - maxMs) } });
    for (const session of stale) {
      if (await closeSession(session, { library, at: new Date(session.checkIn.getTime() + maxMs), autoClosed: true })) closed += 1;
    }
    if (stale.length) await refreshSeatSummary(libraryId);
  }
  return closed;
}
