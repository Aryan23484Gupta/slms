import { Attendance, Library, StudentMembership } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { config } from '../config/env.js';
import { dateKey, minutesBetween, minutesOfDay, timeToMinutes } from '../utils/dates.js';
import { findEntryMembership } from './memberships.js';
import { isLibraryOpen, refreshSeatSummary } from './libraries.js';
import { occupySeatForCheckIn, releaseOccupiedSeat } from './seats.js';
import { shiftLabel, withinWindow } from './shifts.js';

const HOUR_MS = 3_600_000;

function withinPlanHours(membership, library, at) {
  const rules = membership?.planSnapshot?.accessRules;
  if (!rules || rules.fullDay !== false || !rules.startTime || !rules.endTime) return true;
  const now = minutesOfDay(at, library.timezone);
  const start = timeToMinutes(rules.startTime);
  const end = timeToMinutes(rules.endTime);
  return end > start ? now >= start && now < end : now >= start || now < end;
}

/** Start of the current stay of a visit (a shift record re-opened later in the day restarts the clock). */
const stayStart = (session) => session.resumedAt || session.checkIn;

/**
 * Which of the membership's shifts this visit belongs to. With `enforceShiftTimings` (default) entry
 * is allowed only during the student's shifts, widened by `shiftEntryGraceMinutes`.
 */
export function resolveVisitShift({ membership, library, at, shiftId }) {
  const shifts = membership?.shifts || [];
  if (!shifts.length) return null;
  const settings = library.settings || {};
  const enforce = settings.enforceShiftTimings !== false;
  const grace = settings.shiftEntryGraceMinutes ?? 15;
  const minute = minutesOfDay(at, library.timezone);
  const list = () => shifts.map((s) => shiftLabel(s)).join(', ');
  if (shiftId) {
    const chosen = shifts.find((s) => String(s.shift) === String(shiftId));
    if (!chosen) throw ApiError.forbidden(`This student's membership does not include that shift. Their shifts: ${list()}`, { code: 'NOT_IN_SHIFT' });
    if (enforce && !withinWindow(chosen, minute, grace)) {
      throw ApiError.forbidden(`The ${shiftLabel(chosen)} shift is not running now`, { code: 'OUTSIDE_SHIFT_HOURS' });
    }
    return chosen;
  }
  const current = shifts.find((s) => withinWindow(s, minute, 0)) || shifts.find((s) => withinWindow(s, minute, grace));
  if (current) return current;
  if (enforce) throw ApiError.forbidden(`Entry is allowed only during the student's shift: ${list()}`, { code: 'OUTSIDE_SHIFT_HOURS' });
  return shifts[0];
}

async function closeSession(session, { library, at, actor, autoClosed = false }) {
  const durationMinutes = (session.resumedAt ? session.durationMinutes || 0 : 0) + minutesBetween(stayStart(session), at);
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
  if (now - stayStart(open) < maxMs) return null;
  const owner = String(open.library) === String(library._id) ? library : await Library.findById(open.library);
  return closeSession(open, { library: owner, at: new Date(stayStart(open).getTime() + maxMs), autoClosed: true });
}

/**
 * `at` is when the scan happened: now for live scans, or the original scan time for scans the app saved
 * while offline and sent later (see syncOfflineScans). Every rule (plan hours, shift, opening hours,
 * membership on that day) is checked against that time.
 */
