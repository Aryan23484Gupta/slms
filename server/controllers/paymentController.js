import { Library, MembershipPlan, Payment, Seat, StudentMembership, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, searchRegex, sendPaginated, sendSuccess, setContentDisposition, toObjectId } from '../utils/http.js';
import { dateKey, endOfDay, formatDateTime, resolveRange } from '../utils/dates.js';
import { audit } from '../services/audit.js';
import { notify } from '../services/notifications.js';
import { createPayment, refundPayment } from '../services/payments.js';
import { listTransactions } from '../services/transactions.js';
import { cancelMembership, confirmPaymentAndActivate, createMembershipRequest } from '../services/memberships.js';
import { purchasablePlanFilter } from '../services/libraries.js';
import { receiptPdf, rupees, sendTableExport } from '../services/documents.js';
import { receiptLogo } from '../services/receipt.js';
import * as razorpay from '../services/razorpay.js';
import { config } from '../config/env.js';
import { findLibraryStudent } from './studentController.js';
import { rejectUpiPayment } from '../services/upiPayments.js';
import { privateFilePath } from '../middleware/upload.js';
import { membershipCode } from '../services/idCard.js';

const RECEIPT_STATUSES = ['paid', 'partially_refunded', 'refunded'];

async function findPayment(req, id) {
  const filter = { _id: id, library: req.libraryId };
  if (req.user.role === 'student') filter.student = req.user._id; // students can only see their own records
  const payment = await Payment.findOne(filter);
  if (!payment) throw ApiError.notFound('Payment not found');
  return payment;
}

function buildFilter(req) {
  const q = req.query;
  const filter = { library: req.libraryId };
  if (q.status) filter.status = q.status;
  if (q.method) filter.method = q.method;
  // Cast explicitly: this filter is also used in an aggregation, which does not auto-cast like find().
  if (q.student) filter.student = toObjectId(q.student);
  if (q.verification) filter['verification.status'] = q.verification;
  if (q.from || q.to) {
    const { start, end } = resolveRange(q, req.library.timezone);
    filter[q.status === 'pending' ? 'createdAt' : 'paidAt'] = { $gte: start, $lte: end };
  }
  return filter;
}

export async function listPayments(req, res) {
  const q = req.query;
  const filter = buildFilter(req);
  if (q.search && String(q.search).trim()) {
    const term = String(q.search).trim();
    const students = await User.find({ library: req.libraryId, role: 'student', name: searchRegex(term) }).distinct('_id');
    filter.$or = [{ receiptNo: searchRegex(term) }, { reference: searchRegex(term) }, { utr: searchRegex(term.replace(/[\s-]/g, '')) }, { student: { $in: students } }];
  }
  const tz = req.library.timezone;

  const totals = await Payment.aggregate([
    { $match: filter },
    { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' }, refunded: { $sum: '$refundedAmount' } } },
  ]);
  const summary = { count: totals[0]?.count || 0, amount: totals[0]?.amount || 0, refunded: totals[0]?.refunded || 0 };

  if (q.format === 'pdf' || q.format === 'xlsx') {
    const rows = await Payment.find(filter).sort({ createdAt: -1 }).limit(10000).populate('student', 'name memberNo').lean();
    return sendTableExport(res, q.format, {
      title: q.status === 'pending' ? 'Pending payments' : 'Payments',
      subtitle: q.from || q.to ? `${q.from || ''} to ${q.to || ''}` : undefined,
      libraryName: req.library.name,
      filename: `payments-${dateKey(new Date(), tz)}`,
      summary: [
        ['Records', summary.count],
        ['Total amount', rupees(summary.amount)],
        ['Refunded', rupees(summary.refunded)],
      ],
      columns: [
        { header: 'Receipt No.', key: 'receiptNo', width: 16 },
        { header: 'Date', key: 'date', width: 20 },
        { header: 'Student', key: 'name', width: 24 },
        { header: 'Member No.', key: 'memberNo', width: 11 },
        { header: 'Description', key: 'description', width: 22 },
        { header: 'Method', key: 'method', width: 9 },
        { header: 'Status', key: 'status', width: 16 },
        { header: 'Amount', key: 'amount', width: 12, numFmt: '#,##0.00' },
        { header: 'Refunded', key: 'refundedAmount', width: 11, numFmt: '#,##0.00' },
      ],
      rows: rows.map((p) => ({
        ...p,
        date: formatDateTime(p.paidAt || p.createdAt, tz),
        name: p.student?.name,
        memberNo: p.student?.memberNo,
        method: p.method.toUpperCase(),
      })),
    });
  }

  const { page, limit, skip } = getPagination(q);
  const [items, total] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('student', 'name memberNo mobile avatar').lean(),
    Payment.countDocuments(filter),
  ]);
  return sendPaginated(res, items, { page, limit, total }, { summary });
}

