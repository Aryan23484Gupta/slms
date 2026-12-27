import { body, query } from 'express-validator';
import { EXPENSE_CATEGORIES } from '../models/index.js';
import { GOAL_MAX, GOAL_MIN, GOAL_STEP } from '../services/streaks.js';
import {
  amountField,
  booleanField,
  dayKeyBody,
  dayKeyQuery,
  emailField,
  idTypeField,
  joiningDateField,
  exportFormatRule,
  methodField,
  mobileField,
  optionalId,
  optionalText,
  paginationRules,
  passwordField,
  requiredId,
  requiredText,
  timeField,
} from './common.js';

// ---- Students (librarian) ----
export const createStudentRules = [
  requiredText('name', 'Full name'),
  emailField(),
  mobileField(),
  idTypeField(),
  joiningDateField(),
  optionalText('studentId', 'ID number', 50),
  optionalText('college', 'College/University', 150),
  optionalText('notes', 'Notes', 1000),
  passwordField().optional({ values: 'falsy' }),
  optionalId('planId', 'membership plan'),
  amountField('amount', { optional: true }),
  methodField('paymentMethod'),
  body('paymentStatus').optional().isIn(['paid', 'pending']).withMessage('Payment status must be paid or pending'),
  optionalText('paymentReference', 'Payment reference', 100),
  optionalId('seatId', 'seat'),
  dayKeyBody('startDate', 'Start date'),
  body('shifts').optional({ values: 'null' }).isArray({ max: 10 }).withMessage('Shifts must be a list'),
  optionalText('referralCode', 'Referral code', 20),
];

export const updateStudentRules = [
  body('name', 'Name cannot be empty').optional().isString().trim().notEmpty().isLength({ max: 100 }),
  emailField('email', { optional: true }),
  mobileField('mobile', 'mobile number', { optional: true }),
  idTypeField(),
  joiningDateField(),
  optionalText('studentId', 'ID number', 50),
  optionalText('college', 'College/University', 150),
  optionalText('notes', 'Notes', 1000),
  booleanField('isActive'),
];

export const studentStatusRules = [body('isActive').isBoolean().withMessage('isActive must be true or false').toBoolean()];

export const listStudentsRules = [
  ...paginationRules,
  exportFormatRule,
  query('status').optional({ values: 'falsy' }).isIn(['active', 'inactive']),
  query('membership').optional({ values: 'falsy' }).isIn(['none', 'pending', 'upcoming', 'active', 'expired', 'cancelled', 'expiring', 'inactive']),
  query('enrollment').optional({ values: 'falsy' }).isIn(['active', 'removed', 'all']),
  query('search').optional().isString().isLength({ max: 100 }),
];

// ---- Study streak and leaderboard (student) ----
export const studyGoalRules = [
  body('minutes')
    .isInt({ min: GOAL_MIN, max: GOAL_MAX })
    .withMessage(`Choose a daily goal between ${GOAL_MIN} minutes and ${GOAL_MAX / 60} hours`)
    .bail()
    .toInt()
    .custom((v) => v % GOAL_STEP === 0)
    .withMessage(`Choose the goal in steps of ${GOAL_STEP} minutes`),
];
export const leaderboardRules = [
  query('scope').optional({ values: 'falsy' }).isIn(['shift', 'library']).withMessage('scope must be shift or library'),
  query('shiftId').optional({ values: 'falsy' }).isMongoId().withMessage('Select a valid shift'),
];
export const leaderboardVisibilityRules = [body('visible').isBoolean({ strict: true }).withMessage('visible must be true or false')];

