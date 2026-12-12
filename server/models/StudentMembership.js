import mongoose from 'mongoose';

const { Schema } = mongoose;

export const MEMBERSHIP_RECORD_STATUSES = ['pending', 'upcoming', 'active', 'suspended', 'expired', 'cancelled'];

// Shifts the membership covers (snapshot of name/timing/price when booked) and the seat booked in each.
const membershipShiftSchema = new Schema(
  {
    shift: { type: Schema.Types.ObjectId, ref: 'Shift', required: true },
    name: String,
    startTime: String,
    endTime: String,
    price: Number, // 30-day price of the shift when booked
    amount: Number, // this shift's share of the membership amount
    seat: { type: Schema.Types.ObjectId, ref: 'Seat' },
    seatNumber: String,
  },
  { _id: false },
);

const studentMembershipSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    plan: { type: Schema.Types.ObjectId, ref: 'MembershipPlan', required: true },
    // Snapshot so history stays correct even if the plan is edited or deactivated later.
    planSnapshot: {
      name: String,
      durationDays: Number,
      price: Number,
      seatType: String,
      accessRules: { fullDay: Boolean, startTime: String, endTime: String },
    },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true }, // inclusive end (23:59:59.999 local time)
    status: { type: String, enum: MEMBERSHIP_RECORD_STATUSES, default: 'active' },
    type: { type: String, enum: ['new', 'renewal', 'upgrade', 'downgrade'], default: 'new' },
    previousMembership: { type: Schema.Types.ObjectId, ref: 'StudentMembership' },
    payment: { type: Schema.Types.ObjectId, ref: 'Payment' },
    amount: { type: Number, default: 0, min: 0 },
    seat: { type: Schema.Types.ObjectId, ref: 'Seat' },
    // Shift-wise membership. Empty for memberships created before shifts existed (whole-day access).
    shifts: { type: [membershipShiftSchema], default: [] },
    suspendedAt: Date,
    suspendedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    suspendReason: { type: String, trim: true, maxlength: 300 },
    requestedBy: { type: String, enum: ['librarian', 'student'], default: 'librarian' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    notes: { type: String, trim: true, maxlength: 500 },
    activatedAt: Date,
    // Kept while the membership waits for its payment: a later start date the librarian chose, and the
    // fixed seat they picked. Used when the payment is confirmed and the dates are worked out again.
    requestedStartDate: Date,
    requestedSeat: { type: Schema.Types.ObjectId, ref: 'Seat' },
    cancelledAt: Date,
    cancelReason: { type: String, trim: true, maxlength: 300 },
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User' },
    // Why the record was closed: a librarian cancellation, a plan change, removal from the library, etc.
    cancelType: { type: String, enum: ['librarian', 'student', 'plan_change', 'removal', 'refund', 'payment', 'system'] },
    reactivatedAt: Date,
    reactivatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    // Set on the new record when a librarian changes a student's plan mid-term.
    change: {
      fromMembership: { type: Schema.Types.ObjectId, ref: 'StudentMembership' },
      fromPlanName: String,
      fromPrice: Number,
      fromDurationDays: Number,
      remainingDays: Number,
      credit: Number,
      payable: Number,
      policy: String,
    },
    // Refer & earn rewards used on this membership: rupees taken off the price and extra days added.
    referralReward: {
      type: new Schema({ discount: { type: Number, default: 0 }, bonusDays: { type: Number, default: 0 }, baseAmount: Number, count: Number }, { _id: false }),
      default: undefined,
    },
    reminderSentAt: Date,
    expiredNotifiedAt: Date,
  },
  { timestamps: true },
);

studentMembershipSchema.index({ library: 1, student: 1, startDate: -1 });
studentMembershipSchema.index({ library: 1, status: 1, endDate: 1 });
studentMembershipSchema.index({ status: 1, endDate: 1 });
studentMembershipSchema.index({ status: 1, startDate: 1 });
studentMembershipSchema.index({ student: 1, endDate: -1 });
studentMembershipSchema.index({ library: 1, 'shifts.shift': 1, status: 1, endDate: 1 });

studentMembershipSchema.set('toJSON', { versionKey: false });

export const StudentMembership = mongoose.model('StudentMembership', studentMembershipSchema, 'studentMemberships');
