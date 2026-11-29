import mongoose from 'mongoose';

const { Schema } = mongoose;

/**
 * One document per visit (check-in -> check-out). `date` is the local calendar day of the
 * check-in; sessions that cross midnight keep their full duration on the check-in day.
 */
const attendanceSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    membership: { type: Schema.Types.ObjectId, ref: 'StudentMembership' },
    date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    checkIn: { type: Date, required: true },
    checkOut: Date,
    durationMinutes: { type: Number, default: 0, min: 0 },
    status: { type: String, enum: ['in', 'out'], default: 'in' },
    method: { type: String, enum: ['qr', 'manual'], default: 'manual' },
    seat: { type: Schema.Types.ObjectId, ref: 'Seat' },
    seatNumber: String,
    checkedInBy: { type: Schema.Types.ObjectId, ref: 'User' },
    checkedOutBy: { type: Schema.Types.ObjectId, ref: 'User' },
    autoClosed: { type: Boolean, default: false },
  },
  { timestamps: true },
);

attendanceSchema.index({ library: 1, date: 1 });
attendanceSchema.index({ library: 1, student: 1, checkIn: -1 });
attendanceSchema.index({ library: 1, status: 1, checkIn: -1 });
attendanceSchema.index({ library: 1, updatedAt: -1 });
// Database-level guard: a student can have only one open session at a time.
attendanceSchema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: 'in' } });

attendanceSchema.set('toJSON', { versionKey: false });

export const Attendance = mongoose.model('Attendance', attendanceSchema, 'attendance');
