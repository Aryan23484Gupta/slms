/**
 * Profile photo and library logo storage (Supabase Storage).
 *
 * A small fake of the Supabase Storage HTTP API runs in-process, so the real @supabase/supabase-js
 * client is exercised without a Supabase project. The API part needs MongoDB (same as api.test.js):
 *
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/slms_storage_test npm test
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import mongoose from 'mongoose';
import { createCanvas } from '@napi-rs/canvas';

/* ---------- fake Supabase Storage ---------- */
const BUCKET = 'slms-media';
const objects = new Map(); // path -> Buffer
const calls = [];
let failUploads = false;

const fake = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const url = new URL(req.url, 'http://x');
  const p = decodeURIComponent(url.pathname);
  calls.push({ method: req.method, path: p, auth: req.headers.authorization || '' });
  const json = (status, data) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(data));
  };
  const objPrefix = `/storage/v1/object/${BUCKET}/`;
  const pubPrefix = `/storage/v1/object/public/${BUCKET}/`;
  if (req.method === 'GET' && p === `/storage/v1/bucket/${BUCKET}`) return json(200, { id: BUCKET, name: BUCKET, public: true });
  if (req.method === 'POST' && p.startsWith(objPrefix)) {
    if (failUploads) return json(500, { statusCode: '500', error: 'Internal', message: 'storage down' });
    const key = p.slice(objPrefix.length);
    if (objects.has(key)) return json(409, { statusCode: '409', error: 'Duplicate', message: 'exists' });
    objects.set(key, body);
    return json(200, { Key: `${BUCKET}/${key}`, Id: key });
  }
  if (req.method === 'DELETE' && p === `/storage/v1/object/${BUCKET}`) {
    const { prefixes = [] } = JSON.parse(body.toString() || '{}');
    const removed = prefixes.filter((k) => objects.delete(k)).map((name) => ({ name }));
    return json(200, removed);
  }
  if (req.method === 'GET' && (p.startsWith(objPrefix) || p.startsWith(pubPrefix))) {
    const key = p.startsWith(pubPrefix) ? p.slice(pubPrefix.length) : p.slice(objPrefix.length);
    if (!objects.has(key)) return json(404, { statusCode: '404', error: 'not_found', message: 'Object not found' });
    res.writeHead(200, { 'content-type': 'image/webp' });
    return res.end(objects.get(key));
  }
  return json(404, { message: `unhandled ${req.method} ${p}` });
});
await new Promise((r) => fake.listen(0, '127.0.0.1', r));
const SUPA_URL = `http://127.0.0.1:${fake.address().port}`;

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'storage-test-jwt-secret-storage-test-jwt';
process.env.QR_SECRET ||= 'storage-test-qr-secret';
process.env.EMAIL_TRANSPORT = 'memory';
process.env.SUPABASE_URL = SUPA_URL;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'sb_secret_test_only_key';
process.env.SUPABASE_BUCKET_NAME = BUCKET;

const storage = await import('../services/storage.js');

/* ---------- image helpers ---------- */
async function makeImage(format, width = 300, height = 200) {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(0, 0, width / 2, height / 2);
  return canvas.encode(format, format === 'png' ? undefined : 90);
}
const isWebp = (buf) => buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';

