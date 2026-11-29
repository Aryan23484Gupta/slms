import { Router } from 'express';
import * as admin from '../controllers/adminController.js';
import { adminOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { libraryStatusRules } from '../validators/libraryValidators.js';
import { idParam, paginationRules } from '../validators/common.js';

const router = Router();
router.use(...adminOnly);

router.get('/stats', admin.platformStats);
router.get('/libraries', validate(paginationRules), admin.listLibraries);
router.get('/libraries/:id', validate([idParam()]), admin.getLibraryForReview);
router.patch('/libraries/:id/status', validate([idParam(), ...libraryStatusRules]), admin.updateLibraryStatus);

export default router;
