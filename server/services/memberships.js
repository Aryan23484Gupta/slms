import mongoose from 'mongoose';
import { AdEvent, Announcement, Locker, MembershipPlan, Notification, ShiftChangeRequest, StudentMembership, User, Payment, Seat, SeatReservation } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { DAY_MS, addDaysKey, dateKey, diffDaysKey, endOfDay, formatDate, startOfDay } from '../utils/dates.js';
import { createPayment, markPaymentPaid } from './payments.js';
import { claimReferralRewards, creditReferralForPayment, releaseReferralRewards } from './referrals.js';
import { withTransaction } from '../config/db.js';
import { releaseReservationIfUnused, reserveSeatForMembership } from './seats.js';
import { notify, notifyLibrarians } from './notifications.js';
import { recordMembershipEvent } from './membershipEvents.js';
import { refreshSeatSummary } from './libraries.js';
import {
  bookShifts,
  carryOverSelections,
  libraryHasShifts,
  planDiscount,
  priceForShifts,
  releaseMembershipShifts,
  resolveShiftSelection,
  shiftLabel,
} from './shifts.js';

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
  if (m.status === 'suspended') return new Date(m.endDate) < now ? 'expired' : 'suspended';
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
  const suspended = rows.filter((m) => m.effective === 'suspended').sort((a, b) => b.endDate - a.endDate)[0];
  const ended = rows
    .filter((m) => m.effective === 'expired' || m.effective === 'cancelled')
    .sort((a, b) => (b.cancelledAt || b.endDate) - (a.cancelledAt || a.endDate))[0];

  const current = active || suspended || upcoming[0] || pending || ended;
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
      shifts: (current.shifts || []).map((s) => ({ shift: s.shift, name: s.name, startTime: s.startTime, endTime: s.endTime, seatNumber: s.seatNumber })),
    };
  }
  await User.updateOne({ _id: studentId }, { $set: { membership: summary } });
  return summary;
}

async function attachFixedSeat({ library, student, membership, seatId }) {
  if (membership.shifts?.length) return { seat: null }; // shift memberships book a seat per shift instead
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
  shiftChoice,
  carryInactive = false,
  deferUntilPaid = false,
}) {
  assertEnrolled(student);
  const now = new Date();
  const tz = library.timezone;
  const key = startKey || (await nextStartKey(student._id, tz, now));
  const selections = await resolveShiftSelection(library, shiftChoice, { allowInactive: carryInactive });
  assertShiftForDuration(plan, selections);
  const shiftPrice = selections.length ? priceForShifts(selections.map((s) => s.shift), plan.durationDays, planDiscount(plan)).total : null;
  const basePrice = amount ?? shiftPrice ?? plan.price;
  // Refer & earn rewards are used on the student's next plan (a new plan or a renewal, not a plan change).
  const membershipId = new mongoose.Types.ObjectId();
  const reward = ['new', 'renewal'].includes(type) ? await claimReferralRewards({ studentId: student._id, membershipId, price: basePrice }) : null;
  try {
    return await buildMembership({ library, student, plan, type, key, basePrice, reward, membershipId, selections, shiftPrice, payment, actor, notes, seatId, previousMembership, deferUntilPaid, startKey, now, tz });
  } catch (err) {
    if (reward) await releaseReferralRewards(membershipId);
    throw err;
  }
}

async function buildMembership({ library, student, plan, type, key, basePrice, reward, membershipId, selections, shiftPrice, payment, actor, notes, seatId, previousMembership, deferUntilPaid, startKey, now, tz }) {
  const price = round2(basePrice - (reward?.discount || 0));
  const { startDate, endDate } = membershipWindow(key, plan.durationDays + (reward?.bonusDays || 0), tz);

  const membership = new StudentMembership({
    _id: membershipId,
    referralReward: reward || undefined,
    library: library._id,
    student: student._id,
    plan: plan._id,
    planSnapshot: { ...planSnapshot(plan), ...(selections.length ? { price: shiftPrice } : {}) },
    startDate,
    endDate,
    type,
    amount: price,
    requestedBy: 'librarian',
    createdBy: actor?._id,
    notes,
    previousMembership,
  });
  // A new period that is not paid yet (cash due, UPI to be verified) waits as 'pending'. Its dates are
  // worked out again when the librarian confirms the payment, so the plan starts on that day.
  const waitsForPayment = deferUntilPaid && payment.status === 'pending' && price > 0;
  if (waitsForPayment) {
    membership.status = 'pending';
    if (startKey && startKey > dateKey(now, tz)) membership.requestedStartDate = startDate;
    if (seatId) membership.requestedSeat = seatId;
  } else {
    membership.activatedAt = now;
    membership.status = effectiveStatus({ status: 'active', startDate, endDate }, now);
  }

  let shiftWarnings = [];
  if (selections.length) {
    const booked = await bookShifts({ library, student, membership, selections, startDate, endDate, durationDays: plan.durationDays });
    membership.shifts = booked.shifts;
    membership.seat = booked.shifts.find((s) => s.seat)?.seat;
    shiftWarnings = booked.warnings;
  }
  try {
    return await finishCreateMembership({ library, student, plan, type, price, payment, actor, membership, seatId, now, startDate, endDate, shiftWarnings });
  } catch (err) {
    if (selections.length) await releaseMembershipShifts(membership._id, 'Membership could not be created');
    throw err;
  }
}

