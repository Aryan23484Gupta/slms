import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { config } from '../config/env.js';
import { ID_TYPE_KEYS } from '../utils/studentIds.js';

const { Schema } = mongoose;

const MEMBERSHIP_STATUSES = ['none', 'pending', 'upcoming', 'active', 'suspended', 'expired', 'cancelled'];

const userSchema = new Schema(
  {
    role: { type: String, enum: ['admin', 'librarian', 'student'], required: true },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    mobile: { type: String, required: true, trim: true, match: /^\d{10}$/ },
    password: { type: String, required: true, select: false },
    // Librarians manage exactly one library; student accounts are library-specific.
    library: { type: Schema.Types.ObjectId, ref: 'Library' },
    // Profile photo: public URL (Supabase Storage, or /uploads/... for older/local files) and its storage path.
    avatar: { type: String },
    avatarPath: { type: String },

    // Student profile. studentId is the number of the ID document named by idType (both optional).
    idType: { type: String, enum: ID_TYPE_KEYS },
    studentId: { type: String, trim: true, maxlength: 50 },
    // Day the student joined the library, set by the librarian (default: the day the account was made).
    // It is a record only: memberships have their own start and end dates.
    joinedAt: { type: Date },
    college: { type: String, trim: true, maxlength: 150 },
    memberNo: { type: Number },
    // User number enrolled on the library's fingerprint device, when it differs from memberNo
    // (Library.biometric.matchBy = 'fingerprintId').
    fingerprintId: { type: String, trim: true, maxlength: 9, match: /^\d{1,9}$/ },
    // Refer & earn: the student's own code to share, and the student whose code they joined with.
    referralCode: { type: String, trim: true, uppercase: true },
    referredBy: { type: Schema.Types.ObjectId, ref: 'User' },
    notes: { type: String, trim: true, maxlength: 1000 },
    qrVersion: { type: Number, default: 1 },
    // Random token printed in the ID card QR code. It reveals nothing by itself; the public verify
    // endpoint looks it up and reports the *current* membership status from the database.
    cardToken: { type: String, select: false },
    // Association with the library. 'removed' keeps the account and every record but blocks membership use.
    enrollment: {
      status: { type: String, enum: ['active', 'removed'], default: 'active' },
      removedAt: Date,
      removedBy: { type: Schema.Types.ObjectId, ref: 'User' },
      removalReason: { type: String, trim: true, maxlength: 300 },
      restoredAt: Date,
      restoredBy: { type: Schema.Types.ObjectId, ref: 'User' },
    },
    // Denormalised summary of the student's current membership (kept in sync by membershipService).
    membership: {
      membership: { type: Schema.Types.ObjectId, ref: 'StudentMembership' },
      plan: { type: Schema.Types.ObjectId, ref: 'MembershipPlan' },
      planName: String,
      status: { type: String, enum: MEMBERSHIP_STATUSES, default: 'none' },
      seatType: String,
      startDate: Date,
      endDate: Date,
      // Shifts of the current membership (empty = whole-day access).
      shifts: {
        type: [{ _id: false, shift: { type: Schema.Types.ObjectId, ref: 'Shift' }, name: String, startTime: String, endTime: String, seatNumber: String }],
        default: undefined,
      },
    },
    // Daily study goals (minutes) with the day each one started, oldest first. Empty = the default goal.
    studyGoals: { type: [{ _id: false, from: { type: String, required: true }, minutes: { type: Number, required: true } }], default: undefined },
    // The student chose not to appear on the library's monthly leaderboard.
    leaderboardHidden: { type: Boolean, default: false },
    notificationPrefs: {
      email: { type: Boolean, default: true },
      sms: { type: Boolean, default: true },
      push: { type: Boolean, default: true },
    },
    // Expo push tokens of the mobile devices this account is signed in on (newest last, max 5).
    pushTokens: {
      type: [{ _id: false, token: { type: String, required: true }, platform: String, updatedAt: Date }],
      select: false,
      default: undefined,
    },

    isActive: { type: Boolean, default: true },
    // Account deletion (Google Play requirement). deletedAt: the user deleted the account and its personal
    // details were erased. deletionRequestedAt: a library owner asked for deletion (handled by the admin).
    deletedAt: Date,
    deletionRequestedAt: Date,
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    lastLoginAt: Date,
    tokenVersion: { type: Number, default: 0 },
    resetPasswordToken: { type: String, select: false },
    resetPasswordExpires: { type: Date, select: false },
  },
  { timestamps: true },
);

