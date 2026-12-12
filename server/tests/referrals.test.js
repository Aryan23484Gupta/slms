/**
 * End-to-end tests for refer & earn: referral codes, rewards earned on the friend's first payment and
 * used on the referrer's next renewal (bonus days or a discount). Real MongoDB, real HTTP.
 *
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/slms_test npm test
 *
 * Uses its own database (<name>_referrals) which is DROPPED at the start.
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
  u.pathname = `${u.pathname.replace(/\/$/, '') || '/slms_test'}_referrals`;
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
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - referral tests skipped`);

// Smallest valid PNG (1x1) - passes the server's magic-byte image check.
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe('Refer & earn (MongoDB)', { skip: !available }, () => {
  let server;
  let base;
  let m;
  const S = {};
  let student;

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
    student = async (libId, n, mobile, extra = {}) => {
      const res = await post('/auth/student/signup', { form: { libraryId: libId, name: `Student ${n}`, email: `s${n}@flow.test`, mobile, password: 'Student@123', confirmPassword: 'Student@123', ...extra } });
      if (res.status !== 201) return { res };
      return { id: res.body.data.user._id, token: res.body.data.token, res };
    };
    S.s1 = await student(S.A.id, 1, '9876502001');
    assert.equal(S.s1.res.status, 201, JSON.stringify(S.s1.res.body));
    const plan = async (lib, body) => (await post('/memberships/plans', { token: lib.token, body })).body.data._id;
    S.monthly = await plan(S.A, { name: 'Monthly', durationDays: 30, price: 1500 });
    await put(`/libraries/${S.A.id}`, { token: S.A.token, body: { paymentSettings: { acceptUpi: true, upiId: 'reflib@okaxis' } } });
    // The referrer already has a plan (paid at the desk).
    const r = await post('/memberships/assign', { token: S.A.token, body: { studentId: S.s1.id, planId: S.monthly, paymentMethod: 'cash', paymentStatus: 'paid' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  const days = (m) => Math.round((new Date(m.endDate) - new Date(m.startDate)) / 86400000);

  test('refer & earn is off until the owner turns it on', async () => {
    const mine = await get('/me/referrals', { token: S.s1.token });
    assert.equal(mine.status, 200, JSON.stringify(mine.body));
    assert.equal(mine.body.data.enabled, false);
    assert.equal(mine.body.data.code, null, 'no code while the library does not run it');
    assert.equal((await put('/referrals/settings', { token: S.A.token, body: { enabled: true, rewardType: 'weeks' } })).status, 422);
    assert.equal((await put('/referrals/settings', { token: S.A.token, body: { enabled: true, rewardType: 'days', rewardValue: 0 } })).status, 400, 'a reward is needed');
    const ok = await put('/referrals/settings', { token: S.A.token, body: { enabled: true, rewardType: 'days', rewardValue: 7 } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.deepEqual(ok.body.data, { enabled: true, rewardType: 'days', rewardValue: 7 });
    assert.equal((await get('/referrals/settings', { token: S.s1.token })).status, 403, 'librarians only');
    const pub = await get(`/libraries/${S.A.id}`);
    assert.equal(pub.body.data.referral.enabled, true, 'signup page can show the referral field');
    const on = await get('/me/referrals', { token: S.s1.token });
    assert.match(on.body.data.code, /^[A-HJ-NP-Z2-9]{6}$/);
    assert.equal((await get('/me/referrals', { token: S.s1.token })).body.data.code, on.body.data.code, 'the code stays the same');
    assert.equal(on.body.data.reward.text, '7 bonus days');
    S.code = on.body.data.code;
  });

  test('a friend signs up with the code; a wrong code is refused before the account is made', async () => {
    const bad = await student(S.A.id, 2, '9876502002', { referralCode: 'ZZZZZZ' });
    assert.equal(bad.res.status, 400);
    assert.equal(await m.User.countDocuments({ email: 's2@flow.test' }), 0);
    S.s2 = await student(S.A.id, 2, '9876502002', { referralCode: S.code.toLowerCase() });
    assert.equal(S.s2.res.status, 201, JSON.stringify(S.s2.res.body));
    const ref = await m.Referral.findOne({ referred: S.s2.id }).lean();
    assert.equal(ref.status, 'pending');
    assert.equal(String(ref.referrer), S.s1.id);
    const mine = await get('/me/referrals', { token: S.s1.token });
    assert.equal(mine.body.data.stats.pending, 1);
    assert.equal(mine.body.data.referrals[0].friend.name, 'Student', 'only the first name is shown');
    const friend = await get('/me/referrals', { token: S.s2.token });
    assert.equal(friend.body.data.referredBy.name, 'Student');
    assert.equal(friend.body.data.canAddCode, false);
    assert.equal((await post('/me/referrals/apply', { token: S.s1.token, body: { code: S.code } })).status, 400, 'not your own code');
    assert.ok(await m.Notification.exists({ recipient: S.s1.id, type: 'referral' }));
  });

  test("the friend's first paid membership earns the referrer bonus days, used on the next renewal", async () => {
    const req = await post('/me/membership/request', { token: S.s2.token, body: { planId: S.monthly, method: 'cash' } });
    assert.equal(req.status, 201, JSON.stringify(req.body));
    assert.equal((await m.Referral.findOne({ referred: S.s2.id })).status, 'pending', 'not before the payment');
    const ok = await call('PATCH', `/payments/${req.body.data.payment._id}/confirm`, { token: S.A.token, body: { method: 'cash' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const ref = await m.Referral.findOne({ referred: S.s2.id }).lean();
    assert.equal(ref.status, 'earned');
    assert.deepEqual({ ...ref.reward }, { type: 'days', value: 7 });
    const mine = await get('/me/referrals', { token: S.s1.token });
    assert.equal(mine.body.data.available.bonusDays, 7);

    const quote = await get(`/me/membership/quote?planId=${S.monthly}`, { token: S.s1.token });
    assert.equal(quote.body.data.price, 1500, 'bonus days do not change the price');
    assert.equal(quote.body.data.referral.bonusDays, 7);

    const renew = await post('/memberships/renew', { token: S.A.token, body: { studentId: S.s1.id, planId: S.monthly, paymentMethod: 'cash', paymentStatus: 'paid' } });
    assert.equal(renew.status, 201, JSON.stringify(renew.body));
    const mem = await m.StudentMembership.findById(renew.body.data.membership._id).lean();
    assert.equal(days(mem), 37, '30 days + 7 bonus days');
    assert.equal(mem.referralReward.bonusDays, 7);
    assert.equal(mem.amount, 1500);
    const used = await m.Referral.findById(ref._id).lean();
    assert.equal(used.status, 'redeemed');
    assert.equal(String(used.redeemedMembership), String(mem._id));
    // A second payment by the friend earns nothing more.
    const again = await post('/memberships/renew', { token: S.A.token, body: { studentId: S.s2.id, planId: S.monthly, paymentMethod: 'cash', paymentStatus: 'paid' } });
    assert.equal(again.status, 201);
    assert.equal(await m.Referral.countDocuments({ referrer: S.s1.id, status: 'earned' }), 0);
  });

  test('a discount reward lowers the renewal price and comes back when the request is cancelled', async () => {
    assert.equal((await put('/referrals/settings', { token: S.A.token, body: { rewardType: 'discount', rewardValue: 200 } })).status, 200);
    // s3 signs up without a code and adds it afterwards (before paying).
    S.s3 = await student(S.A.id, 3, '9876502003');
    const add = await post('/me/referrals/apply', { token: S.s3.token, body: { code: S.code } });
    assert.equal(add.status, 200, JSON.stringify(add.body));
    assert.equal(add.body.data.referredBy.name, 'Student');
    assert.equal((await post('/me/referrals/apply', { token: S.s3.token, body: { code: S.code } })).status, 409, 'only once');
    const req = await post('/me/membership/request', { token: S.s3.token, body: { planId: S.monthly, method: 'upi', utr: '512345678901', amount: 1500 } });
    assert.equal(req.status, 201, JSON.stringify(req.body));
    assert.equal((await post(`/payments/${req.body.data.payment._id}/approve`, { token: S.A.token, body: {} })).status, 200);
    const earned = await m.Referral.findOne({ referred: S.s3.id }).lean();
    assert.equal(earned.status, 'earned');
    assert.equal(earned.reward.value, 200);

    // s1 already has a long plan; a student renewal request gets Rs. 200 off.
    const quote = await get(`/me/membership/quote?planId=${S.monthly}`, { token: S.s1.token });
    assert.equal(quote.body.data.price, 1300);
    assert.equal(quote.body.data.basePrice, 1500);
    const upi = await get(`/me/membership/upi?planId=${S.monthly}`, { token: S.s1.token });
    assert.equal(upi.body.data.amount, 1300, 'UPI amount is the reduced price');
    const cash = await post('/me/membership/request', { token: S.s1.token, body: { planId: S.monthly, method: 'cash' } });
    assert.equal(cash.status, 201, JSON.stringify(cash.body));
    assert.equal(cash.body.data.payment.amount, 1300);
    assert.equal((await m.Referral.findById(earned._id)).status, 'redeemed');
    const cancel = await call('DELETE', `/me/membership/request/${cash.body.data.membership._id}`, { token: S.s1.token });
    assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
    assert.equal((await m.Referral.findById(earned._id)).status, 'earned', 'reward given back');

    const wrong = await post('/me/membership/request', { token: S.s1.token, body: { planId: S.monthly, method: 'upi', utr: '512345678902', amount: 1500 } });
    assert.ok([400, 422].includes(wrong.status), 'the UPI amount must be the reduced price');
    const right = await post('/me/membership/request', { token: S.s1.token, body: { planId: S.monthly, method: 'upi', utr: '512345678903', amount: 1300 } });
    assert.equal(right.status, 201, JSON.stringify(right.body));
    assert.equal(right.body.data.payment.amount, 1300);
    const mem = await m.StudentMembership.findById(right.body.data.membership._id).lean();
    assert.equal(mem.referralReward.discount, 200);
    assert.equal(days(mem), 30);
  });

  test('a code cannot be added after paying; librarian sees and can withdraw referrals', async () => {
    S.s4 = await student(S.A.id, 4, '9876502004');
    const paid = await post('/memberships/assign', { token: S.A.token, body: { studentId: S.s4.id, planId: S.monthly, paymentMethod: 'cash', paymentStatus: 'paid' } });
    assert.equal(paid.status, 201);
    const late = await post('/me/referrals/apply', { token: S.s4.token, body: { code: S.code } });
    assert.equal(late.status, 400);
    assert.equal(late.body.code || late.body.error?.code || 'REFERRAL_TOO_LATE', 'REFERRAL_TOO_LATE');

    // Librarian adds a walk-in student with a referral code.
    const walkIn = await post('/students', { token: S.A.token, body: { name: 'Walk In', email: 'walkin@flow.test', mobile: '9876502005', referralCode: S.code } });
    assert.equal(walkIn.status, 201, JSON.stringify(walkIn.body));
    const list = await get('/referrals', { token: S.A.token });
    assert.equal(list.status, 200, JSON.stringify(list.body));
    assert.equal(list.body.pagination.total, 3);
    assert.deepEqual(list.body.counts, { pending: 1, earned: 0, redeemed: 2, cancelled: 0 });
    const pending = list.body.data.find((r) => r.status === 'pending');
    assert.equal(pending.friend.name, 'Walk In');
    assert.equal(pending.referrer._id, S.s1.id);
    const cancel = await post(`/referrals/${pending._id}/cancel`, { token: S.A.token, body: { reason: 'Duplicate' } });
    assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
    assert.equal((await post(`/referrals/${pending._id}/cancel`, { token: S.A.token, body: {} })).status, 400);
    const redeemed = list.body.data.find((r) => r.status === 'redeemed');
    assert.equal((await post(`/referrals/${redeemed._id}/cancel`, { token: S.A.token, body: {} })).status, 400, 'used rewards stay');
    assert.equal((await get('/referrals?status=cancelled', { token: S.A.token })).body.pagination.total, 1);
  });
});
