/**
 * End-to-end API workflow tests against a real MongoDB.
 *
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/slms_test npm test
 *
 * The database named in MONGODB_URI_TEST is DROPPED at the start, so its name must contain "test".
 * When MongoDB is not reachable the suite is skipped (unit tests still run).
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'api-test-jwt-secret-api-test-jwt-secret';
process.env.QR_SECRET ||= 'api-test-qr-secret';
process.env.EMAIL_TRANSPORT = 'memory';
process.env.SCAN_COOLDOWN_SECONDS = '0';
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
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - API workflow tests skipped`);

describe('API workflows (MongoDB)', { skip: !available }, () => {
  let server;
  let base;
  let m; // models
  let outbox;
  let qr;
  let scheduler;
  const S = {}; // shared state between ordered tests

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
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, body: data, type };
  }
  const get = (p, o) => call('GET', p, o);
  const post = (p, o) => call('POST', p, o);
  const put = (p, o) => call('PUT', p, o);
  const patch = (p, o) => call('PATCH', p, o);
  const del = (p, o) => call('DELETE', p, o);

  before(async () => {
    if (!/test/i.test(new URL(MONGO_URI).pathname)) throw new Error('Refusing to drop a database whose name does not contain "test"');
    const { connectDB } = await import('../config/db.js');
    await connectDB(MONGO_URI);
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
    const { seedLocations } = await import('../seeders/seed.js');
    await seedLocations();
    m = await import('../models/index.js');
    ({ outbox } = await import('../services/email.js'));
    qr = await import('../services/qr.js');
    scheduler = await import('../services/scheduler.js');
    await m.User.create({ role: 'admin', name: 'Admin', email: 'admin@test.local', mobile: '9000000000', password: 'Admin@12345' });
    const { createApp } = await import('../app.js');
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const telangana = await m.State.findOne({ name: 'Telangana' });
    const maharashtra = await m.State.findOne({ name: 'Maharashtra' });
    S.tg = telangana._id.toString();
    S.hyd = (await m.City.findOne({ state: telangana._id, name: 'Hyderabad' }))._id.toString();
    S.ranga = (await m.City.findOne({ state: telangana._id, name: 'Ranga Reddy' }))._id.toString();
    S.mh = maharashtra._id.toString();
    S.pune = (await m.City.findOne({ state: maharashtra._id, name: 'Pune' }))._id.toString();
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  const librarianForm = (overrides = {}) => ({
    name: 'Ravi Kumar',
    email: 'ravi@lib.test',
    mobile: '9876500011',
    password: 'Library@123',
    confirmPassword: 'Library@123',
    libraryName: 'Sunrise Study Library',
    libraryDescription: 'Quiet study space',
    libraryAddress: 'Ameerpet Main Road',
    stateId: S.tg,
    cityId: S.hyd,
    pincode: '500016',
    libraryContact: '04012345678',
    ...overrides,
  });

  test('1-2. librarian signup and login (email or mobile)', async () => {
    const bad = await post('/auth/librarian/signup', { form: librarianForm({ cityId: S.pune }) });
    assert.equal(bad.status, 422, 'city must belong to the state');

    const res = await post('/auth/librarian/signup', { form: librarianForm() });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.library.status, 'pending');
    assert.match(res.body.data.library.libraryId, /^LIB-[A-Z0-9]{8}$/);
    assert.match(res.body.data.library.code, /^[A-Z0-9]{6}$/);
    S.libA = res.body.data.library._id;
    S.libACode = res.body.data.library.code;

    const dup = await post('/auth/librarian/signup', { form: librarianForm({ mobile: '9876500012' }) });
    assert.equal(dup.status, 409);

    const byEmail = await post('/auth/librarian/login', { body: { identifier: 'RAVI@lib.test', password: 'Library@123' } });
    assert.equal(byEmail.status, 200);
    const byMobile = await post('/auth/librarian/login', { body: { identifier: '+91 98765 00011', password: 'Library@123' } });
    assert.equal(byMobile.status, 200);
    S.libToken = byMobile.body.data.token;
    assert.equal(byMobile.body.data.user.password, undefined, 'password hash never returned');
  });

  test('3. approval gates public listing', async () => {
    const hidden = await get(`/libraries?stateId=${S.tg}`);
    assert.equal(hidden.body.pagination.total, 0);
    assert.equal((await get(`/libraries/${S.libA}`)).status, 404);
    assert.equal((await get(`/libraries/${S.libA}`, { token: S.libToken })).status, 200, 'owner can preview');
    const signup = await post('/auth/student/signup', { form: { libraryId: S.libA, name: 'X', email: 'x@s.test', mobile: '9876511111', password: 'Student@123', confirmPassword: 'Student@123' } });
    assert.equal(signup.status, 404, 'students cannot join a pending library');

    const wrong = await post('/auth/admin/login', { body: { identifier: 'admin@test.local', password: 'nope' } });
    assert.equal(wrong.status, 401);
    const admin = await post('/auth/admin/login', { body: { identifier: 'admin@test.local', password: 'Admin@12345' } });
    S.adminToken = admin.body.data.token;
    const noReason = await patch(`/admin/libraries/${S.libA}/status`, { token: S.adminToken, body: { status: 'rejected' } });
    assert.equal(noReason.status, 422);
    const approve = await patch(`/admin/libraries/${S.libA}/status`, { token: S.adminToken, body: { status: 'approved' } });
    assert.equal(approve.status, 200);
    const listed = await get(`/libraries?stateId=${S.tg}`);
    assert.equal(listed.body.pagination.total, 1);
    assert.equal((await get(`/libraries/${S.libACode}`)).status, 200, 'lookup by join code');
  });

  test('4-7. locations and server-side library filtering', async () => {
    const states = await get('/locations/states');
    assert.equal(states.body.data.length, 36);
    const cities = await get(`/locations/cities/${S.tg}`);
    assert.equal(cities.body.data.length, 33);
    assert.equal((await get('/locations/cities/not-a-state-id')).status, 422);
    assert.equal((await get('/locations/cities/000000000000000000000000')).status, 404);

    const b = await post('/auth/librarian/signup', { form: librarianForm({ email: 'meena@lib.test', mobile: '9876500021', libraryName: 'Pune Reading Room', stateId: S.mh, cityId: S.pune, pincode: '411005' }) });
    S.libB = b.body.data.library._id;
    S.libBToken = b.body.data.token;
    const c = await post('/auth/librarian/signup', { form: librarianForm({ email: 'kiran@lib.test', mobile: '9876500031', libraryName: 'Gachibowli Hub', cityId: S.ranga, pincode: '500032' }) });
    S.libC = c.body.data.library._id;
    for (const id of [S.libB, S.libC]) await patch(`/admin/libraries/${id}/status`, { token: S.adminToken, body: { status: 'approved' } });

    assert.equal((await get(`/libraries?stateId=${S.tg}`)).body.pagination.total, 2);
    assert.equal((await get(`/libraries?stateId=${S.tg}&cityId=${S.hyd}`)).body.pagination.total, 1);
    assert.equal((await get('/libraries?search=reading')).body.data[0].name, 'Pune Reading Room');
    assert.equal((await get('/libraries?pincode=5000')).body.pagination.total, 2);
    const paged = await get(`/libraries?stateId=${S.tg}&limit=1&page=2`);
    assert.equal(paged.body.data.length, 1);
    assert.equal(paged.body.pagination.totalPages, 2);
  });

  test('seats and plans setup', async () => {
    const bulk = await post('/seats', { token: S.libToken, body: { mode: 'bulk', prefix: 'A', start: 1, count: 4, floor: 'Ground', room: 'Hall' } });
    assert.equal(bulk.status, 201);
    assert.equal(bulk.body.data.created, 4);
    const again = await post('/seats', { token: S.libToken, body: { mode: 'bulk', prefix: 'A', start: 3, count: 3 } });
    assert.equal(again.body.data.created, 1, 'existing numbers are skipped');
    const seats = await get('/seats', { token: S.libToken });
    assert.equal(seats.body.data.summary.total, 5);
    S.seats = Object.fromEntries(seats.body.data.seats.map((s) => [s.number, s._id]));

    const monthly = await post('/memberships/plans', { token: S.libToken, body: { name: 'Monthly', durationDays: 30, price: 1500 } });
    const fixed = await post('/memberships/plans', { token: S.libToken, body: { name: 'Fixed Monthly', durationDays: 30, price: 1800, seatType: 'fixed' } });
    const shift = await post('/memberships/plans', { token: S.libToken, body: { name: 'Night shift', durationDays: 30, price: 900, accessRules: { fullDay: false, startTime: '02:00', endTime: '02:01' } } });
    const badShift = await post('/memberships/plans', { token: S.libToken, body: { name: 'Bad', durationDays: 30, price: 1, accessRules: { fullDay: false } } });
    assert.equal(badShift.status, 422);
    S.plans = { monthly: monthly.body.data._id, fixed: fixed.body.data._id, shift: shift.body.data._id };
    const lib = await get(`/libraries/${S.libA}`);
    assert.equal(lib.body.data.plans.length, 3);
    assert.equal(lib.body.data.planSummary.minPrice, 900);
  });

  test('8-10. student signup, login, invalid password', async () => {
    const res = await post('/auth/student/signup', { form: { libraryId: S.libA, name: 'Asha Rao', email: 'asha@s.test', mobile: '9876522221', college: 'OU', password: 'Student@123', confirmPassword: 'Student@123' } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    S.studentA = res.body.data.user._id;
    assert.equal(res.body.data.user.memberNo, 1);
    const dup = await post('/auth/student/signup', { form: { libraryId: S.libA, name: 'Asha', email: 'asha@s.test', mobile: '9876522229', password: 'Student@123', confirmPassword: 'Student@123' } });
    assert.equal(dup.status, 409);
    // The same person may hold a separate account at another library.
    const other = await post('/auth/student/signup', { form: { libraryId: S.libB, name: 'Asha Rao', email: 'asha@s.test', mobile: '9876522221', password: 'Other@1234', confirmPassword: 'Other@1234' } });
    assert.equal(other.status, 201);
    S.studentAatB = other.body.data.user._id;
    S.studentBToken = other.body.data.token;

    assert.equal((await post('/auth/student/login', { body: { libraryId: S.libA, identifier: 'asha@s.test', password: 'wrong-pass1' } })).status, 401);
    const login = await post('/auth/student/login', { body: { libraryId: S.libA, identifier: '9876522221', password: 'Student@123' } });
    assert.equal(login.status, 200);
    S.studentToken = login.body.data.token;
    assert.equal(login.body.data.library._id, S.libA);
    assert.equal(login.body.data.library.settings.notifyEmail, undefined, 'students get the public library view');
  });

  test('21. role-based access', async () => {
    assert.equal((await get('/students', { token: S.studentToken })).status, 403);
    assert.equal((await get('/admin/stats', { token: S.libToken })).status, 403);
    assert.equal((await get('/me/dashboard', { token: S.libToken })).status, 403);
    assert.equal((await get('/students')).status, 401);
  });

  test('membership is validated before entry', async () => {
    const res = await post('/attendance/check-in', { token: S.libToken, body: { studentId: S.studentA } });
    assert.equal(res.status, 403);
    assert.equal(res.body.code, 'MEMBERSHIP_INACTIVE');
  });

  test('17-19. membership creation and payment recording', async () => {
    const res = await post('/memberships/assign', { token: S.libToken, body: { studentId: S.studentA, planId: S.plans.monthly, paymentMethod: 'upi', paymentStatus: 'paid', paymentReference: 'UPI1' } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.membership.status, 'active');
    assert.equal(res.body.data.payment.status, 'paid');
    assert.match(res.body.data.payment.receiptNo, new RegExp(`^${S.libACode}-000001$`));
    S.paymentA = res.body.data.payment._id;
    const again = await post('/memberships/assign', { token: S.libToken, body: { studentId: S.studentA, planId: S.plans.monthly } });
    assert.equal(again.status, 409, 'cannot assign twice - renew instead');
    const me = await get('/me/membership', { token: S.studentToken });
    assert.equal(me.body.data.current.planSnapshot.name, 'Monthly');
    const receipt = await get(`/payments/receipt/${S.paymentA}`, { token: S.studentToken });
    assert.equal(receipt.status, 200);
    assert.match(receipt.type, /pdf/);
  });

  test('11, 13, 15. check-in, duplicate prevention, automatic seat', async () => {
    const res = await post('/attendance/check-in', { token: S.libToken, body: { studentId: S.studentA } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.seat.number, 'A1');
    const dup = await post('/attendance/check-in', { token: S.libToken, body: { studentId: S.studentA } });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.code, 'ALREADY_CHECKED_IN');
    const present = await get('/attendance/present', { token: S.libToken });
    assert.equal(present.body.data.length, 1);
    const dash = await get('/reports/dashboard', { token: S.libToken });
    assert.equal(dash.body.data.stats.presentNow, 1);
    assert.equal(dash.body.data.stats.occupiedSeats, 1);
    assert.equal(dash.body.data.stats.todayRevenue, 1500);
  });

  test('16. two students can never share a seat', async () => {
    const s2 = await post('/students', { token: S.libToken, body: { name: 'Bala', email: 'bala@s.test', mobile: '9876533331', planId: S.plans.monthly, paymentMethod: 'cash' } });
    assert.equal(s2.status, 201, JSON.stringify(s2.body));
    assert.ok(s2.body.data.tempPassword);
    S.studentB = s2.body.data.student._id;
    const taken = await post('/attendance/check-in', { token: S.libToken, body: { studentId: S.studentB, seatId: S.seats.A1 } });
    assert.equal(taken.status, 409);
    assert.equal(taken.body.code, 'SEAT_UNAVAILABLE');
    const stillOut = await get('/attendance/present', { token: S.libToken });
    assert.equal(stillOut.body.data.length, 1, 'failed check-in is rolled back');
    const ok = await post('/attendance/check-in', { token: S.libToken, body: { studentId: S.studentB, seatId: S.seats.A3 } });
    assert.equal(ok.body.data.seat.number, 'A3');
    const move = await post('/seats/assign', { token: S.libToken, body: { seatId: S.seats.A1, studentId: S.studentB, mode: 'occupy' } });
    assert.equal(move.status, 409);
  });

  test('12, 14. check-out and study-hour calculation', async () => {
    await m.Attendance.updateOne({ student: S.studentA, status: 'in' }, { $set: { checkIn: new Date(Date.now() - 95 * 60_000) } });
    const out = await post('/attendance/check-out', { token: S.libToken, body: { studentId: S.studentA } });
    assert.equal(out.status, 200);
    assert.equal(out.body.data.attendance.durationMinutes, 95);
    const seat = await m.Seat.findById(S.seats.A1);
    assert.equal(seat.status, 'available');
    const again = await post('/attendance/check-out', { token: S.libToken, body: { studentId: S.studentA } });
    assert.equal(again.status, 400);
    assert.equal(again.body.code, 'NOT_CHECKED_IN');
  });

  test('overnight sessions are reported on the check-in day', async () => {
    const { zonedTimeToUtc, addDaysKey, dateKey } = await import('../utils/dates.js');
    const day = addDaysKey(dateKey(new Date()), -2);
    const checkIn = zonedTimeToUtc(day, '22:30');
    await m.Attendance.create({ library: S.libA, student: S.studentA, date: day, checkIn, checkOut: new Date(checkIn.getTime() + 225 * 60_000), durationMinutes: 225, status: 'out' });
    const report = await get(`/reports/attendance?view=daily&from=${day}&to=${day}`, { token: S.libToken });
    const row = report.body.data.items.find((r) => r.studentId === S.studentA);
    assert.equal(row.totalMinutes, 225);
    assert.equal(row.lastExitNextDay, true);
    const hours = await get('/me/study-hours?period=day', { token: S.studentToken });
    assert.equal(hours.body.data.series.find((s) => s.period === day).hours, 3.8);
  });

  test('QR scanning: auto check-in/out, tampering, other library, revocation', async () => {
    const student = await m.User.findById(S.studentA);
    const payload = qr.buildQrPayload(student);
    const first = await post('/attendance/scan-qr', { token: S.libToken, body: { qrData: payload } });
    assert.equal(first.body.data.action, 'check-in');
    const second = await post('/attendance/scan-qr', { token: S.libToken, body: { qrData: payload } });
    assert.equal(second.body.data.action, 'check-out');
    const tampered = await post('/attendance/scan-qr', { token: S.libToken, body: { qrData: `${payload.slice(0, -2)}xx` } });
    assert.equal(tampered.body.code, 'INVALID_QR');
    const otherLib = qr.buildQrPayload(await m.User.findById(S.studentAatB));
    const wrong = await post('/attendance/scan-qr', { token: S.libToken, body: { qrData: otherLib } });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.body.code, 'WRONG_LIBRARY');
    await post(`/students/${S.studentA}/qr/regenerate`, { token: S.libToken });
    const revoked = await post('/attendance/scan-qr', { token: S.libToken, body: { qrData: payload } });
    assert.equal(revoked.body.code, 'QR_REVOKED');
  });

  test('fixed seating: reservation is kept across visits', async () => {
    const change = await post('/memberships/change-plan', { token: S.libToken, body: { studentId: S.studentA, planId: S.plans.fixed, paymentMethod: 'cash' } });
    assert.equal(change.status, 201, JSON.stringify(change.body));
    assert.equal(change.body.data.membership.type, 'upgrade');
    const reserved = await m.Seat.findOne({ reservedFor: S.studentA });
    assert.ok(reserved, 'a seat is reserved');
    const visit = await post('/attendance/check-in', { token: S.libToken, body: { studentId: S.studentA } });
    assert.equal(visit.body.data.seat.number, reserved.number);
    await post('/attendance/check-out', { token: S.libToken, body: { studentId: S.studentA } });
    assert.equal((await m.Seat.findById(reserved._id)).status, 'reserved');
  });

  test('18. renewal is queued after the current plan', async () => {
    const current = await m.StudentMembership.findOne({ student: S.studentA, status: 'active' });
    const renew = await post('/memberships/renew', { token: S.libToken, body: { studentId: S.studentA, planId: S.plans.fixed, paymentMethod: 'cash' } });
    assert.equal(renew.status, 201);
    assert.equal(renew.body.data.membership.status, 'upcoming');
    assert.equal(new Date(renew.body.data.membership.startDate).getTime(), current.endDate.getTime() + 1);
  });

  test('student plan request is activated when the librarian confirms payment', async () => {
    const s3 = await post('/auth/student/signup', { form: { libraryId: S.libA, name: 'Chitra', email: 'chitra@s.test', mobile: '9876544441', password: 'Student@123', confirmPassword: 'Student@123' } });
    const token = s3.body.data.token;
    const req = await post('/me/membership/request', { token, body: { planId: S.plans.monthly, method: 'cash' } });
    assert.equal(req.status, 201);
    assert.equal(req.body.data.membership.status, 'pending');
    assert.equal((await post('/me/membership/request', { token, body: { planId: S.plans.monthly, method: 'cash' } })).status, 409);
    const confirm = await patch(`/payments/${req.body.data.payment._id}/confirm`, { token: S.libToken, body: { method: 'cash' } });
    assert.equal(confirm.status, 200, JSON.stringify(confirm.body));
    assert.equal(confirm.body.data.membership.status, 'active');
    assert.ok(confirm.body.data.payment.receiptNo);
  });

  test('19. payments: pending dues, partial refund, limits', async () => {
    const fee = await post('/payments', { token: S.libToken, body: { studentId: S.studentB, amount: 200, method: 'cash', status: 'pending', description: 'Locker fee' } });
    assert.equal(fee.body.data.status, 'pending');
    assert.equal(fee.body.data.receiptNo, undefined);
    const paid = await patch(`/payments/${fee.body.data._id}/confirm`, { token: S.libToken, body: { method: 'upi', reference: 'UPI9' } });
    assert.equal(paid.body.data.payment.status, 'paid');
    const refund = await post(`/payments/${fee.body.data._id}/refund`, { token: S.libToken, body: { amount: 50, reason: 'Locker unavailable' } });
    assert.equal(refund.body.data.status, 'partially_refunded');
    const tooMuch = await post(`/payments/${fee.body.data._id}/refund`, { token: S.libToken, body: { amount: 500, reason: 'x' } });
    assert.equal(tooMuch.status, 400);
    const list = await get('/payments?status=partially_refunded', { token: S.libToken });
    assert.equal(list.body.data.length, 1);
  });

  test('deletion guards keep history intact', async () => {
    const withHistory = await del(`/students/${S.studentA}`, { token: S.libToken });
    assert.equal(withHistory.status, 409);
    assert.equal(withHistory.body.code, 'HAS_HISTORY');
    const reserved = await m.Seat.findOne({ library: S.libA, reservedFor: S.studentA });
    assert.equal((await del(`/seats/${reserved._id}`, { token: S.libToken })).status, 409, 'reserved seats cannot be deleted');
    const fresh = await post('/students', { token: S.libToken, body: { name: 'Temp Entry', email: 'temp@s.test', mobile: '9876555551' } });
    assert.equal((await del(`/students/${fresh.body.data.student._id}`, { token: S.libToken })).status, 200, 'a student without history can be removed');
    assert.equal((await del(`/seats/${S.seats.A5}`, { token: S.libToken })).status, 200);
    assert.equal((await get('/seats', { token: S.libToken })).body.data.summary.total, 4);
  });

  test('20. library-level data isolation', async () => {
    assert.equal((await get(`/students/${S.studentA}`, { token: S.libBToken })).status, 404);
    assert.equal((await put(`/seats/${S.seats.A2}`, { token: S.libBToken, body: { notes: 'x' } })).status, 404);
    assert.equal((await get(`/payments/receipt/${S.paymentA}`, { token: S.libBToken })).status, 404);
    assert.equal((await get(`/payments/${S.paymentA}`, { token: S.studentBToken })).status, 404);
    assert.equal((await post('/attendance/check-in', { token: S.libBToken, body: { studentId: S.studentA } })).status, 404);
    assert.equal((await put(`/libraries/${S.libA}`, { token: S.libBToken, body: { name: 'Hijacked' } })).status, 403);
    const own = await get('/students', { token: S.libBToken });
    assert.ok(own.body.data.every((s) => s._id !== S.studentA));
  });

  test('reports and exports', async () => {
    for (const path of ['/reports/attendance?view=summary', '/reports/attendance?view=students', '/reports/revenue', '/reports/occupancy', '/reports/memberships']) {
      const res = await get(path, { token: S.libToken });
      assert.equal(res.status, 200, path);
    }
    const pdf = await get('/reports/revenue?format=pdf', { token: S.libToken });
    assert.match(pdf.type, /pdf/);
    const xlsx = await get('/students?format=xlsx', { token: S.libToken });
    assert.match(xlsx.type, /spreadsheetml/);
  });

  test('notifications', async () => {
    const list = await get('/notifications', { token: S.studentToken });
    assert.ok(list.body.data.some((n) => n.type === 'membership_activated'));
    await patch('/notifications/read-all', { token: S.studentToken });
    assert.equal((await get('/notifications/unread-count', { token: S.studentToken })).body.data.unread, 0);
    assert.ok(outbox.length > 0, 'emails are queued when a transport is configured');
  });

  test('mobile app: offline QR payload and push device registration', async () => {
    const qrRes = await get('/me/qr', { token: S.studentToken });
    assert.equal(qrRes.status, 200);
    assert.ok(qrRes.body.data.qr.startsWith('data:image/png'));
    assert.equal(qr.parseQrPayload(qrRes.body.data.payload)?.studentId, String(S.studentA));

    const device = 'ExponentPushToken[e2eDeviceToken0001]';
    assert.equal((await post('/auth/push-token', { token: S.studentToken, body: { token: 'not-a-token' } })).status, 422);
    assert.equal((await post('/auth/push-token', { token: S.studentToken, body: { token: device, platform: 'android' } })).status, 200);
    const tokensOf = async (id) => ((await m.User.findById(id).select('+pushTokens').lean()).pushTokens || []).map((t) => t.token);
    assert.deepEqual(await tokensOf(S.studentA), [device]);
    assert.equal((await get('/auth/me', { token: S.studentToken })).body.data.user.pushTokens, undefined, 'device tokens are never returned');

    // The same phone signed in to the librarian account moves there.
    assert.equal((await post('/auth/push-token', { token: S.libToken, body: { token: device, platform: 'android' } })).status, 200);
    const librarian = await m.User.findOne({ library: S.libA, role: 'librarian' }).lean();
    assert.deepEqual(await tokensOf(S.studentA), []);
    assert.deepEqual(await tokensOf(librarian._id), [device]);

    // Signing out on the phone removes it.
    assert.equal((await post('/auth/logout', { token: S.libToken, body: { pushToken: device } })).status, 200);
    assert.deepEqual(await tokensOf(librarian._id), []);
    // Logging out also ends that sign-in token on the server; sign in again for the later tests.
    assert.equal((await get('/auth/me', { token: S.libToken })).status, 401, 'a logged-out token is rejected');
    const again = await post('/auth/librarian/login', { body: { identifier: 'ravi@lib.test', password: 'Library@123' } });
    assert.equal(again.status, 200);
    S.libToken = again.body.data.token;
  });

  test('scheduler: expiry, reminders and forgotten check-outs', async () => {
    await post('/attendance/check-in', { token: S.libToken, body: { studentId: S.studentA } });
    await m.Attendance.updateOne({ student: S.studentA, status: 'in' }, { $set: { checkIn: new Date(Date.now() - 20 * 3_600_000) } });
    await m.StudentMembership.updateMany({ student: S.studentB }, { $set: { endDate: new Date(Date.now() - 60_000) } });
    const result = await scheduler.runMaintenance();
    assert.ok(result.expired >= 1);
    assert.ok(result.sessionsClosed >= 1);
    const closed = await m.Attendance.findOne({ student: S.studentA, autoClosed: true });
    assert.ok(closed, 'the forgotten session was closed automatically');
    assert.equal(closed.durationMinutes, 16 * 60);
    assert.equal(await m.Attendance.countDocuments({ student: S.studentA, status: 'in' }), 0);
    const b = await m.User.findById(S.studentB);
    assert.equal(b.membership.status, 'expired');
  });

  test('deactivated students are signed out and cannot log in', async () => {
    await patch(`/students/${S.studentA}/status`, { token: S.libToken, body: { isActive: false } });
    assert.equal((await get('/me/dashboard', { token: S.studentToken })).status, 401);
    assert.equal((await post('/auth/student/login', { body: { libraryId: S.libA, identifier: 'asha@s.test', password: 'Student@123' } })).status, 403);
    await patch(`/students/${S.studentA}/status`, { token: S.libToken, body: { isActive: true } });
  });

  test('forgot / reset password', async () => {
    outbox.length = 0;
    const res = await post('/auth/forgot-password', { body: { role: 'student', email: 'asha@s.test', libraryId: S.libA } });
    assert.equal(res.status, 200);
    const unknown = await post('/auth/forgot-password', { body: { role: 'student', email: 'nobody@s.test', libraryId: S.libA } });
    assert.equal(unknown.body.message, res.body.message, 'no account enumeration');
    const token = outbox.at(-1).text.match(/token=([a-f0-9]{64})/)[1];
    assert.equal((await post('/auth/reset-password', { body: { token, password: 'NewPass@123', confirmPassword: 'NewPass@123' } })).status, 200);
    assert.equal((await post('/auth/reset-password', { body: { token, password: 'NewPass@123', confirmPassword: 'NewPass@123' } })).status, 400, 'tokens are single use');
    assert.equal((await post('/auth/student/login', { body: { libraryId: S.libA, identifier: 'asha@s.test', password: 'NewPass@123' } })).status, 200);
  });

  test('suspension blocks students and librarian changes', async () => {
    await patch(`/admin/libraries/${S.libC}/status`, { token: S.adminToken, body: { status: 'suspended', reason: 'Documents pending' } });
    const cLogin = await post('/auth/librarian/login', { body: { identifier: 'kiran@lib.test', password: 'Library@123' } });
    const blocked = await post('/seats', { token: cLogin.body.data.token, body: { number: 'Z1' } });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'LIBRARY_NOT_OPERATIONAL');
    assert.equal((await get(`/libraries?stateId=${S.tg}`)).body.pagination.total, 1);
  });
});
