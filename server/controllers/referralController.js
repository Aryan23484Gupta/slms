import { ApiError } from '../utils/ApiError.js';
import { getPagination, sendPaginated, sendSuccess } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { cancelReferral, libraryReferrals, referralSettings, saveReferralSettings } from '../services/referrals.js';

/** Librarian: referrals of the library, newest first, with counts and the program settings. */
export async function list(req, res) {
  const { page, limit } = getPagination(req.query);
  const { items, total, counts, settings } = await libraryReferrals(req.library, { status: req.query.status || undefined, page, limit });
  return sendPaginated(res, items, { page, limit, total }, { counts, settings });
}

export async function getSettings(req, res) {
  return sendSuccess(res, referralSettings(req.library));
}

/** Owner only: turn refer & earn on/off and choose the reward. */
export async function updateSettings(req, res) {
  const settings = await saveReferralSettings(req.library, { enabled: req.body.enabled, rewardType: req.body.rewardType, rewardValue: req.body.rewardValue });
  await audit(req, 'referral.settings', { entityType: 'Library', entityId: req.libraryId, details: settings });
  return sendSuccess(res, settings, 'Refer & earn settings saved');
}

export async function cancel(req, res) {
  if (!req.params.id) throw ApiError.badRequest('Referral id is required');
  const referral = await cancelReferral(req.library, { id: req.params.id, actor: req.user, reason: req.body.reason });
  await audit(req, 'referral.cancel', { entityType: 'Referral', entityId: referral._id, details: { reason: req.body.reason } });
  return sendSuccess(res, referral, 'Referral cancelled');
}
