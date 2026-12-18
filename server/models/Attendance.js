import mongoose from 'mongoose';

const { Schema } = mongoose;

export const ATTENDANCE_METHODS = Object.freeze(['qr', 'manual', 'fingerprint']);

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
    // How the student checked in / out. 'fingerprint' = eSSL/ZKTeco device punch; 'system' = automatic.
    method: { type: String, enum: ATTENDANCE_METHODS, default: 'manual' },
    checkOutMethod: { type: String, enum: [...ATTENDANCE_METHODS, 'system'] },
    // Automatic check-out by the server (shift/plan time over, or the session ran past maxSessionHours).
    autoCheckoutReason: { type: String, enum: ['shift_end', 'plan_hours_end', 'max_session'] },
    autoCheckoutAt: Date, // when the server closed it (checkOut is the time the shift actually ended)
    device: { type: Schema.Types.ObjectId, ref: 'AttendanceDevice' }, // fingerprint device of the last punch
    // Shift the visit belongs to (shift-wise memberships). A student has one attendance record per shift
    // per day: leaving and coming back in the same shift re-opens that record (see `resumedAt`).
    shift: { type: Schema.Types.ObjectId, ref: 'Shift' },
    shiftName: String,
    resumedAt: Date,
    visits: { type: Number, default: 1, min: 1 },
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

// No duplicate check-ins: one record per student, shift and day.
attendanceSchema.index({ student: 1, shift: 1, date: 1 }, { unique: true, partialFilterExpression: { shift: { $type: 'objectId' } } });
attendanceSchema.index({ library: 1, shift: 1, date: 1 });

attendanceSchema.set('toJSON', { versionKey: false });

export const Attendance = mongoose.model('Attendance', attendanceSchema, 'attendance');
