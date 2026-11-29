import { Router } from 'express';
import * as seats from '../controllers/seatController.js';
import { librarianOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../validators/common.js';
import { assignSeatRules, createSeatRules, releaseSeatRules, updateSeatRules } from '../validators/operationValidators.js';

const router = Router();
router.use(...librarianOnly);

router.get('/', seats.listSeats);
router.post('/', validate(createSeatRules), seats.createSeats);
router.post('/assign', validate(assignSeatRules), seats.assignSeat);
router.post('/release', validate(releaseSeatRules), seats.releaseSeat);
router.put('/:id', validate([idParam(), ...updateSeatRules]), seats.updateSeat);
router.delete('/:id', validate([idParam()]), seats.deleteSeat);

export default router;
