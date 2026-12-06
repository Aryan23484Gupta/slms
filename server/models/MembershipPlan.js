import mongoose from 'mongoose';

const { Schema } = mongoose;

const membershipPlanSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    durationDays: { type: Number, required: true, min: 1, max: 1095 },
    price: { type: Number, required: true, min: 0, max: 1_000_000 },
    description: { type: String, trim: true, maxlength: 1000, default: '' },
    benefits: { type: [{ type: String, trim: true, maxlength: 120 }], default: [] },
    seatType: { type: String, enum: ['flexible', 'fixed'], default: 'flexible' },
    accessRules: {
      fullDay: { type: Boolean, default: true },
      startTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
      endTime: { type: String, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
      notes: { type: String, trim: true, maxlength: 300 },
    },
    // Optional window during which the plan can be sold (e.g. a seasonal offer).
    validFrom: Date,
    validUntil: Date,
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    // 'custom' = classic plan priced by the librarian. 'duration' = "N months" option of Shift
    // Management: the price comes from the chosen shift(s) x months, less discountPercent.
    kind: { type: String, enum: ['custom', 'duration'], default: 'custom' },
    months: { type: Number, min: 1, max: 36 },
    discountPercent: { type: Number, min: 0, max: 90, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

membershipPlanSchema.index({ library: 1, status: 1, price: 1 });
membershipPlanSchema.index({ library: 1, kind: 1, months: 1 }, { unique: true, partialFilterExpression: { kind: 'duration' } });

membershipPlanSchema.methods.isPurchasable = function isPurchasable(at = new Date()) {
  if (this.status !== 'active') return false;
  if (this.validFrom && this.validFrom > at) return false;
  if (this.validUntil && this.validUntil < at) return false;
  return true;
};

membershipPlanSchema.set('toJSON', { versionKey: false });

export const MembershipPlan = mongoose.model('MembershipPlan', membershipPlanSchema, 'membershipPlans');
