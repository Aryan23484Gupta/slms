/**
 * End-to-end tests for membership management, UPI/UTR payment verification, student removal,
 * ID cards and QR verification (real MongoDB, real HTTP).
 *
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/slms_test npm test
 *
 * Uses its own database (<name>_flows) which is DROPPED at the start.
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
  u.pathname = `${u.pathname.replace(/\/$/, '') || '/slms_test'}_flows`;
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
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - membership/payment workflow tests skipped`);

// Smallest valid PNG (1x1) - passes the server's magic-byte image check.
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe('Membership, UPI verification, removal and ID cards (MongoDB)', { skip: !available }, () => {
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
    S.sB = await student(S.B.id, 'B', '9876502009');
    const plan = async (lib, body) => (await post('/memberships/plans', { token: lib.token, body })).body.data._id;
    S.monthly = await plan(S.A, { name: 'Monthly', durationDays: 30, price: 1500, benefits: ['Wi-Fi', 'Locker'] });
    S.quarterly = await plan(S.A, { name: 'Quarterly', durationDays: 90, price: 3600 });
    S.weekly = await plan(S.A, { name: 'Weekly', durationDays: 7, price: 500 });
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  test('library owner configures UPI and payment methods (validated, owner-only)', async () => {
    const bad = await put(`/libraries/${S.A.id}`, { token: S.A.token, body: { paymentSettings: { upiId: 'not a upi' } } });
    assert.equal(bad.status, 422);
    const none = await put(`/libraries/${S.A.id}`, { token: S.A.token, body: { paymentSettings: { acceptCash: false, acceptUpi: false, acceptOnline: false } } });
    assert.equal(none.status, 422, 'at least one method must stay enabled');
    const other = await put(`/libraries/${S.A.id}`, { token: S.B.token, body: { paymentSettings: { upiId: 'evil@okaxis' } } });
    assert.equal(other.status, 403, "a librarian cannot edit another library's settings");

    // Before a UPI ID exists, UPI is not offered to students.
    const before = await get('/me/membership', { token: S.s1.token });
    assert.equal(before.body.data.paymentOptions.upi, false);
    const noUpi = await post('/me/membership/request', { token: S.s1.token, body: { planId: S.monthly, method: 'upi' } });
    assert.equal(noUpi.status, 400);
    assert.equal(noUpi.body.code, 'UPI_NOT_CONFIGURED');

    const ok = await put(`/libraries/${S.A.id}`, {
      token: S.A.token,
      body: { paymentSettings: { acceptUpi: true, upiId: 'flowlib@okaxis', upiPayeeName: 'Flow Library A', requireUpiScreenshot: false }, settings: { planChangePolicy: 'prorated' } },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    const mine = await get('/libraries/mine', { token: S.A.token });
    assert.equal(mine.body.data.paymentSettings.upiId, 'flowlib@okaxis');
    assert.equal(mine.body.data.isOwner, true);
    const pub = await get(`/libraries/${S.A.id}`);
    assert.equal(pub.body.data.payments.upi, true);
    assert.equal(JSON.stringify(pub.body.data).includes('flowlib@okaxis'), false, 'UPI ID is not on the public page');
  });

  test('student enrols with UPI: dynamic UPI link/QR, mandatory UTR, validation, duplicate detection', async () => {
    const me = await get('/me/membership', { token: S.s1.token });
    const plan = me.body.data.plans.find((p) => p._id === S.monthly);
    assert.deepEqual(plan.benefits, ['Wi-Fi', 'Locker']);
    assert.equal(me.body.data.paymentOptions.upiId, 'flowlib@okaxis');

    // The request form first shows the library UPI ID + QR for the exact plan price.
    const upiRes = await get(`/me/membership/upi?planId=${S.monthly}`, { token: S.s1.token });
    assert.equal(upiRes.status, 200, JSON.stringify(upiRes.body));
    const upi = upiRes.body.data;
    assert.equal(upi.upiId, 'flowlib@okaxis');
    assert.equal(upi.amount, 1500);
    assert.match(upi.link, /^upi:\/\/pay\?pa=flowlib@okaxis&pn=Flow%20Library%20A&am=1500\.00&cu=INR&tn=/);
    assert.match(upi.qr, /^data:image\/png;base64,/);
    assert.equal((await get(`/me/membership/upi?planId=${S.monthly}`, { token: S.A.token })).status, 403, 'students only');

    // UPI request = plan + UTR + amount in one call. Anything wrong refuses the whole request.
    const request = (body, token = S.s1.token) => post('/me/membership/request', { token, body: { planId: S.monthly, method: 'upi', ...body } });
    const nothingCreated = async () => assert.equal(await m.StudentMembership.countDocuments({ student: S.s1.id, status: 'pending' }), 0, 'no request was created');
    assert.equal((await request({ amount: 1500 })).status, 422, 'UTR is mandatory');
    assert.equal((await request({ utr: '', amount: 1500 })).status, 422);
    assert.equal((await request({ utr: '12345', amount: 1500 })).status, 422, 'too short');
    assert.equal((await request({ utr: '111111111111', amount: 1500 })).status, 422, 'repeated digits');
    assert.equal((await request({ utr: 'ABCDEFGHIJKL', amount: 1500 })).status, 422, 'needs digits');
    assert.equal((await request({ utr: '412345678901' })).status, 422, 'amount is mandatory');
    const wrongAmount = await request({ utr: '412345678901', amount: 1000 });
    assert.equal(wrongAmount.status, 422);
    assert.match(wrongAmount.body.message, /must match the membership price/);
    await nothingCreated();

    const req = await request({ utr: '4123 4567 8901', amount: 1500 });
    assert.equal(req.status, 201, JSON.stringify(req.body));
    S.pay1 = req.body.data.payment._id;
    S.mem1 = req.body.data.membership._id;
    assert.equal(req.body.data.membership.status, 'pending', 'membership stays pending until the librarian approves');
    assert.equal(req.body.data.payment.utr, '412345678901', 'UTR normalised');
    assert.equal(req.body.data.payment.status, 'pending', 'entering a UTR never marks the payment paid');
    assert.equal(req.body.data.payment.verification.status, 'submitted');
    assert.equal(req.body.data.payment.verification.submittedAmount, 1500);
    const stillPending = await get('/me/membership', { token: S.s1.token });
    assert.equal(stillPending.body.data.pendingRequest._id, S.mem1);
    assert.equal(stillPending.body.data.current, null);
    assert.equal((await request({ utr: '412345678902', amount: 1500 })).status, 409, 'one pending request at a time');
    const submit = (body, token = S.s1.token, id = S.pay1) => post(`/me/payments/${id}/utr`, { token, body });
    assert.equal((await submit({ utr: '412345678902', amount: 1500 })).status, 409, 'cannot resubmit while under review');
    assert.equal((await submit({ utr: '412345678902', amount: 1500 }, S.s2.token)).status, 404, 'another student cannot touch this payment');
    assert.equal((await post('/attendance/check-in', { token: S.A.token, body: { studentId: S.s1.id } })).body.code, 'MEMBERSHIP_INACTIVE');
    const cancelReq = await call('DELETE', `/me/membership/request/${S.mem1}`, { token: S.s1.token });
    assert.equal(cancelReq.status, 400, 'cannot withdraw a request whose payment is under review');

    // Duplicate UTR from another student is refused and creates nothing.
    const dup = await post('/me/membership/request', { token: S.s2.token, body: { planId: S.weekly, method: 'upi', utr: '412345678901', amount: 500 } });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.code, 'DUPLICATE_UTR');
    assert.equal(await m.StudentMembership.countDocuments({ student: S.s2.id }), 0);
    // Cash requests need no UTR.
    const cash = await post('/me/membership/request', { token: S.s3.token, body: { planId: S.weekly, method: 'cash' } });
    assert.equal(cash.status, 201, JSON.stringify(cash.body));
    assert.equal(cash.body.data.payment.method, 'cash');
    assert.equal((await call('DELETE', `/me/membership/request/${cash.body.data.membership._id}`, { token: S.s3.token })).status, 200);

    const notes = await get('/notifications', { token: S.A.token });
    assert.ok(notes.body.data.some((n) => n.type === 'payment_verification'), 'librarian is notified of the submission');
    assert.ok(notes.body.data.some((n) => n.type === 'membership_application'));
    const studentNotes = await get('/notifications', { token: S.s1.token });
    assert.ok(studentNotes.body.data.some((n) => n.type === 'payment_submitted'));
  });

  test('librarian rejects a UTR: membership stays pending, student notified and can resubmit (screenshot kept private)', async () => {
    const list = await get('/payments/verifications?status=submitted', { token: S.A.token });
    assert.equal(list.status, 200);
    assert.equal(list.body.data.length, 1);
    assert.equal(list.body.data[0].utr, '412345678901');
    assert.equal(list.body.data[0].student.membershipId, `${S.A.code}-0001`);
    assert.equal(list.body.data[0].membership.planSnapshot.name, 'Monthly');
    assert.equal((await get('/payments/verifications', { token: S.B.token })).body.data.length, 0, 'other libraries see nothing');
    assert.equal((await post(`/payments/${S.pay1}/reject`, { token: S.B.token, body: { reason: 'nope' } })).status, 404, 'library isolation');
    assert.equal((await post(`/payments/${S.pay1}/reject`, { token: S.A.token, body: {} })).status, 422, 'reason required');

    const rej = await post(`/payments/${S.pay1}/reject`, { token: S.A.token, body: { reason: 'No matching credit in bank statement' } });
    assert.equal(rej.status, 200, JSON.stringify(rej.body));
    assert.equal(rej.body.data.verification.status, 'rejected');
    assert.equal(rej.body.data.status, 'pending');
    assert.equal(rej.body.data.utr, undefined, 'rejected UTR detached');
    const me = await get('/me/membership', { token: S.s1.token });
    assert.equal(me.body.data.pendingRequest.payment.verification.status, 'rejected');
    assert.equal(me.body.data.pendingRequest.payment.verification.rejectionReason, 'No matching credit in bank statement');
    const n = await get('/notifications', { token: S.s1.token });
    assert.ok(n.body.data.some((x) => x.type === 'payment_rejected' && x.message.includes('No matching credit')));

    const same = await post(`/me/payments/${S.pay1}/utr`, { token: S.s1.token, body: { utr: '412345678901', amount: 1500 } });
    assert.equal(same.status, 409, 'the same rejected UTR cannot be resubmitted');
    assert.equal(same.body.code, 'UTR_REJECTED');

    // Resubmit with a screenshot (multipart).
    const re = await post(`/me/payments/${S.pay1}/utr`, { token: S.s1.token, form: { utr: '512345678901', amount: '1500', screenshot: new Blob([PNG_1PX], { type: 'image/png' }) } });
    assert.equal(re.status, 200, JSON.stringify(re.body));
    assert.equal(re.body.data.verification.status, 'submitted');
    assert.equal(re.body.data.verification.attempts, 2);
    const key = re.body.data.verification.screenshot;
    assert.match(key, /^payments\//);
    assert.equal((await fetch(`${base}/uploads/${key}`)).status, 404, 'screenshots are not publicly served');
    const shot = await get(`/payments/${S.pay1}/screenshot`, { token: S.A.token });
    assert.equal(shot.status, 200);
    assert.match(shot.type, /image\/png/);
    assert.equal((await get(`/payments/${S.pay1}/screenshot`, { token: S.s2.token })).status, 404, 'other students cannot open it');
    assert.equal((await get(`/payments/${S.pay1}/screenshot`, { token: S.B.token })).status, 404, 'other libraries cannot open it');
  });

  test('librarian approves: membership activated with validity, receipt issued, history recorded', async () => {
    const ok = await post(`/payments/${S.pay1}/approve`, { token: S.A.token, body: {} });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.data.payment.status, 'paid');
    assert.equal(ok.body.data.payment.verification.status, 'approved');
    assert.match(ok.body.data.payment.receiptNo, new RegExp(`^${S.A.code}-`));
    assert.equal(ok.body.data.membership.status, 'active');
    assert.equal((await post(`/payments/${S.pay1}/approve`, { token: S.A.token, body: {} })).status, 400, 'cannot approve twice');
    const me = await get('/me/membership', { token: S.s1.token });
    assert.equal(me.body.data.current._id, S.mem1);
    assert.ok(new Date(me.body.data.current.endDate) > new Date(Date.now() + 28 * 86400000));
    const history = await get('/me/history', { token: S.s1.token });
    const types = history.body.data.map((e) => e.type);
    for (const t of ['applied', 'payment_submitted', 'payment_rejected', 'activated', 'payment_approved']) assert.ok(types.includes(t), `history has ${t}`);
    const n = await get('/notifications', { token: S.s1.token });
    assert.ok(n.body.data.some((x) => x.type === 'payment_approved'));
    assert.ok(n.body.data.some((x) => x.type === 'membership_activated'));
    const check = await post('/attendance/check-in', { token: S.A.token, body: { studentId: S.s1.id } });
    assert.equal(check.status, 201, 'active member can enter');
    await post('/attendance/check-out', { token: S.A.token, body: { studentId: S.s1.id } });
    const v = await get('/payments/verifications?status=approved', { token: S.A.token });
    assert.equal(v.body.data[0].verification.reviewedBy.name, 'Owner A');
    assert.equal(v.body.summary.approved.count, 1);
  });

  test('plan change: preview shows old/new price and validity, prorated credit, history kept', async () => {
    assert.equal((await get(`/memberships/change-plan/preview?studentId=${S.s1.id}&planId=${S.monthly}`, { token: S.A.token })).status, 400, 'same plan');
    const preview = await get(`/memberships/change-plan/preview?studentId=${S.s1.id}&planId=${S.quarterly}`, { token: S.A.token });
    assert.equal(preview.status, 200, JSON.stringify(preview.body));
    const q = preview.body.data;
    assert.equal(q.type, 'upgrade');
    assert.equal(q.current.planName, 'Monthly');
    assert.equal(q.current.price, 1500);
    assert.equal(q.next.price, 3600);
    assert.equal(q.next.durationDays, 90);
    assert.equal(q.priceDifference, 2100);
    assert.equal(q.policy, 'prorated');
    assert.equal(q.credit, 1500, 'unused paid value credited (whole month left)');
    assert.equal(q.payable, 2100);
    assert.equal((await get(`/memberships/change-plan/preview?studentId=${S.s1.id}&planId=${S.quarterly}`, { token: S.B.token })).status, 404);

    const change = await post('/memberships/change-plan', { token: S.A.token, body: { studentId: S.s1.id, planId: S.quarterly, paymentMethod: 'cash', paymentStatus: 'paid', reason: 'Wants longer plan' } });
    assert.equal(change.status, 201, JSON.stringify(change.body));
    assert.equal(change.body.data.membership.type, 'upgrade');
    assert.equal(change.body.data.payment.amount, 2100);
    assert.equal(change.body.data.membership.change.fromPlanName, 'Monthly');
    const old = await m.StudentMembership.findById(S.mem1).lean();
    assert.equal(old.status, 'cancelled');
    assert.equal(old.cancelType, 'plan_change');
    const oldPay = await m.Payment.findById(S.pay1).lean();
    assert.equal(oldPay.status, 'paid', 'previous payment untouched');
    S.mem1b = change.body.data.membership._id;
    const prof = await get(`/students/${S.s1.id}`, { token: S.A.token });
    assert.equal(prof.body.data.memberships.length, 2);
    assert.ok(prof.body.data.history.some((e) => e.type === 'plan_changed' && e.details.from === 'Monthly' && e.details.to === 'Quarterly'));
    assert.ok((await get('/notifications', { token: S.s1.token })).body.data.some((x) => x.type === 'membership_changed'));

    // Full-price policy.
    await put(`/libraries/${S.A.id}`, { token: S.A.token, body: { settings: { planChangePolicy: 'full_price' } } });
    const fp = await get(`/memberships/change-plan/preview?studentId=${S.s1.id}&planId=${S.weekly}`, { token: S.A.token });
    assert.equal(fp.body.data.credit, 0);
    assert.equal(fp.body.data.payable, 500);
    assert.equal(fp.body.data.type, 'downgrade');
    await put(`/libraries/${S.A.id}`, { token: S.A.token, body: { settings: { planChangePolicy: 'prorated' } } });
  });

  test('cancel membership: reason required, records who/when, student notified, payments kept; then reactivate', async () => {
    assert.equal((await post(`/memberships/${S.mem1b}/cancel`, { token: S.A.token, body: {} })).status, 422, 'reason required');
    assert.equal((await post(`/memberships/${S.mem1b}/cancel`, { token: S.B.token, body: { reason: 'x x x' } })).status, 404, 'other library');
    const c = await post(`/memberships/${S.mem1b}/cancel`, { token: S.A.token, body: { reason: 'Moving out of city' } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    const rec = await m.StudentMembership.findById(S.mem1b).lean();
    assert.equal(rec.status, 'cancelled');
    assert.equal(rec.cancelReason, 'Moving out of city');
    assert.equal(String(rec.cancelledBy), String((await m.User.findOne({ email: 'ownera@flow.test' }))._id));
    assert.ok(rec.cancelledAt);
    const me = await get('/me/membership', { token: S.s1.token });
    assert.equal(me.body.data.summary.status, 'cancelled');
    assert.ok(me.body.data.cancelled.some((x) => x.reason === 'Moving out of city'));
    assert.ok((await get('/notifications', { token: S.s1.token })).body.data.some((x) => x.type === 'membership_cancelled'));
    assert.equal((await m.Payment.countDocuments({ student: S.s1.id, status: 'paid' })), 2, 'payments preserved');
    assert.equal((await post('/attendance/check-in', { token: S.A.token, body: { studentId: S.s1.id } })).body.code, 'MEMBERSHIP_INACTIVE');

    const opts = await get(`/memberships/${S.mem1b}/reactivation`, { token: S.A.token });
    assert.equal(opts.body.data.canResume, true);
    const plannedChange = await get(`/memberships/${S.mem1}/reactivation`, { token: S.A.token });
    assert.equal(plannedChange.body.data.canResume, false, 'a plan replaced by a change cannot be resumed');
    const r = await post(`/memberships/${S.mem1b}/reactivate`, { token: S.A.token, body: { mode: 'resume', reason: 'Changed mind' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.mode, 'resume');
    assert.equal(r.body.data.membership.status, 'active');
    assert.equal((await get('/me/membership', { token: S.s1.token })).body.data.summary.status, 'active');
    const ev = await get(`/students/${S.s1.id}/history`, { token: S.A.token });
    assert.ok(ev.body.data.some((e) => e.type === 'reactivated' && e.details.mode === 'resume'));
    assert.ok(ev.body.data.some((e) => e.type === 'cancelled' && e.reason === 'Moving out of city'));
  });

  test('reactivate an expired membership creates a new period and payment (old record untouched)', async () => {
    const assign = await post('/memberships/assign', { token: S.A.token, body: { studentId: S.s3.id, planId: S.weekly, paymentMethod: 'cash', paymentStatus: 'paid' } });
    assert.equal(assign.status, 201);
    const id = assign.body.data.membership._id;
    const past = new Date(Date.now() - 2 * 86400000);
    await m.StudentMembership.updateOne({ _id: id }, { $set: { startDate: new Date(past.getTime() - 7 * 86400000), endDate: past, status: 'expired' } });
    const { syncStudentMembership } = await import('../services/memberships.js');
    await syncStudentMembership(S.s3.id);
    const opts = await get(`/memberships/${id}/reactivation`, { token: S.A.token });
    assert.equal(opts.body.data.canResume, false);
    assert.equal(opts.body.data.canRenew, true);
    const r = await post(`/memberships/${id}/reactivate`, { token: S.A.token, body: { paymentMethod: 'cash', paymentStatus: 'pending' } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data.mode, 'renew');
    assert.equal(r.body.data.payment.status, 'pending');
    assert.equal(r.body.data.payment.amount, 500);
    assert.equal((await m.StudentMembership.findById(id).lean()).status, 'expired', 'old record kept as is');
    // With the payment still due, the new period waits and starts on the day the cash is confirmed.
    assert.equal(r.body.data.membership.status, 'pending');
    const confirmed = await patch(`/payments/${r.body.data.payment._id}/confirm`, { token: S.A.token, body: { method: 'cash' } });
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    assert.equal((await m.StudentMembership.findById(r.body.data.membership._id).lean()).status, 'active');
  });

  test('students list: search by name, phone, membership ID; filter by status', async () => {
    const byCode = await get(`/students?search=${S.A.code}-0002`, { token: S.A.token });
    assert.equal(byCode.body.data.length, 1);
    assert.equal(byCode.body.data[0].name, 'Student 2');
    assert.equal(byCode.body.data[0].membershipId, `${S.A.code}-0002`);
    assert.equal((await get('/students?search=9876502003', { token: S.A.token })).body.data[0].name, 'Student 3');
    assert.equal((await get('/students?membership=active', { token: S.A.token })).body.data.length, 2);
    assert.equal((await get('/students?membership=pending', { token: S.A.token })).body.data.length, 0);
    assert.equal((await get('/students?membership=cancelled', { token: S.A.token })).body.data.length, 0);
  });

  test('ID card: data, PNG/PDF downloads with a working QR, public verification reflects live status', async () => {
    const card = await get('/me/id-card', { token: S.s1.token });
    assert.equal(card.status, 200);
    const d = card.body.data;
    assert.equal(d.libraryName, 'Flow Library A');
    assert.equal(d.studentName, 'Student 1');
    assert.equal(d.mobile, '9876502001');
    assert.equal(d.membershipId, `${S.A.code}-0001`);
    assert.equal(d.status, 'active');
    assert.match(d.verifyUrl, /^https:\/\/slms\.example\.test\/verify\/[A-Za-z0-9_-]{32}$/);
    S.cardToken = d.verifyUrl.split('/').pop();
    assert.equal(d.verifyUrl.includes(S.s1.id), false, 'no database IDs or personal data in the QR');

    const png = await get('/me/id-card/download?format=png', { token: S.s1.token });
    assert.equal(png.status, 200);
    assert.match(png.type, /image\/png/);
    assert.match(png.headers.get('content-disposition'), /id-card-.*\.png/);
    // Decode the QR from the rendered card to prove it scans.
    const { loadImage, createCanvas } = await import('@napi-rs/canvas');
    const jsQR = (await import('jsqr')).default;
    const img = await loadImage(png.body);
    const canvas = createCanvas(img.width, img.height);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, img.width, img.height);
    const decoded = jsQR(pixels.data, img.width, img.height);
    assert.equal(decoded?.data, d.verifyUrl, 'QR on the downloaded PNG decodes to the verify URL');
    if (process.env.SAVE_TEST_ARTIFACTS) fs.writeFileSync(path.join(process.env.SAVE_TEST_ARTIFACTS, 'id-card.png'), png.body);

    const pdf = await get('/me/id-card/download?format=pdf', { token: S.s1.token });
    assert.equal(pdf.status, 200);
    assert.match(pdf.type, /pdf/);
    assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');
    if (process.env.SAVE_TEST_ARTIFACTS) fs.writeFileSync(path.join(process.env.SAVE_TEST_ARTIFACTS, 'id-card.pdf'), pdf.body);

    // Librarian can view/download, other libraries cannot.
    assert.equal((await get(`/students/${S.s1.id}/id-card`, { token: S.A.token })).body.data.verifyUrl, d.verifyUrl);
    assert.equal((await get(`/students/${S.s1.id}/id-card/download?format=pdf`, { token: S.A.token })).status, 200);
    assert.equal((await get(`/students/${S.s1.id}/id-card`, { token: S.B.token })).status, 404);

    // Verification is for librarians of the student's own library only.
    assert.equal((await get(`/verify/${S.cardToken}`)).status, 401, 'not public');
    assert.equal((await get(`/verify/${S.cardToken}`, { token: S.s1.token })).status, 403, 'a student cannot verify even their own card');
    assert.equal((await get(`/verify/${S.cardToken}`, { token: S.s3.token })).status, 403, "a student cannot verify another student's card");
    const otherLib = await get(`/verify/${S.cardToken}`, { token: S.B.token });
    assert.equal(otherLib.status, 404, "another library's librarian cannot verify it");
    assert.equal(otherLib.body.code, 'CARD_NOT_FOUND');
    const v = await get(`/verify/${S.cardToken}`, { token: S.A.token });
    assert.equal(v.status, 200);
    assert.equal(v.body.data.status, 'active');
    assert.equal(v.body.data.valid, true);
    assert.equal(v.body.data.libraryName, 'Flow Library A');
    assert.equal(v.body.data.studentName, 'Student 1');
    assert.equal(v.body.data.membershipId, `${S.A.code}-0001`);
    assert.ok(v.body.data.expiryDate);
    for (const secret of ['mobile', 'email', 'avatar', '_id', 'payments']) assert.equal(v.body.data[secret], undefined, `verification hides ${secret}`);
    assert.equal((await get('/verify/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', { token: S.A.token })).status, 404, 'guessed token');
    assert.equal((await get('/verify/short', { token: S.A.token })).status, 404);

    // Cancelling makes the same card verify as cancelled.
    const cur = await m.User.findById(S.s1.id).lean();
    await post(`/memberships/${cur.membership.membership}/cancel`, { token: S.A.token, body: { reason: 'Card test cancel' } });
    const v2 = await get(`/verify/${S.cardToken}`, { token: S.A.token });
    assert.equal(v2.body.data.status, 'cancelled');
    assert.equal(v2.body.data.valid, false);

    // Regenerating revokes old cards.
    const regen = await post(`/students/${S.s1.id}/id-card/regenerate`, { token: S.A.token });
    assert.equal(regen.status, 200);
    assert.equal((await get(`/verify/${S.cardToken}`, { token: S.A.token })).status, 404);
    S.cardToken = regen.body.data.verifyUrl.split('/').pop();
  });

  test('ID card QR at the desk: checks in/out while active, refused once expired, cancelled or from another library', async () => {
    const su = await post('/auth/student/signup', { form: { libraryId: S.A.id, name: 'Student 4', email: 's4@flow.test', mobile: '9876502004', password: 'Student@123', confirmPassword: 'Student@123' } });
    assert.equal(su.status, 201, JSON.stringify(su.body));
    const s4 = su.body.data.user._id;
    const card = async () => (await get(`/students/${s4}/id-card`, { token: S.A.token })).body.data.verifyUrl;
    const scan = (qrData, token = S.A.token, action) => post('/attendance/scan-qr', { token, body: { qrData, ...(action ? { action } : {}) } });

    // No membership yet: the card is not valid for entry.
    let url = await card();
    let r = await scan(url);
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'CARD_INVALID');

    const assign = await post('/memberships/assign', { token: S.A.token, body: { studentId: s4, planId: S.weekly, paymentMethod: 'cash', paymentStatus: 'paid' } });
    assert.equal(assign.status, 201, JSON.stringify(assign.body));
    url = await card();

    // Active: scanning the full verify URL checks in; scanning again at once is a duplicate.
    r = await scan(url);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data.action, 'check-in');
    assert.equal(r.body.data.source, 'id-card');
    assert.equal((await scan(url)).body.code, 'DUPLICATE_SCAN');
    // Another library's librarian cannot use it; unknown or replaced cards are refused.
    assert.equal((await scan(url, S.B.token)).body.code, 'WRONG_LIBRARY');
    assert.equal((await scan('https://slms.example.test/verify/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).body.code, 'CARD_INVALID');
    // The bare token works too (keyboard-wedge scanners, typed codes).
    r = await scan(url.split('/').pop(), S.A.token, 'check-out');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.action, 'check-out');
    assert.equal((await m.Attendance.countDocuments({ student: s4, method: 'qr', status: 'out' })), 1, 'visit recorded in attendance');

    // Expired while inside: check-out still allowed so the visit closes, entry refused afterwards.
    await m.Attendance.updateMany({ student: s4 }, { $set: { checkOut: new Date(Date.now() - 3600_000) } });
    r = await scan(url, S.A.token, 'check-in');
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const past = new Date(Date.now() - 60_000);
    await m.User.updateOne({ _id: s4 }, { $set: { 'membership.endDate': past } });
    await m.StudentMembership.updateMany({ student: s4, status: 'active' }, { $set: { endDate: past } });
    r = await scan(url, S.A.token, 'check-in');
    assert.equal(r.body.code, 'CARD_INVALID', 'expired card cannot be used to enter');
    assert.match(r.body.message, /expired/);
    r = await scan(url, S.A.token, 'check-out');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    await m.Attendance.updateMany({ student: s4 }, { $set: { checkOut: new Date(Date.now() - 3600_000) } });
    r = await scan(url);
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'CARD_INVALID');
    assert.equal(r.body.details?.cardStatus ?? 'expired', 'expired');
    // The librarian's verify page shows it as not valid.
    const v = await get(`/verify/${url.split('/').pop()}`, { token: S.A.token });
    assert.equal(v.status, 200);
    assert.equal(v.body.data.valid, false);
    assert.equal(v.body.data.status, 'expired');

    // The signed entry QR keeps working as before (separate code path).
    const entryQr = (await get('/me/qr', { token: S.s3.token })).body.data.payload;
    assert.ok(entryQr);
    assert.notEqual((await scan(entryQr)).body.code, 'CARD_INVALID');
  });

  test('remove student: confirmation reason, memberships end, access blocked, records kept, audit log', async () => {
    // s3 has a pending renewal + student 2 has a pending UPI request; remove student 2.
    assert.equal((await post(`/students/${S.s2.id}/remove`, { token: S.A.token, body: {} })).status, 422, 'reason required');
    assert.equal((await post(`/students/${S.s2.id}/remove`, { token: S.B.token, body: { reason: 'xxx' } })).status, 404, 'other library cannot remove');
    const assign = await post('/memberships/assign', { token: S.A.token, body: { studentId: S.sB.id, planId: S.monthly } });
    assert.equal(assign.status, 404, "cannot assign another library's student");

    // Give student 2 an active membership first (approve their pending UPI after a UTR).
    const r2 = await post('/me/membership/request', { token: S.s2.token, body: { planId: S.weekly, method: 'upi', utr: '612345678901', amount: 500 } });
    assert.equal(r2.status, 201, JSON.stringify(r2.body));
    S.pay2 = r2.body.data.payment._id;
    await post(`/payments/${S.pay2}/approve`, { token: S.A.token, body: {} });
    const s2card = (await get('/me/id-card', { token: S.s2.token })).body.data.verifyUrl.split('/').pop();
    assert.equal((await get(`/verify/${s2card}`, { token: S.A.token })).body.data.status, 'active');

    const rm = await post(`/students/${S.s2.id}/remove`, { token: S.A.token, body: { reason: 'Repeated rule violations' } });
    assert.equal(rm.status, 200, JSON.stringify(rm.body));
    assert.equal(rm.body.data.student.enrollment.status, 'removed');
    assert.equal(rm.body.data.cancelledMemberships, 1);
    assert.equal((await post(`/students/${S.s2.id}/remove`, { token: S.A.token, body: { reason: 'again' } })).status, 409);

    // Records kept (payments, the paid membership as cancelled history).
    assert.equal(await m.Payment.countDocuments({ student: S.s2.id }), 1);
    assert.equal((await m.Payment.findById(S.pay2).lean()).status, 'paid');
    assert.equal(await m.StudentMembership.countDocuments({ student: S.s2.id }), 1);
    // Access revoked: QR/check-in, ID card, every old session, and signing in again.
    assert.equal((await post('/attendance/check-in', { token: S.A.token, body: { studentId: S.s2.id } })).body.code, 'STUDENT_REMOVED');
    assert.equal((await get('/me/qr', { token: S.s2.token })).status, 401, 'old sessions are signed out');
    assert.equal((await post('/memberships/assign', { token: S.A.token, body: { studentId: S.s2.id, planId: S.weekly } })).body.code, 'STUDENT_REMOVED');
    assert.equal((await get(`/verify/${s2card}`, { token: S.A.token })).status, 404, 'printed ID card no longer verifies');
    const relogin = await post('/auth/student/login', { body: { libraryId: S.A.id, identifier: 's2@flow.test', password: 'Student@123' } });
    assert.equal(relogin.status, 403);
    assert.equal(relogin.body.code, 'STUDENT_REMOVED');
    const removedDoc = await m.User.findById(S.s2.id).select('+cardToken').lean();
    assert.equal(removedDoc.cardToken, undefined);
    assert.equal(removedDoc.referralCode, undefined);
    // Receipts stay available to the library.
    assert.equal((await get(`/payments/receipt/${S.pay2}`, { token: S.A.token })).status, 200);
    // Hidden from the default list, visible with the removed filter.
    assert.equal((await get('/students', { token: S.A.token })).body.data.some((s) => s._id === S.s2.id), false);
    assert.equal((await get('/students?enrollment=removed', { token: S.A.token })).body.data[0]._id, S.s2.id);
    const audit = await get('/audit-logs?action=student.remove', { token: S.A.token });
    assert.equal(audit.body.data.length, 1);
    assert.equal(audit.body.data[0].details.reason, 'Repeated rule violations');

    const restore = await post(`/students/${S.s2.id}/restore`, { token: S.A.token, body: {} });
    assert.equal(restore.status, 200);
    assert.equal(restore.body.data.enrollment.status, 'active');
    const back = await post('/auth/student/login', { body: { libraryId: S.A.id, identifier: 's2@flow.test', password: 'Student@123' } });
    assert.equal(back.status, 200, 'a restored student can sign in again');
    S.s2.token = back.body.data.token;
  });

  test('a removed student can register again as a new student; old records do not block it', async () => {
    const first = await post('/auth/student/signup', { form: { libraryId: S.A.id, name: 'Rejoin Student', email: 'rejoin@flow.test', mobile: '9876502090', password: 'Student@123', confirmPassword: 'Student@123' } });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    const oldId = first.body.data.user._id;
    const req1 = await post('/me/membership/request', { token: first.body.data.token, body: { planId: S.weekly, method: 'cash' } });
    assert.equal(req1.status, 201, JSON.stringify(req1.body));
    // Same email while still enrolled: refused.
    const dup = await post('/auth/student/signup', { form: { libraryId: S.A.id, name: 'Rejoin Twin', email: 'rejoin@flow.test', mobile: '9876502091', password: 'Student@123', confirmPassword: 'Student@123' } });
    assert.equal(dup.status, 409);

    const rm = await post(`/students/${oldId}/remove`, { token: S.A.token, body: { reason: 'Left the library' } });
    assert.equal(rm.status, 200, JSON.stringify(rm.body));
    assert.equal(rm.body.data.purged, true);
    // The pending request had a (never paid) payment record: both are kept as cancelled history so no
    // payment points at a deleted membership.
    assert.equal((await m.StudentMembership.findOne({ student: oldId }).lean()).status, 'cancelled');
    assert.equal((await m.Payment.findOne({ student: oldId }).lean()).status, 'cancelled');
    assert.equal(await m.Notification.countDocuments({ recipient: oldId, type: { $ne: 'student_removed' } }), 0);

    const again = await post('/auth/student/signup', { form: { libraryId: S.A.id, name: 'Rejoin Student', email: 'rejoin@flow.test', mobile: '9876502090', password: 'Student@456', confirmPassword: 'Student@456' } });
    assert.equal(again.status, 201, JSON.stringify(again.body));
    assert.notEqual(again.body.data.user._id, oldId, 'a brand-new student account');
    assert.notEqual(again.body.data.user.memberNo, first.body.data.user.memberNo);
    const login = await post('/auth/student/login', { body: { libraryId: S.A.id, identifier: 'rejoin@flow.test', password: 'Student@456' } });
    assert.equal(login.status, 200);
    assert.equal(login.body.data.user._id, again.body.data.user._id, 'login finds the new account, not the removed one');
    const fresh = await post('/me/membership/request', { token: again.body.data.token, body: { planId: S.weekly, method: 'cash' } });
    assert.equal(fresh.status, 201, 'old membership records do not block the new account');
    // The old account cannot be restored while the new one exists.
    const restore = await post(`/students/${oldId}/restore`, { token: S.A.token, body: {} });
    assert.equal(restore.status, 409);
    assert.equal(restore.body.code, 'REREGISTERED');
    // Another library's data is untouched.
    assert.ok((await m.User.countDocuments({ library: S.B.id, role: 'student' })) > 0);
    await post(`/students/${again.body.data.user._id}/remove`, { token: S.A.token, body: { reason: 'Test cleanup' } });
  });

  test('dashboard numbers come from real records', async () => {
    const d = await get('/reports/dashboard', { token: S.A.token });
    assert.equal(d.status, 200);
    const s = d.body.data.stats;
    assert.equal(s.totalStudents, await m.User.countDocuments({ library: S.A.id, role: 'student', 'enrollment.status': { $ne: 'removed' } }));
    assert.equal(s.approvedPayments, 2);
    assert.equal(s.pendingVerifications, 0);
    assert.ok(s.cancelledMemberships >= 2);
    assert.equal(s.pendingApplications, 0);
    assert.ok(s.totalRevenue >= 1500 + 2100 + 500);
    assert.ok(Array.isArray(d.body.data.recentPayments) && d.body.data.recentPayments.length > 0);
    assert.ok(Array.isArray(d.body.data.recentStudents));
    // The dashboard's recent lists are capped at 3.
    assert.ok(d.body.data.recentPayments.length <= 3);
    assert.ok(d.body.data.recentStudents.length <= 3);
    assert.ok(d.body.data.recentActivity.length <= 3);
  });

  test('total revenue breaks down by student and matches the dashboard', async () => {
    const d = await get('/reports/dashboard', { token: S.A.token });
    const r = await get('/reports/revenue/students', { token: S.A.token });
    assert.equal(r.status, 200);
    assert.ok(r.body.data.items.length > 0);
    assert.equal(r.body.data.total, d.body.data.stats.totalRevenue);
    const sum = r.body.data.items.reduce((acc, row) => acc + row.total, 0);
    assert.ok(Math.abs(sum - r.body.data.total) < 0.01);
    for (let i = 1; i < r.body.data.items.length; i += 1) assert.ok(r.body.data.items[i - 1].total >= r.body.data.items[i].total);

    const top = r.body.data.items[0];
    const one = await get(`/reports/revenue/students/${top.student._id}`, { token: S.A.token });
    assert.equal(one.status, 200);
    assert.equal(String(one.body.data.student._id), String(top.student._id));
    assert.equal(one.body.data.summary.total, top.total);
    assert.equal(one.body.data.summary.received, top.payments);
    assert.ok(one.body.data.payments.every((p) => p.amount >= 0));

    // Another library's librarian cannot read this student's payments.
    const other = await get(`/reports/revenue/students/${top.student._id}`, { token: S.B.token });
    assert.equal(other.status, 404);
    const missing = await get('/reports/revenue/students/000000000000000000000000', { token: S.A.token });
    assert.equal(missing.status, 404);
  });

  test('plan benefits are validated server-side', async () => {
    const bad = await post('/memberships/plans', { token: S.A.token, body: { name: 'X', durationDays: 1, price: 10, benefits: 'not-a-list' } });
    assert.equal(bad.status, 422);
  });
  test("announcement popup: today's new announcements show once per student, only for their library", async () => {
    const signup = await post('/auth/student/signup', { form: { libraryId: S.A.id, name: 'Popup Student', email: 'popup@flow.test', mobile: '9876502077', password: 'Student@123', confirmPassword: 'Student@123' } });
    assert.equal(signup.status, 201, JSON.stringify(signup.body));
    const me = signup.body.data.token;
    const other = (await post('/auth/student/signup', { form: { libraryId: S.A.id, name: 'Popup Two', email: 'popup2@flow.test', mobile: '9876502078', password: 'Student@123', confirmPassword: 'Student@123' } })).body.data.token;

    // Nothing posted since they joined.
    const empty = await get('/announcements/unseen', { token: me });
    assert.equal(empty.status, 200);
    assert.deepEqual(empty.body.data, []);

    await new Promise((r) => setTimeout(r, 20));
    const a1 = await post('/announcements', { token: S.A.token, body: { title: 'Holiday tomorrow', message: 'Library closed on Sunday.', type: 'holiday' } });
    const a2 = await post('/announcements', { token: S.A.token, body: { title: 'New Wi-Fi password', message: 'Ask at the desk.' } });
    assert.equal(a1.status, 201);
    assert.equal(a1.body.data.seenBy, undefined);
    await post('/announcements', { token: S.B.token, body: { title: 'Other library', message: 'Not for library A.' } });

    const unseen = await get('/announcements/unseen', { token: me });
    assert.deepEqual(unseen.body.data.map((a) => a.title), ['New Wi-Fi password', 'Holiday tomorrow']);
    assert.equal(unseen.body.data[0].seenBy, undefined);

    // Librarians and other roles cannot use the student popup endpoints.
    assert.equal((await get('/announcements/unseen', { token: S.A.token })).status, 403);
    assert.equal((await post('/announcements/seen', { token: me, body: { ids: [] } })).status, 422);
    assert.equal((await post('/announcements/seen', { token: me, body: { ids: ['nope'] } })).status, 422);

    const seen = await post('/announcements/seen', { token: me, body: { ids: unseen.body.data.map((a) => a._id) } });
    assert.equal(seen.status, 200);
    assert.equal(seen.body.data.updated, 2);
    assert.deepEqual((await get('/announcements/unseen', { token: me })).body.data, []);

    // Seen is tracked per student; the classmate still gets the popup.
    assert.equal((await get('/announcements/unseen', { token: other })).body.data.length, 2);
    // The regular list never exposes who has seen what.
    const list = await get('/announcements', { token: me });
    assert.ok(list.body.data.every((a) => a.seenBy === undefined));

    // A student of another library cannot mark library A's announcements.
    const cross = await post('/announcements/seen', { token: S.sB.token, body: { ids: [a1.body.data._id] } });
    assert.equal(cross.body.data.updated, 0);
  });

  test('announcements stay out of the bell and have their own unread count for students', async () => {
    const signup = await post('/auth/student/signup', { form: { libraryId: S.A.id, name: 'Icon Student', email: 'icon@flow.test', mobile: '9876502079', password: 'Student@123', confirmPassword: 'Student@123' } });
    assert.equal(signup.status, 201, JSON.stringify(signup.body));
    const me = signup.body.data.token;
    const bellBefore = (await get('/notifications/unread-count', { token: me })).body.data.unread;
    assert.equal((await get('/announcements/unread-count', { token: me })).body.data.unread, 0);

    await new Promise((r) => setTimeout(r, 20));
    const a1 = await post('/announcements', { token: S.A.token, body: { title: 'Icon test one', message: 'First.' } });
    const a2 = await post('/announcements', { token: S.A.token, body: { title: 'Icon test two', message: 'Second.', type: 'schedule_change' } });
    assert.equal(a1.status, 201);

    // The bell ignores them, the announcement icon counts them.
    assert.equal((await get('/notifications/unread-count', { token: me })).body.data.unread, bellBefore);
    const bell = await get('/notifications?limit=50', { token: me });
    assert.ok(!bell.body.data.some((n) => n.title.startsWith('Icon test')));
    assert.equal((await get('/announcements/unread-count', { token: me })).body.data.unread, 2);
    const dash = await get('/me/dashboard', { token: me });
    assert.ok(!(dash.body.data.notifications || []).some((n) => n.title.startsWith('Icon test')));

    const list = await get('/announcements', { token: me });
    assert.equal(list.body.unread, 2);
    assert.ok(list.body.data.filter((a) => a.title.startsWith('Icon test')).every((a) => a.isNew === true));
    assert.ok(list.body.data.every((a) => a.seenBy === undefined));

    // Librarians cannot use the student endpoints and do not get isNew flags.
    assert.equal((await get('/announcements/unread-count', { token: S.A.token })).status, 403);
    assert.equal((await post('/announcements/seen-all', { token: S.A.token })).status, 403);
    assert.ok((await get('/announcements', { token: S.A.token })).body.data.every((a) => a.isNew === undefined));

    const seen = await post('/announcements/seen-all', { token: me });
    assert.equal(seen.status, 200);
    assert.equal(seen.body.data.updated, 2);
    assert.equal((await get('/announcements/unread-count', { token: me })).body.data.unread, 0);
    // Opened in the list = the app-open popup does not show them again either.
    assert.deepEqual((await get('/announcements/unseen', { token: me })).body.data, []);

    // Deleting an announcement also removes its notifications.
    assert.ok((await m.Notification.countDocuments({ announcement: a2.body.data._id })) > 0);
    assert.equal((await call('DELETE', `/announcements/${a2.body.data._id}`, { token: S.A.token })).status, 200);
    assert.equal(await m.Notification.countDocuments({ announcement: a2.body.data._id }), 0);

    // Clearing the notification list removes the user's own bell notifications only.
    await m.Notification.create({ recipient: signup.body.data.user._id, type: 'system', title: 'Bell item', message: 'To clear.' });
    const cleared = await call('DELETE', '/notifications', { token: me });
    assert.equal(cleared.status, 200);
    assert.ok(cleared.body.data.deleted >= 1);
    assert.equal((await get('/notifications', { token: me })).body.data.length, 0);
    assert.equal(await m.Notification.countDocuments({ announcement: a1.body.data._id, recipient: signup.body.data.user._id }), 1);
  });
});