export async function getPayment(req, res) {
  const payment = await findPayment(req, req.params.id);
  await payment.populate([{ path: 'student', select: 'name memberNo mobile email avatar' }, { path: 'membership', select: 'planSnapshot startDate endDate status' }]);
  if (req.user.role !== 'librarian') return sendSuccess(res, payment);
  // The librarian's transaction page also names who recorded the money.
  await payment.populate([{ path: 'confirmedBy', select: 'name' }, { path: 'refunds.refundedBy', select: 'name' }]);
  return sendSuccess(res, payment);
}

/** GET /payments/history - payments, refunds and expenses in one list (see services/transactions.js). */
export async function transactionHistory(req, res) {
  const q = req.query;
  const wholeAccount = Boolean(q.student || q.category);
  const month = q.month || (wholeAccount ? undefined : dateKey(new Date(), req.library.timezone).slice(0, 7));
  const { page, limit, skip } = getPagination(q, { defaultLimit: 30 });
  const { items, total, summary, months } = await listTransactions({
    library: req.library,
    month,
    student: q.student,
    category: q.category,
    direction: q.direction,
    method: q.method,
    search: q.search,
    skip,
    limit,
  });
  return sendPaginated(res, items, { page, limit, total }, { month: month || null, summary, months });
}

/** Standalone payment (e.g. dues, locker fee). Membership payments are created by the membership endpoints. */
export async function recordPayment(req, res) {
  const b = req.body;
  const student = await findLibraryStudent(req.libraryId, b.studentId);
  const payment = await createPayment({
    library: req.library,
    student,
    amount: b.amount,
    method: b.method,
    status: b.status || 'paid',
    purpose: b.purpose || 'other',
    description: b.description,
    reference: b.reference,
    notes: b.notes,
    dueDate: b.status === 'pending' && b.dueDate ? endOfDay(b.dueDate, req.library.timezone) : undefined,
    actor: req.user,
  });
  if (payment.status === 'paid') {
    await notify({
      library: req.library,
      recipients: [student._id],
      type: 'payment_confirmation',
      title: 'Payment received',
      message: `We received ${rupees(payment.amount)} for ${payment.description} (receipt ${payment.receiptNo}).`,
      link: '/student/payments',
    });
  }
  await audit(req, 'payment.record', { entityType: 'Payment', entityId: payment._id, details: { amount: payment.amount, method: payment.method, status: payment.status } });
  return sendSuccess(res, payment, payment.status === 'paid' ? `Payment recorded - receipt ${payment.receiptNo}` : 'Pending payment recorded', 201);
}

/** Librarian confirms that a cash/UPI payment was received. */
export async function confirmPayment(req, res) {
  const payment = await findPayment(req, req.params.id);
  if (payment.status !== 'pending') throw ApiError.badRequest(`This payment is already ${payment.status.replace('_', ' ')}`);
  if (payment.verification?.status === 'submitted' && req.body.method && req.body.method !== 'upi') {
    throw ApiError.badRequest('The student submitted a UPI reference for this payment. Approve or reject it in Payment verification.');
  }
  const method = req.body.method || (payment.method === 'online' ? 'cash' : payment.method);
  const result = await confirmPaymentAndActivate(payment._id, { library: req.library, actor: req.user, method, reference: req.body.reference });
  await audit(req, 'payment.confirm', { entityType: 'Payment', entityId: payment._id, details: { method, amount: payment.amount } });
  return sendSuccess(res, result, `Payment confirmed - receipt ${result.payment.receiptNo}`);
}

export async function refund(req, res) {
  const payment = await findPayment(req, req.params.id);
  const updated = await refundPayment(payment, { amount: req.body.amount, reason: req.body.reason, actor: req.user });
  if (req.body.cancelMembership && payment.membership) {
    const membership = await StudentMembership.findById(payment.membership);
    if (membership && ['active', 'upcoming'].includes(membership.status)) await cancelMembership(membership, { library: req.library, reason: `Refunded: ${req.body.reason}` });
  }
  await notify({
    library: req.library,
    recipients: [payment.student],
    type: 'payment_confirmation',
    title: 'Refund processed',
    message: `A refund of ${rupees(updated.refunds.at(-1).amount)} was recorded for receipt ${payment.receiptNo}.`,
    link: '/student/payments',
  });
  await audit(req, 'payment.refund', { entityType: 'Payment', entityId: payment._id, details: { amount: updated.refunds.at(-1).amount, reason: req.body.reason } });
  return sendSuccess(res, updated, 'Refund recorded');
}

