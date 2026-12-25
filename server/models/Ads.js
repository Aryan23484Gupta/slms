import mongoose from 'mongoose';

const { Schema } = mongoose;

/** Where ads can appear. Anything not listed here (QR/ID card, payments, seat, locker, login, settings, kiosk) never shows ads. */
export const AD_PLACEMENTS = Object.freeze([
  'student_home',
  'student_announcements',
  'student_library',
  'student_history',
  'student_study_hours',
  'librarian_dashboard',
]);
export const AD_SOURCES = Object.freeze(['off', 'local', 'google', 'both']);
export const AD_OVERRIDES = Object.freeze(['inherit', ...AD_SOURCES]);
export const AD_AUDIENCES = Object.freeze(['students', 'librarians', 'both']);
export const AD_TARGET_SCOPES = Object.freeze(['all_india', 'states', 'districts']);

const pageSchema = new Schema(
  {
    enabled: { type: Boolean, default: true },
    source: { type: String, enum: AD_OVERRIDES, default: 'inherit' },
  },
  { _id: false },
);

const unitIds = {
  android: { type: String, trim: true, maxlength: 120, default: '' },
  ios: { type: String, trim: true, maxlength: 120, default: '' },
};

/**
 * Platform-wide ad settings (one document, key "global"), edited by the platform admin.
 * AdMob unit IDs left empty make the apps use Google's TEST ad units.
 */
const adSettingsSchema = new Schema(
  {
    key: { type: String, default: 'global', unique: true },
    source: { type: String, enum: AD_SOURCES, default: 'off' },
    pages: {
      type: new Schema(Object.fromEntries(AD_PLACEMENTS.map((p) => [p, { type: pageSchema, default: () => ({}) }])), { _id: false }),
      default: () => ({}),
    },
    admob: {
      appId: unitIds, // informational: the App ID is baked into the APK at build time (app.config.js)
      bannerUnit: unitIds,
      nativeUnit: unitIds,
      // Switch one Google ad type off without deleting its unit ID.
      bannerEnabled: { type: Boolean, default: true },
      nativeEnabled: { type: Boolean, default: true },
    },
    removeAdsPrice: { type: Number, default: 499, min: 0, max: 100_000 },
    contactPhone: { type: String, trim: true, maxlength: 20, default: '' },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
adSettingsSchema.set('toJSON', { versionKey: false });

/** A sponsor's banner ("local ad") sold directly by the platform owner. */
const localAdSchema = new Schema(
  {
    sponsor: { type: String, required: true, trim: true, maxlength: 80 },
    title: { type: String, trim: true, maxlength: 100 },
    text: { type: String, trim: true, maxlength: 300 },
    imageUrl: String,
    imagePath: String,
    link: { type: String, trim: true, maxlength: 500 },
    phone: { type: String, trim: true, maxlength: 20 },
    cta: { type: String, trim: true, maxlength: 30 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
    allLibraries: { type: Boolean, default: true },
    libraries: [{ type: Schema.Types.ObjectId, ref: 'Library' }],
    placements: { type: [{ type: String, enum: AD_PLACEMENTS }], default: undefined }, // unset/empty = every ad page
    isActive: { type: Boolean, default: true },
    // Who sees it: students, librarians or both.
    audience: { type: String, enum: AD_AUDIENCES, default: 'both' },
    // Where: all of India, chosen states, or chosen districts (a district belongs to one state).
    // Matched against the registered location of the viewer's library (Library.state / Library.city).
    targetScope: { type: String, enum: AD_TARGET_SCOPES, default: 'all_india' },
    targetStates: { type: [{ type: Schema.Types.ObjectId, ref: 'State' }], default: [] },
    targetDistricts: { type: [{ type: Schema.Types.ObjectId, ref: 'City' }], default: [] },
    // Normalised sponsor|title|link: two active ads with the same content are refused (see adsController).
    dedupeKey: { type: String, select: false },
    views: { type: Number, default: 0 },
    taps: { type: Number, default: 0 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true },
);
localAdSchema.index({ isActive: 1, startDate: 1, endDate: 1 });
localAdSchema.index({ isActive: 1, targetScope: 1, targetStates: 1 });
localAdSchema.index({ isActive: 1, targetScope: 1, targetDistricts: 1 });
// No duplicate advertisements: one active ad per sponsor + title + link.
localAdSchema.index({ dedupeKey: 1 }, { name: 'one_active_ad_per_content', unique: true, partialFilterExpression: { isActive: true, dedupeKey: { $type: 'string' } } });
localAdSchema.set('toJSON', { versionKey: false });

/** One view / tap per user per ad per day, so the counts shown to sponsors are honest. Kept 3 days. */
const adEventSchema = new Schema({
  ad: { type: Schema.Types.ObjectId, ref: 'LocalAd', required: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  library: { type: Schema.Types.ObjectId, ref: 'Library' },
  day: { type: String, required: true },
  type: { type: String, enum: ['view', 'tap'], required: true },
  createdAt: { type: Date, default: Date.now, expires: 3 * 24 * 3600 },
});
adEventSchema.index({ ad: 1, user: 1, day: 1, type: 1 }, { unique: true });

export const AdSettings = mongoose.model('AdSettings', adSettingsSchema, 'adsettings');
export const LocalAd = mongoose.model('LocalAd', localAdSchema, 'localads');
export const AdEvent = mongoose.model('AdEvent', adEventSchema, 'adevents');
