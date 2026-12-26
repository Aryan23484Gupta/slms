import { Attendance, User } from '../models/index.js';
import { addDaysKey, addMonthsKey, dateKey, diffDaysKey, keysInRange, minutesBetween, minutesOfDay, monthStartKey, timeToMinutes, weekStartKey, weekdayOfKey } from '../utils/dates.js';

/**
 * Study streaks, badges and the monthly leaderboard. Nothing is stored except the student's goal and
 * their "show my name" choice: every number comes from the attendance records.
 *
 * - A day counts for the streak when the student studied at least that day's goal.
 * - Weekly holidays never break a streak, and today never breaks it while the day is still running.
 * - Changing the goal applies from today on; earlier days keep the goal they had (User.studyGoals).
 */

export const GOAL_MIN = 30;
export const GOAL_MAX = 960;
export const GOAL_STEP = 30;
const DEFAULT_GOAL = 300;
const LEADERBOARD_SIZE = 10;

/** 5 hours, or about 80% of the student's shift time when the shift is too short for that. */
export function defaultGoalMinutes(shifts = []) {
  const total = (shifts || []).reduce((sum, s) => {
    if (!s.startTime || !s.endTime) return sum;
    const length = timeToMinutes(s.endTime) - timeToMinutes(s.startTime);
    return sum + (length > 0 ? length : length + 1440);
  }, 0);
  if (!total || total > DEFAULT_GOAL) return DEFAULT_GOAL;
  return Math.max(GOAL_MIN, Math.round((total * 0.8) / GOAL_STEP) * GOAL_STEP);
}

/** Goal that applied on a day. `goals` is sorted by `from`; days before the first entry use the default. */
export function goalOn(goals, key, fallback) {
  let minutes = fallback;
  for (const g of goals || []) {
    if (g.from > key) break;
    minutes = g.minutes;
  }
  return minutes;
}

/** Minutes of one visit, counting up to `now` while the student is still inside. */
export function visitMinutes(visit, now = new Date()) {
  if (visit.status !== 'in') return visit.durationMinutes || 0;
  // A re-opened visit keeps the minutes of its earlier stay in durationMinutes.
  return (visit.resumedAt ? visit.durationMinutes || 0 : 0) + minutesBetween(visit.resumedAt || visit.checkIn, now);
}

export function isOpenDay(library, key) {
  if (library.is24x7) return true;
  const day = (library.schedule || []).find((d) => d.day === weekdayOfKey(key));
  return day ? day.isOpen !== false : true;
}

/**
 * Current and best streak. `minutesByDay` is a Map of day key -> minutes, `running` holds the days that
 * can still reach the goal (today, and yesterday during an overnight visit).
 */
export function computeStreaks({ minutesByDay, today, running = new Set([today]), goalFor, isOpen }) {
  const keys = [...minutesByDay.keys()].filter((k) => k <= today).sort();
  if (!keys.length) return { current: 0, best: 0, goalDays: 0 };
  let run = 0;
  let best = 0;
  let goalDays = 0;
  for (const key of keysInRange(keys[0], today)) {
    if ((minutesByDay.get(key) || 0) >= goalFor(key)) {
      run += 1;
      goalDays += 1;
      best = Math.max(best, run);
    } else if (isOpen(key) && !running.has(key)) {
      run = 0;
    }
  }
  return { current: run, best, goalDays };
}

const BADGES = [
  { key: 'streak_7', label: '7-day streak', description: 'Reach your daily goal 7 days in a row', target: 7, of: 'streak' },
  { key: 'streak_30', label: '30-day streak', description: 'Reach your daily goal 30 days in a row', target: 30, of: 'streak' },
  { key: 'streak_100', label: '100-day streak', description: 'Reach your daily goal 100 days in a row', target: 100, of: 'streak' },
  { key: 'hours_100', label: '100 hours', description: 'Study 100 hours in total', target: 100, of: 'hours' },
  { key: 'hours_500', label: '500 hours', description: 'Study 500 hours in total', target: 500, of: 'hours' },
  { key: 'hours_1000', label: '1000 hours', description: 'Study 1000 hours in total', target: 1000, of: 'hours' },
  { key: 'early_bird', label: 'Early bird', description: 'Check in before 7 AM on 10 days', target: 10, of: 'early' },
  { key: 'night_owl', label: 'Night owl', description: 'Study past 9 PM on 10 days', target: 10, of: 'late' },
];

