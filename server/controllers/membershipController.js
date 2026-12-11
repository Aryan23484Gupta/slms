import { MembershipPlan, StudentMembership, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, searchRegex, sendPaginated, sendSuccess } from '../utils/http.js';
import { DAY_MS, dateKey, formatDate } from '../utils/dates.js';
import { audit } from '../services/audit.js';
import { notify } from '../services/notifications.js';
import { refreshPlanSummary } from '../services/libraries.js';
import {
  assignMembership,
  cancelMembership,
  changeMembershipPlan,
  effectiveStatus,
  planChangeQuote,
  reactivateMembership,
  reactivationOptions,
  renewMembership,
  changeMembershipShifts,
  extendMembership,
  suspendMembership,
  resumeMembership,
} from '../services/memberships.js';
import { parseShiftChoice } from '../services/shifts.js';
import { ensureDurationPlans, shiftMode } from '../services/durations.js';
import { studentSearchOr } from './attendanceController.js';
import { sendTableExport } from '../services/documents.js';
import { findLibraryStudent } from './studentController.js';

const PLAN_FIELDS = ['name', 'durationDays', 'price', 'description', 'benefits', 'seatType', 'validFrom', 'validUntil', 'status'];

function applyPlan(plan, b) {
  for (const key of PLAN_FIELDS) if (b[key] !== undefined) plan[key] = b[key] === '' ? undefined : b[key];
  if (Array.isArray(b.benefits)) plan.benefits = [...new Set(b.benefits.map((x) => String(x).trim()).filter(Boolean))];
  if (b.accessRules) {
    const fullDay = b.accessRules.fullDay !== false;
    plan.accessRules = {
      fullDay,
      startTime: fullDay ? undefined : b.accessRules.startTime,
      endTime: fullDay ? undefined : b.accessRules.endTime,
      notes: b.accessRules.notes || undefined,
    };
  }
  if (plan.validFrom && plan.validUntil && plan.validFrom > plan.validUntil) throw ApiError.badRequest('"Valid from" must be before "valid until"');
}

export async function listPlans(req, res) {
  // Libraries selling shifts get their month options created on first use.
  if (await shiftMode(req.libraryId)) await ensureDurationPlans(req.libraryId, req.user);
  const plans = await MembershipPlan.find({ library: req.libraryId }).sort({ status: 1, durationDays: 1, price: 1 }).lean();
  const counts = await StudentMembership.aggregate([
    { $match: { library: req.libraryId, status: 'active', endDate: { $gte: new Date() } } },
    { $group: { _id: '$plan', count: { $sum: 1 } } },
  ]);
  const byPlan = new Map(counts.map((c) => [String(c._id), c.count]));
  return sendSuccess(res, plans.map((p) => ({ ...p, activeMembers: byPlan.get(String(p._id)) || 0 })));
}

export async function createPlan(req, res) {
  const plan = new MembershipPlan({ library: req.libraryId, createdBy: req.user._id, seatType: req.library.settings.defaultSeatType });
  applyPlan(plan, req.body);
  await plan.save();
  await refreshPlanSummary(req.libraryId);
  await audit(req, 'plan.create', { entityType: 'MembershipPlan', entityId: plan._id, details: { name: plan.name, price: plan.price } });
  return sendSuccess(res, plan, 'Membership plan created', 201);
}

export async function updatePlan(req, res) {
  const plan = await MembershipPlan.findOne({ _id: req.params.id, library: req.libraryId });
  if (!plan) throw ApiError.notFound('Plan not found');
  if (plan.kind === 'duration') throw ApiError.badRequest('Membership durations are managed in Shift Management', { code: 'DURATION_PLAN' });
  applyPlan(plan, req.body);
  await plan.save(); // existing memberships keep their planSnapshot, so history is never altered
  await refreshPlanSummary(req.libraryId);
  await audit(req, 'plan.update', { entityType: 'MembershipPlan', entityId: plan._id, details: req.body });
  return sendSuccess(res, plan, plan.status === 'inactive' ? 'Plan saved (inactive - hidden from new sign-ups)' : 'Plan saved');
}

