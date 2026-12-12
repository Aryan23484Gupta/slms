import { Router } from 'express';
import mongoose from 'mongoose';
import authRoutes from './authRoutes.js';
import locationRoutes from './locationRoutes.js';
import libraryRoutes from './libraryRoutes.js';
import adminRoutes from './adminRoutes.js';
import studentRoutes from './studentRoutes.js';
import meRoutes from './meRoutes.js';
import attendanceRoutes from './attendanceRoutes.js';
import seatRoutes from './seatRoutes.js';
import membershipRoutes from './membershipRoutes.js';
import paymentRoutes from './paymentRoutes.js';
import reportRoutes from './reportRoutes.js';
import shiftRoutes from './shiftRoutes.js';
import lockerRoutes from './lockerRoutes.js';
import referralRoutes from './referralRoutes.js';
import expenseRoutes from './expenseRoutes.js';
import { announcementRoutes, auditRoutes, notificationRoutes } from './communicationRoutes.js';
import { publicConfig } from '../controllers/communicationController.js';
import { verifyCard } from '../controllers/verifyController.js';
import { librarianOnly } from '../middleware/auth.js';
import { verifyLimiter } from '../middleware/rateLimiters.js';
import { storageDriver } from '../services/storage.js';

const router = Router();

router.get('/health', (req, res) =>
  res.json({ success: true, status: 'ok', database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected', storage: storageDriver(), time: new Date() }),
);
router.get('/config', publicConfig);
// ID card check: signed-in librarians only, and only for students of their own library.
router.get('/verify/:token', verifyLimiter, ...librarianOnly, verifyCard);
router.use('/auth', authRoutes);
router.use('/locations', locationRoutes);
router.use('/libraries', libraryRoutes);
router.use('/admin', adminRoutes);
router.use('/students', studentRoutes);
router.use('/me', meRoutes);
router.use('/attendance', attendanceRoutes);
router.use('/seats', seatRoutes);
router.use('/memberships', membershipRoutes);
router.use('/payments', paymentRoutes);
router.use('/reports', reportRoutes);
router.use('/shifts', shiftRoutes);
router.use('/lockers', lockerRoutes);
router.use('/referrals', referralRoutes);
router.use('/expenses', expenseRoutes);
router.use('/notifications', notificationRoutes);
router.use('/announcements', announcementRoutes);
router.use('/audit-logs', auditRoutes);

export default router;
