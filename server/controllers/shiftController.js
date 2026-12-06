import { Attendance, MembershipPlan, Payment, REVENUE_STATUSES, Seat, SeatReservation, Shift, ShiftChangeRequest, StudentMembership, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, sendPaginated, sendSuccess } from '../utils/http.js';
import { dateKey, endOfDay, monthStartKey, resolveRange, startOfDay } from '../utils/dates.js';
import { audit } from '../services/audit.js';
import { notify, notifyLibrarians } from '../services/notifications.js';
import { recordMembershipEvent } from '../services/membershipEvents.js';
import { changeMembershipShifts, currentShiftMembership, effectiveStatus, membershipWindow, nextStartKey, syncStudentMembership } from '../services/memberships.js';
import {
  HOLDING_STATUSES,
  SHIFT_SORT,
  carryOverSelections,
  maxConcurrent,
  planDiscount,
  priceForShifts,
  shiftAvailability,
  shiftInUse,
  shiftLabel,
  shiftMembershipFilter,
  shiftSeatMap,
  shiftTimeText,
  shiftView,
  timesOverlap,
  withBookingLock,
} from '../services/shifts.js';
import { membershipCode } from '../services/idCard.js';
import { purchasablePlanFilter, refreshPlanSummary } from '../services/libraries.js';
import { durationView, ensureDurationPlans, saveDurations } from '../services/durations.js';

const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

async function findShift(libraryId, id) {
  const shift = await Shift.findOne({ _id: id, library: libraryId });
  if (!shift) throw ApiError.notFound('Shift not found');
  return shift;
}

function todayWindow(library, now = new Date()) {
  const key = dateKey(now, library.timezone);
  return { startDate: startOfDay(key, library.timezone), endDate: endOfDay(key, library.timezone) };
}

/** Period from ?from&to (YYYY-MM-DD), defaulting to the next 30 days. */
function queryWindow(library, q) {
  const today = dateKey(new Date(), library.timezone);
  const from = q.from && q.from >= today ? q.from : today;
  const to = q.to && q.to >= from ? q.to : null;
  const startDate = startOfDay(from, library.timezone);
  return { startDate, endDate: to ? endOfDay(to, library.timezone) : new Date(startDate.getTime() + 30 * 86_400_000 - 1) };
}

async function assertSeatsInLibrary(libraryId, seats) {
  if (!seats?.length) return [];
  const ids = [...new Set(seats.map(String))];
  const count = await Seat.countDocuments({ _id: { $in: ids }, library: libraryId });
  if (count !== ids.length) throw ApiError.badRequest('Some selected seats do not belong to your library');
  return ids;
}

const duplicateName = (err) => err?.code === 11000 && ApiError.conflict('A shift with this name already exists', { code: 'DUPLICATE_SHIFT' });

// ---------------------------------------------------------------- librarian: shift CRUD

export async function listShifts(req, res) {
  const shifts = await Shift.find({ library: req.libraryId }).sort(SHIFT_SORT).lean();
  const today = todayWindow(req.library);
  const [availability, members, present] = await Promise.all([
    shiftAvailability(req.library, shifts, today),
    StudentMembership.aggregate([
      { $match: { library: req.libraryId, status: { $in: HOLDING_STATUSES }, endDate: { $gte: new Date() } } },
      { $unwind: '$shifts' },
      { $group: { _id: { shift: '$shifts.shift', status: '$status' }, count: { $sum: 1 } } },
    ]),
    Attendance.aggregate([
      { $match: { library: req.libraryId, date: dateKey(new Date(), req.library.timezone), shift: { $type: 'objectId' } } },
      { $group: { _id: '$shift', count: { $sum: 1 }, inside: { $sum: { $cond: [{ $eq: ['$status', 'in'] }, 1, 0] } } } },
    ]),
  ]);
  const countOf = (id, statuses) => members.filter((m) => String(m._id.shift) === String(id) && statuses.includes(m._id.status)).reduce((s, m) => s + m.count, 0);
  const presentOf = new Map(present.map((p) => [String(p._id), p]));
  return sendSuccess(res, {
    shifts: availability.map((s) => ({
      ...s,
      members: { active: countOf(s._id, ['active']), upcoming: countOf(s._id, ['upcoming']), pending: countOf(s._id, ['pending']), suspended: countOf(s._id, ['suspended']) },
      today: { present: presentOf.get(String(s._id))?.count || 0, inside: presentOf.get(String(s._id))?.inside || 0 },
    })),
    settings: {
      allowMultipleShifts: Boolean(req.library.settings?.allowMultipleShifts),
      enforceShiftTimings: req.library.settings?.enforceShiftTimings !== false,
      shiftEntryGraceMinutes: req.library.settings?.shiftEntryGraceMinutes ?? 15,
    },
    pendingRequests: await ShiftChangeRequest.countDocuments({ library: req.libraryId, status: 'pending' }),
    durations: (await ensureDurationPlans(req.libraryId, req.user)).map(durationView),
  });
}

