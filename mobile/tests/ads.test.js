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

test('without a sponsor ad Google takes the main spot as a native ad', () => {
  assert.deepEqual(adLayout({ show: true, local: null, google: google('native') }), { main: 'google', bottom: null });
});

test('unit IDs per platform and phone links', () => {
  const data = { google: google('native') };
  assert.equal(unitFor(data, 'native', 'android'), 'n-a');
  assert.equal(unitFor(data, 'banner', 'ios'), 'b-i');
  assert.equal(unitFor({}, 'banner', 'android'), null);
  assert.equal(telUrl('+91 98765-43210'), 'tel:+919876543210');
});