export async function cancelPayment(req, res) {
  const payment = await findPayment(req, req.params.id);
  if (payment.status !== 'pending') throw ApiError.badRequest('Only pending payments can be cancelled');
  const updated = await Payment.findOneAndUpdate({ _id: payment._id, status: 'pending' }, { $set: { status: 'cancelled' } }, { returnDocument: 'after' });
  if (!updated) throw ApiError.conflict('Payment status changed. Please refresh.');
  if (payment.membership) {
    const membership = await StudentMembership.findById(payment.membership);
    if (membership?.status === 'pending') await cancelMembership(membership, { library: req.library, reason: 'Payment cancelled' });
  }
  await audit(req, 'payment.cancel', { entityType: 'Payment', entityId: payment._id });
  return sendSuccess(res, updated, 'Pending payment cancelled');
}

export async function remind(req, res) {
  const payment = await findPayment(req, req.params.id);
  if (payment.status !== 'pending') throw ApiError.badRequest('Reminders can only be sent for pending payments');
  await notify({
    library: req.library,
    recipients: [payment.student],
    type: 'payment_reminder',
    title: 'Payment reminder',
    message: `A payment of ${rupees(payment.amount)} for ${payment.description || 'your membership'} is pending. Please pay at the library desk.`,
    link: '/student/payments',
    sms: true,
  });
  payment.reminderSentAt = new Date();
  payment.reminderCount += 1;
  await payment.save();
  return sendSuccess(res, null, 'Reminder sent');
}

export async function downloadReceipt(req, res) {
  const payment = await findPayment(req, req.params.id);
  if (!RECEIPT_STATUSES.includes(payment.status)) throw ApiError.badRequest('A receipt is available once the payment is confirmed');
  const [library, student, membership] = await Promise.all([
    Library.findById(payment.library).populate('state', 'name').populate('city', 'name').lean(),
    User.findById(payment.student).lean(),
    payment.membership ? StudentMembership.findById(payment.membership).lean() : null,
  ]);
  const term = membership && membership.status !== 'pending' ? membership : null;
  const [seat, termPayments, logo] = await Promise.all([
    term?.seat && !term.shifts?.some((s) => s.seatNumber) ? Seat.findById(term.seat).select('number').lean() : null,
    term ? Payment.find({ membership: term._id, status: { $in: RECEIPT_STATUSES } }).select('amount refundedAmount').lean() : null,
    receiptLogo(library.logo),
  ]);
  const settledAmount = termPayments ? termPayments.reduce((sum, p) => sum + Math.max(0, (p.amount || 0) - (p.refundedAmount || 0)), 0) : undefined;
  const pdf = receiptPdf({
    library,
    student,
    payment,
    membership: term,
    memberCode: membershipCode(library, student),
    seatNumber: seat?.number || null,
    termFee: term ? Math.max(term.amount || 0, settledAmount || 0) : undefined,
    settledAmount,
    logo,
    locationText: [library.city?.name, library.state?.name, library.pincode].filter(Boolean).join(', '),
  });
  res.setHeader('Content-Type', 'application/pdf');
  setContentDisposition(res, `receipt-${payment.receiptNo}.pdf`);
  return res.send(pdf);
}

// ---------------- Online payments (Razorpay) ----------------