async function finishCreateMembership({ library, student, plan, type, price, payment, actor, membership, seatId, now, startDate, endDate, shiftWarnings }) {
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

  const { seat, warning: seatWarning } = await attachFixedSeat({ library, student, membership, seatId });
  const warning = [seatWarning, ...shiftWarnings].filter(Boolean).join(' ') || undefined;
  await syncStudentMembership(student._id, now);
  if (membership.status === 'pending') {
    await notify({
      library,
      recipients: [student._id],
      type: 'membership_application',
      title: 'Membership waiting for payment',
      message: `Your ${membership.planSnapshot.name} plan (${money(price)}) is ready. It starts on the day the library confirms your payment.`,
      link: '/student/membership',
      email: false,
    });
  } else {
    await announceActivation({ library, student, membership, payment: pay });
  }
  const eventType = { new: 'assigned', renewal: 'renewed', upgrade: 'plan_changed', downgrade: 'plan_changed' }[type] || 'assigned';
  if (eventType !== 'plan_changed') {
    await recordMembershipEvent({
      library,
      student,
      membership,
      payment: pay,
      type: eventType,
      actor,
      details: { plan: plan.name, amount: price, paymentStatus: pay.status, startDate, endDate, shifts: shiftNames(membership) },
    });
  }
  return { membership, payment: pay, seat, warning };
}

const shiftNames = (m) => (m?.shifts?.length ? m.shifts.map((s) => `${s.name}${s.seatNumber ? ` (seat ${s.seatNumber})` : ''}`).join(', ') : undefined);

/** Latest membership of a student that has shifts (used to carry shifts over on renewal). */
function latestShiftMembership(studentId) {
  return StudentMembership.findOne({ student: studentId, status: { $in: ['active', 'upcoming', 'suspended', 'expired'] }, 'shifts.0': { $exists: true } })
    .sort({ endDate: -1 })
    .lean();
}

/** Price and validated shifts of a membership request, before anything is saved. */
export async function quoteMembership(library, plan, shiftChoice) {
  const selections = await resolveShiftSelection(library, shiftChoice);
  if (!selections.length) {
    if (plan.kind === 'duration') return { price: 0, selections, parts: [], needsShift: true };
    return { price: plan.price, selections, parts: [] };
  }
  const { total, parts, discountPercent } = priceForShifts(selections.map((s) => s.shift), plan.durationDays, planDiscount(plan));
  return { price: total, selections, parts, discountPercent };
}

/** "N months" options of Shift Management are priced by the shift, so they need at least one. */
function assertShiftForDuration(plan, selections) {
  if (plan?.kind === 'duration' && !selections.length) throw ApiError.badRequest('Choose a shift for this membership', { code: 'SHIFT_REQUIRED' });
}

export async function assignMembership(args) {
  const now = new Date();
  const existing = await StudentMembership.exists({ student: args.student._id, status: { $in: ['active', 'upcoming'] }, endDate: { $gte: now } });
  if (existing) throw ApiError.conflict('This student already has an active membership. Use Renew or Change plan instead.', { code: 'HAS_ACTIVE' });
  await assertNoPendingMembership(args.student._id);
  const today = dateKey(now, args.library.timezone);
  const startKey = args.startKey && args.startKey >= today ? args.startKey : today;
  return createMembership({ ...args, type: 'new', startKey, deferUntilPaid: true });
}

async function assertNoPendingMembership(studentId) {
  if (await StudentMembership.exists({ student: studentId, status: 'pending' })) {
    throw ApiError.conflict('This student already has a membership waiting for payment. Confirm or cancel that payment first.', { code: 'REQUEST_PENDING' });
  }
}