export async function checkIn({ library, student, method = 'manual', actor, seatId, shiftId, at }) {
  if (String(student.library) !== String(library._id)) throw ApiError.forbidden('This student is not registered with your library', { code: 'WRONG_LIBRARY' });
  if (!student.isActive) throw ApiError.forbidden(`${student.name}'s account is deactivated`, { code: 'ACCOUNT_INACTIVE' });
  if (student.enrollment?.status === 'removed') throw ApiError.forbidden(`${student.name} has been removed from this library`, { code: 'STUDENT_REMOVED' });

  const now = at ? new Date(at) : new Date();
  const settings = library.settings || {};
  if (settings.restrictToOpeningHours && !isLibraryOpen(library, now)) {
    throw ApiError.forbidden('The library is closed right now', { code: 'LIBRARY_CLOSED' });
  }

  const membership = await findEntryMembership(student._id, { graceDays: settings.gracePeriodDays || 0, at: now });
  if (!membership && (await StudentMembership.exists({ student: student._id, status: 'suspended', startDate: { $lte: now }, endDate: { $gte: now } }))) {
    throw ApiError.forbidden(`${student.name}'s membership is suspended. Entry not allowed.`, { code: 'MEMBERSHIP_SUSPENDED' });
  }
  if (!membership && settings.requireActiveMembership !== false) {
    throw ApiError.forbidden(`${student.name} has no active membership. Please renew to allow entry.`, { code: 'MEMBERSHIP_INACTIVE' });
  }
  if (membership && !membership.shifts?.length && !withinPlanHours(membership, library, now)) {
    const r = membership.planSnapshot.accessRules;
    throw ApiError.forbidden(`The ${membership.planSnapshot.name} plan allows entry between ${r.startTime} and ${r.endTime}`, { code: 'OUTSIDE_PLAN_HOURS' });
  }

  const shift = membership ? resolveVisitShift({ membership, library, at: now, shiftId }) : null;

  const stale = await closeStaleSession(student, library, now);
  const date = dateKey(now, library.timezone);

  let attendance;
  let resumed = null;
  if (shift) {
    // One attendance record per student, shift and day: coming back later in the same shift re-opens it.
    const existing = await Attendance.findOne({ student: student._id, shift: shift.shift, date });
    if (existing?.status === 'in') throw ApiError.conflict(`${student.name} is already checked in for the ${shift.name} shift`, { code: 'ALREADY_CHECKED_IN' });
    if (existing) {
      try {
        resumed = await Attendance.findOneAndUpdate(
          { _id: existing._id, status: 'out' },
          { $set: { status: 'in', resumedAt: now, checkedInBy: actor?._id, method, autoClosed: false }, $unset: { checkOut: 1, checkedOutBy: 1 }, $inc: { visits: 1 } },
          { returnDocument: 'after' },
        );
      } catch (err) {
        if (err?.code === 11000) throw ApiError.conflict(`${student.name} is already checked in`, { code: 'ALREADY_CHECKED_IN' });
        throw err;
      }
      if (!resumed) throw ApiError.conflict(`${student.name} is already checked in for the ${shift.name} shift`, { code: 'ALREADY_CHECKED_IN' });
      attendance = resumed;
    }
  }
  if (!attendance) {
    try {
      attendance = await Attendance.create({
        library: library._id,
        student: student._id,
        membership: membership?._id,
        shift: shift?.shift,
        shiftName: shift?.name,
        date,
        checkIn: now,
        status: 'in',
        method,
        checkedInBy: actor?._id,
      });
    } catch (err) {
      if (err?.code === 11000) throw ApiError.conflict(`${student.name} is already checked in${shift ? ` for the ${shift.name} shift` : ''}`, { code: 'ALREADY_CHECKED_IN' });
      throw err;
    }
  }

  let seat;
  try {
    seat = await occupySeatForCheckIn({ library, student, attendance, seatId, shiftSeatId: shift?.seat, at: now });
  } catch (err) {
    // Roll back the check-in.
    if (resumed) await Attendance.updateOne({ _id: resumed._id }, { $set: { status: 'out', checkOut: now }, $unset: { resumedAt: 1 }, $inc: { visits: -1 } });
    else await Attendance.deleteOne({ _id: attendance._id });
    throw err;
  }
  if (seat) {
    attendance.seat = seat._id;
    attendance.seatNumber = seat.number;
    await attendance.save();
  }
  if (seat || stale?.seat) await refreshSeatSummary(library._id);
  return { action: 'check-in', attendance, seat, membership, shift };
}

export async function checkOut({ library, student, actor, at }) {
  const open = await Attendance.findOne({ library: library._id, student: student._id, status: 'in' });
  if (!open) throw ApiError.badRequest(`${student.name} is not checked in`, { code: 'NOT_CHECKED_IN' });
  const when = at ? new Date(at) : new Date();
  // An offline check-out older than the current visit belongs to an earlier visit that is already closed.
  if (when < stayStart(open)) throw ApiError.conflict(`${student.name} was not inside at that time`, { code: 'NOT_CHECKED_IN' });
  const closed = await closeSession(open, { library, at: when, actor });
  if (!closed) throw ApiError.conflict(`${student.name} was already checked out`, { code: 'NOT_CHECKED_IN' });
  if (open.seat) await refreshSeatSummary(library._id);
  return { action: 'check-out', attendance: closed };
}

/**
 * QR "auto" mode decides between check-in and check-out. A cooldown stops a code that stays in
 * front of the camera from immediately reversing the previous scan.
 */
export async function scanAction({ library, student, requested = 'auto', actor, seatId, shiftId, at }) {
  const open = await Attendance.findOne({ student: student._id, status: 'in' });
  if (requested === 'check-in') return checkIn({ library, student, method: 'qr', actor, seatId, shiftId, at });
  if (requested === 'check-out') return checkOut({ library, student, actor, at });

  const cooldownMs = config.scanCooldownSeconds * 1000;
  const now = at ? new Date(at).getTime() : Date.now();
  if (open) {
    if (now - stayStart(open).getTime() < cooldownMs) {
      throw ApiError.conflict(`${student.name} just checked in`, { code: 'DUPLICATE_SCAN' });
    }
    return checkOut({ library, student, actor, at });
  }
  const last = await Attendance.findOne({ student: student._id, status: 'out' }).sort({ checkOut: -1 }).select('checkOut').lean();
  if (last?.checkOut && Math.abs(now - last.checkOut.getTime()) < cooldownMs) {
    throw ApiError.conflict(`${student.name} just checked out`, { code: 'DUPLICATE_SCAN' });
  }
  return checkIn({ library, student, method: 'qr', actor, seatId, shiftId, at });
}

/** Scheduler: auto-close every session open longer than its library's maxSessionHours. */
export async function closeAllStaleSessions(now = new Date()) {
  const libraryIds = await Attendance.distinct('library', { status: 'in', checkIn: { $lt: new Date(now - HOUR_MS) } });
  let closed = 0;
  for (const libraryId of libraryIds) {
    const library = await Library.findById(libraryId);
    if (!library) continue;
    const maxMs = (library.settings?.maxSessionHours || 16) * HOUR_MS;
    const stale = (await Attendance.find({ library: libraryId, status: 'in', checkIn: { $lt: new Date(now - maxMs) } })).filter((s) => now - stayStart(s) >= maxMs);
    for (const session of stale) {
      if (await closeSession(session, { library, at: new Date(stayStart(session).getTime() + maxMs), autoClosed: true })) closed += 1;
    }
    if (stale.length) await refreshSeatSummary(libraryId);
  }
  return closed;
}
