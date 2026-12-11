import { Router } from 'express';
import { body } from 'express-validator';
import * as lockers from '../controllers/lockerController.js';
import { librarianOnly, requireLibraryOwner } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../validators/common.js';

const router = Router();

const paymentRules = [
  body('paymentMethod').optional().isIn(['cash', 'upi']).withMessage('Payment method must be cash or upi'),
  body('paymentStatus').optional().isIn(['paid', 'pending']).withMessage('Payment status must be paid or pending'),
  body('paymentReference').optional().isString().trim().isLength({ max: 100 }),
];
const numberRule = body('lockerNumber').optional({ values: 'falsy' }).isInt({ min: 1, max: 2000 }).withMessage('Enter a valid locker number').toInt();
const reasonRule = body('reason').optional().isString().trim().isLength({ max: 300 }).withMessage('Reason must be at most 300 characters');

router.get('/', ...librarianOnly, lockers.overview);
router.put(
  '/settings',
  ...librarianOnly,
  requireLibraryOwner,
  validate([
    body('total').optional().isInt({ min: 0, max: 2000 }).withMessage('Number of lockers must be 0-2000').toInt(),
    body('price').optional().isFloat({ min: 0, max: 100000 }).withMessage('Locker price must be 0-100000').toFloat(),
    body('freeShifts').optional().isArray({ max: 50 }).withMessage('freeShifts must be a list of shift ids'),
    body('freeShifts.*').optional().isMongoId().withMessage('Invalid shift'),
  ]),
  lockers.updateSettings,
);
router.post('/assign', ...librarianOnly, validate([body('studentId').isMongoId().withMessage('Select a student'), numberRule, ...paymentRules]), lockers.assign);
router.post('/:id/approve', ...librarianOnly, validate([idParam(), numberRule, ...paymentRules]), lockers.approve);
router.post('/:id/reject', ...librarianOnly, validate([idParam(), reasonRule]), lockers.reject);
router.post('/:id/release', ...librarianOnly, validate([idParam(), reasonRule]), lockers.release);

export default router;
