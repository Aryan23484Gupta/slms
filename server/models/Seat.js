import mongoose from 'mongoose';

const { Schema } = mongoose;

export const SEAT_STATUSES = ['available', 'occupied', 'reserved', 'maintenance'];

const seatSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    number: { type: String, required: true, trim: true, maxlength: 20 },
    floor: { type: String, trim: true, default: 'Ground Floor', maxlength: 40 },
    room: { type: String, trim: true, default: 'Main Hall', maxlength: 40 },
    status: { type: String, enum: SEAT_STATUSES, default: 'available' },
    // Fixed seating: seat reserved for a student for the length of their membership.
    reservedFor: { type: Schema.Types.ObjectId, ref: 'User' },
    reservedMembership: { type: Schema.Types.ObjectId, ref: 'StudentMembership' },
    reservedUntil: Date,
    // Occupancy: who is sitting here right now.
    currentOccupant: { type: Schema.Types.ObjectId, ref: 'User' },
    currentAttendance: { type: Schema.Types.ObjectId, ref: 'Attendance' },
    occupiedSince: Date,
    notes: { type: String, trim: true, maxlength: 200 },
    sortKey: { type: Number, default: 0 },
  },
  { timestamps: true },
);

seatSchema.index({ library: 1, number: 1 }, { unique: true });
seatSchema.index({ library: 1, status: 1 });
seatSchema.index({ library: 1, floor: 1, room: 1, sortKey: 1 });
// A student can occupy at most one seat and hold at most one reservation at a time.
seatSchema.index({ currentOccupant: 1 }, { unique: true, partialFilterExpression: { currentOccupant: { $type: 'objectId' } } });
seatSchema.index({ reservedFor: 1 }, { unique: true, partialFilterExpression: { reservedFor: { $type: 'objectId' } } });

seatSchema.pre('save', function computeSortKey() {
  if (this.isModified('number')) {
    const digits = String(this.number).match(/\d+/);
    this.sortKey = digits ? Number(digits[0]) : 0;
  }
});

seatSchema.set('toJSON', { versionKey: false });

export const SEAT_SORT = { floor: 1, room: 1, sortKey: 1, number: 1 };
export const Seat = mongoose.model('Seat', seatSchema, 'seats');
