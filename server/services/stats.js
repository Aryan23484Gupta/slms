import { Attendance } from '../models/index.js';
import { toObjectId } from '../utils/http.js';
import { dateKey, keysInRange, weekdayOfKey } from '../utils/dates.js';

const round1 = (n) => Math.round(n * 10) / 10;

/** Number of days the library is open between two day keys (inclusive), from its weekly schedule. */
export function openDaysInRange(library, fromKey, toKey) {
  if (fromKey > toKey) return 0;
  const keys = keysInRange(fromKey, toKey);
  if (library.is24x7) return keys.length;
  const openWeekdays = new Set((library.schedule || []).filter((d) => d.isOpen).map((d) => d.day));
  if (!openWeekdays.size) return keys.length;
  return keys.filter((k) => openWeekdays.has(weekdayOfKey(k))).length;
}

/** Attendance % uses open days from the later of the range start and the student's joining day. */
export function attendancePercent(daysPresent, openDays) {
  return openDays ? Math.min(100, round1((daysPresent / openDays) * 100)) : 0;
}

/**
 * The day a student's attendance starts to count: the joining date, but never before the account
 * existed (a librarian can record a joining date from before the library used this system).
 */
export function attendanceStart(student) {
  const { joinedAt, createdAt } = student;
  if (!joinedAt || !createdAt) return joinedAt || createdAt;
  return new Date(joinedAt) > new Date(createdAt) ? joinedAt : createdAt;
}

/** Per-day attendance + totals for one student in [from, to]. */
export async function studentAttendanceSummary({ library, studentId, from, to, joinedAt }) {
  const days = await Attendance.aggregate([
    { $match: { library: toObjectId(library._id), student: toObjectId(studentId), date: { $gte: from, $lte: to } } },
    {
      $group: {
        _id: '$date',
        minutes: { $sum: '$durationMinutes' },
        sessions: { $sum: 1 },
        firstIn: { $min: '$checkIn' },
        lastOut: { $max: '$checkOut' },
        open: { $max: { $cond: [{ $eq: ['$status', 'in'] }, 1, 0] } },
      },
    },
    { $sort: { _id: 1 } },
  ]);
  const joinedKey = joinedAt ? dateKey(joinedAt, library.timezone) : from;
  const effectiveFrom = joinedKey > from ? joinedKey : from;
  const openDays = openDaysInRange(library, effectiveFrom, to);
  const totalMinutes = days.reduce((sum, d) => sum + d.minutes, 0);
  return {
    from,
    to,
    daysPresent: days.length,
    sessions: days.reduce((sum, d) => sum + d.sessions, 0),
    totalMinutes,
    openDays,
    attendancePercent: attendancePercent(days.length, openDays),
    avgMinutesPerDay: days.length ? Math.round(totalMinutes / days.length) : 0,
    days: days.map((d) => ({ date: d._id, minutes: d.minutes, sessions: d.sessions, firstIn: d.firstIn, lastOut: d.lastOut, open: Boolean(d.open) })),
  };
}