async function loadPlan(libraryId, planId) {
  const plan = await MembershipPlan.findOne({ _id: planId, library: libraryId });
  if (!plan) throw ApiError.notFound('Membership plan not found');
  if (plan.status !== 'active') throw ApiError.badRequest('This plan is inactive. Activate it or choose another plan.');
  return plan;
}

const paymentFrom = (b) => ({ method: b.paymentMethod || 'cash', status: b.paymentStatus || 'paid', reference: b.paymentReference, notes: b.notes });

function membershipResponse(res, result, message, status = 201) {
  return sendSuccess(res, { membership: result.membership, payment: result.payment, seat: result.seat, warning: result.warning }, `${message}${result.warning ? `. ${result.warning}` : ''}`, status);
}

export async function assign(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.body.studentId);
  if (!student.isActive) throw ApiError.badRequest('Activate the student account before assigning a membership');
  const plan = await loadPlan(req.libraryId, req.body.planId);
  const result = await assignMembership({
    library: req.library,
    student,
    plan,
    startKey: req.body.startDate,
    amount: req.body.amount,
    payment: paymentFrom(req.body),
    actor: req.user,
    seatId: req.body.seatId,
    notes: req.body.notes,
    shiftChoice: parseShiftChoice(req.body),
  });
  await audit(req, 'membership.assign', { entityType: 'StudentMembership', entityId: result.membership._id, details: { student: student._id, plan: plan.name } });
  const waiting = result.membership.status === 'pending' ? ' - it starts on the day the payment is confirmed' : '';
  return membershipResponse(res, result, `${plan.name} plan assigned to ${student.name}${waiting}`);
}

export async function renew(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.body.studentId);
  const planId = req.body.planId || student.membership?.plan;
  if (!planId) throw ApiError.badRequest('Choose a plan to renew');
  const plan = await loadPlan(req.libraryId, planId);
  const result = await renewMembership({ library: req.library, student, plan, amount: req.body.amount, payment: paymentFrom(req.body), actor: req.user, notes: req.body.notes, shiftChoice: parseShiftChoice(req.body) });
  await audit(req, 'membership.renew', { entityType: 'StudentMembership', entityId: result.membership._id, details: { student: student._id, plan: plan.name } });
  const tz = req.library.timezone;
  if (result.membership.status === 'pending') return membershipResponse(res, result, `${plan.name} renewal added - it starts when the payment is confirmed`);
  return membershipResponse(res, result, `Renewed: ${plan.name} from ${formatDate(result.membership.startDate, tz)} to ${formatDate(result.membership.endDate, tz)}`);
}

/** Old vs new plan, validity and the price difference under the library's plan-change policy. */
export async function changePlanPreview(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.query.studentId);
  const plan = await loadPlan(req.libraryId, req.query.planId);
  const shiftChoice = req.query.shiftIds ? parseShiftChoice({ shiftIds: req.query.shiftIds }) : undefined;
  return sendSuccess(res, await planChangeQuote({ library: req.library, student, plan, shiftChoice }));
}

export async function changePlan(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.body.studentId);
  const plan = await loadPlan(req.libraryId, req.body.planId);
  const result = await changeMembershipPlan({
    library: req.library,
    student,
    plan,
    amount: req.body.amount,
    payment: paymentFrom(req.body),
    actor: req.user,
    seatId: req.body.seatId,
    notes: req.body.notes,
    reason: req.body.reason,
    shiftChoice: parseShiftChoice(req.body) ?? undefined,
  });
  await audit(req, `membership.${result.membership.type}`, {
    entityType: 'StudentMembership',
    entityId: result.membership._id,
    details: { student: student._id, from: result.quote.current.planName, plan: plan.name, credit: result.quote.credit, charged: result.payment.amount },
  });
  return sendSuccess(
    res,
    { membership: result.membership, payment: result.payment, seat: result.seat, warning: result.warning, quote: result.quote },
    `${student.name} moved to the ${plan.name} plan (${result.membership.type})`,
    201,
  );
}

export async function getReactivation(req, res) {
  const membership = await StudentMembership.findOne({ _id: req.params.id, library: req.libraryId }).lean();
  if (!membership) throw ApiError.notFound('Membership not found');
  return sendSuccess(res, await reactivationOptions(membership));
}

