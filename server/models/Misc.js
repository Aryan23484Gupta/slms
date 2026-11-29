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
  },
  { timestamps: true },
);
announcementSchema.index({ library: 1, createdAt: -1 });
announcementSchema.set('toJSON', { versionKey: false });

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
auditLogSchema.set('toJSON', { versionKey: false });

// Atomic sequences (receipt numbers, member numbers).
const counterSchema = new Schema({ _id: String, seq: { type: Number, default: 0 } }, { versionKey: false });
counterSchema.statics.next = async function next(key) {
  const doc = await this.findOneAndUpdate({ _id: key }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return doc.seq;
};

export const Notification = mongoose.model('Notification', notificationSchema, 'notifications');
export const Announcement = mongoose.model('Announcement', announcementSchema, 'announcements');
export const AuditLog = mongoose.model('AuditLog', auditLogSchema, 'auditLogs');
export const Counter = mongoose.model('Counter', counterSchema, 'counters');
