import { Router } from 'express';
import * as memberships from '../controllers/membershipController.js';
import { librarianOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../validators/common.js';
import * as v from '../validators/operationValidators.js';

const router = Router();
router.use(...librarianOnly);

router.get('/plans', memberships.listPlans);
router.post('/plans', validate(v.createPlanRules), memberships.createPlan);
router.put('/plans/:id', validate([idParam(), ...v.updatePlanRules]), memberships.updatePlan);
router.get('/', validate(v.listMembershipRules), memberships.listMemberships);
router.post('/assign', validate(v.assignMembershipRules), memberships.assign);
router.post('/renew', validate(v.renewMembershipRules), memberships.renew);
router.post('/change-plan', validate(v.changePlanRules), memberships.changePlan);
router.post('/:id/cancel', validate([idParam(), ...v.cancelMembershipRules]), memberships.cancel);

export default router;
