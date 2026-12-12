import { Announcement, Library, MembershipPlan, Seat, SEAT_SORT, User } from '../models/index.js';
import { publicOffers } from '../services/durations.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex, getPagination, getSort, isObjectId, searchRegex, sendPaginated, sendSuccess } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { notify } from '../services/notifications.js';
import {
  PUBLIC_CARD_FIELDS,
  isLibraryOpen,
  purchasablePlanFilter,
  registerLibraryWithOwner,
  resolveLocation,
  toPublicLibrary,
} from '../services/libraries.js';
import { deleteUpload, fileUrl } from '../middleware/upload.js';
import { deleteImage, keepRequestImages, storeRequestImage } from '../services/storage.js';

const SETTINGS_KEYS = [
  'defaultSeatType',
  'autoAllocateSeat',
  'requireSeatForEntry',
  'requireActiveMembership',
  'restrictToOpeningHours',
  'allowStudentSignup',
  'gracePeriodDays',
  'maxSessionHours',
  'expiryReminderDays',
  'membershipPolicy',
  'entryRules',
  'notifyEmail',
  'notifySms',
  'planChangePolicy',
  'allowMultipleShifts',
  'enforceShiftTimings',
  'shiftEntryGraceMinutes',
];

const PAYMENT_KEYS = ['acceptCash', 'acceptUpi', 'acceptOnline', 'upiId', 'upiPayeeName', 'requireUpiScreenshot', 'upiInstructions'];

const canSeeUnlisted = (user, library) => user && (user.role === 'admin' || String(user.library) === String(library._id));

function toCard(lib) {
  const pub = toPublicLibrary(lib);
  return {
    _id: pub._id,
    libraryId: pub.libraryId,
    code: pub.code,
    name: pub.name,
    description: pub.description?.slice(0, 220),
    address: pub.address,
    pincode: pub.pincode,
    state: pub.state,
    city: pub.city,
    contactNumber: pub.contactNumber,
    logo: pub.logo,
    image: pub.images?.[0],
    facilities: pub.facilities,
    is24x7: pub.is24x7,
    schedule: pub.schedule,
    timezone: pub.timezone,
    seatSummary: pub.seatSummary,
    planSummary: pub.planSummary,
    allowStudentSignup: pub.settings.allowStudentSignup,
    isOpenNow: isLibraryOpen(lib),
  };
}

/** Public, server-side filtered and paginated library search (approved + active only). */
export async function listLibraries(req, res) {
  const q = req.query;
  const { page, limit, skip } = getPagination(q, { defaultLimit: 12, maxLimit: 48 });
  const filter = { status: 'approved', isActive: true };
  const stateId = q.stateId || q.state;
  const cityId = q.cityId || q.city;
  if (stateId) filter.state = stateId;
  if (cityId) filter.city = cityId;
  if (q.pincode) filter.pincode = { $regex: `^${escapeRegex(String(q.pincode).replace(/\D/g, '').slice(0, 6))}` };
  if (q.search && String(q.search).trim()) {
    const term = String(q.search).trim();
    filter.$or = [{ name: searchRegex(term) }, { code: term.toUpperCase() }, { libraryId: term.toUpperCase() }];
  }
  if (q.minSeats) filter['seatSummary.available'] = { $gte: Number(q.minSeats) };
  if (q.facilities) {
    const list = String(q.facilities).split(',').map((s) => s.trim()).filter(Boolean).slice(0, 10);
    if (list.length) filter.facilities = { $all: list };
  }
  if (q.planDuration) filter['planSummary.durations'] = Number(q.planDuration);
  if (q.maxPrice) filter['planSummary.minPrice'] = { $lte: Number(q.maxPrice) };

  const sort = getSort(q, { name: 'name', seats: 'seatSummary.available', price: 'planSummary.minPrice', newest: 'createdAt' }, { 'seatSummary.available': -1, name: 1 });
  const [items, total] = await Promise.all([
    Library.find(filter).select(PUBLIC_CARD_FIELDS).populate('state', 'name code').populate('city', 'name').sort(sort).skip(skip).limit(limit).lean(),
    Library.countDocuments(filter),
  ]);
  return sendPaginated(res, items.map(toCard), { page, limit, total });
}

