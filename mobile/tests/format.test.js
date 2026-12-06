// Pure helpers shared by the app's screens. Run: npm test (in mobile/)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { dayDiff, durationLabel, formatClock, formatCurrency, formatDayKey, formatMinutes, initials, plural, rangeFor, todayKey, currentWeekday } from '../src/lib/format.js';

describe('formatting', () => {
  test('minutes become hours and minutes', () => {
    assert.equal(formatMinutes(0), '0m');
    assert.equal(formatMinutes(45), '45m');
    assert.equal(formatMinutes(60), '1h');
    assert.equal(formatMinutes(95), '1h 35m');
    assert.equal(formatMinutes(-5), '0m');
  });

  test('rupees use Indian digit grouping', () => {
    assert.equal(formatCurrency(152300), '₹1,52,300');
    assert.equal(formatCurrency(0), '₹0');
    assert.equal(formatCurrency(99.5), '₹99.5');
  });

  test('clock times, durations, plurals and initials', () => {
    assert.equal(formatClock('06:00'), '6:00 AM');
    assert.equal(formatClock('22:30'), '10:30 PM');
    assert.equal(formatClock('12:05'), '12:05 PM');
    assert.equal(formatClock('00:15'), '12:15 AM');
    assert.equal(durationLabel(30), '1 month');
    assert.equal(durationLabel(45), '45 days');
    assert.equal(plural(1, 'day'), '1 day');
    assert.equal(plural(3, 'day'), '3 days');
    assert.equal(initials('Aarav  Kumar Sharma'), 'AK');
  });

  test('day keys are formatted as calendar days', () => {
    assert.equal(formatDayKey('2026-11-29', { day: '2-digit', month: 'short' }), '29 Nov');
  });
});

describe('India calendar days (UTC+05:30)', () => {
  test('today key is YYYY-MM-DD', () => {
    assert.match(todayKey(), /^\d{4}-\d{2}-\d{2}$/);
    assert.notEqual(todayKey(-1), todayKey());
  });

  test('a session from 23:30 to 00:30 IST ends the next day', () => {
    assert.equal(dayDiff('2026-11-28T18:00:00Z', '2026-11-28T19:00:00Z'), 1);
    assert.equal(dayDiff('2026-11-28T05:00:00Z', '2026-11-28T12:00:00Z'), 0);
    assert.equal(dayDiff('2026-11-28T05:00:00Z', null), 0);
  });

  test('weekday is a number from 0 to 6', () => {
    const d = currentWeekday();
    assert.ok(Number.isInteger(d) && d >= 0 && d <= 6);
  });
});

describe('report date ranges', () => {
  // 2026-12-06 10:00 IST
  const now = Date.parse('2026-12-06T04:30:00Z');
  test('rolling presets include today', () => {
    assert.deepEqual(rangeFor('7d', now), { from: '2026-11-30', to: '2026-12-06' });
    assert.deepEqual(rangeFor('30d', now), { from: '2026-11-07', to: '2026-12-06' });
  });
  test('calendar months', () => {
    assert.deepEqual(rangeFor('month', now), { from: '2026-12-01', to: '2026-12-06' });
    assert.deepEqual(rangeFor('lastMonth', now), { from: '2026-11-01', to: '2026-11-30' });
    assert.deepEqual(rangeFor('lastMonth', Date.parse('2026-01-10T06:00:00Z')), { from: '2025-12-01', to: '2025-12-31' });
  });
});
