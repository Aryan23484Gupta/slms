import { body, param, query } from 'express-validator';
import { normalizePhone } from '../utils/http.js';
import { dateKey } from '../utils/dates.js';
import { ID_TYPE_KEYS } from '../utils/studentIds.js';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

export const idParam = (name = 'id') => param(name).isMongoId().withMessage('Invalid identifier');

export const requiredId = (field, label) => body(field).isMongoId().withMessage(`Select a valid ${label}`);
export const optionalId = (field, label) => body(field).optional({ values: 'falsy' }).isMongoId().withMessage(`Select a valid ${label}`);

export const requiredText = (field, label, max = 100) =>
  body(field)
    .isString()
    .withMessage(`${label} is required`)
    .trim()
    .notEmpty()
    .withMessage(`${label} is required`)
    .isLength({ max })
    .withMessage(`${label} must be at most ${max} characters`);

export const optionalText = (field, label, max = 500) =>
  body(field)
    .optional({ values: 'null' })
    .isString()
    .withMessage(`${label} must be text`)
    .trim()
    .isLength({ max })
    .withMessage(`${label} must be at most ${max} characters`);

export const emailField = (field = 'email', { optional = false } = {}) => {
  const chain = body(field);
  if (optional) chain.optional({ values: 'falsy' });
  return chain
    .isString()
    .withMessage('Email is required')
    .trim()
    .toLowerCase()
    .isEmail()
    .withMessage('Enter a valid email address')
    .isLength({ max: 254 });
};

export const mobileField = (field = 'mobile', label = 'mobile number', { optional = false } = {}) => {
  const chain = body(field);
  if (optional) chain.optional({ values: 'falsy' });
  return chain.customSanitizer(normalizePhone).matches(/^[6-9]\d{9}$/).withMessage(`Enter a valid 10-digit ${label}`);
};

export const phoneField = (field, label) =>
  body(field)
    .customSanitizer((v) => String(v ?? '').replace(/[^\d]/g, ''))
    .isLength({ min: 10, max: 12 })
    .withMessage(`Enter a valid ${label} (10-12 digits)`);

export const passwordField = (field = 'password', label = 'Password') =>
  body(field)
    .isString()
    .withMessage(`${label} is required`)
    .isLength({ min: 8, max: 72 })
    .withMessage(`${label} must be 8-72 characters`)
    .matches(/[A-Za-z]/)
    .withMessage(`${label} must contain at least one letter`)
    .matches(/\d/)
    .withMessage(`${label} must contain at least one number`);

export const confirmPasswordField = (field = 'confirmPassword', of = 'password') =>
  body(field)
    .custom((value, { req }) => value === req.body[of])
    .withMessage('Passwords do not match');

export const pincodeField = (field = 'pincode') =>
  body(field).trim().matches(/^[1-9]\d{5}$/).withMessage('Enter a valid 6-digit PIN code');

export const timeField = (field, label = 'Time') => body(field).optional({ values: 'falsy' }).matches(TIME).withMessage(`${label} must be in HH:mm format`);

export const booleanField = (field) => body(field).optional().isBoolean().withMessage(`${field} must be true or false`).toBoolean();

// A real calendar day: 2026-02-31 or 2026-99-99 are refused instead of silently falling back to a default range.
const isRealDay = (value) => {
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
};
export const dayKeyQuery = (field) =>
  query(field).optional({ values: 'falsy' }).matches(DAY_KEY).withMessage(`${field} must be a date (YYYY-MM-DD)`).bail().custom(isRealDay).withMessage(`${field} must be a real date`);
export const dayKeyBody = (field, label = 'Date') =>
  body(field).optional({ values: 'falsy' }).matches(DAY_KEY).withMessage(`${label} must be a date (YYYY-MM-DD)`).bail().custom(isRealDay).withMessage(`${label} must be a real date`);

/** Joining date of a student: a day from 2000 up to today in the library's timezone. */
export const joiningDateField = (field = 'joiningDate') =>
  dayKeyBody(field, 'Joining date')
    .bail()
    .custom((value, { req }) => value >= '2000-01-01' && value <= dateKey(new Date(), req.library?.timezone))
    .withMessage('Joining date cannot be in the future or before the year 2000');

export const idTypeField = () => body('idType').optional({ values: 'falsy' }).isIn(ID_TYPE_KEYS).withMessage('Choose an ID type from the list');

export const paginationRules = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be a positive number'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be between 1 and 100'),
];

export const exportFormatRule = query('format').optional().isIn(['json', 'pdf', 'xlsx']).withMessage('format must be json, pdf or xlsx');

export const amountField = (field = 'amount', { optional = false, min = 0 } = {}) => {
  const chain = body(field);
  if (optional) chain.optional({ values: 'null' });
  return chain.isFloat({ min, max: 1_000_000 }).withMessage(`Amount must be a number between ${min} and 10,00,000`).toFloat();
};

export const methodField = (field = 'paymentMethod', methods = ['cash', 'upi']) =>
  body(field).optional().isIn(methods).withMessage(`Payment method must be one of: ${methods.join(', ')}`);