export async function renewMembership(args) {
  await assertNoPendingMembership(args.student._id);
  const hasHistory = await StudentMembership.exists({ student: args.student._id, status: { $ne: 'pending' } });
  let { shiftChoice } = args;
  let carryInactive = false;
  if (shiftChoice === undefined || shiftChoice === null) {
    // Renewals keep the student's shifts and seats unless the librarian picks others.
    shiftChoice = carryOverSelections(await latestShiftMembership(args.student._id));
    carryInactive = true;
  }
  return createMembership({ ...args, shiftChoice, carryInactive, type: hasHistory ? 'renewal' : 'new', startKey: undefined, deferUntilPaid: true });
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
export async function planChangeQuote({ library, student, plan, shiftChoice, now = new Date() }) {
  const { list, active } = await changeableMemberships(student._id, now);
  if (!active) throw ApiError.badRequest('No active membership to change. Assign a new membership instead.', { code: 'NO_ACTIVE_MEMBERSHIP' });
  const choice = shiftChoice ?? carryOverSelections(active);
  const selections = await resolveShiftSelection(library, choice, { allowInactive: shiftChoice == null });
  assertShiftForDuration(plan, selections);
  const nextPrice = selections.length ? priceForShifts(selections.map((s) => s.shift), plan.durationDays, planDiscount(plan)).total : plan.price;
  if (String(active.plan) === String(plan._id) && list.length === 1 && shiftChoice == null) throw ApiError.badRequest('The student is already on this plan. Use Renew to extend it.', { code: 'SAME_PLAN' });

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
  const payable = round2(Math.max(0, nextPrice - credit));
  const current = rows.find((r) => String(r._id) === String(active._id));
  return {
    policy,
    shiftChoice: choice,
    carryInactive: shiftChoice == null,
    type: nextPrice >= (active.amount ?? active.planSnapshot?.price ?? 0) ? 'upgrade' : 'downgrade',
    current: {
      membershipId: active._id,
      planId: active.plan,
      planName: active.planSnapshot?.name,
      price: active.amount ?? active.planSnapshot?.price,
      durationDays: active.planSnapshot?.durationDays,
      startDate: active.startDate,
      endDate: active.endDate,
      remainingDays: current?.remainingDays ?? 0,
    },
    replaced: rows,
    next: { planId: plan._id, planName: plan.name, price: nextPrice, durationDays: plan.durationDays, startDate, endDate, shifts: selections.map((s) => shiftLabel(s.shift)) },
    priceDifference: round2(nextPrice - (active.amount ?? active.planSnapshot?.price ?? 0)),
    credit,
    payable,
    excessCredit: round2(Math.max(0, credit - nextPrice)),
  };
}

export async function changeMembershipPlan({ library, student, plan, actor, amount, reason, shiftChoice, ...rest }) {
  assertEnrolled(student);
  const now = new Date();
  const quote = await planChangeQuote({ library, student, plan, shiftChoice, now });
  const ids = quote.replaced.map((r) => r._id);
  const previous = await StudentMembership.find({ _id: { $in: ids } }).select('status').lean();
  const closed = await StudentMembership.updateMany(
    { _id: { $in: ids }, status: { $in: ['active', 'upcoming'] } },
    { $set: { status: 'cancelled', cancelledAt: now, cancelReason: `Changed to ${plan.name}${reason ? `: ${reason}` : ''}`.slice(0, 300), cancelType: 'plan_change', cancelledBy: actor?._id } },
  );
  if (closed.modifiedCount !== ids.length) throw ApiError.conflict('This membership was changed by someone else. Please refresh.');
  await releaseMembershipShifts(ids, `Changed to ${plan.name}`);
  const price = amount ?? quote.payable;
  let result;
  try {
    result = await createMembership({
      library,
      student,
      plan,
      ...rest,
      actor,
      amount: price,
      type: quote.type,
      startKey: dateKey(now, library.timezone),
      previousMembership: quote.current.membershipId,
      shiftChoice: quote.shiftChoice,
      carryInactive: quote.carryInactive,
    });
  } catch (err) {
    // Put the old membership (and its seat bookings) back exactly as it was.
    for (const p of previous) {
      await StudentMembership.updateOne({ _id: p._id }, { $set: { status: p.status }, $unset: { cancelledAt: 1, cancelReason: 1, cancelType: 1, cancelledBy: 1 } });
    }
    await SeatReservation.updateMany({ membership: { $in: ids }, status: 'released', releasedAt: { $gte: now } }, { $set: { status: 'active' }, $unset: { releasedAt: 1, releaseReason: 1 } });
    throw err;
  }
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
  if (!['active', 'upcoming', 'pending', 'suspended'].includes(status)) throw ApiError.badRequest('Only active, upcoming, suspended or pending memberships can be cancelled');
  const now = new Date();
  const updated = await StudentMembership.findOneAndUpdate(
    { _id: membership._id, status: membership.status },
    { $set: { status: 'cancelled', cancelledAt: now, cancelReason: reason || 'Cancelled by librarian', cancelType: type, cancelledBy: actor?._id } },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This membership was changed by someone else. Please refresh.');
  if (membership.payment) await Payment.updateOne({ _id: membership.payment, status: 'pending' }, { $set: { status: 'cancelled' } });
  // Referral rewards used on a plan that never started go back to the student for the next one.
  if (['pending', 'upcoming'].includes(status) && updated.referralReward?.count) await releaseReferralRewards(membership._id);
  await releaseMembershipShifts(membership._id, reason || 'Membership cancelled');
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
    let shiftSet = {};
    if (membership.shifts?.length) {
      // Book the shifts again for the rest of the period (the old seat if it is still free).
      const selections = await resolveShiftSelection(library, carryOverSelections(membership), { allowInactive: true });
      const today = startOfDay(dateKey(now, library.timezone), library.timezone);
      const booked = await bookShifts({
        library,
        student,
        membership,
        selections,
        startDate: membership.startDate > today ? membership.startDate : today,
        endDate: membership.endDate,
        replace: true,
      });
      shiftSet = { shifts: booked.shifts, seat: booked.shifts.find((s) => s.seat)?.seat };
    }
    const updated = await StudentMembership.findOneAndUpdate(
      { _id: membership._id, status: 'cancelled' },
      { $set: { status, reactivatedAt: now, reactivatedBy: actor?._id, ...shiftSet }, $unset: { cancelledAt: 1, cancelReason: 1, cancelType: 1, cancelledBy: 1 } },
      { returnDocument: 'after' },
    );
    if (!updated) {
      if (membership.shifts?.length) await releaseMembershipShifts(membership._id, 'Reactivation failed');
      throw ApiError.conflict('This membership was changed by someone else. Please refresh.');
    }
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
    amount: amount ?? undefined,
    payment,
    actor,
    previousMembership: membership._id,
    notes: reason,
    shiftChoice: carryOverSelections(membership),
    carryInactive: true,
    deferUntilPaid: true,
  });
  await recordMembershipEvent({ library, student, membership: result.membership, payment: result.payment, type: 'reactivated', actor, reason, details: { mode: 'renew', from: membership._id, plan: plan.name, amount: result.payment.amount, paymentStatus: result.payment.status } });
  return { ...result, mode: 'renew' };
}

