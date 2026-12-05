import { MembershipPlan, StudentMembership, User, Payment } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { DAY_MS, addDaysKey, dateKey, diffDaysKey, endOfDay, formatDate, startOfDay } from '../utils/dates.js';
import { createPayment, markPaymentPaid } from './payments.js';
import { releaseReservationIfUnused, reserveSeatForMembership } from './seats.js';
import { notify, notifyLibrarians } from './notifications.js';
import { recordMembershipEvent } from './membershipEvents.js';

const money = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN')}`;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const PAID_STATUSES = ['paid', 'partially_refunded'];

export const isRemoved = (student) => student?.enrollment?.status === 'removed';

function assertEnrolled(student) {
  if (isRemoved(student)) throw ApiError.forbidden(`${student.name || 'This student'} has been removed from the library. Restore the student first.`, { code: 'STUDENT_REMOVED' });
}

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
  const isChange = ['upgrade', 'downgrade'].includes(membership.type) && membership.requestedBy !== 'student';
  if (!isChange) await notify({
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
  assertEnrolled(student);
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
  const eventType = { new: 'assigned', renewal: 'renewed', upgrade: 'plan_changed', downgrade: 'plan_changed' }[type] || 'assigned';
  if (eventType !== 'plan_changed') {
    await recordMembershipEvent({
      library,
      student,
      membership,
      payment: pay,
      type: eventType,
      actor,
      details: { plan: plan.name, amount: price, paymentStatus: pay.status, startDate, endDate },
    });
  }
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

/** Memberships a plan change replaces: the active plan plus any renewals already booked after it. */
async function changeableMemberships(studentId, now = new Date()) {
  const list = await StudentMembership.find({ student: studentId, status: { $in: ['active', 'upcoming'] }, endDate: { $gte: now } })
    .sort({ startDate: 1 })
    .populate('payment', 'status amount refundedAmount');
  const active = list.find((m) => effectiveStatus(m, now) === 'active') || list[0] || null;
  return { list, active };
}

/** Net amount actually paid for a membership (0 while its payment is still pending). */
function netPaid(m) {
  const pay = m.payment;
  if (!pay || !pay.status) return m.amount || 0; // legacy records without a linked payment
  if (!PAID_STATUSES.includes(pay.status)) return 0;
  return Math.max(0, (pay.amount || 0) - (pay.refundedAmount || 0));
}

/**
 * Price of switching a student to another plan today, according to the library's policy:
 *  - prorated (default): the unused, paid part of the current plan (and of any booked renewal) is
 *    credited against the new plan's price;
 *  - full_price: the new plan is charged in full.
 * Credit larger than the new price is never paid out automatically (the librarian can refund it).
 */
export async function planChangeQuote({ library, student, plan, now = new Date() }) {
  const { list, active } = await changeableMemberships(student._id, now);
  if (!active) throw ApiError.badRequest('No active membership to change. Assign a new membership instead.', { code: 'NO_ACTIVE_MEMBERSHIP' });
  if (String(active.plan) === String(plan._id) && list.length === 1) throw ApiError.badRequest('The student is already on this plan. Use Renew to extend it.', { code: 'SAME_PLAN' });

  const tz = library.timezone;
  const today = dateKey(now, tz);
  const policy = library.settings?.planChangePolicy || 'prorated';
  let credit = 0;
  const rows = list.map((m) => {
    const startKey = dateKey(m.startDate, tz);
    const endKey = dateKey(m.endDate, tz);
    const total = Math.max(1, m.planSnapshot?.durationDays || diffDaysKey(startKey, endKey) + 1);
    const remaining = Math.min(total, Math.max(0, diffDaysKey(startKey > today ? startKey : today, endKey) + 1));
    const paid = netPaid(m);
    const value = policy === 'prorated' ? round2((paid * remaining) / total) : 0;
    credit += value;
    return { _id: m._id, planName: m.planSnapshot?.name, startDate: m.startDate, endDate: m.endDate, remainingDays: remaining, durationDays: total, paid, credit: value };
  });
  credit = round2(credit);
  const { startDate, endDate } = membershipWindow(today, plan.durationDays, tz);
  const payable = round2(Math.max(0, plan.price - credit));
  const current = rows.find((r) => String(r._id) === String(active._id));
  return {
    policy,
    type: plan.price >= (active.planSnapshot?.price || 0) ? 'upgrade' : 'downgrade',
    current: {
      membershipId: active._id,
      planId: active.plan,
      planName: active.planSnapshot?.name,
      price: active.planSnapshot?.price,
      durationDays: active.planSnapshot?.durationDays,
      startDate: active.startDate,
      endDate: active.endDate,
      remainingDays: current?.remainingDays ?? 0,
    },
    replaced: rows,
    next: { planId: plan._id, planName: plan.name, price: plan.price, durationDays: plan.durationDays, startDate, endDate },
    priceDifference: round2(plan.price - (active.planSnapshot?.price || 0)),
    credit,
    payable,
    excessCredit: round2(Math.max(0, credit - plan.price)),
  };
}

export async function changeMembershipPlan({ library, student, plan, actor, amount, reason, ...rest }) {
  assertEnrolled(student);
  const now = new Date();
  const quote = await planChangeQuote({ library, student, plan, now });
  const ids = quote.replaced.map((r) => r._id);
  const closed = await StudentMembership.updateMany(
    { _id: { $in: ids }, status: { $in: ['active', 'upcoming'] } },
    { $set: { status: 'cancelled', cancelledAt: now, cancelReason: `Changed to ${plan.name}${reason ? `: ${reason}` : ''}`.slice(0, 300), cancelType: 'plan_change', cancelledBy: actor?._id } },
  );
  if (closed.modifiedCount !== ids.length) throw ApiError.conflict('This membership was changed by someone else. Please refresh.');
  const price = amount ?? quote.payable;
  const result = await createMembership({
    library,
    student,
    plan,
    ...rest,
    actor,
    amount: price,
    type: quote.type,
    startKey: dateKey(now, library.timezone),
    previousMembership: quote.current.membershipId,
  });
  result.membership.change = {
    fromMembership: quote.current.membershipId,
    fromPlanName: quote.current.planName,
    fromPrice: quote.current.price,
    fromDurationDays: quote.current.durationDays,
    remainingDays: quote.current.remainingDays,
    credit: quote.credit,
    payable: price,
    policy: quote.policy,
  };
  await result.membership.save();
  if (plan.seatType !== 'fixed') await releaseReservationIfUnused({ libraryId: library._id, studentId: student._id });
  await recordMembershipEvent({
    library,
    student,
    membership: result.membership,
    payment: result.payment,
    type: 'plan_changed',
    actor,
    reason,
    details: { from: quote.current.planName, to: plan.name, fromPrice: quote.current.price, toPrice: plan.price, credit: quote.credit, charged: price, policy: quote.policy, kind: quote.type },
  });
  await notify({
    library,
    recipients: [student._id],
    type: 'membership_changed',
    title: `Plan ${quote.type === 'upgrade' ? 'upgraded' : 'changed'}`,
    message: `Your membership was changed from ${quote.current.planName} to ${plan.name}, valid till ${formatDate(result.membership.endDate, library.timezone)}.${price > 0 ? ` Amount: ${money(price)}.` : ''}`,
    link: '/student/membership',
  });
  return { ...result, quote };
}

export async function cancelMembership(membership, { library, reason, actor, type = 'librarian' }) {
  const status = effectiveStatus(membership);
  if (!['active', 'upcoming', 'pending'].includes(status)) throw ApiError.badRequest('Only active, upcoming or pending memberships can be cancelled');
  const now = new Date();
  const updated = await StudentMembership.findOneAndUpdate(
    { _id: membership._id, status: membership.status },
    { $set: { status: 'cancelled', cancelledAt: now, cancelReason: reason || 'Cancelled by librarian', cancelType: type, cancelledBy: actor?._id } },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This membership was changed by someone else. Please refresh.');
  if (membership.payment) await Payment.updateOne({ _id: membership.payment, status: 'pending' }, { $set: { status: 'cancelled' } });
  await releaseReservationIfUnused({ libraryId: library._id, studentId: membership.student });
  await syncStudentMembership(membership.student, now);
  await recordMembershipEvent({
    library,
    student: membership.student,
    membership: updated,
    payment: membership.payment,
    type: 'cancelled',
    actor,
    reason: reason || undefined,
    details: { plan: membership.planSnapshot?.name, previousStatus: status, cancelType: type },
  });
  return updated;
}

/**
 * What a librarian can do to bring back a cancelled or expired membership:
 *  - resume: a cancelled, fully paid membership whose period has not ended is switched back on
 *    for the rest of its original validity;
 *  - renew: anything else (expired, unpaid or refunded) starts a new period on the same plan with a
 *    new payment record. The old record is never edited.
 */
export async function reactivationOptions(membership, { now = new Date() } = {}) {
  const status = effectiveStatus(membership, now);
  if (!['cancelled', 'expired'].includes(status)) return { eligible: false, reason: 'Only cancelled or expired memberships can be reactivated' };
  const student = await User.findById(membership.student).select('enrollment isActive name').lean();
  if (isRemoved(student)) return { eligible: false, reason: 'The student has been removed from the library. Restore the student first.' };
  const plan = await MembershipPlan.findOne({ _id: membership.plan, library: membership.library }).lean();
  const canRenew = Boolean(plan && plan.status === 'active');
  let canResume = false;
  let resumeBlocked = null;
  if (status === 'cancelled' && membership.endDate > now) {
    const payment = membership.payment ? await Payment.findById(membership.payment).lean() : null;
    const paid = !payment ? (membership.amount || 0) === 0 : payment.status === 'paid';
    const other = await StudentMembership.exists({ student: membership.student, _id: { $ne: membership._id }, status: { $in: ['active', 'upcoming', 'pending'] }, endDate: { $gte: now } });
    if (membership.cancelType === 'plan_change') resumeBlocked = 'This plan was replaced by a plan change';
    else if (!paid) resumeBlocked = 'The payment for this membership was not completed (or was refunded)';
    else if (other) resumeBlocked = 'The student already has another active, upcoming or pending membership';
    else canResume = true;
  } else if (status === 'cancelled') {
    resumeBlocked = 'The original validity period has already ended';
  }
  return {
    eligible: canResume || canRenew,
    canResume,
    canRenew,
    resumeBlocked,
    plan: plan ? { _id: plan._id, name: plan.name, price: plan.price, durationDays: plan.durationDays, status: plan.status } : null,
    reason: canResume || canRenew ? undefined : resumeBlocked || 'The plan is no longer active. Assign another plan instead.',
  };
}

export async function reactivateMembership(membership, { library, actor, mode, reason, amount, payment = {} }) {
  const now = new Date();
  const options = await reactivationOptions(membership, { now });
  const chosen = mode || (options.canResume ? 'resume' : 'renew');
  const student = await User.findById(membership.student);

  if (chosen === 'resume') {
    if (!options.canResume) throw ApiError.badRequest(options.resumeBlocked || options.reason || 'This membership cannot be resumed');
    const status = effectiveStatus({ status: 'active', startDate: membership.startDate, endDate: membership.endDate }, now);
    const updated = await StudentMembership.findOneAndUpdate(
      { _id: membership._id, status: 'cancelled' },
      { $set: { status, reactivatedAt: now, reactivatedBy: actor?._id }, $unset: { cancelledAt: 1, cancelReason: 1, cancelType: 1, cancelledBy: 1 } },
      { returnDocument: 'after' },
    );
    if (!updated) throw ApiError.conflict('This membership was changed by someone else. Please refresh.');
    await attachFixedSeat({ library, student, membership: updated });
    await syncStudentMembership(student._id, now);
    await recordMembershipEvent({ library, student, membership: updated, type: 'reactivated', actor, reason, details: { mode: 'resume', previousCancelReason: membership.cancelReason, endDate: updated.endDate } });
    await notify({
      library,
      recipients: [student._id],
      type: 'membership_activated',
      title: 'Membership reactivated',
      message: `Your ${updated.planSnapshot?.name} membership is active again and valid till ${formatDate(updated.endDate, library.timezone)}.`,
      link: '/student/membership',
    });
    return { membership: updated, mode: 'resume' };
  }

  if (!options.canRenew) throw ApiError.badRequest(options.reason || 'This membership cannot be reactivated');
  const plan = await MembershipPlan.findById(membership.plan);
  const result = await createMembership({
    library,
    student,
    plan,
    type: 'renewal',
    amount: amount ?? plan.price,
    payment,
    actor,
    previousMembership: membership._id,
    notes: reason,
  });
  await recordMembershipEvent({ library, student, membership: result.membership, payment: result.payment, type: 'reactivated', actor, reason, details: { mode: 'renew', from: membership._id, plan: plan.name, amount: result.payment.amount, paymentStatus: result.payment.status } });
  return { ...result, mode: 'renew' };
}

/**
 * Removes a student from the library: ends their memberships, frees their seat and revokes their QR
 * codes. The account, payments and membership history are kept (nothing financial is deleted).
 */
export async function removeStudentFromLibrary({ library, student, actor, reason }) {
  if (isRemoved(student)) throw ApiError.conflict(`${student.name} has already been removed from the library`, { code: 'ALREADY_REMOVED' });
  const now = new Date();
  const updated = await User.findOneAndUpdate(
    { _id: student._id, library: library._id, role: 'student', 'enrollment.status': { $ne: 'removed' } },
    {
      $set: { 'enrollment.status': 'removed', 'enrollment.removedAt': now, 'enrollment.removedBy': actor?._id, 'enrollment.removalReason': reason },
      $inc: { qrVersion: 1 },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This student was changed by someone else. Please refresh.');
  const open = await StudentMembership.find({ student: student._id, status: { $in: ['active', 'upcoming', 'pending'] } });
  const cancelled = [];
  for (const m of open) {
    const status = effectiveStatus(m, now);
    if (!['active', 'upcoming', 'pending'].includes(status)) continue;
    try {
      await cancelMembership(m, { library, reason: `Removed from library: ${reason}`.slice(0, 300), actor, type: 'removal' });
      cancelled.push(m._id);
    } catch (err) {
      if (err.status !== 409) throw err;
    }
  }
  await releaseReservationIfUnused({ libraryId: library._id, studentId: student._id });
  await syncStudentMembership(student._id, now);
  await recordMembershipEvent({ library, student, type: 'student_removed', actor, reason, details: { cancelledMemberships: cancelled.length } });
  await notify({
    library,
    recipients: [student._id],
    type: 'student_removed',
    title: `Removed from ${library.name}`,
    message: `The librarian removed you from ${library.name}${reason ? `: ${reason}` : ''}. Your payment history and receipts are still available in the app.`,
    link: '/student/payments',
  });
  return { student: updated, cancelledMemberships: cancelled.length };
}

export async function restoreStudentToLibrary({ library, student, actor, reason }) {
  if (!isRemoved(student)) throw ApiError.badRequest(`${student.name} is not removed from the library`);
  const updated = await User.findOneAndUpdate(
    { _id: student._id, 'enrollment.status': 'removed' },
    { $set: { 'enrollment.status': 'active', 'enrollment.restoredAt': new Date(), 'enrollment.restoredBy': actor?._id } },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This student was changed by someone else. Please refresh.');
  await recordMembershipEvent({ library, student, type: 'student_restored', actor, reason });
  await notify({
    library,
    recipients: [student._id],
    type: 'system',
    title: `Welcome back to ${library.name}`,
    message: 'Your access to the library was restored. Choose or renew a plan to use the library again.',
    link: '/student/membership',
  });
  return updated;
}

/** Payment methods a student can choose for this library right now. */
export function studentPaymentOptions(library, { onlineEnabled = false } = {}) {
  const ps = library.paymentSettings || {};
  return {
    cash: ps.acceptCash !== false,
    upi: ps.acceptUpi !== false && Boolean(ps.upiId),
    online: onlineEnabled && ps.acceptOnline !== false,
    upiId: ps.acceptUpi !== false ? ps.upiId || null : null,
    upiPayeeName: ps.upiPayeeName || library.name,
    requireUpiScreenshot: Boolean(ps.requireUpiScreenshot),
    upiInstructions: ps.upiInstructions || '',
  };
}

/** Student self-service request; becomes active only once the librarian confirms/approves the payment (or the gateway verifies it). */
export async function createMembershipRequest({ library, student, plan, method, gateway, utrIncluded = false }) {
  assertEnrolled(student);
  const options = studentPaymentOptions(library, { onlineEnabled: method === 'online' });
  if (method === 'cash' && !options.cash) throw ApiError.badRequest('This library does not accept cash payments. Choose another payment method.');
  if (method === 'upi' && !options.upi) {
    throw ApiError.badRequest(library.paymentSettings?.acceptUpi === false ? 'This library does not accept UPI payments.' : 'This library has not set up its UPI ID yet. Choose another payment method or contact the library.', { code: 'UPI_NOT_CONFIGURED' });
  }
  if (method === 'online' && library.paymentSettings?.acceptOnline === false) throw ApiError.badRequest('This library does not accept online payments.');

  const pending = await StudentMembership.findOne({ student: student._id, status: 'pending' });
  if (pending) throw ApiError.conflict('You already have a pending membership request. Cancel it before creating another.', { code: 'REQUEST_PENDING' });

  const now = new Date();
  const tz = library.timezone;
  const { startDate, endDate } = membershipWindow(await nextStartKey(student._id, tz, now), plan.durationDays, tz);
  const hasHistory = await StudentMembership.exists({ student: student._id, status: { $ne: 'pending' } });
  const current = await StudentMembership.findOne({ student: student._id, status: { $in: ['active', 'upcoming'] }, endDate: { $gte: now } }).sort({ endDate: -1 }).lean();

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
    verification: method === 'upi' && plan.price > 0 ? { status: 'awaiting_utr' } : undefined,
  });
  membership.payment = payment._id;
  await membership.save();
  await syncStudentMembership(student._id, now);
  await recordMembershipEvent({ library, student, membership, payment, type: 'applied', actor: student, details: { plan: plan.name, amount: plan.price, method } });

  // With the UTR in the same request, submitUtr() sends the student/librarian notices instead.
  if (method !== 'online' && !utrIncluded) {
    const isChange = current && String(current.plan) !== String(plan._id);
    const how = method === 'upi' ? 'will pay by UPI and submit the UTR for verification' : 'will pay by cash at the desk';
    await notifyLibrarians(library._id, {
      type: 'membership_application',
      title: isChange ? 'Membership change request' : 'New membership application',
      message: isChange
        ? `${student.name} asked to move from ${current.planSnapshot?.name} to the ${plan.name} plan (${money(plan.price)}, starts after the current plan) and ${how}.`
        : `${student.name} applied for the ${plan.name} plan (${money(plan.price)}) and ${how}.`,
      link: '/librarian/memberships?tab=requests',
      email: false,
    });
    await notify({
      library,
      recipients: [student._id],
      type: 'membership_application',
      title: 'Membership application submitted',
      message:
        method === 'upi'
          ? `Your request for the ${plan.name} plan (${money(plan.price)}) was created. Pay ${money(plan.price)} to the library's UPI ID and submit the UTR number. Your plan starts after the librarian verifies the payment.`
          : `Your request for the ${plan.name} plan (${money(plan.price)}) was created. Pay at the library desk; your plan starts when the librarian confirms the payment.`,
      link: '/student/membership',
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
  await recordMembershipEvent({ library, student, membership: updated, payment, type: 'activated', details: { plan: updated.planSnapshot?.name, startDate: updated.startDate, endDate: updated.endDate } });
  return Object.assign(updated, { seatWarning: warning });
}

/** Confirms a pending payment (cash/UPI by the librarian, or online by the gateway) and activates its membership. */
export async function confirmPaymentAndActivate(paymentId, { library, actor, method, reference, gatewayPaymentId, requireVerification }) {
  const { payment, changed } = await markPaymentPaid(paymentId, { library, actor, method, reference, gatewayPaymentId, requireVerification });
  if (!payment) throw ApiError.notFound('Payment not found');
  const verified = changed && payment.verification?.status === 'approved';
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
  if (verified) {
    await notify({
      library,
      recipients: [payment.student],
      type: 'payment_approved',
      title: 'UPI payment approved',
      message: `The librarian verified your UPI payment of ${money(payment.amount)} (UTR ${payment.utr || payment.reference || '-'}).`,
      link: '/student/payments',
    });
    await recordMembershipEvent({ library, student: payment.student, membership: payment.membership, payment, type: 'payment_approved', actor, details: { amount: payment.amount, utr: payment.utr, receiptNo: payment.receiptNo } });
  }
  return { payment, membership, changed };
}
