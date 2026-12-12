import mongoose from 'mongoose';

const { Schema } = mongoose;

export const REFERRAL_STATUSES = ['pending', 'earned', 'redeemed', 'cancelled'];
export const REFERRAL_REWARD_TYPES = ['days', 'discount'];

/**
 * One student bringing a friend to the library.
 *  - pending: the friend joined with the referrer's code but has not paid for a membership yet;
 *  - earned: the friend's first membership payment was received, so the referrer has a reward waiting;
 *  - redeemed: the reward was used on one of the referrer's later memberships (renewal);
 *  - cancelled: the librarian withdrew the reward (or the friend left before paying).
 * The reward (bonus days or a discount in rupees) is copied from the library settings when it is earned.
 */
const referralSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    referrer: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    referred: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    code: { type: String, trim: true, uppercase: true },
    status: { type: String, enum: REFERRAL_STATUSES, default: 'pending' },
    reward: {
      type: { type: String, enum: REFERRAL_REWARD_TYPES },
      value: { type: Number, min: 0 },
    },
    earnedAt: Date,
    earnedPayment: { type: Schema.Types.ObjectId, ref: 'Payment' },
    redeemedAt: Date,
    redeemedMembership: { type: Schema.Types.ObjectId, ref: 'StudentMembership' },
    // Discount actually taken off the renewal (can be less than the reward when the plan cost less).
    redeemedAmount: Number,
    cancelledAt: Date,
    cancelledBy: { type: Schema.Types.ObjectId, ref: 'User' },
    cancelReason: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true },
);

referralSchema.index({ referred: 1 }, { unique: true });
referralSchema.index({ library: 1, referrer: 1, status: 1, earnedAt: 1 });
referralSchema.index({ library: 1, status: 1, createdAt: -1 });
referralSchema.index({ redeemedMembership: 1 });

referralSchema.set('toJSON', { versionKey: false });

export const Referral = mongoose.model('Referral', referralSchema, 'referrals');