/**
 * Removes a student from the library: ends their memberships, frees their seat and revokes their QR
 * codes. The account, payments and membership history are kept (nothing financial is deleted).
 */
export async function removeStudentFromLibrary({ library, student, actor, reason, notifyStudent = true }) {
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
  const open = await StudentMembership.find({ student: student._id, status: { $in: ['active', 'upcoming', 'pending', 'suspended'] } });
  const cancelled = [];
  for (const m of open) {
    const status = effectiveStatus(m, now);
    if (!['active', 'upcoming', 'pending', 'suspended'].includes(status)) continue;
    try {
      await cancelMembership(m, { library, reason: `Removed from library: ${reason}`.slice(0, 300), actor, type: 'removal' });
      cancelled.push(m._id);
    } catch (err) {
      if (err.status !== 409) throw err;
    }
  }
  await releaseReservationIfUnused({ libraryId: library._id, studentId: student._id });
  await Locker.updateMany(
    { library: library._id, student: student._id, status: { $in: ['pending', 'active'] } },
    { $set: { status: 'released', endedAt: now, endReason: 'Removed from library' } },
  );
  await syncStudentMembership(student._id, now);
  const purged = await purgeLibraryAccess({ library, studentId: student._id });
  await recordMembershipEvent({ library, student, type: 'student_removed', actor, reason, details: { cancelledMemberships: cancelled.length, ...purged } });
  // Mainly delivered by email (the account can no longer sign in; push tokens were removed above).
  // Skipped when the student deleted their own account.
  if (notifyStudent) await notify({
    library,
    recipients: [student._id],
    type: 'student_removed',
    title: `Removed from ${library.name}`,
    message: `The librarian removed you from ${library.name}${reason ? `: ${reason}` : ''}. You can register again as a new student if you rejoin.`,
    link: '/student/login',
    push: false,
  }).catch(() => {});
  return { student: await User.findById(student._id), cancelledMemberships: cancelled.length, ...purged };
}

/**
 * Complete removal: after the memberships are cancelled, take away everything that gives the student
 * access to this library, in one transaction (where MongoDB supports them):
 *   - sign the account out everywhere (tokenVersion), retire the QR / ID card, push tokens, fingerprint
 *     ID and referral code, so no old code, card, finger or session works any more;
 *   - delete library-specific data that has no historical value: memberships that never had a payment,
 *     open shift-change requests, the student's notifications, announcement "seen" marks and ad events.
 * Kept on purpose (operational / legal records): payments and receipts, paid memberships (cancelled),
 * attendance, membership history events and the audit trail. Other libraries' data is never touched:
 * every query is limited to this student account, which belongs to this library only.
 */
export async function purgeLibraryAccess({ library, studentId }) {
  return withTransaction(async (session) => {
    const opts = session ? { session } : {};
    const user = await User.findOneAndUpdate(
      { _id: studentId, library: library._id, role: 'student', 'enrollment.status': 'removed' },
      { $inc: { tokenVersion: 1, qrVersion: 1 }, $unset: { cardToken: 1, pushTokens: 1, fingerprintId: 1, referralCode: 1, resetPasswordToken: 1, resetPasswordExpires: 1 } },
      { ...opts, returnDocument: 'after' },
    );
    if (!user) return { purged: false };
    const paidMembershipIds = await Payment.distinct('membership', { student: studentId, library: library._id, membership: { $ne: null } }, opts);
    const memberships = await StudentMembership.deleteMany(
      { student: studentId, library: library._id, status: 'cancelled', _id: { $nin: paidMembershipIds }, payment: { $exists: false } },
      opts,
    );
    const requests = await ShiftChangeRequest.deleteMany({ student: studentId, status: 'pending' }, opts);
    const notifications = await Notification.deleteMany({ recipient: studentId }, opts);
    await Announcement.updateMany({ library: library._id, seenBy: studentId }, { $pull: { seenBy: studentId } }, opts);
    await AdEvent.deleteMany({ user: studentId }, opts);
    return { purged: true, deletedMemberships: memberships.deletedCount, deletedRequests: requests.deletedCount, deletedNotifications: notifications.deletedCount };
  });
}

