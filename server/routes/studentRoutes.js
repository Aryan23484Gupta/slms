import { Router } from 'express';
import * as students from '../controllers/studentController.js';
import { librarianOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { uploadMedia } from '../middleware/upload.js';
import { uploadLimiter } from '../middleware/rateLimiters.js';
import { idParam } from '../validators/common.js';
import { query } from 'express-validator';
import { createStudentRules, listStudentsRules, removeStudentRules, restoreStudentRules, studentStatusRules, updateStudentRules } from '../validators/operationValidators.js';

const router = Router();
router.use(...librarianOnly);

router.get('/', validate(listStudentsRules), students.listStudents);
router.get('/search', students.searchStudents);
router.post('/', validate(createStudentRules), students.createStudent);
router.get('/:id', validate([idParam()]), students.getStudent);
router.put('/:id', validate([idParam(), ...updateStudentRules]), students.updateStudent);
router.patch('/:id/status', validate([idParam(), ...studentStatusRules]), students.setStudentStatus);
router.delete('/:id', validate([idParam()]), students.deleteStudent);
router.get('/:id/qr', validate([idParam()]), students.getStudentQr);
router.post('/:id/qr/regenerate', validate([idParam()]), students.regenerateStudentQr);
router.post('/:id/reset-password', validate([idParam()]), students.resetStudentPassword);
router.post('/:id/remove', validate([idParam(), ...removeStudentRules]), students.removeStudent);
router.post('/:id/restore', validate([idParam(), ...restoreStudentRules]), students.restoreStudent);
router.get('/:id/history', validate([idParam()]), students.studentHistory);
router.get('/:id/id-card', validate([idParam()]), students.getStudentIdCard);
router.get('/:id/id-card/download', validate([idParam(), query('format').optional().isIn(['png', 'pdf']).withMessage('format must be png or pdf')]), students.downloadStudentIdCard);
router.post('/:id/id-card/regenerate', validate([idParam()]), students.regenerateStudentIdCard);
router.put('/:id/avatar', validate([idParam()]), uploadLimiter, ...uploadMedia('avatar'), students.uploadStudentAvatar);
router.delete('/:id/avatar', validate([idParam()]), uploadLimiter, students.removeStudentAvatar);

export default router;
