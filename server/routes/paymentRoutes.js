import { Router } from 'express';
import * as payments from '../controllers/paymentController.js';
import { authenticate, authorize, librarianOnly, loadLibrary, studentOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../validators/common.js';
import * as v from '../validators/operationValidators.js';

const router = Router();
const librarianOrStudent = [authenticate, authorize('librarian', 'student'), loadLibrary];

// Online payments (students). The webhook is mounted in app.js because it needs the raw body.
router.post('/gateway/order', ...studentOnly, validate(v.gatewayOrderRules), payments.createGatewayOrder);
router.post('/gateway/verify', ...studentOnly, validate(v.gatewayVerifyRules), payments.verifyGatewayPayment);

router.get('/receipt/:id', ...librarianOrStudent, validate([idParam()]), payments.downloadReceipt);
router.get('/', ...librarianOnly, validate(v.listPaymentRules), payments.listPayments);
router.post('/', ...librarianOnly, validate(v.recordPaymentRules), payments.recordPayment);
router.get('/:id', ...librarianOrStudent, validate([idParam()]), payments.getPayment);
router.patch('/:id/confirm', ...librarianOnly, validate([idParam(), ...v.confirmPaymentRules]), payments.confirmPayment);
router.post('/:id/refund', ...librarianOnly, validate([idParam(), ...v.refundRules]), payments.refund);
router.patch('/:id/cancel', ...librarianOnly, validate([idParam()]), payments.cancelPayment);
router.post('/:id/remind', ...librarianOnly, validate([idParam()]), payments.remind);

export default router;
