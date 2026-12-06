import { Router } from 'express';
import * as memberships from '../controllers/membershipController.js';
import { librarianOnly, requireLibraryOwner } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../validators/common.js';
import * as v from '../validators/operationValidators.js';

const router = Router();
router.use(...librarianOnly);

router.get('/plans', memberships.listPlans);
// Prices and plans are library settings: only the owner may change them.
router.post('/plans', requireLibraryOwner, validate(v.createPlanRules), memberships.createPlan);
router.put('/plans/:id', requireLibraryOwner, validate([idParam(), ...v.updatePlanRules]), memberships.updatePlan);
router.get('/', validate(v.listMembershipRules), memberships.listMemberships);
router.post('/assign', validate(v.assignMembershipRules), memberships.assign);
router.post('/renew', validate(v.renewMembershipRules), memberships.renew);
router.get('/change-plan/preview', validate(v.planChangePreviewRules), memberships.changePlanPreview);
router.post('/change-plan', validate(v.changePlanRules), memberships.changePlan);
router.get('/:id/reactivation', validate([idParam()]), memberships.getReactivation);
router.post('/:id/reactivate', validate([idParam(), ...v.reactivateRules]), memberships.reactivate);
router.post('/:id/cancel', validate([idParam(), ...v.cancelMembershipRules]), memberships.cancel);
router.put('/:id/shifts', validate([idParam(), ...v.changeShiftsRules]), memberships.changeShifts);
router.post('/:id/extend', validate([idParam(), ...v.extendMembershipRules]), memberships.extend);
router.post('/:id/suspend', validate([idParam(), ...v.suspendMembershipRules]), memberships.suspend);
router.post('/:id/resume', validate([idParam(), ...v.resumeMembershipRules]), memberships.resume);

export default router;
