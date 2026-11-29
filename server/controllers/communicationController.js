import { Announcement, AuditLog, FACILITIES, Notification, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, sendPaginated, sendSuccess } from '../utils/http.js';
import { config } from '../config/env.js';
import { audit } from '../services/audit.js';
import { notify } from '../services/notifications.js';
import { isEmailEnabled } from '../services/email.js';
import { isSmsEnabled } from '../services/sms.js';
import { isRazorpayEnabled } from '../services/razorpay.js';
import { isPushEnabled } from '../services/push.js';

// ---- Notifications (any signed-in user; always scoped to the recipient) ----

export async function listNotifications(req, res) {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 20 });
  const filter = { recipient: req.user._id };
  if (req.query.unread === 'true') filter.isRead = false;
  const [items, total, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipient: req.user._id, isRead: false }),
  ]);
  return sendPaginated(res, items, { page, limit, total }, { unread });
}

export async function unreadCount(req, res) {
  return sendSuccess(res, { unread: await Notification.countDocuments({ recipient: req.user._id, isRead: false }) });
}

export async function markRead(req, res) {
  const result = await Notification.updateOne({ _id: req.params.id, recipient: req.user._id }, { $set: { isRead: true, readAt: new Date() } });
  if (!result.matchedCount) throw ApiError.notFound('Notification not found');
  return sendSuccess(res, null, 'Marked as read');
}

export async function markAllRead(req, res) {
  const result = await Notification.updateMany({ recipient: req.user._id, isRead: false }, { $set: { isRead: true, readAt: new Date() } });
  return sendSuccess(res, { updated: result.modifiedCount }, 'All notifications marked as read');
}

// ---- Announcements ----

export async function listAnnouncements(req, res) {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 10 });
  const filter = { library: req.libraryId };
  const [items, total] = await Promise.all([
    Announcement.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('createdBy', 'name').lean(),
    Announcement.countDocuments(filter),
  ]);
  return sendPaginated(res, items, { page, limit, total });
}

export async function createAnnouncement(req, res) {
  const { title, message, type = 'general', sendEmail = false, sendSms = false } = req.body;
  const students = await User.find({ library: req.libraryId, role: 'student', isActive: true }).select('_id').lean();
  const announcement = await Announcement.create({ library: req.libraryId, title, message, type, recipientsCount: students.length, createdBy: req.user._id });
  await notify({
    library: req.library,
    recipients: students,
    type: type === 'schedule_change' ? 'schedule_change' : 'announcement',
    title,
    message,
    link: '/student/notifications',
    email: sendEmail,
    sms: sendSms,
  });
  await audit(req, 'announcement.create', { entityType: 'Announcement', entityId: announcement._id, details: { recipients: students.length, sendEmail, sendSms } });
  return sendSuccess(res, announcement, `Announcement sent to ${students.length} student(s)`, 201);
}

export async function deleteAnnouncement(req, res) {
  const result = await Announcement.deleteOne({ _id: req.params.id, library: req.libraryId });
  if (!result.deletedCount) throw ApiError.notFound('Announcement not found');
  await audit(req, 'announcement.delete', { entityType: 'Announcement', entityId: req.params.id });
  return sendSuccess(res, null, 'Announcement removed (notifications already delivered are kept)');
}

// ---- Audit log ----

export async function listAuditLogs(req, res) {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 25 });
  const filter = req.user.role === 'admin' ? {} : { library: req.libraryId };
  if (req.query.action) filter.action = String(req.query.action);
  const [items, total] = await Promise.all([
    AuditLog.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('actor', 'name role').lean(),
    AuditLog.countDocuments(filter),
  ]);
  return sendPaginated(res, items, { page, limit, total });
}

// ---- Public configuration (never includes secrets) ----

export function publicConfig(req, res) {
  return sendSuccess(res, {
    timezone: config.timezone,
    facilities: FACILITIES,
    supportEmail: config.supportEmail,
    integrations: {
      email: isEmailEnabled(),
      sms: isSmsEnabled(),
      razorpay: isRazorpayEnabled(),
      push: isPushEnabled(),
    },
    razorpayKeyId: isRazorpayEnabled() ? config.razorpay.keyId : null,
  });
}
