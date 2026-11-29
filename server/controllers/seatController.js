import { Attendance, Seat, SEAT_SORT, StudentMembership } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { sendSuccess } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { refreshSeatSummary } from '../services/libraries.js';
import { findLibraryStudent } from './studentController.js';

const MAX_SEATS = 3000;
const sortKeyOf = (number) => {
  const digits = String(number).match(/\d+/);
  return digits ? Number(digits[0]) : 0;
};

export async function listSeats(req, res) {
  const q = req.query;
  const filter = { library: req.libraryId };
  for (const key of ['floor', 'room', 'status']) if (q[key]) filter[key] = String(q[key]);
  const [seats, floors, rooms, summary] = await Promise.all([
    Seat.find(filter).sort(SEAT_SORT).populate('reservedFor', 'name memberNo').populate('currentOccupant', 'name memberNo').lean(),
    Seat.distinct('floor', { library: req.libraryId }),
    Seat.distinct('room', { library: req.libraryId }),
    refreshSeatSummary(req.libraryId),
  ]);
  return sendSuccess(res, { seats, floors: floors.sort(), rooms: rooms.sort(), summary });
}

export async function createSeats(req, res) {
  const b = req.body;
  const floor = b.floor || 'Ground Floor';
  const room = b.room || 'Main Hall';
  let numbers;
  if (b.mode === 'bulk') {
    const prefix = (b.prefix || '').trim();
    numbers = Array.from({ length: b.count }, (_, i) => `${prefix}${b.start + i}`);
  } else {
    numbers = [b.number.trim()];
  }
  const existingCount = await Seat.countDocuments({ library: req.libraryId });
  if (existingCount + numbers.length > MAX_SEATS) throw ApiError.badRequest(`A library can have at most ${MAX_SEATS} seats`);

  const taken = new Set(await Seat.find({ library: req.libraryId, number: { $in: numbers } }).distinct('number'));
  const fresh = numbers.filter((n) => !taken.has(n));
  if (!fresh.length) throw ApiError.conflict(numbers.length === 1 ? `Seat ${numbers[0]} already exists` : 'All of these seat numbers already exist');

  // insertMany skips save middleware, so sortKey is set here.
  const created = await Seat.insertMany(
    fresh.map((number) => ({ library: req.libraryId, number, floor, room, notes: b.notes, sortKey: sortKeyOf(number) })),
    { ordered: false },
  );
  const summary = await refreshSeatSummary(req.libraryId);
  await audit(req, 'seat.create', { entityType: 'Seat', details: { count: created.length, floor, room } });
  const skipped = numbers.length - fresh.length;
  return sendSuccess(res, { created: created.length, skipped, summary }, `${created.length} seat(s) added${skipped ? `, ${skipped} skipped (already exist)` : ''}`, 201);
}

export async function updateSeat(req, res) {
  const seat = await Seat.findOne({ _id: req.params.id, library: req.libraryId });
  if (!seat) throw ApiError.notFound('Seat not found');
  const b = req.body;
  if (b.status && b.status !== seat.status) {
    if (b.status === 'maintenance' && seat.status !== 'available') {
      throw ApiError.conflict('Release the seat (no occupant or reservation) before marking it for maintenance');
    }
    if (b.status === 'available' && seat.status !== 'maintenance') throw ApiError.badRequest('Only seats under maintenance can be marked available');
    const updated = await Seat.findOneAndUpdate({ _id: seat._id, status: seat.status }, { $set: { status: b.status } }, { returnDocument: 'after' });
    if (!updated) throw ApiError.conflict('The seat changed while you were editing. Please refresh.');
    seat.status = updated.status;
  }
  for (const key of ['number', 'floor', 'room', 'notes']) if (b[key] !== undefined) seat[key] = b[key];
  await seat.save();
  await refreshSeatSummary(req.libraryId);
  await audit(req, 'seat.update', { entityType: 'Seat', entityId: seat._id, details: b });
  return sendSuccess(res, seat, 'Seat updated');
}

export async function deleteSeat(req, res) {
  const result = await Seat.deleteOne({ _id: req.params.id, library: req.libraryId, status: { $in: ['available', 'maintenance'] } });
  if (!result.deletedCount) {
    const exists = await Seat.exists({ _id: req.params.id, library: req.libraryId });
    if (!exists) throw ApiError.notFound('Seat not found');
    throw ApiError.conflict('This seat is occupied or reserved. Release it before deleting.');
  }
  await refreshSeatSummary(req.libraryId);
  await audit(req, 'seat.delete', { entityType: 'Seat', entityId: req.params.id });
  return sendSuccess(res, null, 'Seat deleted');
}