/** Membership durations offered with shifts (owner): [{ months, discountPercent }]. */
export async function updateDurations(req, res) {
  const plans = await saveDurations(req.libraryId, req.body.durations, req.user);
  await refreshPlanSummary(req.libraryId);
  const offered = plans.filter((p) => p.status === 'active');
  await audit(req, 'shift.durations', { entityType: 'Library', entityId: req.libraryId, details: { durations: offered.map((p) => `${p.months}m${p.discountPercent ? ` -${p.discountPercent}%` : ''}`).join(', ') } });
  return sendSuccess(res, plans.map(durationView), 'Membership durations saved');
}

export async function createShift(req, res) {
  const b = req.body;
  const seats = await assertSeatsInLibrary(req.libraryId, b.seats);
  let shift;
  try {
    shift = await Shift.create({
      library: req.libraryId,
      name: b.name,
      description: b.description || '',
      startTime: b.startTime,
      endTime: b.endTime,
      capacity: b.capacity,
      price: b.price,
      seats,
      status: b.status || 'active',
      sortOrder: b.sortOrder ?? 0,
      createdBy: req.user._id,
    });
  } catch (err) {
    throw duplicateName(err) || err;
  }
  await audit(req, 'shift.create', { entityType: 'Shift', entityId: shift._id, details: { name: shift.name, time: shiftTimeText(shift), price: shift.price, capacity: shift.capacity } });
  await ensureDurationPlans(req.libraryId, req.user);
  await refreshPlanSummary(req.libraryId);
  return sendSuccess(res, shiftView(shift), `${shift.name} shift created`, 201);
}

/**
 * Edits a shift. Timing and capacity changes are checked against current bookings: a new timing may not
 * make a booked seat overlap another shift's booking of the same seat (or another shift of the same
 * student), and the capacity may not drop below the students already enrolled. Current memberships
 * take the new name/timing; past history keeps its snapshot.
 */
