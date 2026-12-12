import { Router } from 'express';
import { body, query } from 'express-validator';
import * as referrals from '../controllers/referralController.js';
import { librarianOnly, requireLibraryOwner } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam, paginationRules } from '../validators/common.js';

// Refer & earn (librarian side). Students use /me/referrals.
const router = Router();

router.get(
  '/',
  ...librarianOnly,
  validate([...paginationRules, query('status').optional({ values: 'falsy' }).isIn(['pending', 'earned', 'redeemed', 'cancelled']).withMessage('Invalid status')]),
  referrals.list,
);
router.get('/settings', ...librarianOnly, referrals.getSettings);
router.put(
  '/settings',
  ...librarianOnly,
  requireLibraryOwner,
  validate([
    body('enabled').optional().isBoolean().withMessage('enabled must be true or false').toBoolean(),
    body('rewardType').optional().isIn(['days', 'discount']).withMessage('Reward must be bonus days or a discount'),
    body('rewardValue').optional().isFloat({ min: 0, max: 100000 }).withMessage('Reward must be between 0 and 100000').toFloat(),
  ]),
  referrals.updateSettings,
);
router.post(
  '/:id/cancel',
  ...librarianOnly,
  validate([idParam(), body('reason').optional().isString().trim().isLength({ max: 300 }).withMessage('Reason must be at most 300 characters')]),
  referrals.cancel,
);

export default router;
