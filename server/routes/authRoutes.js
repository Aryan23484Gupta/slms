import { Router } from 'express';
import * as auth from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { accountLoginLimiter, authLimiter, loginLimiter, uploadLimiter } from '../middleware/rateLimiters.js';
import { uploadMedia } from '../middleware/upload.js';
import * as v from '../validators/authValidators.js';

const router = Router();

router.post('/librarian/signup', authLimiter, ...uploadMedia('logo'), validate(v.librarianSignupRules), auth.librarianSignup);
router.post('/librarian/login', loginLimiter, accountLoginLimiter, validate(v.loginRules), auth.librarianLogin);
router.post('/student/signup', authLimiter, ...uploadMedia('photo'), validate(v.studentSignupRules), auth.studentSignup);
router.post('/student/login', loginLimiter, accountLoginLimiter, validate(v.studentLoginRules), auth.studentLogin);
router.post('/admin/login', loginLimiter, accountLoginLimiter, validate(v.loginRules), auth.adminLogin);
router.post('/forgot-password', authLimiter, validate(v.forgotPasswordRules), auth.forgotPassword);
router.post('/reset-password', authLimiter, validate(v.resetPasswordRules), auth.resetPassword);
router.post('/logout', authenticate, auth.logout);
router.get('/me', authenticate, auth.me);
router.put('/me', authenticate, validate(v.updateProfileRules), auth.updateMe);
// Profile photo of the signed-in user (stored in Supabase Storage; only the URL/path are kept in MongoDB).
router.put('/me/avatar', authenticate, uploadLimiter, ...uploadMedia('avatar'), auth.updateMyAvatar);
router.delete('/me/avatar', authenticate, uploadLimiter, auth.removeMyAvatar);
// Delete my account (students and librarians; a library owner's request goes to the platform admin).
router.post('/me/delete', authenticate, authLimiter, validate(v.deleteAccountRules), auth.deleteMyAccount);
router.put('/change-password', authenticate, validate(v.changePasswordRules), auth.changePassword);
router.post('/push-token', authenticate, validate(v.pushTokenRules), auth.registerPushToken);
router.delete('/push-token', authenticate, validate(v.removePushTokenRules), auth.unregisterPushToken);

export default router;
