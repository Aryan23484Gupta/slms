import { Announcement, AuditLog, BELL_NOTIFICATION_FILTER, FACILITIES, Notification, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, sendPaginated, sendSuccess } from '../utils/http.js';
import { config } from '../config/env.js';
import { audit } from '../services/audit.js';
import { notify } from '../services/notifications.js';
import { isEmailEnabled } from '../services/email.js';
import { isSmsEnabled } from '../services/sms.js';
import { isRazorpayEnabled } from '../services/razorpay.js';
import { isPushEnabled } from '../services/push.js';
import { dateKey, startOfDay } from '../utils/dates.js';

// ---- Notifications (any signed-in user; always scoped to the recipient) ----
// Library announcements are left out here: they have their own header icon (see Announcements below).

export async function listNotifications(req, res) {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 20 });
  const filter = { recipient: req.user._id, ...BELL_NOTIFICATION_FILTER };
  if (req.query.unread === 'true') filter.isRead = false;
  const [items, total, unread] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipient: req.user._id, isRead: false, ...BELL_NOTIFICATION_FILTER }),
  ]);
  return sendPaginated(res, items, { page, limit, total }, { unread });
}

export async function unreadCount(req, res) {
  return sendSuccess(res, { unread: await Notification.countDocuments({ recipient: req.user._id, isRead: false, ...BELL_NOTIFICATION_FILTER }) });
}

export async function markRead(req, res) {
  const result = await Notification.updateOne({ _id: req.params.id, recipient: req.user._id }, { $set: { isRead: true, readAt: new Date() } });
  if (!result.matchedCount) throw ApiError.notFound('Notification not found');
  return sendSuccess(res, null, 'Marked as read');
}

export async function markAllRead(req, res) {
  const result = await Notification.updateMany({ recipient: req.user._id, isRead: false, ...BELL_NOTIFICATION_FILTER }, { $set: { isRead: true, readAt: new Date() } });
  return sendSuccess(res, { updated: result.modifiedCount }, 'All notifications marked as read');
}

/** Clears the user's notification list (library announcements are not part of it and stay). */
export async function clearNotifications(req, res) {
  const result = await Notification.deleteMany({ recipient: req.user._id, ...BELL_NOTIFICATION_FILTER });
  return sendSuccess(res, { deleted: result.deletedCount }, 'All notifications cleared');
}

// ---- Announcements ----

/** Announcements a student counts as new: posted after they joined and not seen yet. */
function studentUnseenFilter(req) {
  const filter = { library: req.libraryId, seenBy: { $ne: req.user._id } };
  if (req.user.createdAt) filter.createdAt = { $gte: new Date(req.user.createdAt) };
  return filter;
}

export async function listAnnouncements(req, res) {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 10 });
  const filter = { library: req.libraryId };
  const [items, total] = await Promise.all([
    Announcement.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).populate('createdBy', 'name').lean(),
    Announcement.countDocuments(filter),
  ]);
  if (req.user.role !== 'student') return sendPaginated(res, items, { page, limit, total });
  // Students: flag the ones they have not opened yet (seenBy itself is never sent).
  const unseen = new Set(
    (await Announcement.find({ ...studentUnseenFilter(req), _id: { $in: items.map((a) => a._id) } }).select('_id').lean()).map((a) => String(a._id)),
  );
  const unread = await Announcement.countDocuments(studentUnseenFilter(req));
  return sendPaginated(res, items.map((a) => ({ ...a, isNew: unseen.has(String(a._id)) })), { page, limit, total }, { unread });
}

/** Student: number of announcements not opened yet (badge on the header's announcement icon). */
export async function announcementUnreadCount(req, res) {
  return sendSuccess(res, { unread: await Announcement.countDocuments(studentUnseenFilter(req)) });
}

/** Student: opening the announcement list marks every announcement of their library as seen. */
export async function markAllAnnouncementsSeen(req, res) {
  const result = await Announcement.updateMany(studentUnseenFilter(req), { $addToSet: { seenBy: req.user._id } });
  return sendSuccess(res, { updated: result.modifiedCount }, 'Marked as seen');
}

/**
 * Student: today's announcements (library time zone) that this student has not seen in the popup yet.
 * Announcements posted before the student joined are skipped.
 */
export async function unseenAnnouncements(req, res) {
  const tz = req.library.timezone;
  const todayStart = startOfDay(dateKey(new Date(), tz), tz);
  const joined = req.user.createdAt ? new Date(req.user.createdAt) : null;
  const since = joined && joined > todayStart ? joined : todayStart;
  const items = await Announcement.find({ library: req.libraryId, createdAt: { $gte: since }, seenBy: { $ne: req.user._id } })
    .sort({ createdAt: -1 })
    .limit(10)
    .populate('createdBy', 'name')
    .lean();
  return sendSuccess(res, items);
}

/** Student: records that the popup showed these announcements, so it never shows them again. */
export async function markAnnouncementsSeen(req, res) {
  const ids = [...new Set(req.body.ids.map(String))];
  const result = await Announcement.updateMany({ _id: { $in: ids }, library: req.libraryId }, { $addToSet: { seenBy: req.user._id } });
  return sendSuccess(res, { updated: result.modifiedCount }, 'Marked as seen');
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
    link: '/student/announcements',
    announcement,
    email: sendEmail,
    sms: sendSms,
  });
  await audit(req, 'announcement.create', { entityType: 'Announcement', entityId: announcement._id, details: { recipients: students.length, sendEmail, sendSms } });
  return sendSuccess(res, announcement, `Announcement sent to ${students.length} student(s)`, 201);
}

export async function deleteAnnouncement(req, res) {
  const result = await Announcement.deleteOne({ _id: req.params.id, library: req.libraryId });
  if (!result.deletedCount) throw ApiError.notFound('Announcement not found');
  await Notification.deleteMany({ library: req.libraryId, announcement: req.params.id });
  await audit(req, 'announcement.delete', { entityType: 'Announcement', entityId: req.params.id });
  return sendSuccess(res, null, 'Announcement deleted');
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