async function findVisibleLibrary(req) {
  const { id } = req.params;
  const filter = isObjectId(id) ? { _id: id } : { $or: [{ code: String(id).toUpperCase() }, { libraryId: String(id).toUpperCase() }] };
  const library = await Library.findOne(filter).populate('state', 'name code').populate('city', 'name').populate('country', 'name code').lean();
  if (!library) throw ApiError.notFound('Library not found');
  const listed = library.status === 'approved' && library.isActive;
  if (!listed && !canSeeUnlisted(req.user, library)) throw ApiError.notFound('Library not found');
  return library;
}

export async function getLibrary(req, res) {
  const library = await findVisibleLibrary(req);
  const offers = await publicOffers(library._id);
  return sendSuccess(res, {
    ...toPublicLibrary(library, { includeStatus: canSeeUnlisted(req.user, library) }),
    plans: offers.plans,
    offerMode: offers.mode,
    durations: offers.durations,
    isOpenNow: isLibraryOpen(library),
  });
}

/** Public seat availability (numbers and status only - never who is sitting where). */
export async function getLibrarySeats(req, res) {
  const library = await findVisibleLibrary(req);
  const seats = await Seat.find({ library: library._id }).select('number floor room status').sort(SEAT_SORT).lean();
  return sendSuccess(res, { summary: library.seatSummary, seats });
}

export async function getMyLibrary(req, res) {
  const library = await Library.findById(req.libraryId).populate('state', 'name code').populate('city', 'name').populate('country', 'name code').lean();
  return sendSuccess(res, { ...library, isOwner: !library.owner || String(library.owner) === String(req.user._id) });
}

export async function updateLibrary(req, res) {
  if (String(req.params.id) !== String(req.libraryId)) throw ApiError.forbidden('You can only update your own library');
  const library = req.library;
  const b = req.body;
  const changed = [];
  const scheduleBefore = JSON.stringify({ s: library.schedule, x: library.is24x7 });

  for (const key of ['name', 'description', 'address', 'pincode', 'contactNumber', 'email', 'is24x7']) {
    if (b[key] !== undefined && b[key] !== library[key]) {
      library[key] = b[key];
      changed.push(key);
    }
  }
  if (b.stateId || b.cityId) {
    const { state, city } = await resolveLocation(b.stateId || library.state, b.cityId || library.city);
    library.state = state._id;
    library.city = city._id;
    library.country = state.country;
    changed.push('location');
  }
  if (Array.isArray(b.facilities)) {
    library.facilities = [...new Set(b.facilities.map((f) => f.trim()).filter(Boolean))];
    changed.push('facilities');
  }
  if (Array.isArray(b.rules)) {
    library.rules = b.rules.map((r) => r.trim()).filter(Boolean);
    changed.push('rules');
  }
  if (Array.isArray(b.schedule)) {
    library.schedule = [0, 1, 2, 3, 4, 5, 6].map((day) => {
      const entry = b.schedule.find((d) => Number(d.day) === day) || {};
      return { day, isOpen: entry.isOpen !== false, open: entry.open || '06:00', close: entry.close || '22:00' };
    });
    changed.push('schedule');
  }
  if (b.settings && typeof b.settings === 'object') {
    for (const key of SETTINGS_KEYS) {
      if (b.settings[key] !== undefined) library.settings[key] = b.settings[key];
    }
    changed.push('settings');
  }
  if (b.paymentSettings && typeof b.paymentSettings === 'object') {
    library.paymentSettings ??= {};
    for (const key of PAYMENT_KEYS) {
      if (b.paymentSettings[key] !== undefined) library.paymentSettings[key] = b.paymentSettings[key] === '' ? undefined : b.paymentSettings[key];
    }
    const ps = library.paymentSettings;
    if (ps.acceptUpi !== false && !ps.upiId && b.paymentSettings.acceptUpi === true) {
      throw ApiError.unprocessable('Enter the library UPI ID to accept UPI payments', [{ field: 'paymentSettings.upiId', message: 'Enter the library UPI ID' }]);
    }
    if (ps.acceptCash === false && ps.acceptUpi === false && ps.acceptOnline === false) {
      throw ApiError.unprocessable('Keep at least one payment method enabled', [{ field: 'paymentSettings', message: 'Keep at least one payment method enabled' }]);
    }
    changed.push('paymentSettings');
  }

  let resubmitted = false;
  if (library.status === 'rejected' && changed.length) {
    library.status = 'pending';
    library.statusReason = undefined;
    library.statusUpdatedAt = new Date();
    resubmitted = true;
  }
  await library.save();

  const scheduleChanged = scheduleBefore !== JSON.stringify({ s: library.schedule, x: library.is24x7 });
  if (scheduleChanged && b.notifyStudents) {
    const students = await User.find({ library: library._id, role: 'student', isActive: true }).select('_id').lean();
    const message = 'The library timings have been updated. Please check the library details page for the new weekly schedule.';
    const announcement = await Announcement.create({ library: library._id, title: 'Library timings updated', message, type: 'schedule_change', recipientsCount: students.length, createdBy: req.user._id });
    await notify({ library, recipients: students, type: 'schedule_change', title: 'Library timings updated', message, link: '/student/announcements', announcement });
  }
  await audit(req, 'library.update', { entityType: 'Library', entityId: library._id, details: { changed, resubmitted } });

  const populated = await Library.findById(library._id).populate('state', 'name code').populate('city', 'name').populate('country', 'name code').lean();
  return sendSuccess(res, populated, resubmitted ? 'Library updated and resubmitted for approval' : 'Library settings saved');
}

