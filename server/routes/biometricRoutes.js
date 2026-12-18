import { Router } from 'express';
import { body, query } from 'express-validator';
import * as bio from '../controllers/biometricController.js';
import { librarianOnly, requireLibraryOwner } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { idParam, paginationRules } from '../validators/common.js';
import { DEVICE_MODES, PUNCH_RESULTS } from '../models/index.js';
import { bridgeLimiter } from '../middleware/rateLimiters.js';

const router = Router();

// Bridge program on the library PC: authenticated by device serial number + bridge key (no user login).
router.get('/bridge/ping', bridgeLimiter, bio.bridgePing);
router.post(
  '/bridge/punches',
  bridgeLimiter,
  validate([body('punches').isArray({ min: 0, max: 500 }).withMessage('punches must be a list of at most 500 punches')]),
  bio.bridgePunches,
);

// Librarians of the library (changes: owner only, like other library settings).
const owner = requireLibraryOwner;
router.use(...librarianOnly);
router.get('/', bio.overview);
router.put(
  '/settings',
  owner,
  validate([
    body('enabled').optional().isBoolean({ strict: true }),
    body('matchBy').optional().isIn(['memberNo', 'fingerprintId']).withMessage('Match by memberNo or fingerprintId'),
    body('debounceSeconds').optional().isInt({ min: 10, max: 3600 }).withMessage('Between 10 and 3600 seconds').toInt(),
  ]),
  bio.updateSettings,
);
router.post(
  '/devices',
  owner,
  validate([
    body('name').isString().trim().notEmpty().withMessage('Device name is required').isLength({ max: 60 }),
    body('serialNumber').isString().trim().matches(/^[A-Za-z0-9-]{4,40}$/).withMessage('Serial number: 4-40 letters, digits or dashes (see the device menu: System Info)'),
    body('mode').optional().isIn(DEVICE_MODES).withMessage('Mode must be adms or bridge'),
  ]),
  bio.addDevice,
);
router.patch(
  '/devices/:id',
  owner,
  validate([idParam(), body('name').optional().isString().trim().notEmpty().isLength({ max: 60 }), body('isActive').optional().isBoolean({ strict: true }), body('mode').optional().isIn(DEVICE_MODES)]),
  bio.updateDevice,
);
router.post('/devices/:id/key', owner, validate([idParam()]), bio.resetDeviceKey);
router.delete('/devices/:id', owner, validate([idParam()]), bio.removeDevice);
router.get('/punches', validate([...paginationRules, query('result').optional().isIn(PUNCH_RESULTS), query('device').optional().isMongoId()]), bio.listPunches);
router.put(
  '/students/:id',
  validate([idParam(), body('fingerprintId').optional({ values: 'falsy' }).isString().trim().matches(/^\d{1,9}$/).withMessage('Fingerprint ID is the user number on the device (digits only)')]),
  bio.setStudentFingerprint,
);

export default router;

/** ADMS / iClock push endpoints (mounted at /iclock, plain-text protocol). */
export const iclockRouter = Router();
iclockRouter.get('/cdata', bio.admsHandshake);
iclockRouter.post('/cdata', bio.admsUpload);
iclockRouter.get('/getrequest', bio.admsPoll);
iclockRouter.post('/devicecmd', bio.admsCommandReply);
iclockRouter.get('/ping', (req, res) => res.type('text/plain').send('OK'));
