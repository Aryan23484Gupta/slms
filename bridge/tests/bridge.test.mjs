import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batches, deviceLocalText, pendingPunches } from '../lib.mjs';

test('device local time text uses the wall clock fields', () => {
  assert.equal(deviceLocalText(new Date(2026, 11, 18, 9, 5, 7)), '2026-12-18 09:05:07');
  assert.equal(deviceLocalText('bad'), null);
});

test('only new, valid punches, oldest first', () => {
  const recs = [
    { deviceUserId: '12', recordTime: new Date(2026, 11, 18, 10, 0, 0) },
    { deviceUserId: '12', recordTime: new Date(2026, 11, 18, 8, 0, 0) },
    { deviceUserId: 'abc', recordTime: new Date(2026, 11, 18, 9, 0, 0) },
    { deviceUserId: '7', recordTime: new Date(2026, 11, 17, 23, 0, 0) },
  ];
  const out = pendingPunches(recs, '2026-12-17 23:00:00');
  assert.deepEqual(out.map((p) => p.time), ['2026-12-18 08:00:00', '2026-12-18 10:00:00']);
  assert.equal(pendingPunches(recs).length, 3);
});

test('batches of 500', () => {
  assert.deepEqual(batches(Array.from({ length: 1001 }, (_, i) => i)).map((b) => b.length), [500, 500, 1]);
});