// ---- Attendance ----
export const manualAttendanceRules = [requiredId('studentId', 'student'), optionalId('seatId', 'seat'), optionalId('shiftId', 'shift')];
export const scanRules = [
  body('qrData', 'QR data is required').isString().trim().notEmpty().isLength({ max: 300 }),
  body('action').optional().isIn(['auto', 'check-in', 'check-out']).withMessage('Invalid scan action'),
  optionalId('seatId', 'seat'),
  optionalId('shiftId', 'shift'),
];
export const attendanceListRules = [
  ...paginationRules,
  exportFormatRule,
  dayKeyQuery('date'),
  dayKeyQuery('from'),
  dayKeyQuery('to'),
  query('student').optional({ values: 'falsy' }).isMongoId(),
  query('status').optional({ values: 'falsy' }).isIn(['in', 'out']),
  query('shift').optional({ values: 'falsy' }).isMongoId().withMessage('Select a valid shift'),
  query('search').optional().isString().isLength({ max: 100 }),
];
export const shiftAttendanceRules = [
  exportFormatRule,
  dayKeyQuery('date'),
  query('shift').optional({ values: 'falsy' }).isMongoId().withMessage('Select a valid shift'),
  query('search').optional().isString().isLength({ max: 100 }),
];

// ---- Seats ----
const seatText = (field, label, max) => body(field).optional({ values: 'falsy' }).isString().trim().isLength({ min: 1, max }).withMessage(`${label} must be 1-${max} characters`);
export const createSeatRules = [
  body('mode').optional().isIn(['single', 'bulk']),
  body('number', 'Seat number is required').if(body('mode').not().equals('bulk')).isString().trim().notEmpty().isLength({ max: 20 }),
  body('prefix').if(body('mode').equals('bulk')).optional().isString().trim().isLength({ max: 10 }).withMessage('Prefix must be at most 10 characters'),
  body('start').if(body('mode').equals('bulk')).isInt({ min: 0, max: 99999 }).withMessage('Start number is required').toInt(),
  body('count').if(body('mode').equals('bulk')).isInt({ min: 1, max: 300 }).withMessage('You can add 1-300 seats at a time').toInt(),
  seatText('floor', 'Floor', 40),
  seatText('room', 'Room', 40),
  optionalText('notes', 'Notes', 200),
];
export const updateSeatRules = [
  body('number', 'Seat number must be 1-20 characters').optional().isString().trim().notEmpty().isLength({ max: 20 }).withMessage('Seat number must be 1-20 characters'),
  seatText('floor', 'Floor', 40),
  seatText('room', 'Room', 40),
  optionalText('notes', 'Notes', 200),
  body('status').optional().isIn(['available', 'maintenance']).withMessage('Status can only be set to available or maintenance'),
];
export const assignSeatRules = [
  requiredId('seatId', 'seat'),
  requiredId('studentId', 'student'),
  body('mode').isIn(['reserve', 'occupy']).withMessage('Choose reserve (fixed seat) or occupy (current visit)'),
];
export const releaseSeatRules = [requiredId('seatId', 'seat'), body('type').optional().isIn(['all', 'reservation', 'occupancy'])];

// ---- Membership plans ----
const planRules = (optional) => {
  const req = (chain) => (optional ? chain.optional() : chain);
  return [
    req(body('name', 'Plan name is required')).isString().trim().notEmpty().isLength({ max: 80 }),
    req(body('durationDays')).isInt({ min: 1, max: 1095 }).withMessage('Duration must be 1-1095 days').toInt(),
    req(body('price')).isFloat({ min: 0, max: 1_000_000 }).withMessage('Price must be between 0 and 10,00,000').toFloat(),
    optionalText('description', 'Description', 1000),
    body('benefits').optional().isArray({ max: 15 }).withMessage('Benefits must be a list of up to 15 items'),
    body('benefits.*').optional().isString().trim().isLength({ min: 1, max: 120 }).withMessage('Each benefit must be 1-120 characters'),
    body('seatType').optional().isIn(['flexible', 'fixed']).withMessage('Seat allocation must be flexible or fixed'),
    body('accessRules.fullDay').optional().isBoolean().toBoolean(),
    timeField('accessRules.startTime', 'Access start time'),
    timeField('accessRules.endTime', 'Access end time'),
    body('accessRules').optional().custom((rules) => {
      if (rules && rules.fullDay === false && (!rules.startTime || !rules.endTime)) throw new Error('Set access start and end times, or allow full-day access');
      return true;
    }),
    optionalText('accessRules.notes', 'Access notes', 300),
    body('validFrom').optional({ values: 'falsy' }).isISO8601().withMessage('Valid-from must be a date').toDate(),
    body('validUntil').optional({ values: 'falsy' }).isISO8601().withMessage('Valid-until must be a date').toDate(),
    body('status').optional().isIn(['active', 'inactive']),
  ];
};
export const createPlanRules = planRules(false);
export const updatePlanRules = planRules(true);

