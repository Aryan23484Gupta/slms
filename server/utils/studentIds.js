import { ApiError } from './ApiError.js';

/**
 * Identity documents a student can register with. The type and the number are both optional: students
 * registered before types existed only have a number (User.studentId), shown as "Student ID".
 */
export const ID_TYPES = {
  aadhaar: 'Aadhaar card',
  pan: 'PAN card',
  voter: 'Voter ID',
  driving_licence: 'Driving licence',
  passport: 'Passport',
  college: 'College / student ID',
  other: 'Other ID',
};
export const ID_TYPE_KEYS = Object.keys(ID_TYPES);

/** Cleans the number for its type. Returns { value } or { error }; an empty number is always allowed. */
export function normalizeIdNumber(idType, number) {
  const text = String(number ?? '').trim();
  if (!text) return { value: undefined };
  if (idType === 'aadhaar') {
    const digits = text.replace(/[\s-]/g, '');
    if (!/^(\d{12}|\d{4})$/.test(digits)) return { error: 'Enter the 12-digit Aadhaar number, or only its last 4 digits' };
    return { value: digits };
  }
  if (idType === 'pan') {
    const pan = text.replace(/[\s-]/g, '').toUpperCase();
    if (!/^[A-Z]{5}\d{4}[A-Z]$/.test(pan)) return { error: 'Enter a valid PAN, for example ABCDE1234F' };
    return { value: pan };
  }
  return { value: text };
}

/** The ID number as shown on screens and exports: only the last 4 digits of an Aadhaar number. */
export function displayIdNumber(idType, number) {
  if (!number) return '';
  return idType === 'aadhaar' ? `XXXX XXXX ${String(number).slice(-4)}` : number;
}

/** Sets the ID type and number together, checking the number against its type. */
export function applyStudentId(student, { idType, studentId }) {
  const nextType = idType === undefined ? student.idType : idType || undefined;
  const { value, error } = normalizeIdNumber(nextType, studentId === undefined ? student.studentId : studentId);
  if (error) throw ApiError.unprocessable(error, [{ field: 'studentId', message: error }]);
  student.idType = nextType;
  student.studentId = value;
}
