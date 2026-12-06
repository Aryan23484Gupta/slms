import mongoose from 'mongoose';

const { Schema } = mongoose;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * A study shift of a library (e.g. Morning 05:00-11:00). Every shift has its own capacity, price and
 * seat bookings, so the same seat can be booked by different students in non-overlapping shifts.
 * `price` is the membership price for 30 days; a plan of N days costs price x N / 30 (rounded).
 */
const shiftSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    name: { type: String, required: true, trim: true, maxlength: 60 },
    description: { type: String, trim: true, maxlength: 300, default: '' },
    startTime: { type: String, required: true, match: TIME },
    endTime: { type: String, required: true, match: TIME },
    capacity: { type: Number, required: true, min: 1, max: 10000 },
    price: { type: Number, required: true, min: 0, max: 1_000_000 },
    // Seats students of this shift may book. Empty = every seat of the library.
    seats: { type: [{ type: Schema.Types.ObjectId, ref: 'Seat' }], default: [] },
    status: { type: String, enum: ['active', 'inactive'], default: 'active' },
    sortOrder: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);

shiftSchema.index({ library: 1, name: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } });
shiftSchema.index({ library: 1, status: 1, startTime: 1 });
shiftSchema.set('toJSON', { versionKey: false });

export const Shift = mongoose.model('Shift', shiftSchema, 'shifts');
