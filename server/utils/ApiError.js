export class ApiError extends Error {
  constructor(status, message, { code, details } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  static badRequest(message = 'Invalid request', opts) {
    return new ApiError(400, message, opts);
  }

  static unauthorized(message = 'Please log in to continue', opts) {
    return new ApiError(401, message, opts);
  }

  static forbidden(message = 'You do not have permission to perform this action', opts) {
    return new ApiError(403, message, opts);
  }

  static notFound(message = 'Not found', opts) {
    return new ApiError(404, message, opts);
  }

  static conflict(message = 'Conflict', opts) {
    return new ApiError(409, message, opts);
  }

  static unprocessable(message = 'Validation failed', details) {
    return new ApiError(422, message, { details });
  }
}
