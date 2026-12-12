import { Router } from 'express';
import * as comms from '../controllers/communicationController.js';
import { authenticate, authorize, librarianOnly, loadLibrary, studentOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam, paginationRules } from '../validators/common.js';
import { announcementRules, announcementSeenRules } from '../validators/operationValidators.js';

export const notificationRoutes = Router();
notificationRoutes.use(authenticate);
notificationRoutes.get('/', validate(paginationRules), comms.listNotifications);
notificationRoutes.get('/unread-count', comms.unreadCount);
notificationRoutes.patch('/read-all', comms.markAllRead);
notificationRoutes.delete('/', comms.clearNotifications);
notificationRoutes.patch('/:id/read', validate([idParam()]), comms.markRead);

export const announcementRoutes = Router();
announcementRoutes.get('/', authenticate, authorize('librarian', 'student'), loadLibrary, validate(paginationRules), comms.listAnnouncements);
// Popup of today's new announcements, shown once per announcement per student.
announcementRoutes.get('/unseen', ...studentOnly, comms.unseenAnnouncements);
announcementRoutes.post('/seen', ...studentOnly, validate(announcementSeenRules), comms.markAnnouncementsSeen);
// Header announcement icon (students): unread badge, and "opened the list" marks everything seen.
announcementRoutes.get('/unread-count', ...studentOnly, comms.announcementUnreadCount);
announcementRoutes.post('/seen-all', ...studentOnly, comms.markAllAnnouncementsSeen);
announcementRoutes.post('/', ...librarianOnly, validate(announcementRules), comms.createAnnouncement);
announcementRoutes.delete('/:id', ...librarianOnly, validate([idParam()]), comms.deleteAnnouncement);

export const auditRoutes = Router();
auditRoutes.get('/', authenticate, authorize('librarian', 'admin'), validate(paginationRules), comms.listAuditLogs);
