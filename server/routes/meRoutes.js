import { Router } from 'express';
import * as me from '../controllers/meController.js';
import { studentOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam, paginationRules } from '../validators/common.js';
import { membershipRequestRules, reportRangeRules } from '../validators/operationValidators.js';

// Student self-service. Everything is scoped to req.user + the library on their account.
const router = Router();
router.use(...studentOnly);

router.get('/dashboard', me.dashboard);
router.get('/qr', me.myQr);
router.get('/membership', me.myMembership);
router.post('/membership/request', validate(membershipRequestRules), me.requestMembership);
router.delete('/membership/request/:id', validate([idParam()]), me.cancelMyRequest);
router.get('/attendance', validate(reportRangeRules), me.myAttendance);
router.get('/study-hours', validate(reportRangeRules), me.myStudyHours);
router.get('/seat', me.mySeat);
router.get('/payments', validate(paginationRules), me.myPayments);

export default router;