export async function reactivate(req, res) {
  const membership = await StudentMembership.findOne({ _id: req.params.id, library: req.libraryId });
  if (!membership) throw ApiError.notFound('Membership not found');
  const result = await reactivateMembership(membership, {
    library: req.library,
    actor: req.user,
    mode: req.body.mode,
    reason: req.body.reason,
    amount: req.body.amount,
    payment: paymentFrom(req.body),
  });
  await audit(req, 'membership.reactivate', { entityType: 'StudentMembership', entityId: result.membership._id, details: { from: membership._id, mode: result.mode, reason: req.body.reason } });
  const tz = req.library.timezone;
  return sendSuccess(
    res,
    { membership: result.membership, payment: result.payment || null, mode: result.mode },
    result.mode === 'resume' ? `Membership reactivated till ${formatDate(result.membership.endDate, tz)}` : `New ${result.membership.planSnapshot.name} period created (${formatDate(result.membership.startDate, tz)} - ${formatDate(result.membership.endDate, tz)})`,
    result.mode === 'resume' ? 200 : 201,
  );
}

export async function cancel(req, res) {
  const membership = await StudentMembership.findOne({ _id: req.params.id, library: req.libraryId });
  if (!membership) throw ApiError.notFound('Membership not found');
  const wasPending = membership.status === 'pending';
  const updated = await cancelMembership(membership, { library: req.library, reason: req.body.reason, actor: req.user, type: 'librarian' });
  await audit(req, wasPending ? 'membership.request_rejected' : 'membership.cancel', { entityType: 'StudentMembership', entityId: membership._id, details: { reason: req.body.reason } });
  await notify({
    library: req.library,
    recipients: [membership.student],
    type: wasPending ? 'membership_application' : 'membership_cancelled',
    title: wasPending ? 'Membership request declined' : 'Membership cancelled',
    message: `Your ${membership.planSnapshot?.name} ${wasPending ? 'request was declined' : 'membership was cancelled'}${req.body.reason ? `: ${req.body.reason}` : ''}.`,
    link: '/student/membership',
  });
  return sendSuccess(res, updated, wasPending ? 'Request declined' : 'Membership cancelled');
}

export async function listMemberships(req, res) {
  const q = req.query;
  const now = new Date();
  const filter = { library: req.libraryId };
  switch (q.status) {
    case 'active':
      Object.assign(filter, { status: { $in: ['active', 'upcoming'] }, startDate: { $lte: now }, endDate: { $gte: now } });
      break;
    case 'expiring':
      Object.assign(filter, { status: 'active', endDate: { $gte: now, $lte: new Date(now.getTime() + 7 * DAY_MS) } });
      break;
    case 'expired':
      Object.assign(filter, { status: { $in: ['active', 'expired'] }, endDate: { $lt: now } });
      break;
    case 'upcoming':
      Object.assign(filter, { status: { $in: ['upcoming', 'active'] }, startDate: { $gt: now } });
      break;
    case 'pending':
    case 'cancelled':
      filter.status = q.status;
      break;
    default:
  }
  if (q.student) filter.student = q.student;
  if (q.plan) filter.plan = q.plan;
  if (q.shift) filter['shifts.shift'] = q.shift;
  if (q.status === 'suspended') filter.status = 'suspended';
  if (q.search && String(q.search).trim()) {
    filter.student = { $in: await User.find({ library: req.libraryId, role: 'student', $or: studentSearchOr(req.library, q.search) }).distinct('_id') };
  }
  const sort = q.status === 'expiring' ? { endDate: 1 } : q.status === 'pending' ? { createdAt: -1 } : { startDate: -1 };
  const tz = req.library.timezone;

  if (q.format === 'pdf' || q.format === 'xlsx') {
    const rows = await StudentMembership.find(filter).sort(sort).limit(10000).populate('student', 'name memberNo mobile').lean();
    return sendTableExport(res, q.format, {
      title: 'Memberships',
      subtitle: q.status ? `Status: ${q.status}` : 'All memberships',
      libraryName: req.library.name,
      filename: `memberships-${dateKey(now, tz)}`,
      summary: [['Records', rows.length], ['Total value', `Rs. ${rows.reduce((s, r) => s + (r.amount || 0), 0).toLocaleString('en-IN')}`]],
      columns: [
        { header: 'Member No.', key: 'memberNo', width: 11 },
        { header: 'Student', key: 'name', width: 26 },
        { header: 'Mobile', key: 'mobile', width: 13 },
        { header: 'Plan', key: 'plan', width: 18 },
        { header: 'Shift / seat', key: 'shifts', width: 22 },
        { header: 'Type', key: 'type', width: 11 },
        { header: 'Start', key: 'start', width: 13 },
        { header: 'End', key: 'end', width: 13 },
        { header: 'Status', key: 'status', width: 11 },
        { header: 'Amount', key: 'amount', width: 11, numFmt: '#,##0.00' },
      ],
      rows: rows.map((m) => ({
        memberNo: m.student?.memberNo,
        name: m.student?.name,
        mobile: m.student?.mobile,
        plan: m.planSnapshot?.name,
        shifts: (m.shifts || []).map((s) => `${s.name}${s.seatNumber ? ` (${s.seatNumber})` : ''}`).join(', '),
        type: m.type,
        start: formatDate(m.startDate, tz),
        end: formatDate(m.endDate, tz),
        status: effectiveStatus(m, now),
        amount: m.amount,
      })),
    });
  }

  const { page, limit, skip } = getPagination(q);
  const [items, total] = await Promise.all([
    StudentMembership.find(filter)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .populate('student', 'name memberNo mobile avatar enrollment')
      .populate('payment', 'status method amount receiptNo utr verification.status verification.submittedAt')
      .populate('cancelledBy', 'name')
      .lean(),
    StudentMembership.countDocuments(filter),
  ]);
  return sendPaginated(res, items.map((m) => ({ ...m, status: effectiveStatus(m, now) })), { page, limit, total });
}

