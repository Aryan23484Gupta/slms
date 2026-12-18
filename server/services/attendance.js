import { Attendance, Library, StudentMembership } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { config } from '../config/env.js';
import { addDaysKey, dateKey, minutesBetween, minutesOfDay, timeToMinutes, zonedTimeToUtc } from '../utils/dates.js';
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

async function closeSession(session, { library, at, actor, autoClosed = false, method, reason, device }) {
  const durationMinutes = (session.resumedAt ? session.durationMinutes || 0 : 0) + minutesBetween(stayStart(session), at);
  const set = { status: 'out', checkOut: at, durationMinutes, checkedOutBy: actor?._id, autoClosed, checkOutMethod: autoClosed ? 'system' : method || 'manual' };
  if (autoClosed) {
    set.autoCheckoutReason = reason || 'max_session';
    set.autoCheckoutAt = new Date();
  }
  if (device) set.device = device;
  // Only an OPEN session is closed: a check-out that already happened (manual, QR, fingerprint or an
  // earlier automatic run) is never overwritten, and two runs at once close it only once.
  const closed = await Attendance.findOneAndUpdate(
    { _id: session._id, status: 'in', checkOut: { $exists: false } },
    { $set: set, ...(autoClosed ? {} : { $unset: { autoCheckoutReason: 1, autoCheckoutAt: 1 } }) },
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
  return closeSession(open, { library: owner, at: new Date(stayStart(open).getTime() + maxMs), autoClosed: true, reason: 'max_session' });
}

export async function checkIn({ library, student, method = 'manual', actor, seatId, shiftId, at, device }) {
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

  await closeIfShiftOver(student._id, now);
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
          {
            $set: { status: 'in', resumedAt: now, checkedInBy: actor?._id, method, autoClosed: false, ...(device ? { device } : {}) },
            $unset: { checkOut: 1, checkedOutBy: 1, checkOutMethod: 1, autoCheckoutReason: 1, autoCheckoutAt: 1 },
            $inc: { visits: 1 },
          },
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
        device,
        checkedInBy: actor?._id,
      });
    } catch (err) {
      if (err?.code === 11000) throw ApiError.conflict(`${student.name} is already checked in${shift ? ` for the ${shift.name} shift` : ''}`, { code: 'ALREADY_CHECKED_IN' });
      throw err;
    }
  }

  let seat;
  try {
    seat = await occupySeatForCheckIn({ library, student, attendance, seatId, shiftSeatId: shift?.seat });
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

export async function checkOut({ library, student, actor, method = 'manual', at, device }) {
  const open = await Attendance.findOne({ library: library._id, student: student._id, status: 'in' });
  if (!open) throw ApiError.badRequest(`${student.name} is not checked in`, { code: 'NOT_CHECKED_IN' });
  const when = at ? new Date(Math.max(new Date(at).getTime(), stayStart(open).getTime())) : new Date();
  const closed = await closeSession(open, { library, at: when, actor, method, device });
  if (!closed) throw ApiError.conflict(`${student.name} was already checked out`, { code: 'NOT_CHECKED_IN' });
  if (open.seat) await refreshSeatSummary(library._id);
  return { action: 'check-out', attendance: closed };
}

/**
 * QR "auto" mode decides between check-in and check-out. A cooldown stops a code that stays in
 * front of the camera from immediately reversing the previous scan.
 */
export async function scanAction({ library, student, requested = 'auto', actor, seatId, shiftId }) {
  await closeIfShiftOver(student._id);
  const open = await Attendance.findOne({ student: student._id, status: 'in' });
  if (requested === 'check-in') return checkIn({ library, student, method: 'qr', actor, seatId, shiftId });
  if (requested === 'check-out') return checkOut({ library, student, actor, method: 'qr' });

  const cooldownMs = config.scanCooldownSeconds * 1000;
  const now = Date.now();
  if (open) {
    if (now - stayStart(open).getTime() < cooldownMs) {
      throw ApiError.conflict(`${student.name} just checked in`, { code: 'DUPLICATE_SCAN' });
    }
    return checkOut({ library, student, actor, method: 'qr' });
  }
  const last = await Attendance.findOne({ student: student._id, status: 'out' }).sort({ checkOut: -1 }).select('checkOut').lean();
  if (last?.checkOut && now - last.checkOut.getTime() < cooldownMs) {
    throw ApiError.conflict(`${student.name} just checked out`, { code: 'DUPLICATE_SCAN' });
  }
  return checkIn({ library, student, method: 'qr', actor, seatId, shiftId });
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
      if (await closeSession(session, { library, at: new Date(stayStart(session).getTime() + maxMs), autoClosed: true, reason: 'max_session' })) closed += 1;
    }
    if (stale.length) await refreshSeatSummary(libraryId);
  }
  return closed;
}

