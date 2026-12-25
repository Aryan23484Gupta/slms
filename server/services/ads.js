/**
 * Ads: which ad (if any) a signed-in user should see on a given page.
 *
 * Source of ads, most specific first:
 *   page switched off by the admin            -> no ads on that page
 *   library override (Library.adSource)       -> e.g. "local" for one library
 *   page override (AdSettings.pages[p].source)
 *   global source (AdSettings.source)         -> off | local | google | both
 * Who sees ads, checked on the server for every request (the apps never decide this themselves):
 *   1. Admin switch OFF for the audience (Library.adVisibility.students / .librarians) -> no ads.
 *   2. Admin switch ON -> ads allowed, subject to the subscription rule:
 *   3. an active paid plan (adPlan.tier = 'paid', paidUntil in the future) hides LIBRARIAN ads only.
 *      When paidUntil passes, librarian ads come back by themselves (checked on read).
 *   4. Students keep seeing ads unless the admin switched student ads off.
 *   5. Sponsor ads also have to match the audience (students / librarians / both) and the location
 *      of the viewer's library (all India, chosen states, or chosen districts).
 *
 * Placement rule: a running local (sponsor) ad takes the main spot and Google gets the bottom banner.
 * With no local ad, Google fills the main spot (native ad, else a banner) and keeps the bottom banner.
 * The app lays this out (mobile/src/lib/adLayout.js); `google.slot` is only read by older app versions.
 */
import { AdEvent, AdSettings, AD_PLACEMENTS, LocalAd } from '../models/index.js';
import { dateKey } from '../utils/dates.js';

// Google's public TEST ad units. Used whenever the admin has not saved real unit IDs.
export const GOOGLE_TEST_UNITS = Object.freeze({
  banner: { android: 'ca-app-pub-3940256099942544/6300978111', ios: 'ca-app-pub-3940256099942544/2934735716' },
  native: { android: 'ca-app-pub-3940256099942544/2247696110', ios: 'ca-app-pub-3940256099942544/3986624511' },
});

const TEST_PUBLISHER = 'ca-app-pub-3940256099942544/';

const CACHE_MS = 30_000;
let cached = null;

/** The single settings document (created on first use). Cached briefly: it is read on every ad request. */
export async function getAdSettings({ fresh = false } = {}) {
  if (!fresh && cached && cached.at > Date.now() - CACHE_MS) return cached.doc;
  let doc = await AdSettings.findOne({ key: 'global' });
  if (!doc) {
    try {
      doc = await AdSettings.create({ key: 'global' });
    } catch {
      doc = await AdSettings.findOne({ key: 'global' }); // created concurrently
    }
  }
  cached = { at: Date.now(), doc };
  return doc;
}
export const clearAdSettingsCache = () => {
  cached = null;
};

/** { tier, paidUntil, active, expired, daysLeft } for a library's ad plan. */
export function planStatus(library, now = new Date()) {
  const plan = library?.adPlan || {};
  const paidUntil = plan.paidUntil ? new Date(plan.paidUntil) : null;
  const paid = plan.tier === 'paid';
  const active = paid && !!paidUntil && paidUntil > now;
  return {
    tier: paid ? 'paid' : 'free',
    paidUntil,
    active,
    expired: paid && !active,
    daysLeft: active ? Math.ceil((paidUntil - now) / 86_400_000) : 0,
  };
}

/** off | local | google | both for this library and page. */
export function effectiveSource(settings, library, placement) {
  const page = settings?.pages?.[placement] || {};
  if (page.enabled === false) return 'off';
  if (library?.adSource && library.adSource !== 'inherit') return library.adSource;
  if (page.source && page.source !== 'inherit') return page.source;
  return settings?.source || 'off';
}

const includesLocal = (s) => s === 'local' || s === 'both';
const includesGoogle = (s) => s === 'google' || s === 'both';

const audienceOf = (role) => (role === 'librarian' ? 'librarians' : 'students');

/**
 * Running sponsor ads for a library, page and audience: active, inside their dates, aimed at this
 * library (all libraries or chosen ones), at this audience, and at this library's state / district.
 */
