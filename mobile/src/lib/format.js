// Formatting helpers. Same rules as the web app; libraries run on India time.
const TZ = 'Asia/Kolkata';

const dtf = (opts) => new Intl.DateTimeFormat('en-IN', { timeZone: TZ, ...opts });

export function formatDate(value, opts = {}) {
  if (!value) return '-';
  return dtf({ day: '2-digit', month: 'short', year: 'numeric', ...opts }).format(new Date(value));
}

export function formatDateTime(value) {
  if (!value) return '-';
  return dtf({ day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(value));
}

export function formatTime(value) {
  if (!value) return '-';
  return dtf({ hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(value));
}

/** 'YYYY-MM-DD' keys are calendar days: format them without time-zone shifts. */
export function formatDayKey(key, opts = { day: '2-digit', month: 'short', year: 'numeric' }) {
  if (!key) return '-';
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', ...opts }).format(new Date(`${key}T12:00:00Z`));
}

export function formatCurrency(value) {
  const n = Number(value || 0);
  return `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function formatMinutes(total) {
  const minutes = Math.max(0, Math.round(total || 0));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m}m`;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export const formatHours = (hours) => `${Number(hours || 0).toLocaleString('en-IN', { maximumFractionDigits: 1 })}h`;

// India has a fixed UTC+05:30 offset (no daylight saving), so calendar days can be computed exactly
// without relying on time-zone data in the device's JavaScript engine.
const IST_OFFSET_MS = 330 * 60_000;
const istKey = (value) => new Date(new Date(value).getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);

/** Today's date key in India (YYYY-MM-DD). */
export const todayKey = (offsetDays = 0) => istKey(Date.now() + offsetDays * 86_400_000);

/** Calendar-day difference between two instants in India (for "+1 day" check-outs). */
export function dayDiff(from, to) {
  if (!from || !to) return 0;
  return Math.round((Date.parse(`${istKey(to)}T00:00:00Z`) - Date.parse(`${istKey(from)}T00:00:00Z`)) / 86_400_000);
}

export function durationLabel(days) {
  const map = { 1: '1 day', 7: '1 week', 30: '1 month', 90: '3 months', 180: '6 months', 365: '1 year' };
  return map[days] || `${days} days`;
}

export const initials = (name = '') =>
  String(name)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

export const capitalize = (s = '') => String(s).charAt(0).toUpperCase() + String(s).slice(1).replace(/_/g, ' ');

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatClock(hhmm) {
  if (!hhmm) return '';
  const [h, m] = String(hhmm).split(':').map(Number);
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${suffix}`;
}

/** Day of the week in India right now (0 = Sunday). */
export const currentWeekday = () => new Date(Date.now() + IST_OFFSET_MS).getUTCDay();

export function todaysHours(library) {
  if (!library) return '';
  if (library.is24x7) return 'Open 24x7';
  const today = (library.schedule || []).find((d) => d.day === currentWeekday());
  if (!today) return '';
  if (!today.isOpen) return 'Closed today';
  return `${formatClock(today.open)} - ${formatClock(today.close)}`;
}

export const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
