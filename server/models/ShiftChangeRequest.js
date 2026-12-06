import mongoose from 'mongoose';

const { Schema } = mongoose;

/** A student's request to move one of their membership's shifts to another shift. */
const shiftChangeRequestSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    membership: { type: Schema.Types.ObjectId, ref: 'StudentMembership', required: true },
    fromShift: { type: Schema.Types.ObjectId, ref: 'Shift' },
    fromShiftName: String,
    toShift: { type: Schema.Types.ObjectId, ref: 'Shift', required: true },
    toShiftName: String,
    preferredSeat: { type: Schema.Types.ObjectId, ref: 'Seat' },
    reason: { type: String, required: true, trim: true, maxlength: 300 },
    status: { type: String, enum: ['pending', 'approved', 'rejected', 'cancelled'], default: 'pending' },
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewedAt: Date,
    reviewNote: { type: String, trim: true, maxlength: 300 },
    assignedSeatNumber: String,
  },
  { timestamps: true },
);

shiftChangeRequestSchema.index({ library: 1, status: 1, createdAt: -1 });
shiftChangeRequestSchema.index({ student: 1, createdAt: -1 });
// One open request per student at a time.
shiftChangeRequestSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });
shiftChangeRequestSchema.set('toJSON', { versionKey: false });

export const ShiftChangeRequest = mongoose.model('ShiftChangeRequest', shiftChangeRequestSchema, 'shiftChangeRequests');