export async function updateShift(req, res) {
  const shift = await findShift(req.libraryId, req.params.id);
  const b = req.body;
  const next = {
    name: b.name ?? shift.name,
    startTime: b.startTime ?? shift.startTime,
    endTime: b.endTime ?? shift.endTime,
    capacity: b.capacity ?? shift.capacity,
  };
  if (next.startTime === next.endTime) throw ApiError.badRequest('Start and end time cannot be the same');
  const timingChanged = next.startTime !== shift.startTime || next.endTime !== shift.endTime;
  const seats = b.seats !== undefined ? await assertSeatsInLibrary(req.libraryId, b.seats) : undefined;

  await withBookingLock(req.libraryId, async () => {
    const now = new Date();
    const holders = await SeatReservation.find({ library: req.libraryId, shift: shift._id, status: 'active', endDate: { $gte: now } }).lean();
    if (next.capacity < shift.capacity && maxConcurrent(holders) > next.capacity) {
      throw ApiError.conflict(`${maxConcurrent(holders)} students are enrolled in this shift. The capacity cannot be lower than that.`, { code: 'CAPACITY_TOO_LOW' });
    }
    if (timingChanged && holders.length) {
      const others = await SeatReservation.find({ library: req.libraryId, shift: { $ne: shift._id }, status: 'active', endDate: { $gte: now } }).lean();
      const clashes = new Set();
      for (const h of holders) {
        for (const o of others) {
          const datesOverlap = o.startDate <= h.endDate && o.endDate >= h.startDate;
          if (!datesOverlap || !timesOverlap(next, o)) continue;
          if (h.seat && o.seat && String(h.seat) === String(o.seat)) clashes.add(`seat ${h.seatNumber || ''}`.trim());
          if (String(h.student) === String(o.student)) clashes.add('a student who also has an overlapping shift');
        }
      }
      if (clashes.size) {
        throw ApiError.conflict(`The new timing overlaps other shifts' bookings (${[...clashes].slice(0, 5).join(', ')}). Move those students first or choose another timing.`, { code: 'TIMING_CONFLICT' });
      }
    }
    Object.assign(shift, next);
    if (b.description !== undefined) shift.description = b.description || '';
    if (b.price !== undefined) shift.price = b.price;
    if (b.status !== undefined) shift.status = b.status;
    if (b.sortOrder !== undefined) shift.sortOrder = b.sortOrder;
    if (seats !== undefined) shift.seats = seats;
    try {
      await shift.save();
    } catch (err) {
      throw duplicateName(err) || err;
    }
    if (timingChanged) {
      await SeatReservation.updateMany({ shift: shift._id, status: 'active', endDate: { $gte: now } }, { $set: { startTime: shift.startTime, endTime: shift.endTime } });
    }
  });

  // Current memberships show the shift's new name and timing.
  const filter = shiftMembershipFilter(req.libraryId, shift._id);
  const affected = await StudentMembership.find(filter).distinct('student');
  if (affected.length) {
    await StudentMembership.updateMany(
      filter,
      { $set: { 'shifts.$[e].name': shift.name, 'shifts.$[e].startTime': shift.startTime, 'shifts.$[e].endTime': shift.endTime } },
      { arrayFilters: [{ 'e.shift': shift._id }] },
    );
    for (const studentId of affected) await syncStudentMembership(studentId);
    if (timingChanged) {
      await notify({
        library: req.library,
        recipients: affected,
        type: 'schedule_change',
        title: 'Shift timing changed',
        message: `The ${shift.name} shift now runs ${shiftTimeText(shift)}.`,
        link: '/student/membership',
      });
    }
  }
  await audit(req, 'shift.update', { entityType: 'Shift', entityId: shift._id, details: req.body });
  await refreshPlanSummary(req.libraryId);
  return sendSuccess(res, shiftView(shift), 'Shift saved');
}

export async function setShiftStatus(req, res) {
  const shift = await findShift(req.libraryId, req.params.id);
  shift.status = req.body.status;
  await shift.save();
  await audit(req, `shift.${shift.status === 'active' ? 'activate' : 'deactivate'}`, { entityType: 'Shift', entityId: shift._id });
  await refreshPlanSummary(req.libraryId);
  return sendSuccess(
    res,
    shiftView(shift),
    shift.status === 'active' ? `${shift.name} shift activated` : `${shift.name} shift deactivated. Current members keep it; new students cannot choose it.`,
  );
}

export async function deleteShift(req, res) {
  const shift = await findShift(req.libraryId, req.params.id);
  if (await shiftInUse(req.libraryId, shift._id)) {
    throw ApiError.conflict('Students still have active, upcoming or pending memberships in this shift. Move them to another shift or deactivate it instead.', { code: 'SHIFT_IN_USE' });
  }
  if (await ShiftChangeRequest.exists({ library: req.libraryId, toShift: shift._id, status: 'pending' })) {
    throw ApiError.conflict('There are pending shift change requests for this shift. Approve or reject them first.', { code: 'SHIFT_HAS_REQUESTS' });
  }
  await Shift.deleteOne({ _id: shift._id });
  await SeatReservation.updateMany({ shift: shift._id, status: 'active' }, { $set: { status: 'released', releasedAt: new Date(), releaseReason: 'Shift deleted' } });
  await audit(req, 'shift.delete', { entityType: 'Shift', entityId: shift._id, details: { name: shift.name } });
  await refreshPlanSummary(req.libraryId);
  return sendSuccess(res, null, `${shift.name} shift deleted`);
}