const paymentRules = [
  amountField('amount', { optional: true }),
  methodField('paymentMethod'),
  body('paymentStatus').optional().isIn(['paid', 'pending']).withMessage('Payment status must be paid or pending'),
  optionalText('paymentReference', 'Payment reference', 100),
  optionalText('notes', 'Notes', 500),
];
const optionalShifts = [
  body('shifts').optional({ values: 'null' }).isArray({ max: 10 }).withMessage('Shifts must be a list'),
  body('shifts.*.shiftId').optional().isMongoId().withMessage('Select a valid shift'),
  body('shifts.*.seatId').optional({ values: 'falsy' }).isMongoId().withMessage('Select a valid seat'),
];
export const assignMembershipRules = [requiredId('studentId', 'student'), requiredId('planId', 'plan'), optionalId('seatId', 'seat'), dayKeyBody('startDate', 'Start date'), ...optionalShifts, ...paymentRules];
export const renewMembershipRules = [requiredId('studentId', 'student'), optionalId('planId', 'plan'), ...optionalShifts, ...paymentRules];
export const changePlanRules = [requiredId('studentId', 'student'), requiredId('planId', 'plan'), optionalId('seatId', 'seat'), optionalText('reason', 'Reason', 300), ...optionalShifts, ...paymentRules];
export const cancelMembershipRules = [requiredText('reason', 'Cancellation reason', 300).isLength({ min: 3 }).withMessage('Enter a reason of at least 3 characters')];
export const listMembershipRules = [
  ...paginationRules,
  exportFormatRule,
  query('status').optional({ values: 'falsy' }).isIn(['pending', 'upcoming', 'active', 'suspended', 'expired', 'cancelled', 'expiring']),
  query('student').optional({ values: 'falsy' }).isMongoId(),
  query('plan').optional({ values: 'falsy' }).isMongoId(),
  query('shift').optional({ values: 'falsy' }).isMongoId().withMessage('Select a valid shift'),
  query('search').optional().isString().isLength({ max: 100 }),
];
export const membershipRequestRules = [
  requiredId('planId', 'plan'),
  // Shifts arrive as an array (JSON) or a JSON string (multipart form); services/shifts.js parses them.
  body('shifts').optional({ values: 'falsy' }).custom((v) => Array.isArray(v) || typeof v === 'string').withMessage('Invalid shift selection'),
  body('method').isIn(['cash', 'upi']).withMessage('Choose cash or UPI'),
  // UPI requests carry the UTR and amount; the controller checks them against the plan price.
  body('utr').if(body('method').equals('upi')).optional({ values: 'falsy' }).isString().isLength({ max: 40 }).withMessage('Enter a valid UTR'),
  body('amount').if(body('method').equals('upi')).optional({ values: 'falsy' }).isFloat({ min: 0 }).withMessage('Enter the amount you paid').toFloat(),
];
export const submitUtrRules = [
  body('utr')
    .isString()
    .withMessage('Enter the UTR / UPI transaction reference number')
    .customSanitizer((v) => String(v ?? '').replace(/[\s-]/g, '').toUpperCase())
    .notEmpty()
    .withMessage('Enter the UTR / UPI transaction reference number')
    .matches(/^[A-Z0-9]{12,22}$/)
    .withMessage('The UTR must be 12-22 letters and digits (UPI references are usually 12 digits)'),
  amountField('amount', { min: 0.01 }),
];
export const reviewPaymentRules = [requiredText('reason', 'Rejection reason', 300).isLength({ min: 3 }).withMessage('Enter a reason of at least 3 characters')];
export const approvePaymentRules = [optionalText('note', 'Note', 300)];
export const verificationListRules = [
  ...paginationRules,
  query('status').optional({ values: 'falsy' }).isIn(['submitted', 'approved', 'rejected', 'awaiting_utr', 'all']),
  query('search').optional().isString().isLength({ max: 100 }),
];
export const removeStudentRules = [requiredText('reason', 'Removal reason', 300).isLength({ min: 3 }).withMessage('Enter a reason of at least 3 characters')];
export const restoreStudentRules = [optionalText('reason', 'Reason', 300)];
export const planChangePreviewRules = [query('studentId').isMongoId().withMessage('Select a valid student'), query('planId').isMongoId().withMessage('Select a valid plan')];
export const reactivateRules = [
  body('mode').optional().isIn(['resume', 'renew']).withMessage('Mode must be resume or renew'),
  optionalText('reason', 'Reason', 300),
  ...[amountField('amount', { optional: true }), methodField('paymentMethod'), body('paymentStatus').optional().isIn(['paid', 'pending']), optionalText('paymentReference', 'Payment reference', 100)],
];

