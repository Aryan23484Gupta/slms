/**
 * Offline QR scans: the librarian app saves scans while it has no internet and sends them later to
 * POST /attendance/sync. Real MongoDB, real HTTP. Uses its own database (<name>_offline), DROPPED first.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'offline-test-jwt-secret-offline-test-jwt';
process.env.QR_SECRET ||= 'offline-test-qr-secret';
process.env.EMAIL_TRANSPORT = 'memory';
const BASE_URI = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/slms_test';
const MONGO_URI = (() => {
  const u = new URL(BASE_URI);
  u.pathname = `${u.pathname.replace(/\/$/, '') || '/slms_test'}_offline`;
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
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - offline scan tests skipped`);

const MIN = 60_000;

describe('Offline QR scans synced later (MongoDB)', { skip: !available }, () => {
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
      for (const [k, v] of Object.entries(form)) payload.append(k, v);
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${base}/api${url}`, { method, headers, body: payload });
    return { status: res.status, body: await res.json() };
  }
  const get = (p, o) => call('GET', p, o);
  const post = (p, o) => call('POST', p, o);
  const patch = (p, o) => call('PATCH', p, o);
  const sync = (scans, token = S.A.token) => post('/attendance/sync', { token, body: { scans } });
  let n = 0;
  const scan = (qrData, minutesAgo, action) => ({ id: `scan_${Date.now()}_${(n += 1)}`, qrData, scannedAt: new Date(Date.now() - minutesAgo * MIN).toISOString(), ...(action ? { action } : {}) });

  before(async () => {
    if (!/test/i.test(new URL(MONGO_URI).pathname)) throw new Error('Refusing to drop a database whose name does not contain "test"');
    const { connectDB } = await import('../config/db.js');
    await connectDB(MONGO_URI);
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
    const { seedLocations } = await import('../seeders/seed.js');
    await seedLocations();
    m = await import('../models/index.js');
    await m.User.create({ role: 'admin', name: 'Admin', email: 'admin@offline.test', mobile: '9000000001', password: 'Admin@12345' });
    const { createApp } = await import('../app.js');
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const tg = await m.State.findOne({ name: 'Telangana' });
    const hyd = await m.City.findOne({ state: tg._id, name: 'Hyderabad' });
    const admin = (await post('/auth/admin/login', { body: { identifier: 'admin@offline.test', password: 'Admin@12345' } })).body.data.token;
    const lib = async (k, mobile) => {
      const res = await post('/auth/librarian/signup', {
        form: { name: `Owner ${k}`, email: `owner${k}@offline.test`, mobile, password: 'Library@123', confirmPassword: 'Library@123', libraryName: `Offline Library ${k}`, libraryAddress: 'Road 1', stateId: String(tg._id), cityId: String(hyd._id), pincode: '500016', libraryContact: '04012345678' },
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      await patch(`/admin/libraries/${res.body.data.library._id}/status`, { token: admin, body: { status: 'approved' } });
      return { id: res.body.data.library._id, token: res.body.data.token };
    };
    S.A = await lib('A', '9876511001');
    S.B = await lib('B', '9876511002');
    const plan = (await post('/memberships/plans', { token: S.A.token, body: { name: 'Monthly', durationDays: 30, price: 1500 } })).body.data._id;
    const student = async (k, mobile, member = true) => {
      const res = await post('/auth/student/signup', { form: { libraryId: S.A.id, name: `Student ${k}`, email: `s${k}@offline.test`, mobile, password: 'Student@123', confirmPassword: 'Student@123' } });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      const id = res.body.data.user._id;
      if (member) {
        const assign = await post('/memberships/assign', { token: S.A.token, body: { studentId: id, planId: plan, paymentMethod: 'cash', paymentStatus: 'paid' } });
        assert.equal(assign.status, 201, JSON.stringify(assign.body));
      }
      const qr = (await get('/me/qr', { token: res.body.data.token })).body.data.payload;
      return { id, qr };
    };
    S.s1 = await student(1, '9876512001');
    S.s2 = await student(2, '9876512002');
    S.s3 = await student(3, '9876512003', false);
    // Memberships assigned "now" start now; offline scans happen a little earlier, so move the start back.
    await m.StudentMembership.updateMany({}, { $set: { startDate: new Date(Date.now() - 2 * 86_400_000) } });
    await m.User.updateMany({ role: 'student', 'membership.startDate': { $exists: true } }, { $set: { 'membership.startDate': new Date(Date.now() - 2 * 86_400_000) } });
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  test('scans are recorded in scan order at their original times', async () => {
    // Sent out of order on purpose: the server sorts by scan time.
    const out = scan(S.s1.qr, 30);
    const inn = scan(S.s1.qr, 120);
    const res = await sync([out, inn]);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const [first, second] = res.body.data.results;
    assert.equal(first.id, inn.id);
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(first.action, 'check-in');
    assert.equal(first.student.name, 'Student 1');
    assert.equal(second.ok, true, JSON.stringify(second));
    assert.equal(second.action, 'check-out');
    const visit = await m.Attendance.findOne({ student: S.s1.id }).lean();
    assert.equal(visit.status, 'out');
    assert.equal(visit.method, 'qr');
    assert.equal(visit.checkIn.toISOString(), inn.scannedAt, 'check-in keeps the original scan time');
    assert.equal(visit.checkOut.toISOString(), out.scannedAt);
    assert.equal(visit.durationMinutes, 90);
  });

  test('a scan sent twice is recorded once (idempotent)', async () => {
    const inn = scan(S.s2.qr, 10, 'check-in');
    const a = await sync([inn]);
    assert.equal(a.body.data.results[0].ok, true, JSON.stringify(a.body));
    const b = await sync([inn]);
    assert.equal(b.status, 200);
    assert.equal(b.body.data.results[0].ok, true);
    assert.equal(b.body.data.results[0].duplicate, true);
    assert.equal(b.body.data.results[0].action, 'check-in');
    assert.equal(await m.Attendance.countDocuments({ student: S.s2.id }), 1);
    // The student is inside now: the roster says so.
    const roster = await get('/attendance/offline-roster', { token: S.A.token });
    assert.equal(roster.status, 200);
    const row = roster.body.data.students.find((s) => s._id === S.s2.id);
    assert.equal(row.inside, true);
    assert.equal(row.name, 'Student 2');
    assert.equal(roster.body.data.students.find((s) => s._id === S.s1.id).inside, false);
  });

  test('scans that break the rules come back as failed, with the student named', async () => {
    const noMembership = scan(S.s3.qr, 5);
    const tooOld = scan(S.s1.qr, 4 * 24 * 60);
    const junk = scan('hello', 5);
    const res = await sync([noMembership, tooOld, junk]);
    assert.equal(res.status, 200);
    const byId = Object.fromEntries(res.body.data.results.map((r) => [r.id, r]));
    assert.equal(byId[noMembership.id].ok, false);
    assert.equal(byId[noMembership.id].code, 'MEMBERSHIP_INACTIVE');
    assert.equal(byId[noMembership.id].student.name, 'Student 3');
    assert.equal(byId[tooOld.id].code, 'SCAN_TOO_OLD');
    assert.equal(byId[junk.id].code, 'INVALID_QR');
    assert.equal(await m.Attendance.countDocuments({ student: S.s3.id }), 0);
    // A failed scan is not retried into a success later: the same answer comes back.
    const again = await sync([noMembership]);
    assert.equal(again.body.data.results[0].code, 'MEMBERSHIP_INACTIVE');
    assert.equal(again.body.data.results[0].duplicate, true);
  });

  test('other libraries, bad input and students are refused', async () => {
    const res = await sync([scan(S.s1.qr, 5)], S.B.token);
    assert.equal(res.body.data.results[0].code, 'WRONG_LIBRARY');
    assert.equal((await sync([])).status, 422);
    assert.equal((await sync([{ id: 'x', qrData: S.s1.qr, scannedAt: new Date().toISOString() }])).status, 422, 'id too short');
    assert.equal((await sync([{ id: 'abcdefgh1', qrData: S.s1.qr, scannedAt: 'yesterday' }])).status, 422);
    const studentLogin = await post('/auth/student/login', { body: { libraryId: S.A.id, identifier: 's1@offline.test', password: 'Student@123' } });
    if (studentLogin.status === 200) assert.equal((await sync([scan(S.s1.qr, 1)], studentLogin.body.data.token)).status, 403);
  });

  test('an offline check-out older than the current visit is not applied to it', async () => {
    // s1 checks in live now; a check-out scanned offline 20 minutes ago must not close this visit.
    const live = await post('/attendance/scan-qr', { token: S.A.token, body: { qrData: S.s1.qr, action: 'check-in' } });
    assert.equal(live.status, 201, JSON.stringify(live.body));
    const res = await sync([scan(S.s1.qr, 20, 'check-out')]);
    assert.equal(res.body.data.results[0].ok, false);
    assert.equal(res.body.data.results[0].code, 'NOT_CHECKED_IN');
    assert.equal(await m.Attendance.countDocuments({ student: S.s1.id, status: 'in' }), 1);
    // A future scan time (phone clock ahead) is treated as now.
    const future = await sync([{ ...scan(S.s1.qr, 0, 'check-out'), scannedAt: new Date(Date.now() + 3 * 3_600_000).toISOString() }]);
    assert.equal(future.body.data.results[0].ok, true, JSON.stringify(future.body));
    const closed = await m.Attendance.findOne({ _id: live.body.data.attendance._id }).lean();
    assert.ok(closed.checkOut <= new Date(), 'never closed in the future');
  });
});
