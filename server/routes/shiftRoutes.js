import { Router } from 'express';
import * as shifts from '../controllers/shiftController.js';
import { librarianOnly, requireLibraryOwner } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../validators/common.js';
import * as v from '../validators/operationValidators.js';

// Shift Management (librarian). Shift settings and prices belong to the library owner.
const router = Router();
router.use(...librarianOnly);

router.get('/', shifts.listShifts);
router.get('/stats', validate(v.shiftStatsRules), shifts.shiftStats);
router.get('/quote', shifts.quoteShifts);
router.get('/requests', validate(v.listShiftRequestRules), shifts.listShiftRequests);
router.post('/requests/:id/approve', validate([idParam(), ...v.reviewShiftRequestRules]), shifts.approveShiftRequest);
router.post('/requests/:id/reject', validate([idParam(), ...v.rejectShiftRequestRules]), shifts.rejectShiftRequest);
router.post('/', requireLibraryOwner, validate(v.createShiftRules), shifts.createShift);
router.put('/durations', requireLibraryOwner, validate(v.durationsRules), shifts.updateDurations);
router.put('/:id', requireLibraryOwner, validate([idParam(), ...v.updateShiftRules]), shifts.updateShift);
router.patch('/:id/status', requireLibraryOwner, validate([idParam(), ...v.shiftStatusRules]), shifts.setShiftStatus);
router.delete('/:id', requireLibraryOwner, validate([idParam()]), shifts.deleteShift);
router.get('/:id/students', validate([idParam()]), shifts.shiftStudents);
router.get('/:id/seats', validate([idParam(), ...v.shiftWindowRules]), shifts.shiftSeats);

export default router;
