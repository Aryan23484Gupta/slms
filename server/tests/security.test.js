/**
 * Security, authorization (IDOR), input-validation and concurrency tests against a real MongoDB.
 *
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/slms_test npm test
 *
 * The database named in MONGODB_URI_TEST is DROPPED at the start, so its name must contain "test".
 * Rate limiting is switched ON in this file (it is off in the other suites) to test login lockout.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'security-test-jwt-secret-security-test-jwt';
process.env.QR_SECRET ||= 'security-test-qr-secret';
process.env.EMAIL_TRANSPORT = 'memory';
process.env.RATE_LIMIT_DISABLED = 'false';
process.env.RATE_LIMIT_LOGIN_MAX = '1000'; // per-IP limit out of the way: every request here comes from 127.0.0.1
process.env.RATE_LIMIT_ACCOUNT_LOGIN_MAX = '5';
process.env.RATE_LIMIT_API_MAX = '100000';
process.env.RATE_LIMIT_AUTH_MAX = '1000';
process.env.RATE_LIMIT_UPLOAD_MAX = '1000';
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
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - security tests skipped`);

describe('Security, authorization and concurrency (MongoDB)', { skip: !available }, () => {
  let server;
  let base;
  let m;
  let db;
  const S = {};

  async function call(method, path, { token, body, form, raw, headers: extra = {} } = {}) {
    const headers = { ...extra };
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (form) {
      payload = new FormData();
      for (const [k, v] of Object.entries(form)) payload.append(k, v);
    } else if (raw !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = raw;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${base}/api${path}`, { method, headers, body: payload });
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, body: data, headers: res.headers };
  }
  const get = (p, o) => call('GET', p, o);
  const post = (p, o) => call('POST', p, o);
  const put = (p, o) => call('PUT', p, o);
  const patch = (p, o) => call('PATCH', p, o);
  const del = (p, o) => call('DELETE', p, o);

  const librarianForm = (n, overrides = {}) => ({
    name: `Librarian ${n}`,
    email: `lib${n}@sec.test`,
    mobile: `98765000${n}${n}`,
    password: 'Library@123',
    confirmPassword: 'Library@123',
    libraryName: `Security Library ${n}`,
    libraryAddress: 'Main Road',
    stateId: S.tg,
    cityId: S.hyd,
    pincode: '500016',
    libraryContact: '04012345678',
    ...overrides,
  });

  async function studentSignup(libraryId, n) {
    const res = await post('/auth/student/signup', {
      form: { libraryId, name: `Student ${n}`, email: `s${n}@sec.test`, mobile: `98700000${String(n).padStart(2, '0')}`, password: 'Student@123', confirmPassword: 'Student@123' },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return { id: res.body.data.user._id, token: res.body.data.token };
  }

  before(async () => {
    if (!/test/i.test(new URL(MONGO_URI).pathname)) throw new Error('Refusing to drop a database whose name does not contain "test"');
    m = await import('../models/index.js');
    db = await import('../config/db.js');
    await db.connectDB(MONGO_URI);
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
    await db.ensureGuardIndexes();
    const { seedLocations } = await import('../seeders/seed.js');
    await seedLocations();
    await m.User.create({ role: 'admin', name: 'Admin', email: 'admin@sec.test', mobile: '9000000000', password: 'Admin@12345' });
    const { createApp } = await import('../app.js');
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const telangana = await m.State.findOne({ name: 'Telangana' });
    S.tg = telangana._id.toString();
    S.hyd = (await m.City.findOne({ state: telangana._id, name: 'Hyderabad' }))._id.toString();

    const admin = await post('/auth/admin/login', { body: { identifier: 'admin@sec.test', password: 'Admin@12345' } });
    S.adminToken = admin.body.data.token;
    for (const n of [1, 2]) {
      const res = await post('/auth/librarian/signup', { form: librarianForm(n) });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      S[`lib${n}`] = res.body.data.library._id;
      S[`libToken${n}`] = res.body.data.token;
      assert.equal((await patch(`/admin/libraries/${S[`lib${n}`]}/status`, { token: S.adminToken, body: { status: 'approved' } })).status, 200);
      const plan = await post('/memberships/plans', { token: S[`libToken${n}`], body: { name: 'Monthly', durationDays: 30, price: 1000 } });
      assert.equal(plan.status, 201, JSON.stringify(plan.body));
      S[`plan${n}`] = plan.body.data._id;
      const seats = await post('/seats', { token: S[`libToken${n}`], body: { mode: 'bulk', prefix: 'S', start: 1, count: 2 } });
      assert.equal(seats.status, 201);
    }
    S.seat1 = (await m.Seat.findOne({ library: S.lib1 }).lean())._id.toString();
    const a = await studentSignup(S.lib1, 1);
    S.student1 = a.id;
    S.studentToken1 = a.token;
    const b = await studentSignup(S.lib2, 2);
    S.student2 = b.id;
    S.studentToken2 = b.token;

    const request = await post('/me/membership/request', { token: S.studentToken1, body: { planId: S.plan1, method: 'cash' } });
    assert.equal(request.status, 201, JSON.stringify(request.body));
    S.payment1 = request.body.data.payment._id;
    S.membership1 = request.body.data.membership._id;
    const announcement = await post('/announcements', { token: S.libToken1, body: { title: 'Hello', message: 'Library 1 only' } });
    S.announcement1 = announcement.body.data._id;
    const expense = await post('/expenses', { token: S.libToken1, body: { category: 'rent', amount: 5000, date: '2026-12-01' } });
    assert.equal(expense.status, 201, JSON.stringify(expense.body));
    S.expense1 = expense.body.data._id;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  // ------------------------------------------------------------------ authentication

  test('requests without a token, with a forged or expired token, are rejected (401)', async () => {
    assert.equal((await get('/students')).status, 401);
    assert.equal((await get('/students', { token: 'not-a-jwt' })).status, 401);
    const forged = jwt.sign({ sub: S.student1, role: 'librarian', v: 0 }, 'some-other-secret', { issuer: 'slms', expiresIn: '1h' });
    assert.equal((await get('/students', { token: forged })).status, 401, 'token signed with another secret');
    const expired = jwt.sign({ sub: S.student1, role: 'student', v: 0 }, process.env.JWT_SECRET, { issuer: 'slms', expiresIn: -10 });
    assert.equal((await get('/me/dashboard', { token: expired })).status, 401, 'expired token');
    const unsigned = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: S.student1, role: 'student', v: 0, iss: 'slms' })).toString('base64url')}.`;
    assert.equal((await get('/me/dashboard', { token: unsigned })).status, 401, 'alg=none token');
    const roleSwap = jwt.sign({ sub: S.student1, role: 'librarian', v: 0 }, process.env.JWT_SECRET, { issuer: 'slms', expiresIn: '1h' });
    assert.equal((await get('/students', { token: roleSwap })).status, 401, 'role in the token must match the account');
  });

  test('logout revokes that token; logout from all devices revokes every token', async () => {
    const one = await post('/auth/student/login', { body: { libraryId: S.lib2, identifier: 's2@sec.test', password: 'Student@123' } });
    const two = await post('/auth/student/login', { body: { libraryId: S.lib2, identifier: 's2@sec.test', password: 'Student@123' } });
    assert.equal((await post('/auth/logout', { token: one.body.data.token, body: {} })).status, 200);
    assert.equal((await get('/auth/me', { token: one.body.data.token })).status, 401, 'logged-out token');
    assert.equal((await get('/auth/me', { token: two.body.data.token })).status, 200, 'other device still signed in');
    assert.ok(await m.RevokedToken.exists({}), 'revocation stored with an expiry');
    assert.equal((await post('/auth/logout', { token: two.body.data.token, body: { allDevices: true } })).status, 200);
    assert.equal((await get('/auth/me', { token: S.studentToken2 })).status, 401, 'all devices signed out');
    const again = await post('/auth/student/login', { body: { libraryId: S.lib2, identifier: 's2@sec.test', password: 'Student@123' } });
    S.studentToken2 = again.body.data.token;
  });

  test('login errors do not reveal whether an account exists', async () => {
    const unknown = await post('/auth/librarian/login', { body: { identifier: 'nobody@sec.test', password: 'Wrong@1234' } });
    const wrongPassword = await post('/auth/librarian/login', { body: { identifier: 'lib1@sec.test', password: 'Wrong@1234' } });
    assert.equal(unknown.status, 401);
    assert.equal(wrongPassword.status, 401);
    assert.equal(unknown.body.message, wrongPassword.body.message);
    const forgotUnknown = await post('/auth/forgot-password', { body: { role: 'librarian', email: 'nobody@sec.test' } });
    const forgotKnown = await post('/auth/forgot-password', { body: { role: 'librarian', email: 'lib1@sec.test' } });
    assert.equal(forgotUnknown.status, 200);
    assert.equal(forgotKnown.status, 200);
    assert.equal(forgotUnknown.body.message, forgotKnown.body.message);
  });

  test('brute force: an account is locked after repeated failed logins, from any IP', async () => {
    const attempt = (password) => post('/auth/librarian/login', { body: { identifier: 'lib2@sec.test', password } });
    for (let i = 0; i < 5; i += 1) assert.equal((await attempt(`Wrong@${i}000`)).status, 401);
    const locked = await attempt('Library@123');
    assert.equal(locked.status, 429, 'even the right password is refused while locked');
    assert.equal(locked.body.code, 'ACCOUNT_LOCKED');
    // Another account is not affected.
    assert.equal((await post('/auth/librarian/login', { body: { identifier: 'lib1@sec.test', password: 'Library@123' } })).status, 200);
  });

  test('passwords are stored as bcrypt hashes and never returned', async () => {
    const user = await m.User.findById(S.student1).select('+password').lean();
    assert.match(user.password, /^\$2[aby]\$\d{2}\$/);
    const me = await get('/auth/me', { token: S.studentToken1 });
    assert.equal(me.body.data.user.password, undefined);
    assert.equal(me.body.data.user.tokenVersion, undefined);
    assert.equal(me.body.data.user.cardToken, undefined);
  });

  // ------------------------------------------------------------------ authorization

  test('students cannot call librarian or admin APIs; librarians cannot call admin or student APIs', async () => {
    const student = S.studentToken1;
    for (const [method, path] of [
      ['GET', '/students'],
      ['GET', '/payments'],
      ['GET', '/reports/dashboard'],
      ['GET', '/memberships'],
      ['POST', '/memberships/plans'],
      ['GET', '/seats'],
      ['GET', '/expenses'],
      ['GET', '/lockers'],
      ['POST', '/announcements'],
      ['GET', '/shifts'],
      ['GET', '/attendance'],
      ['GET', '/admin/stats'],
      ['GET', '/audit-logs'],
    ]) {
      const res = await call(method, path, { token: student, body: method === 'GET' ? undefined : {} });
      assert.equal(res.status, 403, `student ${method} ${path} -> ${res.status}`);
    }
    assert.equal((await get('/admin/libraries', { token: S.libToken1 })).status, 403);
    assert.equal((await patch(`/admin/libraries/${S.lib2}/status`, { token: S.libToken1, body: { status: 'suspended', reason: 'x' } })).status, 403);
    assert.equal((await get('/me/dashboard', { token: S.libToken1 })).status, 403);
  });

  test('IDOR: a librarian of another library gets 403/404 for every record of library 1', async () => {
    const other = S.libToken2;
    const cases = [
      ['GET', `/students/${S.student1}`],
      ['PUT', `/students/${S.student1}`, { name: 'Hijacked' }],
      ['PATCH', `/students/${S.student1}/status`, { isActive: false }],
      ['DELETE', `/students/${S.student1}`],
      ['GET', `/students/${S.student1}/qr`],
      ['POST', `/students/${S.student1}/reset-password`],
      ['POST', `/students/${S.student1}/remove`, { reason: 'Hijack attempt' }],
      ['GET', `/students/${S.student1}/history`],
      ['GET', `/students/${S.student1}/id-card`],
      ['GET', `/students/${S.student1}/id-card/download`],
      ['DELETE', `/students/${S.student1}/avatar`],
      ['GET', `/payments/${S.payment1}`],
      ['PATCH', `/payments/${S.payment1}/confirm`, { method: 'cash' }],
      ['PATCH', `/payments/${S.payment1}/cancel`],
      ['POST', `/payments/${S.payment1}/refund`, { reason: 'x' }],
      ['POST', `/payments/${S.payment1}/approve`, {}],
      ['POST', `/payments/${S.payment1}/reject`, { reason: 'Hijack attempt' }],
      ['GET', `/payments/${S.payment1}/screenshot`],
      ['GET', `/payments/receipt/${S.payment1}`],
      ['POST', `/payments/${S.payment1}/remind`],
      ['GET', `/payments?student=${S.student1}`],
      ['POST', `/memberships/${S.membership1}/cancel`, { reason: 'Hijack attempt' }],
      ['POST', `/memberships/${S.membership1}/extend`, { days: 30 }],
      ['GET', `/memberships/${S.membership1}/reactivation`],
      ['POST', '/memberships/assign', { studentId: S.student1, planId: S.plan2 }],
      ['PUT', `/memberships/plans/${S.plan1}`, { price: 1 }],
      ['PUT', `/seats/${S.seat1}`, { notes: 'x' }],
      ['DELETE', `/seats/${S.seat1}`],
      ['POST', '/seats/assign', { seatId: S.seat1, studentId: S.student1, mode: 'reserve' }],
      ['POST', '/attendance/check-in', { studentId: S.student1 }],
      ['GET', `/attendance/student/${S.student1}`],
      ['DELETE', `/announcements/${S.announcement1}`],
      ['PUT', `/expenses/${S.expense1}`, { amount: 1 }],
      ['DELETE', `/expenses/${S.expense1}`],
      ['PUT', `/libraries/${S.lib1}`, { name: 'Hijacked' }],
      ['GET', `/reports/revenue/students/${S.student1}`],
    ];
    for (const [method, path, body] of cases) {
      const res = await call(method, path, { token: other, body });
      if (path.startsWith('/payments?')) {
        assert.equal(res.status, 200);
        assert.equal(res.body.data.length, 0, 'filtering by another library\'s student returns nothing');
        continue;
      }
      assert.ok([403, 404].includes(res.status), `${method} ${path} -> ${res.status} ${JSON.stringify(res.body).slice(0, 200)}`);
    }
    // Nothing changed in library 1.
    const student = await m.User.findById(S.student1).lean();
    assert.equal(student.name, 'Student 1');
    assert.equal(student.isActive, true);
    assert.equal((await m.Payment.findById(S.payment1).lean()).status, 'pending');
    assert.equal((await m.StudentMembership.findById(S.membership1).lean()).status, 'pending');
    assert.equal((await m.MembershipPlan.findById(S.plan1).lean()).price, 1000);
    assert.equal((await m.Library.findById(S.lib1).lean()).name, 'Security Library 1');
    assert.ok(await m.Expense.exists({ _id: S.expense1 }));
    assert.ok(await m.Announcement.exists({ _id: S.announcement1 }));
  });

  test("IDOR: a student cannot read or act on another student's records", async () => {
    const other = S.studentToken2; // student of library 2
    for (const path of [`/payments/${S.payment1}`, `/payments/receipt/${S.payment1}`, `/payments/${S.payment1}/screenshot`, `/me/payments/${S.payment1}/upi`]) {
      const res = await get(path, { token: other });
      assert.ok([403, 404].includes(res.status), `${path} -> ${res.status}`);
    }
    assert.ok([403, 404].includes((await del(`/me/membership/request/${S.membership1}`, { token: other })).status));
    assert.ok([403, 404].includes((await post(`/me/payments/${S.payment1}/utr`, { token: other, body: { utr: '123456789012', amount: 1000 } })).status));
    assert.equal((await m.StudentMembership.findById(S.membership1).lean()).status, 'pending');
    // Same library, different student.
    const peer = await studentSignup(S.lib1, 3);
    assert.equal((await get(`/payments/${S.payment1}`, { token: peer.token })).status, 404);
    S.peerToken = peer.token;
    S.peer = peer.id;
  });

  test('mass assignment: role, library, membership and counters cannot be set by the client', async () => {
    const upd = await put('/auth/me', { token: S.studentToken1, body: { name: 'Student 1', role: 'librarian', library: S.lib2, isActive: false, memberNo: 999, membership: { status: 'active' }, tokenVersion: 99 } });
    assert.equal(upd.status, 200);
    const student = await m.User.findById(S.student1).select('+tokenVersion').lean();
    assert.equal(student.role, 'student');
    assert.equal(String(student.library), S.lib1);
    assert.equal(student.isActive, true);
    assert.notEqual(student.memberNo, 999);
    assert.notEqual(student.membership?.status, 'active');
    assert.equal(student.tokenVersion || 0, 0);
    // Owner-only library settings: library status cannot be self-approved.
    const lib = await put(`/libraries/${S.lib1}`, { token: S.libToken1, body: { status: 'approved', owner: S.student1, seatSummary: { total: 999 } } });
    assert.ok([200, 422].includes(lib.status));
    const library = await m.Library.findById(S.lib1).lean();
    assert.notEqual(String(library.owner), S.student1);
    assert.notEqual(library.seatSummary.total, 999);
    // Prices come from the server: a client-supplied amount is ignored for cash requests.
    const price = await post('/me/membership/request', { token: S.peerToken, body: { planId: S.plan1, method: 'cash', amount: 1 } });
    assert.equal(price.status, 201, JSON.stringify(price.body));
    assert.equal(price.body.data.payment.amount, 1000);
  });

  // ------------------------------------------------------------------ input validation & injection

  test('NoSQL operator injection and prototype-pollution keys are refused', async () => {
    const injected = await post('/auth/librarian/login', { body: { identifier: { $ne: null }, password: { $ne: null } } });
    assert.equal(injected.status, 400);
    assert.equal(injected.body.code, 'INVALID_FIELD_NAME');
    const nested = await put('/auth/me', { token: S.studentToken1, body: { notificationPrefs: { $where: 'sleep(1000)' } } });
    assert.equal(nested.status, 400);
    const proto = await post('/auth/student/login', { raw: '{"libraryId":"' + S.lib1 + '","identifier":"s1@sec.test","password":"x","__proto__":{"isAdmin":true}}' });
    assert.equal(proto.status, 400);
    assert.equal({}.isAdmin, undefined, 'Object.prototype untouched');
    // Express 5 parses query strings without nesting, so "search[$regex]" stays an inert literal key.
    const query = await get('/students?search[$regex]=.*', { token: S.libToken1 });
    assert.equal(query.status, 200);
    assert.ok(query.body.data.every((s) => String(s.library || S.lib1) === S.lib1));
    const typed = await post('/auth/librarian/login', { body: { identifier: ['lib1@sec.test'], password: 'Library@123' } });
    assert.equal(typed.status, 422, 'arrays/objects where strings are expected fail validation');
  });

  test('invalid ids, missing, empty, null and oversized fields get 4xx (never 500)', async () => {
    const lib = S.libToken1;
    const checks = [
      await get('/students/not-an-id', { token: lib }),
      await get('/students/000000000000000000000000', { token: lib }),
      await post('/students', { token: lib, body: {} }),
      await post('/students', { token: lib, body: { name: '', email: '', mobile: '' } }),
      await post('/students', { token: lib, body: { name: null, email: null, mobile: null } }),
      await post('/students', { token: lib, body: { name: 'A'.repeat(5000), email: 'x@y.z', mobile: '9876543210' } }),
      await post('/memberships/plans', { token: lib, body: { name: 'X', durationDays: 'abc', price: -5 } }),
      await post('/payments', { token: lib, body: { studentId: S.student1, amount: 1e12, method: 'cash', description: 'x' } }),
      await get('/payments?status=bogus', { token: lib }),
      await get('/reports/attendance?from=2026-99-99', { token: lib }),
      await post('/auth/student/login', { body: { libraryId: 'x', identifier: 'a', password: 'b' } }),
      await post('/auth/reset-password', { body: { token: 'short', password: 'Abcdef12', confirmPassword: 'Abcdef12' } }),
      await call('POST', '/auth/librarian/login', { raw: '{"identifier": "broken json' }),
    ];
    for (const res of checks) assert.ok(res.status >= 400 && res.status < 500, `got ${res.status} ${JSON.stringify(res.body).slice(0, 200)}`);
    const big = await call('POST', '/auth/librarian/login', { raw: JSON.stringify({ identifier: 'a', password: 'b', pad: 'x'.repeat(300 * 1024) }) });
    assert.equal(big.status, 413, 'body size limit');
  });

  test('file uploads: only real images, size-limited, never served from the private folder', async () => {
    const fake = new Blob([Buffer.from('<?php echo "hi"; ?>')], { type: 'image/png' });
    const form = new FormData();
    form.append('avatar', fake, 'evil.png');
    const res = await fetch(`${base}/api/auth/me/avatar`, { method: 'PUT', headers: { Authorization: `Bearer ${S.studentToken1}` }, body: form });
    assert.equal(res.status, 400, 'content is checked, not just the MIME type');
    const html = new FormData();
    html.append('avatar', new Blob([Buffer.from('<html></html>')], { type: 'text/html' }), 'x.html');
    assert.equal((await fetch(`${base}/api/auth/me/avatar`, { method: 'PUT', headers: { Authorization: `Bearer ${S.studentToken1}` }, body: html })).status, 400);
    const huge = new FormData();
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(3 * 1024 * 1024)]);
    huge.append('avatar', new Blob([png], { type: 'image/png' }), 'big.png');
    assert.equal((await fetch(`${base}/api/auth/me/avatar`, { method: 'PUT', headers: { Authorization: `Bearer ${S.studentToken1}` }, body: huge })).status, 400);
    assert.equal((await fetch(`${base}/private-uploads/payments/x.jpg`)).status, 404);
    assert.equal((await fetch(`${base}/uploads/../server.js`)).status, 404);
  });

  // ------------------------------------------------------------------ HTTP hardening

  test('security headers, no caching of API data, CORS and safe error messages', async () => {
    const res = await get('/auth/me', { token: S.studentToken1 });
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.ok(res.headers.get('strict-transport-security'));
    const evil = await fetch(`${base}/api/health`, { headers: { Origin: 'https://evil.example' } });
    assert.equal(evil.headers.get('access-control-allow-origin'), null);
    const missing = await get('/does-not-exist');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.success, false);
    assert.equal(missing.body.stack, undefined);
    const ready = await get('/health/ready');
    assert.equal(ready.status, 200);
    assert.equal(ready.body.database, 'connected');
  });

  // ------------------------------------------------------------------ concurrency / isolation / atomicity

  test('duplicate concurrent membership requests create exactly one pending membership', async () => {
    const s = await studentSignup(S.lib1, 4);
    const results = await Promise.all(Array.from({ length: 6 }, () => post('/me/membership/request', { token: s.token, body: { planId: S.plan1, method: 'cash' } })));
    const created = results.filter((r) => r.status === 201);
    assert.equal(created.length, 1, results.map((r) => `${r.status}:${r.body.code}`).join(','));
    for (const r of results.filter((x) => x.status !== 201)) assert.equal(r.status, 409);
    assert.equal(await m.StudentMembership.countDocuments({ student: s.id, status: 'pending' }), 1);
    assert.equal(await m.Payment.countDocuments({ student: s.id, status: 'pending' }), 1, 'no orphan payments');
    S.raceStudent = s;
    S.racePayment = created[0].body.data.payment._id;
    S.raceMembership = created[0].body.data.membership._id;
  });

  test('double payment confirmation: concurrent confirms process the payment once', async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => patch(`/payments/${S.racePayment}/confirm`, { token: S.libToken1, body: { method: 'cash' } })));
    const ok = results.filter((r) => r.status === 200);
    assert.ok(ok.length >= 1);
    const changed = ok.filter((r) => r.body.data.changed);
    assert.equal(changed.length, 1, 'exactly one confirmation changed the payment');
    for (const r of results.filter((x) => x.status !== 200)) assert.ok([400, 409].includes(r.status), `${r.status}`);
    const payment = await m.Payment.findById(S.racePayment).lean();
    assert.equal(payment.status, 'paid');
    assert.ok(payment.receiptNo);
    assert.equal(await m.Payment.countDocuments({ student: S.raceStudent.id, status: 'paid' }), 1);
    const membership = await m.StudentMembership.findById(S.raceMembership).lean();
    assert.equal(membership.status, 'active', 'payment and membership changed together');
    assert.equal(await m.MembershipEvent.countDocuments({ membership: S.raceMembership, type: 'activated' }), 1, 'activated once');
  });

  test('transaction rollback: when activation fails inside the transaction, the payment stays pending', async () => {
    if (!db.supportsTransactions()) return; // standalone MongoDB: covered by the self-healing job test below
    const s = await studentSignup(S.lib1, 5);
    const req = await post('/me/membership/request', { token: s.token, body: { planId: S.plan1, method: 'cash' } });
    const paymentId = req.body.data.payment._id;
    // Make the membership update inside the transaction fail.
    const original = m.StudentMembership.findOneAndUpdate;
    m.StudentMembership.findOneAndUpdate = function failing(filter, update, options) {
      if (options?.session && update?.$set?.activatedAt) throw new Error('simulated crash during activation');
      return original.call(this, filter, update, options);
    };
    let res;
    try {
      res = await patch(`/payments/${paymentId}/confirm`, { token: S.libToken1, body: { method: 'cash' } });
    } finally {
      m.StudentMembership.findOneAndUpdate = original;
    }
    assert.equal(res.status, 500);
    assert.equal(res.body.message, 'simulated crash during activation');
    const payment = await m.Payment.findById(paymentId).lean();
    assert.equal(payment.status, 'pending', 'the payment update was rolled back with the failed activation');
    assert.equal(payment.receiptNo, undefined);
    assert.equal((await m.StudentMembership.findById(req.body.data.membership._id).lean()).status, 'pending');
    // Retrying works.
    const retry = await patch(`/payments/${paymentId}/confirm`, { token: S.libToken1, body: { method: 'cash' } });
    assert.equal(retry.status, 200, JSON.stringify(retry.body));
    assert.equal(retry.body.data.membership.status, 'active');
  });

  test('self-healing: a paid payment whose membership is still pending is activated by the scheduler', async () => {
    const s = await studentSignup(S.lib1, 6);
    const req = await post('/me/membership/request', { token: s.token, body: { planId: S.plan1, method: 'cash' } });
    // Simulate a crash between the two steps on a deployment without transactions.
    await m.Payment.updateOne({ _id: req.body.data.payment._id }, { $set: { status: 'paid', paidAt: new Date(), receiptNo: 'HEAL-1' } });
    const scheduler = await import('../services/scheduler.js');
    const result = await scheduler.runMaintenance();
    assert.ok(result.paidPendingActivated >= 1);
    assert.equal((await m.StudentMembership.findById(req.body.data.membership._id).lean()).status, 'active');
  });

  test('two students can never get the same seat, even at the same instant', async () => {
    const s7 = await studentSignup(S.lib1, 7);
    const s8 = await studentSignup(S.lib1, 8);
    const seat = (await m.Seat.findOne({ library: S.lib1, status: 'available' }).lean())._id.toString();
    for (const st of [s7, s8]) {
      const r = await post('/memberships/assign', { token: S.libToken1, body: { studentId: st.id, planId: S.plan1, paymentStatus: 'paid', paymentMethod: 'cash' } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
    }
    const results = await Promise.all([s7, s8].map((st) => post('/seats/assign', { token: S.libToken1, body: { seatId: seat, studentId: st.id, mode: 'reserve' } })));
    assert.equal(results.filter((r) => r.status === 200 || r.status === 201).length, 1, results.map((r) => r.status).join(','));
    assert.equal(await m.Seat.countDocuments({ _id: seat, reservedFor: { $exists: true } }), 1);
  });
});
