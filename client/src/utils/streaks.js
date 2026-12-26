// Wording and small rules shared by the study streak and leaderboard screens (same as mobile/src/lib/streaks.js).
import { formatDayKey, formatMinutes } from './format.js';

export function ordinal(n) {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${{ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'}`;
}

/** Heading and line next to the daily goal ring. */
export function goalMessage(today, streak) {
  if (today.met) return { title: 'Goal done', text: `That makes it ${streak} day${streak === 1 ? '' : 's'} in a row.` };
  const title = `${formatMinutes(today.goalMinutes - today.minutes)} to go`;
  return { title, text: streak ? `Finish today to make it a ${streak + 1}-day streak.` : 'Reach your goal today to start a streak.' };
}

/** This week against the same days of last week. */
export function weekMessage({ minutes, lastWeekMinutes }) {
  if (!lastWeekMinutes) return minutes ? 'Every hour counts towards your badges' : 'No study time yet this week';
  const diff = minutes - lastWeekMinutes;
  if (!diff) return 'Same as these days last week';
  return `${formatMinutes(Math.abs(diff))} ${diff > 0 ? 'more' : 'less'} than these days last week`;
}

/** "Sunday is a weekly holiday, so your streak is safe." Empty when no holiday is left this week. */
export function holidayNote(days, today) {
  const names = days.filter((d) => d.status === 'holiday' && d.date >= today).map((d) => formatDayKey(d.date, { weekday: 'long', day: undefined, month: undefined, year: undefined }));
  if (!names.length) return '';
  const last = names.pop();
  return `${names.length ? `${names.join(', ')} and ${last} are weekly holidays` : `${last} is a weekly holiday`}, so your streak is safe.`;
}

/** Four badges for the main screen: up to three earned (hardest first), then the closest ones to earn. */
export function featuredBadges(badges, count = 4) {
  const next = badges.filter((b) => !b.earned).sort((a, b) => b.progress / b.target - a.progress / a.target);
  const earned = badges.filter((b) => b.earned).sort((a, b) => b.target - a.target);
  const shown = earned.slice(0, Math.max(count - 1, count - next.length));
  return [...shown, ...next.slice(0, count - shown.length)];
}

export const targetText = (target) => (target ? `${formatMinutes(target.minutes)} behind ${ordinal(target.rank)} place` : '');

export const daysLeftText = (n) => (n > 0 ? `${n} day${n === 1 ? '' : 's'} left` : 'Last day');
