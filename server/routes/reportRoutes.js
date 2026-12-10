import { Router } from 'express';
import * as reports from '../controllers/reportController.js';
import { librarianOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { reportRangeRules } from '../validators/operationValidators.js';
import { idParam } from '../validators/common.js';

const router = Router();
router.use(...librarianOnly);

router.get('/dashboard', reports.dashboard);
router.get('/attendance', validate(reportRangeRules), reports.attendanceReport);
router.get('/revenue', validate(reportRangeRules), reports.revenueReport);
router.get('/revenue/students', reports.revenueByStudent);
router.get('/revenue/students/:id', validate([idParam()]), reports.studentRevenue);
router.get('/occupancy', validate(reportRangeRules), reports.occupancyReport);
router.get('/memberships', validate(reportRangeRules), reports.membershipReport);
router.get('/students', reports.studentReport);

export default router;
