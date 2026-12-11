import { Locker } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { sendSuccess } from '../utils/http.js';
import { audit } from '../services/audit.js';
import {
  allocateLocker,
  cancelMyLockerRequest,
  findStudentForLocker,
  lockerOverview,
  myLocker,
  rejectLocker,
  releaseLocker,
  requestLocker,
  saveLockerSettings,
} from '../services/lockers.js';

const paymentFrom = (b) => ({ method: b.paymentMethod || 'cash', status: b.paymentStatus || 'paid', reference: b.paymentReference });

// ---------------------------------------------------------------- librarian

export async function overview(req, res) {
  return sendSuccess(res, await lockerOverview(req.library));
}

export async function updateSettings(req, res) {
  const settings = await saveLockerSettings(req.library, { total: req.body.total, price: req.body.price, freeShifts: req.body.freeShifts });
  await audit(req, 'locker.settings', { entityType: 'Library', entityId: req.libraryId, details: settings });
  return sendSuccess(res, settings, 'Locker settings saved');
}

export async function approve(req, res) {
  const locker = await Locker.findOne({ _id: req.params.id, library: req.libraryId, status: 'pending' });
  if (!locker) throw ApiError.notFound('No pending locker request found');
  const student = await findStudentForLocker(req.library, locker.student);
  const saved = await allocateLocker(req.library, { locker, student, lockerNumber: req.body.lockerNumber, actor: req.user, payment: paymentFrom(req.body) });
  await audit(req, 'locker.approve', { entityType: 'Locker', entityId: saved._id, details: { student: student._id, lockerNumber: saved.lockerNumber, free: saved.free, amount: saved.amount } });
  return sendSuccess(res, saved, `Locker ${saved.lockerNumber} given to ${student.name}${saved.free ? ' (free)' : ''}`);
}

export async function assign(req, res) {
  const student = await findStudentForLocker(req.library, req.body.studentId);
  const saved = await allocateLocker(req.library, { student, lockerNumber: req.body.lockerNumber, actor: req.user, payment: paymentFrom(req.body) });
  await audit(req, 'locker.assign', { entityType: 'Locker', entityId: saved._id, details: { student: student._id, lockerNumber: saved.lockerNumber, free: saved.free, amount: saved.amount } });
  return sendSuccess(res, saved, `Locker ${saved.lockerNumber} given to ${student.name}${saved.free ? ' (free)' : ''}`, 201);
}

export async function reject(req, res) {
  const locker = await rejectLocker(req.library, { id: req.params.id, reason: req.body.reason, actor: req.user });
  await audit(req, 'locker.reject', { entityType: 'Locker', entityId: locker._id, details: { reason: req.body.reason } });
  return sendSuccess(res, locker, 'Locker request declined');
}

export async function release(req, res) {
  const locker = await releaseLocker(req.library, { id: req.params.id, reason: req.body.reason, actor: req.user });
  await audit(req, 'locker.release', { entityType: 'Locker', entityId: locker._id, details: { lockerNumber: locker.lockerNumber, reason: req.body.reason } });
  return sendSuccess(res, locker, `Locker ${locker.lockerNumber} released`);
}

// ---------------------------------------------------------------- student

export async function mine(req, res) {
  return sendSuccess(res, await myLocker(req.library, req.user));
}

export async function request(req, res) {
  const locker = await requestLocker(req.library, req.user, { note: req.body.note });
  return sendSuccess(res, locker, 'Locker requested. The librarian will assign you a locker.', 201);
}

export async function cancelRequest(req, res) {
  const locker = await cancelMyLockerRequest(req.library, req.user, req.params.id);
  return sendSuccess(res, locker, 'Locker request cancelled');
}
