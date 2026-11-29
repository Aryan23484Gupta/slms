import { StudentMembership, User, Payment } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { DAY_MS, addDaysKey, dateKey, endOfDay, formatDate, startOfDay } from '../utils/dates.js';
import { createPayment, markPaymentPaid } from './payments.js';
import { releaseReservationIfUnused, reserveSeatForMembership } from './seats.js';
import { notify, notifyLibrarians } from './notifications.js';

const money = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN')}`;

/** Status a membership should have right now (pending/cancelled are terminal until changed explicitly). */
export function effectiveStatus(m, now = new Date()) {
  if (m.status === 'pending' || m.status === 'cancelled') return m.status;
  if (new Date(m.startDate) > now) return 'upcoming';
  if (new Date(m.endDate) < now) return 'expired';
  return 'active';
}

/** A plan of N days starting on `startKey` covers N whole calendar days in the library's timezone. */
export function membershipWindow(startKey, durationDays, tz) {
  return { startDate: startOfDay(startKey, tz), endDate: endOfDay(addDaysKey(startKey, durationDays - 1), tz) };
}

export const planSnapshot = (plan) => ({
  name: plan.name,
  durationDays: plan.durationDays,
  price: plan.price,
  seatType: plan.seatType,
  accessRules: {
    fullDay: plan.accessRules?.fullDay !== false,
    startTime: plan.accessRules?.startTime,
    endTime: plan.accessRules?.endTime,
  },
});

/** First day of the next membership: the day after the current active/upcoming chain ends, or today. */
export async function nextStartKey(studentId, tz, now = new Date()) {
  const today = dateKey(now, tz);
  const latest = await StudentMembership.findOne({ student: studentId, status: { $in: ['active', 'upcoming'] }, endDate: { $gte: now } })
    .sort({ endDate: -1 })
    .lean();
  if (!latest) return today;
  const dayAfter = dateKey(new Date(latest.endDate.getTime() + 1), tz);
  return dayAfter > today ? dayAfter : today;
}

/** Membership that currently grants entry (optionally allowing a grace period after expiry). */
export function findEntryMembership(studentId, { graceDays = 0, at = new Date() } = {}) {
  return StudentMembership.findOne({
    student: studentId,
    status: { $in: ['active', 'upcoming', 'expired'] },
    startDate: { $lte: at },
    endDate: { $gte: new Date(at.getTime() - graceDays * DAY_MS) },
  }).sort({ endDate: -1 });
}

/** Recomputes the denormalised membership summary stored on the student document. */
export async function syncStudentMembership(studentId, now = new Date()) {
  const list = await StudentMembership.find({ student: studentId }).sort({ endDate: -1 }).limit(30).lean();
  const rows = list.map((m) => ({ ...m, effective: effectiveStatus(m, now) }));
  const active = rows.filter((m) => m.effective === 'active').sort((a, b) => b.endDate - a.endDate)[0];
  const upcoming = rows.filter((m) => m.effective === 'upcoming').sort((a, b) => a.startDate - b.startDate);
  const pending = rows.filter((m) => m.effective === 'pending').sort((a, b) => b.createdAt - a.createdAt)[0];
  const ended = rows
    .filter((m) => m.effective === 'expired' || m.effective === 'cancelled')
    .sort((a, b) => (b.cancelledAt || b.endDate) - (a.cancelledAt || a.endDate))[0];

  const current = active || upcoming[0] || pending || ended;
  let summary = { status: 'none' };
  if (current) {
    const coverageEnd = active ? [active, ...upcoming].reduce((max, m) => (m.endDate > max ? m.endDate : max), active.endDate) : current.endDate;
    summary = {
      membership: current._id,
      plan: current.plan,
      planName: current.planSnapshot?.name,
      status: current.effective,
      seatType: current.planSnapshot?.seatType,
      startDate: current.startDate,
      endDate: coverageEnd,
    };
  }
  await User.updateOne({ _id: studentId }, { $set: { membership: summary } });
  return summary;
}

async function attachFixedSeat({ library, student, membership, seatId }) {
  if (membership.planSnapshot?.seatType !== 'fixed' || !['active', 'upcoming'].includes(membership.status)) return { seat: null };
  // Upcoming renewals only extend a seat the student already holds; new reservations start when the plan does.
  const seat = await reserveSeatForMembership({ library, student, membership, seatId, extendOnly: membership.status === 'upcoming' });
  if (seat) {
    membership.seat = seat._id;
    await membership.save();
    return { seat };
  }
  if (membership.status === 'upcoming') return { seat: null };
  return { seat: null, warning: 'No seat was free to reserve for this fixed-seat plan. Assign a seat from Seat Management.' };
}