/** `totals` = { currentStreak, bestStreak, hours, early, late }. An earned badge is never lost. */
export function computeBadges(totals) {
  return BADGES.map(({ of, ...b }) => {
    const reached = of === 'streak' ? totals.bestStreak : totals[of];
    const earned = reached >= b.target;
    // An unfinished streak badge shows the streak that is running now, since only that one can finish it.
    const progress = of === 'streak' ? totals.currentStreak : Math.floor(totals[of]);
    return { ...b, earned, progress: earned ? b.target : Math.min(progress, b.target) };
  });
}

const sameId = (a, b) => String(a) === String(b);
const VISIT_FIELDS = 'student date checkIn checkOut resumedAt durationMinutes status autoCheckoutReason';

/** Minutes per day (Map) from visits. */
function sumByDay(visits, now) {
  const map = new Map();
  for (const v of visits) map.set(v.date, (map.get(v.date) || 0) + visitMinutes(v, now));
  return map;
}

function streaksFor({ library, student, visits, today, now }) {
  const fallback = defaultGoalMinutes(student.membership?.shifts);
  const minutesByDay = sumByDay(visits, now);
  const running = new Set([today, ...visits.filter((v) => v.status === 'in').map((v) => v.date)]);
  const goalFor = (key) => goalOn(student.studyGoals, key, fallback);
  const streaks = computeStreaks({ minutesByDay, today, running, goalFor, isOpen: (key) => isOpenDay(library, key) });
  return { ...streaks, minutesByDay, goalFor, running };
}

/** Everything on the student's "My study streak" screen except the leaderboard position. */
export async function studentStreak({ library, student, now = new Date() }) {
  const tz = library.timezone;
  const today = dateKey(now, tz);
  const visits = await Attendance.find({ library: library._id, student: student._id }).select(VISIT_FIELDS).lean();
  const { current, best, goalDays, minutesByDay, goalFor, running } = streaksFor({ library, student, visits, today, now });

  const goal = goalFor(today);
  const todayMinutes = minutesByDay.get(today) || 0;
  const joined = student.createdAt ? dateKey(student.createdAt, tz) : today;
  // A backdated visit can be older than the account itself.
  const firstDay = [joined, ...minutesByDay.keys()].sort()[0];

  const weekStart = weekStartKey(today);
  const days = keysInRange(weekStart, addDaysKey(weekStart, 6)).map((key) => {
    const minutes = minutesByDay.get(key) || 0;
    let status = 'missed';
    if (key <= today && minutes >= goalFor(key)) status = 'met';
    else if (!isOpenDay(library, key)) status = 'holiday';
    else if (key > today) status = 'upcoming';
    else if (running.has(key)) status = 'running';
    else if (key < firstDay) status = 'none';
    return { date: key, minutes, status };
  });
  const sumRange = (from, to) => keysInRange(from, to).reduce((sum, key) => sum + (minutesByDay.get(key) || 0), 0);

  const early = new Set();
  const late = new Set();
  for (const v of visits) {
    const start = minutesOfDay(v.checkIn, tz);
    if (start >= 240 && start < 420) early.add(v.date); // 4 AM - 7 AM
    // 9 PM of the visit's own day, or any time after it (overnight visits).
    const end = v.status === 'in' ? now : v.checkOut;
    if (end && (dateKey(end, tz) > v.date || minutesOfDay(end, tz) >= 1260)) late.add(v.date);
  }
  const totalMinutes = [...minutesByDay.values()].reduce((a, b) => a + b, 0);

  return {
    today: { date: today, minutes: todayMinutes, goalMinutes: goal, met: todayMinutes >= goal, isInside: visits.some((v) => v.status === 'in') },
    streak: { current, best, goalDays },
    week: { days, minutes: sumRange(weekStart, today), lastWeekMinutes: sumRange(addDaysKey(weekStart, -7), addDaysKey(today, -7)) },
    badges: computeBadges({ currentStreak: current, bestStreak: best, hours: totalMinutes / 60, early: early.size, late: late.size }),
    goalLimits: { min: GOAL_MIN, max: GOAL_MAX, step: GOAL_STEP },
  };
}

