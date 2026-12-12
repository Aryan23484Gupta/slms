import mongoose from 'mongoose';
import { City, Library, MembershipPlan, Seat, Shift, State, User } from '../models/index.js';
import { randomCode } from '../utils/security.js';
import { toObjectId } from '../utils/http.js';
import { ApiError } from '../utils/ApiError.js';
import { config } from '../config/env.js';
import { isRazorpayEnabled } from './razorpay.js';
import { timeToMinutes, zonedParts } from '../utils/dates.js';

/** Validates that the city/district belongs to the state. Returns both documents. */
export async function resolveLocation(stateId, cityId) {
  const [state, city] = await Promise.all([State.findById(stateId), City.findById(cityId)]);
  if (!state || !city || String(city.state) !== String(state._id)) {
    throw ApiError.unprocessable('Select a valid state and city/district', [
      { field: 'cityId', message: 'Select a valid city/district for the chosen state' },
    ]);
  }
  return { state, city };
}

/** Creates a library and its librarian account together (used by signup and admin onboarding). */
export async function registerLibraryWithOwner(input, { logoUrl, logoPath, status = 'pending', actor } = {}) {
  const { state, city } = await resolveLocation(input.stateId, input.cityId);
  const [emailTaken, mobileTaken] = await Promise.all([
    User.exists({ role: 'librarian', email: input.email }),
    User.exists({ role: 'librarian', mobile: input.mobile }),
  ]);
  if (emailTaken) throw ApiError.conflict('An account with this email address already exists', { code: 'DUPLICATE' });
  if (mobileTaken) throw ApiError.conflict('An account with this mobile number already exists', { code: 'DUPLICATE' });

  const ids = await generateLibraryIdentifiers();
  const ownerId = new mongoose.Types.ObjectId();
  const now = new Date();
  const library = await Library.create({
    ...ids,
    name: input.libraryName,
    description: input.libraryDescription || '',
    address: input.libraryAddress,
    country: state.country,
    state: state._id,
    city: city._id,
    pincode: input.pincode,
    contactNumber: input.libraryContact,
    email: input.email,
    logo: logoUrl,
    logoPath,
    owner: ownerId,
    status,
    statusUpdatedAt: now,
    statusUpdatedBy: actor?._id,
    approvedAt: status === 'approved' ? now : undefined,
  });
  try {
    const user = await User.create({
      _id: ownerId,
      role: 'librarian',
      name: input.name,
      email: input.email,
      mobile: input.mobile,
      password: input.password,
      library: library._id,
      createdBy: actor?._id,
    });
    return { user, library };
  } catch (err) {
    await Library.deleteOne({ _id: library._id });
    throw err;
  }
}

/** Shape returned to the public and to students (no internal status details). */
export function toPublicLibrary(lib, { includeStatus = false } = {}) {
  if (!lib) return null;
  const s = lib.settings || {};
  const out = {
    _id: lib._id,
    libraryId: lib.libraryId,
    code: lib.code,
    name: lib.name,
    description: lib.description,
    address: lib.address,
    pincode: lib.pincode,
    country: lib.country,
    state: lib.state,
    city: lib.city,
    contactNumber: lib.contactNumber,
    email: lib.email,
    logo: lib.logo,
    images: lib.images || [],
    facilities: lib.facilities || [],
    rules: lib.rules || [],
    is24x7: lib.is24x7,
    schedule: lib.schedule,
    timezone: lib.timezone,
    seatSummary: lib.seatSummary,
    planSummary: lib.planSummary,
    // Refer & earn offer, so the signup form can ask for a friend's code.
    referral: lib.referralSettings?.enabled ? { enabled: true, rewardType: lib.referralSettings.rewardType || 'days', rewardValue: lib.referralSettings.rewardValue ?? 0 } : { enabled: false },
    settings: {
      allowStudentSignup: s.allowStudentSignup !== false,
      defaultSeatType: s.defaultSeatType,
      membershipPolicy: s.membershipPolicy,
      entryRules: s.entryRules,
      requireActiveMembership: s.requireActiveMembership !== false,
    },
    // Which payment methods the library accepts (the UPI ID itself is shown only to its students).
    payments: {
      cash: lib.paymentSettings?.acceptCash !== false,
      upi: lib.paymentSettings?.acceptUpi !== false && Boolean(lib.paymentSettings?.upiId),
      online: lib.paymentSettings?.acceptOnline !== false && isRazorpayEnabled(),
    },
  };
  if (includeStatus) Object.assign(out, { status: lib.status, statusReason: lib.statusReason, isActive: lib.isActive });
  return out;
}

