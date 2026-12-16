import { Router } from 'express';
import { body } from 'express-validator';
import * as lib from '../controllers/libraryController.js';
import { adminOnly, librarianOnly, optionalAuth, requireLibraryOwner } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { uploadImages, uploadMedia } from '../middleware/upload.js';
import { uploadLimiter } from '../middleware/rateLimiters.js';
import { librarianSignupRules } from '../validators/authValidators.js';
import { listLibrariesRules, updateLibraryRules } from '../validators/libraryValidators.js';
import { idParam } from '../validators/common.js';

const router = Router();

// Public discovery (server-side filtering + pagination)
router.get('/', validate(listLibrariesRules), lib.listLibraries);

// Librarian: own library management
router.get('/mine', ...librarianOnly, lib.getMyLibrary);
router.put('/mine/logo', ...librarianOnly, requireLibraryOwner, uploadLimiter, ...uploadMedia('logo'), lib.uploadLogo);
router.delete('/mine/logo', ...librarianOnly, requireLibraryOwner, uploadLimiter, lib.removeLogo);
router.post('/mine/images', ...librarianOnly, requireLibraryOwner, uploadLimiter, ...uploadImages('libraries', 'images', 6), lib.addImages);
router.delete('/mine/images', ...librarianOnly, requireLibraryOwner, validate([body('url').isString().notEmpty()]), lib.removeImage);

// Admin onboarding
router.post('/', ...adminOnly, uploadLimiter, ...uploadMedia('logo'), validate(librarianSignupRules), lib.createLibrary);

router.get('/:id', optionalAuth, lib.getLibrary);
router.get('/:id/seats', optionalAuth, lib.getLibrarySeats);
router.put('/:id', ...librarianOnly, requireLibraryOwner, validate([idParam(), ...updateLibraryRules]), lib.updateLibrary);

export default router;
