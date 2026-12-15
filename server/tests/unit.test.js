/**
 * Unit + HTTP-level tests that do not need MongoDB.
 * Run: npm test   (or: node --test tests/unit.test.js)
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'unit-test-jwt-secret-unit-test-jwt-secret';
process.env.QR_SECRET ||= 'unit-test-qr-secret';
process.env.RAZORPAY_KEY_ID ||= 'rzp_test_unit';
process.env.RAZORPAY_KEY_SECRET ||= 'unit-key-secret';
process.env.RAZORPAY_WEBHOOK_SECRET ||= 'unit-webhook-secret';

const dates = await import('../utils/dates.js');
const { normalizePhone } = await import('../utils/http.js');
const { effectiveStatus, membershipWindow } = await import('../services/memberships.js');
const { buildQrPayload, parseQrPayload } = await import('../services/qr.js');
const { isLibraryOpen } = await import('../services/libraries.js');
const { openDaysInRange, attendancePercent } = await import('../services/stats.js');
const razorpay = await import('../services/razorpay.js');
const { tablePdf, tableXlsx, receiptPdf } = await import('../services/documents.js');
const { amountInWords, inr, receiptContent } = await import('../services/receipt.js');
const push = await import('../services/push.js');
const { createApp } = await import('../app.js');
const { signAuthToken } = await import('../utils/security.js');

const IST = 'Asia/Kolkata';
const oid = () => crypto.randomBytes(12).toString('hex');

describe('timezone-aware dates', () => {
  test('dateKey uses the library timezone, not UTC', () => {
    // 20:00 UTC on 28 Nov is 01:30 IST on 29 Nov
    assert.equal(dates.dateKey(new Date('2026-11-28T20:00:00Z'), IST), '2026-11-29');
    assert.equal(dates.dateKey(new Date('2026-11-28T18:29:59Z'), IST), '2026-11-28');
  });

  test('start and end of an IST day', () => {
    assert.equal(dates.startOfDay('2026-11-29', IST).toISOString(), '2026-11-28T18:30:00.000Z');
    assert.equal(dates.endOfDay('2026-11-29', IST).toISOString(), '2026-11-29T18:29:59.999Z');
  });

  test('day-key arithmetic across months and leap years', () => {
    assert.equal(dates.addDaysKey('2026-12-31', 1), '2027-01-01');
    assert.equal(dates.addDaysKey('2028-02-28', 1), '2028-02-29');
    assert.equal(dates.diffDaysKey('2026-11-01', '2026-12-01'), 30);
    assert.equal(dates.addMonthsKey('2026-11-15', -11), '2025-12-01');
  });

  test('weeks start on Monday', () => {
    const start = dates.weekStartKey('2026-11-29');
    assert.equal(dates.weekdayOfKey(start), 1);
    assert.ok(dates.diffDaysKey(start, '2026-11-29') <= 6);
  });

  test('overnight sessions keep their full duration', () => {
    const checkIn = dates.zonedTimeToUtc('2026-11-20', '22:30', IST);
    const checkOut = dates.zonedTimeToUtc('2026-11-21', '02:15', IST);
    assert.equal(dates.minutesBetween(checkIn, checkOut), 225);
    assert.equal(dates.dateKey(checkIn, IST), '2026-11-20'); // attributed to the check-in day
  });

  test('resolveRange clamps and orders the range', () => {
    const r = dates.resolveRange({ from: '2026-11-30', to: '2026-11-01' }, IST);
    assert.equal(r.from, '2026-11-01');
    assert.equal(r.to, '2026-11-30');
    const capped = dates.resolveRange({ from: '2020-01-01', to: '2026-11-30' }, IST, { maxDays: 31 });
    assert.equal(capped.from, '2026-10-31');
  });
});

describe('memberships', () => {
  test('a 30-day plan covers 30 calendar days inclusive', () => {
    const { startDate, endDate } = membershipWindow('2026-11-29', 30, IST);
    assert.equal(startDate.toISOString(), '2026-11-28T18:30:00.000Z');
    assert.equal(dates.dateKey(endDate, IST), '2026-12-28');
    assert.equal(endDate.toISOString(), '2026-12-28T18:29:59.999Z');
  });

  test('a renewal starts the instant after the previous plan ends', () => {
    const first = membershipWindow('2026-11-29', 30, IST);
    const nextKey = dates.dateKey(new Date(first.endDate.getTime() + 1), IST);
    assert.equal(nextKey, '2026-12-29');
    assert.equal(membershipWindow(nextKey, 30, IST).startDate.getTime(), first.endDate.getTime() + 1);
  });

  test('effective status', () => {
    const now = new Date('2026-11-29T06:00:00Z');
    const win = (s, e) => ({ status: 'active', startDate: new Date(s), endDate: new Date(e) });
    assert.equal(effectiveStatus(win('2026-11-01', '2026-12-01'), now), 'active');
    assert.equal(effectiveStatus(win('2026-12-01', '2026-12-31'), now), 'upcoming');
    assert.equal(effectiveStatus(win('2026-10-01', '2026-10-31'), now), 'expired');
    assert.equal(effectiveStatus({ ...win('2026-10-01', '2026-10-31'), status: 'pending' }, now), 'pending');
    assert.equal(effectiveStatus({ ...win('2026-11-01', '2026-12-01'), status: 'cancelled' }, now), 'cancelled');
  });
});

describe('QR codes', () => {
  const student = { _id: oid(), library: oid(), qrVersion: 3 };

  test('valid payloads round-trip and carry no secrets', () => {
    const payload = buildQrPayload(student);
    assert.match(payload, /^SLMS1\.[a-f0-9]{24}\.[a-f0-9]{24}\.3\.[\w-]{32}$/);
    assert.doesNotMatch(payload, /eyJ/); // no JWT inside
    assert.deepEqual(parseQrPayload(payload), { studentId: student._id, libraryId: student.library, version: 3 });
  });

  test('tampering is detected', () => {
    const payload = buildQrPayload(student);
    const parts = payload.split('.');
    assert.equal(parseQrPayload([parts[0], oid(), parts[2], parts[3], parts[4]].join('.')), null); // other student
    assert.equal(parseQrPayload([parts[0], parts[1], oid(), parts[3], parts[4]].join('.')), null); // other library
    assert.equal(parseQrPayload([parts[0], parts[1], parts[2], '4', parts[4]].join('.')), null); // version bump
    assert.equal(parseQrPayload(`${payload.slice(0, -1)}${payload.endsWith('A') ? 'B' : 'A'}`), null);
    assert.equal(parseQrPayload('hello world'), null);
    assert.equal(parseQrPayload(''), null);
  });
});

describe('opening hours', () => {
  const at = (key, hhmm) => dates.zonedTimeToUtc(key, hhmm, IST);
  const weekly = (day) => [0, 1, 2, 3, 4, 5, 6].map((d) => ({ day: d, isOpen: true, ...day }));
  // 2026-11-23 is a Monday
  test('normal day schedule', () => {
    const lib = { timezone: IST, schedule: weekly({ open: '06:00', close: '22:00' }) };
    assert.equal(isLibraryOpen(lib, at('2026-11-23', '05:59')), false);
    assert.equal(isLibraryOpen(lib, at('2026-11-23', '06:00')), true);
    assert.equal(isLibraryOpen(lib, at('2026-11-23', '21:59')), true);
    assert.equal(isLibraryOpen(lib, at('2026-11-23', '22:00')), false);
  });

  test('weekly holiday and 24x7', () => {
    const schedule = weekly({ open: '06:00', close: '22:00' }).map((d) => (d.day === 1 ? { ...d, isOpen: false } : d));
    assert.equal(isLibraryOpen({ timezone: IST, schedule }, at('2026-11-23', '10:00')), false);
    assert.equal(isLibraryOpen({ timezone: IST, schedule, is24x7: true }, at('2026-11-23', '03:00')), true);
  });

  test('hours past midnight', () => {
    const lib = { timezone: IST, schedule: weekly({ open: '20:00', close: '04:00' }) };
    assert.equal(isLibraryOpen(lib, at('2026-11-23', '23:00')), true);
    assert.equal(isLibraryOpen(lib, at('2026-11-24', '03:00')), true);
    assert.equal(isLibraryOpen(lib, at('2026-11-24', '05:00')), false);
  });

  test('attendance percentage counts only open days', () => {
    const schedule = weekly({ open: '06:00', close: '22:00' }).map((d) => (d.day === 0 ? { ...d, isOpen: false } : d));
    assert.equal(openDaysInRange({ schedule }, '2026-11-23', '2026-11-29'), 6); // Mon-Sun, Sunday closed
    assert.equal(openDaysInRange({ is24x7: true }, '2026-11-23', '2026-11-29'), 7);
    assert.equal(attendancePercent(3, 6), 50);
    assert.equal(attendancePercent(9, 6), 100);
    assert.equal(attendancePercent(0, 0), 0);
  });
});

describe('payments gateway signatures', () => {
  test('checkout signature', () => {
    const signature = crypto.createHmac('sha256', 'unit-key-secret').update('order_1|pay_1').digest('hex');
    assert.equal(razorpay.verifyCheckoutSignature({ orderId: 'order_1', paymentId: 'pay_1', signature }), true);
    assert.equal(razorpay.verifyCheckoutSignature({ orderId: 'order_1', paymentId: 'pay_2', signature }), false);
    assert.equal(razorpay.verifyCheckoutSignature({ orderId: 'order_1', paymentId: 'pay_1', signature: '' }), false);
  });

  test('webhook signature uses the raw body', () => {
    const body = Buffer.from(JSON.stringify({ event: 'payment.captured' }));
    const signature = crypto.createHmac('sha256', 'unit-webhook-secret').update(body).digest('hex');
    assert.equal(razorpay.verifyWebhookSignature(body, signature), true);
    assert.equal(razorpay.verifyWebhookSignature(Buffer.from(`${body} `), signature), false);
  });
});

describe('documents', () => {
  const columns = [
    { header: 'Name', key: 'name' },
    { header: 'Hours', key: 'hours' },
  ];
  const rows = Array.from({ length: 120 }, (_, i) => ({ name: `Student ${i}`, hours: i / 2 }));

  test('PDF report', () => {
    const pdf = tablePdf({ title: 'Report', subtitle: 'Range', libraryName: 'Lib', columns, rows, summary: [['Total', 120]] });
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
    assert.ok(pdf.length > 3000);
  });

  test('Excel report', async () => {
    const xlsx = await tableXlsx({ title: 'Report', columns, rows });
    assert.equal(xlsx.subarray(0, 2).toString(), 'PK');
  });

  test('payment receipt', () => {
    const pdf = receiptPdf({
      library: { name: 'Demo Library', address: 'Street 1', contactNumber: '0401234567', libraryId: 'LIB-TEST', timezone: IST },
      student: { name: 'Asha', memberNo: 7, mobile: '9876543210' },
      payment: { receiptNo: 'ABC-000001', amount: 1500, refundedAmount: 0, method: 'upi', status: 'paid', paidAt: new Date(), description: 'Monthly plan', reference: 'UPI123' },
      membership: { startDate: new Date(), endDate: new Date(Date.now() + 29 * 86_400_000) },
      locationText: 'Hyderabad, Telangana',
    });
    assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  });

  test('payment receipt: refunds, balance and non-membership payments', () => {
    const library = { name: 'Demo Library', address: 'Street 1', contactNumber: '0401234567', libraryId: 'LIB-TEST', timezone: IST };
    const student = { name: 'Asha', memberNo: 7, mobile: '9876543210' };
    const partial = receiptPdf({
      library,
      student,
      memberCode: 'HQ7K2M-0007',
      payment: { receiptNo: 'ABC-000002', amount: 1500, refundedAmount: 500, method: 'cash', status: 'partially_refunded', purpose: 'renewal', paidAt: new Date() },
      membership: { planSnapshot: { name: 'Monthly' }, startDate: new Date(), endDate: new Date(Date.now() + 29 * 86_400_000), shifts: [{ name: 'Morning', startTime: '06:00', endTime: '12:00', seatNumber: 'A-1' }] },
      termFee: 1500,
      settledAmount: 1000,
    });
    assert.equal(partial.subarray(0, 4).toString(), '%PDF');
    const locker = receiptPdf({ library, student, payment: { receiptNo: 'ABC-000003', amount: 200, refundedAmount: 200, method: 'upi', status: 'refunded', purpose: 'locker', description: 'Locker L-1', paidAt: new Date() } });
    assert.equal(locker.subarray(0, 4).toString(), '%PDF');
  });

  test('receipt amount in words uses the Indian system', () => {
    assert.equal(amountInWords(350), 'Rupees Three Hundred Fifty Only');
    assert.equal(amountInWords(125050.5), 'Rupees One Lakh Twenty Five Thousand Fifty and Fifty Paise Only');
    assert.equal(amountInWords(23400000), 'Rupees Two Crore Thirty Four Lakh Only');
    assert.equal(inr(150000), '₹1,50,000');
    assert.equal(inr(10.5), '₹10.50');
  });

  test('receipt content shows plan, seat, shift and balance', () => {
    const content = receiptContent({
      library: { name: 'Bit Brains Digital Library', address: 'Buxar', timezone: IST },
      student: { name: 'Satyam', mobile: '7856082823' },
      memberCode: 'KH7I8Y-0012',
      payment: { receiptNo: 'R-1', amount: 350, refundedAmount: 0, method: 'cash', status: 'paid', purpose: 'membership', paidAt: new Date() },
      membership: { planSnapshot: { name: 'Monthly plan' }, startDate: new Date(), endDate: new Date(), shifts: [{ name: 'Shift 4', startTime: '18:00', endTime: '22:00', seatNumber: 'SF-38' }] },
      termFee: 500,
      settledAmount: 350,
    });
    assert.equal(content.libraryInitials, 'BB');
    assert.equal(content.contactLine, '+91 78560 82823   ·   Member ID KH7I8Y-0012');
    assert.equal(content.itemTitle, 'Library membership fee');
    assert.match(content.itemLines[0], /Monthly plan {2}· {2}Seat SF-38 {2}· {2}Shift 4 {2}· {2}6:00 PM – 10:00 PM/);
    assert.equal(content.balance, 150);
    assert.equal(content.status, 'PAID');
  });
});

test('Indian mobile numbers are normalised', () => {
  assert.equal(normalizePhone('+91 98765 43210'), '9876543210');
  assert.equal(normalizePhone('09876543210'), '9876543210');
  assert.equal(normalizePhone('98765-43210'), '9876543210');
});

describe('mobile push notifications', () => {
  test('only Expo push tokens are accepted', () => {
    assert.ok(push.isValidPushToken('ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]'));
    assert.ok(push.isValidPushToken('ExpoPushToken[AbC_12-xyz789]'));
    for (const bad of ['', 'abc', 'ExponentPushToken[]', 'ExponentPushToken[has space here]', `ExponentPushToken[${'a'.repeat(300)}]`, null, 42]) {
      assert.equal(push.isValidPushToken(bad), false, String(bad));
    }
  });

  test('one message per device, linked back to its notification', () => {
    const [u1, u2, u3] = [oid(), oid(), oid()];
    const docs = [
      { _id: 'n1', recipient: u1, title: 'Plan expires soon', message: 'Renew by Friday', link: '/student/membership', type: 'membership_expiry' },
      { _id: 'n2', recipient: u2, title: 'Hello', message: 'World', type: 'system' },
      { _id: 'n3', recipient: u3, title: 'No device', message: '-', type: 'system' },
    ];
    const users = new Map([
      [u1, { pushTokens: [{ token: 'ExponentPushToken[aaaaaaaaaa]' }, { token: 'ExponentPushToken[bbbbbbbbbb]' }] }],
      [u2, { pushTokens: [{ token: 'ExponentPushToken[cccccccccc]' }] }],
    ]);
    const { messages, owners } = push.buildMessages(docs, users);
    assert.equal(messages.length, 3);
    assert.deepEqual(owners, ['n1', 'n1', 'n2']);
    assert.equal(messages[0].to, 'ExponentPushToken[aaaaaaaaaa]');
    assert.equal(messages[0].body, 'Renew by Friday');
    assert.deepEqual(messages[0].data, { notificationId: 'n1', link: '/student/membership', type: 'membership_expiry' });
    assert.equal(messages[2].data.link, null);
  });

  test('batch results report accepted messages and dead devices', async () => {
    let request;
    const fetchImpl = async (url, init) => {
      request = { url, init };
      return new Response(JSON.stringify({ data: [{ status: 'ok', id: 't1' }, { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } }, { status: 'error', details: { error: 'MessageRateExceeded' } }] }), { status: 200 });
    };
    const messages = ['a', 'b', 'c'].map((x) => ({ to: `ExponentPushToken[${x.repeat(10)}]`, title: 't', body: 'b' }));
    const result = await push.sendBatch(messages, { fetchImpl, accessToken: 'expo-access' });
    assert.equal(request.url, push.EXPO_PUSH_URL);
    assert.equal(request.init.headers.Authorization, 'Bearer expo-access');
    assert.equal(JSON.parse(request.init.body).length, 3);
    assert.deepEqual(result.accepted, [0]);
    assert.deepEqual(result.dead, ['ExponentPushToken[bbbbbbbbbb]']);

    const noToken = await push.sendBatch(messages.slice(0, 1), { fetchImpl, accessToken: '' });
    assert.ok(noToken);
    assert.equal(request.init.headers.Authorization, undefined);
    await assert.rejects(push.sendBatch(messages, { fetchImpl: async () => new Response('busy', { status: 503 }) }), /HTTP 503/);
  });

  test('push is off unless configured', async () => {
    assert.equal(push.isPushEnabled(), false);
    assert.deepEqual(await push.pushNotificationDocs([{ _id: 'n1', recipient: oid() }]), { sent: 0, failed: 0 });
  });
});

describe('HTTP layer (no database required)', () => {
  let server;
  let base;
  before(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => server.close());

  const call = async (path, opts = {}) => {
    const res = await fetch(`${base}${path}`, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      body: opts.body && typeof opts.body !== 'string' ? JSON.stringify(opts.body) : opts.body,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      /* not json */
    }
    return { status: res.status, headers: res.headers, json, text };
  };

  test('health and security headers', async () => {
    const res = await call('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.json.status, 'ok');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-powered-by'), null);
  });

  test('CORS only allows configured origins', async () => {
    const ok = await call('/api/health', { headers: { Origin: 'http://localhost:5173' } });
    assert.equal(ok.headers.get('access-control-allow-origin'), 'http://localhost:5173');
    const bad = await call('/api/health', { headers: { Origin: 'https://evil.example' } });
    assert.equal(bad.headers.get('access-control-allow-origin'), null);
  });

  test('private routes require a valid token', async () => {
    for (const path of ['/api/students', '/api/reports/dashboard', '/api/me/dashboard', '/api/admin/stats', '/api/auth/me']) {
      const res = await call(path);
      assert.equal(res.status, 401, path);
      assert.equal(res.json.success, false);
    }
    const forged = await call('/api/students', { headers: { Authorization: 'Bearer not-a-token' } });
    assert.equal(forged.status, 401);
    const wrongSecret = await call('/api/students', { headers: { Authorization: `Bearer ${(await import('jsonwebtoken')).default.sign({ sub: oid(), role: 'admin' }, 'other-secret')}` } });
    assert.equal(wrongSecret.status, 401);
  });

  test('librarian login is mounted under the /api prefix', async () => {
    const apiRoute = await call('/api/auth/librarian/login', { method: 'POST', body: {} });
    assert.equal(apiRoute.status, 422, 'the login route responds with its input validation error');
    const missingApiPrefix = await call('/auth/librarian/login', { method: 'POST', body: {} });
    assert.equal(missingApiPrefix.status, 404, 'the root-level path is not registered');
  });

  test('mobile device registration needs a signed-in user', async () => {
    const res = await call('/api/auth/push-token', { method: 'POST', body: { token: 'ExponentPushToken[xxxxxxxxxxxx]', platform: 'android' } });
    assert.equal(res.status, 401);
    const removal = await call('/api/auth/push-token', { method: 'DELETE', body: { token: 'ExponentPushToken[xxxxxxxxxxxx]' } });
    assert.equal(removal.status, 401);
  });

  test('public config says whether mobile push is available', async () => {
    const res = await call('/api/config');
    assert.equal(res.status, 200);
    assert.equal(res.json.data.integrations.push, false);
  });

  test('location endpoints explain when the database is unavailable', async () => {
    const states = await call('/api/locations/states?country=IN');
    assert.equal(states.status, 503);
    assert.equal(states.json.code, 'LOCATION_DATA_UNAVAILABLE');
    const invalidState = await call('/api/locations/cities/not-a-state-id');
    assert.equal(invalidState.status, 422);
  });

  test('tokens are signed with the configured secret and carry role + library', () => {
    const token = signAuthToken({ _id: oid(), role: 'student', library: oid(), tokenVersion: 2 });
    const [, payload] = token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
    assert.equal(claims.role, 'student');
    assert.equal(claims.v, 2);
    assert.equal(claims.iss, 'slms');
    assert.ok(claims.exp > claims.iat);
  });

  test('signup validation reports every invalid field', async () => {
    const res = await call('/api/auth/librarian/signup', {
      method: 'POST',
      body: { name: '', email: 'not-an-email', mobile: '12345', password: 'short', confirmPassword: 'x', libraryName: '', libraryAddress: '', stateId: 'x', cityId: 'y', pincode: '012345', libraryContact: '1' },
    });
    assert.equal(res.status, 422);
    const fields = res.json.errors.map((e) => e.field);
    for (const f of ['name', 'email', 'mobile', 'password', 'confirmPassword', 'libraryName', 'libraryAddress', 'stateId', 'cityId', 'pincode', 'libraryContact']) assert.ok(fields.includes(f), f);
  });

  test('student login requires a library', async () => {
    const res = await call('/api/auth/student/login', { method: 'POST', body: { identifier: 'a@b.co', password: 'x' } });
    assert.equal(res.status, 422);
    assert.equal(res.json.errors[0].field, 'libraryId');
  });

  test('password rules', async () => {
    const res = await call('/api/auth/reset-password', { method: 'POST', body: { token: 'a'.repeat(64), password: 'onlyletters', confirmPassword: 'onlyletters' } });
    assert.equal(res.status, 422);
    assert.match(res.json.message, /number/);
  });

  test('library search validates filters', async () => {
    const res = await call('/api/libraries?stateId=bad&pincode=ab');
    assert.equal(res.status, 422);
  });

  test('unknown routes and bad JSON', async () => {
    assert.equal((await call('/api/does-not-exist')).status, 404);
    const bad = await call('/api/auth/librarian/login', { method: 'POST', body: '{"identifier":' });
    assert.equal(bad.status, 400);
  });

  test('payment webhook rejects unsigned calls', async () => {
    const res = await call('/api/payments/gateway/webhook', { method: 'POST', body: { event: 'payment.captured' }, headers: { 'X-Razorpay-Signature': 'bogus' } });
    assert.equal(res.status, 400);
  });
});

