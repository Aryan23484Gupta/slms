/**
 * Shift-wise management workflow tests against a real (local) MongoDB.
 *
 *   MONGODB_URI_SHIFTS_TEST=mongodb://127.0.0.1:27017/slms_shifts_test npm test
 *
 * The database is DROPPED at the start, so its name must contain "test". Skipped when MongoDB is
 * not reachable. Shift timings are built around the current time so check-in tests work any time.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'shift-test-jwt-secret-shift-test-jwt-secret';
process.env.QR_SECRET ||= 'shift-test-qr-secret';
process.env.EMAIL_TRANSPORT = 'memory';
process.env.SCAN_COOLDOWN_SECONDS = '0';
const MONGO_URI = process.env.MONGODB_URI_SHIFTS_TEST || 'mongodb://127.0.0.1:27017/slms_shifts_test';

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
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - shift workflow tests skipped`);

/** HH:mm in Asia/Kolkata, `offset` minutes from now (wrapping around midnight). */
function istTime(offset = 0) {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date());
  const minutes = Number(parts.find((p) => p.type === 'hour').value) * 60 + Number(parts.find((p) => p.type === 'minute').value);
  const t = (((minutes + offset) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

describe('Shift-wise management (MongoDB)', { skip: !available }, () => {
  let server;
  let base;
  let m;
  const S = {};
  let utrSeq = 100000;
  const nextUtr = () => `4${String((utrSeq += 7)).padStart(11, '0')}`;

  async function call(method, path, { token, body, form } = {}) {
    const headers = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (form) {
      payload = new FormData();
      for (const [k, v] of Object.entries(form)) payload.append(k, typeof v === 'object' ? JSON.stringify(v) : v);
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
    await m.User.create({ role: 'admin', name: 'Admin', email: 'admin@shift.test', mobile: '9000000001', password: 'Admin@12345' });
    const { createApp } = await import('../app.js');
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const tg = await m.State.findOne({ name: 'Telangana' });
    S.state = String(tg._id);
    S.city = String((await m.City.findOne({ state: tg._id, name: 'Hyderabad' }))._id);
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  async function newLibrary(n) {
    const res = await post('/auth/librarian/signup', {
      form: {
        name: `Owner ${n}`,
        email: `owner${n}@shift.test`,
        mobile: `98765100${n}1`,
        password: 'Library@123',
        confirmPassword: 'Library@123',
        libraryName: `Shift Library ${n}`,
        libraryAddress: 'Main Road',
        stateId: S.state,
        cityId: S.city,
        pincode: '500016',
        libraryContact: '04012345678',
      },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const admin = await post('/auth/admin/login', { body: { identifier: 'admin@shift.test', password: 'Admin@12345' } });
    await patch(`/admin/libraries/${res.body.data.library._id}/status`, { token: admin.body.data.token, body: { status: 'approved' } });
    return { id: res.body.data.library._id, token: res.body.data.token };
  }

  async function newStudent(name, mobile, libraryId = S.lib.id) {
    const res = await post('/auth/student/signup', { form: { libraryId, name, email: `${mobile}@stu.test`, mobile, password: 'Student@123', confirmPassword: 'Student@123' } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return { id: res.body.data.user._id, token: res.body.data.token };
  }

  test('setup: library, seats, plan, UPI', async () => {
    S.lib = await newLibrary(1);
    S.other = await newLibrary(2);
    const seats = await post('/seats', { token: S.lib.token, body: { mode: 'bulk', prefix: 'A-', start: 1, count: 4 } });
    assert.equal(seats.status, 201);
    const list = await get('/seats', { token: S.lib.token });
    S.seat = Object.fromEntries(list.body.data.seats.map((s) => [s.number, s._id]));
    const plan = await post('/memberships/plans', { token: S.lib.token, body: { name: 'Monthly', durationDays: 30, price: 1000 } });
    S.plan = plan.body.data._id;
    const quarter = await post('/memberships/plans', { token: S.lib.token, body: { name: 'Quarterly', durationDays: 90, price: 2700 } });
    S.quarter = quarter.body.data._id;
    const upi = await put(`/libraries/${S.lib.id}`, { token: S.lib.token, body: { paymentSettings: { acceptUpi: true, upiId: 'shiftlib@okaxis' } } });
    assert.equal(upi.status, 200, JSON.stringify(upi.body));
  });

  test('1-2. librarian creates shifts (validation, authorization)', async () => {
    const shift = (body) => post('/shifts', { token: S.lib.token, body });
    // "Now" shift contains the current time; "Later" starts 4 hours from now; both 2 hours long.
    const morning = await shift({ name: 'Morning', startTime: istTime(-60), endTime: istTime(60), capacity: 3, price: 900 });
    assert.equal(morning.status, 201, JSON.stringify(morning.body));
    const evening = await shift({ name: 'Evening', startTime: istTime(240), endTime: istTime(360), capacity: 2, price: 600 });
    assert.equal(evening.status, 201);
    const full = await shift({ name: 'Full Day', startTime: istTime(-120), endTime: istTime(420), capacity: 5, price: 1500 });
    assert.equal(full.status, 201);
    S.morning = morning.body.data._id;
    S.evening = evening.body.data._id;
    S.full = full.body.data._id;

    assert.equal((await shift({ name: 'morning', startTime: '05:00', endTime: '06:00', capacity: 1, price: 1 })).status, 409, 'names are unique (case-insensitive)');
    assert.equal((await shift({ name: 'Bad', startTime: '05:00', endTime: '05:00', capacity: 1, price: 1 })).status, 422, 'start must differ from end');
    assert.equal((await shift({ name: 'Bad', startTime: '5am', endTime: '06:00', capacity: 1, price: 1 })).status, 422);
    assert.equal((await shift({ name: 'Bad', startTime: '05:00', endTime: '06:00', capacity: 0, price: 1 })).status, 422);
    assert.equal((await post('/shifts', { body: { name: 'X' } })).status, 401, 'no token');

    const list = await get('/shifts', { token: S.lib.token });
    assert.equal(list.body.data.shifts.length, 3);
    assert.equal(list.body.data.shifts.find((s) => s.name === 'Morning').seatsAvailable, 4);

    // Another library cannot see or change these shifts.
    assert.equal((await put(`/shifts/${S.morning}`, { token: S.other.token, body: { price: 1 } })).status, 404);
    assert.equal((await get(`/shifts/${S.morning}/students`, { token: S.other.token })).status, 404);
    assert.equal((await get('/shifts', { token: S.other.token })).body.data.shifts.length, 0);
  });

  test('3. students view shifts, prices and seat availability', async () => {
    S.a = await newStudent('Asha', '9876600001');
    S.b = await newStudent('Bala', '9876600002');
    S.c = await newStudent('Chitra', '9876600003');
    assert.equal((await post('/shifts', { token: S.a.token, body: { name: 'X', startTime: '01:00', endTime: '02:00', capacity: 1, price: 1 } })).status, 403);

    const options = await get(`/me/shifts?planId=${S.quarter}`, { token: S.a.token });
    assert.equal(options.status, 200);
    assert.equal(options.body.data.enabled, true);
    const morning = options.body.data.shifts.find((s) => s.name === 'Morning');
    assert.equal(morning.planPrice, 2700, '900 per 30 days x 90 days');
    assert.equal(morning.seatsAvailable, 4);
    const seats = await get(`/me/shifts/${S.morning}/seats?planId=${S.plan}`, { token: S.a.token });
    assert.equal(seats.body.data.seats.length, 4);
    assert.equal(seats.body.data.seats[0].bookedBy, undefined, 'students never see who booked a seat');

    const quote = await get(`/me/membership/quote?planId=${S.plan}&shiftIds=${S.morning}`, { token: S.a.token });
    assert.equal(quote.body.data.price, 900);
  });

  test('4-5. membership request with shift + seat, UTR mandatory, combined shifts rules', async () => {
    const noShift = await post('/me/membership/request', { token: S.a.token, form: { planId: S.plan, method: 'cash' } });
    assert.equal(noShift.status, 400, 'a shift is required once the library has shifts');
    assert.equal(noShift.body.code, 'SHIFT_REQUIRED');
    const two = await post('/me/membership/request', { token: S.a.token, form: { planId: S.plan, method: 'cash', shifts: [{ shiftId: S.morning }, { shiftId: S.evening }] } });
    assert.equal(two.status, 400);
    assert.equal(two.body.code, 'SINGLE_SHIFT_ONLY');

    const noUtr = await post('/me/membership/request', { token: S.a.token, form: { planId: S.plan, method: 'upi', amount: 900, shifts: [{ shiftId: S.morning, seatId: S.seat['A-1'] }] } });
    assert.equal(noUtr.status, 422, 'UTR is mandatory for UPI');
    const badUtr = await post('/me/membership/request', { token: S.a.token, form: { planId: S.plan, method: 'upi', utr: '111111111111', amount: 900, shifts: [{ shiftId: S.morning, seatId: S.seat['A-1'] }] } });
    assert.equal(badUtr.status, 422, 'obviously fake UTR');
    const wrongAmount = await post('/me/membership/request', { token: S.a.token, form: { planId: S.plan, method: 'upi', utr: nextUtr(), amount: 1000, shifts: [{ shiftId: S.morning, seatId: S.seat['A-1'] }] } });
    assert.equal(wrongAmount.status, 422, 'amount must equal the shift price, not the plan price');

    S.utrA = nextUtr();
    const ok = await post('/me/membership/request', { token: S.a.token, form: { planId: S.plan, method: 'upi', utr: S.utrA, amount: 900, shifts: [{ shiftId: S.morning, seatId: S.seat['A-1'] }] } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.data.membership.amount, 900);
    assert.equal(ok.body.data.membership.shifts[0].seatNumber, 'A-1');
    assert.equal(ok.body.data.payment.verification.status, 'submitted');
    S.payA = ok.body.data.payment._id;
    S.memA = ok.body.data.membership._id;

    const dupUtr = await post('/me/membership/request', { token: S.b.token, form: { planId: S.plan, method: 'upi', utr: S.utrA, amount: 900, shifts: [{ shiftId: S.morning }] } });
    assert.equal(dupUtr.status, 409, 'a UTR can be used once');
    const again = await post('/me/membership/request', { token: S.a.token, form: { planId: S.plan, method: 'cash', shifts: [{ shiftId: S.evening }] } });
    assert.equal(again.status, 409, 'one pending request at a time');

    // Combined memberships once the librarian allows them; overlapping shifts never.
    await put(`/libraries/${S.lib.id}`, { token: S.lib.token, body: { settings: { allowMultipleShifts: true } } });
    const overlap = await get(`/me/membership/quote?planId=${S.plan}&shiftIds=${S.morning},${S.full}`, { token: S.c.token });
    assert.equal(overlap.status, 400);
    assert.equal(overlap.body.code, 'SHIFTS_OVERLAP');
    const combo = await get(`/me/membership/quote?planId=${S.plan}&shiftIds=${S.morning},${S.evening}`, { token: S.c.token });
    assert.equal(combo.body.data.price, 1500);
  });

  test('4. double booking prevention: same seat, same / overlapping / different shift', async () => {
    const sameShift = await post('/me/membership/request', { token: S.b.token, form: { planId: S.plan, method: 'cash', shifts: [{ shiftId: S.morning, seatId: S.seat['A-1'] }] } });
    assert.equal(sameShift.status, 409);
    assert.equal(sameShift.body.code, 'SEAT_UNAVAILABLE');
    const overlapping = await post('/me/membership/request', { token: S.b.token, form: { planId: S.plan, method: 'cash', shifts: [{ shiftId: S.full, seatId: S.seat['A-1'] }] } });
    assert.equal(overlapping.status, 409, 'Full Day overlaps Morning on the same seat');
    const evening = await post('/me/membership/request', { token: S.b.token, form: { planId: S.plan, method: 'cash', shifts: [{ shiftId: S.evening, seatId: S.seat['A-1'] }] } });
    assert.equal(evening.status, 201, 'A-1 is free in the evening');
    S.payB = evening.body.data.payment._id;
    S.memB = evening.body.data.membership._id;

    const morningSeats = await get(`/shifts/${S.morning}/seats`, { token: S.lib.token });
    const a01 = morningSeats.body.data.seats.find((s) => s.number === 'A-1');
    assert.equal(a01.state, 'booked');
    assert.equal(a01.bookedByName, 'Asha');
  });

  test('concurrent applications for the same seat: exactly one wins', async () => {
    const d = await newStudent('Dev', '9876600004');
    const e = await newStudent('Esha', '9876600005');
    const f = await newStudent('Farah', '9876600006');
    S.d = d;
    const results = await Promise.all(
      [d, e, f].map((s) => post('/me/membership/request', { token: s.token, form: { planId: S.plan, method: 'cash', shifts: [{ shiftId: S.morning, seatId: S.seat['A-3'] }] } })),
    );
    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409, 409], JSON.stringify(results.map((r) => r.body.message)));
    const holders = await m.SeatReservation.countDocuments({ seat: S.seat['A-3'], shift: S.morning, status: 'active' });
    assert.equal(holders, 1);
    S.dWon = results.findIndex((r) => r.status === 201);
  });

  test('capacity is enforced per shift', async () => {
    // Evening capacity is 2 and Bala already holds one place.
    const g = await newStudent('Gita', '9876600007');
    const h = await newStudent('Hari', '9876600008');
    const first = await post('/me/membership/request', { token: g.token, form: { planId: S.plan, method: 'cash', shifts: [{ shiftId: S.evening }] } });
    assert.equal(first.status, 201);
    const full = await post('/me/membership/request', { token: h.token, form: { planId: S.plan, method: 'cash', shifts: [{ shiftId: S.evening }] } });
    assert.equal(full.status, 409);
    assert.equal(full.body.code, 'SHIFT_FULL');
    // Cancelling frees the place again.
    const cancel = await del(`/me/membership/request/${first.body.data.membership._id}`, { token: g.token });
    assert.equal(cancel.status, 200);
    assert.equal((await post('/me/membership/request', { token: h.token, form: { planId: S.plan, method: 'cash', shifts: [{ shiftId: S.evening }] } })).status, 201);
  });

  test('5-8. payment verification activates the membership; dashboard and ID card show the shift', async () => {
    const pending = await get('/me/dashboard', { token: S.a.token });
    assert.equal(pending.body.data.membership.status, 'pending');
    const approve = await post(`/payments/${S.payA}/approve`, { token: S.lib.token, body: {} });
    assert.equal(approve.status, 200, JSON.stringify(approve.body));
    assert.equal((await post(`/payments/${S.payA}/approve`, { token: S.lib.token, body: {} })).status, 400, 'no duplicate activation');

    const dash = await get('/me/dashboard', { token: S.a.token });
    assert.equal(dash.body.data.membership.status, 'active');
    assert.equal(dash.body.data.membership.shifts[0].name, 'Morning');
    assert.equal(dash.body.data.membership.shifts[0].seatNumber, 'A-1');
    assert.equal(dash.body.data.membership.amount, 900);
    assert.ok(dash.body.data.membership.shifts[0].timeText.includes('M'));

    const card = await get('/me/id-card', { token: S.a.token });
    assert.equal(card.body.data.shiftName, 'Morning');
    assert.equal(card.body.data.seatNumber, 'A-1');
    assert.ok(card.body.data.shiftTiming);
    assert.match(card.body.data.verifyUrl, /\/verify\/[A-Za-z0-9_-]{32}$/, 'QR holds only a random token');
    const png = await get('/me/id-card/download', { token: S.a.token });
    assert.equal(png.status, 200);
    assert.match(png.type, /image\/png/);
    const pdf = await get('/me/id-card/download?format=pdf', { token: S.a.token });
    assert.match(pdf.type, /application\/pdf/);

    // Bala's evening cash request is confirmed at the desk.
    assert.equal((await patch(`/payments/${S.payB}/confirm`, { token: S.lib.token, body: { method: 'cash' } })).status, 200);
  });

  test('9. librarian views students shift-wise and filters memberships by shift', async () => {
    const morning = await get(`/shifts/${S.morning}/students`, { token: S.lib.token });
    assert.equal(morning.status, 200);
    const names = morning.body.data.students.map((s) => s.student.name);
    assert.ok(names.includes('Asha'));
    const list = await get(`/memberships?shift=${S.evening}`, { token: S.lib.token });
    assert.ok(list.body.data.every((x) => x.shifts.some((s) => s.shift === S.evening)));
    assert.ok(list.body.data.some((x) => x.student.name === 'Bala'));
  });

  test('13. shift-wise attendance: shift validation, no duplicate check-ins, re-entry', async () => {
    const inA = await post('/attendance/check-in', { token: S.lib.token, body: { studentId: S.a.id } });
    assert.equal(inA.status, 201, JSON.stringify(inA.body));
    assert.equal(inA.body.data.shift.name, 'Morning');
    assert.equal(inA.body.data.seat.number, 'A-1');
    const dup = await post('/attendance/check-in', { token: S.lib.token, body: { studentId: S.a.id } });
    assert.equal(dup.status, 409);
    assert.equal((await post('/attendance/check-out', { token: S.lib.token, body: { studentId: S.a.id } })).status, 200);
    const back = await post('/attendance/check-in', { token: S.lib.token, body: { studentId: S.a.id } });
    assert.equal(back.status, 201);
    assert.equal(back.body.data.attendance.visits, 2, 'the same shift record is re-opened');
    assert.equal(await m.Attendance.countDocuments({ student: S.a.id }), 1, 'one record per student, shift and day');

    const outside = await post('/attendance/check-in', { token: S.lib.token, body: { studentId: S.b.id } });
    assert.equal(outside.status, 403, 'Bala is an evening student');
    assert.equal(outside.body.code, 'OUTSIDE_SHIFT_HOURS');
    const wrongShift = await post('/attendance/check-in', { token: S.lib.token, body: { studentId: S.b.id, shiftId: S.morning } });
    assert.equal(wrongShift.status, 403);
    assert.equal(wrongShift.body.code, 'NOT_IN_SHIFT');

    // QR attendance uses the same shift validation.
    const qr = await get('/me/qr', { token: S.b.token });
    const scan = await post('/attendance/scan-qr', { token: S.lib.token, body: { qrData: qr.body.data.payload } });
    assert.equal(scan.status, 403);
    assert.equal(scan.body.code, 'OUTSIDE_SHIFT_HOURS');

    const report = await get('/attendance/shifts', { token: S.lib.token });
    assert.equal(report.status, 200);
    const morning = report.body.data.shifts.find((s) => s.shift.name === 'Morning');
    assert.equal(morning.present, 1);
    assert.equal(morning.rows.find((r) => r.student.name === 'Asha').status, 'present');
    const search = await get(`/attendance/shifts?shift=${S.morning}&search=Asha`, { token: S.lib.token });
    assert.equal(search.body.data.shifts.length, 1);
    assert.equal(search.body.data.shifts[0].rows.length, 1);
    const log = await get(`/attendance?shift=${S.morning}`, { token: S.lib.token });
    assert.equal(log.body.data.length, 1);
    const xlsx = await get('/attendance/shifts?format=xlsx', { token: S.lib.token });
    assert.equal(xlsx.status, 200);
    assert.equal((await post('/attendance/check-out', { token: S.lib.token, body: { studentId: S.a.id } })).status, 200);
  });

  test('10. librarian changes a shift / seat with availability checks', async () => {
    const full = await put(`/memberships/${S.memA}/shifts`, { token: S.lib.token, body: { shifts: [{ shiftId: S.evening, seatId: S.seat['A-2'] }] } });
    assert.equal(full.status, 409, 'Evening is full (capacity 2)');
    assert.equal(full.body.code, 'SHIFT_FULL');
    assert.equal((await put(`/shifts/${S.evening}`, { token: S.lib.token, body: { capacity: 3 } })).status, 200);
    const taken = await put(`/memberships/${S.memA}/shifts`, { token: S.lib.token, body: { shifts: [{ shiftId: S.evening, seatId: S.seat['A-1'] }] } });
    assert.equal(taken.status, 409, 'Bala holds A-1 in the evening');
    const ok = await put(`/memberships/${S.memA}/shifts`, { token: S.lib.token, body: { shifts: [{ shiftId: S.evening, seatId: S.seat['A-4'] }], reason: 'Exam timing' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.data.membership.shifts[0].name, 'Evening');
    const seats = await get(`/shifts/${S.morning}/seats`, { token: S.lib.token });
    assert.equal(seats.body.data.seats.find((s) => s.number === 'A-1').state, 'available', 'old seat released');
    const history = await get(`/students/${S.a.id}/history`, { token: S.lib.token });
    assert.ok(history.body.data.some((e) => e.type === 'shift_changed'));
  });

  test('11-12. shift change requests: student requests, librarian approves once', async () => {
    const req1 = await post('/me/shift-requests', { token: S.a.token, body: { toShiftId: S.morning, seatId: S.seat['A-1'], reason: 'Back to mornings' } });
    assert.equal(req1.status, 201, JSON.stringify(req1.body));
    assert.equal((await post('/me/shift-requests', { token: S.a.token, body: { toShiftId: S.full, reason: 'Another one' } })).status, 409, 'one pending request');
    const same = await post('/me/shift-requests', { token: S.b.token, body: { toShiftId: S.evening, reason: 'Same shift' } });
    assert.equal(same.status, 400);

    const list = await get('/shifts/requests', { token: S.lib.token });
    assert.equal(list.body.data.length, 1);
    assert.equal(list.body.data[0].availability.isAvailable, true);
    const [first, second] = await Promise.all([
      post(`/shifts/requests/${req1.body.data._id}/approve`, { token: S.lib.token, body: {} }),
      post(`/shifts/requests/${req1.body.data._id}/approve`, { token: S.lib.token, body: {} }),
    ]);
    assert.deepEqual([first.status, second.status].sort(), [200, 409], 'approved exactly once');
    const active = await m.SeatReservation.find({ membership: S.memA, status: 'active' }).lean();
    assert.equal(active.length, 1, 'no duplicate reservations');
    assert.equal(active[0].seatNumber, 'A-1');

    const mine = await get('/me/shift-requests', { token: S.a.token });
    assert.equal(mine.body.data[0].status, 'approved');

    const req2 = await post('/me/shift-requests', { token: S.a.token, body: { toShiftId: S.evening, reason: 'Trying evenings' } });
    const reject = await post(`/shifts/requests/${req2.body.data._id}/reject`, { token: S.lib.token, body: { reason: 'Evening is full' } });
    assert.equal(reject.status, 200);
    assert.equal((await post(`/shifts/requests/${req2.body.data._id}/approve`, { token: S.lib.token, body: {} })).status, 409);
  });

  test('membership management: extend, suspend, resume', async () => {
    const before = await m.StudentMembership.findById(S.memA).lean();
    const ext = await post(`/memberships/${S.memA}/extend`, { token: S.lib.token, body: { days: 10, amount: 300, paymentMethod: 'cash', reason: 'Exam month' } });
    assert.equal(ext.status, 200, JSON.stringify(ext.body));
    const after = await m.StudentMembership.findById(S.memA).lean();
    assert.equal(Math.round((after.endDate - before.endDate) / 86_400_000), 10);
    const res = await m.SeatReservation.findOne({ membership: S.memA, status: 'active' }).lean();
    assert.equal(res.endDate.getTime(), after.endDate.getTime(), 'seat booking extended too');
    assert.equal(ext.body.data.payment.amount, 300);

    assert.equal((await post(`/memberships/${S.memA}/suspend`, { token: S.lib.token, body: { reason: 'Rule violation' } })).status, 200);
    const blocked = await post('/attendance/check-in', { token: S.lib.token, body: { studentId: S.a.id } });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'MEMBERSHIP_SUSPENDED');
    const card = await get('/me/id-card', { token: S.a.token });
    assert.equal(card.body.data.status, 'suspended');
    assert.equal((await post(`/memberships/${S.memA}/resume`, { token: S.lib.token, body: {} })).status, 200);
    assert.equal((await get('/me/dashboard', { token: S.a.token })).body.data.membership.status, 'active');
  });

  test('renewal keeps the shift and seat', async () => {
    const renew = await post('/memberships/renew', { token: S.lib.token, body: { studentId: S.a.id, planId: S.plan, paymentMethod: 'cash' } });
    assert.equal(renew.status, 201, JSON.stringify(renew.body));
    assert.equal(renew.body.data.membership.status, 'upcoming');
    assert.equal(renew.body.data.membership.shifts[0].name, 'Morning');
    assert.equal(renew.body.data.membership.shifts[0].seatNumber, 'A-1');
    assert.equal(renew.body.data.membership.amount, 900);
    S.memA2 = renew.body.data.membership._id;
  });

  test('14. cancellation releases the seat; shift delete / deactivate rules', async () => {
    assert.equal((await del(`/shifts/${S.morning}`, { token: S.lib.token })).status, 409, 'in use');
    for (const id of [S.memA, S.memA2]) {
      const cancel = await post(`/memberships/${id}/cancel`, { token: S.lib.token, body: { reason: 'Leaving the city' } });
      assert.equal(cancel.status, 200, JSON.stringify(cancel.body));
    }
    assert.equal(await m.SeatReservation.countDocuments({ student: S.a.id, status: 'active' }), 0);
    const seats = await get(`/shifts/${S.morning}/seats`, { token: S.lib.token });
    assert.equal(seats.body.data.seats.find((s) => s.number === 'A-1').state, 'available');

    // Inactive shifts cannot be chosen.
    assert.equal((await patch(`/shifts/${S.full}/status`, { token: S.lib.token, body: { status: 'inactive' } })).status, 200);
    const opts = await get('/me/shifts', { token: S.c.token });
    assert.ok(!opts.body.data.shifts.some((s) => s.name === 'Full Day'));
    const inactive = await post('/me/membership/request', { token: S.c.token, form: { planId: S.plan, method: 'cash', shifts: [{ shiftId: S.full }] } });
    assert.equal(inactive.status, 400);
    assert.equal(inactive.body.code, 'SHIFT_INACTIVE');
    assert.equal((await del(`/shifts/${S.full}`, { token: S.lib.token })).status, 200, 'unused shifts can be deleted');
  });

  test('shift edits are checked against bookings', async () => {
    // Evening has Bala (A-1) and Hari: capacity cannot go below 2.
    const low = await put(`/shifts/${S.evening}`, { token: S.lib.token, body: { capacity: 1 } });
    assert.equal(low.status, 409);
    assert.equal(low.body.code, 'CAPACITY_TOO_LOW');
    const rename = await put(`/shifts/${S.evening}`, { token: S.lib.token, body: { name: 'Evening Batch', price: 650 } });
    assert.equal(rename.status, 200);
    const bala = await m.User.findById(S.b.id).lean();
    assert.equal(bala.membership.shifts[0].name, 'Evening Batch', 'current members see the new name');
  });

  test('membership expiry frees the seat for new dates', async () => {
    const membership = await m.StudentMembership.findById(S.memB);
    const yesterday = new Date(Date.now() - 86_400_000);
    membership.endDate = yesterday;
    await membership.save();
    await m.SeatReservation.updateMany({ membership: S.memB }, { $set: { endDate: yesterday } });
    const seats = await get(`/shifts/${S.evening}/seats`, { token: S.lib.token });
    assert.equal(seats.body.data.seats.find((s) => s.number === 'A-1').state, 'available');
  });

  test('11. analytics and unauthorized access', async () => {
    const stats = await get('/shifts/stats', { token: S.lib.token });
    assert.equal(stats.status, 200);
    const t = stats.body.data.totals;
    assert.equal(t.shifts, 2);
    assert.ok(t.revenue >= 900, `shift revenue recorded (${t.revenue})`);
    assert.ok('availableSeats' in t && 'todayAttendance' in t && 'pendingRequests' in t);
    const filtered = await get(`/shifts/stats?shift=${S.morning}&status=active`, { token: S.lib.token });
    assert.equal(filtered.body.data.shifts.length, 1);

    assert.equal((await get('/shifts/stats', { token: S.a.token })).status, 403, 'students cannot see analytics');
    assert.equal((await get('/shifts/requests', { token: S.other.token })).body.data.length, 0, 'other libraries see nothing');
    assert.equal((await put(`/memberships/${S.memB}/shifts`, { token: S.other.token, body: { shifts: [{ shiftId: S.morning }] } })).status, 404);
    assert.equal((await post(`/memberships/${S.memB}/extend`, { token: S.other.token, body: { days: 5 } })).status, 404);
    assert.equal((await get('/me/shifts')).status, 401);
  });

  test('legacy memberships without shifts keep working', async () => {
    const legacy = await newStudent('Legacy', '9876600009');
    const assign = await post('/memberships/assign', { token: S.lib.token, body: { studentId: legacy.id, planId: S.plan, paymentMethod: 'cash' } });
    assert.equal(assign.status, 201, JSON.stringify(assign.body));
    assert.equal(assign.body.data.membership.shifts.length, 0);
    const checkIn = await post('/attendance/check-in', { token: S.lib.token, body: { studentId: legacy.id } });
    assert.equal(checkIn.status, 201, JSON.stringify(checkIn.body));
    assert.equal(checkIn.body.data.shift, null);
    // A walk-in never gets a seat booked for the current shift (A-3 is held in Morning).
    assert.notEqual(checkIn.body.data.seat?.number, 'A-3');
    const card = await get('/me/id-card', { token: legacy.token });
    assert.equal(card.body.data.shiftName, 'Full day');
  });

  test('membership durations: shift price per month x months, less the discount', async () => {
    const list = await get('/shifts', { token: S.lib.token });
    assert.deepEqual(list.body.data.durations.filter((d) => d.status === 'active').map((d) => d.months), [1, 3, 6, 12], 'default month options');

    const student = await newStudent('Months', '9876600010');
    assert.equal((await put('/shifts/durations', { token: student.token, body: { durations: [{ months: 1 }] } })).status, 403);
    assert.equal((await put('/shifts/durations', { token: S.lib.token, body: { durations: [{ months: 0 }] } })).status, 422);
    assert.equal((await put('/shifts/durations', { token: S.lib.token, body: { durations: [] } })).status, 422);
    const saved = await put('/shifts/durations', { token: S.lib.token, body: { durations: [{ months: 1 }, { months: 3, discountPercent: 10 }] } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const active = saved.body.data.filter((d) => d.status === 'active');
    assert.deepEqual(active.map((d) => [d.months, d.discountPercent]), [[1, 0], [3, 10]]);
    assert.equal(saved.body.data.find((d) => d.months === 6).status, 'inactive', 'dropped options are deactivated, not deleted');
    const three = active.find((d) => d.months === 3)._id;

    // Students only see the month options while the library sells shifts.
    const mine = await get('/me/membership', { token: student.token });
    assert.deepEqual(mine.body.data.plans.map((p) => p.name), ['1 month', '3 months']);
    const pub = await get(`/libraries/${S.lib.id}`);
    assert.equal(pub.body.data.offerMode, 'shifts');
    assert.ok(pub.body.data.plans.every((p) => p.isShift));

    const night = await post('/shifts', { token: S.lib.token, body: { name: 'Night', startTime: istTime(480), endTime: istTime(540), capacity: 5, price: 1000 } });
    assert.equal(night.status, 201, JSON.stringify(night.body));
    const nightId = night.body.data._id;
    const quote = await get(`/shifts/quote?planId=${three}&shiftIds=${nightId}`, { token: S.lib.token });
    assert.equal(quote.body.data.total, 2700, '1000 x 3 months less 10%');
    const options = await get(`/me/shifts?planId=${three}`, { token: student.token });
    const nightOption = options.body.data.shifts.find((s) => s._id === nightId);
    assert.equal(nightOption.planPrice, 2700);
    assert.equal(nightOption.fullPrice, 3000);

    const noShift = await post('/memberships/assign', { token: S.lib.token, body: { studentId: student.id, planId: three, paymentMethod: 'cash' } });
    assert.equal(noShift.status, 400);
    assert.equal(noShift.body.code, 'SHIFT_REQUIRED');
    const assigned = await post('/memberships/assign', { token: S.lib.token, body: { studentId: student.id, planId: three, paymentMethod: 'cash', shifts: [{ shiftId: nightId }] } });
    assert.equal(assigned.status, 201, JSON.stringify(assigned.body));
    const membership = assigned.body.data.membership;
    assert.equal(membership.amount, 2700);
    assert.equal(membership.planSnapshot.durationDays, 90);
    assert.equal(membership.planSnapshot.name, '3 months');

    // Month options are edited in Shift Management only.
    const edit = await put(`/memberships/plans/${three}`, { token: S.lib.token, body: { price: 5 } });
    assert.equal(edit.body.code, 'DURATION_PLAN');
  });
});
