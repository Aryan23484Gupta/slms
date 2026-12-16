import { Router } from 'express';
import { body, query } from 'express-validator';
import * as ads from '../controllers/adsController.js';
import { authenticate, authorize, loadLibrary } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../validators/common.js';
import { AD_PLACEMENTS } from '../models/index.js';

/** Ads for signed-in students and librarians (always scoped to their own library). */
const router = Router();
router.use(authenticate, authorize('student', 'librarian'), loadLibrary);

router.get('/', validate([query('placement').isIn(AD_PLACEMENTS).withMessage('Unknown ad placement')]), ads.getPlacement);
router.get('/all', ads.getAllPlacements);
const placementBody = body('placement').optional().isIn(AD_PLACEMENTS).withMessage('Unknown ad placement');
router.post('/:id/view', validate([idParam(), placementBody]), ads.trackEvent('view'));
router.post('/:id/tap', validate([idParam(), placementBody]), ads.trackEvent('tap'));

export default router;
