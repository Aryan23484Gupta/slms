import mongoose from 'mongoose';

const { Schema } = mongoose;

export const PAYMENT_METHODS = ['cash', 'upi', 'online'];
export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'partially_refunded', 'cancelled'];
export const REVENUE_STATUSES = ['paid', 'partially_refunded', 'refunded'];

export const UTR_PATTERN = /^[A-Z0-9]{12,22}$/;
export const VERIFICATION_STATUSES = ['not_required', 'awaiting_utr', 'submitted', 'approved', 'rejected'];

const verificationEventSchema = new Schema(
  {
    action: { type: String, enum: ['submitted', 'approved', 'rejected', 'resubmitted'], required: true },
    utr: String,
    amount: Number,
    reason: { type: String, trim: true, maxlength: 300 },
    by: { type: Schema.Types.ObjectId, ref: 'User' },
    byRole: String,
    at: { type: Date, default: Date.now },
  },
  { _id: false },
);

const refundSchema = new Schema(
  {
    amount: { type: Number, required: true, min: 0.01 },
    reason: { type: String, trim: true, maxlength: 300 },
    method: { type: String, enum: PAYMENT_METHODS },
    refundedAt: { type: Date, default: Date.now },
    refundedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { _id: false },
);

// Card numbers, UPI PINs and similar secrets are never stored - only references/IDs.
const paymentSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    membership: { type: Schema.Types.ObjectId, ref: 'StudentMembership' },
    plan: { type: Schema.Types.ObjectId, ref: 'MembershipPlan' },
    receiptNo: String,
    amount: { type: Number, required: true, min: 0 },
    currency: { type: String, default: 'INR' },
    method: { type: String, enum: PAYMENT_METHODS, required: true },
    status: { type: String, enum: PAYMENT_STATUSES, default: 'pending' },
    purpose: { type: String, enum: ['membership', 'renewal', 'upgrade', 'downgrade', 'locker', 'other'], default: 'membership' },
    description: { type: String, trim: true, maxlength: 200 },
    reference: { type: String, trim: true, maxlength: 100 }, // e.g. UPI transaction ID
    // UPI transaction reference (UTR) submitted by the student. Unique across the platform while it is
    // attached to a payment; a rejected UTR moves to verification.history so the student can resubmit.
    utr: { type: String, trim: true, uppercase: true, match: UTR_PATTERN },
    // Manual verification of student-submitted UPI payments. Entering a UTR never marks a payment paid:
    // only a librarian approval (or a verified gateway payment) does.
    verification: {
      status: { type: String, enum: VERIFICATION_STATUSES, default: 'not_required' },
      submittedAmount: Number,
      screenshot: String, // private file key (served only through an authorised endpoint)
      submittedAt: Date,
      reviewedAt: Date,
      reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
      rejectionReason: { type: String, trim: true, maxlength: 300 },
      attempts: { type: Number, default: 0 },
      history: { type: [verificationEventSchema], default: [] },
    },
    gateway: {
      provider: String,
      orderId: String,
      paymentId: String,
    },
    paidAt: Date,
    dueDate: Date,
    confirmedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    refundedAmount: { type: Number, default: 0, min: 0 },
    refunds: { type: [refundSchema], default: [] },
    reminderSentAt: Date,
    reminderCount: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    notes: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);

paymentSchema.index({ library: 1, receiptNo: 1 }, { unique: true, partialFilterExpression: { receiptNo: { $type: 'string' } } });
paymentSchema.index({ library: 1, status: 1, createdAt: -1 });
paymentSchema.index({ library: 1, paidAt: -1 });
paymentSchema.index({ library: 1, student: 1, createdAt: -1 });
paymentSchema.index({ 'gateway.orderId': 1 }, { unique: true, partialFilterExpression: { 'gateway.orderId': { $type: 'string' } } });
paymentSchema.index({ status: 1, createdAt: 1 });
paymentSchema.index({ utr: 1 }, { unique: true, partialFilterExpression: { utr: { $type: 'string' } } });
paymentSchema.index({ library: 1, 'verification.status': 1, 'verification.submittedAt': -1 });

paymentSchema.virtual('netAmount').get(function netAmount() {
  return Math.max(0, (this.amount || 0) - (this.refundedAmount || 0));
});

paymentSchema.set('toJSON', { versionKey: false, virtuals: true });

export const Payment = mongoose.model('Payment', paymentSchema, 'payments');
