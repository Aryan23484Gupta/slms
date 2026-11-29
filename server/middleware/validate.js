import { validationResult } from 'express-validator';
import { ApiError } from '../utils/ApiError.js';

/** Runs express-validator chains and converts failures into a 422 with field-level messages. */
export const validate = (chains = []) => [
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
