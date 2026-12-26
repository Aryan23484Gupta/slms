import { Router } from 'express';
import * as me from '../controllers/meController.js';
import { studentOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam, paginationRules } from '../validators/common.js';
import { leaderboardRules, leaderboardVisibilityRules, membershipRequestRules, reportRangeRules, shiftRequestRules, shiftWindowRules, studyGoalRules, submitUtrRules } from '../validators/operationValidators.js';
import * as shifts from '../controllers/shiftController.js';
import * as lockers from '../controllers/lockerController.js';
import { uploadImages } from '../middleware/upload.js';
import { uploadLimiter } from '../middleware/rateLimiters.js';
import { body, query } from 'express-validator';

// Student self-service. Everything is scoped to req.user + the library on their account.
const router = Router();
router.use(...studentOnly);

router.get('/dashboard', me.dashboard);
router.get('/qr', me.myQr);
router.get('/membership', me.myMembership);
router.get('/membership/upi', validate([query('planId').isMongoId().withMessage('Select a valid plan')]), me.myPlanUpiDetails);
router.get('/membership/quote', validate([query('planId').isMongoId().withMessage('Select a valid plan')]), me.myMembershipQuote);
router.get('/shifts', validate(shiftWindowRules), shifts.myShiftOptions);
router.get('/shifts/:id/seats', validate([idParam(), ...shiftWindowRules, query('purpose').optional().isIn(['new', 'change'])]), shifts.myShiftSeats);
router.get('/shift-requests', shifts.myShiftRequests);
router.post('/shift-requests', validate(shiftRequestRules), shifts.createShiftRequest);
router.delete('/shift-requests/:id', validate([idParam()]), shifts.cancelMyShiftRequest);
router.post('/membership/request', uploadLimiter, ...uploadImages('payments', 'screenshot'), validate(membershipRequestRules), me.requestMembership);
router.delete('/membership/request/:id', validate([idParam()]), me.cancelMyRequest);
router.get('/attendance', validate(reportRangeRules), me.myAttendance);
router.get('/study-hours', validate(reportRangeRules), me.myStudyHours);
router.get('/streak', me.myStreak);
router.put('/study-goal', validate(studyGoalRules), me.updateStudyGoal);
router.get('/leaderboard', validate(leaderboardRules), me.myLeaderboard);
router.put('/leaderboard/visibility', validate(leaderboardVisibilityRules), me.updateLeaderboardVisibility);
router.get('/seat', me.mySeat);
router.get('/payments', validate(paginationRules), me.myPayments);
router.get('/payments/:id/upi', validate([idParam()]), me.myUpiDetails);
router.post('/payments/:id/utr', validate([idParam()]), uploadLimiter, ...uploadImages('payments', 'screenshot'), validate(submitUtrRules), me.submitMyUtr);
router.get('/history', me.myHistory);
router.get('/locker', lockers.mine);
router.post('/locker/request', validate([body('note').optional().isString().trim().isLength({ max: 300 }).withMessage('Note must be at most 300 characters')]), lockers.request);
router.delete('/locker/request/:id', validate([idParam()]), lockers.cancelRequest);
router.get('/referrals', me.myReferrals);
router.post('/referrals/apply', validate([body('code').isString().trim().notEmpty().withMessage('Enter a referral code').isLength({ max: 20 }).withMessage('Enter a valid referral code')]), me.applyReferralCode);
router.get('/id-card', me.myIdCard);
router.get('/id-card/download', validate([query('format').optional().isIn(['png', 'pdf']).withMessage('format must be png or pdf')]), me.downloadMyIdCard);

export default router;