async function announceActivation({ library, student, membership, payment }) {
  const tz = library.timezone;
  const isRenewal = membership.type === 'renewal';
  const upcoming = membership.status === 'upcoming';
  await notify({
    library,
    recipients: [student._id],
    type: isRenewal ? 'membership_renewal' : 'membership_activated',
    title: isRenewal ? 'Membership renewed' : 'Membership activated',
    message: `Your ${membership.planSnapshot.name} plan ${upcoming ? 'will start on' : 'is active from'} ${formatDate(membership.startDate, tz)} and is valid till ${formatDate(membership.endDate, tz)}.`,
    link: '/student/membership',
  });
  if (payment?.status === 'paid' && payment.amount > 0) {
    await notify({
      library,
      recipients: [student._id],
      type: 'payment_confirmation',
      title: 'Payment received',
      message: `We received ${money(payment.amount)} via ${payment.method.toUpperCase()} (receipt ${payment.receiptNo}).`,
      link: '/student/payments',
    });
  }
}

/** Creates a membership plus its payment record (librarian flows: assign, renew, change plan). */
export async function createMembership({
  library,
  student,
  plan,
  type = 'new',
  startKey,
  amount,
  payment = {},
  actor,
  notes,
  seatId,
  previousMembership,
}) {
  const now = new Date();
  const tz = library.timezone;
  const key = startKey || (await nextStartKey(student._id, tz, now));
  const { startDate, endDate } = membershipWindow(key, plan.durationDays, tz);
  const price = amount ?? plan.price;

  const membership = new StudentMembership({
    library: library._id,
    student: student._id,
    plan: plan._id,
    planSnapshot: planSnapshot(plan),
    startDate,
    endDate,
    type,
    amount: price,
    requestedBy: 'librarian',
    createdBy: actor?._id,
    notes,
    previousMembership,
    activatedAt: now,
  });
  membership.status = effectiveStatus({ status: 'active', startDate, endDate }, now);

  const pay = await createPayment({
    library,
    student,
    membership,
    plan,
    amount: price,
    method: payment.method || 'cash',
    status: payment.status === 'pending' ? 'pending' : 'paid',
    purpose: type === 'new' ? 'membership' : type,
    reference: payment.reference,
    dueDate: payment.status === 'pending' ? payment.dueDate || new Date(now.getTime() + 3 * DAY_MS) : undefined,
    actor,
    notes: payment.notes,
  });
  membership.payment = pay._id;
  await membership.save();

  const { seat, warning } = await attachFixedSeat({ library, student, membership, seatId });
  await syncStudentMembership(student._id, now);
  await announceActivation({ library, student, membership, payment: pay });
  return { membership, payment: pay, seat, warning };
}

export async function assignMembership(args) {
  const now = new Date();
  const existing = await StudentMembership.exists({ student: args.student._id, status: { $in: ['active', 'upcoming'] }, endDate: { $gte: now } });
  if (existing) throw ApiError.conflict('This student already has an active membership. Use Renew or Change plan instead.', { code: 'HAS_ACTIVE' });
  const today = dateKey(now, args.library.timezone);
  const startKey = args.startKey && args.startKey >= today ? args.startKey : today;
  return createMembership({ ...args, type: 'new', startKey });
}

export async function renewMembership(args) {
  const hasHistory = await StudentMembership.exists({ student: args.student._id, status: { $ne: 'pending' } });
  return createMembership({ ...args, type: hasHistory ? 'renewal' : 'new', startKey: undefined });
}

export async function changeMembershipPlan({ library, student, plan, ...rest }) {
  const now = new Date();
  const current = await StudentMembership.find({ student: student._id, status: { $in: ['active', 'upcoming'] }, endDate: { $gte: now } }).sort({ startDate: 1 });
  const active = current.find((m) => effectiveStatus(m, now) === 'active') || current[0];
  if (!active) throw ApiError.badRequest('No active membership to change. Assign a new membership instead.');
  if (String(active.plan) === String(plan._id) && current.length === 1) throw ApiError.badRequest('The student is already on this plan. Use Renew to extend it.');

  const type = plan.price >= (active.planSnapshot?.price || 0) ? 'upgrade' : 'downgrade';
  await StudentMembership.updateMany(
    { _id: { $in: current.map((m) => m._id) } },
    { $set: { status: 'cancelled', cancelledAt: now, cancelReason: `Changed to ${plan.name}` } },
  );
  const result = await createMembership({ library, student, plan, ...rest, type, startKey: dateKey(now, library.timezone), previousMembership: active._id });
  if (plan.seatType !== 'fixed') await releaseReservationIfUnused({ libraryId: library._id, studentId: student._id });
  return result;
}

