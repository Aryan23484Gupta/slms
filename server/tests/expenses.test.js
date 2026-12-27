/**
 * End-to-end tests for expense tracking and the monthly profit view (real MongoDB, real HTTP).
 *
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/slms_test npm test
 *
 * Uses its own database (<name>_expenses) which is DROPPED at the start.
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
  u.pathname = `${u.pathname.replace(/\/$/, '') || '/slms_test'}_expenses`;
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
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - expense tests skipped`);

// Smallest valid PNG (1x1) - passes the server's magic-byte image check.
const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe('Expenses and monthly profit (MongoDB)', { skip: !available }, () => {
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
          email: `exp${n}@flow.test`,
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
    S.plan = (await post('/memberships/plans', { token: S.A.token, body: { name: 'Monthly', durationDays: 30, price: 2000 } })).body.data._id;
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  const tz = 'Asia/Kolkata';
  const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(d));
  const thisMonth = () => dayKey(Date.now()).slice(0, 7);
  const lastMonth = () => {
    const [y, mo] = thisMonth().split('-').map(Number);
    return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, '0')}`;
  };

  test('add expenses: validation, defaults to today, librarians only', async () => {
    assert.equal((await post('/expenses', { token: S.A.token, body: { category: 'rent' } })).status, 422, 'amount required');
    assert.equal((await post('/expenses', { token: S.A.token, body: { category: 'party', amount: 10 } })).status, 422, 'unknown category');
    assert.equal((await post('/expenses', { token: S.A.token, body: { category: 'rent', amount: 0 } })).status, 422, 'amount must be positive');
    assert.equal((await post('/expenses', { token: S.A.token, body: { category: 'rent', amount: 10, date: '2026-02-31' } })).status, 422, 'bad date');
    assert.equal((await post('/expenses', { token: S.s1.token, body: { category: 'rent', amount: 10 } })).status, 403, 'students cannot');

    const rent = await post('/expenses', { token: S.A.token, body: { category: 'rent', amount: 8000, note: 'December rent' } });
    assert.equal(rent.status, 201, JSON.stringify(rent.body));
    assert.equal(rent.body.data.date, dayKey(Date.now()), 'defaults to today in the library time zone');
    S.rent = rent.body.data._id;
    assert.equal((await post('/expenses', { token: S.A.token, body: { category: 'electricity', amount: 1500.555, date: `${thisMonth()}-01` } })).status, 201);
    const salary = await post('/expenses', { token: S.A.token, body: { category: 'salary', amount: 6000, date: `${thisMonth()}-01` } });
    S.salary = salary.body.data._id;
    assert.equal((await post('/expenses', { token: S.A.token, body: { category: 'rent', amount: 7000, date: `${lastMonth()}-05` } })).status, 201);
    assert.equal((await post('/expenses', { token: S.B.token, body: { category: 'rent', amount: 99999 } })).status, 201, 'other library');
  });

  test('list one month with its total; other libraries and months are excluded', async () => {
    const r = await get(`/expenses?month=${thisMonth()}`, { token: S.A.token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data.length, 3);
    assert.equal(r.body.totals.amount, 15500.56);
    assert.equal(r.body.month, thisMonth());
    assert.equal(r.body.data[0].createdBy.name, 'Owner A');
    const rentOnly = await get(`/expenses?month=${thisMonth()}&category=rent`, { token: S.A.token });
    assert.equal(rentOnly.body.data.length, 1);
    const prev = await get(`/expenses?month=${lastMonth()}`, { token: S.A.token });
    assert.equal(prev.body.totals.amount, 7000);
    assert.equal((await get('/expenses?month=2026-13', { token: S.A.token })).status, 422);
    assert.equal((await get('/expenses', { token: S.s1.token })).status, 403);
  });

  test('edit and delete, only within the own library', async () => {
    assert.equal((await put(`/expenses/${S.rent}`, { token: S.B.token, body: { amount: 1 } })).status, 404, 'other library cannot edit');
    const e = await put(`/expenses/${S.rent}`, { token: S.A.token, body: { amount: 9000, note: '' } });
    assert.equal(e.status, 200, JSON.stringify(e.body));
    assert.equal(e.body.data.amount, 9000);
    assert.equal(e.body.data.note, undefined, 'note cleared');
    assert.equal(e.body.data.category, 'rent', 'unchanged fields kept');
    assert.equal((await call('DELETE', `/expenses/${S.salary}`, { token: S.B.token })).status, 404);
    assert.equal((await call('DELETE', `/expenses/${S.salary}`, { token: S.A.token })).status, 200);
    assert.equal((await call('DELETE', `/expenses/${S.salary}`, { token: S.A.token })).status, 404, 'already gone');
  });

  test('only the library owner can add, edit or delete; other librarians can still see them', async () => {
    const helper = await m.User.create({ role: 'librarian', name: 'Helper', email: 'helper@flow.test', mobile: '9555511111', password: 'Helper@123', library: S.A.id });
    const login = await post('/auth/librarian/login', { body: { identifier: helper.email, password: 'Helper@123' } });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    const t = login.body.data.token;
    const add = await post('/expenses', { token: t, body: { category: 'rent', amount: 100 } });
    assert.equal(add.status, 403);
    assert.equal(add.body.code, 'OWNER_ONLY');
    assert.equal((await put(`/expenses/${S.rent}`, { token: t, body: { amount: 1 } })).status, 403);
    assert.equal((await call('DELETE', `/expenses/${S.rent}`, { token: t })).status, 403);
    const view = await get(`/expenses?month=${thisMonth()}`, { token: t });
    assert.equal(view.status, 200);
    assert.equal(view.body.canEdit, false);
    assert.equal((await get('/expenses/summary', { token: t })).body.data.canEdit, false);
    assert.equal((await get('/expenses/summary', { token: S.A.token })).body.data.canEdit, true);
    assert.equal((await get(`/expenses?month=${thisMonth()}`, { token: S.A.token })).body.canEdit, true);
  });

  test('monthly profit = net revenue - expenses, with a category split and a 6-month trend', async () => {
    const pay = await post('/memberships/assign', { token: S.A.token, body: { studentId: S.s1.id, planId: S.plan, paymentMethod: 'cash', paymentStatus: 'paid' } });
    assert.equal(pay.status, 201, JSON.stringify(pay.body));
    const r = await get('/expenses/summary', { token: S.A.token });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const d = r.body.data;
    assert.equal(d.month, thisMonth());
    assert.equal(d.isCurrentMonth, true);
    assert.equal(d.revenue, 2000);
    assert.equal(d.expenses, 10500.56, 'rent 9000 + electricity 1500.56');
    assert.equal(d.profit, -8500.56, 'a loss is negative');
    assert.equal(d.trend.length, 6);
    assert.equal(d.trend[5].month, thisMonth());
    assert.equal(d.trend[4].month, lastMonth());
    assert.equal(d.trend[4].expenses, 7000);
    assert.equal(d.trend[4].profit, -7000);
    assert.deepEqual(d.byCategory.map((c) => c.category), ['rent', 'electricity']);
    const dash = await get('/reports/dashboard', { token: S.A.token });
    assert.equal(dash.body.data.stats.monthlyRevenue, d.revenue, 'same revenue as the dashboard');

    const prev = await get(`/expenses/summary?month=${lastMonth()}&months=3`, { token: S.A.token });
    assert.equal(prev.body.data.trend.length, 3);
    assert.equal(prev.body.data.expenses, 7000);
    assert.equal(prev.body.data.revenue, 0);
    assert.equal(prev.body.data.margin, null);
    assert.equal((await get('/expenses/summary', { token: S.B.token })).body.data.expenses, 99999, 'each library sees its own');
  });

  test('history lists payments, refunds and expenses together, with month totals', async () => {
    const now = await get('/payments/history', { token: S.A.token });
    assert.equal(now.status, 200, JSON.stringify(now.body));
    assert.equal(now.body.month, thisMonth(), 'defaults to this month');
    assert.deepEqual(now.body.summary, { received: 2000, paidOut: 10500.56, count: 3 });
    const paid = now.body.data.find((x) => x.kind === 'payment');
    assert.equal(paid.direction, 'in');
    assert.equal(paid.method, 'cash');
    assert.equal(paid.student.name, 'Student 1');
    assert.ok(paid.receiptNo);

    // Received last month, partly refunded this month: two lines, each in its own month.
    const refund = await post(`/payments/${paid.ref}/refund`, { token: S.A.token, body: { amount: 300, reason: 'Left early' } });
    assert.equal(refund.status, 200, JSON.stringify(refund.body));
    await m.Payment.updateOne({ _id: paid.ref }, { $set: { paidAt: new Date(`${lastMonth()}-10T05:00:00Z`) } });
    const after = await get('/payments/history', { token: S.A.token });
    assert.deepEqual(after.body.summary, { received: 0, paidOut: 10800.56, count: 3 });
    const back = after.body.data.find((x) => x.kind === 'refund');
    assert.deepEqual([back.direction, back.amount, back.method, back.ref, back.refundIndex], ['out', 300, 'cash', paid.ref, 0]);
    const before = await get(`/payments/history?month=${lastMonth()}`, { token: S.A.token });
    assert.deepEqual(before.body.summary, { received: 2000, paidOut: 7000, count: 2 });
    assert.deepEqual(before.body.data.map((x) => x.kind), ['payment', 'expense'], 'newest first');

    // Filters narrow the list, not the totals.
    const last = (q) => get(`/payments/history?month=${lastMonth()}&${q}`, { token: S.A.token });
    const onlyIn = (await last('direction=in')).body;
    assert.deepEqual(onlyIn.data.map((x) => x.kind), ['payment']);
    assert.equal(onlyIn.pagination.total, 1);
    assert.equal(onlyIn.summary.paidOut, 7000);
    const paged = (await last('limit=1&page=2')).body;
    assert.deepEqual(paged.data.map((x) => x.kind), ['expense']);
    assert.equal(paged.pagination.totalPages, 2);
    assert.deepEqual((await last('search=student%201')).body.data.map((x) => x.kind), ['payment']);
    assert.deepEqual((await last(`search=${paid.receiptNo}`)).body.data.map((x) => x.kind), ['payment']);
    assert.deepEqual((await last('search=ren')).body.data.map((x) => x.kind), ['expense']);

    // The transaction page: who received the money and who refunded it.
    const one = await get(`/payments/${paid.ref}`, { token: S.A.token });
    assert.equal(one.body.data.confirmedBy.name, 'Owner A');
    assert.equal(one.body.data.refunds[0].refundedBy.name, 'Owner A');
    const own = await get(`/payments/${paid.ref}`, { token: S.s1.token });
    assert.equal(own.status, 200);
    assert.equal(own.body.data.confirmedBy?.name, undefined, 'students do not see staff names');
  });

  test("history of one student or one expense category covers every month, only the library's own", async () => {
    const s = (await get(`/payments/history?student=${S.s1.id}`, { token: S.A.token })).body;
    assert.equal(s.month, null);
    assert.deepEqual(s.data.map((x) => x.kind), ['refund', 'payment'], 'no expenses');
    assert.deepEqual(s.summary, { received: 2000, paidOut: 300, count: 2 });
    assert.deepEqual(s.months.map((x) => [x.month, x.received, x.paidOut]), [[thisMonth(), 0, 300], [lastMonth(), 2000, 0]]);
    const rent = (await get('/payments/history?category=rent', { token: S.A.token })).body;
    assert.deepEqual(rent.data.map((x) => [x.kind, x.category]), [['expense', 'rent'], ['expense', 'rent']]);
    assert.equal(rent.summary.paidOut, 16000);

    assert.equal((await get(`/payments/history?student=${S.s1.id}`, { token: S.B.token })).body.data.length, 0, 'another library sees nothing');
    assert.equal((await get('/payments/history', { token: S.B.token })).body.summary.paidOut, 99999);
    assert.equal((await get('/payments/history', { token: S.s1.token })).status, 403, 'librarians only');
    assert.equal((await get('/payments/history?month=2026-13', { token: S.A.token })).status, 422);
  });

  test('an expense can record whether it was paid by cash or UPI', async () => {
    assert.equal((await post('/expenses', { token: S.A.token, body: { category: 'internet', amount: 700, method: 'card' } })).status, 422);
    const add = await post('/expenses', { token: S.A.token, body: { category: 'internet', amount: 700, method: 'upi' } });
    assert.equal(add.status, 201, JSON.stringify(add.body));
    const byUpi = await get('/payments/history?method=upi', { token: S.A.token });
    assert.deepEqual(byUpi.body.data.map((x) => [x.kind, x.category, x.method]), [['expense', 'internet', 'upi']]);
    const url = `/expenses/${add.body.data._id}`;
    assert.equal((await put(url, { token: S.A.token, body: { method: 'cash' } })).body.data.method, 'cash');
    assert.equal((await put(url, { token: S.A.token, body: { amount: 750 } })).body.data.method, 'cash', 'kept when not sent');
  });
});
