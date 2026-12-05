// UPI/UTR helpers and membership history wording. Run: npm test (in mobile/)
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { eventSummary, normalizeUtr, paymentDisplayStatus, tokenFromScan, utrError } from '../src/lib/format.js';

describe('UPI payment status shown to users', () => {
  test('a UPI payment moves through awaiting, pending verification, rejected and approved', () => {
    assert.equal(paymentDisplayStatus({ status: 'pending', method: 'upi', verification: { status: 'awaiting_utr' } }), 'awaiting_payment');
    assert.equal(paymentDisplayStatus({ status: 'pending', method: 'upi', verification: { status: 'submitted' } }), 'pending_verification');
    assert.equal(paymentDisplayStatus({ status: 'pending', method: 'upi', verification: { status: 'rejected' } }), 'rejected');
    assert.equal(paymentDisplayStatus({ status: 'paid', method: 'upi', verification: { status: 'approved' } }), 'approved');
  });

  test('cash and refunded payments keep their own status', () => {
    assert.equal(paymentDisplayStatus({ status: 'pending', method: 'cash', verification: { status: 'not_required' } }), 'pending');
    assert.equal(paymentDisplayStatus({ status: 'refunded', method: 'upi', verification: { status: 'approved' } }), 'refunded');
    assert.equal(paymentDisplayStatus(null), null);
  });
});

describe('UTR validation (mirrors the server)', () => {
  test('normalises spaces, dashes and case', () => {
    assert.equal(normalizeUtr(' 4123-4567 8901 '), '412345678901');
    assert.equal(normalizeUtr('axisn1234567890'), 'AXISN1234567890');
  });

  test('accepts real-looking references and rejects others', () => {
    assert.equal(utrError('412345678901'), '');
    assert.equal(utrError('AXISN12345678901'), '');
    assert.match(utrError(''), /Enter the UTR/);
    assert.match(utrError('12345'), /12-22/);
    assert.match(utrError('ABCDEFGHIJKL1'), /6 digits/);
    assert.match(utrError('111111111111'), /real UTR/);
  });
});

describe('ID card QR tokens', () => {
  const token = 'abcdefghijklmnopqrstuvwxyzAB-_12';
  test('reads a token from a verify URL, a deep link or a bare token', () => {
    assert.equal(tokenFromScan(`https://library.example.com/verify/${token}`), token);
    assert.equal(tokenFromScan(`https://library.example.com/verify/${token}?x=1`), token);
    assert.equal(tokenFromScan(token), token);
  });
  test('ignores other QR codes', () => {
    assert.equal(tokenFromScan('SLMS1.abc.def'), null);
    assert.equal(tokenFromScan('https://example.com/verify/short'), null);
    assert.equal(tokenFromScan(''), null);
  });
});

describe('membership history wording', () => {
  test('plan change and rejection summaries', () => {
    assert.equal(
      eventSummary({ type: 'plan_changed', details: { from: 'Monthly', fromPrice: 800, to: 'Quarterly', toPrice: 2100, credit: 400, charged: 1700 } }),
      'Monthly (₹800) → Quarterly (₹2,100) · credit ₹400 · charged ₹1,700',
    );
    assert.equal(eventSummary({ type: 'payment_rejected', details: { utr: '412345678901', amount: 800 } }), 'UTR 412345678901 · ₹800');
    assert.equal(eventSummary({ type: 'cancelled', details: { plan: 'Monthly', cancelType: 'removal' } }), 'Monthly · student removed');
    assert.equal(eventSummary({ type: 'unknown' }), '');
  });
});
