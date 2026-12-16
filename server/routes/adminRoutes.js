import { Router } from 'express';
import { body } from 'express-validator';
import * as admin from '../controllers/adminController.js';
import * as ads from '../controllers/adsController.js';
import { AD_OVERRIDES, AD_PLACEMENTS, AD_SOURCES } from '../models/index.js';
import { uploadLimiter } from '../middleware/rateLimiters.js';
import { uploadMedia } from '../middleware/upload.js';
import { adminOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { libraryStatusRules } from '../validators/libraryValidators.js';
import { idParam, optionalText, paginationRules } from '../validators/common.js';

const router = Router();
router.use(...adminOnly);

router.get('/stats', admin.platformStats);
router.get('/libraries', validate(paginationRules), admin.listLibraries);
router.get('/libraries/:id', validate([idParam()]), admin.getLibraryForReview);
router.patch('/libraries/:id/status', validate([idParam(), ...libraryStatusRules]), admin.updateLibraryStatus);


// ---- Ads (platform owner): global switch, per-page switches, AdMob IDs, library plans, sponsor ads
const realDay = (v) => !v || (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime()) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v : !Number.isNaN(new Date(v).getTime()));
const dayRule = (field, required) => {
  const chain = body(field);
  if (!required) chain.optional({ values: 'null' });
  return chain.custom(realDay).withMessage('Enter a valid date');
};
const adRules = (create) => [
  create ? body('sponsor').isString().trim().notEmpty().withMessage('Sponsor name is required').isLength({ max: 80 }) : optionalText('sponsor', 'Sponsor', 80),
  optionalText('title', 'Title', 100),
  optionalText('text', 'Text', 300),
  optionalText('cta', 'Button text', 30),
  body('link').optional({ values: 'falsy' }).isURL({ protocols: ['http', 'https'], require_protocol: true }).withMessage('Link must start with http:// or https://'),
  body('phone').optional({ values: 'falsy' }).customSanitizer((v) => String(v).replace(/[^\d+]/g, '')).isLength({ min: 10, max: 13 }).withMessage('Enter a valid phone number'),
  dayRule('startDate', create),
  dayRule('endDate', create),
  body('allLibraries').optional().isBoolean().toBoolean(),
  body('isActive').optional().isBoolean().toBoolean(),
  body('libraries').optional().isArray({ max: 500 }),
  body('libraries.*').isMongoId().withMessage('Invalid library'),
  body('placements').optional().isArray(),
  body('placements.*').isIn(AD_PLACEMENTS).withMessage('Unknown ad page'),
];

router.get('/ads/settings', ads.getSettings);
router.put(
  '/ads/settings',
  validate([
    body('source').optional().isIn(AD_SOURCES).withMessage('Ad source must be off, local, google or both'),
    body('removeAdsPrice').optional().isFloat({ min: 0, max: 100000 }).withMessage('Enter a price between 0 and 1,00,000'),
    optionalText('contactPhone', 'Contact phone', 20),
  ]),
  ads.updateSettings,
);
router.get('/ads/local', validate(paginationRules), ads.listLocalAds);
router.post('/ads/local', validate(adRules(true)), ads.createLocalAd);
router.put('/ads/local/:id', validate([idParam(), ...adRules(false)]), ads.updateLocalAd);
router.delete('/ads/local/:id', validate([idParam()]), ads.deleteLocalAd);
router.put('/ads/local/:id/image', uploadLimiter, ...uploadMedia('image'), validate([idParam()]), ads.uploadLocalAdImage);
router.delete('/ads/local/:id/image', validate([idParam()]), ads.removeLocalAdImage);
router.patch(
  '/libraries/:id/ads',
  validate([
    idParam(),
    body('adSource').optional().isIn(AD_OVERRIDES).withMessage('Unknown ad source'),
    body('tier').optional().isIn(['free', 'paid']).withMessage('Plan must be free or paid'),
    dayRule('paidUntil', false),
    optionalText('note', 'Note', 300),
  ]),
  ads.updateLibraryAds,
);

export default router;
