/**
 * Ads: which ad (if any) a signed-in user should see on a given page.
 *
 * Source of ads, most specific first:
 *   page switched off by the admin            -> no ads on that page
 *   library override (Library.adSource)       -> e.g. "local" for one library
 *   page override (AdSettings.pages[p].source)
 *   global source (AdSettings.source)         -> off | local | google | both
 * A library on an active paid plan (adPlan.tier = 'paid' and paidUntil in the future) sees no ads.
 *
 * Placement rule: a running local (sponsor) ad takes the main spot as a native card and Google moves
 * to the bottom banner. With no local ad, Google takes the main spot as a native ad.
 */
import { AdEvent, AdSettings, AD_PLACEMENTS, LocalAd } from '../models/index.js';
import { dateKey } from '../utils/dates.js';

// Google's public TEST ad units. Used whenever the admin has not saved real unit IDs.
export const GOOGLE_TEST_UNITS = Object.freeze({
  banner: { android: 'ca-app-pub-3940256099942544/6300978111', ios: 'ca-app-pub-3940256099942544/2934735716' },
  native: { android: 'ca-app-pub-3940256099942544/2247696110', ios: 'ca-app-pub-3940256099942544/3986624511' },
});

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

/** Running sponsor ads for a library and page (active, inside their dates, targeted at this library). */
export function runningAdsFilter(libraryId, placement, now = new Date()) {
  const filter = {
    isActive: true,
    startDate: { $lte: now },
    endDate: { $gte: now },
    $and: [
      { $or: [{ allLibraries: true }, { libraries: libraryId }] },
      { $or: [{ placements: { $exists: false } }, { placements: { $size: 0 } }, { placements: placement }] },
    ],
  };
  return filter;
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

function googleUnits(settings) {
  const pick = (saved, test) => ({ android: saved?.android || test.android, ios: saved?.ios || test.ios });
  const banner = pick(settings?.admob?.bannerUnit, GOOGLE_TEST_UNITS.banner);
  const native = pick(settings?.admob?.nativeUnit, GOOGLE_TEST_UNITS.native);
  const testMode = !settings?.admob?.bannerUnit?.android && !settings?.admob?.nativeUnit?.android;
  return { banner, native, testMode };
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
    plan: { tier: plan.tier, paidUntil: plan.paidUntil, active: plan.active, expired: plan.expired, daysLeft: plan.daysLeft },
    removeAds: role === 'librarian' ? { price: settings.removeAdsPrice, contactPhone: settings.contactPhone || null } : undefined,
  };
  if (!AD_PLACEMENTS.includes(placement)) return base;
  if (placement === 'librarian_dashboard' && role !== 'librarian') return base;
  if (placement !== 'librarian_dashboard' && role !== 'student') return base;
  if (plan.active) return base; // paid plan: no ads at all

  const source = effectiveSource(settings, library, placement);
  if (source === 'off') return { ...base, source };

  let local = null;
  if (includesLocal(source)) {
    const ads = await LocalAd.find(runningAdsFilter(library._id, placement)).select('sponsor title text imageUrl link phone cta').limit(20).lean();
    if (ads.length) local = ads[Math.floor(Math.random() * ads.length)];
  }
  const google = includesGoogle(source) ? { slot: local ? 'banner' : 'native', units: googleUnits(settings) } : null;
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
