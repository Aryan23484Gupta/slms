import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adLayout, telUrl, unitFor } from '../src/lib/adLayout.js';

const google = (slot) => ({ slot, units: { banner: { android: 'b-a', ios: 'b-i' }, native: { android: 'n-a', ios: 'n-i' } } });

test('no ads when the server says so (paid plan, ads off, not loaded)', () => {
  assert.deepEqual(adLayout(null), { main: null, bottom: null });
  assert.deepEqual(adLayout({ show: false, local: { _id: 1 }, google: google('banner') }), { main: null, bottom: null });
});

test('a running sponsor ad takes the main spot and Google moves to the bottom banner', () => {
  assert.deepEqual(adLayout({ show: true, local: { _id: 1 }, google: google('banner') }), { main: 'local', bottom: 'google' });
  assert.deepEqual(adLayout({ show: true, local: { _id: 1 }, google: null }), { main: 'local', bottom: null });
});

test('without a sponsor ad (Google only, or Both with the ad paused) Google fills the main and bottom spots', () => {
  assert.deepEqual(adLayout({ show: true, local: null, google: google('native') }), { main: 'google', bottom: 'google' });
});

test('when the two spots touch, Google fills only one, and still sits under a sponsor ad', () => {
  assert.deepEqual(adLayout({ show: true, local: null, google: google('native') }, { stacked: true }), { main: 'google', bottom: null });
  assert.deepEqual(adLayout({ show: true, local: { _id: 1 }, google: google('banner') }, { stacked: true }), { main: 'local', bottom: 'google' });
});

test('admin switched one Google ad type off: the other keeps its own place', () => {
  const only = (kind) => ({ slot: 'native', units: { banner: null, native: null, [kind]: { android: 'x', ios: 'y' } } });
  for (const stacked of [false, true]) {
    assert.deepEqual(adLayout({ show: true, local: null, google: only('banner') }, { stacked }), { main: null, bottom: 'google' });
    assert.deepEqual(adLayout({ show: true, local: null, google: only('native') }, { stacked }), { main: 'google', bottom: null });
  }
  assert.deepEqual(adLayout({ show: true, local: { _id: 1 }, google: only('native') }), { main: 'local', bottom: null });
});

test('unit IDs per platform and phone links', () => {
  const data = { google: google('native') };
  assert.equal(unitFor(data, 'native', 'android'), 'n-a');
  assert.equal(unitFor(data, 'banner', 'ios'), 'b-i');
  assert.equal(unitFor({}, 'banner', 'android'), null);
  assert.equal(telUrl('+91 98765-43210'), 'tel:+919876543210');
});

test('ad plan state for admin lists: free, paid until a date, expired', async () => {
  const { adPlanState } = await import('../src/lib/adLayout.js');
  const now = new Date('2026-12-16T12:00:00Z');
  assert.equal(adPlanState({}, now).state, 'free');
  assert.equal(adPlanState({ adPlan: { tier: 'free', paidUntil: '2027-01-01' } }, now).state, 'free');
  assert.equal(adPlanState({ adPlan: { tier: 'paid', paidUntil: '2027-01-01T18:29:59Z' } }, now).state, 'paid');
  assert.equal(adPlanState({ adPlan: { tier: 'paid', paidUntil: '2026-12-01T18:29:59Z' } }, now).state, 'expired');
  assert.equal(adPlanState({ adPlan: { tier: 'paid' } }, now).state, 'expired');
});
