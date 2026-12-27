import { body } from 'express-validator';
import {
  confirmPasswordField,
  emailField,
  idTypeField,
  mobileField,
  optionalText,
  passwordField,
  phoneField,
  pincodeField,
  requiredId,
  requiredText,
} from './common.js';
import { isValidPushToken } from '../services/push.js';

export const librarianSignupRules = [
  requiredText('name', 'Full name'),
  emailField(),
  mobileField(),
  passwordField(),
  confirmPasswordField(),
  requiredText('libraryName', 'Library name', 120),
  optionalText('libraryDescription', 'Library description', 2000),
  requiredText('libraryAddress', 'Library address', 300),
  requiredId('stateId', 'state'),
  requiredId('cityId', 'city/district'),
  pincodeField(),
  phoneField('libraryContact', 'library contact number'),
];

const identifier = body('identifier', 'Enter your email or mobile number').isString().trim().notEmpty().withMessage('Enter your email or mobile number').isLength({ max: 254 });
const password = body('password', 'Enter your password').isString().notEmpty().isLength({ max: 128 });

export const loginRules = [identifier, password];

export const studentLoginRules = [requiredId('libraryId', 'library'), identifier, password];

export const studentSignupRules = [
  requiredId('libraryId', 'library'),
  requiredText('name', 'Full name'),
  emailField(),
  mobileField(),
  idTypeField(),
  optionalText('studentId', 'ID number', 50),
  optionalText('college', 'College/University', 150),
  optionalText('referralCode', 'Referral code', 20),
  passwordField(),
  confirmPasswordField(),
];

export const forgotPasswordRules = [
  body('role').isIn(['librarian', 'student', 'admin']).withMessage('Invalid account type'),
  emailField(),
  body('libraryId')
    .if(body('role').equals('student'))
    .isMongoId()
    .withMessage('Select your library first'),
];

export const resetPasswordRules = [
  body('token', 'Invalid or expired reset link').isString().isLength({ min: 32, max: 128 }).withMessage('Invalid reset link'),
  passwordField(),
  confirmPasswordField(),
];

export const updateProfileRules = [
  body('name', 'Name cannot be empty').optional().isString().trim().notEmpty().isLength({ max: 100 }),
  emailField('email', { optional: true }),
  mobileField('mobile', 'mobile number', { optional: true }),
  optionalText('college', 'College/University', 150),
  idTypeField(),
  optionalText('studentId', 'ID number', 50),
  body('notificationPrefs.email').optional().isBoolean().toBoolean(),
  body('notificationPrefs.sms').optional().isBoolean().toBoolean(),
  body('notificationPrefs.push').optional().isBoolean().toBoolean(),
];

export const pushTokenRules = [
  body('token', 'Invalid push token').custom((value) => isValidPushToken(value)),
  body('platform', 'Platform must be ios or android').optional().isIn(['ios', 'android']),
];

export const removePushTokenRules = [body('token', 'Invalid push token').isString().isLength({ min: 1, max: 200 })];

export const changePasswordRules = [
  body('currentPassword', 'Enter your current password').isString().notEmpty(),
  passwordField('newPassword', 'New password'),
  confirmPasswordField('confirmPassword', 'newPassword'),
];

export const deleteAccountRules = [
  body('password', 'Enter your password').isString().notEmpty(),
  body('confirm').equals('DELETE').withMessage('Type DELETE to confirm'),
];
