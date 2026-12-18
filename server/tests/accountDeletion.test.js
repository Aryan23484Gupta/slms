/**
 * Self-service account deletion (Google Play requirement) against a real MongoDB.
 *
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/slms_test npm test
 *
 * The database named in MONGODB_URI_TEST is DROPPED at the start, so its name must contain "test".
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'deletion-test-jwt-secret-deletion-test-jwt';
process.env.QR_SECRET ||= 'deletion-test-qr-secret';
process.env.EMAIL_TRANSPORT = 'memory';
process.env.RATE_LIMIT_DISABLED = 'true';
const MONGO_URI = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/slms_test';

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
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - account deletion tests skipped`);

describe('Account deletion (MongoDB)', { skip: !available }, () => {
  let server;
  let base;
  let m;
  const S = {};

  async function call(method, path, { token, body, form } = {}) {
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
    const res = await fetch(`${base}/api${path}`, { method, headers, body: payload });
    return { status: res.status, body: await res.json() };
  }
  const get = (p, o) => call('GET', p, o);
  const post = (p, o) => call('POST', p, o);
  const patch = (p, o) => call('PATCH', p, o);

  before(async () => {
    if (!/test/i.test(new URL(MONGO_URI).pathname)) throw new Error('Refusing to drop a database whose name does not contain "test"');
    m = await import('../models/index.js');
    const db = await import('../config/db.js');
    await db.connectDB(MONGO_URI);
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
    await db.ensureGuardIndexes();
    const { seedLocations } = await import('../seeders/seed.js');
    await seedLocations();
    await m.User.create({ role: 'admin', name: 'Admin', email: 'admin@del.test', mobile: '9000000000', password: 'Admin@12345' });
    const { createApp } = await import('../app.js');
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const telangana = await m.State.findOne({ name: 'Telangana' });
    const hyd = await m.City.findOne({ state: telangana._id, name: 'Hyderabad' });

    S.adminToken = (await post('/auth/admin/login', { body: { identifier: 'admin@del.test', password: 'Admin@12345' } })).body.data.token;
    const lib = await post('/auth/librarian/signup', {
      form: { name: 'Owner One', email: 'owner@del.test', mobile: '9876500011', password: 'Library@123', confirmPassword: 'Library@123', libraryName: 'Delete Library', libraryAddress: 'Main Road', stateId: String(telangana._id), cityId: String(hyd._id), pincode: '500016', libraryContact: '04012345678' },
    });
    assert.equal(lib.status, 201, JSON.stringify(lib.body));
    S.lib = lib.body.data.library._id;
    S.ownerToken = lib.body.data.token;
    S.ownerId = lib.body.data.user._id;
    assert.equal((await patch(`/admin/libraries/${S.lib}/status`, { token: S.adminToken, body: { status: 'approved' } })).status, 200);
    const plan = await post('/memberships/plans', { token: S.ownerToken, body: { name: 'Monthly', durationDays: 30, price: 1000 } });
    S.plan = plan.body.data._id;

    const st = await post('/auth/student/signup', {
      form: { libraryId: S.lib, name: 'Student Gone', email: 'gone@del.test', mobile: '9870000001', password: 'Student@123', confirmPassword: 'Student@123' },
    });
    assert.equal(st.status, 201, JSON.stringify(st.body));
    S.studentId = st.body.data.user._id;
    S.studentToken = st.body.data.token;
    const req = await post('/me/membership/request', { token: S.studentToken, body: { planId: S.plan, method: 'cash' } });
    assert.equal(req.status, 201, JSON.stringify(req.body));
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  test('a wrong password or a missing DELETE confirmation is refused and nothing changes', async () => {
    const wrong = await post('/auth/me/delete', { token: S.studentToken, body: { password: 'Wrong@123', confirm: 'DELETE' } });
    assert.equal(wrong.status, 400);
    const noConfirm = await post('/auth/me/delete', { token: S.studentToken, body: { password: 'Student@123', confirm: 'yes' } });
    assert.ok([400, 422].includes(noConfirm.status), JSON.stringify(noConfirm.body));
    const user = await m.User.findById(S.studentId).lean();
    assert.equal(user.name, 'Student Gone');
    assert.equal(user.deletedAt, undefined);
  });

  test('a student deletes their account: personal details erased, signed out, cannot log in, can register again', async () => {
    const res = await post('/auth/me/delete', { token: S.studentToken, body: { password: 'Student@123', confirm: 'DELETE' } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.status, 'deleted');

    const user = await m.User.findById(S.studentId).lean();
    assert.equal(user.name, 'Deleted user');
    assert.match(user.email, /@deleted\.invalid$/);
    assert.notEqual(user.mobile, '9870000001');
    assert.match(user.mobile, /^0\d{9}$/);
    assert.equal(user.isActive, false);
    assert.ok(user.deletedAt);
    assert.equal(user.enrollment.status, 'removed');
    assert.equal(user.avatar, undefined);

    assert.equal((await get('/auth/me', { token: S.studentToken })).status, 401);
    const login = await post('/auth/student/login', { body: { libraryId: S.lib, identifier: 'gone@del.test', password: 'Student@123' } });
    assert.ok(login.status >= 400, JSON.stringify(login.body));

    const open = await m.StudentMembership.countDocuments({ student: S.studentId, status: { $in: ['pending', 'active', 'upcoming'] } });
    assert.equal(open, 0);

    // Same email and mobile can sign up again as a new student.
    const again = await post('/auth/student/signup', {
      form: { libraryId: S.lib, name: 'Student Back', email: 'gone@del.test', mobile: '9870000001', password: 'Student@123', confirmPassword: 'Student@123' },
    });
    assert.equal(again.status, 201, JSON.stringify(again.body));
  });

  test('a library owner gets a deletion request sent to the admin, and the library stays open', async () => {
    const res = await post('/auth/me/delete', { token: S.ownerToken, body: { password: 'Library@123', confirm: 'DELETE' } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.status, 'requested');
    const owner = await m.User.findById(S.ownerId).lean();
    assert.ok(owner.deletionRequestedAt);
    assert.equal(owner.name, 'Owner One');
    assert.equal((await get('/auth/me', { token: S.ownerToken })).status, 200);
    const admin = await m.User.findOne({ role: 'admin' }).lean();
    const note = await m.Notification.findOne({ recipient: admin._id, title: 'Account deletion request' }).lean();
    assert.ok(note, 'admin was notified');
  });

  test('the platform admin cannot delete itself', async () => {
    const res = await post('/auth/me/delete', { token: S.adminToken, body: { password: 'Admin@12345', confirm: 'DELETE' } });
    assert.equal(res.status, 403);
  });
});
