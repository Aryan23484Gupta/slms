import { User, Library, RevokedToken } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { verifyAuthToken } from '../utils/security.js';

function readToken(req) {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : null;
}

async function resolveUser(token) {
  let payload;
  try {
    payload = verifyAuthToken(token);
  } catch {
    throw ApiError.unauthorized('Your session has expired. Please log in again.');
  }
  const [user, revoked] = await Promise.all([
    User.findById(payload.sub).select('+tokenVersion'),
    payload.jti ? RevokedToken.exists({ _id: String(payload.jti) }) : null,
  ]);
  if (!user || revoked || (user.tokenVersion || 0) !== payload.v || user.role !== payload.role) {
    throw ApiError.unauthorized('Your session is no longer valid. Please log in again.');
  }
  return { user, payload };
}

/** Requires a valid JWT. Sets req.user and req.libraryId (library scope comes from the DB, never the client). */
export async function authenticate(req, res, next) {
  const token = readToken(req);
  if (!token) throw ApiError.unauthorized();
  const { user, payload } = await resolveUser(token);
  if (!user.isActive) throw ApiError.forbidden('Your account has been deactivated. Please contact your library.');
  req.user = user;
  req.tokenPayload = payload;
  req.libraryId = user.library || null;
  next();
}

/** Populates req.user when a valid token is present, but never rejects the request. */
export async function optionalAuth(req, res, next) {
  const token = readToken(req);
  if (token) {
    try {
      const { user } = await resolveUser(token);
      if (user.isActive) {
        req.user = user;
        req.libraryId = user.library || null;
      }
    } catch {
      /* treat as anonymous */
    }
  }
  next();
}

export const authorize = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) throw ApiError.forbidden();
  next();
};

/** Loads the caller's library into req.library (librarian and student routes). */
export async function loadLibrary(req, res, next) {
  if (!req.libraryId) throw ApiError.forbidden('No library is linked to this account');
  const library = await Library.findById(req.libraryId);
  if (!library) throw ApiError.notFound('Library not found');
  req.library = library;

  if (req.user.role === 'student' && req.user.enrollment?.status === 'removed') {
    throw ApiError.forbidden('You were removed from this library. Register again as a new student to rejoin.', { code: 'STUDENT_REMOVED' });
  }
  if (req.user.role === 'student' && (library.status !== 'approved' || !library.isActive)) {
    throw ApiError.forbidden('This library is currently unavailable. Please contact the librarian.', { code: 'LIBRARY_UNAVAILABLE' });
  }
  next();
}

/** Blocks write operations while a library is suspended or rejected. */
export function requireOperationalLibrary(req, res, next) {
  if (req.method === 'GET') return next();
  const status = req.library?.status;
  if (status === 'suspended' || status === 'rejected') {
    throw ApiError.forbidden(
      status === 'suspended'
        ? 'Your library has been suspended by the platform administrator. Changes are disabled.'
        : 'Your library registration was rejected. Update your library details in Settings to resubmit.',
      { code: 'LIBRARY_NOT_OPERATIONAL' },
    );
  }
  next();
}

/**
 * Library settings (name, logo, UPI ID, payment methods...) may only be changed by the library's owner.
 * Libraries created before ownership was recorded fall back to any librarian of that library.
 */
export const libraryOwnerOnly = (message = 'Only the library owner can change these settings') => (req, res, next) => {
  const owner = req.library?.owner;
  if (owner && String(owner) !== String(req.user._id)) {
    throw ApiError.forbidden(message, { code: 'OWNER_ONLY' });
  }
  next();
};
export const requireLibraryOwner = libraryOwnerOnly();

export const librarianOnly = [authenticate, authorize('librarian'), loadLibrary, requireOperationalLibrary];
export const studentOnly = [authenticate, authorize('student'), loadLibrary];
export const adminOnly = [authenticate, authorize('admin')];