export async function generateLibraryIdentifiers() {
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const libraryId = `LIB-${randomCode(8)}`;
    const code = randomCode(6);
    const taken = await Library.exists({ $or: [{ libraryId }, { code }] });
    if (!taken) return { libraryId, code };
  }
  throw new Error('Could not generate unique library identifiers');
}

export async function refreshSeatSummary(libraryId) {
  const rows = await Seat.aggregate([
    { $match: { library: toObjectId(libraryId) } },
    { $group: { _id: '$status', count: { $sum: 1 } } },
  ]);
  const summary = { total: 0, available: 0, occupied: 0, reserved: 0, maintenance: 0 };
  for (const row of rows) {
    summary[row._id] = row.count;
    summary.total += row.count;
  }
  await Library.updateOne({ _id: libraryId }, { $set: { seatSummary: summary } });
  return summary;
}

export function purchasablePlanFilter(libraryId, at = new Date()) {
  return {
    library: libraryId,
    status: 'active',
    $and: [
      { $or: [{ validFrom: null }, { validFrom: { $lte: at } }] },
      { $or: [{ validUntil: null }, { validUntil: { $gte: at } }] },
    ],
  };
}

export async function refreshPlanSummary(libraryId) {
  // With shifts the "from" price is the cheapest shift per month; durations are the month options.
  const shifts = await Shift.find({ library: libraryId, status: 'active' }).select('price').lean();
  const plans = await MembershipPlan.find({ ...purchasablePlanFilter(libraryId), kind: shifts.length ? 'duration' : { $ne: 'duration' } })
    .select('price durationDays')
    .lean();
  const prices = shifts.length ? shifts.map((s) => s.price) : plans.map((p) => p.price);
  const planSummary = {
    count: plans.length,
    minPrice: prices.length ? Math.min(...prices) : null,
    maxPrice: prices.length ? Math.max(...prices) : null,
    durations: [...new Set(plans.map((p) => p.durationDays))].sort((a, b) => a - b),
  };
  await Library.updateOne({ _id: libraryId }, { $set: { planSummary } });
  return planSummary;
}

/** Whether the library is open at `at`, honouring the weekly schedule and overnight hours. */
export function isLibraryOpen(library, at = new Date()) {
  if (library.is24x7) return true;
  const p = zonedParts(at, library.timezone || config.timezone);
  const minutes = p.hour * 60 + p.minute;
  const byDay = (day) => (library.schedule || []).find((d) => d.day === day);
  const within = (entry, fromPreviousDay) => {
    if (!entry?.isOpen) return false;
    const open = timeToMinutes(entry.open);
    const close = timeToMinutes(entry.close);
    if (open === close) return !fromPreviousDay; // open all day
    if (close > open) return !fromPreviousDay && minutes >= open && minutes < close;
    return fromPreviousDay ? minutes < close : minutes >= open; // overnight window
  };
  return within(byDay(p.weekday), false) || within(byDay((p.weekday + 6) % 7), true);
}

export const PUBLIC_CARD_FIELDS =
  'libraryId code name description address state city pincode contactNumber email logo images facilities is24x7 schedule timezone seatSummary planSummary settings.allowStudentSignup createdAt';