/** Manual assignment: reserve a fixed seat for a member, or seat a checked-in student (moving them if needed). */
export async function assignSeat(req, res) {
  const { seatId, studentId, mode } = req.body;
  const student = await findLibraryStudent(req.libraryId, studentId);
  const seat = await Seat.findOne({ _id: seatId, library: req.libraryId });
  if (!seat) throw ApiError.notFound('Seat not found');

  if (mode === 'reserve') {
    const membership = await StudentMembership.findOne({ student: student._id, status: { $in: ['active', 'upcoming'] }, endDate: { $gte: new Date() } }).sort({ endDate: -1 });
    if (!membership) throw ApiError.badRequest(`${student.name} needs an active membership to reserve a seat`);
    const existing = await Seat.findOne({ library: req.libraryId, reservedFor: student._id });
    if (existing) throw ApiError.conflict(`${student.name} already has seat ${existing.number} reserved. Release it first.`);
    const reserved = await Seat.findOneAndUpdate(
      { _id: seat._id, library: req.libraryId, status: 'available' },
      { $set: { status: 'reserved', reservedFor: student._id, reservedMembership: membership._id, reservedUntil: membership.endDate } },
      { returnDocument: 'after' },
    );
    if (!reserved) throw ApiError.conflict(`Seat ${seat.number} is not available`);
    await StudentMembership.updateOne({ _id: membership._id }, { $set: { seat: reserved._id } });
    await refreshSeatSummary(req.libraryId);
    await audit(req, 'seat.reserve', { entityType: 'Seat', entityId: seat._id, details: { student: student._id } });
    return sendSuccess(res, reserved, `Seat ${reserved.number} reserved for ${student.name}`);
  }

  const session = await Attendance.findOne({ library: req.libraryId, student: student._id, status: 'in' });
  if (!session) throw ApiError.badRequest(`${student.name} is not checked in. Check them in first.`);
  const ownReserved = String(seat.reservedFor || '') === String(student._id) && seat.status === 'reserved';
  if (seat.status !== 'available' && !ownReserved) throw ApiError.conflict(`Seat ${seat.number} is ${seat.status}`);

  // Move: free the seat the student is currently using (if any).
  const current = await Seat.findOne({ library: req.libraryId, currentOccupant: student._id });
  if (current && String(current._id) === String(seat._id)) throw ApiError.badRequest(`${student.name} is already in seat ${seat.number}`);
  if (current) {
    current.currentOccupant = undefined;
    current.currentAttendance = undefined;
    current.occupiedSince = undefined;
    current.status = current.reservedFor ? 'reserved' : 'available';
    await current.save();
  }
  const occupied = await Seat.findOneAndUpdate(
    { _id: seat._id, library: req.libraryId, status: ownReserved ? 'reserved' : 'available' },
    { $set: { status: 'occupied', currentOccupant: student._id, currentAttendance: session._id, occupiedSince: new Date() } },
    { returnDocument: 'after' },
  );
  if (!occupied) throw ApiError.conflict(`Seat ${seat.number} was just taken. Choose another seat.`);
  session.seat = occupied._id;
  session.seatNumber = occupied.number;
  await session.save();
  await refreshSeatSummary(req.libraryId);
  await audit(req, 'seat.occupy', { entityType: 'Seat', entityId: seat._id, details: { student: student._id, movedFrom: current?.number } });
  return sendSuccess(res, occupied, `${student.name} is now in seat ${occupied.number}`);
}

export async function releaseSeat(req, res) {
  const { seatId } = req.body;
  const type = req.body.type || 'all';
  const seat = await Seat.findOne({ _id: seatId, library: req.libraryId });
  if (!seat) throw ApiError.notFound('Seat not found');
  if (!seat.currentOccupant && !seat.reservedFor) throw ApiError.badRequest('This seat is already free');

  if ((type === 'all' || type === 'reservation') && seat.reservedFor) {
    if (seat.reservedMembership) await StudentMembership.updateOne({ _id: seat.reservedMembership }, { $unset: { seat: 1 } });
    seat.reservedFor = undefined;
    seat.reservedMembership = undefined;
    seat.reservedUntil = undefined;
  }
  if ((type === 'all' || type === 'occupancy') && seat.currentOccupant) {
    seat.currentOccupant = undefined;
    seat.currentAttendance = undefined;
    seat.occupiedSince = undefined;
  }
  if (!seat.currentOccupant) seat.status = seat.reservedFor ? 'reserved' : 'available';
  await seat.save();
  await refreshSeatSummary(req.libraryId);
  await audit(req, 'seat.release', { entityType: 'Seat', entityId: seat._id, details: { type } });
  return sendSuccess(res, seat, `Seat ${seat.number} released`);
}