export function runningAdsFilter(library, placement, { audience = 'students', now = new Date() } = {}) {
  const libraryId = library?._id || library;
  const stateId = library?.state?._id || library?.state;
  const districtId = library?.city?._id || library?.city;
  const location = [{ targetScope: { $exists: false } }, { targetScope: 'all_india' }];
  if (stateId) location.push({ targetScope: 'states', targetStates: stateId });
  if (districtId) location.push({ targetScope: 'districts', targetDistricts: districtId });
  return {
    isActive: true,
    startDate: { $lte: now },
    endDate: { $gte: now },
    $and: [
      { $or: [{ allLibraries: true }, { libraries: libraryId }] },
      { $or: [{ placements: { $exists: false } }, { placements: { $size: 0 } }, { placements: placement }] },
      { $or: [{ audience: { $exists: false } }, { audience: { $in: [audience, 'both'] } }] },
      { $or: location },
    ],
  };
}

/** Whether this audience of the library may see ads at all, and why not. */
export function audienceAllowed(library, role, now = new Date()) {
  const audience = audienceOf(role);
  if (library?.adVisibility?.[audience] === false) return { allowed: false, reason: 'admin_off' };
  if (audience === 'librarians' && planStatus(library, now).active) return { allowed: false, reason: 'subscription' };
  return { allowed: true, reason: null };
}

export const publicLocalAd = (ad) =>
  ad && {
    _id: ad._id,
    sponsor: ad.sponsor,
    title: ad.title,
    text: ad.text,
    imageUrl: ad.imageUrl,
    link: ad.link,
    phone: ad.phone,
    cta: ad.cta,
  };

/** Unit IDs for the Google ad types that are switched on (null = off), or null when both are off. */
function googleUnits(settings) {
  const admob = settings?.admob;
  // Any Google test ID means "test ads": use the test unit of the right type, because e.g. the interstitial
  // test ID saved as the native unit never loads.
  const real = (id) => (id && !id.startsWith(TEST_PUBLISHER) ? id : null);
  const pick = (saved, test) => ({ android: real(saved?.android) || test.android, ios: real(saved?.ios) || test.ios });
  const banner = admob?.bannerEnabled === false ? null : pick(admob?.bannerUnit, GOOGLE_TEST_UNITS.banner);
  const native = admob?.nativeEnabled === false ? null : pick(admob?.nativeUnit, GOOGLE_TEST_UNITS.native);
  if (!banner && !native) return null;
  return { banner, native, testMode: !real(admob?.bannerUnit?.android) && !real(admob?.nativeUnit?.android) };
}

/** What to show on `placement` for this user's library. */
export async function adsForPlacement(library, placement, { role } = {}) {
  const settings = await getAdSettings();
  const plan = planStatus(library);
  const base = {
    placement,
    show: false,
    source: 'off',
    local: null,
    google: null,
    reason: null,
    plan: { tier: plan.tier, paidUntil: plan.paidUntil, active: plan.active, expired: plan.expired, daysLeft: plan.daysLeft },
    removeAds: role === 'librarian' ? { price: settings.removeAdsPrice, contactPhone: settings.contactPhone || null } : undefined,
  };
  if (!AD_PLACEMENTS.includes(placement)) return base;
  if (placement === 'librarian_dashboard' && role !== 'librarian') return base;
  if (placement !== 'librarian_dashboard' && role !== 'student') return base;
  const gate = audienceAllowed(library, role);
  if (!gate.allowed) return { ...base, reason: gate.reason };

  const source = effectiveSource(settings, library, placement);
  if (source === 'off') return { ...base, source, reason: 'source_off' };

  let local = null;
  if (includesLocal(source)) {
    const ads = await LocalAd.find(runningAdsFilter(library, placement, { audience: audienceOf(role) })).select('sponsor title text imageUrl link phone cta').limit(20).lean();
    if (ads.length) local = ads[Math.floor(Math.random() * ads.length)];
  }
  const units = includesGoogle(source) ? googleUnits(settings) : null;
  const google = units ? { slot: local || !units.native ? 'banner' : 'native', units } : null;
  return { ...base, show: !!(local || google), source, local: publicLocalAd(local), google };
}

/** Counts one view or tap per user, ad and day. Returns true when it was counted. */
export async function recordAdEvent(ad, user, library, type) {
  const day = dateKey(new Date(), library?.timezone || 'Asia/Kolkata');
  try {
    await AdEvent.create({ ad: ad._id, user: user._id, library: library?._id, day, type });
  } catch (err) {
    if (err?.code === 11000) return false;
    throw err;
  }
  await LocalAd.updateOne({ _id: ad._id }, { $inc: { [type === 'tap' ? 'taps' : 'views']: 1 } });
  return true;
}
