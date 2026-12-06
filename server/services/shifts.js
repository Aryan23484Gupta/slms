import crypto from 'node:crypto';
import { Lock, Seat, SEAT_SORT, SeatReservation, Shift, StudentMembership } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { dateKey, minutesOfDay, startOfDay, timeToMinutes } from '../utils/dates.js';

/*
 * Shift-wise memberships.
 *
 *  - A shift is a daily time window (05:00-11:00, or overnight 22:00-06:00) with its own capacity,
 *    30-day price and seat bookings.
 *  - A membership can cover one shift, or several non-overlapping shifts when the library allows
 *    combined memberships. Each covered shift gets one SeatReservation for the membership's dates.
 *  - Two reservations of the same seat conflict when their dates overlap AND their times overlap, so
 *    seat A-01 can be booked by one student in the morning and by another in the evening.
 *  - Every booking change runs under a per-library lock (see withLock), so two concurrent requests can
 *    never book the same seat or exceed a shift's capacity, even on a standalone MongoDB server.
 */

const DAY_MINUTES = 24 * 60;
/** Membership states that hold a shift place / seat. */
export const HOLDING_STATUSES = ['pending', 'upcoming', 'active', 'suspended'];

// ------------------------------------------------------------------ time windows

/** A shift's daily window as [start, end) minute ranges inside one day (overnight shifts give two). */
export function shiftIntervals(startTime, endTime) {
  const s = timeToMinutes(startTime);
  const e = timeToMinutes(endTime);
  if (e > s) return [[s, e]];
  if (e === s) return [[0, DAY_MINUTES]];
  return [
    [s, DAY_MINUTES],
    [0, e],
  ];
}

/** Whether two daily windows ({startTime, endTime}) share any minute. */
export function timesOverlap(a, b) {
  const A = shiftIntervals(a.startTime, a.endTime);
  const B = shiftIntervals(b.startTime, b.endTime);
  return A.some(([as, ae]) => B.some(([bs, be]) => as < be && bs < ae));
}

/** Whether minute-of-day `minute` falls inside the window, widened by `grace` minutes on both sides. */
export function withinWindow(window, minute, grace = 0) {
  return shiftIntervals(window.startTime, window.endTime).some(([s, e]) =>
    [minute, minute + DAY_MINUTES, minute - DAY_MINUTES].some((m) => m >= s - grace && m < e + grace),
  );
}

export function durationMinutes(window) {
  return shiftIntervals(window.startTime, window.endTime).reduce((sum, [s, e]) => sum + (e - s), 0);
}

/** "05:00" -> "5:00 AM" */
export function time12(hhmm) {
  const total = timeToMinutes(hhmm);
  const h = Math.floor(total / 60);
  const m = total % 60;
  const suffix = h < 12 ? 'AM' : 'PM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
}

export const shiftTimeText = (s) => (s?.startTime ? `${time12(s.startTime)} - ${time12(s.endTime)}` : '');
export const shiftLabel = (s) => `${s.name} (${shiftTimeText(s)})`;

// ------------------------------------------------------------------ pricing

/**
 * Price of one shift for a plan of `durationDays` days. Shift prices are per month (30 days); a
 * duration option of Shift Management may give a discount (percent) for longer memberships.
 */
export const shiftAmount = (price, durationDays, discountPercent = 0) =>
  Math.round(((Number(price) || 0) * (Number(durationDays) || 30) * (1 - Math.min(90, Math.max(0, Number(discountPercent) || 0)) / 100)) / 30);

/** Discount of a plan: only the "N months" duration options of Shift Management carry one. */
export const planDiscount = (plan) => (plan?.kind === 'duration' ? Number(plan.discountPercent) || 0 : 0);

export function priceForShifts(shifts, durationDays, discountPercent = 0) {
  const parts = shifts.map((s) => ({ shift: s._id, name: s.name, price: s.price, amount: shiftAmount(s.price, durationDays, discountPercent) }));
  return { total: parts.reduce((sum, p) => sum + p.amount, 0), parts, discountPercent: Number(discountPercent) || 0 };
}

