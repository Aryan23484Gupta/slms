import { validationResult } from 'express-validator';
import { ApiError } from '../utils/ApiError.js';
import { rejectOperatorKeys } from './sanitize.js';

/** Runs express-validator chains and converts failures into a 422 with field-level messages. */
export const validate = (chains = []) => [
  // Multipart bodies are parsed by multer after the app-wide check, so check them again here.
  rejectOperatorKeys,
  ...chains,
  (req, res, next) => {
    const result = validationResult(req);
    if (!result.isEmpty()) {
      const errors = result.array({ onlyFirstError: true }).map((e) => ({ field: e.path, message: e.msg }));
      throw ApiError.unprocessable(errors[0]?.message || 'Validation failed', errors);
    }
    next();
  },
];
