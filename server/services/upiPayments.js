import QRCode from 'qrcode';
import { Payment, UTR_PATTERN } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { formatDateTime } from '../utils/dates.js';
import { notify, notifyLibrarians } from './notifications.js';
import { recordMembershipEvent } from './membershipEvents.js';
import { studentPaymentOptions } from './memberships.js';

const money = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

export const UPI_ID_PATTERN = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/;

/** Removes spaces/dashes and upper-cases a UTR so "1234 5678-9012" and "123456789012" match. */
export const normalizeUtr = (value) => String(value ?? '').replace(/[\s-]/g, '').toUpperCase();

/**
 * UTR / UPI reference format check. UPI and IMPS references are 12 digits; NEFT/RTGS UTRs are 16-22
 * alphanumeric characters. A format check cannot prove a payment happened: the librarian verifies it.
 */
export function utrProblem(utr) {
  if (!utr) return 'Enter the UTR / UPI transaction reference number';
  if (!UTR_PATTERN.test(utr)) return 'The UTR must be 12-22 letters and digits (UPI references are usually 12 digits)';
  if ((utr.match(/\d/g) || []).length < 6) return 'The UTR must contain at least 6 digits';
  if (/^(.)\1+$/.test(utr)) return 'Enter the real UTR from your UPI app';
  return null;
}

/** Short reference shown in the UPI app's note so the librarian can match the bank entry. */
export const paymentNote = (library, payment) => `${library.code} ${String(payment._id).slice(-8).toUpperCase()}`;

export function buildUpiLink({ upiId, payeeName, amount, note }) {
  if (!UPI_ID_PATTERN.test(String(upiId || ''))) throw ApiError.badRequest('The library UPI ID is not valid');
  const enc = (v) => encodeURIComponent(String(v || '').slice(0, 50));
  // The VPA is validated above and kept unencoded ("@" as is), which every UPI app accepts.
  return `upi://pay?pa=${upiId}&pn=${enc(payeeName)}&am=${round2(amount).toFixed(2)}&cu=INR&tn=${enc(note)}`;
}

async function upiDetails(library, { amount, note }) {
  const options = studentPaymentOptions(library);
  if (!options.upiId) throw ApiError.badRequest('This library has not set up its UPI ID yet. Please contact the library.', { code: 'UPI_NOT_CONFIGURED' });
  const link = buildUpiLink({ upiId: options.upiId, payeeName: options.upiPayeeName, amount, note });
  const qr = await QRCode.toDataURL(link, { errorCorrectionLevel: 'M', margin: 2, width: 360, color: { dark: '#0F172A', light: '#FFFFFF' } });
  return {
    upiId: options.upiId,
    payeeName: options.upiPayeeName,
    amount,
    currency: 'INR',
    note,
    link,
    qr,
    instructions: options.upiInstructions,
    requireScreenshot: options.requireUpiScreenshot,
  };
}

/** Everything a student needs to pay a pending UPI payment: the library's UPI ID, amount, link and QR. */
export async function upiPaymentDetails(library, payment) {
  const details = await upiDetails(library, { amount: payment.amount, note: paymentNote(library, payment) });
  return { paymentId: payment._id, ...details, verification: payment.verification };
}

/** UPI ID, exact amount, link and QR for a plan, shown in the request form before the request exists. */
export async function upiPlanDetails(library, student, plan, amount = plan.price) {
  const ref = student.memberNo ? `M${student.memberNo}` : String(student._id).slice(-6).toUpperCase();
  return { planId: plan._id, planName: plan.name, ...(await upiDetails(library, { amount, note: `${library.code} ${ref}` })) };
}

/**
 * Checks a UTR + amount (+ screenshot) before anything is saved, so a membership request with a wrong
 * amount or a bad/duplicate UTR is refused outright. submitUtr() repeats the checks when it saves.
 */
export async function assertUtrSubmission({ library, utr: rawUtr, amount, expected, screenshot }) {
  const utr = normalizeUtr(rawUtr);
  const problem = utrProblem(utr);
  if (problem) throw ApiError.unprocessable(problem, [{ field: 'utr', message: problem }]);
  const paid = round2(amount);
  if (!(paid > 0)) throw ApiError.unprocessable('Enter the amount you paid', [{ field: 'amount', message: 'Enter the amount you paid' }]);
  if (paid !== round2(expected)) {
    const message = `The amount must match the membership price of ${money(expected)}`;
    throw ApiError.unprocessable(message, [{ field: 'amount', message }]);
  }
  if (studentPaymentOptions(library).requireUpiScreenshot && !screenshot) {
    throw ApiError.unprocessable('Attach a screenshot of the payment', [{ field: 'screenshot', message: 'This library requires a payment screenshot' }]);
  }
  if (await Payment.exists({ utr })) throw ApiError.conflict('This UTR has already been submitted for another payment', { code: 'DUPLICATE_UTR' });
  return { utr, amount: paid };
}