export async function cancelMembership(membership, { library, reason }) {
  const status = effectiveStatus(membership);
  if (!['active', 'upcoming', 'pending'].includes(status)) throw ApiError.badRequest('Only active, upcoming or pending memberships can be cancelled');
  const now = new Date();
  const updated = await StudentMembership.findOneAndUpdate(
    { _id: membership._id, status: membership.status },
    { $set: { status: 'cancelled', cancelledAt: now, cancelReason: reason || 'Cancelled by librarian' } },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This membership was changed by someone else. Please refresh.');
  if (membership.payment) await Payment.updateOne({ _id: membership.payment, status: 'pending' }, { $set: { status: 'cancelled' } });
  await releaseReservationIfUnused({ libraryId: library._id, studentId: membership.student });
  await syncStudentMembership(membership.student, now);
  return updated;
}

/** Student self-service request; becomes active once the librarian confirms payment (or the gateway does). */
export async function createMembershipRequest({ library, student, plan, method, gateway }) {
  const pending = await StudentMembership.findOne({ student: student._id, status: 'pending' });
  if (pending) throw ApiError.conflict('You already have a pending membership request. Cancel it before creating another.', { code: 'REQUEST_PENDING' });

  const now = new Date();
  const tz = library.timezone;
  const { startDate, endDate } = membershipWindow(await nextStartKey(student._id, tz, now), plan.durationDays, tz);
  const hasHistory = await StudentMembership.exists({ student: student._id, status: { $ne: 'pending' } });

  const membership = new StudentMembership({
    library: library._id,
    student: student._id,
    plan: plan._id,
    planSnapshot: planSnapshot(plan),
    startDate,
    endDate,
    status: 'pending',
    type: hasHistory ? 'renewal' : 'new',
    amount: plan.price,
    requestedBy: 'student',
    createdBy: student._id,
  });
  const payment = await createPayment({
    library,
    student,
    membership,
    plan,
    amount: plan.price,
    method,
    status: 'pending',
    purpose: hasHistory ? 'renewal' : 'membership',
    actor: student,
    gateway,
  });
  membership.payment = payment._id;
  await membership.save();
  await syncStudentMembership(student._id, now);

  if (method !== 'online') {
    await notifyLibrarians(library._id, {
      type: 'membership_request',
      title: 'New membership request',
      message: `${student.name} requested the ${plan.name} plan (${money(plan.price)}) and will pay by ${method.toUpperCase()} at the desk.`,
      link: '/librarian/memberships?tab=requests',
      email: false,
    });
  }
  return { membership, payment };
}

/** Activates a pending (student-requested) membership, starting today or after the current plan ends. */
export async function activatePendingMembership(membershipId, { library, seatId } = {}) {
  const membership = await StudentMembership.findById(membershipId);
  if (!membership || membership.status !== 'pending') return membership;
  const now = new Date();
  const tz = library.timezone;
  const { startDate, endDate } = membershipWindow(await nextStartKey(membership.student, tz, now), membership.planSnapshot.durationDays, tz);
  const updated = await StudentMembership.findOneAndUpdate(
    { _id: membership._id, status: 'pending' },
    { $set: { startDate, endDate, status: effectiveStatus({ status: 'active', startDate, endDate }, now), activatedAt: now } },
    { returnDocument: 'after' },
  );
  if (!updated) return StudentMembership.findById(membershipId);
  const student = await User.findById(updated.student);
  const { warning } = await attachFixedSeat({ library, student, membership: updated, seatId });
  await syncStudentMembership(updated.student, now);
  const payment = updated.payment ? await Payment.findById(updated.payment) : null;
  await announceActivation({ library, student, membership: updated, payment });
  return Object.assign(updated, { seatWarning: warning });
}

/** Confirms a pending payment (cash/UPI by the librarian, or online by the gateway) and activates its membership. */
export async function confirmPaymentAndActivate(paymentId, { library, actor, method, reference, gatewayPaymentId }) {
  const { payment, changed } = await markPaymentPaid(paymentId, { library, actor, method, reference, gatewayPaymentId });
  if (!payment) throw ApiError.notFound('Payment not found');
  let membership = null;
  if (changed && payment.membership) {
    const linked = await StudentMembership.findById(payment.membership);
    if (linked?.status === 'pending') membership = await activatePendingMembership(linked._id, { library });
    else if (linked) {
      membership = linked;
      await notify({
        library,
        recipients: [payment.student],
        type: 'payment_confirmation',
        title: 'Payment received',
        message: `We received ${money(payment.amount)} via ${payment.method.toUpperCase()} (receipt ${payment.receiptNo}).`,
        link: '/student/payments',
      });
    }
  } else if (changed) {
    await notify({
      library,
      recipients: [payment.student],
      type: 'payment_confirmation',
      title: 'Payment received',
      message: `We received ${money(payment.amount)} via ${payment.method.toUpperCase()} (receipt ${payment.receiptNo}).`,
      link: '/student/payments',
    });
  }
  return { payment, membership, changed };
}
