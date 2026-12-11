import { Library, Locker, Shift, StudentMembership, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { DAY_MS, addDaysKey, dateKey, endOfDay, formatDate } from '../utils/dates.js';
import { createPayment } from './payments.js';
import { notify, notifyLibrarians } from './notifications.js';
import { effectiveStatus } from './memberships.js';

export const LOCKER_DAYS = 30; // a paid locker covers 30 days (the price is per month)
const FREE_NAME = /full[\s_-]*(day|night)/i;
const money = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN')}`;

export function lockerSettings(library) {
  const ls = library.lockerSettings || {};
  return { total: ls.total || 0, price: ls.price || 0, freeShifts: Array.isArray(ls.freeShifts) ? ls.freeShifts.map(String) : null };
}

/** Shift ids that come with a free locker: the librarian's list, or shifts named Full Day / Full Night. */
export async function freeShiftIds(library) {
  const { freeShifts } = lockerSettings(library);
  if (freeShifts) return new Set(freeShifts);
  const shifts = await Shift.find({ library: library._id }).select('name').lean();
  return new Set(shifts.filter((s) => FREE_NAME.test(s.name)).map((s) => String(s._id)));
}

/** The student's membership that covers today (active, or suspended counts as not covering). */
export async function currentMembership(studentId, now = new Date()) {
  const list = await StudentMembership.find({ student: studentId, status: { $in: ['active', 'upcoming'] }, startDate: { $lte: now }, endDate: { $gte: now } })
    .sort({ endDate: -1 })
    .lean();
  return list.find((m) => effectiveStatus(m, now) === 'active') || null;
}

/**
 * Whether a membership comes with a free locker. Shift memberships: one of its shifts is a free
 * locker shift (Full Day / Full Night). Older whole-day plans without shifts are full-day access, so
 * they qualify too unless the plan has fixed hours.
 */
export async function membershipGetsFreeLocker(library, membership) {
  if (!membership) return false;
  if (membership.shifts?.length) {
    const free = await freeShiftIds(library);
    return membership.shifts.some((s) => free.has(String(s.shift)) || (lockerSettings(library).freeShifts === null && FREE_NAME.test(s.name || '')));
  }
  if (FREE_NAME.test(membership.planSnapshot?.name || '')) return true;
  return membership.planSnapshot?.accessRules?.fullDay !== false;
}

/**
 * Marks active lockers past their end date as expired, freeing their numbers. A free locker whose
 * student has renewed into another Full Day / Full Night membership moves on to the new end date.
 */
export async function expireLockers(libraryId, now = new Date(), library = null) {
  const due = await Locker.find({ library: libraryId, status: 'active', free: true, validUntil: { $lt: now } }).lean();
  if (due.length) {
    const lib = library || (await Library.findById(libraryId));
    for (const l of due) {
      const m = await currentMembership(l.student, now);
      if (m && (await membershipGetsFreeLocker(lib, m))) {
        await Locker.updateOne({ _id: l._id, status: 'active' }, { $set: { validUntil: m.endDate, membership: m._id } });
      }
    }
  }
  await Locker.updateMany(
    { library: libraryId, status: 'active', validUntil: { $lt: now } },
    { $set: { status: 'expired', endedAt: now, endReason: 'Locker period ended' } },
  );
}

export async function lockerOverview(library) {
  await expireLockers(library._id, new Date(), library);
  const { total, price, freeShifts } = lockerSettings(library);
  const active = await Locker.find({ library: library._id, status: 'active' }).sort({ lockerNumber: 1 }).populate('student', 'name phone email avatar').lean();
  const pending = await Locker.find({ library: library._id, status: 'pending' }).sort({ createdAt: 1 }).populate('student', 'name phone email avatar').lean();
  const used = new Set(active.map((l) => l.lockerNumber));
  const freeNumbers = [];
  for (let n = 1; n <= total; n += 1) if (!used.has(n)) freeNumbers.push(n);
  const shifts = await Shift.find({ library: library._id }).select('name startTime endTime status').sort({ sortOrder: 1, startTime: 1 }).lean();
  const free = await freeShiftIds(library);
  // Whether each requesting student would get the locker for free right now.
  const pendingRows = await Promise.all(
    pending.map(async (l) => ({ ...l, freeEligible: await membershipGetsFreeLocker(library, await currentMembership(l.student?._id || l.student)) })),
  );
  return {
    settings: { total, price, freeShifts: freeShifts ?? [...free], freeShiftsCustom: freeShifts !== null },
    shifts: shifts.map((s) => ({ ...s, freeLocker: free.has(String(s._id)) })),
    summary: { total, occupied: active.filter((l) => l.lockerNumber <= total).length, available: freeNumbers.length, pending: pending.length },
    freeNumbers,
    active,
    pending: pendingRows,
  };
}

export async function saveLockerSettings(library, { total, price, freeShifts }) {
  library.lockerSettings ??= {};
  if (total !== undefined) {
    const highest = await Locker.findOne({ library: library._id, status: 'active', $or: [{ validUntil: null }, { validUntil: { $gte: new Date() } }] }).sort({ lockerNumber: -1 }).lean();
    if (highest && highest.lockerNumber > total) {
      throw ApiError.conflict(`Locker ${highest.lockerNumber} is in use. Release it before reducing the number of lockers to ${total}.`, { code: 'LOCKER_IN_USE' });
    }
    library.lockerSettings.total = total;
  }
  if (price !== undefined) library.lockerSettings.price = price;
  if (freeShifts !== undefined) {
    const ids = [...new Set(freeShifts.map(String))];
    const found = await Shift.countDocuments({ library: library._id, _id: { $in: ids } });
    if (found !== ids.length) throw ApiError.badRequest('One of the selected shifts does not belong to your library');
    library.lockerSettings.freeShifts = ids;
  }
  library.markModified('lockerSettings');
  await library.save();
  return lockerSettings(library);
}

/** What the student sees: whether lockers exist, the price, if theirs would be free, and their locker/request. */
export async function myLocker(library, student) {
  await expireLockers(library._id, new Date(), library);
  const { total, price } = lockerSettings(library);
  const membership = await currentMembership(student._id);
  const free = await membershipGetsFreeLocker(library, membership);
  const locker = await Locker.findOne({ library: library._id, student: student._id, status: { $in: ['pending', 'active'] } }).lean();
  const last = locker ? null : await Locker.findOne({ library: library._id, student: student._id }).sort({ updatedAt: -1 }).lean();
  const available = total - (await Locker.countDocuments({ library: library._id, status: 'active', lockerNumber: { $lte: total } }));
  return {
    enabled: total > 0,
    total,
    available: Math.max(0, available),
    price,
    free,
    hasMembership: !!membership,
    locker,
    last,
  };
}

export async function requestLocker(library, student, { note } = {}) {
  const { total } = lockerSettings(library);
  if (!total) throw ApiError.badRequest('This library does not offer lockers yet');
  if (await Locker.exists({ library: library._id, student: student._id, status: { $in: ['pending', 'active'] } })) {
    throw ApiError.conflict('You already have a locker or a locker request', { code: 'LOCKER_EXISTS' });
  }
  let locker;
  try {
    locker = await Locker.create({ library: library._id, student: student._id, status: 'pending', note, requestedBy: 'student' });
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict('You already have a locker or a locker request', { code: 'LOCKER_EXISTS' });
    throw err;
  }
  await notifyLibrarians(library._id, {
    type: 'locker',
    title: 'Locker request',
    message: `${student.name} asked for a locker${note ? `: ${note}` : '.'}`,
    link: '/librarian/lockers',
    email: false,
  });
  return locker;
}

export async function cancelMyLockerRequest(library, student, id) {
  const locker = await Locker.findOneAndUpdate(
    { _id: id, library: library._id, student: student._id, status: 'pending' },
    { $set: { status: 'cancelled', endedAt: new Date(), endReason: 'Cancelled by student' } },
    { returnDocument: 'after' },
  );
  if (!locker) throw ApiError.notFound('No pending locker request found');
  return locker;
}

async function pickNumber(library, lockerNumber) {
  const { total } = lockerSettings(library);
  if (!total) throw ApiError.badRequest('Set the number of lockers in Locker settings first');
  if (lockerNumber !== undefined && lockerNumber !== null && lockerNumber !== '') {
    const n = Number(lockerNumber);
    if (!Number.isInteger(n) || n < 1 || n > total) throw ApiError.badRequest(`Locker number must be between 1 and ${total}`);
    if (await Locker.exists({ library: library._id, status: 'active', lockerNumber: n })) throw ApiError.conflict(`Locker ${n} is already in use`, { code: 'LOCKER_TAKEN' });
    return n;
  }
  const used = new Set(await Locker.find({ library: library._id, status: 'active' }).distinct('lockerNumber'));
  for (let n = 1; n <= total; n += 1) if (!used.has(n)) return n;
  throw ApiError.conflict('All lockers are in use', { code: 'LOCKERS_FULL' });
}

/**
 * Gives a locker to a student (approving their request, or directly by the librarian). Free with a
 * Full Day / Full Night membership (valid till that membership ends); otherwise charges the monthly
 * locker price and is valid for 30 days.
 */
export async function allocateLocker(library, { locker, student, lockerNumber, actor, payment = {}, free: forceFree }) {
  await expireLockers(library._id, new Date(), library);
  const now = new Date();
  const tz = library.timezone;
  const number = await pickNumber(library, lockerNumber);
  const membership = await currentMembership(student._id, now);
  const free = forceFree === true || (await membershipGetsFreeLocker(library, membership));
  const { price } = lockerSettings(library);
  const amount = free ? 0 : price;
  const validUntil = free && membership ? membership.endDate : endOfDay(addDaysKey(dateKey(now, tz), LOCKER_DAYS - 1), tz);

  const set = { status: 'active', lockerNumber: number, free, amount, membership: membership?._id, validUntil, reviewedBy: actor?._id, reviewedAt: now };
  let saved;
  try {
    if (locker) {
      saved = await Locker.findOneAndUpdate({ _id: locker._id, status: 'pending' }, { $set: set }, { returnDocument: 'after' });
      if (!saved) throw ApiError.conflict('This request was already handled. Refresh the list.');
    } else {
      if (await Locker.exists({ library: library._id, student: student._id, status: { $in: ['pending', 'active'] } })) {
        throw ApiError.conflict('This student already has a locker or a locker request', { code: 'LOCKER_EXISTS' });
      }
      saved = await Locker.create({ library: library._id, student: student._id, requestedBy: 'librarian', ...set });
    }
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict(`Locker ${number} was just given to someone else. Try again.`, { code: 'LOCKER_TAKEN' });
    throw err;
  }

  if (amount > 0) {
    const pay = await createPayment({
      library,
      student,
      amount,
      method: payment.method || 'cash',
      status: payment.status === 'pending' ? 'pending' : 'paid',
      purpose: 'locker',
      description: `Locker ${number} (${LOCKER_DAYS} days)`,
      reference: payment.reference,
      dueDate: payment.status === 'pending' ? new Date(now.getTime() + 3 * DAY_MS) : undefined,
      actor,
    });
    saved.payment = pay._id;
    await saved.save();
  }
  await notify({
    library,
    recipients: [student._id],
    type: 'locker',
    title: 'Locker assigned',
    message: `You have locker ${number} till ${formatDate(validUntil, tz)}.${free ? ' It is free with your membership.' : ` Charge: ${money(amount)}.`}`,
    link: '/student/locker',
  });
  return saved;
}

export async function rejectLocker(library, { id, reason, actor }) {
  const locker = await Locker.findOneAndUpdate(
    { _id: id, library: library._id, status: 'pending' },
    { $set: { status: 'rejected', rejectReason: reason, reviewedBy: actor?._id, reviewedAt: new Date(), endedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!locker) throw ApiError.notFound('No pending locker request found');
  await notify({
    library,
    recipients: [locker.student],
    type: 'locker',
    title: 'Locker request declined',
    message: `Your locker request was declined${reason ? `: ${reason}` : '.'}`,
    link: '/student/locker',
  });
  return locker;
}

export async function releaseLocker(library, { id, reason, actor }) {
  const locker = await Locker.findOneAndUpdate(
    { _id: id, library: library._id, status: 'active' },
    { $set: { status: 'released', endedAt: new Date(), endReason: reason || 'Released by librarian', reviewedBy: actor?._id } },
    { returnDocument: 'after' },
  );
  if (!locker) throw ApiError.notFound('No active locker found');
  await notify({
    library,
    recipients: [locker.student],
    type: 'locker',
    title: 'Locker released',
    message: `Locker ${locker.lockerNumber} is no longer assigned to you${reason ? `: ${reason}` : '.'}`,
    link: '/student/locker',
  });
  return locker;
}

export async function findStudentForLocker(library, studentId) {
  const student = await User.findOne({ _id: studentId, library: library._id, role: 'student' });
  if (!student) throw ApiError.notFound('Student not found in your library');
  return student;
}