/** Student submits the UTR (and optionally a screenshot) after paying by UPI. Never marks the payment as paid. */
export async function submitUtr({ library, student, payment, utr: rawUtr, amount, screenshot }) {
  if (payment.method !== 'upi') throw ApiError.badRequest('UTR numbers can only be submitted for UPI payments');
  if (payment.status !== 'pending') throw ApiError.badRequest(`This payment is already ${payment.status.replace('_', ' ')}`);
  const state = payment.verification?.status || 'awaiting_utr';
  if (state === 'submitted') throw ApiError.conflict('This payment is already waiting for the librarian to verify it', { code: 'ALREADY_SUBMITTED' });
  if (!['awaiting_utr', 'rejected', 'not_required'].includes(state)) throw ApiError.badRequest('This payment cannot accept a UTR');

  const utr = normalizeUtr(rawUtr);
  const problem = utrProblem(utr);
  if (problem) throw ApiError.unprocessable(problem, [{ field: 'utr', message: problem }]);
  const paid = round2(amount);
  if (!(paid > 0)) throw ApiError.unprocessable('Enter the amount you paid', [{ field: 'amount', message: 'Enter the amount you paid' }]);
  if (paid !== round2(payment.amount)) {
    const message = `The amount must match the membership price of ${money(payment.amount)}`;
    throw ApiError.unprocessable(message, [{ field: 'amount', message }]);
  }
  if (studentPaymentOptions(library).requireUpiScreenshot && !screenshot) {
    throw ApiError.unprocessable('Attach a screenshot of the payment', [{ field: 'screenshot', message: 'This library requires a payment screenshot' }]);
  }
  if ((payment.verification?.history || []).some((h) => h.action === 'rejected' && h.utr === utr)) {
    throw ApiError.conflict('This UTR was already rejected for this payment. Check the reference in your UPI app.', { code: 'UTR_REJECTED' });
  }
  if (await Payment.exists({ utr, _id: { $ne: payment._id } })) {
    throw ApiError.conflict('This UTR has already been submitted for another payment', { code: 'DUPLICATE_UTR' });
  }

  const now = new Date();
  const action = state === 'rejected' ? 'resubmitted' : 'submitted';
  const set = {
    utr,
    'verification.status': 'submitted',
    'verification.submittedAmount': paid,
    'verification.submittedAt': now,
    'verification.rejectionReason': undefined,
  };
  if (screenshot) set['verification.screenshot'] = screenshot;
  const updated = await Payment.findOneAndUpdate(
    { _id: payment._id, student: student._id, status: 'pending', 'verification.status': { $ne: 'submitted' } },
    {
      $set: set,
      $unset: { 'verification.reviewedAt': 1, 'verification.reviewedBy': 1, ...(screenshot ? {} : { 'verification.screenshot': 1 }) },
      $inc: { 'verification.attempts': 1 },
      $push: { 'verification.history': { action, utr, amount: paid, by: student._id, byRole: 'student', at: now } },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This payment was updated by someone else. Please refresh.');

  await recordMembershipEvent({ library, student, membership: payment.membership, payment: updated, type: 'payment_submitted', actor: student, details: { utr, amount: paid, resubmission: action === 'resubmitted' } });
  await notify({
    library,
    recipients: [student._id],
    type: 'payment_submitted',
    title: 'UPI payment submitted',
    message: `We received your UTR ${utr} for ${money(paid)}. The librarian will verify it with the bank statement and then activate your membership.`,
    link: '/student/payments',
    email: false,
  });
  await notifyLibrarians(library._id, {
    type: 'payment_verification',
    title: action === 'resubmitted' ? 'UPI payment resubmitted - verify' : 'New UPI payment awaiting verification',
    message: `${student.name} paid ${money(paid)} by UPI (UTR ${utr}) on ${formatDateTime(now, library.timezone)}. Check your bank/UPI statement and approve or reject it.`,
    link: '/librarian/payments/verification',
    email: false,
  });
  return updated;
}

export async function rejectUpiPayment({ library, actor, payment, reason }) {
  if (payment.verification?.status !== 'submitted' || payment.status !== 'pending') throw ApiError.badRequest('Only payments waiting for verification can be rejected');
  const now = new Date();
  const updated = await Payment.findOneAndUpdate(
    { _id: payment._id, library: library._id, status: 'pending', 'verification.status': 'submitted' },
    {
      $set: { 'verification.status': 'rejected', 'verification.rejectionReason': reason, 'verification.reviewedAt': now, 'verification.reviewedBy': actor._id },
      $unset: { utr: 1 },
      $push: { 'verification.history': { action: 'rejected', utr: payment.utr, amount: payment.verification.submittedAmount, reason, by: actor._id, byRole: actor.role, at: now } },
    },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.conflict('This payment was updated by someone else. Please refresh.');
  await recordMembershipEvent({ library, student: payment.student, membership: payment.membership, payment: updated, type: 'payment_rejected', actor, reason, details: { utr: payment.utr, amount: payment.verification.submittedAmount } });
  await notify({
    library,
    recipients: [payment.student],
    type: 'payment_rejected',
    title: 'UPI payment rejected',
    message: `The librarian could not verify your UPI payment (UTR ${payment.utr}): ${reason}. Your membership is not active yet. Check the UTR in your UPI app and submit it again, or contact the library.`,
    link: '/student/membership',
  });
  return updated;
}