export async function restoreStudentToLibrary({ library, student, actor, reason }) {
  if (!isRemoved(student)) throw ApiError.badRequest(`${student.name} is not removed from the library`);
  // The student may have registered again as a new student after the removal: two enrolled accounts
  // with the same email or mobile number are not allowed.
  const twin = await User.exists({ _id: { $ne: student._id }, library: library._id, role: 'student', 'enrollment.status': { $ne: 'removed' }, $or: [{ email: student.email }, { mobile: student.mobile }] });
  if (twin) throw ApiError.conflict(`${student.name} has registered again as a new student. Use that account instead.`, { code: 'REREGISTERED' });
  let updated;
  try {
    updated = await User.findOneAndUpdate(
      { _id: student._id, 'enrollment.status': 'removed' },
      { $set: { 'enrollment.status': 'active', 'enrollment.restoredAt': new Date(), 'enrollment.restoredBy': actor?._id } },
      { returnDocument: 'after' },
    );
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict(`${student.name} has registered again as a new student. Use that account instead.`, { code: 'REREGISTERED' });
    throw err;
  }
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
export async function createMembershipRequest({ library, student, plan, method, gateway, utrIncluded = false, shiftChoice }) {
  assertEnrolled(student);
  const quote = await quoteMembership(library, plan, shiftChoice);
  if (!quote.selections.length && (quote.needsShift || (await libraryHasShifts(library._id)))) {
    throw ApiError.badRequest('Choose a shift for your membership', { code: 'SHIFT_REQUIRED' });
  }
  const price = quote.price;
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
  const membershipId = new mongoose.Types.ObjectId();
  const reward = await claimReferralRewards({ studentId: student._id, membershipId, price: quote.price });
  try {
    return await buildMembershipRequest({ library, student, plan, method, gateway, utrIncluded, quote, reward, membershipId, now, tz });
  } catch (err) {
    if (reward) await releaseReferralRewards(membershipId);
    throw err;
  }
}

async function buildMembershipRequest({ library, student, plan, method, gateway, utrIncluded, quote, reward, membershipId, now, tz }) {
  const price = round2(quote.price - (reward?.discount || 0));
  const { startDate, endDate } = membershipWindow(await nextStartKey(student._id, tz, now), plan.durationDays + (reward?.bonusDays || 0), tz);
  const hasHistory = await StudentMembership.exists({ student: student._id, status: { $ne: 'pending' } });
  const current = await StudentMembership.findOne({ student: student._id, status: { $in: ['active', 'upcoming'] }, endDate: { $gte: now } }).sort({ endDate: -1 }).lean();

  const membership = new StudentMembership({
    _id: membershipId,
    referralReward: reward || undefined,
    library: library._id,
    student: student._id,
    plan: plan._id,
    planSnapshot: { ...planSnapshot(plan), ...(quote.selections.length ? { price: quote.price } : {}) },
    startDate,
    endDate,
    status: 'pending',
    type: hasHistory ? 'renewal' : 'new',
    amount: price,
    requestedBy: 'student',
    createdBy: student._id,
  });
  // The chosen shifts and seats are held while the request waits for payment verification, so two
  // students can never be approved for the same seat.
  if (quote.selections.length) {
    const booked = await bookShifts({ library, student, membership, selections: quote.selections, startDate, endDate, durationDays: plan.durationDays });
    membership.shifts = booked.shifts;
    membership.seat = booked.shifts.find((s) => s.seat)?.seat;
  }
  let payment;
  try {
    payment = await createPayment({
      library,
      student,
      membership,
      plan,
      amount: price,
      method,
      status: 'pending',
      purpose: hasHistory ? 'renewal' : 'membership',
      actor: student,
      gateway,
      description: quote.selections.length ? `${quote.selections.map((s) => s.shift.name).join(' + ')} shift - ${plan.kind === 'duration' ? plan.name : `${plan.name} plan`}` : undefined,
      verification: method === 'upi' && price > 0 ? { status: 'awaiting_utr' } : undefined,
    });
    membership.payment = payment._id;
    await membership.save();
  } catch (err) {
    if (quote.selections.length) await releaseMembershipShifts(membership._id, 'Request could not be created');
    if (payment) await Payment.deleteOne({ _id: payment._id, status: 'pending' });
    throw err;
  }
  await syncStudentMembership(student._id, now);
  await recordMembershipEvent({ library, student, membership, payment, type: 'applied', actor: student, details: { plan: plan.name, amount: price, method, shifts: shiftNames(membership) } });
  const planText = quote.selections.length ? `${plan.name} plan (${quote.selections.map((s) => s.shift.name).join(' + ')} shift)` : `${plan.name} plan`;

  // With the UTR in the same request, submitUtr() sends the student/librarian notices instead.
  if (method !== 'online' && !utrIncluded) {
    const isChange = current && String(current.plan) !== String(plan._id);
    const how = method === 'upi' ? 'will pay by UPI and submit the UTR for verification' : 'will pay by cash at the desk';
    await notifyLibrarians(library._id, {
      type: 'membership_application',
      title: isChange ? 'Membership change request' : 'New membership application',
      message: isChange
        ? `${student.name} asked to move from ${current.planSnapshot?.name} to the ${planText} (${money(price)}, starts after the current plan) and ${how}.`
        : `${student.name} applied for the ${planText} (${money(price)}) and ${how}.`,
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
          ? `Your request for the ${planText} (${money(price)}) was created. Pay ${money(price)} to the library's UPI ID and submit the UTR number. Your plan starts after the librarian verifies the payment.`
          : `Your request for the ${planText} (${money(price)}) was created. Pay at the library desk; your plan starts when the librarian confirms the payment.`,
      link: '/student/membership',
      email: false,
    });
  }
  return { membership, payment };
}

/**
 * Moves a pending membership to active/upcoming with its final dates. Database-only (no notifications),
 * so it can run inside the payment-confirmation transaction. Returns null when it was not pending.
 */
async function claimPendingActivation(membershipId, { library, now = new Date(), session = null }) {
  const membership = await StudentMembership.findById(membershipId).session(session);
  if (!membership || membership.status !== 'pending') return null;
  const tz = library.timezone;
  // The plan starts on the day the payment is confirmed (or after the current plan ends), never on
  // the day it was requested. A later start the librarian picked when assigning it is kept.
  let startKey = await nextStartKey(membership.student, tz, now);
  if (membership.requestedStartDate) {
    const requested = dateKey(membership.requestedStartDate, tz);
    if (requested > startKey) startKey = requested;
  }
  const { startDate, endDate } = membershipWindow(startKey, membership.planSnapshot.durationDays + (membership.referralReward?.bonusDays || 0), tz);
  return StudentMembership.findOneAndUpdate(
    { _id: membership._id, status: 'pending' },
    { $set: { startDate, endDate, status: effectiveStatus({ status: 'active', startDate, endDate }, now), activatedAt: now } },
    { returnDocument: 'after', session },
  );
}

/** Activates a pending (student-requested) membership, starting today or after the current plan ends. */
export async function activatePendingMembership(membershipId, { library, seatId } = {}) {
  const now = new Date();
  const updated = await claimPendingActivation(membershipId, { library, now });
  if (!updated) return StudentMembership.findById(membershipId);
  return finishActivation(updated, { library, seatId, now });
}

/** Seats, the student's membership summary and notices for a membership that has just been activated. */
async function finishActivation(updated, { library, seatId, now = new Date() }) {
  const { startDate, endDate } = updated;
  const student = await User.findById(updated.student);
  let shiftWarning;
  if (updated.shifts?.length) {
    // The period may have moved since the request was made: re-book the held shifts for the final dates,
    // keeping the same seats whenever they are still free (the student already holds the shift places).
    try {
      const selections = await resolveShiftSelection(library, carryOverSelections(updated), { allowInactive: true });
      const booked = await bookShifts({ library, student, membership: updated, selections, startDate, endDate, replace: true, skipCapacity: true });
      updated.shifts = booked.shifts;
      updated.seat = booked.shifts.find((s) => s.seat)?.seat;
      await updated.save();
      shiftWarning = booked.warnings.join(' ') || undefined;
    } catch (err) {
      console.error('[memberships] could not re-book shifts on activation', err.message);
      shiftWarning = 'The shift seats could not be re-booked automatically. Check the seats in Shift Management.';
    }
  }
  const { warning: fixedWarning } = await attachFixedSeat({ library, student, membership: updated, seatId: seatId || updated.requestedSeat });
  const warning = [fixedWarning, shiftWarning].filter(Boolean).join(' ') || undefined;
  await syncStudentMembership(updated.student, now);
  const payment = updated.payment ? await Payment.findById(updated.payment) : null;
  await announceActivation({ library, student, membership: updated, payment });
  await recordMembershipEvent({ library, student, membership: updated, payment, type: 'activated', details: { plan: updated.planSnapshot?.name, startDate: updated.startDate, endDate: updated.endDate } });
  return Object.assign(updated, { seatWarning: warning });
}

/** Confirms a pending payment (cash/UPI by the librarian, or online by the gateway) and activates its membership. */
export async function confirmPaymentAndActivate(paymentId, { library, actor, method, reference, gatewayPaymentId, requireVerification }) {
  // Atomic step: "payment paid" and "membership active" commit together (MongoDB transaction on Atlas /
  // replica sets), so a crash can never leave a paid payment with a membership stuck in "pending".
  // Notifications, seat booking and referral credit run after the commit.
  const now = new Date();
  const { payment, changed, activated } = await withTransaction(async (session) => {
    const marked = await markPaymentPaid(paymentId, { library, actor, method, reference, gatewayPaymentId, requireVerification, session, creditReferral: false });
    let claimed = null;
    if (marked.changed && marked.payment?.membership) claimed = await claimPendingActivation(marked.payment.membership, { library, now, session });
    return { ...marked, activated: claimed };
  });
  if (!payment) throw ApiError.notFound('Payment not found');
  // Detach the documents from the finished transaction's session before they are saved again.
  payment.$session(null);
  activated?.$session(null);
  if (changed) await creditReferralForPayment(payment);
  const verified = changed && payment.verification?.status === 'approved';
  let membership = null;
  if (changed && activated) {
    membership = await finishActivation(activated, { library, now });
  } else if (changed && payment.membership) {
    const linked = await StudentMembership.findById(payment.membership);
    if (linked) {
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

// ------------------------------------------------------------------ shift-wise membership management

const MANAGEABLE = ['active', 'upcoming', 'suspended'];

/** Frees a whole-day fixed seat held for a membership (when it switches to shift-wise seats). */
async function releaseLegacySeat(library, membership) {
  const seat = await Seat.findOne({ library: library._id, reservedFor: membership.student, reservedMembership: membership._id });
  if (!seat) return;
  seat.reservedFor = undefined;
  seat.reservedMembership = undefined;
  seat.reservedUntil = undefined;
  if (seat.status === 'reserved') seat.status = 'available';
  await seat.save();
  await refreshSeatSummary(library._id);
}

async function recordExtraPayment({ library, student, membership, amount, payment = {}, actor, description, purpose = 'other' }) {
  if (!(Number(amount) > 0)) return null;
  const pay = await createPayment({
    library,
    student,
    membership,
    plan: membership.plan,
    amount,
    method: payment.method || 'cash',
    status: payment.status === 'pending' ? 'pending' : 'paid',
    purpose,
    description,
    reference: payment.reference,
    dueDate: payment.status === 'pending' ? new Date(Date.now() + 3 * DAY_MS) : undefined,
    actor,
    notes: payment.notes,
  });
  return pay;
}

function todayStart(library, now = new Date()) {
  return startOfDay(dateKey(now, library.timezone), library.timezone);
}

/**
 * Assigns or changes the shifts (and seats) of a current membership. The new bookings run from today
 * (or the membership's start) to its end; availability is checked and the old bookings are swapped
 * in one locked step. An optional amount records the price difference as a payment.
 */
export async function changeMembershipShifts({ library, membership, shiftChoice, actor, reason, amount, payment = {}, notifyStudent = true }) {
  const now = new Date();
  const status = effectiveStatus(membership, now);
  if (!MANAGEABLE.includes(status)) throw ApiError.badRequest('Only active, upcoming or suspended memberships can change shifts', { code: 'NOT_CHANGEABLE' });
  const student = await User.findById(membership.student);
  assertEnrolled(student);
  const held = new Set((membership.shifts || []).map((s) => String(s.shift)));
  const selections = await resolveShiftSelection(library, shiftChoice, { allowInactive: true });
  if (!selections.length) throw ApiError.badRequest('Select at least one shift');
  const inactive = selections.find((s) => s.shift.status !== 'active' && !held.has(String(s.shift._id)));
  if (inactive) throw ApiError.badRequest(`The ${inactive.shift.name} shift is not available right now`, { code: 'SHIFT_INACTIVE' });

  const today = todayStart(library, now);
  const before = (membership.shifts || []).map((s) => ({ name: s.name, seatNumber: s.seatNumber }));
  const booked = await bookShifts({
    library,
    student,
    membership,
    selections,
    startDate: membership.startDate > today ? membership.startDate : today,
    endDate: membership.endDate,
    replace: true,
  });
  const updated = await StudentMembership.findOneAndUpdate(
    { _id: membership._id, status: membership.status },
    { $set: { shifts: booked.shifts, seat: booked.shifts.find((s) => s.seat)?.seat } },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This membership was changed by someone else. Please refresh.');
  if (!before.length) await releaseLegacySeat(library, membership);
  const pay = await recordExtraPayment({ library, student, membership: updated, amount, payment, actor, description: 'Shift change', purpose: 'upgrade' });
  await syncStudentMembership(student._id, now);
  const fromText = before.length ? before.map((s) => `${s.name}${s.seatNumber ? ` (seat ${s.seatNumber})` : ''}`).join(', ') : 'Whole day';
  const toText = shiftNames(updated);
  await recordMembershipEvent({ library, student, membership: updated, payment: pay, type: 'shift_changed', actor, reason, details: { from: fromText, to: toText, charged: pay?.amount || 0 } });
  if (notifyStudent) {
    await notify({
      library,
      recipients: [student._id],
      type: 'shift_change',
      title: 'Shift updated',
      message: `Your membership now covers: ${updated.shifts.map((s) => `${shiftLabel(s)}${s.seatNumber ? `, seat ${s.seatNumber}` : ''}`).join('; ')}.`,
      link: '/student/membership',
    });
  }
  return { membership: updated, payment: pay, warnings: booked.warnings };
}

/** Adds days to a current membership (shift seats are extended too, when still free). */
export async function extendMembership({ library, membership, days, actor, reason, amount, payment = {} }) {
  const now = new Date();
  const status = effectiveStatus(membership, now);
  if (!MANAGEABLE.includes(status)) throw ApiError.badRequest('Only active, upcoming or suspended memberships can be extended. Use Renew for expired ones.', { code: 'NOT_EXTENDABLE' });
  const tz = library.timezone;
  const newEnd = endOfDay(addDaysKey(dateKey(membership.endDate, tz), days), tz);
  const later = await StudentMembership.findOne({
    student: membership.student,
    _id: { $ne: membership._id },
    status: { $in: ['pending', 'upcoming', 'active', 'suspended'] },
    startDate: { $gt: membership.endDate, $lte: newEnd },
  }).lean();
  if (later) {
    throw ApiError.conflict(`The student already has another membership starting on ${formatDate(later.startDate, tz)}. Extend that one instead.`, { code: 'OVERLAPS_NEXT' });
  }
  const student = await User.findById(membership.student);
  assertEnrolled(student);
  let shiftSet = {};
  if (membership.shifts?.length) {
    const selections = await resolveShiftSelection(library, carryOverSelections(membership, { strictSeats: true }), { allowInactive: true });
    const today = todayStart(library, now);
    const booked = await bookShifts({
      library,
      student,
      membership,
      selections,
      startDate: membership.startDate > today ? membership.startDate : today,
      endDate: newEnd,
      replace: true,
    });
    shiftSet = { shifts: booked.shifts };
  }
  const updated = await StudentMembership.findOneAndUpdate(
    { _id: membership._id, status: membership.status, endDate: membership.endDate },
    { $set: { endDate: newEnd, ...shiftSet }, $unset: { reminderSentAt: 1, expiredNotifiedAt: 1 } },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This membership was changed by someone else. Please refresh.');
  await Seat.updateOne({ library: library._id, reservedMembership: membership._id }, { $set: { reservedUntil: newEnd } });
  const pay = await recordExtraPayment({ library, student, membership: updated, amount, payment, actor, description: `Extension by ${days} day${days === 1 ? '' : 's'}`, purpose: 'renewal' });
  await syncStudentMembership(student._id, now);
  await recordMembershipEvent({ library, student, membership: updated, payment: pay, type: 'extended', actor, reason, details: { days, from: membership.endDate, to: newEnd, charged: pay?.amount || 0 } });
  await notify({
    library,
    recipients: [student._id],
    type: 'membership_renewal',
    title: 'Membership extended',
    message: `Your ${updated.planSnapshot?.name} membership was extended by ${days} day${days === 1 ? '' : 's'} and is now valid till ${formatDate(newEnd, tz)}.`,
    link: '/student/membership',
  });
  return { membership: updated, payment: pay };
}

/** Temporarily blocks a membership (entry refused) while keeping its shifts and seats. */
export async function suspendMembership({ library, membership, actor, reason }) {
  const now = new Date();
  const status = effectiveStatus(membership, now);
  if (!['active', 'upcoming'].includes(status)) throw ApiError.badRequest('Only active or upcoming memberships can be suspended');
  const updated = await StudentMembership.findOneAndUpdate(
    { _id: membership._id, status: membership.status },
    { $set: { status: 'suspended', suspendedAt: now, suspendedBy: actor?._id, suspendReason: reason } },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This membership was changed by someone else. Please refresh.');
  await syncStudentMembership(membership.student, now);
  await recordMembershipEvent({ library, student: membership.student, membership: updated, type: 'suspended', actor, reason });
  await notify({
    library,
    recipients: [membership.student],
    type: 'membership_suspended',
    title: 'Membership suspended',
    message: `Your ${updated.planSnapshot?.name} membership was suspended${reason ? `: ${reason}` : ''}. Please contact the library.`,
    link: '/student/membership',
  });
  return updated;
}

export async function resumeMembership({ library, membership, actor, reason }) {
  const now = new Date();
  if (membership.status !== 'suspended') throw ApiError.badRequest('This membership is not suspended');
  const status = effectiveStatus({ status: 'active', startDate: membership.startDate, endDate: membership.endDate }, now);
  const updated = await StudentMembership.findOneAndUpdate(
    { _id: membership._id, status: 'suspended' },
    { $set: { status }, $unset: { suspendedAt: 1, suspendedBy: 1, suspendReason: 1 } },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This membership was changed by someone else. Please refresh.');
  await syncStudentMembership(membership.student, now);
  await recordMembershipEvent({ library, student: membership.student, membership: updated, type: 'resumed', actor, reason });
  await notify({
    library,
    recipients: [membership.student],
    type: 'membership_activated',
    title: 'Membership resumed',
    message: `Your ${updated.planSnapshot?.name} membership is ${status === 'expired' ? 'no longer suspended, but it has expired' : 'active again'} (valid till ${formatDate(updated.endDate, library.timezone)}).`,
    link: '/student/membership',
  });
  return updated;
}

/** The membership a student's shift change applies to: the current one, else the next upcoming one. */
export async function currentShiftMembership(studentId, now = new Date()) {
  const list = await StudentMembership.find({ student: studentId, status: { $in: MANAGEABLE }, endDate: { $gte: now } }).sort({ startDate: 1 });
  return list.find((m) => effectiveStatus(m, now) === 'active') || list.find((m) => effectiveStatus(m, now) === 'suspended') || list[0] || null;
}

/**
 * Self-healing for deployments without transactions (standalone MongoDB) or a crash between steps:
 * a membership still "pending" although its payment is already paid is activated now.
 */
export async function activatePaidPendingMemberships(getLibrary) {
  const stuck = await Payment.find({ status: 'paid', membership: { $exists: true } })
    .where('paidAt').gte(new Date(Date.now() - 30 * DAY_MS))
    .select('membership library')
    .lean();
  if (!stuck.length) return 0;
  const pending = await StudentMembership.find({ _id: { $in: stuck.map((p) => p.membership) }, status: 'pending' }).select('_id library').lean();
  let fixed = 0;
  for (const m of pending) {
    try {
      const library = await getLibrary(m.library);
      if (!library) continue;
      const result = await activatePendingMembership(m._id, { library });
      if (result && result.status !== 'pending') fixed += 1;
    } catch (err) {
      console.error('[memberships] could not activate paid membership', String(m._id), err.message);
    }
  }
  return fixed;
}
