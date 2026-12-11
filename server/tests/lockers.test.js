/**
 * End-to-end tests for lockers (settings, requests, free with Full Day / Full Night) and for
 * memberships starting on the day their payment is confirmed (real MongoDB, real HTTP).
 *
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/slms_test npm test
 *
 * Uses its own database (<name>_lockers) which is DROPPED at the start.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'flow-test-jwt-secret-flow-test-jwt-secret';
process.env.QR_SECRET ||= 'flow-test-qr-secret';
process.env.EMAIL_TRANSPORT = 'memory';
process.env.VERIFY_BASE_URL = 'https://slms.example.test';
const BASE_URI = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/slms_test';
const MONGO_URI = (() => {
  const u = new URL(BASE_URI);
  u.pathname = `${u.pathname.replace(/\/$/, '') || '/slms_test'}_lockers`;
  return u.toString();
})();

async function mongoAvailable() {
  try {
    const conn = await mongoose.createConnection(MONGO_URI, { serverSelectionTimeoutMS: 2500 }).asPromise();
    await conn.close();
    return true;
  } catch {
    return false;
  }
}
const available = await mongoAvailable();
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - locker/start-date tests skipped`);

// Smallest valid PNG (1x1) - passes the server's magic-byte image check.
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe('Lockers and membership start dates (MongoDB)', { skip: !available }, () => {
  let server;
  let base;
  let m;
  const S = {};

  async function call(method, url, { token, body, form } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (form) {
      payload = new FormData();
      for (const [k, v] of Object.entries(form)) {
        if (v instanceof Blob) payload.append(k, v, 'shot.png');
        else payload.append(k, v);
      }
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${base}/api${url}`, { method, headers, body: payload });
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, body: data, type, headers: res.headers };
  }
  const get = (p, o) => call('GET', p, o);
  const post = (p, o) => call('POST', p, o);
  const put = (p, o) => call('PUT', p, o);
  const patch = (p, o) => call('PATCH', p, o);

  before(async () => {
    if (!/test/i.test(new URL(MONGO_URI).pathname)) throw new Error('Refusing to drop a database whose name does not contain "test"');
    const { connectDB } = await import('../config/db.js');
    await connectDB(MONGO_URI);
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
    const { seedLocations } = await import('../seeders/seed.js');
    await seedLocations();
    m = await import('../models/index.js');
    await m.User.create({ role: 'admin', name: 'Admin', email: 'admin@flow.test', mobile: '9000000001', password: 'Admin@12345' });
    const { createApp } = await import('../app.js');
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const tg = await m.State.findOne({ name: 'Telangana' });
    S.tg = String(tg._id);
    S.hyd = String((await m.City.findOne({ state: tg._id, name: 'Hyderabad' }))._id);

    const admin = await post('/auth/admin/login', { body: { identifier: 'admin@flow.test', password: 'Admin@12345' } });
    S.admin = admin.body.data.token;
    const lib = async (n, mobile) => {
      const res = await post('/auth/librarian/signup', {
        form: {
          name: `Owner ${n}`,
          email: `owner${n}@flow.test`,
          mobile,
          password: 'Library@123',
          confirmPassword: 'Library@123',
          libraryName: `Flow Library ${n}`,
          libraryAddress: 'Road 1',
          stateId: S.tg,
          cityId: S.hyd,
          pincode: '500016',
          libraryContact: '04012345678',
        },
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      await patch(`/admin/libraries/${res.body.data.library._id}/status`, { token: S.admin, body: { status: 'approved' } });
      return { id: res.body.data.library._id, code: res.body.data.library.code, token: res.body.data.token };
    };
    S.A = await lib('A', '9876501001');
    S.B = await lib('B', '9876501002');
    const student = async (libId, n, mobile) => {
      const res = await post('/auth/student/signup', { form: { libraryId: libId, name: `Student ${n}`, email: `s${n}@flow.test`, mobile, password: 'Student@123', confirmPassword: 'Student@123' } });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return { id: res.body.data.user._id, token: res.body.data.token };
    };
    S.s1 = await student(S.A.id, 1, '9876502001');
    S.s2 = await student(S.A.id, 2, '9876502002');
    S.s3 = await student(S.A.id, 3, '9876502003');
    S.s4 = await student(S.A.id, 4, '9876502004');
    S.s5 = await student(S.A.id, 5, '9876502005');
    const plan = async (lib, body) => (await post('/memberships/plans', { token: lib.token, body })).body.data._id;
    S.fullDay = await plan(S.A, { name: 'Monthly', durationDays: 30, price: 1500 });
    S.morning = await plan(S.A, { name: 'Morning', durationDays: 30, price: 800, accessRules: { fullDay: false, startTime: '06:00', endTime: '12:00' } });
    await put(`/libraries/${S.A.id}`, { token: S.A.token, body: { paymentSettings: { acceptUpi: true, upiId: 'locklib@okaxis' } } });
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  const tz = 'Asia/Kolkata';
  const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
  const today = () => dayKey(Date.now());
  const daysAgo = (n) => new Date(Date.now() - n * 86400000);

  test('cash: a librarian-assigned plan with payment due waits, and starts on the day the payment is confirmed', async () => {
    const r = await post('/memberships/assign', { token: S.A.token, body: { studentId: S.s1.id, planId: S.fullDay, paymentMethod: 'cash', paymentStatus: 'pending' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data.membership.status, 'pending', 'not active before the payment is received');
    assert.equal(r.body.data.payment.status, 'pending');
    const id = r.body.data.membership._id;
    // Pretend it was assigned three days ago.
    await m.StudentMembership.updateOne({ _id: id }, { $set: { startDate: daysAgo(3), endDate: daysAgo(-26), createdAt: daysAgo(3) } });
    const again = await post('/memberships/renew', { token: S.A.token, body: { studentId: S.s1.id, planId: S.fullDay, paymentMethod: 'cash' } });
    assert.equal(again.status, 409, 'no second plan while one waits for payment');

    const ok = await call('PATCH', `/payments/${r.body.data.payment._id}/confirm`, { token: S.A.token, body: { method: 'cash' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const mem = await m.StudentMembership.findById(id).lean();
    assert.equal(mem.status, 'active');
    assert.equal(dayKey(mem.startDate), today(), 'starts on the confirmation day');
    assert.equal(Math.round((mem.endDate - mem.startDate) / 86400000), 30, 'full 30 days from that day');
  });

  test('cash: a paid assignment is active at once (unchanged)', async () => {
    const r = await post('/memberships/assign', { token: S.A.token, body: { studentId: S.s2.id, planId: S.morning, paymentMethod: 'cash', paymentStatus: 'paid' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data.membership.status, 'active');
    assert.equal(dayKey(r.body.data.membership.startDate), today());
  });

  test('UPI: a student request verified days later starts on the verification day', async () => {
    const req = await post('/me/membership/request', { token: S.s3.token, body: { planId: S.fullDay, method: 'upi', utr: '512345678901', amount: 1500 } });
    assert.equal(req.status, 201, JSON.stringify(req.body));
    await m.StudentMembership.updateOne({ _id: req.body.data.membership._id }, { $set: { startDate: daysAgo(4), endDate: daysAgo(-25) } });
    const ok = await post(`/payments/${req.body.data.payment._id}/approve`, { token: S.A.token, body: {} });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const mem = await m.StudentMembership.findById(req.body.data.membership._id).lean();
    assert.equal(mem.status, 'active');
    assert.equal(dayKey(mem.startDate), today());
  });

  test('locker settings: owner sets the number of lockers and the price', async () => {
    const none = await post('/me/locker/request', { token: S.s1.token, body: {} });
    assert.equal(none.status, 400, 'no lockers configured yet');
    assert.equal((await put('/lockers/settings', { token: S.A.token, body: { total: -1 } })).status, 422);
    const ok = await put('/lockers/settings', { token: S.A.token, body: { total: 2, price: 200 } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await put('/lockers/settings', { token: S.B.token, body: { total: 5 } })).body.data.total, 5, 'each library has its own');
    const view = await get('/lockers', { token: S.A.token });
    assert.equal(view.body.data.settings.total, 2);
    assert.equal(view.body.data.settings.price, 200);
    assert.deepEqual(view.body.data.freeNumbers, [1, 2]);
    assert.equal((await get('/lockers', { token: S.s1.token })).status, 403, 'librarians only');
  });

  test('student with a full-day plan requests a locker and gets it free', async () => {
    const mine = await get('/me/locker', { token: S.s1.token });
    assert.equal(mine.body.data.enabled, true);
    assert.equal(mine.body.data.free, true);
    assert.equal(mine.body.data.price, 200);
    const r = await post('/me/locker/request', { token: S.s1.token, body: { note: 'For books' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await post('/me/locker/request', { token: S.s1.token, body: {} })).status, 409, 'one request at a time');
    const list = await get('/lockers', { token: S.A.token });
    assert.equal(list.body.data.pending.length, 1);
    assert.equal(list.body.data.pending[0].freeEligible, true);
    const ok = await post(`/lockers/${r.body.data._id}/approve`, { token: S.A.token, body: {} });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.data.lockerNumber, 1);
    assert.equal(ok.body.data.free, true);
    assert.equal(ok.body.data.amount, 0);
    assert.equal(ok.body.data.payment, undefined, 'no charge');
    const mem = await m.StudentMembership.findOne({ student: S.s1.id, status: 'active' }).lean();
    assert.equal(new Date(ok.body.data.validUntil).getTime(), mem.endDate.getTime(), 'valid while the membership lasts');
  });

  test('student without a full-day plan pays the locker price; lockers run out', async () => {
    const mine = await get('/me/locker', { token: S.s2.token });
    assert.equal(mine.body.data.free, false, 'morning plan is not full day');
    const r = await post('/me/locker/request', { token: S.s2.token, body: {} });
    assert.equal(r.status, 201);
    assert.equal((await post(`/lockers/${r.body.data._id}/approve`, { token: S.A.token, body: { lockerNumber: 1 } })).status, 409, 'locker 1 is taken');
    const ok = await post(`/lockers/${r.body.data._id}/approve`, { token: S.A.token, body: { paymentMethod: 'cash', paymentStatus: 'paid' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.data.lockerNumber, 2);
    assert.equal(ok.body.data.free, false);
    assert.equal(ok.body.data.amount, 200);
    const pay = await m.Payment.findById(ok.body.data.payment).lean();
    assert.equal(pay.amount, 200);
    assert.equal(pay.purpose, 'locker');
    assert.equal(pay.status, 'paid');

    // Student without a membership can still ask; all lockers are in use now.
    const r4 = await post('/me/locker/request', { token: S.s4.token, body: {} });
    assert.equal(r4.status, 201);
    assert.equal((await post(`/lockers/${r4.body.data._id}/approve`, { token: S.A.token, body: {} })).body.code, 'LOCKERS_FULL');
    assert.equal((await put('/lockers/settings', { token: S.A.token, body: { total: 1 } })).body.code, 'LOCKER_IN_USE', 'cannot shrink below a used locker');
    const rej = await post(`/lockers/${r4.body.data._id}/reject`, { token: S.A.token, body: { reason: 'All lockers full' } });
    assert.equal(rej.status, 200);
    assert.equal((await get('/me/locker', { token: S.s4.token })).body.data.last.status, 'rejected');
  });

  test('librarian releases a locker and assigns one directly; student can cancel a request', async () => {
    const view = await get('/lockers', { token: S.A.token });
    const second = view.body.data.active.find((l) => l.lockerNumber === 2);
    assert.equal((await post(`/lockers/${second._id}/release`, { token: S.A.token, body: { reason: 'Left' } })).status, 200);
    const direct = await post('/lockers/assign', { token: S.A.token, body: { studentId: S.s3.id, lockerNumber: 2 } });
    assert.equal(direct.status, 201, JSON.stringify(direct.body));
    assert.equal(direct.body.data.free, true, 's3 has a full-day plan');
    const r5 = await post('/me/locker/request', { token: S.s5.token, body: {} });
    assert.equal((await call('DELETE', `/me/locker/request/${r5.body.data._id}`, { token: S.s5.token })).status, 200);
    assert.equal((await get('/me/locker', { token: S.s5.token })).body.data.locker, null);
  });

  test('free lockers follow Full Day / Full Night shifts', async () => {
    const { membershipGetsFreeLocker } = await import('../services/lockers.js');
    const lib = await m.Library.findById(S.A.id);
    const fullNight = await m.Shift.create({ library: S.A.id, name: 'Full Night', startTime: '20:00', endTime: '06:00', capacity: 10, price: 900 });
    const morning = await m.Shift.create({ library: S.A.id, name: 'Morning', startTime: '06:00', endTime: '12:00', capacity: 10, price: 600 });
    const withShift = (s) => ({ shifts: [{ shift: s._id, name: s.name }], planSnapshot: { name: '1 month' } });
    assert.equal(await membershipGetsFreeLocker(lib, withShift(fullNight)), true, 'named Full Night');
    assert.equal(await membershipGetsFreeLocker(lib, withShift(morning)), false);
    // The librarian can pick the free shifts themselves.
    const ok = await put('/lockers/settings', { token: S.A.token, body: { freeShifts: [String(morning._id)] } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const lib2 = await m.Library.findById(S.A.id);
    assert.equal(await membershipGetsFreeLocker(lib2, withShift(morning)), true);
    assert.equal(await membershipGetsFreeLocker(lib2, withShift(fullNight)), false);
    assert.equal((await put('/lockers/settings', { token: S.A.token, body: { freeShifts: [String(new mongoose.Types.ObjectId())] } })).status, 400);
  });
});
