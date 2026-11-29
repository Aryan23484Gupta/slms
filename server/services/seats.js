import { Seat, SEAT_SORT, StudentMembership } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { refreshSeatSummary } from './libraries.js';

/**
 * Seat state machine (all transitions use conditional atomic updates so two students can never
 * end up in the same seat, and the unique partial indexes on currentOccupant / reservedFor make a
 * student hold at most one seat):
 *   available --reserve--> reserved --check-in--> occupied --check-out--> reserved
 *   available --check-in--> occupied --check-out--> available
 *   any free seat <--> maintenance
 */

/** Seat for a check-in: the student's reserved seat, a chosen seat, or an automatically allocated one. */
export async function occupySeatForCheckIn({ library, student, attendance, seatId }) {
  const now = new Date();
  const occupy = { status: 'occupied', currentOccupant: student._id, currentAttendance: attendance._id, occupiedSince: now };

  const reserved = await Seat.findOneAndUpdate(
    { library: library._id, reservedFor: student._id, status: 'reserved' },
    { $set: occupy },
    { returnDocument: 'after' },
  );
  if (reserved) return reserved;

  if (seatId) {
    const chosen = await Seat.findOneAndUpdate({ _id: seatId, library: library._id, status: 'available' }, { $set: occupy }, { returnDocument: 'after' });
    if (!chosen) throw ApiError.conflict('The selected seat is not available. Please choose another seat.', { code: 'SEAT_UNAVAILABLE' });
    return chosen;
  }

  if (library.settings?.autoAllocateSeat) {
    const auto = await Seat.findOneAndUpdate({ library: library._id, status: 'available' }, { $set: occupy }, { sort: SEAT_SORT, returnDocument: 'after' });
    if (auto) return auto;
  }

  if (library.settings?.requireSeatForEntry && library.seatSummary?.total > 0) {
    throw ApiError.conflict('No seats are available right now.', { code: 'NO_SEATS' });
  }
  return null;
}

/** Frees the seat a student is sitting in. Fixed-seat holders get their seat back as "reserved". */
export async function releaseOccupiedSeat({ library, studentId }) {
  const seat = await Seat.findOne({ library: library._id, currentOccupant: studentId });
  if (!seat) return null;
  seat.currentOccupant = undefined;
  seat.currentAttendance = undefined;
  seat.occupiedSince = undefined;
  seat.status = seat.reservedFor ? 'reserved' : 'available';
  await seat.save();
  return seat;
}

/** Reserves a seat for a fixed-seat membership. Keeps an existing reservation if the student has one. */
export async function reserveSeatForMembership({ library, student, membership, seatId, extendOnly = false }) {
  const existing = await Seat.findOne({ library: library._id, reservedFor: student._id });
  if (existing) {
    if (!extendOnly) existing.reservedMembership = membership._id;
    if (!existing.reservedUntil || existing.reservedUntil < membership.endDate) existing.reservedUntil = membership.endDate;
    await existing.save();
    return existing;
  }
  if (extendOnly) return null;
  const filter = seatId ? { _id: seatId, library: library._id, status: 'available' } : { library: library._id, status: 'available' };
  const seat = await Seat.findOneAndUpdate(
    filter,
    { $set: { status: 'reserved', reservedFor: student._id, reservedMembership: membership._id, reservedUntil: membership.endDate } },
    { sort: SEAT_SORT, returnDocument: 'after' },
  );
  if (!seat && seatId) throw ApiError.conflict('The selected seat is not available for reservation.', { code: 'SEAT_UNAVAILABLE' });
  if (seat) await refreshSeatSummary(library._id);
  return seat;
}

/** Releases a student's reserved seat unless another active/upcoming fixed-seat membership still needs it. */
export async function releaseReservationIfUnused({ libraryId, studentId }) {
  const stillNeeded = await StudentMembership.exists({
    student: studentId,
    status: { $in: ['active', 'upcoming'] },
    endDate: { $gte: new Date() },
    'planSnapshot.seatType': 'fixed',
  });
  if (stillNeeded) return null;
  const seat = await Seat.findOne({ library: libraryId, reservedFor: studentId });
  if (!seat) return null;
  seat.reservedFor = undefined;
  seat.reservedMembership = undefined;
  seat.reservedUntil = undefined;
  if (seat.status === 'reserved') seat.status = 'available';
  await seat.save();
  await refreshSeatSummary(libraryId);
  return seat;
}