/** Students enrolled in a shift (current memberships), with their seat and membership dates. */
export async function shiftStudents(req, res) {
  const shift = await findShift(req.libraryId, req.params.id);
  const now = new Date();
  const filter = shiftMembershipFilter(req.libraryId, shift._id, now);
  if (req.query.status && HOLDING_STATUSES.includes(req.query.status)) filter.status = req.query.status;
  const rows = await StudentMembership.find(filter)
    .sort({ startDate: 1 })
    .populate('student', 'name memberNo mobile avatar email enrollment')
    .populate('payment', 'status method amount utr verification.status')
    .lean();
  return sendSuccess(res, {
    shift: { ...shiftView(shift) },
    students: rows
      .filter((m) => m.student)
      .map((m) => {
        const entry = m.shifts.find((s) => String(s.shift) === String(shift._id));
        return {
          membershipId: m._id,
          student: { ...m.student, membershipId: membershipCode(req.library, m.student) },
          planName: m.planSnapshot?.name,
          status: effectiveStatus(m, now),
          startDate: m.startDate,
          endDate: m.endDate,
          amount: m.amount,
          seatNumber: entry?.seatNumber || null,
          seat: entry?.seat || null,
          shifts: m.shifts.map((s) => ({ shift: s.shift, name: s.name, seat: s.seat, seatNumber: s.seatNumber })),
          payment: m.payment,
        };
      }),
  });
}

/** Seat map of a shift for a period (librarian view shows who booked each seat). */
export async function shiftSeats(req, res) {
  const shift = await findShift(req.libraryId, req.params.id);
  let window = queryWindow(req.library, req.query);
  let excludeMembership;
  if (req.query.membershipId) {
    const m = await StudentMembership.findOne({ _id: req.query.membershipId, library: req.libraryId }).lean();
    if (m) {
      excludeMembership = m._id;
      const today = startOfDay(dateKey(new Date(), req.library.timezone), req.library.timezone);
      window = { startDate: m.startDate > today ? m.startDate : today, endDate: m.endDate };
    }
  }
  const seats = await shiftSeatMap(req.library, shift, { ...window, excludeMembership, includeHolder: true });
  const holderIds = seats.filter((s) => s.bookedBy).map((s) => s.bookedBy);
  const holders = new Map((await User.find({ _id: { $in: holderIds } }).select('name memberNo').lean()).map((u) => [String(u._id), u]));
  return sendSuccess(res, {
    shift: shiftView(shift),
    from: window.startDate,
    to: window.endDate,
    seats: seats.map((s) => ({ ...s, bookedByName: s.bookedBy ? holders.get(String(s.bookedBy))?.name : undefined })),
  });
}

/** Price of shifts for a plan, for librarian assign / change dialogs. */
export async function quoteShifts(req, res) {
  const plan = req.query.planId ? await MembershipPlan.findOne({ _id: req.query.planId, library: req.libraryId }).lean() : null;
  const ids = String(req.query.shiftIds || '')
    .split(',')
    .filter((x) => /^[a-f\d]{24}$/i.test(x));
  const shifts = await Shift.find({ _id: { $in: ids }, library: req.libraryId }).lean();
  const { total, parts, discountPercent } = priceForShifts(shifts, plan?.durationDays || 30, planDiscount(plan));
  return sendSuccess(res, { total, parts, discountPercent, durationDays: plan?.durationDays || 30 });
}

// ---------------------------------------------------------------- analytics

