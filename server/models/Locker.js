import mongoose from 'mongoose';

const { Schema } = mongoose;

export const LOCKER_STATUSES = ['pending', 'active', 'rejected', 'cancelled', 'released', 'expired'];

/**
 * A student's locker: a request ('pending') that the librarian approves by giving a locker number
 * ('active'), or rejects. An active locker ends when it is released, or on validUntil ('expired').
 * Lockers are free with Full Day / Full Night memberships; otherwise the library's monthly locker
 * price is charged on approval and the locker is valid for 30 days.
 */
const lockerSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    membership: { type: Schema.Types.ObjectId, ref: 'StudentMembership' },
    status: { type: String, enum: LOCKER_STATUSES, default: 'pending' },
    lockerNumber: { type: Number, min: 1 },
    free: { type: Boolean, default: false },
    amount: { type: Number, default: 0, min: 0 },
    payment: { type: Schema.Types.ObjectId, ref: 'Payment' },
    validUntil: Date,
    note: { type: String, trim: true, maxlength: 300 },
    requestedBy: { type: String, enum: ['student', 'librarian'], default: 'student' },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
    rejectReason: { type: String, trim: true, maxlength: 300 },
    endedAt: Date,
    endReason: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true },
);

// One open request/locker per student, and one student per locker number.
lockerSchema.index({ library: 1, student: 1 }, { unique: true, partialFilterExpression: { status: { $in: ['pending', 'active'] } } });
lockerSchema.index({ library: 1, lockerNumber: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
lockerSchema.index({ library: 1, status: 1, createdAt: -1 });
lockerSchema.set('toJSON', { versionKey: false });

export const Locker = mongoose.model('Locker', lockerSchema, 'lockers');