export async function createGatewayOrder(req, res) {
  if (!razorpay.isRazorpayEnabled()) throw ApiError.badRequest('Online payments are not enabled for this platform yet. Please pay at the library desk.');
  const library = req.library;
  const student = req.user;

  let payment;
  if (req.body.paymentId) {
    payment = await Payment.findOne({ _id: req.body.paymentId, student: student._id, method: 'online', status: 'pending' });
    if (!payment?.gateway?.orderId) throw ApiError.notFound('Pending online payment not found');
  } else {
    if (!req.body.planId) throw ApiError.unprocessable('Choose a plan', [{ field: 'planId', message: 'Choose a plan' }]);
    const plan = await MembershipPlan.findOne({ _id: req.body.planId, ...purchasablePlanFilter(library._id) });
    if (!plan) throw ApiError.badRequest('This plan is not available');
    if (plan.price <= 0) throw ApiError.badRequest('This plan is free - request it to pay at the desk instead');
    const created = await createMembershipRequest({ library, student, plan, method: 'online' });
    payment = created.payment;
    if (!(payment.amount > 0)) {
      // Referral rewards can cover the whole price: nothing to pay online.
      await cancelMembership(created.membership, { library, reason: 'Nothing to pay online', actor: student, type: 'student' });
      throw ApiError.badRequest('Your referral rewards cover this plan. Request it with "Pay at desk" instead.', { code: 'NOTHING_TO_PAY' });
    }
    try {
      const order = await razorpay.createOrder({
        amount: payment.amount,
        receipt: String(payment._id),
        notes: { libraryId: library.libraryId, studentId: String(student._id), plan: plan.name },
      });
      payment.gateway = { provider: 'razorpay', orderId: order.id };
      await payment.save();
    } catch (err) {
      await cancelMembership(created.membership, { library, reason: 'Payment order could not be created' });
      await Payment.updateOne({ _id: payment._id }, { $set: { status: 'failed' } });
      throw err;
    }
  }
  return sendSuccess(res, {
    keyId: config.razorpay.keyId,
    orderId: payment.gateway.orderId,
    amount: Math.round(payment.amount * 100),
    currency: 'INR',
    paymentId: payment._id,
    name: library.name,
    description: payment.description,
    prefill: { name: student.name, email: student.email, contact: student.mobile },
  });
}

/** Called after Razorpay Checkout succeeds; the signature and payment are verified on the server. */
export async function verifyGatewayPayment(req, res) {
  if (!razorpay.isRazorpayEnabled()) throw ApiError.badRequest('Online payments are not enabled');
  const { razorpay_order_id: orderId, razorpay_payment_id: gatewayPaymentId, razorpay_signature: signature } = req.body;
  const payment = await Payment.findOne({ 'gateway.orderId': orderId, student: req.user._id, library: req.libraryId });
  if (!payment) throw ApiError.notFound('Payment order not found');
  if (!razorpay.verifyCheckoutSignature({ orderId, paymentId: gatewayPaymentId, signature })) {
    await audit(req, 'payment.gateway_signature_invalid', { entityType: 'Payment', entityId: payment._id });
    throw ApiError.badRequest('Payment verification failed. If money was deducted it will be reconciled automatically.');
  }
  if (payment.status === 'pending') {
    let remote = await razorpay.fetchPayment(gatewayPaymentId);
    if (remote.order_id !== orderId || remote.amount !== Math.round(payment.amount * 100)) throw ApiError.badRequest('Payment details do not match the order');
    if (remote.status === 'authorized') remote = await razorpay.capturePayment(gatewayPaymentId, payment.amount);
    if (remote.status !== 'captured') throw ApiError.badRequest(`Payment is ${remote.status}. Please try again.`);
  }
  const result = await confirmPaymentAndActivate(payment._id, { library: req.library, gatewayPaymentId });
  await audit(req, 'payment.gateway_verified', { entityType: 'Payment', entityId: payment._id, details: { gatewayPaymentId } });
  return sendSuccess(res, result, 'Payment successful');
}

/** Razorpay webhook (raw body). Handles payments whose browser callback never reached us. */
export async function gatewayWebhook(req, res) {
  const signature = req.get('x-razorpay-signature');
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
  if (!razorpay.verifyWebhookSignature(raw, signature)) return res.status(400).json({ success: false, message: 'Invalid signature' });
  let event;
  try {
    event = JSON.parse(raw.toString('utf8'));
  } catch {
    return res.status(400).json({ success: false, message: 'Invalid payload' });
  }
  if (['payment.captured', 'order.paid'].includes(event.event)) {
    const entity = event.payload?.payment?.entity;
    const payment = entity?.order_id ? await Payment.findOne({ 'gateway.orderId': entity.order_id }) : null;
    if (payment && payment.status === 'pending' && entity.amount === Math.round(payment.amount * 100)) {
      const library = await Library.findById(payment.library);
      await confirmPaymentAndActivate(payment._id, { library, gatewayPaymentId: entity.id });
      await audit(null, 'payment.gateway_webhook', { library: payment.library, entityType: 'Payment', entityId: payment._id, details: { event: event.event } });
    }
  } else if (event.event === 'payment.failed') {
    const orderId = event.payload?.payment?.entity?.order_id;
    if (orderId) await Payment.updateOne({ 'gateway.orderId': orderId, status: 'pending' }, { $set: { notes: 'Last gateway attempt failed' } });
  }
  return res.json({ success: true });
}

