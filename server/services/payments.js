import { Payment, Counter } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { creditReferralForPayment } from './referrals.js';

const round2 = (n) => Math.round(Number(n) * 100) / 100;

export async function nextReceiptNo(library) {
  const seq = await Counter.next(`receipt:${library._id}`);
  return `${library.code}-${String(seq).padStart(6, '0')}`;
}

export async function createPayment({
  library,
  student,
  membership,
  plan,
  amount,
  method,
  status = 'paid',
  purpose = 'membership',
  description,
  reference,
  dueDate,
  actor,
  notes,
  gateway,
  verification,
}) {
  const payment = new Payment({
    library: library._id,
    student: student._id ?? student,
    membership: membership?._id ?? membership,
    plan: plan?._id ?? plan,
    amount: round2(amount),
    method,
    status,
    purpose,
    description: description || (plan?.name ? `${plan.name} plan` : undefined),
    reference,
    dueDate,
    createdBy: actor?._id,
    notes,
    gateway,
    verification,
  });
  if (status === 'paid') {
    payment.paidAt = new Date();
    payment.receiptNo = await nextReceiptNo(library);
    payment.confirmedBy = actor?._id;
  }
  await payment.save();
  if (status === 'paid') await creditReferralForPayment(payment);
  return payment;
}

/**
 * Atomically moves a pending payment to paid. Idempotent: returns { changed: false } when the
 * payment was already processed (e.g. gateway verification and webhook arriving together).
 */
export async function markPaymentPaid(paymentId, { library, actor, method, reference, gatewayPaymentId, requireVerification, session = null, creditReferral = true }) {
  const now = new Date();
  // The receipt number comes from its own counter, outside any transaction, so a retried transaction
  // can't make two payments share one number (a rolled-back attempt only leaves a gap in the sequence).
  const set = { status: 'paid', paidAt: now, receiptNo: await nextReceiptNo(library) };
  if (actor) set.confirmedBy = actor._id;
  if (method) set.method = method;
  if (reference) set.reference = reference;
  if (gatewayPaymentId) set['gateway.paymentId'] = gatewayPaymentId;
  const filter = { _id: paymentId, library: library._id, status: 'pending' };
  if (requireVerification) filter['verification.status'] = requireVerification;
  const current = await Payment.findOne(filter).select('verification utr').session(session).lean();
  const update = { $set: set };
  // A student-submitted UPI payment confirmed by the librarian counts as an approved verification.
  if (current && actor && current.verification?.status && current.verification.status !== 'not_required') {
    set['verification.status'] = 'approved';
    set['verification.reviewedAt'] = now;
    set['verification.reviewedBy'] = actor._id;
    if (current.utr && !reference) set.reference = current.utr;
    update.$push = { 'verification.history': { action: 'approved', utr: current.utr, amount: current.verification.submittedAmount, by: actor._id, byRole: actor.role, at: now } };
  }
  const updated = current ? await Payment.findOneAndUpdate(filter, update, { returnDocument: 'after', session }) : null;
  if (!updated) return { payment: await Payment.findById(paymentId).session(session), changed: false };
  if (creditReferral) await creditReferralForPayment(updated);
  return { payment: updated, changed: true };
}

export async function refundPayment(payment, { amount, reason, method, actor }) {
  if (!['paid', 'partially_refunded'].includes(payment.status)) throw ApiError.badRequest('Only paid payments can be refunded');
  const refundable = round2(payment.amount - (payment.refundedAmount || 0));
  const value = round2(amount ?? refundable);
  if (!(value > 0) || value > refundable) throw ApiError.badRequest(`Refund amount must be between 0.01 and ${refundable}`);
  const refundedAmount = round2((payment.refundedAmount || 0) + value);
  const status = refundedAmount >= payment.amount ? 'refunded' : 'partially_refunded';
  const updated = await Payment.findOneAndUpdate(
    { _id: payment._id, refundedAmount: payment.refundedAmount || 0, status: { $in: ['paid', 'partially_refunded'] } },
    {
      $set: { refundedAmount, status },
      $push: { refunds: { amount: value, reason, method: method || payment.method, refundedAt: new Date(), refundedBy: actor?._id } },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This payment was updated by someone else. Please refresh and try again.');
  return updated;
}
