import mongoose from 'mongoose';

const { Schema } = mongoose;

export const NOTIFICATION_TYPES = [
  'registration',
  'membership_activated',
  'membership_expiry',
  'membership_renewal',
  'membership_request',
  'payment_confirmation',
  'payment_reminder',
  'payment_submitted',
  'payment_approved',
  'payment_rejected',
  'payment_verification',
  'membership_application',
  'membership_changed',
  'membership_cancelled',
  'membership_suspended',
  'shift_change',
  'locker',
  'referral',
  'student_removed',
  'announcement',
  'schedule_change',
  'library_status',
  'system',
];

const notificationSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library' },
    recipient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, default: 'system' },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    link: { type: String, trim: true },
    // Set when the notification was created for a library announcement. Those are listed under the
    // header's announcement icon, not the bell.
    announcement: { type: Schema.Types.ObjectId, ref: 'Announcement' },
    isRead: { type: Boolean, default: false },
    readAt: Date,
    channels: {
      email: { type: String, enum: ['sent', 'failed', 'skipped'] },
      sms: { type: String, enum: ['sent', 'failed', 'skipped'] },
      push: { type: String, enum: ['sent', 'failed', 'skipped'] },
    },
  },
  { timestamps: true },
);
notificationSchema.index({ recipient: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, isRead: 1 });
notificationSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 365 });
notificationSchema.set('toJSON', { versionKey: false });

const announcementSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    title: { type: String, required: true, trim: true, maxlength: 150 },
    message: { type: String, required: true, trim: true, maxlength: 2000 },
    type: { type: String, enum: ['general', 'schedule_change', 'holiday', 'urgent'], default: 'general' },
    recipientsCount: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
    // Students who have already seen the "today's announcements" popup for this announcement.
    seenBy: { type: [{ type: Schema.Types.ObjectId, ref: 'User' }], default: [], select: false },
  },
  { timestamps: true },
);
announcementSchema.index({ library: 1, createdAt: -1 });
announcementSchema.set('toJSON', {
  versionKey: false,
  transform: (doc, ret) => {
    delete ret.seenBy;
    return ret;
  },
});

const auditLogSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library' },
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    actorRole: String,
    action: { type: String, required: true },
    entityType: String,
    entityId: Schema.Types.ObjectId,
    details: Schema.Types.Mixed,
    ip: String,
    userAgent: String,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
auditLogSchema.index({ library: 1, createdAt: -1 });
auditLogSchema.index({ actor: 1, createdAt: -1 });
auditLogSchema.index({ action: 1, createdAt: -1 });
// Recent activity is kept for RECENT_ACTIVITY_TTL_DAYS (default 7) days, counted from createdAt, then
// MongoDB's TTL monitor deletes it. The TTL index (recent_activity_ttl) is created by
// migrations/index.js, which can also change the number of days in place. Only this collection is
// affected: attendance, payments, subscriptions and student profiles are never touched.
auditLogSchema.set('toJSON', { versionKey: false });

// Atomic sequences (receipt numbers, member numbers).
const counterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
counterSchema.statics.next = async function next(key) {
  const doc = await this.findOneAndUpdate({ _id: key }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return doc.seq;
};

/**
 * Business history of a student's membership in a library (shown to librarians and the student):
 * applications, activations, plan changes, cancellations, reactivations, removals and payment reviews.
 * Security-relevant actions are additionally written to auditLogs.
 */
export const MEMBERSHIP_EVENT_TYPES = [
  'applied',
  'activated',
  'assigned',
  'renewed',
  'plan_changed',
  'cancelled',
  'reactivated',
  'expired',
  'payment_submitted',
  'payment_approved',
  'payment_rejected',
  'student_removed',
  'student_restored',
  'extended',
  'suspended',
  'resumed',
  'shift_changed',
  'shift_change_requested',
  'shift_change_rejected',
];
const membershipEventSchema = new Schema(
  {
    library: { type: Schema.Types.ObjectId, ref: 'Library', required: true },
    student: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    membership: { type: Schema.Types.ObjectId, ref: 'StudentMembership' },
    payment: { type: Schema.Types.ObjectId, ref: 'Payment' },
    type: { type: String, enum: MEMBERSHIP_EVENT_TYPES, required: true },
    actor: { type: Schema.Types.ObjectId, ref: 'User' },
    actorRole: String,
    actorName: String,
    reason: { type: String, trim: true, maxlength: 300 },
    details: Schema.Types.Mixed,
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);
membershipEventSchema.index({ library: 1, student: 1, createdAt: -1 });
membershipEventSchema.index({ library: 1, type: 1, createdAt: -1 });
membershipEventSchema.set('toJSON', { versionKey: false });

/**
 * Bell filter: everything except library announcements. Older announcement notifications have no
 * `announcement` ref, so they are recognised by type ('announcement') or by the links announcements
 * and library timing updates used ('schedule_change' from a shift edit links to the membership page
 * and stays in the bell).
 */
export const BELL_NOTIFICATION_FILTER = {
  $nor: [
    { announcement: { $exists: true } },
    { type: 'announcement' },
    { type: 'schedule_change', link: { $in: ['/student/notifications', '/student/library', '/student/announcements'] } },
  ],
};

export const MembershipEvent = mongoose.model('MembershipEvent', membershipEventSchema, 'membershipEvents');
export const Notification = mongoose.model('Notification', notificationSchema, 'notifications');
export const Announcement = mongoose.model('Announcement', announcementSchema, 'announcements');
export const AuditLog = mongoose.model('AuditLog', auditLogSchema, 'auditLogs');
export const Counter = mongoose.model('Counter', counterSchema, 'counters');