// ------------------------------------------------------------------ locking

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs `fn` while holding the named lock. Waits up to `waitMs` for it, then fails with 409 BUSY. */
export async function withLock(key, fn, { ttlMs = 20_000, waitMs = 10_000 } = {}) {
  const owner = crypto.randomUUID();
  const deadline = Date.now() + waitMs;
  for (;;) {
    try {
      await Lock.create({ _id: key, owner, expiresAt: new Date(Date.now() + ttlMs) });
      break;
    } catch (err) {
      if (err?.code !== 11000) throw err;
      await Lock.deleteOne({ _id: key, expiresAt: { $lt: new Date() } }); // left behind by a crashed process
      if (Date.now() > deadline) throw ApiError.conflict('Many bookings are being made right now. Please try again.', { code: 'BUSY' });
      await sleep(20 + Math.random() * 60);
    }
  }
  try {
    return await fn();
  } finally {
    await Lock.deleteOne({ _id: key, owner }).catch(() => {});
  }
}

export const withBookingLock = (libraryId, fn) => withLock(`shift-booking:${libraryId}`, fn);

// ------------------------------------------------------------------ loading & validating shifts

export function shiftView(s) {
  return {
    _id: s._id,
    name: s.name,
    description: s.description || '',
    startTime: s.startTime,
    endTime: s.endTime,
    timeText: shiftTimeText(s),
    capacity: s.capacity,
    price: s.price,
    status: s.status,
    seats: s.seats || [],
    sortOrder: s.sortOrder || 0,
  };
}

export const SHIFT_SORT = { sortOrder: 1, startTime: 1, name: 1 };

export async function libraryHasShifts(libraryId) {
  return Boolean(await Shift.exists({ library: libraryId, status: 'active' }));
}

/** Parses the client's shift choice: [{shiftId, seatId}] (array or JSON string) or a list of ids. */
export function parseShiftChoice(body = {}) {
  let raw = body.shifts;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      throw ApiError.unprocessable('Invalid shift selection', [{ field: 'shifts', message: 'Invalid shift selection' }]);
    }
  }
  if (raw === undefined && body.shiftIds !== undefined) {
    const ids = Array.isArray(body.shiftIds) ? body.shiftIds : String(body.shiftIds).split(',');
    raw = ids.filter(Boolean).map((shiftId) => ({ shiftId }));
  }
  if (raw === undefined || raw === null || raw === '') return null;
  if (!Array.isArray(raw)) throw ApiError.unprocessable('Invalid shift selection', [{ field: 'shifts', message: 'Invalid shift selection' }]);
  const isId = (v) => typeof v === 'string' && /^[a-f\d]{24}$/i.test(v);
  return raw.map((item) => {
    const entry = typeof item === 'string' ? { shiftId: item } : item || {};
    const shiftId = String(entry.shiftId || entry.shift || '');
    const seatId = entry.seatId ? String(entry.seatId) : undefined;
    if (!isId(shiftId)) throw ApiError.unprocessable('Select a valid shift', [{ field: 'shifts', message: 'Select a valid shift' }]);
    if (seatId && !isId(seatId)) throw ApiError.unprocessable('Select a valid seat', [{ field: 'shifts', message: 'Select a valid seat' }]);
    return { shiftId, seatId };
  });
}

/**
 * Loads and validates the shifts a membership will cover: they must belong to the library, be active
 * (unless `allowInactive`), be distinct and not overlap each other, and several shifts need the
 * library's "combined memberships" setting.
 */
