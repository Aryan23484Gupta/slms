import { body, query } from 'express-validator';
import { booleanField, emailField, optionalId, optionalText, paginationRules, phoneField } from './common.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export const listLibrariesRules = [
  ...paginationRules,
  query(['stateId', 'state', 'cityId', 'city']).optional({ values: 'falsy' }).isMongoId().withMessage('Invalid location'),
  query('pincode').optional({ values: 'falsy' }).matches(/^\d{3,6}$/).withMessage('PIN code must be 3-6 digits'),
  query('search').optional().isString().isLength({ max: 100 }),
  query('minSeats').optional({ values: 'falsy' }).isInt({ min: 0, max: 10000 }).withMessage('minSeats must be a number'),
  query('planDuration').optional({ values: 'falsy' }).isInt({ min: 1, max: 1095 }).withMessage('planDuration must be a number of days'),
  query('maxPrice').optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage('maxPrice must be a number'),
  query('facilities').optional().isString().isLength({ max: 500 }),
];

export const updateLibraryRules = [
  body('name', 'Library name is required').optional().isString().trim().notEmpty().isLength({ max: 120 }),
  optionalText('description', 'Description', 2000),
  body('address', 'Address is required').optional().isString().trim().notEmpty().isLength({ max: 300 }),
  optionalId('stateId', 'state'),
  optionalId('cityId', 'city/district'),
  body('pincode').optional().trim().matches(/^[1-9]\d{5}$/).withMessage('Enter a valid 6-digit PIN code'),
  phoneField('contactNumber', 'contact number').optional(),
  emailField('email', { optional: true }),
  body('facilities').optional().isArray({ max: 30 }).withMessage('Facilities must be a list'),
  body('facilities.*').optional().isString().trim().isLength({ min: 1, max: 40 }),
  body('rules').optional().isArray({ max: 30 }).withMessage('Rules must be a list'),
  body('rules.*').optional().isString().trim().isLength({ max: 300 }),
  booleanField('is24x7'),
  body('schedule').optional().isArray({ min: 7, max: 7 }).withMessage('Schedule must contain all 7 days'),
  body('schedule.*.day').optional().isInt({ min: 0, max: 6 }).toInt(),
  body('schedule.*.isOpen').optional().isBoolean().toBoolean(),
  body('schedule.*.open').optional().matches(TIME).withMessage('Opening time must be HH:mm'),
  body('schedule.*.close').optional().matches(TIME).withMessage('Closing time must be HH:mm'),
  booleanField('notifyStudents'),
  body('settings').optional().isObject(),
  body('settings.defaultSeatType').optional().isIn(['flexible', 'fixed']),
  ...['allowMultipleShifts', 'enforceShiftTimings', 'autoAllocateSeat', 'requireSeatForEntry', 'requireActiveMembership', 'restrictToOpeningHours', 'allowStudentSignup', 'notifyEmail', 'notifySms'].map(
    (k) => body(`settings.${k}`).optional().isBoolean().toBoolean(),
  ),
  body('settings.gracePeriodDays').optional().isInt({ min: 0, max: 30 }).withMessage('Grace period must be 0-30 days').toInt(),
  body('settings.maxSessionHours').optional().isInt({ min: 1, max: 24 }).withMessage('Maximum session length must be 1-24 hours').toInt(),
  body('settings.expiryReminderDays').optional().isInt({ min: 0, max: 30 }).withMessage('Reminder days must be 0-30').toInt(),
  body('settings.shiftEntryGraceMinutes').optional().isInt({ min: 0, max: 120 }).withMessage('Shift entry allowance must be 0-120 minutes').toInt(),
  body('settings.planChangePolicy').optional().isIn(['prorated', 'full_price']).withMessage('Plan change pricing must be prorated or full_price'),
  body('paymentSettings').optional().isObject(),
  ...['acceptCash', 'acceptUpi', 'acceptOnline', 'requireUpiScreenshot'].map((k) => body(`paymentSettings.${k}`).optional().isBoolean().toBoolean()),
  body('paymentSettings.upiId')
    .optional({ values: 'falsy' })
    .isString()
    .trim()
    .matches(/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,64}$/)
    .withMessage('Enter a valid UPI ID, for example libraryname@okaxis'),
  body('paymentSettings.upiPayeeName').optional().isString().trim().isLength({ max: 100 }).withMessage('Payee name must be at most 100 characters'),
  body('paymentSettings.upiInstructions').optional().isString().trim().isLength({ max: 1000 }).withMessage('Instructions must be at most 1000 characters'),
  body('settings.membershipPolicy').optional().isString().isLength({ max: 3000 }),
  body('settings.entryRules').optional().isString().isLength({ max: 3000 }),
];

export const libraryStatusRules = [
  body('status').isIn(['approved', 'rejected', 'suspended']).withMessage('Status must be approved, rejected or suspended'),
  body('reason').optional().isString().trim().isLength({ max: 500 }),
];
