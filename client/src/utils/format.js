const TZ = 'Asia/Kolkata';

export function formatDate(value, opts = {}) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: TZ, ...opts }).format(new Date(value));
}

export function formatDateTime(value) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ }).format(new Date(value));
}

export function formatTime(value) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: TZ }).format(new Date(value));
}

/** 'YYYY-MM-DD' day keys are calendar days - format them without timezone shifts. */
export function formatDayKey(key, opts = {}) {
  if (!key) return '-';
  return new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC', ...opts }).format(new Date(`${key}T12:00:00Z`));
}

export function formatCurrency(value, { decimals = 0 } = {}) {
  const n = Number(value || 0);
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: 2 })}`;
}

export function formatCompact(value) {
  const n = Number(value || 0);
  if (Math.abs(n) >= 10_000_000) return `${(n / 10_000_000).toFixed(1).replace(/\.0$/, '')}Cr`;
  if (Math.abs(n) >= 100_000) return `${(n / 100_000).toFixed(1).replace(/\.0$/, '')}L`;
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return n.toLocaleString('en-IN');
}

export function formatMinutes(total) {
  const minutes = Math.max(0, Math.round(total || 0));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export const formatHours = (hours) => `${Number(hours || 0).toLocaleString('en-IN', { maximumFractionDigits: 1 })}h`;

/** Today's date key in India (YYYY-MM-DD). */
export function todayKey(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Calendar day (YYYY-MM-DD) of a date, for <input type="date">. */
export function dayKeyOf(value) {
  return value ? new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value)) : '';
}

export function monthStartKey() {
  return `${todayKey().slice(0, 7)}-01`;
}

export function previousMonthRange() {
  const [y, m] = todayKey().split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 2, 1));
  const end = new Date(Date.UTC(y, m - 1, 0));
  const key = (d) => d.toISOString().slice(0, 10);
  return { from: key(start), to: key(end) };
}

export function durationLabel(days) {
  const map = { 1: '1 day', 7: '1 week', 30: '1 month', 90: '3 months', 180: '6 months', 365: '1 year' };
  return map[days] || `${days} days`;
}

export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

export const capitalize = (s = '') => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function to12h(hhmm) {
  if (!hhmm) return '';
  const [h, m] = hhmm.split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
}

export const formatClock = to12h;

const WEEKDAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const currentWeekday = () => WEEKDAY_SHORT.indexOf(new Intl.DateTimeFormat('en-US', { timeZone: TZ, weekday: 'short' }).format(new Date()));

export function todaysHours(library) {
  if (!library) return '';
  if (library.is24x7) return 'Open 24x7';
  const today = (library.schedule || []).find((d) => d.day === currentWeekday());
  if (!today) return '';
  if (!today.isOpen) return 'Closed today';
  return `${to12h(today.open)} - ${to12h(today.close)}`;
}

/**
 * Status to show for a payment, including manual UPI verification:
 * awaiting_payment (UPI not paid yet), pending_verification (UTR submitted), rejected, approved...
 * Mirrors mobile/src/lib/format.js#paymentDisplayStatus.
 */
export function paymentDisplayStatus(p) {
  if (!p) return null;
  const v = p.verification?.status;
  if (p.status === 'pending' && p.method === 'upi') {
    if (v === 'submitted') return 'pending_verification';
    if (v === 'rejected') return 'rejected';
    if (v === 'awaiting_utr') return 'awaiting_payment';
  }
  if (p.status === 'paid' && v === 'approved') return 'approved';
  return p.status;
}

/** Normalises a UTR the same way the server does (spaces and dashes removed, upper case). */
export const normalizeUtr = (value) => String(value ?? '').replace(/[\s-]/g, '').toUpperCase();

/** Client-side UTR check (the server validates again and also rejects duplicates). */
export function utrError(value) {
  const utr = normalizeUtr(value);
  if (!utr) return 'Enter the UTR / UPI transaction reference number';
  if (!/^[A-Z0-9]{12,22}$/.test(utr)) return 'The UTR must be 12-22 letters and digits (UPI references are usually 12 digits)';
  if ((utr.match(/\d/g) || []).length < 6) return 'The UTR must contain at least 6 digits';
  if (/^(.)\1+$/.test(utr)) return 'Enter the real UTR from your UPI app';
  return '';
}