export async function resolveShiftSelection(library, choice, { allowInactive = false } = {}) {
  if (!choice?.length) return [];
  const ids = choice.map((c) => c.shiftId);
  if (new Set(ids).size !== ids.length) throw ApiError.badRequest('Each shift can be selected only once');
  if (ids.length > 1 && !library.settings?.allowMultipleShifts) {
    throw ApiError.badRequest('This library allows only one shift per membership', { code: 'SINGLE_SHIFT_ONLY' });
  }
  const shifts = await Shift.find({ _id: { $in: ids }, library: library._id }).lean();
  const byId = new Map(shifts.map((s) => [String(s._id), s]));
  const selections = choice.map((c) => {
    const shift = byId.get(c.shiftId);
    if (!shift) throw ApiError.badRequest('The selected shift does not exist in this library', { code: 'SHIFT_NOT_FOUND' });
    if (shift.status !== 'active' && !allowInactive) {
      throw ApiError.badRequest(`The ${shift.name} shift is not available right now`, { code: 'SHIFT_INACTIVE' });
    }
    return { shift, seatId: c.seatId, preferSeatId: c.preferSeatId };
  });
  for (let i = 0; i < selections.length; i += 1) {
    for (let j = i + 1; j < selections.length; j += 1) {
      if (timesOverlap(selections[i].shift, selections[j].shift)) {
        throw ApiError.badRequest(`The ${selections[i].shift.name} and ${selections[j].shift.name} shifts overlap. Choose shifts at different times.`, { code: 'SHIFTS_OVERLAP' });
      }
    }
  }
  return selections;
}

// ------------------------------------------------------------------ availability

const dateOverlap = (startDate, endDate) => ({ startDate: { $lte: endDate }, endDate: { $gte: startDate } });

function activeReservations(libraryId, { startDate, endDate, excludeMembership }) {
  const filter = { library: libraryId, status: 'active', ...dateOverlap(startDate, endDate) };
  if (excludeMembership) filter.membership = { $ne: excludeMembership };
  return SeatReservation.find(filter).lean();
}

/** Largest number of reservations active on the same day (sweep over start/end points). */
export function maxConcurrent(reservations) {
  const points = [];
  for (const r of reservations) {
    points.push([new Date(r.startDate).getTime(), 1]);
    points.push([new Date(r.endDate).getTime() + 1, -1]);
  }
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let current = 0;
  let max = 0;
  for (const [, delta] of points) {
    current += delta;
    max = Math.max(max, current);
  }
  return max;
}

const legacyReserved = (seat, startDate) => seat.reservedFor && (!seat.reservedUntil || new Date(seat.reservedUntil) >= startDate);

/** Seats a shift may use, each with its state for the period: available, booked, reserved or maintenance. */
function seatStates(shift, seats, reservations) {
  const allowed = shift.seats?.length ? new Set(shift.seats.map(String)) : null;
  return seats
    .filter((seat) => !allowed || allowed.has(String(seat._id)))
    .map((seat) => {
      let state = 'available';
      let booking = null;
      if (seat.status === 'maintenance') state = 'maintenance';
      else if (seat._legacyReserved) state = 'reserved';
      else {
        booking = reservations.find((r) => r.seat && String(r.seat) === String(seat._id) && timesOverlap(r, shift));
        if (booking) state = 'booked';
      }
      return { seat, state, booking };
    });
}

async function loadSeats(libraryId, startDate) {
  const seats = await Seat.find({ library: libraryId }).sort(SEAT_SORT).select('number floor room status reservedFor reservedUntil').lean();
  for (const seat of seats) seat._legacyReserved = Boolean(legacyReserved(seat, startDate));
  return seats;
}

/** Default booking window for availability views: today for 30 days. */
export function defaultWindow(library, now = new Date()) {
  const startDate = startOfDay(dateKey(now, library.timezone), library.timezone);
  return { startDate, endDate: new Date(startDate.getTime() + 30 * 86_400_000 - 1) };
}

