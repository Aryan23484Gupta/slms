import { AD_OVERRIDES, AD_PLACEMENTS, AD_SOURCES, AD_AUDIENCES, AD_TARGET_SCOPES, City, Library, LocalAd, State } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, sendPaginated, sendSuccess } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { deleteImage, keepRequestImages, storeRequestImage } from '../services/storage.js';
import { adsForPlacement, clearAdSettingsCache, getAdSettings, GOOGLE_TEST_UNITS, planStatus, recordAdEvent, runningAdsFilter } from '../services/ads.js';

// ---------------------------------------------------------------- students and librarians

/** GET /ads?placement=student_home - what to show on that page for the caller's library. */
export async function getPlacement(req, res) {
  const data = await adsForPlacement(req.library, String(req.query.placement || ''), { role: req.user.role });
  return sendSuccess(res, data);
}

/** GET /ads/all - every placement at once (one request when the app opens). */
export async function getAllPlacements(req, res) {
  const entries = await Promise.all(AD_PLACEMENTS.map(async (p) => [p, await adsForPlacement(req.library, p, { role: req.user.role })]));
  return sendSuccess(res, Object.fromEntries(entries));
}

async function trackable(req) {
  const audience = req.user.role === 'librarian' ? 'librarians' : 'students';
  const placement = req.body?.placement || (audience === 'librarians' ? 'librarian_dashboard' : AD_PLACEMENTS[0]);
  const ad = await LocalAd.findOne({ _id: req.params.id, ...runningAdsFilter(req.library, placement, { audience }) }).select('_id').lean();
  if (ad) return ad;
  // Placement is optional for tracking; fall back to "running for this library and audience on any page".
  const filter = runningAdsFilter(req.library, placement, { audience });
  filter.$and = filter.$and.filter((c) => !c.$or?.some((o) => 'placements' in o));
  const any = await LocalAd.findOne({ _id: req.params.id, ...filter }).select('_id').lean();
  if (!any) throw ApiError.notFound('Ad not found');
  return any;
}

/** POST /ads/:id/view and /ads/:id/tap - counted once per user per day. */
export const trackEvent = (type) => async (req, res) => {
  const ad = await trackable(req);
  const counted = await recordAdEvent(ad, req.user, req.library, type);
  return sendSuccess(res, { counted });
};

// ---------------------------------------------------------------- platform admin: settings

const settingsView = (s) => ({
  source: s.source,
  pages: Object.fromEntries(AD_PLACEMENTS.map((p) => [p, { enabled: s.pages?.[p]?.enabled !== false, source: s.pages?.[p]?.source || 'inherit' }])),
  admob: {
    appId: { android: s.admob?.appId?.android || '', ios: s.admob?.appId?.ios || '' },
    bannerUnit: { android: s.admob?.bannerUnit?.android || '', ios: s.admob?.bannerUnit?.ios || '' },
    nativeUnit: { android: s.admob?.nativeUnit?.android || '', ios: s.admob?.nativeUnit?.ios || '' },
    bannerEnabled: s.admob?.bannerEnabled !== false,
    nativeEnabled: s.admob?.nativeEnabled !== false,
  },
  removeAdsPrice: s.removeAdsPrice,
  contactPhone: s.contactPhone || '',
  placements: AD_PLACEMENTS,
  sources: AD_SOURCES,
  testUnits: GOOGLE_TEST_UNITS,
  updatedAt: s.updatedAt,
});

export async function getSettings(req, res) {
  return sendSuccess(res, settingsView(await getAdSettings({ fresh: true })));
}

const AD_UNIT = /^ca-app-pub-\d{16}[/~]\d{10}$/;

