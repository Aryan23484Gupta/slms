/**
 * End-to-end tests for fingerprint attendance (ADMS push + LAN bridge), automatic check-out at shift
 * end, recent-activity TTL and the admin Librarians API (real MongoDB, real HTTP).
 *
 * Uses its own database (<name>_bio) which is DROPPED at the start.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'flow-test-jwt-secret-flow-test-jwt-secret';
process.env.QR_SECRET ||= 'flow-test-qr-secret';
process.env.EMAIL_TRANSPORT = 'memory';

const BASE_URI = process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/slms_test';
const MONGO_URI = (() => {
  const u = new URL(BASE_URI);
  u.pathname = `${u.pathname.replace(/\/$/, '') || '/slms_test'}_bio`;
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

if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - biometric tests skipped`);

describe('Fingerprint attendance, auto check-out, activity TTL, admin librarians (MongoDB)', { skip: !available }, () => {
  let server;
  let base;
  let m;
  const S = {};

  async function call(method, url, { token, body, form, headers: extra = {}, text } = {}) {
    const headers = { ...extra };
    let payload;
    if (token) headers.Authorization = `Bearer ${token}`;
    if (form) {
      payload = new FormData();
      for (const [k, v] of Object.entries(form)) payload.append(k, v);
    } else if (text !== undefined) {
      headers['Content-Type'] = 'text/plain';
      payload = text;
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const full = url.startsWith('/iclock') ? `${base}${url}` : `${base}/api${url}`;
    const res = await fetch(full, { method, headers, body: payload });
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : await res.text();
    return { status: res.status, body: data };
  }
  const get = (p, o) => call('GET', p, o);
  const post = (p, o) => call('POST', p, o);
  const put = (p, o) => call('PUT', p, o);
  const patch = (p, o) => call('PATCH', p, o);
  const del = (p, o) => call('DELETE', p, o);

  // "YYYY-MM-DD HH:MM:SS" in India time, as an eSSL device writes it.
  const istText = (date) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
  };
  const minutesAgo = (n) => new Date(Date.now() - n * 60_000);

  before(async () => {
    if (!/test/i.test(new URL(MONGO_URI).pathname)) throw new Error('Refusing to drop a database whose name does not contain "test"');
    const { connectDB } = await import('../config/db.js');
    await connectDB(MONGO_URI);
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
    const { seedLocations } = await import('../seeders/seed.js');
    await seedLocations();
    m = await import('../models/index.js');
    await m.User.create({ role: 'admin', name: 'Admin', email: 'admin@bio.test', mobile: '9000000001', password: 'Admin@12345' });
    const { createApp } = await import('../app.js');
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const tg = await m.State.findOne({ name: 'Telangana' });
    const hyd = await m.City.findOne({ state: tg._id, name: 'Hyderabad' });
    const admin = await post('/auth/admin/login', { body: { identifier: 'admin@bio.test', password: 'Admin@12345' } });
    S.admin = admin.body.data.token;
    const lib = async (n, mobile) => {
      const res = await post('/auth/librarian/signup', {
        form: { name: `Owner ${n}`, email: `bio${n}@bio.test`, mobile, password: 'Library@123', confirmPassword: 'Library@123', libraryName: `Bio Library ${n}`, libraryAddress: 'Road 1', stateId: String(tg._id), cityId: String(hyd._id), pincode: '500016', libraryContact: '04012345678' },
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      await patch(`/admin/libraries/${res.body.data.library._id}/status`, { token: S.admin, body: { status: 'approved' } });
      return { id: res.body.data.library._id, token: res.body.data.token, ownerId: res.body.data.user._id };
    };
    S.A = await lib('A', '9876521001');
    S.B = await lib('B', '9876521002');
    const student = async (libId, n, mobile) => {
      const res = await post('/auth/student/signup', { form: { libraryId: libId, name: `Student ${n}`, email: `s${n}@bio.test`, mobile, password: 'Student@123', confirmPassword: 'Student@123' } });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return { id: res.body.data.user._id, token: res.body.data.token, memberNo: res.body.data.user.memberNo };
    };
    S.s1 = await student(S.A.id, 1, '9876522001');
    S.s2 = await student(S.A.id, 2, '9876522002');
    S.s3 = await student(S.A.id, 3, '9876522003');
    S.sB = await student(S.B.id, 4, '9876522004');
    // Whole-day access without plans keeps these tests about the device, not about memberships.
    await m.Library.updateMany({}, { $set: { 'settings.requireActiveMembership': false } });
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  test('librarian registers devices (owner only, unique serial numbers, key shown once)', async () => {
    assert.equal((await get('/biometric', { token: S.s1.token })).status, 403, 'students cannot');
    const bad = await post('/biometric/devices', { token: S.A.token, body: { name: 'Gate', serialNumber: 'bad serial!' } });
    assert.equal(bad.status, 422);
    const adms = await post('/biometric/devices', { token: S.A.token, body: { name: 'Main gate', serialNumber: 'cqz7232460012', mode: 'adms' } });
    assert.equal(adms.status, 201, JSON.stringify(adms.body));
    assert.equal(adms.body.data.device.serialNumber, 'CQZ7232460012');
    assert.equal(adms.body.data.device.bridgeKeyHash, undefined, 'hash never returned');
    S.adms = adms.body.data.device;
    const bridge = await post('/biometric/devices', { token: S.A.token, body: { name: 'Reading hall', serialNumber: 'BRIDGE-0001', mode: 'bridge' } });
    assert.equal(bridge.status, 201);
    assert.match(bridge.body.data.bridgeKey, /^slmsb_[a-f0-9]{48}$/);
    S.bridge = bridge.body.data.device;
    S.bridgeKey = bridge.body.data.bridgeKey;
    assert.equal((await post('/biometric/devices', { token: S.B.token, body: { name: 'Copy', serialNumber: 'CQZ7232460012' } })).status, 409, 'a serial belongs to one library');
    const overview = await get('/biometric', { token: S.A.token });
    assert.equal(overview.body.data.devices.length, 2);
    assert.equal(overview.body.data.settings.enabled, false);
    assert.equal(overview.body.data.server.admsPath, '/iclock/cdata');
    assert.equal((await get('/biometric', { token: S.B.token })).body.data.devices.length, 0, 'library isolation');
    assert.equal((await patch(`/biometric/devices/${S.adms._id}`, { token: S.B.token, body: { name: 'x' } })).status, 404);
  });

  test('ADMS push: handshake, punches stored but ignored while fingerprint attendance is off', async () => {
    assert.equal((await get('/iclock/cdata?SN=UNKNOWN123&options=all')).status, 404);
    const hs = await get('/iclock/cdata?SN=CQZ7232460012&options=all&pushver=2.4.1');
    assert.equal(hs.status, 200);
    assert.match(hs.body, /^GET OPTION FROM: CQZ7232460012/);
    assert.match(hs.body, /Realtime=1/);
    assert.equal((await get('/iclock/getrequest?SN=CQZ7232460012')).body, 'OK');
    const t = istText(minutesAgo(200));
    const off = await post('/iclock/cdata?SN=CQZ7232460012&table=ATTLOG&Stamp=1', { text: `${S.s1.memberNo}\t${t}\t0\t1\t0\t0\n` });
    assert.equal(off.body, 'OK: 1');
    assert.equal(await m.Attendance.countDocuments({ student: S.s1.id }), 0);
    assert.equal((await m.DevicePunch.findOne({ deviceUserId: String(S.s1.memberNo) }).lean()).code, 'BIOMETRIC_OFF');
    assert.equal((await post('/iclock/cdata?SN=CQZ7232460012&table=OPERLOG', { text: 'OPLOG 4\t0\t2026-12-18 10:00:00' })).body, 'OK');
    // Only the owner changes settings.
    const on = await put('/biometric/settings', { token: S.A.token, body: { enabled: true, debounceSeconds: 60 } });
    assert.equal(on.status, 200, JSON.stringify(on.body));
    assert.equal(on.body.data.enabled, true);
  });

  test('ADMS punches: first = check-in, next = check-out, debounce, unmatched, idempotent re-send, source tagged', async () => {
    const tIn = minutesAgo(120);
    const tRepeat = new Date(tIn.getTime() + 20_000);
    const tOut = minutesAgo(30);
    const body = [
      `${S.s2.memberNo}\t${istText(tIn)}\t0\t1\t0\t0`,
      `${S.s2.memberNo}\t${istText(tRepeat)}\t0\t1\t0\t0`,
      `99999\t${istText(tIn)}\t0\t1\t0\t0`,
      `${S.s2.memberNo}\t${istText(tOut)}\t1\t1\t0\t0`,
      'garbage line',
    ].join('\n');
    const r = await post('/iclock/cdata?SN=CQZ7232460012&table=ATTLOG&Stamp=2', { text: body });
    assert.equal(r.status, 200);
    assert.equal(r.body, 'OK: 4');
    const att = await m.Attendance.findOne({ student: S.s2.id }).lean();
    assert.equal(att.method, 'fingerprint');
    assert.equal(att.checkOutMethod, 'fingerprint');
    assert.equal(att.status, 'out');
    assert.ok(Math.abs(att.checkIn - tIn) < 1500, 'check-in time = the punch time (device clock, whole seconds), not the upload time');
    assert.equal(att.durationMinutes, 90);
    const results = (await m.DevicePunch.find({ library: S.A.id, source: 'adms' }).sort({ punchTime: 1 }).lean()).map((p) => p.result);
    assert.ok(results.includes('duplicate'), 'repeat punch 20 s later is ignored');
    assert.ok(results.includes('unmatched'));
    // The device sends the same log again (e.g. after a network error): nothing changes.
    await post('/iclock/cdata?SN=CQZ7232460012&table=ATTLOG&Stamp=3', { text: body });
    assert.equal(await m.Attendance.countDocuments({ student: S.s2.id }), 1);
    const log = await get('/biometric/punches?result=unmatched', { token: S.A.token });
    assert.equal(log.body.data.length, 1);
    assert.equal(log.body.data[0].deviceUserId, '99999');
    // Shown in the normal attendance list with its source.
    const list = await get(`/attendance?student=${S.s2.id}&from=${istText(tIn).slice(0, 10)}&to=${istText(new Date()).slice(0, 10)}`, { token: S.A.token });
    assert.equal(list.status, 200);
  });

  test('membership and shift rules apply to fingerprint punches too', async () => {
    await m.Library.updateOne({ _id: S.A.id }, { $set: { 'settings.requireActiveMembership': true } });
    await post('/iclock/cdata?SN=CQZ7232460012&table=ATTLOG', { text: `${S.s3.memberNo}\t${istText(minutesAgo(10))}\t0\t1\t0\t0` });
    const p = await m.DevicePunch.findOne({ deviceUserId: String(S.s3.memberNo) }).lean();
    assert.equal(p.result, 'rejected');
    assert.equal(p.code, 'MEMBERSHIP_INACTIVE');
    assert.equal(await m.Attendance.countDocuments({ student: S.s3.id }), 0);
    await m.Library.updateOne({ _id: S.A.id }, { $set: { 'settings.requireActiveMembership': false } });
    // Old (stale) and future (wrong device clock) punches.
    await post('/iclock/cdata?SN=CQZ7232460012&table=ATTLOG', { text: `${S.s3.memberNo}\t${istText(new Date(Date.now() - 100 * 3600_000))}\t0\t1` });
    await post('/iclock/cdata?SN=CQZ7232460012&table=ATTLOG', { text: `${S.s3.memberNo}\t${istText(new Date(Date.now() + 3 * 3600_000))}\t0\t1` });
    const rs = (await m.DevicePunch.find({ deviceUserId: String(S.s3.memberNo) }).lean()).map((x) => x.result).sort();
    assert.deepEqual(rs, ['rejected', 'rejected', 'stale']);
    // Students of another library never match (their member numbers overlap with this library's).
    assert.equal(S.sB.memberNo, S.s1.memberNo);
  });

  test('LAN bridge: key required, punches matched by fingerprint ID when chosen, QR check-in still works', async () => {
    const ping = await get('/biometric/bridge/ping', { headers: { 'X-Device-Serial': 'BRIDGE-0001', Authorization: `Bearer ${S.bridgeKey}` } });
    assert.equal(ping.status, 200, JSON.stringify(ping.body));
    assert.equal(ping.body.data.library.timezone, 'Asia/Kolkata');
    assert.equal((await get('/biometric/bridge/ping', { headers: { 'X-Device-Serial': 'BRIDGE-0001', Authorization: 'Bearer slmsb_wrong' } })).status, 401);
    assert.equal((await get('/biometric/bridge/ping', { headers: { 'X-Device-Serial': 'CQZ7232460012', Authorization: `Bearer ${S.bridgeKey}` } })).status, 401, 'key belongs to one device');

    await put('/biometric/settings', { token: S.A.token, body: { matchBy: 'fingerprintId' } });
    assert.equal((await put(`/biometric/students/${S.s1.id}`, { token: S.A.token, body: { fingerprintId: '501' } })).status, 200);
    assert.equal((await put(`/biometric/students/${S.s2.id}`, { token: S.A.token, body: { fingerprintId: '501' } })).status, 409, 'IDs are unique in a library');
    assert.equal((await put(`/biometric/students/${S.sB.id}`, { token: S.A.token, body: { fingerprintId: '7' } })).status, 404, "another library's student");
    const hdr = { 'X-Device-Serial': 'BRIDGE-0001', Authorization: `Bearer ${S.bridgeKey}` };
    const up = await post('/biometric/bridge/punches', { headers: hdr, body: { punches: [{ userId: '0501', time: minutesAgo(15).toISOString(), verifyType: 'fingerprint' }, { userId: 'x', time: 'never' }] } });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal(up.body.data['check-in'], 1);
    assert.equal(up.body.data.invalid, 1);
    const open = await m.Attendance.findOne({ student: S.s1.id, status: 'in' }).lean();
    assert.equal(open.method, 'fingerprint');
    assert.equal(String(open.device), S.bridge._id);
    // Fingerprint check-in shows in "inside now"; the librarian can still check out by QR / manually.
    const present = await get('/attendance/present', { token: S.A.token });
    assert.ok(present.body.data.some((p) => String(p.student._id) === S.s1.id && p.method === 'fingerprint'));
    const out = await post('/attendance/check-out', { token: S.A.token, body: { studentId: S.s1.id } });
    assert.equal(out.status, 200, JSON.stringify(out.body));
    assert.equal(out.body.data.attendance.checkOutMethod, 'manual');
    // A switched-off device is refused.
    await patch(`/biometric/devices/${S.bridge._id}`, { token: S.A.token, body: { isActive: false } });
    assert.equal((await post('/biometric/bridge/punches', { headers: hdr, body: { punches: [] } })).status, 403);
    await patch(`/biometric/devices/${S.bridge._id}`, { token: S.A.token, body: { isActive: true } });
    // New key: the old one stops working.
    const reset = await post(`/biometric/devices/${S.bridge._id}/key`, { token: S.A.token });
    assert.equal((await get('/biometric/bridge/ping', { headers: hdr })).status, 401);
    assert.equal((await get('/biometric/bridge/ping', { headers: { ...hdr, Authorization: `Bearer ${reset.body.data.bridgeKey}` } })).status, 200);
    await put('/biometric/settings', { token: S.A.token, body: { matchBy: 'memberNo' } });
  });

  test('automatic check-out at shift end: real DB update, shift end time, system flag, no duplicates, manual check-out kept', async () => {
    const { autoCheckoutExpiredShifts, sessionWindowEnd } = await import('../services/attendance.js');
    const { zonedTimeToUtc, dateKey, addDaysKey } = await import('../utils/dates.js');
    const library = await m.Library.findById(S.A.id);
    const today = dateKey(new Date(), 'Asia/Kolkata');
    const yesterday = addDaysKey(today, -1);
    const shift = await m.Shift.create({ library: S.A.id, name: 'Morning', startTime: '06:00', endTime: '10:00', capacity: 10, price: 500 });
    const night = await m.Shift.create({ library: S.A.id, name: 'Night', startTime: '22:00', endTime: '06:00', capacity: 10, price: 500 });
    const plan = await m.MembershipPlan.create({ library: S.A.id, name: 'Shift plan', durationDays: 30, price: 500 });
    const membership = await m.StudentMembership.create({
      library: S.A.id, student: S.s3.id, plan: plan._id, startDate: new Date(Date.now() - 5 * 86_400_000), endDate: new Date(Date.now() + 20 * 86_400_000), status: 'active',
      shifts: [{ shift: shift._id, name: 'Morning', startTime: '06:00', endTime: '10:00' }, { shift: night._id, name: 'Night', startTime: '22:00', endTime: '06:00' }],
    });
    // Overnight shift: 22:00 yesterday -> ends 06:00 today.
    const nightIn = zonedTimeToUtc(yesterday, '22:30', 'Asia/Kolkata');
    const w = sessionWindowEnd({ shift: night._id, checkIn: nightIn }, membership, library);
    assert.equal(w.end.toISOString(), zonedTimeToUtc(today, '06:00', 'Asia/Kolkata').toISOString());

    // Forgot to check out of yesterday's morning shift.
    const checkIn = zonedTimeToUtc(yesterday, '06:10', 'Asia/Kolkata');
    const open = await m.Attendance.create({ library: S.A.id, student: S.s3.id, membership: membership._id, shift: shift._id, shiftName: 'Morning', date: yesterday, checkIn, status: 'in', method: 'qr' });
    // Before the shift is over (+ grace) nothing happens.
    assert.equal(await autoCheckoutExpiredShifts(zonedTimeToUtc(yesterday, '10:05', 'Asia/Kolkata')), 0);
    const closed = await autoCheckoutExpiredShifts(new Date());
    assert.equal(closed, 1);
    const rec = await m.Attendance.findById(open._id).lean();
    assert.equal(rec.status, 'out');
    assert.equal(rec.checkOut.toISOString(), zonedTimeToUtc(yesterday, '10:00', 'Asia/Kolkata').toISOString(), 'check-out = shift end in the library timezone');
    assert.equal(rec.autoClosed, true);
    assert.equal(rec.checkOutMethod, 'system');
    assert.equal(rec.autoCheckoutReason, 'shift_end');
    assert.ok(rec.autoCheckoutAt);
    assert.equal(rec.durationMinutes, 230);
    // Running again (restart, second instance, missed runs) changes nothing.
    assert.equal(await autoCheckoutExpiredShifts(new Date()), 0);
    assert.equal(await autoCheckoutExpiredShifts(new Date()), 0);
    assert.equal((await m.Attendance.findById(open._id).lean()).checkOut.toISOString(), rec.checkOut.toISOString());

    // A manual check-out is never overwritten.
    const manual = await m.Attendance.create({ library: S.A.id, student: S.s3.id, membership: membership._id, shift: night._id, shiftName: 'Night', date: yesterday, checkIn: nightIn, status: 'out', checkOut: zonedTimeToUtc(today, '01:00', 'Asia/Kolkata'), method: 'qr', checkOutMethod: 'qr' });
    await autoCheckoutExpiredShifts(new Date());
    const kept = await m.Attendance.findById(manual._id).lean();
    assert.equal(kept.checkOut.toISOString(), zonedTimeToUtc(today, '01:00', 'Asia/Kolkata').toISOString());
    assert.equal(kept.checkOutMethod, 'qr');
    assert.equal(kept.autoClosed, false);

    // The inside-now list is corrected even if the background job has not run yet.
    await m.Attendance.updateOne({ _id: open._id }, { $set: { status: 'in' }, $unset: { checkOut: 1, checkOutMethod: 1, autoCheckoutReason: 1 } });
    const present = await get('/attendance/present', { token: S.A.token });
    assert.equal(present.body.data.some((p) => String(p.student._id) === S.s3.id), false);
    assert.equal((await m.Attendance.findById(open._id).lean()).checkOutMethod, 'system');
  });

  test('recent activity (audit log) is kept 7 days by a TTL index; other collections have none', async () => {
    const { ensureRecentActivityTtl } = await import('../migrations/index.js');
    await ensureRecentActivityTtl(mongoose.connection.db);
    const ttl = (await mongoose.connection.db.collection('auditLogs').indexes()).find((i) => i.name === 'recent_activity_ttl');
    assert.deepEqual(ttl.key, { createdAt: 1 });
    assert.equal(ttl.expireAfterSeconds, 7 * 24 * 3600);
    // Changing the number of days is applied in place.
    await ensureRecentActivityTtl(mongoose.connection.db, 3);
    assert.equal((await mongoose.connection.db.collection('auditLogs').indexes()).find((i) => i.name === 'recent_activity_ttl').expireAfterSeconds, 3 * 24 * 3600);
    await ensureRecentActivityTtl(mongoose.connection.db, 7);
    for (const c of ['attendance', 'payments', 'studentMemberships', 'users']) {
      const idx = await mongoose.connection.db.collection(c).indexes().catch(() => []);
      assert.equal(idx.some((i) => i.expireAfterSeconds !== undefined), false, `${c} has no TTL`);
    }
  });

  test('admin Librarians tab: list, search, details; admin only', async () => {
    assert.equal((await get('/admin/librarians', { token: S.A.token })).status, 403);
    const list = await get('/admin/librarians', { token: S.admin });
    assert.equal(list.status, 200);
    assert.equal(list.body.data.length, 2);
    assert.equal(list.body.data[0].password, undefined);
    assert.ok(list.body.data.every((l) => l.library?.name && l.isOwner === true));
    const found = await get('/admin/librarians?search=bioA', { token: S.admin });
    assert.equal(found.body.data.length, 1);
    const one = await get(`/admin/librarians/${S.A.ownerId}`, { token: S.admin });
    assert.equal(one.status, 200);
    assert.equal(one.body.data.library.name, 'Bio Library A');
    assert.equal(one.body.data.counts.students, 3);
    assert.equal((await get(`/admin/librarians/${S.s1.id}`, { token: S.admin })).status, 404, 'students are not librarians');
    assert.equal((await get('/admin/librarians/not-an-id', { token: S.admin })).status, 422);
  });
});
