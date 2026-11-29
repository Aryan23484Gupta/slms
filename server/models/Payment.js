import mongoose from 'mongoose';

const { Schema } = mongoose;

export const PAYMENT_METHODS = ['cash', 'upi', 'online'];
export const PAYMENT_STATUSES = ['pending', 'paid', 'failed', 'refunded', 'partially_refunded', 'cancelled'];
export const REVENUE_STATUSES = ['paid', 'partially_refunded', 'refunded'];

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
    purpose: { type: String, enum: ['membership', 'renewal', 'upgrade', 'downgrade', 'other'], default: 'membership' },
    description: { type: String, trim: true, maxlength: 200 },
    reference: { type: String, trim: true, maxlength: 100 }, // e.g. UPI transaction ID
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

paymentSchema.virtual('netAmount').get(function netAmount() {
  return Math.max(0, (this.amount || 0) - (this.refundedAmount || 0));
});

paymentSchema.set('toJSON', { versionKey: false, virtuals: true });

export const Payment = mongoose.model('Payment', paymentSchema, 'payments');
