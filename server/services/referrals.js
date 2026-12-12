import crypto from 'node:crypto';
import { Library, Payment, Referral, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { notify, notifyLibrarians } from './notifications.js';

// Refer & earn. A student shares their code; a friend who joins the same library with it becomes a
// "pending" referral. When the friend's first membership payment is received the referrer earns the
// library's reward (bonus days or rupees off), which is used up automatically on their next renewal.

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I, easy to read out loud
const CODE_LENGTH = 6;
const EARNING_PURPOSES = ['membership', 'renewal', 'upgrade', 'downgrade'];
const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const money = (n) => `Rs. ${Number(n || 0).toLocaleString('en-IN')}`;
const firstName = (name) => String(name || 'Your friend').trim().split(/\s+/)[0];

export const normalizeReferralCode = (value) => String(value ?? '').replace(/[\s-]/g, '').toUpperCase();

export function referralSettings(library) {
  const rs = library?.referralSettings || {};
  return {
    enabled: Boolean(rs.enabled),
    rewardType: rs.rewardType === 'discount' ? 'discount' : 'days',
    rewardValue: Number.isFinite(Number(rs.rewardValue)) ? Number(rs.rewardValue) : 7,
  };
}

/** "7 bonus days" / "Rs. 100 off" */
export function rewardText(reward) {
  if (!reward?.type) return '';
  if (reward.type === 'discount') return `${money(reward.value)} off`;
  return `${reward.value} bonus day${reward.value === 1 ? '' : 's'}`;
}

function randomCode() {
  const bytes = crypto.randomBytes(CODE_LENGTH);
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

/** The student's own referral code, created the first time it is needed (unique within the library). */
export async function ensureReferralCode(student) {
  if (student.referralCode) return student.referralCode;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const code = randomCode();
    try {
      const updated = await User.findOneAndUpdate(
        { _id: student._id, referralCode: { $exists: false } },
        { $set: { referralCode: code } },
        { returnDocument: 'after' },
      ).select('referralCode');
      const saved = updated?.referralCode || (await User.findById(student._id).select('referralCode').lean())?.referralCode;
      if (saved) {
        student.referralCode = saved;
        return saved;
      }
    } catch (err) {
      if (err?.code !== 11000) throw err; // same code already used in this library: try another one
    }
  }
  throw ApiError.conflict('Could not create a referral code. Please try again.');
}

/** True once the student has paid for any membership (a referral code can only be added before that). */
async function hasPaidMembership(studentId) {
  return Boolean(await Payment.exists({ student: studentId, purpose: { $in: EARNING_PURPOSES }, status: { $in: ['paid', 'partially_refunded', 'refunded'] }, amount: { $gt: 0 } }));
}

/** Checks a friend's code for a student of `library` without saving anything. Returns the referrer. */
export async function findReferrer(library, rawCode, { student } = {}) {
  const code = normalizeReferralCode(rawCode);
  if (!code) return null;
  if (!/^[A-Z0-9]{4,12}$/.test(code)) throw ApiError.badRequest('This referral code is not valid. Check it with your friend.', { code: 'BAD_REFERRAL_CODE' });
  const referrer = await User.findOne({ role: 'student', library: library._id, referralCode: code }).select('name enrollment isActive referralCode').lean();
  if (!referrer || referrer.enrollment?.status === 'removed' || referrer.isActive === false) {
    throw ApiError.badRequest('No student of this library has this referral code. Check it with your friend.', { code: 'BAD_REFERRAL_CODE' });
  }
  if (student && String(referrer._id) === String(student._id)) throw ApiError.badRequest('You cannot use your own referral code.', { code: 'OWN_REFERRAL_CODE' });
  return referrer;
}

/**
 * Records that `student` joined with `code`. Only while the library runs refer & earn, only once per
 * student, and only before the student's first membership payment.
 */
export async function linkReferral({ library, student, code, referrer: knownReferrer, source = 'student' }) {
  const settings = referralSettings(library);
  if (!settings.enabled) throw ApiError.badRequest('This library is not running refer & earn right now.', { code: 'REFERRALS_OFF' });
  const referrer = knownReferrer || (await findReferrer(library, code, { student }));
  if (!referrer) throw ApiError.badRequest('Enter a referral code');
  if (String(referrer._id) === String(student._id)) throw ApiError.badRequest('You cannot use your own referral code.', { code: 'OWN_REFERRAL_CODE' });
  if (student.referredBy || (await Referral.exists({ referred: student._id }))) {
    throw ApiError.conflict('A referral code has already been added for this student.', { code: 'ALREADY_REFERRED' });
  }
  if (await hasPaidMembership(student._id)) {
    throw ApiError.badRequest('A referral code can only be added before the first membership payment.', { code: 'REFERRAL_TOO_LATE' });
  }
  let referral;
  try {
    referral = await Referral.create({ library: library._id, referrer: referrer._id, referred: student._id, code: referrer.referralCode });
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict('A referral code has already been added for this student.', { code: 'ALREADY_REFERRED' });
    throw err;
  }
  await User.updateOne({ _id: student._id }, { $set: { referredBy: referrer._id } });
  student.referredBy = referrer._id;
  await notify({
    library,
    recipients: [referrer._id],
    type: 'referral',
    title: 'Your friend joined',
    message: `${firstName(student.name)} joined ${library.name} with your referral code${source === 'librarian' ? ' (added by the librarian)' : ''}. You get ${rewardText({ type: settings.rewardType, value: settings.rewardValue })} on your next renewal once they pay for their first membership.`,
    link: '/student/referrals',
    email: false,
  });
  return referral;
}

/**
 * Called whenever a payment becomes paid. The referred student's first paid membership payment turns
 * their pending referral into an earned reward for the referrer. Never throws (payments must not fail
 * because of a referral problem).
 */
export async function creditReferralForPayment(payment) {
  try {
    if (!payment || !(Number(payment.amount) > 0) || !EARNING_PURPOSES.includes(payment.purpose)) return null;
    const studentId = payment.student?._id ?? payment.student;
    const pending = await Referral.findOne({ referred: studentId, status: 'pending' }).lean();
    if (!pending) return null;
    const library = await Library.findById(pending.library).select('name referralSettings settings').lean();
    const settings = referralSettings(library);
    if (!settings.enabled || !(settings.rewardValue > 0)) return null;
    const now = new Date();
    const earned = await Referral.findOneAndUpdate(
      { _id: pending._id, status: 'pending' },
      { $set: { status: 'earned', earnedAt: now, earnedPayment: payment._id, reward: { type: settings.rewardType, value: settings.rewardValue } } },
      { returnDocument: 'after' },
    );
    if (!earned) return null;
    const friend = await User.findById(studentId).select('name').lean();
    const text = rewardText(earned.reward);
    await notify({
      library,
      recipients: [earned.referrer],
      type: 'referral',
      title: 'Referral reward earned',
      message: `${firstName(friend?.name)} took a membership with your referral code. You earned ${text}, which will be applied to your next renewal automatically.`,
      link: '/student/referrals',
    });
    const referrer = await User.findById(earned.referrer).select('name').lean();
    await notifyLibrarians(library._id, {
      type: 'referral',
      title: 'Referral reward earned',
      message: `${referrer?.name || 'A student'} earned ${text} for referring ${friend?.name || 'a new student'}. It will be applied to their next renewal.`,
      link: '/librarian/referrals',
      email: false,
    });
    return earned;
  } catch (err) {
    console.error('[referrals] could not credit referral', err.message);
    return null;
  }
}

/** Earned rewards of a student and what they would take off a membership costing `price`. */
export async function previewReferralRewards(studentId, price) {
  const rewards = await Referral.find({ referrer: studentId, status: 'earned' }).sort({ earnedAt: 1, _id: 1 }).lean();
  let remaining = round2(price);
  let discount = 0;
  let bonusDays = 0;
  const used = [];
  for (const r of rewards) {
    const value = Number(r.reward?.value) || 0;
    if (r.reward?.type === 'days') {
      bonusDays += Math.round(value);
      used.push({ id: r._id, amount: 0 });
    } else if (remaining > 0) {
      const take = round2(Math.min(value, remaining));
      remaining = round2(remaining - take);
      discount = round2(discount + take);
      used.push({ id: r._id, amount: take });
    }
  }
  return { discount, bonusDays, count: used.length, used, available: rewards.length };
}

/**
 * Uses the student's earned rewards on a membership being created (renewal or first plan). Each reward
 * is claimed atomically, so two requests at once can never spend the same reward twice.
 * Returns null when there was nothing to apply.
 */
export async function claimReferralRewards({ studentId, membershipId, price }) {
  const preview = await previewReferralRewards(studentId, price);
  if (!preview.count) return null;
  const now = new Date();
  let discount = 0;
  let bonusDays = 0;
  let count = 0;
  for (const item of preview.used) {
    const claimed = await Referral.findOneAndUpdate(
      { _id: item.id, status: 'earned' },
      { $set: { status: 'redeemed', redeemedAt: now, redeemedMembership: membershipId, redeemedAmount: item.amount } },
      { returnDocument: 'after' },
    ).lean();
    if (!claimed) continue;
    count += 1;
    if (claimed.reward?.type === 'days') bonusDays += Math.round(Number(claimed.reward.value) || 0);
    else discount = round2(discount + item.amount);
  }
  if (!count) return null;
  return { discount, bonusDays, count, baseAmount: round2(price) };
}

/** Gives rewards back when the membership they were used on is withdrawn before it was paid/used. */
export async function releaseReferralRewards(membershipId) {
  if (!membershipId) return 0;
  const result = await Referral.updateMany(
    { redeemedMembership: membershipId, status: 'redeemed' },
    { $set: { status: 'earned' }, $unset: { redeemedAt: 1, redeemedMembership: 1, redeemedAmount: 1 } },
  );
  return result.modifiedCount || 0;
}

const referralRow = (r, { forStudent = false } = {}) => ({
  _id: r._id,
  status: r.status,
  reward: r.reward?.type ? { ...r.reward, text: rewardText(r.reward) } : null,
  createdAt: r.createdAt,
  earnedAt: r.earnedAt,
  redeemedAt: r.redeemedAt,
  redeemedAmount: r.redeemedAmount,
  cancelledAt: r.cancelledAt,
  cancelReason: r.cancelReason,
  // Students only see their friend's first name; the librarian sees both students.
  friend: forStudent ? { name: firstName(r.referred?.name) } : r.referred && { _id: r.referred._id, name: r.referred.name, memberNo: r.referred.memberNo, mobile: r.referred.mobile },
  ...(forStudent ? {} : { referrer: r.referrer && { _id: r.referrer._id, name: r.referrer.name, memberNo: r.referrer.memberNo, mobile: r.referrer.mobile } }),
});

/** Everything the student's Refer & earn page shows. */
export async function studentReferralOverview(library, student) {
  const settings = referralSettings(library);
  const code = settings.enabled || student.referralCode ? await ensureReferralCode(student) : null;
  const [rows, referredByDoc, paid] = await Promise.all([
    Referral.find({ referrer: student._id }).sort({ createdAt: -1 }).limit(100).populate('referred', 'name').lean(),
    Referral.findOne({ referred: student._id }).populate('referrer', 'name').lean(),
    student.referredBy ? Promise.resolve(true) : hasPaidMembership(student._id),
  ]);
  const earned = rows.filter((r) => r.status === 'earned');
  const sum = (list, type) => list.filter((r) => r.reward?.type === type).reduce((t, r) => t + (Number(r.reward.value) || 0), 0);
  return {
    enabled: settings.enabled,
    library: { _id: library._id, name: library.name },
    reward: { type: settings.rewardType, value: settings.rewardValue, text: rewardText({ type: settings.rewardType, value: settings.rewardValue }) },
    code,
    shareText: code
      ? `Join me at ${library.name}! Use my referral code ${code} when you register in the Smart Library app.`
      : null,
    referredBy: referredByDoc ? { name: firstName(referredByDoc.referrer?.name), status: referredByDoc.status } : null,
    canAddCode: settings.enabled && !referredByDoc && !paid,
    stats: {
      total: rows.filter((r) => r.status !== 'cancelled').length,
      pending: rows.filter((r) => r.status === 'pending').length,
      earned: earned.length,
      redeemed: rows.filter((r) => r.status === 'redeemed').length,
    },
    available: { count: earned.length, discount: round2(sum(earned, 'discount')), bonusDays: sum(earned, 'days') },
    referrals: rows.map((r) => referralRow(r, { forStudent: true })),
  };
}

/** Librarian list of referrals with the program settings and counts. */
export async function libraryReferrals(library, { status, page = 1, limit = 20 } = {}) {
  const filter = { library: library._id };
  if (status) filter.status = status;
  const [items, total, counts] = await Promise.all([
    Referral.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('referrer', 'name memberNo mobile')
      .populate('referred', 'name memberNo mobile')
      .lean(),
    Referral.countDocuments(filter),
    Referral.aggregate([{ $match: { library: library._id } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  const byStatus = Object.fromEntries(['pending', 'earned', 'redeemed', 'cancelled'].map((s) => [s, counts.find((c) => c._id === s)?.count || 0]));
  return { items: items.map((r) => referralRow(r)), total, counts: byStatus, settings: referralSettings(library) };
}

export async function saveReferralSettings(library, { enabled, rewardType, rewardValue }) {
  const rs = { ...referralSettings(library) };
  if (enabled !== undefined) rs.enabled = Boolean(enabled);
  if (rewardType !== undefined) rs.rewardType = rewardType === 'discount' ? 'discount' : 'days';
  if (rewardValue !== undefined) rs.rewardValue = Number(rewardValue);
  rs.rewardValue = rs.rewardType === 'days' ? Math.round(rs.rewardValue) : round2(rs.rewardValue);
  if (rs.rewardType === 'days' && rs.rewardValue > 365) throw ApiError.badRequest('Bonus days must be 365 or less');
  if (rs.enabled && !(rs.rewardValue > 0)) throw ApiError.badRequest(rs.rewardType === 'days' ? 'Enter how many bonus days a student gets' : 'Enter the discount amount a student gets');
  library.referralSettings = rs;
  library.markModified('referralSettings');
  await library.save();
  return referralSettings(library);
}

/** Librarian withdraws a referral that has not been used yet (e.g. a fake or refunded signup). */
export async function cancelReferral(library, { id, actor, reason }) {
  const updated = await Referral.findOneAndUpdate(
    { _id: id, library: library._id, status: { $in: ['pending', 'earned'] } },
    { $set: { status: 'cancelled', cancelledAt: new Date(), cancelledBy: actor._id, cancelReason: reason || undefined } },
    { returnDocument: 'after' },
  );
  if (!updated) throw ApiError.badRequest('Only referrals that are waiting or not used yet can be cancelled');
  if (updated.reward?.type) {
    await notify({
      library,
      recipients: [updated.referrer],
      type: 'referral',
      title: 'Referral reward withdrawn',
      message: `The library withdrew your ${rewardText(updated.reward)} referral reward${reason ? `: ${reason}` : '.'}`,
      link: '/student/referrals',
      email: false,
    });
  }
  return updated;
}
