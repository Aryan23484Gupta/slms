import { Router } from 'express';
import * as attendance from '../controllers/attendanceController.js';
import { librarianOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../validators/common.js';
import { attendanceListRules, manualAttendanceRules, offlineSyncRules, reportRangeRules, scanRules, shiftAttendanceRules } from '../validators/operationValidators.js';

const router = Router();
router.use(...librarianOnly);

router.post('/check-in', validate(manualAttendanceRules), attendance.manualCheckIn);
router.post('/check-out', validate(manualAttendanceRules), attendance.manualCheckOut);
router.post('/scan-qr', validate(scanRules), attendance.scanQr);
router.post('/sync', validate(offlineSyncRules), attendance.syncOfflineScans);
router.get('/offline-roster', attendance.offlineRoster);
router.get('/present', attendance.presentNow);
router.get('/shifts', validate(shiftAttendanceRules), attendance.shiftAttendance);
router.get('/', validate(attendanceListRules), attendance.listAttendance);
router.get('/student/:id', validate([idParam(), ...reportRangeRules]), attendance.studentAttendance);

export default router;
