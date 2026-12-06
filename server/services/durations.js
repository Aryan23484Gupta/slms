import { MembershipPlan, Shift } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { purchasablePlanFilter } from './libraries.js';
import { SHIFT_SORT, shiftTimeText } from './shifts.js';

/**
 * Membership durations of Shift Management. A library with shifts sells "shift x N months": every
 * duration option is stored as a MembershipPlan of kind 'duration' (durationDays = 30 x months,
 * price 0) so memberships, payments, renewals and reports keep referencing a plan as before. The
 * price always comes from the chosen shifts: shift price per month x months, less the option's
 * discount. Libraries without shifts keep their classic custom plans.
 */
export const DEFAULT_DURATIONS = [
  { months: 1, discountPercent: 0 },
  { months: 3, discountPercent: 0 },
  { months: 6, discountPercent: 0 },
  { months: 12, discountPercent: 0 },
];
export const MAX_MONTHS = 36;

export const durationName = (months) => `${months} month${months === 1 ? '' : 's'}`;

export const durationView = (p) => ({ _id: p._id, months: p.months, discountPercent: p.discountPercent || 0, name: p.name, durationDays: p.durationDays, status: p.status });

/** Duration options of a library (creates the defaults the first time). */
export async function ensureDurationPlans(libraryId, actor) {
  let plans = await MembershipPlan.find({ library: libraryId, kind: 'duration' }).sort({ months: 1 }).lean();
  if (!plans.length) {
    await saveDurations(libraryId, DEFAULT_DURATIONS, actor);
    plans = await MembershipPlan.find({ library: libraryId, kind: 'duration' }).sort({ months: 1 }).lean();
  }
  return plans;
}

/**
 * Replaces the offered durations. Options that are no longer offered are deactivated, never deleted,
 * because existing memberships reference them.
 */
export async function saveDurations(libraryId, list, actor) {
  const seen = new Set();
  const clean = [];
  for (const d of list || []) {
    const months = Number(d.months);
    if (!Number.isInteger(months) || months < 1 || months > MAX_MONTHS) throw ApiError.unprocessable(`Durations must be 1-${MAX_MONTHS} months`, [{ field: 'durations', message: `Durations must be 1-${MAX_MONTHS} months` }]);
    if (seen.has(months)) continue;
    seen.add(months);
    const discountPercent = Math.min(90, Math.max(0, Number(d.discountPercent) || 0));
    clean.push({ months, discountPercent });
  }
  if (!clean.length) throw ApiError.unprocessable('Offer at least one membership duration', [{ field: 'durations', message: 'Offer at least one membership duration' }]);
  for (const d of clean) {
    await MembershipPlan.updateOne(
      { library: libraryId, kind: 'duration', months: d.months },
      {
        $set: { name: durationName(d.months), durationDays: d.months * 30, discountPercent: d.discountPercent, status: 'active', price: 0, seatType: 'flexible', 'accessRules.fullDay': true },
        $setOnInsert: { library: libraryId, kind: 'duration', months: d.months, createdBy: actor?._id },
      },
      { upsert: true },
    );
  }
  await MembershipPlan.updateMany({ library: libraryId, kind: 'duration', months: { $nin: clean.map((d) => d.months) } }, { $set: { status: 'inactive' } });
  return MembershipPlan.find({ library: libraryId, kind: 'duration' }).sort({ months: 1 }).lean();
}

/** Does the library sell shifts (at least one active shift)? */
export const shiftMode = async (libraryId) => Boolean(await Shift.exists({ library: libraryId, status: 'active' }));

/**
 * Plans a student can buy: the duration options when the library sells shifts, otherwise its
 * classic custom plans.
 */
export async function purchasablePlans(libraryId, { select } = {}) {
  if (await shiftMode(libraryId)) {
    await ensureDurationPlans(libraryId);
    return MembershipPlan.find({ ...purchasablePlanFilter(libraryId), kind: 'duration' }).sort({ months: 1 }).select(select).lean();
  }
  return MembershipPlan.find({ ...purchasablePlanFilter(libraryId), kind: { $ne: 'duration' } }).sort({ durationDays: 1, price: 1 }).select(select).lean();
}

/**
 * What the public library page lists as "plans". With shifts, each active shift is shown as an
 * offer (monthly price and timing) so the existing plan cards on the website and app keep working.
 */
export async function publicOffers(libraryId) {
  if (!(await shiftMode(libraryId))) return { mode: 'plans', plans: await purchasablePlans(libraryId, { select: 'name durationDays price description seatType accessRules benefits' }) };
  const [shifts, durations] = await Promise.all([Shift.find({ library: libraryId, status: 'active' }).sort(SHIFT_SORT).lean(), purchasablePlans(libraryId)]);
  const months = durations.map((d) => d.months);
  const durationText = months.length ? `Choose ${months.map((m) => durationName(m)).join(', ')}.` : '';
  const discounts = durations.filter((d) => d.discountPercent > 0).map((d) => `${d.discountPercent}% off for ${durationName(d.months)}`);
  return {
    mode: 'shifts',
    durations: durations.map(durationView),
    plans: shifts.map((s) => ({
      _id: s._id,
      name: `${s.name} shift`,
      durationDays: 30,
      price: s.price,
      description: [shiftTimeText(s), durationText, discounts.join(', ')].filter(Boolean).join('. '),
      seatType: 'flexible',
      accessRules: { fullDay: false, startTime: s.startTime, endTime: s.endTime },
      benefits: [],
      isShift: true,
    })),
  };
}