/** Capacity and seat availability of every given shift for a period. */
export async function shiftAvailability(library, shifts, { startDate, endDate, excludeMembership } = {}) {
  const window = startDate ? { startDate, endDate } : defaultWindow(library);
  const [seats, reservations] = await Promise.all([loadSeats(library._id, window.startDate), activeReservations(library._id, { ...window, excludeMembership })]);
  return shifts.map((shift) => {
    const own = reservations.filter((r) => String(r.shift) === String(shift._id));
    const enrolled = maxConcurrent(own);
    const states = seatStates(shift, seats, reservations);
    const seatsAvailable = states.filter((s) => s.state === 'available').length;
    const capacityLeft = Math.max(0, shift.capacity - enrolled);
    return {
      ...shiftView(shift),
      enrolled,
      capacityLeft,
      seatsTotal: states.length,
      seatsAvailable,
      seatsBooked: states.filter((s) => s.state === 'booked').length,
      // A shift can take a student while it has a free place; a seat is booked too when one is free.
      isAvailable: shift.status === 'active' && capacityLeft > 0,
    };
  });
}

/** Seat-by-seat availability of one shift. Librarians also see who booked a seat. */
export async function shiftSeatMap(library, shift, { startDate, endDate, excludeMembership, includeHolder = false } = {}) {
  const window = startDate ? { startDate, endDate } : defaultWindow(library);
  const [seats, reservations] = await Promise.all([loadSeats(library._id, window.startDate), activeReservations(library._id, { ...window, excludeMembership })]);
  return seatStates(shift, seats, reservations).map(({ seat, state, booking }) => ({
    _id: seat._id,
    number: seat.number,
    floor: seat.floor,
    room: seat.room,
    state,
    ...(includeHolder && booking ? { bookedBy: booking.student, bookedShift: booking.shift, bookedUntil: booking.endDate } : {}),
  }));
}

/** Seats booked (in some shift) for the time `at`. Used to keep walk-in check-ins off booked seats. */
export async function seatsBookedAt(library, at = new Date(), { exceptStudent } = {}) {
  const filter = { library: library._id, status: 'active', seat: { $type: 'objectId' }, startDate: { $lte: at }, endDate: { $gte: at } };
  if (exceptStudent) filter.student = { $ne: exceptStudent };
  const rows = await SeatReservation.find(filter).select('seat startTime endTime').lean();
  if (!rows.length) return [];
  const minute = minutesOfDay(at, library.timezone);
  return rows.filter((r) => withinWindow(r, minute)).map((r) => r.seat);
}

// ------------------------------------------------------------------ booking

/**
 * Books the given shifts (and a seat in each) for a membership's period. With `replace`, the
 * membership's current bookings are swapped for the new ones in the same locked step, so the student
 * never loses their seat when the new booking fails.
 *
 * selections: [{ shift, seatId?, preferSeatId? }]
 *   seatId        the seat must be free, otherwise the whole booking is refused;
 *   preferSeatId  used when free, otherwise another free seat is picked.
 * Returns the membership.shifts entries and any warnings.
 */