// ---------------- UPI payment verification (librarian) ----------------

const VERIFY_POPULATE = [
  { path: 'student', select: 'name memberNo mobile email avatar enrollment' },
  { path: 'membership', select: 'planSnapshot startDate endDate status type' },
  { path: 'verification.reviewedBy', select: 'name' },
];

/** Student-submitted UPI payments with their UTR, amount and review state. */
export async function listVerifications(req, res) {
  const q = req.query;
  const status = q.status || 'submitted';
  const base = { library: req.libraryId, method: 'upi', 'verification.status': { $in: ['awaiting_utr', 'submitted', 'approved', 'rejected'] } };
  const filter = { ...base };
  if (status !== 'all') filter['verification.status'] = status;
  if (q.search && String(q.search).trim()) {
    const term = String(q.search).trim();
    const students = await User.find({ library: req.libraryId, role: 'student', $or: [{ name: searchRegex(term) }, { mobile: searchRegex(term.replace(/\D/g, '') || term) }] }).distinct('_id');
    filter.$or = [{ utr: searchRegex(term.replace(/[\s-]/g, '')) }, { 'verification.history.utr': searchRegex(term.replace(/[\s-]/g, '')) }, { receiptNo: searchRegex(term) }, { student: { $in: students } }];
  }
  const { page, limit, skip } = getPagination(q);
  const sort = status === 'submitted' ? { 'verification.submittedAt': 1 } : { 'verification.submittedAt': -1, createdAt: -1 };
  const [items, total, counts] = await Promise.all([
    Payment.find(filter).sort(sort).skip(skip).limit(limit).populate(VERIFY_POPULATE).lean(),
    Payment.countDocuments(filter),
    Payment.aggregate([{ $match: base }, { $group: { _id: '$verification.status', count: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
  ]);
  const summary = Object.fromEntries(counts.map((c) => [c._id, { count: c.count, amount: c.amount }]));
  return sendPaginated(
    res,
    items.map((p) => ({
      ...p,
      hasScreenshot: Boolean(p.verification?.screenshot),
      verification: { ...p.verification, screenshot: undefined },
      student: p.student ? { ...p.student, membershipId: membershipCode(req.library, p.student) } : null,
    })),
    { page, limit, total },
    { summary },
  );
}

export async function getVerification(req, res) {
  const payment = await findPayment(req, req.params.id);
  await payment.populate([...VERIFY_POPULATE, { path: 'verification.history.by', select: 'name role' }]);
  const out = payment.toJSON();
  out.hasScreenshot = Boolean(out.verification?.screenshot);
  if (out.verification) delete out.verification.screenshot;
  if (out.student?._id) out.student.membershipId = membershipCode(req.library, out.student);
  return sendSuccess(res, out);
}

/** Approves a submitted UPI payment after the librarian has checked it against the bank statement. */
export async function approveVerification(req, res) {
  const payment = await findPayment(req, req.params.id);
  if (payment.status !== 'pending' || payment.verification?.status !== 'submitted') {
    throw ApiError.badRequest(payment.status === 'paid' ? 'This payment is already approved' : 'Only payments waiting for verification can be approved');
  }
  const result = await confirmPaymentAndActivate(payment._id, { library: req.library, actor: req.user, method: 'upi', reference: payment.utr, requireVerification: 'submitted' });
  if (!result.changed) throw ApiError.conflict('This payment was updated by someone else. Please refresh.');
  await audit(req, 'payment.upi_approved', { entityType: 'Payment', entityId: payment._id, details: { utr: payment.utr, amount: payment.amount, note: req.body.note } });
  return sendSuccess(res, result, `Payment approved - receipt ${result.payment.receiptNo}. The membership is now active.`);
}

export async function rejectVerification(req, res) {
  const payment = await findPayment(req, req.params.id);
  const updated = await rejectUpiPayment({ library: req.library, actor: req.user, payment, reason: req.body.reason });
  await audit(req, 'payment.upi_rejected', { entityType: 'Payment', entityId: payment._id, details: { utr: payment.utr, reason: req.body.reason } });
  return sendSuccess(res, updated, 'Payment rejected. The student was notified and can resubmit.');
}

/** Payment screenshot (private file) for the student who uploaded it or their library's librarian. */
export async function paymentScreenshot(req, res) {
  const payment = await findPayment(req, req.params.id);
  const file = privateFilePath(payment.verification?.screenshot);
  if (!file) throw ApiError.notFound('No screenshot was uploaded for this payment');
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.sendFile(file);
}
