import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { daysLeftText, featuredBadges, goalMessage, holidayNote, ordinal, targetText, weekMessage } from '../src/lib/streaks.js';

describe('study streak wording', () => {
  test('ordinals', () => assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 102, 111].map(ordinal), ['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '102nd', '111th']));

  test('goal message', () => {
    assert.deepEqual(goalMessage({ minutes: 270, goalMinutes: 300, met: false }, 12), { title: '30m to go', text: 'Finish today to make it a 13-day streak.' });
    assert.equal(goalMessage({ minutes: 0, goalMinutes: 300, met: false }, 0).text, 'Reach your goal today to start a streak.');
    assert.deepEqual(goalMessage({ minutes: 310, goalMinutes: 300, met: true }, 1), { title: 'Goal done', text: 'That makes it 1 day in a row.' });
  });

  test('week against last week', () => {
    assert.equal(weekMessage({ minutes: 300, lastWeekMinutes: 165 }), '2h 15m more than these days last week');
    assert.equal(weekMessage({ minutes: 100, lastWeekMinutes: 160 }), '1h less than these days last week');
    assert.equal(weekMessage({ minutes: 0, lastWeekMinutes: 0 }), 'No study time yet this week');
  });

  test('holiday note only for holidays still to come', () => {
    const days = [{ date: '2026-12-21', status: 'holiday' }, { date: '2026-12-26', status: 'running' }, { date: '2026-12-27', status: 'holiday' }];
    assert.equal(holidayNote(days, '2026-12-26'), 'Sunday is a weekly holiday, so your streak is safe.');
    assert.equal(holidayNote(days, '2026-12-21'), 'Monday and Sunday are weekly holidays, so your streak is safe.');
    assert.equal(holidayNote(days.slice(0, 2), '2026-12-26'), '');
  });

  test('featured badges: earned first, always room for the next one', () => {
    const b = (key, earned, progress, target) => ({ key, earned, progress, target });
    const list = [b('a', true, 7, 7), b('b', true, 30, 30), b('c', true, 10, 10), b('d', true, 100, 100), b('e', false, 1, 10), b('f', false, 9, 10)];
    assert.deepEqual(featuredBadges(list).map((x) => x.key), ['d', 'b', 'c', 'f']);
    assert.deepEqual(featuredBadges(list.slice(0, 4)).map((x) => x.key), ['d', 'b', 'c', 'a']);
    assert.deepEqual(featuredBadges(list.slice(4)).map((x) => x.key), ['f', 'e']);
  });

  test('leaderboard texts', () => {
    assert.equal(targetText({ rank: 3, minutes: 69 }), '1h 9m behind 3rd place');
    assert.equal(targetText(null), '');
    assert.deepEqual([5, 1, 0].map(daysLeftText), ['5 days left', '1 day left', 'Last day']);
  });
});