// ---- Payments ----
export const recordPaymentRules = [
  requiredId('studentId', 'student'),
  amountField('amount', { min: 0.01 }),
  body('method').isIn(['cash', 'upi']).withMessage('Payment method must be cash or UPI'),
  body('status').optional().isIn(['paid', 'pending']),
  body('purpose').optional().isIn(['membership', 'renewal', 'other']),
  requiredText('description', 'Description', 200),
  optionalText('reference', 'Reference', 100),
  optionalText('notes', 'Notes', 500),
  dayKeyBody('dueDate', 'Due date'),
];
export const confirmPaymentRules = [body('method').optional().isIn(['cash', 'upi']).withMessage('Payment method must be cash or UPI'), optionalText('reference', 'Reference', 100)];
export const refundRules = [amountField('amount', { optional: true, min: 0.01 }), requiredText('reason', 'Refund reason', 300), booleanField('cancelMembership')];
export const listPaymentRules = [
  ...paginationRules,
  exportFormatRule,
  dayKeyQuery('from'),
  dayKeyQuery('to'),
  query('status').optional({ values: 'falsy' }).isIn(['pending', 'paid', 'failed', 'refunded', 'partially_refunded', 'cancelled']),
  query('method').optional({ values: 'falsy' }).isIn(['cash', 'upi', 'online']),
  query('student').optional({ values: 'falsy' }).isMongoId(),
  query('verification').optional({ values: 'falsy' }).isIn(['awaiting_utr', 'submitted', 'approved', 'rejected']),
];
export const transactionHistoryRules = [
  ...paginationRules,
  query('month').optional({ values: 'falsy' }).matches(/^\d{4}-(0[1-9]|1[0-2])$/).withMessage('month must be YYYY-MM'),
  query('direction').optional({ values: 'falsy' }).isIn(['in', 'out']).withMessage('direction must be in or out'),
  query('method').optional({ values: 'falsy' }).isIn(['cash', 'upi', 'online']),
  query('student').optional({ values: 'falsy' }).isMongoId(),
  query('category').optional({ values: 'falsy' }).isIn(EXPENSE_CATEGORIES).withMessage('Unknown category'),
];
export const gatewayOrderRules = [optionalId('planId', 'plan'), optionalId('paymentId', 'payment')];
export const gatewayVerifyRules = [
  body('razorpay_order_id').isString().notEmpty().isLength({ max: 100 }),
  body('razorpay_payment_id').isString().notEmpty().isLength({ max: 100 }),
  body('razorpay_signature').isString().notEmpty().isLength({ max: 200 }),
];

// ---- Reports ----
export const reportRangeRules = [...paginationRules, exportFormatRule, dayKeyQuery('from'), dayKeyQuery('to')];

// ---- Announcements ----
export const announcementRules = [
  requiredText('title', 'Title', 150),
  requiredText('message', 'Message', 2000),
  body('type').optional().isIn(['general', 'schedule_change', 'holiday', 'urgent']),
  booleanField('sendEmail'),
  booleanField('sendSms'),
];

export const announcementSeenRules = [
  body('ids').isArray({ min: 1, max: 50 }).withMessage('ids must be a list of 1 to 50 announcement ids'),
  body('ids.*').isMongoId().withMessage('Invalid announcement id'),
];

