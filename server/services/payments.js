import { Payment, Counter } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';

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
  });
  if (status === 'paid') {
    payment.paidAt = new Date();
    payment.receiptNo = await nextReceiptNo(library);
    payment.confirmedBy = actor?._id;
  }
  await payment.save();
  return payment;
}

/**
 * Atomically moves a pending payment to paid. Idempotent: returns { changed: false } when the
 * payment was already processed (e.g. gateway verification and webhook arriving together).
 */
export async function markPaymentPaid(paymentId, { library, actor, method, reference, gatewayPaymentId }) {
  const set = { status: 'paid', paidAt: new Date(), receiptNo: await nextReceiptNo(library) };
  if (actor) set.confirmedBy = actor._id;
  if (method) set.method = method;
  if (reference) set.reference = reference;
  if (gatewayPaymentId) set['gateway.paymentId'] = gatewayPaymentId;
  const updated = await Payment.findOneAndUpdate({ _id: paymentId, library: library._id, status: 'pending' }, { $set: set }, { returnDocument: 'after' });
  if (!updated) return { payment: await Payment.findById(paymentId), changed: false };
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
