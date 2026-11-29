import { Router } from 'express';
import * as students from '../controllers/studentController.js';
import { librarianOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { uploadImages } from '../middleware/upload.js';
import { idParam } from '../validators/common.js';
import { createStudentRules, listStudentsRules, studentStatusRules, updateStudentRules } from '../validators/operationValidators.js';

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
router.put('/:id/avatar', validate([idParam()]), ...uploadImages('avatars', 'avatar'), students.uploadStudentAvatar);

export default router;
