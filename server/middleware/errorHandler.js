import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';
import { config } from '../config/env.js';
import { removeUploadedFiles } from './upload.js';

const DUPLICATE_MESSAGES = {
  email: 'An account with this email address already exists',
  mobile: 'An account with this mobile number already exists',
  number: 'A seat with this number already exists',
  receiptNo: 'Duplicate receipt number, please retry',
  memberNo: 'Please retry - member number conflict',
  name: 'A record with this name already exists',
  student: 'This student is already checked in',
  currentOccupant: 'This student is already occupying another seat',
  reservedFor: 'This student already has a reserved seat',
  utr: 'This UTR / transaction reference has already been submitted for another payment',
  cardToken: 'Please retry - ID card token conflict',
};

export function notFound(req, res, next) {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  removeUploadedFiles(req);

  let status = err.status || err.statusCode || 500;
  let message = err.message || 'Something went wrong';
  let details = err.details;
  let code = typeof err.code === 'string' ? err.code : undefined;

  if (err instanceof mongoose.Error.ValidationError) {
    status = 422;
    details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    message = details[0]?.message || 'Validation failed';
  } else if (err instanceof mongoose.Error.CastError) {
    status = 400;
    message = `Invalid value for ${err.path}`;
  } else if (err?.code === 11000) {
    status = 409;
    const keys = Object.keys(err.keyValue || err.keyPattern || {});
    const field = keys.find((k) => !['library', 'role'].includes(k)) || keys[0] || 'value';
    message = DUPLICATE_MESSAGES[field] || 'This record already exists';
    code = field === 'utr' ? 'DUPLICATE_UTR' : 'DUPLICATE';
  } else if (err?.name === 'MulterError') {
    status = 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? `File is too large (max ${config.maxUploadMb} MB)` : `Upload error: ${err.message}`;
  } else if (err?.type === 'entity.parse.failed') {
    status = 400;
    message = 'Request body is not valid JSON';
  } else if (err?.type === 'entity.too.large') {
    status = 413;
    message = 'Request body is too large';
  }

  if (status >= 500) {
    console.error('[error]', req.method, req.originalUrl, err);
    if (config.isProd) message = 'Internal server error';
  }

  res.status(status).json({ success: false, message, code, errors: details });
}
