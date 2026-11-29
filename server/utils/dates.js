/**
 * Timezone-aware date helpers. Calendar days are represented as 'YYYY-MM-DD' keys in the
 * library's timezone (default Asia/Kolkata) so that reports and attendance days are correct
 * regardless of the server's own timezone.
 */
import { config } from '../config/env.js';

const DAY_MS = 86_400_000;
const formatters = new Map();
const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function formatter(tz) {
  if (!formatters.has(tz)) {
    formatters.set(
      tz,
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
        weekday: 'short',
      }),
    );
  }
  return formatters.get(tz);
}

export function zonedParts(date = new Date(), tz = config.timezone) {
  const parts = {};
  for (const { type, value } of formatter(tz).formatToParts(new Date(date))) parts[type] = value;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
    weekday: WEEKDAYS[parts.weekday],
  };
}

const pad = (n) => String(n).padStart(2, '0');

export function dateKey(date = new Date(), tz = config.timezone) {
  const p = zonedParts(date, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function timeOfDay(date = new Date(), tz = config.timezone) {
  const p = zonedParts(date, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function minutesOfDay(date = new Date(), tz = config.timezone) {
  const p = zonedParts(date, tz);
  return p.hour * 60 + p.minute;
}

export const isDateKey = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));

export const timeToMinutes = (hhmm) => {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

function keyToUtcMs(key) {
  const [y, m, d] = key.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function addDaysKey(key, days) {
  const d = new Date(keyToUtcMs(key) + days * DAY_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function diffDaysKey(fromKey, toKey) {
  return Math.round((keyToUtcMs(toKey) - keyToUtcMs(fromKey)) / DAY_MS);
}

export function weekdayOfKey(key) {
  return new Date(keyToUtcMs(key)).getUTCDay();
}

export function keysInRange(fromKey, toKey) {
  const keys = [];
  for (let k = fromKey; k <= toKey; k = addDaysKey(k, 1)) keys.push(k);
  return keys;
}

/** Converts a wall-clock time in `tz` to the UTC instant. */
export function zonedTimeToUtc(key, hhmm = '00:00', tz = config.timezone) {
  const [h, m] = hhmm.split(':').map(Number);
  const guess = keyToUtcMs(key) + (h * 60 + m) * 60_000;
  // Offset of tz at the guessed instant (repeat once to settle around DST changes).
  let ts = guess;
  for (let i = 0; i < 2; i += 1) {
    const p = zonedParts(new Date(ts), tz);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    ts = guess - (asUtc - ts);
  }
  return new Date(ts);
}

export const startOfDay = (key, tz = config.timezone) => zonedTimeToUtc(key, '00:00', tz);

/** Inclusive end of a calendar day: 23:59:59.999 local time. */
export const endOfDay = (key, tz = config.timezone) => new Date(startOfDay(addDaysKey(key, 1), tz).getTime() - 1);

export const monthKeyOf = (key) => key.slice(0, 7);

export function monthStartKey(key) {
  return `${key.slice(0, 7)}-01`;
}

export function addMonthsKey(key, months) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + months, 1));
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`;
}

/** Monday-based week start for a key. */
export function weekStartKey(key) {
  const wd = weekdayOfKey(key);
  return addDaysKey(key, -((wd + 6) % 7));
}

/** Parses from/to query keys with sensible defaults and a maximum span. */
export function resolveRange(query, tz = config.timezone, { defaultDays = 30, maxDays = 366 } = {}) {
  const today = dateKey(new Date(), tz);
  let to = isDateKey(query.to) ? query.to : today;
  let from = isDateKey(query.from) ? query.from : addDaysKey(to, -(defaultDays - 1));
  if (from > to) [from, to] = [to, from];
  if (diffDaysKey(from, to) > maxDays - 1) from = addDaysKey(to, -(maxDays - 1));
  return { from, to, start: startOfDay(from, tz), end: endOfDay(to, tz) };
}

export const minutesBetween = (start, end) => Math.max(0, Math.round((new Date(end) - new Date(start)) / 60_000));

export function formatDate(date, tz = config.timezone) {
  if (!date) return '';
  return new Intl.DateTimeFormat('en-IN', { timeZone: tz, day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(date));
}

export function formatDateTime(date, tz = config.timezone) {
  if (!date) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: tz,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(date));
}

export function formatTime(date, tz = config.timezone) {
  if (!date) return '';
  return new Intl.DateTimeFormat('en-IN', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date(date));
}

export function formatMinutes(total) {
  const minutes = Math.max(0, Math.round(total || 0));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${pad(m)}m` : `${m}m`;
}

export { DAY_MS };