// ---- Shifts ----
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const shiftRules = (optional) => {
  const req = (chain) => (optional ? chain.optional() : chain);
  return [
    req(body('name', 'Shift name is required')).isString().trim().notEmpty().withMessage('Shift name is required').isLength({ max: 60 }).withMessage('Shift name must be at most 60 characters'),
    optionalText('description', 'Description', 300),
    req(body('startTime')).matches(TIME_RE).withMessage('Start time must be in HH:mm format'),
    req(body('endTime')).matches(TIME_RE).withMessage('End time must be in HH:mm format'),
    body('endTime').optional().custom((end, { req: r }) => {
      if (r.body.startTime && end === r.body.startTime) throw new Error('Start and end time cannot be the same');
      return true;
    }),
    req(body('capacity')).isInt({ min: 1, max: 10000 }).withMessage('Capacity must be 1-10000 students').toInt(),
    req(body('price')).isFloat({ min: 0, max: 1_000_000 }).withMessage('Price must be between 0 and 10,00,000').toFloat(),
    body('seats').optional().isArray({ max: 5000 }).withMessage('Seats must be a list'),
    body('seats.*').optional().isMongoId().withMessage('Select valid seats'),
    body('status').optional().isIn(['active', 'inactive']).withMessage('Status must be active or inactive'),
    body('sortOrder').optional().isInt({ min: 0, max: 1000 }).toInt(),
  ];
};
export const createShiftRules = shiftRules(false);
export const updateShiftRules = shiftRules(true);
export const durationsRules = [
  body('durations').isArray({ min: 1, max: 12 }).withMessage('Offer 1-12 membership durations'),
  body('durations.*.months').isInt({ min: 1, max: 36 }).withMessage('Durations must be 1-36 months').toInt(),
  body('durations.*.discountPercent').optional({ values: 'falsy' }).isFloat({ min: 0, max: 90 }).withMessage('Discount must be 0-90%').toFloat(),
];
export const shiftStatusRules = [body('status').isIn(['active', 'inactive']).withMessage('Status must be active or inactive')];
export const shiftWindowRules = [dayKeyQuery('from'), dayKeyQuery('to'), query('planId').optional({ values: 'falsy' }).isMongoId().withMessage('Select a valid plan')];
export const shiftStatsRules = [
  dayKeyQuery('from'),
  dayKeyQuery('to'),
  query('shift').optional({ values: 'falsy' }).isMongoId().withMessage('Select a valid shift'),
  query('status').optional({ values: 'falsy' }).isIn(['active', 'upcoming', 'pending', 'suspended', 'expired', 'all']),
];
const shiftChoiceRules = [
  body('shifts').isArray({ min: 1, max: 10 }).withMessage('Select at least one shift'),
  body('shifts.*.shiftId').isMongoId().withMessage('Select a valid shift'),
  body('shifts.*.seatId').optional({ values: 'falsy' }).isMongoId().withMessage('Select a valid seat'),
];
export const changeShiftsRules = [...shiftChoiceRules, optionalText('reason', 'Reason', 300), ...paymentRules];
export const extendMembershipRules = [
  body('days').isInt({ min: 1, max: 1095 }).withMessage('Extend by 1-1095 days').toInt(),
  optionalText('reason', 'Reason', 300),
  ...paymentRules,
];
export const suspendMembershipRules = [requiredText('reason', 'Suspension reason', 300).isLength({ min: 3 }).withMessage('Enter a reason of at least 3 characters')];
export const resumeMembershipRules = [optionalText('reason', 'Reason', 300)];
export const shiftRequestRules = [
  requiredId('toShiftId', 'shift'),
  optionalId('fromShiftId', 'current shift'),
  optionalId('seatId', 'seat'),
  requiredText('reason', 'Reason', 300).isLength({ min: 3 }).withMessage('Enter a reason of at least 3 characters'),
];
export const reviewShiftRequestRules = [optionalId('seatId', 'seat'), optionalText('note', 'Note', 300)];
export const rejectShiftRequestRules = [requiredText('reason', 'Rejection reason', 300).isLength({ min: 3 }).withMessage('Enter a reason of at least 3 characters')];
export const listShiftRequestRules = [...paginationRules, query('status').optional({ values: 'falsy' }).isIn(['pending', 'approved', 'rejected', 'cancelled', 'all'])];
