/**
 * End-to-end tests for the joining date and the optional ID type (real MongoDB, real HTTP).
 *
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/slms_test npm test
 *
 * Uses its own database (<name>_joining) which is DROPPED at the start.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'flow-test-jwt-secret-flow-test-jwt-secret';
process.env.QR_SECRET ||= 'flow-test-qr-secret';
process.env.EMAIL_TRANSPORT = 'memory';
process.env.VERIFY_BASE_URL = 'https://slms.example.test';
const BASE_URI = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/slms_test';
const MONGO_URI = (() => {
  const u = new URL(BASE_URI);
  u.pathname = `${u.pathname.replace(/\/$/, '') || '/slms_test'}_joining`;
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
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - joining date tests skipped`);


describe('Joining date and ID type (MongoDB)', { skip: !available }, () => {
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
    const student = async (libId, n, mobile, extra = {}) => {
      const res = await post('/auth/student/signup', { form: { libraryId: libId, name: `Student ${n}`, email: `s${n}@flow.test`, mobile, ...extra, password: 'Student@123', confirmPassword: 'Student@123' } });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return { id: res.body.data.user._id, token: res.body.data.token };
    };
    S.signup = student;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const dayOf = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso));
  const register = (token, n, extra = {}) => post('/students', { token, body: { name: `Desk ${n}`, email: `desk${n}@flow.test`, mobile: `98765030${String(n).padStart(2, '0')}`, ...extra } });

  test('the ID type and number are optional at signup, and checked when given', async () => {
    const plain = await S.signup(S.A.id, 1, '9876502001');
    const saved = await m.User.findById(plain.id).lean();
    assert.equal(saved.idType, undefined);
    assert.equal(saved.studentId, undefined);
    assert.equal(dayOf(saved.joinedAt), today());

    const typed = await S.signup(S.A.id, 2, '9876502002', { idType: 'aadhaar', studentId: '1234 5678 9012' });
    assert.equal((await m.User.findById(typed.id).lean()).studentId, '123456789012');

    const typeOnly = await S.signup(S.A.id, 3, '9876502003', { idType: 'voter' });
    assert.equal((await m.User.findById(typeOnly.id).lean()).idType, 'voter');

    // The app already on phones sends a number without a type.
    const old = await S.signup(S.A.id, 4, '9876502004', { studentId: 'ROLL-7' });
    assert.equal((await m.User.findById(old.id).lean()).studentId, 'ROLL-7');

    const form = { libraryId: S.A.id, name: 'Bad', email: 'bad@flow.test', mobile: '9876502009', password: 'Student@123', confirmPassword: 'Student@123' };
    for (const extra of [{ idType: 'pan', studentId: '12345' }, { idType: 'aadhaar', studentId: '99' }, { idType: 'ration' }]) {
      const res = await post('/auth/student/signup', { form: { ...form, ...extra } });
      assert.equal(res.status, 422, JSON.stringify(res.body));
      assert.ok(['studentId', 'idType'].includes(res.body.errors[0].field));
    }
    assert.equal(await m.User.countDocuments({ email: 'bad@flow.test' }), 0);
    S.typed = typed;
  });

  test('students can change their own ID but not their joining date', async () => {
    const before = await m.User.findById(S.typed.id).lean();
    const res = await put('/auth/me', { token: S.typed.token, body: { idType: 'pan', studentId: 'abcde1234f', joiningDate: '2020-01-01' } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const now = await m.User.findById(S.typed.id).lean();
    assert.equal(now.studentId, 'ABCDE1234F');
    assert.equal(now.joinedAt.getTime(), before.joinedAt.getTime());
    const cleared = await put('/auth/me', { token: S.typed.token, body: { idType: '', studentId: '' } });
    assert.equal(cleared.status, 200);
    assert.equal((await m.User.findById(S.typed.id).lean()).idType, undefined);
  });

  test('the librarian sets the joining date when registering and later', async () => {
    const res = await register(S.A.token, 1, { joiningDate: '2024-04-01', idType: 'aadhaar', studentId: '123456789012' });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const s = res.body.data.student;
    assert.equal(dayOf(s.joinedAt), '2024-04-01');
    assert.equal(s.idTypeLabel, 'Aadhaar card');
    assert.equal(s.idNumberDisplay, 'XXXX XXXX 9012');

    const edit = await put(`/students/${s._id}`, { token: S.A.token, body: { joiningDate: '2023-12-15' } });
    assert.equal(edit.status, 200, JSON.stringify(edit.body));
    assert.equal(dayOf(edit.body.data.joinedAt), '2023-12-15');
    assert.equal(edit.body.data.studentId, '123456789012', 'other details stay');

    const newest = await get('/students?sort=joined', { token: S.A.token });
    assert.equal(newest.body.data[0]._id, s._id, 'sorted by joining date');

    // A joining date from before the account existed must not lower the attendance percentage.
    const profile = await get(`/students/${s._id}`, { token: S.A.token });
    assert.ok(profile.body.data.stats.last30Days.openDays <= 1);

    for (const joiningDate of ['2999-01-01', '1999-12-31', '2024-02-31', '01/04/2024']) {
      const bad = await put(`/students/${s._id}`, { token: S.A.token, body: { joiningDate } });
      assert.equal(bad.status, 422, joiningDate);
      assert.equal(bad.body.errors[0].field, 'joiningDate');
    }
    assert.equal((await put(`/students/${s._id}`, { token: S.B.token, body: { joiningDate: '2024-01-01' } })).status, 404, 'another library');
    assert.equal((await put(`/students/${s._id}`, { token: S.typed.token, body: { joiningDate: '2024-01-01' } })).status, 403, 'a student');
    const xlsx = await get('/students?format=xlsx', { token: S.A.token });
    assert.equal(xlsx.status, 200);
  });

  test('older accounts get their registration day as joining date', async () => {
    const { runPostIndexMigrations } = await import('../migrations/index.js');
    const id = new mongoose.Types.ObjectId(S.typed.id);
    const createdAt = new Date('2025-03-05T06:00:00Z');
    await mongoose.connection.db.collection('users').updateOne({ _id: id }, { $set: { createdAt }, $unset: { joinedAt: 1 } });
    await runPostIndexMigrations(mongoose.connection.db);
    assert.equal((await m.User.findById(id).lean()).joinedAt.getTime(), createdAt.getTime());
    await runPostIndexMigrations(mongoose.connection.db); // no-op the second time
    const kept = await m.User.findOne({ email: 'desk1@flow.test' }).lean();
    assert.equal(dayOf(kept.joinedAt), '2023-12-15');
  });
});
