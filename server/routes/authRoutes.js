import { Router } from 'express';
import * as auth from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { authLimiter, loginLimiter } from '../middleware/rateLimiters.js';
import { uploadImages } from '../middleware/upload.js';
import * as v from '../validators/authValidators.js';

const router = Router();

router.post('/librarian/signup', authLimiter, ...uploadImages('libraries', 'logo'), validate(v.librarianSignupRules), auth.librarianSignup);
router.post('/librarian/login', loginLimiter, validate(v.loginRules), auth.librarianLogin);
router.post('/student/signup', authLimiter, ...uploadImages('avatars', 'photo'), validate(v.studentSignupRules), auth.studentSignup);
router.post('/student/login', loginLimiter, validate(v.studentLoginRules), auth.studentLogin);
router.post('/admin/login', loginLimiter, validate(v.loginRules), auth.adminLogin);
router.post('/forgot-password', authLimiter, validate(v.forgotPasswordRules), auth.forgotPassword);
router.post('/reset-password', authLimiter, validate(v.resetPasswordRules), auth.resetPassword);
router.post('/logout', authenticate, auth.logout);
router.get('/me', authenticate, auth.me);
router.put('/me', authenticate, validate(v.updateProfileRules), auth.updateMe);
router.put('/me/avatar', authenticate, ...uploadImages('avatars', 'avatar'), auth.updateMyAvatar);
router.put('/change-password', authenticate, validate(v.changePasswordRules), auth.changePassword);
router.post('/push-token', authenticate, validate(v.pushTokenRules), auth.registerPushToken);
router.delete('/push-token', authenticate, validate(v.removePushTokenRules), auth.unregisterPushToken);

export default router;