/** Saves a new daily goal from today on, keeping the goals of earlier days. */
export async function setStudyGoal({ library, student, minutes, now = new Date() }) {
  const today = dateKey(now, library.timezone);
  let goals = (student.studyGoals || []).map((g) => ({ from: g.from, minutes: g.minutes })).filter((g) => g.from < today);
  // The first change also records the goal used until now, so a later shift change can't rewrite old days.
  if (!goals.length) goals.push({ from: '0000-01-01', minutes: defaultGoalMinutes(student.membership?.shifts) });
  if (goals.at(-1).minutes !== minutes) goals.push({ from: today, minutes });
  await User.updateOne({ _id: student._id }, { $set: { studyGoals: goals.slice(-200) } });
  student.studyGoals = goals.slice(-200);
}

/**
 * Hours studied this month, highest first: the student's shift or the whole library. Visits that were
 * closed because someone forgot to check out for the maximum session length are left out, otherwise a
 * forgotten check-out would win the month. Students who hide their name are not listed or counted.
 */
export async function leaderboard({ library, student, scope, shiftId, now = new Date() }) {
  const tz = library.timezone;
  const today = dateKey(now, tz);
  const from = monthStartKey(today);
  const nextMonth = addMonthsKey(from, 1);
  const shifts = (student.membership?.shifts || []).map((s) => ({ _id: String(s.shift), name: s.name }));
  const shift = scope === 'library' ? null : shifts.find((s) => s._id === String(shiftId)) || shifts[0] || null;

  const match = { library: library._id, date: { $gte: from, $lt: nextMonth }, autoCheckoutReason: { $ne: 'max_session' } };
  if (shift) match.shift = student.membership.shifts.find((s) => sameId(s.shift, shift._id)).shift;
  const [closed, inside] = await Promise.all([
    Attendance.aggregate([{ $match: { ...match, status: 'out' } }, { $group: { _id: '$student', minutes: { $sum: '$durationMinutes' } } }]),
    Attendance.find({ ...match, status: 'in' }).select(VISIT_FIELDS).lean(),
  ]);
  const totals = new Map(closed.map((r) => [String(r._id), r.minutes]));
  for (const v of inside) totals.set(String(v.student), (totals.get(String(v.student)) || 0) + visitMinutes(v, now));

  const people = await User.find({ _id: { $in: [...totals.keys()] }, library: library._id, role: 'student', isActive: true, 'enrollment.status': { $ne: 'removed' }, leaderboardHidden: { $ne: true } })
    .select('name avatar studyGoals membership.shifts')
    .lean();
  const ranked = people
    .map((p) => ({ person: p, minutes: totals.get(String(p._id)) }))
    .filter((r) => r.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes || a.person.name.localeCompare(b.person.name) || String(a.person._id).localeCompare(String(b.person._id)));
  // Equal minutes share a rank.
  ranked.forEach((r, i) => {
    r.rank = i > 0 && ranked[i - 1].minutes === r.minutes ? ranked[i - 1].rank : i + 1;
  });

  const top = ranked.slice(0, LEADERBOARD_SIZE);
  const visits = await Attendance.find({ library: library._id, student: { $in: top.map((r) => r.person._id) } }).select(VISIT_FIELDS).lean();
  const visitsOf = new Map(top.map((r) => [String(r.person._id), []]));
  for (const v of visits) visitsOf.get(String(v.student)).push(v);

  const mineIndex = ranked.findIndex((r) => sameId(r.person._id, student._id));
  const mine = ranked[mineIndex];
  // The next place worth aiming for: the Top 10, then the Top 3, then one place up.
  let target = null;
  if (mine && mine.rank > 1) {
    const place = mine.rank > LEADERBOARD_SIZE ? LEADERBOARD_SIZE : mine.rank > 3 ? 3 : mine.rank - 1;
    const ahead = ranked[place - 1];
    target = { rank: ahead.rank, minutes: ahead.minutes - mine.minutes };
  }

  return {
    month: from.slice(0, 7),
    daysLeft: diffDaysKey(today, nextMonth) - 1,
    scope: shift ? 'shift' : 'library',
    shift,
    shifts,
    entries: top.map((r) => ({
      rank: r.rank,
      name: r.person.name,
      avatar: r.person.avatar || null,
      minutes: r.minutes,
      streak: streaksFor({ library, student: r.person, visits: visitsOf.get(String(r.person._id)), today, now }).current,
      isMe: sameId(r.person._id, student._id),
    })),
    participants: ranked.length,
    me: { visible: !student.leaderboardHidden, rank: mine?.rank ?? null, minutes: totals.get(String(student._id)) || 0, target },
  };
}