export async function shiftStats(req, res) {
  const lib = req.library;
  const tz = lib.timezone;
  const now = new Date();
  const today = dateKey(now, tz);
  const { from, to } = resolveRange({ from: req.query.from || monthStartKey(today), to: req.query.to || today }, tz, { maxDays: 400 });
  const rangeStart = startOfDay(from, tz);
  const rangeEnd = endOfDay(to, tz);
  const shiftFilter = { library: lib._id };
  if (req.query.shift) shiftFilter._id = req.query.shift;
  const shifts = await Shift.find(shiftFilter).sort(SHIFT_SORT).lean();
  const ids = shifts.map((s) => s._id);
  const statusFilter = req.query.status || 'all';

  const [availability, memberships, todayRows, pendingRequests, payments] = await Promise.all([
    shiftAvailability(lib, shifts, todayWindow(lib, now)),
    StudentMembership.find({ library: lib._id, 'shifts.shift': { $in: ids }, status: { $ne: 'cancelled' }, endDate: { $gte: rangeStart }, startDate: { $lte: rangeEnd } })
      .select('student shifts status startDate endDate amount')
      .lean(),
    Attendance.aggregate([
      { $match: { library: lib._id, date: today, shift: { $in: ids } } },
      { $group: { _id: '$shift', present: { $sum: 1 }, inside: { $sum: { $cond: [{ $eq: ['$status', 'in'] }, 1, 0] } } } },
    ]),
    ShiftChangeRequest.countDocuments({ library: lib._id, status: 'pending', ...(req.query.shift ? { toShift: req.query.shift } : {}) }),
    Payment.find({ library: lib._id, status: { $in: REVENUE_STATUSES }, paidAt: { $gte: rangeStart, $lte: rangeEnd }, membership: { $type: 'objectId' } })
      .select('amount refundedAmount membership')
      .lean(),
  ]);

  // Revenue: each payment is split between the shifts of its membership by their share of the price.
  const payMemberships = new Map(
    (await StudentMembership.find({ _id: { $in: payments.map((p) => p.membership) }, 'shifts.0': { $exists: true } }).select('shifts amount').lean()).map((m) => [String(m._id), m]),
  );
  const revenue = new Map();
  for (const p of payments) {
    const m = payMemberships.get(String(p.membership));
    if (!m) continue;
    const net = Math.max(0, (p.amount || 0) - (p.refundedAmount || 0));
    const weights = m.shifts.map((s) => s.amount || 0);
    const sum = weights.reduce((a, b) => a + b, 0);
    m.shifts.forEach((s, i) => {
      const share = sum > 0 ? (net * weights[i]) / sum : net / m.shifts.length;
      revenue.set(String(s.shift), (revenue.get(String(s.shift)) || 0) + share);
    });
  }

  const todayOf = new Map(todayRows.map((r) => [String(r._id), r]));
  const perShift = availability.map((s) => {
    const rows = memberships.filter((m) => m.shifts.some((x) => String(x.shift) === String(s._id))).map((m) => ({ ...m, effective: effectiveStatus(m, now) }));
    const count = (st) => rows.filter((m) => m.effective === st).length;
    const enrolledStudents = new Set(rows.filter((m) => ['active', 'upcoming', 'suspended'].includes(m.effective)).map((m) => String(m.student)));
    const filtered = statusFilter === 'all' ? rows : rows.filter((m) => m.effective === statusFilter);
    return {
      ...s,
      enrolledStudents: enrolledStudents.size,
      memberships: { active: count('active'), upcoming: count('upcoming'), pending: count('pending'), suspended: count('suspended'), expired: count('expired') },
      matching: new Set(filtered.map((m) => String(m.student))).size,
      occupiedSeats: s.seatsBooked,
      todayPresent: todayOf.get(String(s._id))?.present || 0,
      todayInside: todayOf.get(String(s._id))?.inside || 0,
      revenue: round2(revenue.get(String(s._id))),
      utilization: s.capacity ? Math.round((s.enrolled / s.capacity) * 100) : 0,
    };
  });
  const allStudents = new Set(memberships.filter((m) => ['active', 'upcoming', 'suspended'].includes(effectiveStatus(m, now))).map((m) => String(m.student)));
  return sendSuccess(res, {
    from,
    to,
    status: statusFilter,
    totals: {
      shifts: shifts.length,
      activeShifts: shifts.filter((s) => s.status === 'active').length,
      enrolledStudents: allStudents.size,
      activeMemberships: memberships.filter((m) => effectiveStatus(m, now) === 'active').length,
      capacity: perShift.reduce((sum, s) => sum + s.capacity, 0),
      occupiedSeats: perShift.reduce((sum, s) => sum + s.seatsBooked, 0),
      availableSeats: perShift.reduce((sum, s) => sum + s.seatsAvailable, 0),
      todayAttendance: perShift.reduce((sum, s) => sum + s.todayPresent, 0),
      pendingRequests,
      revenue: round2(perShift.reduce((sum, s) => sum + s.revenue, 0)),
    },
    shifts: perShift,
  });
}