export async function updateSettings(req, res) {
  const s = await getAdSettings({ fresh: true });
  const b = req.body || {};
  if (b.source !== undefined) s.source = b.source;
  if (b.pages && typeof b.pages === 'object') {
    for (const p of AD_PLACEMENTS) {
      const page = b.pages[p];
      if (!page) continue;
      if (page.enabled !== undefined) s.set(`pages.${p}.enabled`, !!page.enabled);
      if (page.source !== undefined) {
        if (!AD_OVERRIDES.includes(page.source)) throw ApiError.unprocessable(`Unknown ad source for ${p}`);
        s.set(`pages.${p}.source`, page.source);
      }
    }
  }
  if (b.admob && typeof b.admob === 'object') {
    for (const key of ['bannerEnabled', 'nativeEnabled']) {
      if (b.admob[key] === undefined) continue;
      if (typeof b.admob[key] !== 'boolean') throw ApiError.unprocessable('Ad switches must be on or off', [{ field: `admob.${key}`, message: 'Must be true or false' }]);
      s.set(`admob.${key}`, b.admob[key]);
    }
    for (const key of ['appId', 'bannerUnit', 'nativeUnit']) {
      for (const os of ['android', 'ios']) {
        const value = b.admob?.[key]?.[os];
        if (value === undefined) continue;
        const v = String(value || '').trim();
        if (v && !AD_UNIT.test(v)) {
          throw ApiError.unprocessable('AdMob IDs look like ca-app-pub-1234567890123456/1234567890 (units) or ~ (app ID)', [{ field: `admob.${key}.${os}`, message: 'Invalid AdMob ID' }]);
        }
        s.set(`admob.${key}.${os}`, v);
      }
    }
  }
  if (b.removeAdsPrice !== undefined) s.removeAdsPrice = Number(b.removeAdsPrice);
  if (b.contactPhone !== undefined) s.contactPhone = String(b.contactPhone || '').replace(/[^\d+]/g, '').slice(0, 20);
  s.updatedBy = req.user._id;
  await s.save();
  clearAdSettingsCache();
  await audit(req, 'ads.settings_updated', { entityType: 'AdSettings', entityId: s._id, details: { source: s.source } });
  return sendSuccess(res, settingsView(s), 'Ad settings saved');
}

// ---------------------------------------------------------------- platform admin: library plans

const libraryAdsView = (library) => ({
  _id: library._id,
  adSource: library.adSource,
  adPlan: library.adPlan,
  adVisibility: { students: library.adVisibility?.students !== false, librarians: library.adVisibility?.librarians !== false, updatedAt: library.adVisibility?.updatedAt },
  planStatus: planStatus(library),
});

/** PATCH /admin/libraries/:id/ads { adSource, tier, paidUntil, note, studentAds, librarianAds } */
export async function updateLibraryAds(req, res) {
  const library = await Library.findById(req.params.id);
  if (!library) throw ApiError.notFound('Library not found');
  const b = req.body || {};
  if (b.adSource !== undefined) library.adSource = b.adSource;
  const visibilityChanged = b.studentAds !== undefined || b.librarianAds !== undefined;
  if (b.studentAds !== undefined) library.set('adVisibility.students', b.studentAds === true);
  if (b.librarianAds !== undefined) library.set('adVisibility.librarians', b.librarianAds === true);
  if (visibilityChanged) {
    library.set('adVisibility.updatedAt', new Date());
    library.set('adVisibility.updatedBy', req.user._id);
  }
  if (b.tier !== undefined) {
    library.set('adPlan.tier', b.tier);
    if (b.tier === 'paid') {
      if (!b.paidUntil && !library.adPlan?.paidUntil) throw ApiError.unprocessable('Set the date the paid plan is valid until', [{ field: 'paidUntil', message: 'Required for a paid plan' }]);
    }
  }
  if (b.paidUntil !== undefined) library.set('adPlan.paidUntil', b.paidUntil ? endOfDay(b.paidUntil) : undefined);
  if (b.note !== undefined) library.set('adPlan.note', b.note || undefined);
  if (b.tier !== undefined || b.paidUntil !== undefined || b.note !== undefined) library.set('adPlan.updatedAt', new Date());
  await library.save();
  await audit(req, 'library.ads_updated', {
    library: library._id,
    entityType: 'Library',
    entityId: library._id,
    details: { adSource: library.adSource, tier: library.adPlan?.tier, paidUntil: library.adPlan?.paidUntil, studentAds: library.adVisibility?.students !== false, librarianAds: library.adVisibility?.librarians !== false },
  });
  return sendSuccess(res, libraryAdsView(library), 'Library ads updated');
}

