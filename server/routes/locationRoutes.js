import { Router } from 'express';
import { listCities, listCountries, listStates } from '../controllers/locationController.js';
import { validate } from '../middleware/validate.js';
import { idParam } from '../validators/common.js';

const router = Router();

router.get('/countries', listCountries);
router.get('/states', listStates);
router.get('/cities/:stateId', validate([idParam('stateId')]), listCities);

export default router;