// Uniqueness: staff accounts are global, student accounts are unique per library.
userSchema.index({ email: 1, role: 1 }, { unique: true, partialFilterExpression: { role: 'librarian' } });
userSchema.index({ mobile: 1, role: 1 }, { unique: true, partialFilterExpression: { role: 'librarian' } });
userSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { role: 'admin' } });
// Student email / mobile are unique per library among ENROLLED students only, so a student the
// librarian removed can register again as a new student (the old account keeps its history).
// These replace the older role-only indexes library_1_email_1 / library_1_mobile_1, which
// migrations/studentReRegistration.js drops after back-filling enrollment.status.
userSchema.index({ library: 1, email: 1 }, { name: 'student_email_per_library', unique: true, partialFilterExpression: { role: 'student', 'enrollment.status': 'active' } });
userSchema.index({ library: 1, mobile: 1 }, { name: 'student_mobile_per_library', unique: true, partialFilterExpression: { role: 'student', 'enrollment.status': 'active' } });
userSchema.index(
  { library: 1, fingerprintId: 1 },
  { name: 'student_fingerprint_per_library', unique: true, partialFilterExpression: { role: 'student', 'enrollment.status': 'active', fingerprintId: { $type: 'string' } } },
);
userSchema.index({ library: 1, memberNo: 1 }, { unique: true, partialFilterExpression: { role: 'student' } });
userSchema.index({ library: 1, role: 1, createdAt: -1 });
userSchema.index({ library: 1, role: 1, joinedAt: -1 });
userSchema.index({ library: 1, role: 1, name: 1 });
userSchema.index({ library: 1, studentId: 1 });
userSchema.index({ library: 1, role: 1, 'membership.status': 1, 'membership.endDate': 1 });
userSchema.index({ 'pushTokens.token': 1 }, { sparse: true });
userSchema.index({ cardToken: 1 }, { unique: true, partialFilterExpression: { cardToken: { $type: 'string' } } });
userSchema.index({ library: 1, role: 1, 'enrollment.status': 1 });
userSchema.index({ library: 1, referralCode: 1 }, { unique: true, partialFilterExpression: { referralCode: { $type: 'string' } } });

userSchema.pre('save', function defaultJoiningDate() {
  if (this.isNew && this.role === 'student' && !this.joinedAt) this.joinedAt = new Date();
});

userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, config.bcryptRounds);
});

userSchema.methods.comparePassword = function comparePassword(plain) {
  return bcrypt.compare(String(plain || ''), this.password || '');
};

userSchema.set('toJSON', {
  versionKey: false,
  transform(doc, ret) {
    delete ret.password;
    delete ret.tokenVersion;
    delete ret.resetPasswordToken;
    delete ret.resetPasswordExpires;
    delete ret.qrVersion;
    delete ret.pushTokens;
    delete ret.cardToken;
    delete ret.avatarPath;
    delete ret.studyGoals;
    delete ret.leaderboardHidden;
    if (ret.role !== 'student') {
      delete ret.membership;
      delete ret.memberNo;
      delete ret.joinedAt;
      delete ret.enrollment;
      delete ret.referralCode;
      delete ret.referredBy;
    }
    return ret;
  },
});

export const User = mongoose.model('User', userSchema, 'users');
export { MEMBERSHIP_STATUSES };