// ------------------------------------------------------------------ automatic check-out at shift end

/**
 * When the session's time window ends: the student's shift (shift-wise membership) or the plan's
 * access hours (time-restricted plan). Null for whole-day access (maxSessionHours still applies).
 * The window is resolved in the library's timezone; the late-exit grace (shiftEntryGraceMinutes) is
 * returned separately so the record shows the real end time but the check-out waits for the grace.
 */
export function sessionWindowEnd(session, membership, library) {
  let window = null;
  let reason = null;
  if (session.shift) {
    window = membership?.shifts?.find((s) => String(s.shift) === String(session.shift));
    reason = 'shift_end';
  } else {
    const rules = membership?.planSnapshot?.accessRules;
    if (rules && rules.fullDay === false && rules.startTime && rules.endTime) {
      window = rules;
      reason = 'plan_hours_end';
    }
  }
  if (!window?.startTime || !window?.endTime || window.startTime === window.endTime) return null;
  const tz = library.timezone || 'Asia/Kolkata';
  const graceMs = (library.settings?.shiftEntryGraceMinutes ?? 15) * 60_000;
  const start = stayStart(session);
  // First end-of-window after the stay began (an overnight 22:00-06:00 shift ends the next morning).
  let key = dateKey(start, tz);
  let end = zonedTimeToUtc(key, window.endTime, tz);
  for (let i = 0; i < 2 && end.getTime() + graceMs <= start.getTime(); i += 1) {
    key = addDaysKey(key, 1);
    end = zonedTimeToUtc(key, window.endTime, tz);
  }
  return { end, closeAfter: new Date(end.getTime() + graceMs), reason };
}

/**
 * Checks out every student whose shift (or plan hours) is over and who forgot to check out. The
 * check-out time saved is the moment the shift ended (never before check-in), marked as
 * system-generated. Safe to run any number of times and after a restart or a missed run: the end
 * time comes from the record itself, and closeSession only touches sessions that are still open.
 */
export async function autoCheckoutExpiredShifts(now = new Date(), { libraryId } = {}) {
  const filter = { status: 'in' };
  if (libraryId) filter.library = libraryId;
  const open = await Attendance.find(filter).select('library student membership shift checkIn resumedAt durationMinutes seat date').lean();
  if (!open.length) return 0;
  const libraries = new Map();
  const memberships = new Map();
  const getLib = async (id) => {
    const k = String(id);
    if (!libraries.has(k)) libraries.set(k, await Library.findById(id));
    return libraries.get(k);
  };
  const membershipIds = [...new Set(open.filter((a) => a.membership).map((a) => String(a.membership)))];
  if (membershipIds.length) {
    for (const m of await StudentMembership.find({ _id: { $in: membershipIds } }).select('shifts planSnapshot').lean()) memberships.set(String(m._id), m);
  }
  let closed = 0;
  const touched = new Set();
  for (const session of open) {
    const library = await getLib(session.library);
    if (!library) continue;
    const window = sessionWindowEnd(session, memberships.get(String(session.membership)), library);
    if (!window || window.closeAfter > now) continue;
    const at = new Date(Math.max(window.end.getTime(), stayStart(session).getTime()));
    if (await closeSession(session, { library, at, autoClosed: true, reason: window.reason })) {
      closed += 1;
      touched.add(String(library._id));
    }
  }
  for (const id of touched) await refreshSeatSummary(id);
  return closed;
}

/** Closes this student's open session if its shift is already over (so a new scan starts a new visit). */
export async function closeIfShiftOver(studentId, now = new Date()) {
  const session = await Attendance.findOne({ student: studentId, status: 'in' }).select('library student membership shift checkIn resumedAt durationMinutes seat').lean();
  if (!session) return null;
  const [library, membership] = await Promise.all([
    Library.findById(session.library),
    session.membership ? StudentMembership.findById(session.membership).select('shifts planSnapshot').lean() : null,
  ]);
  if (!library) return null;
  const window = sessionWindowEnd(session, membership, library);
  if (!window || window.closeAfter > now) return null;
  const closed = await closeSession(session, { library, at: new Date(Math.max(window.end.getTime(), stayStart(session).getTime())), autoClosed: true, reason: window.reason });
  if (closed && session.seat) await refreshSeatSummary(library._id);
  return closed;
}