/** PUT /libraries/mine/logo - owner only (requireLibraryOwner). */
export async function uploadLogo(req, res) {
  if (!req.file) throw ApiError.badRequest('Choose a logo image to upload');
  const library = req.library;
  const previous = { url: library.logo, path: library.logoPath };
  const stored = await storeRequestImage(req, 'libraryLogo');
  library.logo = stored.url;
  library.logoPath = stored.path;
  await library.save(); // if this fails the new image is deleted and the old logo stays
  keepRequestImages(req);
  await deleteImage(previous);
  await audit(req, 'library.logo_updated', { entityType: 'Library', entityId: library._id });
  return sendSuccess(res, { logo: library.logo }, 'Logo updated');
}

/** DELETE /libraries/mine/logo - owner only. */
export async function removeLogo(req, res) {
  const library = req.library;
  if (!library.logo) return sendSuccess(res, { logo: null }, 'No logo to remove');
  const previous = { url: library.logo, path: library.logoPath };
  library.logo = undefined;
  library.logoPath = undefined;
  await library.save();
  await deleteImage(previous);
  await audit(req, 'library.logo_removed', { entityType: 'Library', entityId: library._id });
  return sendSuccess(res, { logo: null }, 'Logo removed');
}

export async function addImages(req, res) {
  if (!req.files?.length) throw ApiError.badRequest('Choose at least one image');
  const library = req.library;
  if (library.images.length + req.files.length > 8) throw ApiError.badRequest('A library can have at most 8 images');
  library.images.push(...req.files.map((f) => fileUrl('libraries', f)));
  await library.save();
  return sendSuccess(res, { images: library.images }, 'Images added');
}

export async function removeImage(req, res) {
  const library = req.library;
  const { url } = req.body;
  if (!library.images.includes(url)) throw ApiError.notFound('Image not found');
  library.images = library.images.filter((i) => i !== url);
  await library.save();
  deleteUpload(url);
  return sendSuccess(res, { images: library.images }, 'Image removed');
}

/** Admin onboarding: creates an approved library together with its librarian account. */
export async function createLibrary(req, res) {
  const logo = await storeRequestImage(req, 'libraryLogo');
  const { user, library } = await registerLibraryWithOwner(req.body, {
    logoUrl: logo?.url,
    logoPath: logo?.path,
    status: 'approved',
    actor: req.user,
  });
  keepRequestImages(req);
  await audit(req, 'library.create', { library: library._id, entityType: 'Library', entityId: library._id, details: { owner: user._id } });
  return sendSuccess(res, { library, librarian: user }, 'Library created and approved', 201);
}