// ---------------------------------------------------------------- shift change requests (librarian)

const REQUEST_POPULATE = [
  { path: 'student', select: 'name memberNo mobile avatar' },
  { path: 'membership', select: 'shifts status startDate endDate planSnapshot.name' },
  { path: 'reviewedBy', select: 'name' },
];

export async function listShiftRequests(req, res) {
  const filter = { library: req.libraryId };
  const status = req.query.status || 'pending';
  if (status !== 'all') filter.status = status;
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 25 });
  const [items, total] = await Promise.all([
    ShiftChangeRequest.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate(REQUEST_POPULATE).lean(),
    ShiftChangeRequest.countDocuments(filter),
  ]);
  // Live availability of the requested shift for the rest of each membership.
  const shiftIds = [...new Set(items.map((r) => String(r.toShift)))];
  const shifts = new Map((await Shift.find({ _id: { $in: shiftIds } }).lean()).map((s) => [String(s._id), s]));
  const enriched = await Promise.all(
    items.map(async (r) => {
      const shift = shifts.get(String(r.toShift));
      if (r.status !== 'pending' || !shift || !r.membership) return { ...r, toShiftTime: shift ? shiftTimeText(shift) : undefined };
      const today = startOfDay(dateKey(new Date(), req.library.timezone), req.library.timezone);
      const window = { startDate: r.membership.startDate > today ? r.membership.startDate : today, endDate: r.membership.endDate, excludeMembership: r.membership._id };
      const [avail] = await shiftAvailability(req.library, [shift], window);
      return { ...r, toShiftTime: shiftTimeText(shift), availability: { capacityLeft: avail.capacityLeft, seatsAvailable: avail.seatsAvailable, isAvailable: avail.isAvailable } };
    }),
  );
  return sendPaginated(res, enriched, { page, limit, total });
}

export async function approveShiftRequest(req, res) {
  // Claim the request first so a double click / two librarians can never apply it twice.
  const request = await ShiftChangeRequest.findOneAndUpdate(
    { _id: req.params.id, library: req.libraryId, status: 'pending' },
    { $set: { status: 'approved', reviewedBy: req.user._id, reviewedAt: new Date(), reviewNote: req.body.note } },
    { returnDocument: 'after' },
  );
  if (!request) throw ApiError.conflict('This request was already handled or does not exist', { code: 'REQUEST_HANDLED' });
  try {
    const membership = await StudentMembership.findOne({ _id: request.membership, library: req.libraryId });
    if (!membership) throw ApiError.notFound('The membership of this request no longer exists');
    const keep = carryOverSelections(membership, { strictSeats: true }).filter((c) => !request.fromShift || c.shiftId !== String(request.fromShift));
    const seatId = req.body.seatId || request.preferredSeat;
    const choice = [...keep, { shiftId: String(request.toShift), ...(seatId ? { seatId: String(seatId) } : {}) }];
    const result = await changeMembershipShifts({ library: req.library, membership, shiftChoice: choice, actor: req.user, reason: `Shift change request: ${request.reason}`, notifyStudent: false });
    const entry = result.membership.shifts.find((s) => String(s.shift) === String(request.toShift));
    request.assignedSeatNumber = entry?.seatNumber;
    await request.save();
    await notify({
      library: req.library,
      recipients: [request.student],
      type: 'shift_change',
      title: 'Shift change approved',
      message: `You moved to the ${shiftLabel(entry || { name: request.toShiftName })}${entry?.seatNumber ? `, seat ${entry.seatNumber}` : ''}.`,
      link: '/student/membership',
    });
    await audit(req, 'shift_request.approve', { entityType: 'ShiftChangeRequest', entityId: request._id, details: { to: request.toShiftName, seat: entry?.seatNumber } });
    return sendSuccess(res, { request, membership: result.membership, warnings: result.warnings }, `Approved: moved to the ${request.toShiftName} shift${entry?.seatNumber ? `, seat ${entry.seatNumber}` : ''}`);
  } catch (err) {
    await ShiftChangeRequest.updateOne({ _id: request._id, status: 'approved' }, { $set: { status: 'pending' }, $unset: { reviewedBy: 1, reviewedAt: 1, reviewNote: 1 } });
    throw err;
  }
}