describe('storage service (unit)', () => {
  test('reads image dimensions from headers', async () => {
    assert.deepEqual(storage.imageDimensions(await makeImage('png', 123, 45)), { width: 123, height: 45 });
    assert.deepEqual(storage.imageDimensions(await makeImage('jpeg', 321, 54)), { width: 321, height: 54 });
    assert.deepEqual(storage.imageDimensions(await makeImage('webp', 99, 77)), { width: 99, height: 77 });
    assert.equal(storage.imageDimensions(Buffer.from('not an image at all, just text')), null);
  });

  test('re-encodes to WebP, shrinks large images and rejects fakes and pixel bombs', async () => {
    const out = await storage.normalizeImage(await makeImage('jpeg', 2000, 1000));
    assert.ok(isWebp(out));
    assert.deepEqual(storage.imageDimensions(out), { width: 640, height: 320 });
    const small = await storage.normalizeImage(await makeImage('png', 100, 80));
    assert.deepEqual(storage.imageDimensions(small), { width: 100, height: 80 });
    await assert.rejects(storage.normalizeImage(Buffer.from('GIF89a........')), { status: 400 });
    // PNG header claiming 20000 x 20000 pixels: refused before decoding
    const bomb = Buffer.from(await makeImage('png', 10, 10));
    bomb.writeUInt32BE(20000, 16);
    bomb.writeUInt32BE(20000, 20);
    await assert.rejects(storage.normalizeImage(bomb), { status: 400 });
    // Valid header, corrupt data
    const broken = Buffer.concat([(await makeImage('png', 10, 10)).subarray(0, 40), Buffer.alloc(50)]);
    await assert.rejects(storage.normalizeImage(broken), { status: 400 });
  });

  test('only deletes paths it created (no traversal, no other folders)', () => {
    assert.ok(storage.isManagedPath(`profiles/students/${'a'.repeat(32)}.webp`));
    assert.ok(storage.isManagedPath(`libraries/logos/${'0'.repeat(32)}.webp`));
    for (const bad of [
      '../secrets.txt',
      `profiles/students/../../x/${'a'.repeat(32)}.webp`,
      `payments/${'a'.repeat(32)}.webp`,
      `profiles/students/${'a'.repeat(31)}.webp`,
      `profiles/students/${'a'.repeat(32)}.png`,
      '',
      null,
    ]) {
      assert.equal(storage.isManagedPath(bad), false, String(bad));
    }
    const key = `profiles/librarians/${'b'.repeat(32)}.webp`;
    assert.equal(storage.pathFromUrl(`${SUPA_URL}/storage/v1/object/public/${BUCKET}/${key}`), key);
    assert.equal(storage.pathFromUrl(`${SUPA_URL}/storage/v1/object/public/other-bucket/${key}`), null);
    assert.equal(storage.pathFromUrl(`https://evil.example/storage/v1/object/public/${BUCKET}/${key}`), null);
  });

  test('store and delete go through the Supabase API with the service key', async () => {
    const stored = await storage.storeImage('libraryLogo', { buffer: await makeImage('png') });
    assert.match(stored.path, /^libraries\/logos\/[a-f0-9]{32}\.webp$/);
    assert.equal(stored.url, `${SUPA_URL}/storage/v1/object/public/${BUCKET}/${stored.path}`);
    assert.ok(isWebp(objects.get(stored.path)));
    assert.ok(calls.at(-1).auth.includes('sb_secret_test_only_key'));
    await storage.deleteImage(stored);
    assert.equal(objects.has(stored.path), false);
    await storage.deleteImage({ path: '../../etc/passwd' }); // ignored, never throws
  });
});