async function findMembership(req) {
  const membership = await StudentMembership.findOne({ _id: req.params.id, library: req.libraryId });
  if (!membership) throw ApiError.notFound('Membership not found');
  return membership;
}

/** Assigns or changes the shifts and seats of a membership (availability is checked on the server). */
export async function changeShifts(req, res) {
  const membership = await findMembership(req);
  const result = await changeMembershipShifts({
    library: req.library,
    membership,
    shiftChoice: parseShiftChoice(req.body),
    actor: req.user,
    reason: req.body.reason,
    amount: req.body.amount,
    payment: paymentFrom(req.body),
  });
  await audit(req, 'membership.shifts', { entityType: 'StudentMembership', entityId: membership._id, details: { shifts: result.membership.shifts.map((s) => ({ name: s.name, seat: s.seatNumber })) } });
  const text = result.membership.shifts.map((s) => `${s.name}${s.seatNumber ? ` (seat ${s.seatNumber})` : ''}`).join(', ');
  return sendSuccess(res, { membership: result.membership, payment: result.payment, warnings: result.warnings }, `Shift updated: ${text}${result.warnings.length ? `. ${result.warnings.join(' ')}` : ''}`);
}

export async function extend(req, res) {
  const membership = await findMembership(req);
  const result = await extendMembership({ library: req.library, membership, days: req.body.days, actor: req.user, reason: req.body.reason, amount: req.body.amount, payment: paymentFrom(req.body) });
  await audit(req, 'membership.extend', { entityType: 'StudentMembership', entityId: membership._id, details: { days: req.body.days, amount: req.body.amount } });
  return sendSuccess(res, result, `Membership extended till ${formatDate(result.membership.endDate, req.library.timezone)}`);
}

export async function suspend(req, res) {
  const membership = await findMembership(req);
  const updated = await suspendMembership({ library: req.library, membership, actor: req.user, reason: req.body.reason });
  await audit(req, 'membership.suspend', { entityType: 'StudentMembership', entityId: membership._id, details: { reason: req.body.reason } });
  return sendSuccess(res, updated, 'Membership suspended');
}

export async function resume(req, res) {
  const membership = await findMembership(req);
  const updated = await resumeMembership({ library: req.library, membership, actor: req.user, reason: req.body.reason });
  await audit(req, 'membership.resume', { entityType: 'StudentMembership', entityId: membership._id });
  return sendSuccess(res, updated, 'Membership resumed');
}
