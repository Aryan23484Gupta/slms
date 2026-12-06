import mongoose from 'mongoose';

const { Schema } = mongoose;

/**
 * One seat booked for one shift of one membership, for the membership's dates. Two reservations of a
 * seat conflict when their dates overlap AND their shift times overlap (see services/shifts.js). All
 * reservation writes run under a per-library lock, so concurrent requests can never double-book a seat.
 */
const seatReservationSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    seat: { type: Schema.Types.ObjectId, ref: 'Seat' },
    seatNumber: String,
    shift: { type: Schema.Types.ObjectId, ref: 'Shift', required: true },
    // Snapshot of the shift timing when booked, so editing a shift later never silently creates overlaps.
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    membership: { type: Schema.Types.ObjectId, ref: 'StudentMembership', required: true },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    status: { type: String, enum: ['active', 'released'], default: 'active' },
    releasedAt: Date,
    releaseReason: { type: String, trim: true, maxlength: 200 },
  },
  { timestamps: true },
);

seatReservationSchema.index({ library: 1, seat: 1, status: 1, endDate: 1 });
seatReservationSchema.index({ library: 1, shift: 1, status: 1, endDate: 1 });
seatReservationSchema.index({ membership: 1, status: 1 });
seatReservationSchema.index({ student: 1, status: 1, endDate: -1 });
// A membership books each of its shifts once.
seatReservationSchema.index({ membership: 1, shift: 1 }, { unique: true, partialFilterExpression: { status: 'active' } });
seatReservationSchema.set('toJSON', { versionKey: false });

export const SeatReservation = mongoose.model('SeatReservation', seatReservationSchema, 'seatReservations');