/* ---------- API (needs MongoDB) ---------- */
const MONGO_URI = process.env.MONGODB_URI_TEST ? process.env.MONGODB_URI_TEST.replace(/\/([^/?]+)(\?|$)/, '/$1_storage$2') : 'mongodb://127.0.0.1:27017/slms_storage_test';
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
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - storage API tests skipped`);

describe('profile photo and logo API (MongoDB + fake Supabase)', { skip: !available }, () => {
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
      for (const [k, v] of Object.entries(form)) {
        if (v && typeof v === 'object' && v.data) payload.append(k, new Blob([v.data], { type: v.type }), v.name);
        else payload.append(k, v);
      }
    } else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${base}/api${path}`, { method, headers, body: payload });
    const type = res.headers.get('content-type') || '';
    return { status: res.status, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  }
  const file = async (name = 'photo.jpg', type = 'image/jpeg', format = 'jpeg', w = 400, h = 400) => ({ name, type, data: await makeImage(format, w, h) });

  before(async () => {
    if (!/test/i.test(new URL(MONGO_URI).pathname)) throw new Error('Refusing to drop a database whose name does not contain "test"');
    const { connectDB } = await import('../config/db.js');
    await connectDB(MONGO_URI);
    await mongoose.connection.dropDatabase();
    await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
    const { seedLocations } = await import('../seeders/seed.js');
    await seedLocations();
    m = await import('../models/index.js');
    const { createApp } = await import('../app.js');
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
    const state = await m.State.findOne({ name: 'Telangana' });
    S.stateId = state._id.toString();
    S.cityId = (await m.City.findOne({ state: state._id, name: 'Hyderabad' }))._id.toString();
  });

  after(async () => {
    server?.close();
    fake.close();
    await mongoose.disconnect();
  });

  const signupLibrarian = async (n, form = {}) =>
    call('POST', '/auth/librarian/signup', {
      form: {
        name: `Owner ${n}`,
        email: `owner${n}@test.local`,
        mobile: `98765432${n}${n}`,
        password: 'Owner@1234',
        confirmPassword: 'Owner@1234',
        libraryName: `Library ${n}`,
        libraryAddress: '1 Main Road',
        stateId: S.stateId,
        cityId: S.cityId,
        pincode: '500001',
        libraryContact: `98765432${n}${n}`,
        ...form,
      },
    });

  test('librarian signup stores the logo in libraries/logos and keeps URL + path in MongoDB', async () => {
    const r = await signupLibrarian(1, { logo: await file('logo.png', 'image/png', 'png') });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    S.lib1 = r.body.data.library;
    S.libToken = r.body.data.token;
    const lib = await m.Library.findById(S.lib1._id).lean();
    assert.match(lib.logoPath, /^libraries\/logos\/[a-f0-9]{32}\.webp$/);
    assert.equal(lib.logo, `${SUPA_URL}/storage/v1/object/public/${BUCKET}/${lib.logoPath}`);
    assert.ok(objects.has(lib.logoPath));
    // The public URL serves the image
    const pub = await fetch(lib.logo);
    assert.equal(pub.status, 200);

    // Approve so students can join.
    await m.Library.updateOne({ _id: S.lib1._id }, { status: 'approved' });
    const r2 = await signupLibrarian(2);
    assert.equal(r2.status, 201);
    S.lib2 = r2.body.data.library;
    S.lib2Token = r2.body.data.token;
    await m.Library.updateOne({ _id: S.lib2._id }, { status: 'approved' });
  });

  test('a failed signup does not leave an orphaned image behind', async () => {
    const before = objects.size;
    const r = await signupLibrarian(1, { logo: await file('logo.png', 'image/png', 'png') }); // duplicate email
    assert.equal(r.status, 409);
    await new Promise((res) => setTimeout(res, 100));
    assert.equal(objects.size, before);
  });

  test('student signup with a photo, then the student replaces it (old image deleted)', async () => {
    const r = await call('POST', '/auth/student/signup', {
      form: { libraryId: S.lib1._id, name: 'Asha Student', email: 'asha@test.local', mobile: '9123456780', password: 'Student@123', confirmPassword: 'Student@123', photo: await file() },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    S.studentToken = r.body.data.token;
    S.studentId = r.body.data.user._id;
    assert.equal(r.body.data.user.avatarPath, undefined, 'storage path is not exposed in user JSON');
    const first = await m.User.findById(S.studentId).lean();
    assert.match(first.avatarPath, /^profiles\/students\/[a-f0-9]{32}\.webp$/);
    assert.ok(objects.has(first.avatarPath));

    const up = await call('PUT', '/auth/me/avatar', { token: S.studentToken, form: { avatar: await file('new.webp', 'image/webp', 'webp') } });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    assert.equal(up.body.success, true);
    assert.equal(up.body.message, 'Profile photo updated');
    const second = await m.User.findById(S.studentId).lean();
    assert.notEqual(second.avatarPath, first.avatarPath);
    assert.equal(up.body.data.user.avatar, second.avatar);
    assert.ok(objects.has(second.avatarPath));
    assert.equal(objects.has(first.avatarPath), false, 'replaced image is deleted');
  });

  test('librarian photo goes to profiles/librarians', async () => {
    const up = await call('PUT', '/auth/me/avatar', { token: S.libToken, form: { avatar: await file('me.png', 'image/png', 'png') } });
    assert.equal(up.status, 200);
    const u = await m.User.findOne({ email: 'owner1@test.local' }).lean();
    assert.match(u.avatarPath, /^profiles\/librarians\//);
  });

  test('rejects wrong types, spoofed files, oversized files and missing files without touching the profile', async () => {
    const before = await m.User.findById(S.studentId).lean();
    const gif = await call('PUT', '/auth/me/avatar', { token: S.studentToken, form: { avatar: { name: 'a.gif', type: 'image/gif', data: Buffer.from('GIF89a') } } });
    assert.equal(gif.status, 400);
    const spoof = await call('PUT', '/auth/me/avatar', { token: S.studentToken, form: { avatar: { name: 'a.png', type: 'image/png', data: Buffer.from('<script>alert(1)</script>') } } });
    assert.equal(spoof.status, 400);
    assert.equal(spoof.body.message, 'The uploaded file is not a valid image');
    const badExt = await call('PUT', '/auth/me/avatar', { token: S.studentToken, form: { avatar: { ...(await file()), name: 'photo.exe' } } });
    assert.equal(badExt.status, 400);
    const big = await call('PUT', '/auth/me/avatar', { token: S.studentToken, form: { avatar: { name: 'big.png', type: 'image/png', data: Buffer.concat([await makeImage('png', 50, 50), Buffer.alloc(2 * 1024 * 1024)]) } } });
    assert.equal(big.status, 400);
    assert.match(big.body.message, /max 2 MB/);
    const none = await call('PUT', '/auth/me/avatar', { token: S.studentToken, form: { name: 'x' } });
    assert.equal(none.status, 400);
    const after = await m.User.findById(S.studentId).lean();
    assert.equal(after.avatar, before.avatar);
    assert.equal(after.avatarPath, before.avatarPath);
  });

  test('a storage outage returns 502 and keeps the existing photo', async () => {
    const before = await m.User.findById(S.studentId).lean();
    failUploads = true;
    try {
      const r = await call('PUT', '/auth/me/avatar', { token: S.studentToken, form: { avatar: await file() } });
      assert.equal(r.status, 502);
      assert.equal(r.body.code, 'STORAGE_UNAVAILABLE');
    } finally {
      failUploads = false;
    }
    const after = await m.User.findById(S.studentId).lean();
    assert.equal(after.avatarPath, before.avatarPath);
    assert.ok(objects.has(after.avatarPath));
  });

  test('permissions: login required, students cannot change logos, librarians only reach their own students', async () => {
    assert.equal((await call('PUT', '/auth/me/avatar', { form: { avatar: await file() } })).status, 401);
    assert.equal((await call('DELETE', '/auth/me/avatar')).status, 401);
    assert.equal((await call('PUT', '/libraries/mine/logo', { token: S.studentToken, form: { logo: await file() } })).status, 403);
    assert.equal((await call('DELETE', '/libraries/mine/logo', { token: S.studentToken })).status, 403);
    // Library 2's librarian cannot touch a student of library 1
    assert.equal((await call('PUT', `/students/${S.studentId}/avatar`, { token: S.lib2Token, form: { avatar: await file() } })).status, 404);
    assert.equal((await call('DELETE', `/students/${S.studentId}/avatar`, { token: S.lib2Token })).status, 404);
    // A librarian who is not the owner cannot change the logo
    const other = await m.User.create({ role: 'librarian', name: 'Helper', email: 'helper@test.local', mobile: '9555555555', password: 'Helper@123', library: S.lib1._id });
    const login = await call('POST', '/auth/librarian/login', { body: { identifier: other.email, password: 'Helper@123' } });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    const denied = await call('PUT', '/libraries/mine/logo', { token: login.body.data.token, form: { logo: await file() } });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.code, 'OWNER_ONLY');
  });

  test('owner replaces and removes the library logo', async () => {
    const before = await m.Library.findById(S.lib1._id).lean();
    const up = await call('PUT', '/libraries/mine/logo', { token: S.libToken, form: { logo: await file('logo.jpg', 'image/jpeg', 'jpeg', 1200, 900) } });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    const mid = await m.Library.findById(S.lib1._id).lean();
    assert.equal(up.body.data.logo, mid.logo);
    assert.equal(objects.has(before.logoPath), false);
    assert.deepEqual(storage.imageDimensions(objects.get(mid.logoPath)), { width: 640, height: 480 });

    const del = await call('DELETE', '/libraries/mine/logo', { token: S.libToken });
    assert.equal(del.status, 200);
    assert.equal(del.body.data.logo, null);
    const after = await m.Library.findById(S.lib1._id).lean();
    assert.equal(after.logo, undefined);
    assert.equal(after.logoPath, undefined);
    assert.equal(objects.has(mid.logoPath), false);
  });

  test('librarian sets a student photo of their own library', async () => {
    const up = await call('PUT', `/students/${S.studentId}/avatar`, { token: S.libToken, form: { avatar: await file() } });
    assert.equal(up.status, 200, JSON.stringify(up.body));
    const s = await m.User.findById(S.studentId).lean();
    assert.match(s.avatarPath, /^profiles\/students\//);
    assert.equal(up.body.data.avatar, s.avatar);
  });

  test('ID card PNG and PDF draw the photo and logo stored in Supabase (librarian and student)', async () => {
    // Give the library a logo again (it was removed above).
    assert.equal((await call('PUT', '/libraries/mine/logo', { token: S.libToken, form: { logo: await file('l.png', 'image/png', 'png') } })).status, 200);
    calls.length = 0;
    const withPhoto = await call('GET', `/students/${S.studentId}/id-card/download?format=png`, { token: S.libToken });
    assert.equal(withPhoto.status, 200);
    assert.ok(calls.some((c) => c.method === 'GET' && c.path.startsWith(`/storage/v1/object/${BUCKET}/profiles/students/`)), 'photo downloaded through the SDK');
    assert.ok(calls.some((c) => c.method === 'GET' && c.path.startsWith(`/storage/v1/object/${BUCKET}/libraries/logos/`)), 'logo downloaded through the SDK');
    const own = await call('GET', '/me/id-card/download?format=pdf', { token: S.studentToken });
    assert.equal(own.status, 200);
    assert.equal(own.body.subarray(0, 4).toString(), '%PDF');
    // Without the photo the card image is different (the photo really is drawn).
    const s = await m.User.findById(S.studentId).lean();
    await m.User.updateOne({ _id: S.studentId }, { $unset: { avatar: 1 } });
    const withoutPhoto = await call('GET', `/students/${S.studentId}/id-card/download?format=png`, { token: S.libToken });
    assert.notDeepEqual(withoutPhoto.body, withPhoto.body);
    await m.User.updateOne({ _id: S.studentId }, { avatar: s.avatar });
  });

  test('student removes their own photo; old records with /uploads URLs keep working', async () => {
    const s = await m.User.findById(S.studentId).lean();
    const del = await call('DELETE', '/auth/me/avatar', { token: S.studentToken });
    assert.equal(del.status, 200);
    assert.equal(del.body.data.user.avatar, undefined);
    assert.equal(objects.has(s.avatarPath), false);
    const again = await call('DELETE', '/auth/me/avatar', { token: S.studentToken });
    assert.equal(again.status, 200);

    // Legacy record: avatar on local disk, no avatarPath. Replacing it must still work.
    await m.User.updateOne({ _id: S.studentId }, { avatar: '/uploads/avatars/old.jpg', $unset: { avatarPath: 1 } });
    const up = await call('PUT', '/auth/me/avatar', { token: S.studentToken, form: { avatar: await file() } });
    assert.equal(up.status, 200);
    assert.match((await m.User.findById(S.studentId).lean()).avatarPath, /^profiles\/students\//);
  });

  test('health reports the storage driver', async () => {
    const r = await call('GET', '/health');
    assert.equal(r.body.storage, 'supabase');
  });
});