describe('keep-alive', () => {
  test('URL comes from KEEP_ALIVE_URL or Render, and can be turned off', async () => {
    const { keepAliveUrl, keepAliveMinutes, pingOnce } = await import('../services/keepAlive.js');
    assert.equal(keepAliveUrl({}), null);
    assert.equal(keepAliveUrl({ RENDER_EXTERNAL_URL: 'https://slms.onrender.com/' }), 'https://slms.onrender.com/api/health');
    assert.equal(keepAliveUrl({ RENDER_EXTERNAL_URL: 'https://a.onrender.com', KEEP_ALIVE_URL: 'https://b.example/ping' }), 'https://b.example/ping');
    assert.equal(keepAliveUrl({ RENDER_EXTERNAL_URL: 'https://a.onrender.com', KEEP_ALIVE: 'false' }), null);
    assert.equal(keepAliveMinutes({}), 10);
    assert.equal(keepAliveMinutes({ KEEP_ALIVE_MINUTES: '30' }), 14, 'never longer than Render sleep time');
    const ok = await pingOnce('https://x.test/api/health', async () => ({ ok: true, status: 200 }));
    assert.equal(ok.ok, true);
    const fail = await pingOnce('https://x.test/api/health', async () => {
      throw new Error('down');
    });
    assert.equal(fail.ok, false);
  });
});
