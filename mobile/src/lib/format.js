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

/** Calendar day in India (YYYY-MM-DD) of a date. */
export const dayKeyOf = (value) => (value ? istKey(value) : '');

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

/**
 * What a student or librarian should see for a payment. A UPI payment stays "pending" on the
 * server until the librarian approves the UTR, but the screen distinguishes the stages.
 * Same rules as client/src/utils/format.js#paymentDisplayStatus.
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

export const EVENT_TITLES = {
  applied: 'Applied for a plan',
  activated: 'Membership activated',
  assigned: 'Plan assigned',
  renewed: 'Membership renewed',
  plan_changed: 'Plan changed',
  cancelled: 'Membership cancelled',
  reactivated: 'Membership reactivated',
  expired: 'Membership expired',
  payment_submitted: 'Payment details submitted',
  payment_approved: 'Payment approved',
  payment_rejected: 'Payment rejected',
  student_removed: 'Removed from the library',
  student_restored: 'Restored to the library',
};

const CANCEL_TYPES = { librarian: 'by the library', student: 'by the student', plan_change: 'replaced by a plan change', removal: 'student removed', refund: 'after a refund', payment: 'payment failed', system: 'automatically' };

/** One-line description of a membership history event (same as the web timeline). */
export function eventSummary(e) {
  const d = e?.details || {};
  switch (e?.type) {
    case 'applied':
      return `${d.plan || 'Plan'} · ${formatCurrency(d.amount)} · ${String(d.method || '').toUpperCase()}`;
    case 'activated':
      return `${d.plan || 'Plan'} · ${formatDate(d.startDate)} - ${formatDate(d.endDate)}`;
    case 'assigned':
    case 'renewed':
      return `${d.plan || 'Plan'} · ${formatCurrency(d.amount)} (${d.paymentStatus === 'paid' ? 'paid' : 'payment pending'}) · ${formatDate(d.startDate)} - ${formatDate(d.endDate)}`;
    case 'plan_changed':
      return `${d.from} (${formatCurrency(d.fromPrice)}) → ${d.to} (${formatCurrency(d.toPrice)}) · credit ${formatCurrency(d.credit)} · charged ${formatCurrency(d.charged)}`;
    case 'cancelled':
      return `${d.plan || 'Plan'}${d.cancelType ? ` · ${CANCEL_TYPES[d.cancelType] || d.cancelType}` : ''}`;
    case 'reactivated':
      return d.mode === 'resume' ? `Original period resumed, valid till ${formatDate(d.endDate)}` : `New ${d.plan || ''} period · ${formatCurrency(d.amount)}`;
    case 'expired':
      return `${d.plan || 'Plan'} ended ${formatDate(d.endDate)}`;
    case 'payment_submitted':
      return `UTR ${d.utr} · ${formatCurrency(d.amount)}${d.resubmission ? ' (resubmitted)' : ''}`;
    case 'payment_approved':
      return `${formatCurrency(d.amount)}${d.utr ? ` · UTR ${d.utr}` : ''}${d.receiptNo ? ` · receipt ${d.receiptNo}` : ''}`;
    case 'payment_rejected':
      return `${d.utr ? `UTR ${d.utr} · ` : ''}${formatCurrency(d.amount)}`;
    case 'student_removed':
      return d.cancelledMemberships ? `${d.cancelledMemberships} open membership(s) cancelled` : '';
    default:
      return '';
  }
}

/** Pulls the card token out of a scanned verification QR (full URL, deep link or bare token). */
export function tokenFromScan(value) {
  const text = String(value || '').trim();
  if (/^[A-Za-z0-9_-]{32}$/.test(text)) return text;
  const match = text.match(/\/verify\/([A-Za-z0-9_-]{32})(?:[/?#]|$)/);
  return match ? match[1] : null;
}

/** Date-range presets for reports, as India calendar-day keys (YYYY-MM-DD). */
export const RANGE_PRESETS = [
  { value: '7d', label: '7 days' },
  { value: '30d', label: '30 days' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: '90d', label: '90 days' },
];

export function rangeFor(preset, now = Date.now()) {
  const today = istKey(now);
  const days = { '7d': 7, '30d': 30, '90d': 90 }[preset];
  if (days) return { from: istKey(now - (days - 1) * 86_400_000), to: today };
  const monthStart = `${today.slice(0, 8)}01`;
  if (preset === 'month') return { from: monthStart, to: today };
  if (preset === 'lastMonth') {
    const lastDay = new Date(Date.parse(`${monthStart}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    return { from: `${lastDay.slice(0, 8)}01`, to: lastDay };
  }
  return rangeFor('30d', now);
}
