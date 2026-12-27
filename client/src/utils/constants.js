export const APP_NAME = import.meta.env.VITE_APP_NAME || 'Smart Library';
export const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL || 'support@example.com';
export const SUPPORT_PHONE = import.meta.env.VITE_SUPPORT_PHONE || '';

export const PLAN_PRESETS = [
  { name: 'Daily', durationDays: 1 },
  { name: 'Weekly', durationDays: 7 },
  { name: 'Monthly', durationDays: 30 },
  { name: 'Quarterly', durationDays: 90 },
  { name: 'Half-yearly', durationDays: 180 },
  { name: 'Yearly', durationDays: 365 },
];

export const PLAN_DURATION_FILTERS = [
  { value: '', label: 'Any plan' },
  { value: '1', label: 'Daily' },
  { value: '7', label: 'Weekly' },
  { value: '30', label: 'Monthly' },
  { value: '90', label: 'Quarterly' },
  { value: '180', label: 'Half-yearly' },
  { value: '365', label: 'Yearly' },
];

export const DEFAULT_FACILITIES = [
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

export const PAYMENT_METHODS = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
];

/** ID documents a student can register with (keys match server/utils/studentIds.js). */
export const ID_TYPES = [
  { value: 'aadhaar', label: 'Aadhaar card' },
  { value: 'pan', label: 'PAN card' },
  { value: 'voter', label: 'Voter ID' },
  { value: 'driving_licence', label: 'Driving licence' },
  { value: 'passport', label: 'Passport' },
  { value: 'college', label: 'College / student ID' },
  { value: 'other', label: 'Other ID' },
];

/** Seat colours match the CSS theme tokens (validated for colour-blind separation). */
export const SEAT_STATES = {
  occupied: { label: 'Occupied', color: '#2563eb', tint: 'bg-blue-50', border: 'border-seat-occupied' },
  reserved: { label: 'Reserved', color: '#f59e0b', tint: 'bg-amber-50', border: 'border-seat-reserved' },
  available: { label: 'Available', color: '#00b894', tint: 'bg-emerald-50', border: 'border-seat-available' },
  maintenance: { label: 'Maintenance', color: '#6a4ce2', tint: 'bg-violet-50', border: 'border-seat-maintenance' },
};
export const SEAT_ORDER = ['occupied', 'reserved', 'available', 'maintenance'];

export const CHART = {
  series: '#2563eb',
  grid: '#e7e7e7',
  axis: '#c2c2c2',
  ink: '#191919',
  muted: '#666666',
};