/** "2027-01-15" -> end of that day in India, so the plan covers the whole last day. */
function endOfDay(value) {
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T23:59:59.999+05:30`);
  return new Date(value);
}

// ---------------------------------------------------------------- platform admin: local ads

const AD_FIELDS = ['sponsor', 'title', 'text', 'link', 'phone', 'cta', 'allLibraries', 'isActive', 'audience'];

const norm = (v) => String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
/** Same sponsor + title + link = the same advertisement. */
export const adDedupeKey = (ad) => `${norm(ad.sponsor)}|${norm(ad.title)}|${norm(ad.link).replace(/\/+$/, '')}`;

const uniqueIds = (list) => [...new Set((Array.isArray(list) ? list : []).map(String))];

/** Validates the location target against the State / City (district) collections. */
async function applyTargeting(ad, b) {
  if (b.targetScope === undefined && b.targetStates === undefined && b.targetDistricts === undefined) return;
  const scope = b.targetScope ?? ad.targetScope ?? 'all_india';
  if (!AD_TARGET_SCOPES.includes(scope)) throw ApiError.unprocessable('Choose All India, states or districts', [{ field: 'targetScope', message: 'Unknown target' }]);
  let stateIds = uniqueIds(b.targetStates ?? ad.targetStates);
  let districtIds = uniqueIds(b.targetDistricts ?? ad.targetDistricts);
  if (scope === 'all_india') {
    stateIds = [];
    districtIds = [];
  } else if (scope === 'states') {
    districtIds = [];
    if (!stateIds.length) throw ApiError.unprocessable('Choose at least one state', [{ field: 'targetStates', message: 'Choose states' }]);
  } else {
    if (!districtIds.length) throw ApiError.unprocessable('Choose at least one district', [{ field: 'targetDistricts', message: 'Choose districts' }]);
  }
  if (stateIds.length) {
    const found = await State.countDocuments({ _id: { $in: stateIds } });
    if (found !== stateIds.length) throw ApiError.unprocessable('One of the chosen states does not exist', [{ field: 'targetStates', message: 'Unknown state' }]);
  }
  if (districtIds.length) {
    const districts = await City.find({ _id: { $in: districtIds } }).select('state').lean();
    if (districts.length !== districtIds.length) throw ApiError.unprocessable('One of the chosen districts does not exist', [{ field: 'targetDistricts', message: 'Unknown district' }]);
    // A district must belong to one of the chosen states (when states were chosen); the states of the
    // districts are stored too, so the form can show "Bihar > Buxar".
    if (stateIds.length && districts.some((d) => !stateIds.includes(String(d.state)))) {
      throw ApiError.unprocessable('Each district must belong to one of the chosen states', [{ field: 'targetDistricts', message: 'District outside the chosen states' }]);
    }
    stateIds = uniqueIds(districts.map((d) => d.state));
  }
  ad.targetScope = scope;
  ad.targetStates = stateIds;
  ad.targetDistricts = districtIds;
}

async function applyAdFields(ad, b) {
  for (const f of AD_FIELDS) if (b[f] !== undefined) ad[f] = typeof b[f] === 'string' ? b[f].trim() || undefined : b[f];
  if (b.audience !== undefined && !AD_AUDIENCES.includes(ad.audience)) throw ApiError.unprocessable('Audience must be students, librarians or both', [{ field: 'audience', message: 'Unknown audience' }]);
  if (b.startDate !== undefined) ad.startDate = startOfDayIst(b.startDate);
  if (b.endDate !== undefined) ad.endDate = endOfDay(b.endDate);
  if (b.libraries !== undefined) ad.libraries = Array.isArray(b.libraries) ? b.libraries : [];
  if (b.placements !== undefined) ad.placements = Array.isArray(b.placements) && b.placements.length ? b.placements : undefined;
  if (ad.endDate && ad.startDate && ad.endDate < ad.startDate) throw ApiError.unprocessable('End date must be on or after the start date', [{ field: 'endDate', message: 'End date is before start date' }]);
  if (!ad.allLibraries && !ad.libraries?.length) throw ApiError.unprocessable('Choose at least one library, or target all libraries', [{ field: 'libraries', message: 'Choose libraries' }]);
  if (!ad.link && !ad.phone && !ad.imageUrl && !ad.text && !ad.title) throw ApiError.unprocessable('Add a title, text, banner, link or phone number');
  await applyTargeting(ad, b);
  ad.dedupeKey = adDedupeKey(ad);
}

/** Refuses a second ACTIVE ad with the same sponsor, title and link (also enforced by a unique index). */
async function assertNotDuplicate(ad) {
  if (!ad.isActive) return;
  const twin = await LocalAd.exists({ _id: { $ne: ad._id }, isActive: true, dedupeKey: ad.dedupeKey });
  if (twin) throw ApiError.conflict('An active ad with the same sponsor, title and link already exists. Edit that ad instead.', { code: 'DUPLICATE_AD' });
}

async function saveAd(ad) {
  await assertNotDuplicate(ad);
  try {
    await ad.save();
  } catch (err) {
    if (err?.code === 11000) throw ApiError.conflict('An active ad with the same sponsor, title and link already exists. Edit that ad instead.', { code: 'DUPLICATE_AD' });
    throw err;
  }
}

function startOfDayIst(value) {
  const s = String(value);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return new Date(`${s}T00:00:00.000+05:30`);
  return new Date(value);
}

const adStatus = (ad, now = new Date()) => {
  if (!ad.isActive) return 'paused';
  if (new Date(ad.startDate) > now) return 'scheduled';
  if (new Date(ad.endDate) < now) return 'ended';
  return 'running';
};
const adView = (ad) => {
  const o = typeof ad.toJSON === 'function' ? ad.toJSON() : ad;
  return { ...o, status: adStatus(o), ctr: o.views ? Math.round((o.taps / o.views) * 1000) / 10 : 0 };
};

export async function listLocalAds(req, res) {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 50, maxLimit: 200 });
  const [items, total] = await Promise.all([
    LocalAd.find().sort({ createdAt: -1 }).skip(skip).limit(limit).populate('libraries', 'name code').populate('targetStates', 'name').populate('targetDistricts', 'name state').lean(),
    LocalAd.countDocuments(),
  ]);
  return sendPaginated(res, items.map(adView), { page, limit, total });
}

export async function createLocalAd(req, res) {
  const ad = new LocalAd({ createdBy: req.user._id, allLibraries: true });
  await applyAdFields(ad, req.body || {});
  await saveAd(ad);
  await audit(req, 'ads.local_created', { entityType: 'LocalAd', entityId: ad._id, details: { sponsor: ad.sponsor } });
  return sendSuccess(res, adView(ad), 'Ad created', 201);
}

export async function updateLocalAd(req, res) {
  const ad = await LocalAd.findById(req.params.id);
  if (!ad) throw ApiError.notFound('Ad not found');
  await applyAdFields(ad, req.body || {});
  await saveAd(ad);
  await audit(req, 'ads.local_updated', { entityType: 'LocalAd', entityId: ad._id, details: { sponsor: ad.sponsor } });
  return sendSuccess(res, adView(ad), 'Ad updated');
}

export async function deleteLocalAd(req, res) {
  const ad = await LocalAd.findByIdAndDelete(req.params.id);
  if (!ad) throw ApiError.notFound('Ad not found');
  if (ad.imageUrl) await deleteImage({ url: ad.imageUrl, path: ad.imagePath });
  await audit(req, 'ads.local_deleted', { entityType: 'LocalAd', entityId: ad._id, details: { sponsor: ad.sponsor, views: ad.views, taps: ad.taps } });
  return sendSuccess(res, { _id: ad._id }, 'Ad deleted');
}

/** PUT /admin/ads/local/:id/image (multipart, field "image") */
export async function uploadLocalAdImage(req, res) {
  if (!req.file) throw ApiError.badRequest('Choose a banner image to upload');
  const ad = await LocalAd.findById(req.params.id);
  if (!ad) throw ApiError.notFound('Ad not found');
  const previous = { url: ad.imageUrl, path: ad.imagePath };
  const stored = await storeRequestImage(req, 'adBanner');
  ad.imageUrl = stored.url;
  ad.imagePath = stored.path;
  await ad.save();
  keepRequestImages(req);
  if (previous.url) await deleteImage(previous);
  return sendSuccess(res, adView(ad), 'Banner uploaded');
}

export async function removeLocalAdImage(req, res) {
  const ad = await LocalAd.findById(req.params.id);
  if (!ad) throw ApiError.notFound('Ad not found');
  const previous = { url: ad.imageUrl, path: ad.imagePath };
  ad.imageUrl = undefined;
  ad.imagePath = undefined;
  await ad.save();
  if (previous.url) await deleteImage(previous);
  return sendSuccess(res, adView(ad), 'Banner removed');
}