export async function rejectShiftRequest(req, res) {
  const request = await ShiftChangeRequest.findOneAndUpdate(
    { _id: req.params.id, library: req.libraryId, status: 'pending' },
    { $set: { status: 'rejected', reviewedBy: req.user._id, reviewedAt: new Date(), reviewNote: req.body.reason } },
    { returnDocument: 'after' },
  );
  if (!request) throw ApiError.conflict('This request was already handled or does not exist', { code: 'REQUEST_HANDLED' });
  await recordMembershipEvent({ library: req.library, student: request.student, membership: request.membership, type: 'shift_change_rejected', actor: req.user, reason: req.body.reason, details: { to: request.toShiftName } });
  await notify({
    library: req.library,
    recipients: [request.student],
    type: 'shift_change',
    title: 'Shift change declined',
    message: `Your request to move to the ${request.toShiftName} shift was declined: ${req.body.reason}`,
    link: '/student/membership',
  });
  await audit(req, 'shift_request.reject', { entityType: 'ShiftChangeRequest', entityId: request._id, details: { reason: req.body.reason } });
  return sendSuccess(res, request, 'Request declined');
}

// ---------------------------------------------------------------- student self-service

/** Period a student's next membership would cover (used to show availability before applying). */
async function studentWindow(req, planId) {
  const plan = planId ? await MembershipPlan.findOne({ _id: planId, ...purchasablePlanFilter(req.library._id) }).lean() : null;
  const tz = req.library.timezone;
  const startKey = await nextStartKey(req.user._id, tz);
  return { plan, ...membershipWindow(startKey, plan?.durationDays || 30, tz) };
}

/** Active shifts with timing, price for the chosen plan and live availability. */
export async function myShiftOptions(req, res) {
  const { plan, startDate, endDate } = await studentWindow(req, req.query.planId);
  const shifts = await Shift.find({ library: req.library._id, status: 'active' }).sort(SHIFT_SORT).lean();
  const availability = await shiftAvailability(req.library, shifts, { startDate, endDate });
  const durationDays = plan?.durationDays || 30;
  return sendSuccess(res, {
    enabled: shifts.length > 0,
    allowMultipleShifts: Boolean(req.library.settings?.allowMultipleShifts),
    durationDays,
    startDate,
    endDate,
    discountPercent: planDiscount(plan),
    shifts: availability.map(({ seats, ...s }) => ({ ...s, planPrice: priceForShifts([s], durationDays, planDiscount(plan)).total, fullPrice: priceForShifts([s], durationDays).total })),
  });
}

export async function myShiftSeats(req, res) {
  const shift = await Shift.findOne({ _id: req.params.id, library: req.library._id, status: 'active' }).lean();
  if (!shift) throw ApiError.notFound('This shift is not available');
  let window;
  let excludeMembership;
  if (req.query.purpose === 'change') {
    const membership = await currentShiftMembership(req.user._id);
    if (!membership) throw ApiError.badRequest('You have no current membership');
    const today = startOfDay(dateKey(new Date(), req.library.timezone), req.library.timezone);
    window = { startDate: membership.startDate > today ? membership.startDate : today, endDate: membership.endDate };
    excludeMembership = membership._id;
  } else {
    const { startDate, endDate } = await studentWindow(req, req.query.planId);
    window = { startDate, endDate };
  }
  const seats = await shiftSeatMap(req.library, shift, { ...window, excludeMembership });
  return sendSuccess(res, { shift: shiftView(shift), seats: seats.map((s) => ({ _id: s._id, number: s.number, floor: s.floor, room: s.room, available: s.state === 'available', state: s.state })) });
}