export async function bookShifts({ library, student, membership, selections, startDate, endDate, durationDays, replace = false, skipCapacity = false }) {
  return withBookingLock(library._id, async () => {
    const existing = replace ? await SeatReservation.find({ membership: membership._id, status: 'active' }).lean() : [];
    const [seats, others] = await Promise.all([loadSeats(library._id, startDate), activeReservations(library._id, { startDate, endDate, excludeMembership: membership._id })]);
    const planned = [];
    const warnings = [];
    const total = membership.amount || 0;
    const price = priceForShifts(selections.map((s) => s.shift), durationDays || membership.planSnapshot?.durationDays || 30);

    for (const sel of selections) {
      const { shift } = sel;
      if (!skipCapacity) {
        const own = others.filter((r) => String(r.shift) === String(shift._id));
        if (maxConcurrent([...own, { startDate, endDate }]) > shift.capacity) {
          throw ApiError.conflict(`The ${shift.name} shift is full for the selected dates`, { code: 'SHIFT_FULL' });
        }
      }
      const pool = [...others, ...planned];
      const states = seatStates(shift, seats, pool);
      const free = states.filter((s) => s.state === 'available').map((s) => s.seat);
      let seat = null;
      if (sel.seatId) {
        seat = free.find((s) => String(s._id) === String(sel.seatId));
        if (!seat) {
          const known = states.find((s) => String(s.seat._id) === String(sel.seatId));
          if (!known) throw ApiError.badRequest(`That seat cannot be used in the ${shift.name} shift`, { code: 'SEAT_NOT_IN_SHIFT' });
          throw ApiError.conflict(`Seat ${known.seat.number} is already booked in the ${shift.name} shift for these dates. Choose another seat.`, { code: 'SEAT_UNAVAILABLE' });
        }
      } else {
        seat = (sel.preferSeatId && free.find((s) => String(s._id) === String(sel.preferSeatId))) || free[0] || null;
        if (sel.preferSeatId && seat && String(seat._id) !== String(sel.preferSeatId)) {
          warnings.push(`The previous seat was not free in the ${shift.name} shift, so seat ${seat.number} was booked instead.`);
        }
        if (!seat && states.length) warnings.push(`No seat is free in the ${shift.name} shift. Assign a seat from Shift Management when one frees up.`);
      }
      planned.push({
        library: library._id,
        seat: seat?._id,
        seatNumber: seat?.number,
        shift: shift._id,
        startTime: shift.startTime,
        endTime: shift.endTime,
        student: student._id ?? student,
        membership: membership._id,
        startDate,
        endDate,
        status: 'active',
      });
    }

    if (existing.length) {
      await SeatReservation.updateMany(
        { _id: { $in: existing.map((r) => r._id) }, status: 'active' },
        { $set: { status: 'released', releasedAt: new Date(), releaseReason: 'Replaced by a new booking' } },
      );
    }
    try {
      if (planned.length) await SeatReservation.insertMany(planned);
    } catch (err) {
      if (existing.length) await SeatReservation.updateMany({ _id: { $in: existing.map((r) => r._id) } }, { $set: { status: 'active' }, $unset: { releasedAt: 1, releaseReason: 1 } });
      throw err;
    }

    const entries = planned.map((p, i) => {
      const part = price.parts[i];
      return {
        shift: p.shift,
        name: selections[i].shift.name,
        startTime: p.startTime,
        endTime: p.endTime,
        price: selections[i].shift.price,
        amount: price.total > 0 && total !== price.total ? Math.round((part.amount / price.total) * total * 100) / 100 : part.amount,
        seat: p.seat,
        seatNumber: p.seatNumber,
      };
    });
    return { shifts: entries, warnings };
  });
}

/** Frees every seat/shift booking of a membership (cancellation, plan change, removal...). */
export async function releaseMembershipShifts(membershipId, reason = 'Membership ended') {
  const ids = Array.isArray(membershipId) ? membershipId : [membershipId];
  const result = await SeatReservation.updateMany(
    { membership: { $in: ids }, status: 'active' },
    { $set: { status: 'released', releasedAt: new Date(), releaseReason: String(reason).slice(0, 200) } },
  );
  return result.modifiedCount || 0;
}

/** Selections that keep a membership's current shifts and seats (renewals, plan changes, activation). */
export function carryOverSelections(membership, { strictSeats = false } = {}) {
  return (membership?.shifts || []).map((s) => ({
    shiftId: String(s.shift),
    ...(s.seat ? (strictSeats ? { seatId: String(s.seat) } : { preferSeatId: String(s.seat) }) : {}),
  }));
}

/** Students holding a place in a shift (current memberships), with their booked seats. */
export function shiftMembershipFilter(libraryId, shiftId, now = new Date()) {
  return { library: libraryId, 'shifts.shift': shiftId, status: { $in: HOLDING_STATUSES }, endDate: { $gte: now } };
}

export async function shiftInUse(libraryId, shiftId) {
  return StudentMembership.exists(shiftMembershipFilter(libraryId, shiftId));
}
