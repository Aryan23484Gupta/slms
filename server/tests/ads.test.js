/**
 * End-to-end tests for ads (settings, library plans, sponsor ads, placements) (real MongoDB, real HTTP).
 *
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/slms_test npm test
 *
 * Uses its own database (<name>_ads) which is DROPPED at the start.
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
  u.pathname = `${u.pathname.replace(/\/$/, '') || '/slms_test'}_ads`;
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
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - ads tests skipped`);

// Smallest valid PNG (1x1) - passes the server's magic-byte image check.
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe('Ads (MongoDB)', { skip: !available }, () => {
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
          email: `ads${n}@flow.test`,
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
    S.A = await lib('A', '9876511001');
    S.B = await lib('B', '9876511002');
    const student = async (libId, n, mobile) => {
      const res = await post('/auth/student/signup', { form: { libraryId: libId, name: `Student ${n}`, email: `s${n}@flow.test`, mobile, password: 'Student@123', confirmPassword: 'Student@123' } });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      return { id: res.body.data.user._id, token: res.body.data.token };
    };
    S.s1 = await student(S.A.id, 1, '9876512001');
    S.s2 = await student(S.B.id, 2, '9876512002');
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });


  const del = (p, o) => call('DELETE', p, o);
  const day = (offset) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

  test('ads are off by default; only admins can change settings', async () => {
    const r = await get('/ads?placement=student_home', { token: S.s1.token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.show, false);
    assert.equal(r.body.data.source, 'off');
    assert.equal((await get('/ads?placement=nope', { token: S.s1.token })).status, 422);
    assert.equal((await get('/ads?placement=student_home')).status, 401);
    assert.equal((await get('/admin/ads/settings', { token: S.A.token })).status, 403);
    assert.equal((await put('/admin/ads/settings', { token: S.s1.token, body: { source: 'both' } })).status, 403);
    const s = await get('/admin/ads/settings', { token: S.admin });
    assert.equal(s.status, 200);
    assert.equal(s.body.data.source, 'off');
    assert.equal(s.body.data.removeAdsPrice, 499);
    assert.equal(s.body.data.pages.student_home.enabled, true);
  });

  test('Google only: Google takes the main (native) spot, with test unit IDs until real ones are saved', async () => {
    assert.equal((await put('/admin/ads/settings', { token: S.admin, body: { source: 'nonsense' } })).status, 422);
    assert.equal((await put('/admin/ads/settings', { token: S.admin, body: { admob: { bannerUnit: { android: 'not-an-id' } } } })).status, 422);
    const saved = await put('/admin/ads/settings', { token: S.admin, body: { source: 'google' } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const r = (await get('/ads?placement=student_home', { token: S.s1.token })).body.data;
    assert.equal(r.show, true);
    assert.equal(r.local, null);
    assert.equal(r.google.slot, 'native');
    assert.equal(r.google.units.testMode, true);
    assert.equal(r.google.units.native.android, 'ca-app-pub-3940256099942544/2247696110');
    // Real IDs replace the test ones.
    await put('/admin/ads/settings', { token: S.admin, body: { admob: { nativeUnit: { android: 'ca-app-pub-1234567890123456/1234567890' } } } });
    const r2 = (await get('/ads?placement=student_home', { token: S.s1.token })).body.data;
    assert.equal(r2.google.units.native.android, 'ca-app-pub-1234567890123456/1234567890');
    assert.equal(r2.google.units.testMode, false);
    await put('/admin/ads/settings', { token: S.admin, body: { admob: { nativeUnit: { android: '' } } } });
    // Librarian placement only for librarians, student placements only for students.
    assert.equal((await get('/ads?placement=librarian_dashboard', { token: S.s1.token })).body.data.show, false);
    const lib = (await get('/ads?placement=librarian_dashboard', { token: S.A.token })).body.data;
    assert.equal(lib.show, true);
    assert.equal(lib.removeAds.price, 499);
    assert.equal((await get('/ads?placement=student_home', { token: S.A.token })).body.data.show, false);
  });

  test('banner and native switches, and a Google test ID of the wrong type', async () => {
    const home = async () => (await get('/ads?placement=student_home', { token: S.s1.token })).body.data;
    const admob = (body) => put('/admin/ads/settings', { token: S.admin, body: { admob: body } });
    // Google's interstitial test ID saved as the native unit: the native test unit is used instead.
    await admob({ nativeUnit: { android: 'ca-app-pub-3940256099942544/1033173712' } });
    assert.equal((await home()).google.units.native.android, 'ca-app-pub-3940256099942544/2247696110');
    assert.equal((await home()).google.units.testMode, true);
    await admob({ nativeUnit: { android: '' } });

    assert.equal((await admob({ nativeEnabled: 'no' })).status, 422);
    const off = await admob({ nativeEnabled: false });
    assert.equal(off.body.data.admob.nativeEnabled, false);
    assert.equal(off.body.data.admob.bannerEnabled, true);
    let r = await home();
    assert.equal(r.google.units.native, null);
    assert.equal(r.google.slot, 'banner');
    assert.ok(r.google.units.banner.android);
    await admob({ bannerEnabled: false });
    r = await home();
    assert.equal(r.google, null);
    assert.equal(r.show, false);
    await admob({ nativeEnabled: true });
    r = await home();
    assert.equal(r.google.units.banner, null);
    assert.equal(r.google.slot, 'native');
    await admob({ bannerEnabled: true });
  });

  test('sponsor ads: validation, targeting, dates and the placement rule', async () => {
    assert.equal((await post('/admin/ads/local', { token: S.admin, body: { startDate: day(-1), endDate: day(5) } })).status, 422, 'sponsor required');
    assert.equal((await post('/admin/ads/local', { token: S.admin, body: { sponsor: 'X', startDate: day(3), endDate: day(1), text: 'x' } })).status, 422, 'end before start');
    assert.equal((await post('/admin/ads/local', { token: S.admin, body: { sponsor: 'X', startDate: day(0), endDate: day(1), link: 'javascript:alert(1)' } })).status, 422, 'bad link');
    assert.equal((await post('/admin/ads/local', { token: S.admin, body: { sponsor: 'X', startDate: day(0), endDate: day(1), text: 'x', allLibraries: false } })).status, 422, 'needs libraries');
    assert.equal((await post('/admin/ads/local', { token: S.A.token, body: { sponsor: 'X', startDate: day(0), endDate: day(1), text: 'x' } })).status, 403);

    const a = await post('/admin/ads/local', { token: S.admin, body: { sponsor: 'Sharma Book Depot', title: 'Exam books 20% off', text: 'Near the bus stand', phone: '9876543210', link: 'https://example.com/books', startDate: day(0), endDate: day(10), allLibraries: false, libraries: [S.A.id] } });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    assert.equal(a.body.data.status, 'running');
    S.adA = a.body.data._id;
    const future = await post('/admin/ads/local', { token: S.admin, body: { sponsor: 'Later Ltd', text: 'Soon', startDate: day(3), endDate: day(10) } });
    assert.equal(future.body.data.status, 'scheduled');
    const homeOnly = await post('/admin/ads/local', { token: S.admin, body: { sponsor: 'Tiffin', text: 'Lunch', startDate: day(-2), endDate: day(2), placements: ['student_announcements'] } });
    assert.equal(homeOnly.status, 201);
    S.adTiffin = homeOnly.body.data._id;

    // Library A, source google: the sponsor ad is ignored.
    assert.equal((await get('/ads?placement=student_home', { token: S.s1.token })).body.data.local, null);
    await put('/admin/ads/settings', { token: S.admin, body: { source: 'both' } });
    const home = (await get('/ads?placement=student_home', { token: S.s1.token })).body.data;
    assert.equal(home.local.sponsor, 'Sharma Book Depot', 'targeted, running ad');
    assert.equal(home.google.slot, 'banner', 'Google moves to the bottom banner when a local ad runs');
    // Library B is not targeted by the Sharma ad and the Tiffin ad is announcements-only.
    const b = (await get('/ads?placement=student_home', { token: S.s2.token })).body.data;
    assert.equal(b.local, null);
    assert.equal(b.google.slot, 'native');
    const bAnn = (await get('/ads?placement=student_announcements', { token: S.s2.token })).body.data;
    assert.equal(bAnn.local.sponsor, 'Tiffin');

    // Local only: no Google at all.
    await put('/admin/ads/settings', { token: S.admin, body: { source: 'local' } });
    const lo = (await get('/ads?placement=student_home', { token: S.s1.token })).body.data;
    assert.equal(lo.google, null);
    assert.equal(lo.local.sponsor, 'Sharma Book Depot');
    assert.equal((await get('/ads?placement=student_home', { token: S.s2.token })).body.data.show, false, 'nothing local for B on home');

    // Paused ads stop showing.
    await put(`/admin/ads/local/${S.adA}`, { token: S.admin, body: { isActive: false } });
    assert.equal((await get('/ads?placement=student_home', { token: S.s1.token })).body.data.show, false);
    await put(`/admin/ads/local/${S.adA}`, { token: S.admin, body: { isActive: true } });

    const list = await get('/admin/ads/local', { token: S.admin });
    assert.equal(list.status, 200);
    assert.equal(list.body.data.length, 3);
  });

  test('per-page switch and per-library override', async () => {
    await put('/admin/ads/settings', { token: S.admin, body: { source: 'both', pages: { student_home: { enabled: false } } } });
    assert.equal((await get('/ads?placement=student_home', { token: S.s1.token })).body.data.show, false, 'page switched off');
    assert.equal((await get('/ads?placement=student_library', { token: S.s1.token })).body.data.show, true);
    await put('/admin/ads/settings', { token: S.admin, body: { pages: { student_home: { enabled: true, source: 'google' } } } });
    assert.equal((await get('/ads?placement=student_home', { token: S.s1.token })).body.data.local, null, 'page override google');
    // Library override wins over the page override.
    const o = await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { adSource: 'local' } });
    assert.equal(o.status, 200, JSON.stringify(o.body));
    const r = (await get('/ads?placement=student_home', { token: S.s1.token })).body.data;
    assert.equal(r.source, 'local');
    assert.equal(r.local.sponsor, 'Sharma Book Depot');
    await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { adSource: 'off' } });
    assert.equal((await get('/ads?placement=student_home', { token: S.s1.token })).body.data.show, false);
    await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { adSource: 'inherit' } });
    await put('/admin/ads/settings', { token: S.admin, body: { pages: { student_home: { source: 'inherit' } } } });
    assert.equal((await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { adSource: 'everything' } })).status, 422);
    assert.equal((await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.A.token, body: { tier: 'paid', paidUntil: day(30) } })).status, 403);
  });

  test('active subscription hides librarian ads only; students keep ads; librarian ads return on expiry', async () => {
    assert.equal((await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { tier: 'paid' } })).status, 422, 'needs a date');
    const p = await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { tier: 'paid', paidUntil: day(30), note: 'UPI 499' } });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.equal(p.body.data.planStatus.active, true);
    const s = (await get('/ads?placement=student_home', { token: S.s1.token })).body.data;
    assert.equal(s.show, true, 'students of a subscribed library still see ads');
    assert.equal(s.plan.active, true);
    const l = (await get('/ads?placement=librarian_dashboard', { token: S.A.token })).body.data;
    assert.equal(l.show, false, 'subscribed librarian sees no ads');
    assert.equal(l.reason, 'subscription');
    assert.equal((await get('/ads?placement=librarian_dashboard', { token: S.B.token })).body.data.show, true, 'other library unaffected');
    const libs = await get('/admin/libraries', { token: S.admin });
    assert.equal(libs.body.data.find((x) => String(x._id) === S.A.id).adPlan.tier, 'paid');

    // Expired yesterday -> librarian ads are back, and the librarian is told the plan expired.
    await m.Library.updateOne({ _id: S.A.id }, { $set: { 'adPlan.paidUntil': new Date(Date.now() - 86_400_000) } });
    const back = (await get('/ads?placement=librarian_dashboard', { token: S.A.token })).body.data;
    assert.equal(back.show, true);
    assert.equal(back.plan.expired, true);
    assert.equal((await get('/ads?placement=student_home', { token: S.s1.token })).body.data.show, true);
    await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { tier: 'free', paidUntil: null } });
  });

  test('admin Student ads / Librarian ads switches per library: OFF always wins, ON follows the subscription', async () => {
    // Only admins; strict booleans; persisted in MongoDB; immediate.
    assert.equal((await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.A.token, body: { studentAds: false } })).status, 403);
    assert.equal((await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { studentAds: 'no' } })).status, 422);
    const off = await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { studentAds: false } });
    assert.equal(off.status, 200, JSON.stringify(off.body));
    assert.deepEqual([off.body.data.adVisibility.students, off.body.data.adVisibility.librarians], [false, true]);
    assert.equal((await m.Library.findById(S.A.id).lean()).adVisibility.students, false, 'saved in MongoDB');
    const st = (await get('/ads?placement=student_home', { token: S.s1.token })).body.data;
    assert.equal(st.show, false);
    assert.equal(st.reason, 'admin_off');
    assert.equal((await get('/ads?placement=librarian_dashboard', { token: S.A.token })).body.data.show, true, 'librarian ads independent');
    assert.equal((await get('/ads?placement=student_home', { token: S.s2.token })).body.data.show, true, 'only the selected library changes');

    // Librarian OFF + no subscription: hidden. Librarian ON + active subscription: hidden. ON + free: shown.
    await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { studentAds: true, librarianAds: false } });
    assert.equal((await get('/ads?placement=librarian_dashboard', { token: S.A.token })).body.data.reason, 'admin_off');
    assert.equal((await get('/ads?placement=student_home', { token: S.s1.token })).body.data.show, true);
    await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { librarianAds: true, tier: 'paid', paidUntil: day(10) } });
    assert.equal((await get('/ads?placement=librarian_dashboard', { token: S.A.token })).body.data.reason, 'subscription');
    // Admin OFF beats everything, even a per-library source override.
    await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { tier: 'free', paidUntil: null, adSource: 'both', studentAds: false } });
    assert.equal((await get('/ads?placement=student_home', { token: S.s1.token })).body.data.show, false);
    await patch(`/admin/libraries/${S.A.id}/ads`, { token: S.admin, body: { adSource: 'inherit', studentAds: true } });
    // The list shows the switches.
    const row = (await get('/admin/libraries', { token: S.admin })).body.data.find((x) => String(x._id) === S.A.id);
    assert.equal(row.adVisibility.students, true);
  });

  test('sponsor ads: audience, All India / states / districts targeting, duplicates refused', async () => {
    await put('/admin/ads/settings', { token: S.admin, body: { source: 'local' } });
    // Libraries in Bihar > Buxar and Uttar Pradesh > Ghazipur.
    const bihar = await m.State.findOne({ name: 'Bihar' });
    const up = await m.State.findOne({ name: 'Uttar Pradesh' });
    const buxar = await m.City.findOne({ state: bihar._id, name: 'Buxar' });
    const patna = await m.City.findOne({ state: bihar._id, name: 'Patna' });
    const ghazipur = await m.City.findOne({ state: up._id, name: 'Ghazipur' });
    const mk = async (n, mobile, state, city) => {
      const res = await post('/auth/librarian/signup', {
        form: { name: `Owner ${n}`, email: `ads${n}@flow.test`, mobile, password: 'Library@123', confirmPassword: 'Library@123', libraryName: `Flow Library ${n}`, libraryAddress: 'Road 1', stateId: String(state._id), cityId: String(city._id), pincode: '802101', libraryContact: '06183123456' },
      });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      await patch(`/admin/libraries/${res.body.data.library._id}/status`, { token: S.admin, body: { status: 'approved' } });
      const st = await post('/auth/student/signup', { form: { libraryId: res.body.data.library._id, name: `Student ${n}`, email: `st${n}@flow.test`, mobile: `98765${mobile.slice(-5)}`.slice(0, 10), password: 'Student@123', confirmPassword: 'Student@123' } });
      assert.equal(st.status, 201, JSON.stringify(st.body));
      return { id: res.body.data.library._id, token: res.body.data.token, student: st.body.data.token };
    };
    const BX = await mk('BX', '9876513001', bihar, buxar);
    const PT = await mk('PT', '9876513002', bihar, patna);
    const GZ = await mk('GZ', '9876513003', up, ghazipur);
    // Pause the earlier ads so only the targeted ones compete.
    await m.LocalAd.updateMany({}, { $set: { isActive: false } });
    const create = (body) => post('/admin/ads/local', { token: S.admin, body: { startDate: day(0), endDate: day(10), ...body } });

    assert.equal((await create({ sponsor: 'Bad', text: 'x', targetScope: 'states' })).status, 422, 'states scope needs states');
    assert.equal((await create({ sponsor: 'Bad', text: 'x', targetScope: 'districts', targetStates: [String(up._id)], targetDistricts: [String(buxar._id)] })).status, 422, 'district outside chosen state');
    assert.equal((await create({ sponsor: 'Bad', text: 'x', audience: 'teachers' })).status, 422);

    const states = await create({ sponsor: 'Coaching Hub', title: 'BPSC batch', text: 'Bihar + UP', targetScope: 'states', targetStates: [String(bihar._id), String(up._id)], audience: 'students' });
    assert.equal(states.status, 201, JSON.stringify(states.body));
    const ofState = async (token, placement = 'student_home') => (await get(`/ads?placement=${placement}`, { token })).body.data.local?.sponsor || null;
    assert.equal(await ofState(BX.student), 'Coaching Hub');
    assert.equal(await ofState(GZ.student), 'Coaching Hub');
    assert.equal(await ofState(S.s1.token), null, 'Telangana is outside the chosen states');
    assert.equal(await ofState(BX.token, 'librarian_dashboard'), null, 'students-only ad is not shown to librarians');
    await put(`/admin/ads/local/${states.body.data._id}`, { token: S.admin, body: { isActive: false } });

    const district = await create({ sponsor: 'Buxar Stationery', text: 'Pens', targetScope: 'districts', targetStates: [String(bihar._id)], targetDistricts: [String(buxar._id)], audience: 'both' });
    assert.equal(district.status, 201, JSON.stringify(district.body));
    assert.equal(await ofState(BX.student), 'Buxar Stationery');
    assert.equal(await ofState(BX.token, 'librarian_dashboard'), 'Buxar Stationery', 'both audiences');
    assert.equal(await ofState(PT.student), null, 'Patna is in Bihar but not Buxar');
    assert.equal(await ofState(GZ.student), null);
    await put(`/admin/ads/local/${district.body.data._id}`, { token: S.admin, body: { isActive: false } });

    const gz = await create({ sponsor: 'Ghazipur Books', text: 'Books', targetScope: 'districts', targetDistricts: [String(ghazipur._id)], audience: 'librarians' });
    assert.equal(gz.status, 201);
    assert.deepEqual(gz.body.data.targetStates.map(String), [String(up._id)], 'state of the district is stored');
    assert.equal(await ofState(GZ.token, 'librarian_dashboard'), 'Ghazipur Books');
    assert.equal(await ofState(GZ.student), null, 'librarians-only');
    await put(`/admin/ads/local/${gz.body.data._id}`, { token: S.admin, body: { isActive: false } });

    const india = await create({ sponsor: 'All India Test Series', title: 'Mock tests', link: 'https://example.com/mock', targetScope: 'all_india' });
    assert.equal(india.status, 201);
    for (const t of [BX.student, PT.student, GZ.student, S.s1.token]) assert.equal(await ofState(t), 'All India Test Series');

    // Duplicate: same sponsor + title + link (case/space-insensitive) while the first is active.
    const twin = await create({ sponsor: '  all india TEST series ', title: 'mock  tests', link: 'https://example.com/mock/', targetScope: 'all_india' });
    assert.equal(twin.status, 409);
    assert.equal(twin.body.code, 'DUPLICATE_AD');
    // Paused copy is allowed, but switching it on while the other runs is refused.
    const paused = await create({ sponsor: 'All India Test Series', title: 'Mock tests', link: 'https://example.com/mock', isActive: false });
    assert.equal(paused.status, 201);
    assert.equal((await put(`/admin/ads/local/${paused.body.data._id}`, { token: S.admin, body: { isActive: true } })).status, 409);
    // Admin OFF for students still hides a targeted ad.
    await patch(`/admin/libraries/${BX.id}/ads`, { token: S.admin, body: { studentAds: false } });
    assert.equal(await ofState(BX.student), null);
    assert.equal(await ofState(PT.student), 'All India Test Series');
    await m.LocalAd.updateMany({ sponsor: 'Sharma Book Depot' }, { $set: { isActive: true } });
    await m.LocalAd.updateMany({ sponsor: 'All India Test Series' }, { $set: { isActive: false } });
    await put('/admin/ads/settings', { token: S.admin, body: { source: 'both' } });
  });

  test('views and taps are counted once per user per day', async () => {
    assert.equal((await post(`/ads/${S.adA}/view`, { token: S.s1.token, body: { placement: 'student_home' } })).body.data.counted, true);
    assert.equal((await post(`/ads/${S.adA}/view`, { token: S.s1.token, body: { placement: 'student_home' } })).body.data.counted, false);
    assert.equal((await post(`/ads/${S.adA}/tap`, { token: S.s1.token })).body.data.counted, true);
    assert.equal((await post(`/ads/${S.adA}/view`, { token: S.s2.token })).status, 404, 'not targeted at library B');
    assert.equal((await post('/ads/000000000000000000000000/view', { token: S.s1.token })).status, 404);
    const all = await get('/ads/all', { token: S.s1.token });
    assert.equal(all.status, 200);
    assert.ok(all.body.data.student_home && all.body.data.librarian_dashboard);
    const ad = (await get('/admin/ads/local', { token: S.admin })).body.data.find((x) => x._id === S.adA);
    assert.equal(ad.views, 1);
    assert.equal(ad.taps, 1);
    assert.equal(ad.ctr, 100);
  });

  test('banner upload, delete', async () => {
    const up = await put(`/admin/ads/local/${S.adA}/image`, { token: S.admin, form: { image: new Blob([PNG_1PX], { type: 'image/png' }) } });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.match(up.body.data.imageUrl, /ads\/banners\/[a-f0-9]{32}\.webp$/);
    assert.equal((await get('/ads?placement=student_home', { token: S.s1.token })).body.data.local.imageUrl, up.body.data.imageUrl);
    assert.equal((await del(`/admin/ads/local/${S.adA}/image`, { token: S.admin })).body.data.imageUrl, undefined);
    assert.equal((await del(`/admin/ads/local/${S.adTiffin}`, { token: S.admin })).status, 200);
    assert.equal((await del(`/admin/ads/local/${S.adTiffin}`, { token: S.admin })).status, 404);
  });
});