export async function myShiftRequests(req, res) {
  const items = await ShiftChangeRequest.find({ student: req.user._id }).sort({ createdAt: -1 }).limit(20).select('-reviewedBy').lean();
  return sendSuccess(res, items);
}

export async function createShiftRequest(req, res) {
  const student = req.user;
  if (student.enrollment?.status === 'removed') throw ApiError.forbidden('You have been removed from this library', { code: 'STUDENT_REMOVED' });
  const membership = await currentShiftMembership(student._id);
  if (!membership) throw ApiError.badRequest('You need an active membership to request a shift change', { code: 'NO_ACTIVE_MEMBERSHIP' });
  const toShift = await Shift.findOne({ _id: req.body.toShiftId, library: req.library._id }).lean();
  if (!toShift || toShift.status !== 'active') throw ApiError.badRequest('This shift is not available', { code: 'SHIFT_INACTIVE' });
  const held = membership.shifts || [];
  if (held.some((s) => String(s.shift) === String(toShift._id))) throw ApiError.badRequest(`You are already in the ${toShift.name} shift`, { code: 'SAME_SHIFT' });
  let from = null;
  if (held.length === 1) from = held[0];
  else if (held.length > 1) {
    from = held.find((s) => String(s.shift) === String(req.body.fromShiftId));
    if (!from) throw ApiError.badRequest('Choose which of your shifts you want to change');
  }
  const remaining = held.filter((s) => s !== from);
  const clash = remaining.find((s) => timesOverlap(s, toShift));
  if (clash) throw ApiError.badRequest(`The ${toShift.name} shift overlaps your ${clash.name} shift`, { code: 'SHIFTS_OVERLAP' });
  if (req.body.seatId) {
    const today = startOfDay(dateKey(new Date(), req.library.timezone), req.library.timezone);
    const seats = await shiftSeatMap(req.library, toShift, { startDate: membership.startDate > today ? membership.startDate : today, endDate: membership.endDate, excludeMembership: membership._id });
    const seat = seats.find((s) => String(s._id) === String(req.body.seatId));
    if (!seat) throw ApiError.badRequest('That seat cannot be used in this shift');
    if (seat.state !== 'available') throw ApiError.conflict(`Seat ${seat.number} is not free in the ${toShift.name} shift`, { code: 'SEAT_UNAVAILABLE' });
  }
  let request;
  try {
    request = await ShiftChangeRequest.create({
      library: req.library._id,
      student: student._id,
      membership: membership._id,
      fromShift: from?.shift,
      fromShiftName: from?.name || 'Whole day',
      toShift: toShift._id,
      toShiftName: toShift.name,
      preferredSeat: req.body.seatId || undefined,
      reason: req.body.reason,
    });
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict('You already have a pending shift change request', { code: 'REQUEST_PENDING' });
    throw err;
  }
  await recordMembershipEvent({ library: req.library, student, membership, type: 'shift_change_requested', actor: student, reason: req.body.reason, details: { from: request.fromShiftName, to: toShift.name } });
  await notifyLibrarians(req.library._id, {
    type: 'shift_change',
    title: 'Shift change request',
    message: `${student.name} asked to move from ${request.fromShiftName} to the ${shiftLabel(toShift)}: ${req.body.reason}`,
    link: '/librarian/shifts?tab=requests',
    email: false,
  });
  return sendSuccess(res, request, 'Shift change request sent to the librarian', 201);
}

export async function cancelMyShiftRequest(req, res) {
  const request = await ShiftChangeRequest.findOneAndUpdate(
    { _id: req.params.id, student: req.user._id, status: 'pending' },
    { $set: { status: 'cancelled', reviewedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!request) throw ApiError.notFound('Pending request not found');
  return sendSuccess(res, request, 'Request cancelled');
}
