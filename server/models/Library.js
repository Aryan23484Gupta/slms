import mongoose from 'mongoose';

const { Schema } = mongoose;

export const FACILITIES = [
  'Air Conditioning',
  'Wi-Fi',
  'Power Backup',
  'Charging Points',
  'Lockers',
  'CCTV',
  'Drinking Water',
  'Washrooms',
  'Parking',
  'Discussion Room',
  'Newspapers',
  'Cafeteria',
  'Silent Zone',
  'Separate Ladies Section',
];

const scheduleDaySchema = new Schema(
  {
    day: { type: Number, min: 0, max: 6, required: true }, // 0 = Sunday
    isOpen: { type: Boolean, default: true },
    open: { type: String, default: '06:00', match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    close: { type: String, default: '22:00', match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  },
  { _id: false },
);

export const defaultSchedule = () =>
  [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, isOpen: true, open: '06:00', close: '22:00' }));

const librarySchema = new Schema(
  {
    libraryId: { type: String, required: true, unique: true }, // e.g. LIB-7KQ2M9XA
    code: { type: String, required: true, unique: true }, // short join code, e.g. HQ7K2M
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    address: { type: String, required: true, trim: true, maxlength: 300 },
    country: { type: Schema.Types.ObjectId, ref: 'Country', required: true },
    state: { type: Schema.Types.ObjectId, ref: 'State', required: true },
    city: { type: Schema.Types.ObjectId, ref: 'City', required: true },
    pincode: { type: String, required: true, match: /^[1-9]\d{5}$/ },
    contactNumber: { type: String, required: true, trim: true },
    email: { type: String, trim: true, lowercase: true },
    logo: String, // public URL of the logo (Supabase Storage, or /uploads/... for older/local files)
    logoPath: String, // storage path of the logo, used to delete it when replaced
    images: { type: [String], default: [] },
    owner: { type: Schema.Types.ObjectId, ref: 'User' },

    status: { type: String, enum: ['pending', 'approved', 'rejected', 'suspended'], default: 'pending' },
    statusReason: { type: String, trim: true, maxlength: 500 },
    statusUpdatedAt: Date,
    statusUpdatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    approvedAt: Date,
    isActive: { type: Boolean, default: true },

    is24x7: { type: Boolean, default: false },
    schedule: { type: [scheduleDaySchema], default: defaultSchedule },
    facilities: { type: [String], default: [] },
    rules: { type: [String], default: [] },
    timezone: { type: String, default: 'Asia/Kolkata' },

    // Denormalised counters for fast public listing and filtering.
    seatSummary: {
      total: { type: Number, default: 0 },
      available: { type: Number, default: 0 },
      occupied: { type: Number, default: 0 },
      reserved: { type: Number, default: 0 },
      maintenance: { type: Number, default: 0 },
    },
    planSummary: {
      count: { type: Number, default: 0 },
      minPrice: { type: Number },
      maxPrice: { type: Number },
      durations: { type: [Number], default: [] },
    },

    settings: {
      defaultSeatType: { type: String, enum: ['flexible', 'fixed'], default: 'flexible' },
      autoAllocateSeat: { type: Boolean, default: true },
      requireSeatForEntry: { type: Boolean, default: false },
      requireActiveMembership: { type: Boolean, default: true },
      restrictToOpeningHours: { type: Boolean, default: false },
      allowStudentSignup: { type: Boolean, default: true },
      gracePeriodDays: { type: Number, default: 0, min: 0, max: 30 },
      maxSessionHours: { type: Number, default: 16, min: 1, max: 24 },
      expiryReminderDays: { type: Number, default: 3, min: 0, max: 30 },
      membershipPolicy: { type: String, trim: true, maxlength: 3000, default: '' },
      entryRules: { type: String, trim: true, maxlength: 3000, default: '' },
      notifyEmail: { type: Boolean, default: true },
      notifySms: { type: Boolean, default: false },
      // How the price of a mid-term plan change is worked out (see services/memberships.js#planChangeQuote).
      planChangePolicy: { type: String, enum: ['prorated', 'full_price'], default: 'prorated' },
      // Shift-wise memberships (only used once the library creates shifts).
      allowMultipleShifts: { type: Boolean, default: false }, // combined memberships (e.g. Morning + Evening)
      enforceShiftTimings: { type: Boolean, default: true }, // refuse entry outside the student's shifts
      shiftEntryGraceMinutes: { type: Number, default: 15, min: 0, max: 120 }, // early entry / late exit allowance
    },

    // Lockers: how many the library has and the monthly price. Lockers are free with the shifts in
    // freeShifts (Full Day / Full Night). freeShifts unset = shifts named "Full Day" or "Full Night".
    lockerSettings: {
      total: { type: Number, default: 0, min: 0, max: 2000 },
      price: { type: Number, default: 0, min: 0, max: 100_000 },
      freeShifts: { type: [{ type: Schema.Types.ObjectId, ref: 'Shift' }], default: undefined },
    },

    // Refer & earn: when a student's friend joins with their code and pays for a first membership, the
    // student gets bonus days or a discount (rupees) on their next renewal. Off until the owner turns it on.
    referralSettings: {
      enabled: { type: Boolean, default: false },
      rewardType: { type: String, enum: ['days', 'discount'], default: 'days' },
      rewardValue: { type: Number, default: 7, min: 0, max: 100_000 },
    },

    // Ads (platform admin only). Free plan = ads shown; paid plan with a future paidUntil = no ads.
    // When paidUntil passes, ads come back by themselves (checked on every ad request, no job needed).
    adPlan: {
      tier: { type: String, enum: ['free', 'paid'], default: 'free' },
      paidUntil: Date,
      note: { type: String, trim: true, maxlength: 300 },
      updatedAt: Date,
    },
    // Per-library override of the platform's ad source ('inherit' = use the global / per-page setting).
    adSource: { type: String, enum: ['inherit', 'off', 'local', 'google', 'both'], default: 'inherit' },
    // Per-library audience switches (platform admin only). OFF always hides ads for that audience.
    // ON allows ads, still subject to the subscription rule: an active paid plan hides librarian ads.
    adVisibility: {
      students: { type: Boolean, default: true },
      librarians: { type: Boolean, default: true },
      updatedAt: Date,
      updatedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    },

    // Fingerprint / biometric attendance devices (eSSL / ZKTeco). See services/biometric.js.
    biometric: {
      enabled: { type: Boolean, default: false },
      // How the device's user number (PIN) maps to a student: their member number, or a custom
      // fingerprint ID the librarian types on the student's profile.
      matchBy: { type: String, enum: ['memberNo', 'fingerprintId'], default: 'memberNo' },
      // Repeat punches by the same student within this many seconds are ignored.
      debounceSeconds: { type: Number, default: 60, min: 10, max: 3600 },
    },

    // Payment options shown to students. The UPI ID is the library's own (never hardcoded in the apps).
    paymentSettings: {
      acceptCash: { type: Boolean, default: true },
      acceptUpi: { type: Boolean, default: true },
      acceptOnline: { type: Boolean, default: true }, // only effective when Razorpay is configured on the server
      upiId: { type: String, trim: true, maxlength: 100 },
      upiPayeeName: { type: String, trim: true, maxlength: 100 },
      requireUpiScreenshot: { type: Boolean, default: false },
      upiInstructions: { type: String, trim: true, maxlength: 1000, default: '' },
    },
  },
  { timestamps: true },
);

librarySchema.index({ status: 1, isActive: 1, state: 1, city: 1, 'seatSummary.available': -1 });
librarySchema.index({ status: 1, isActive: 1, state: 1, name: 1 });
librarySchema.index({ status: 1, isActive: 1, pincode: 1 });
librarySchema.index({ status: 1, createdAt: -1 });
librarySchema.index({ owner: 1 });

librarySchema.set('toJSON', { versionKey: false });

export const Library = mongoose.model('Library', librarySchema, 'libraries');
