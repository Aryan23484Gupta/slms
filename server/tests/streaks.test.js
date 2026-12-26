/**
 * Study streaks, badges and the monthly leaderboard: pure rules, then real MongoDB + real HTTP.
 *
 *   MONGODB_URI_TEST=mongodb://127.0.0.1:27017/slms_test npm test
 *
 * Uses its own database (<name>_streaks) which is DROPPED at the start.
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET ||= 'flow-test-jwt-secret-flow-test-jwt-secret';
process.env.QR_SECRET ||= 'flow-test-qr-secret';
process.env.EMAIL_TRANSPORT = 'memory';
const MONGO_URI = (() => {
  const u = new URL(process.env.MONGODB_URI_TEST || 'mongodb://127.0.0.1:27017/slms_test');
  u.pathname = `${u.pathname.replace(/\/$/, '') || '/slms_test'}_streaks`;
  return u.toString();
})();

const { computeBadges, computeStreaks, defaultGoalMinutes, goalOn, isOpenDay, leaderboard, setStudyGoal, studentStreak, visitMinutes } = await import('../services/streaks.js');

describe('streak rules', () => {
  // Sunday 20 December 2026 is a weekly holiday.
  const isOpen = (k) => !['2026-12-13', '2026-12-20', '2026-12-27'].includes(k);
  const run = (days, today, extra = {}) => computeStreaks({ minutesByDay: new Map(Object.entries(days)), today, goalFor: () => 300, isOpen, ...extra });

  test('counts days that reached the goal; today in progress neither counts nor breaks', () => {
    assert.deepEqual(run({ '2026-12-24': 300, '2026-12-25': 330, '2026-12-26': 270 }, '2026-12-26'), { current: 2, best: 2, goalDays: 2 });
    assert.equal(run({ '2026-12-24': 300, '2026-12-25': 330, '2026-12-26': 300 }, '2026-12-26').current, 3);
  });

  test('a weekly holiday is skipped, and counts when the student studied anyway', () => {
    assert.equal(run({ '2026-12-19': 300, '2026-12-21': 300 }, '2026-12-22').current, 2);
    assert.equal(run({ '2026-12-19': 300, '2026-12-20': 300, '2026-12-21': 300 }, '2026-12-22').current, 3);
  });

  test('a short or absent open day ends the streak but keeps the best one', () => {
    assert.deepEqual(run({ '2026-12-21': 300, '2026-12-22': 300, '2026-12-23': 299, '2026-12-24': 300 }, '2026-12-25'), { current: 1, best: 2, goalDays: 3 });
    assert.equal(run({ '2026-12-21': 300 }, '2026-12-23').current, 0);
    assert.deepEqual(run({}, '2026-12-23'), { current: 0, best: 0, goalDays: 0 });
  });

  test("an overnight visit still running keeps yesterday's day open", () => {
    const days = { '2026-12-24': 300, '2026-12-25': 120 };
    assert.equal(run(days, '2026-12-26').current, 0);
    assert.equal(run(days, '2026-12-26', { running: new Set(['2026-12-25', '2026-12-26']) }).current, 1);
  });

  test('goals: default from the shift length, history by day', () => {
    assert.equal(defaultGoalMinutes([]), 300);
    assert.equal(defaultGoalMinutes([{ startTime: '06:00', endTime: '12:00' }]), 300);
    assert.equal(defaultGoalMinutes([{ startTime: '06:00', endTime: '10:00' }]), 180);
    assert.equal(defaultGoalMinutes([{ startTime: '22:00', endTime: '06:00' }]), 300);
    const goals = [{ from: '2026-12-10', minutes: 240 }, { from: '2026-12-20', minutes: 360 }];
    assert.deepEqual(['2026-12-09', '2026-12-10', '2026-12-19', '2026-12-20'].map((k) => goalOn(goals, k, 300)), [300, 240, 240, 360]);
  });

  test('visit minutes: finished, running and re-opened visits', () => {
    const at = (h, m = 0) => new Date(Date.UTC(2026, 11, 26, h, m));
    assert.equal(visitMinutes({ status: 'out', durationMinutes: 90 }, at(12)), 90);
    assert.equal(visitMinutes({ status: 'in', checkIn: at(6), durationMinutes: 0 }, at(7, 30)), 90);
    assert.equal(visitMinutes({ status: 'in', checkIn: at(6), resumedAt: at(9), durationMinutes: 60 }, at(9, 45)), 105);
  });

  test('open days and badges', () => {
    const library = { schedule: [{ day: 0, isOpen: false }, { day: 1, isOpen: true }] };
    assert.equal(isOpenDay(library, '2026-12-20'), false);
    assert.equal(isOpenDay(library, '2026-12-21'), true);
    assert.equal(isOpenDay({ ...library, is24x7: true }, '2026-12-20'), true);
    const badges = Object.fromEntries(computeBadges({ currentStreak: 2, bestStreak: 12, hours: 99.9, early: 10, late: 0 }).map((b) => [b.key, [b.earned, b.progress]]));
    assert.deepEqual(badges.streak_7, [true, 7], 'an earned badge stays after the streak ends');
    assert.deepEqual(badges.streak_30, [false, 2]);
    assert.deepEqual(badges.hours_100, [false, 99]);
    assert.deepEqual(badges.early_bird, [true, 10]);
  });
});

const available = await mongoose
  .createConnection(MONGO_URI, { serverSelectionTimeoutMS: 2500 })
  .asPromise()
  .then((c) => c.close().then(() => true))
  .catch(() => false);
if (!available) console.log(`# MongoDB not reachable at ${MONGO_URI} - streak API tests skipped`);

describe('streak and leaderboard (MongoDB)', { skip: !available }, () => {
  let server;
  let base;
  let m;
  const S = {};
  const NOW = new Date('2026-12-26T05:00:00Z'); // 10:30 AM in India, a Saturday
  const morning = new mongoose.Types.ObjectId();
  const evening = new mongoose.Types.ObjectId();
  const MORNING = { shift: morning, name: 'Morning', startTime: '06:00', endTime: '12:00' };
  const EVENING = { shift: evening, name: 'Evening', startTime: '16:00', endTime: '22:00' };

  const call = async (method, url, { token, body } = {}) => {
    const res = await fetch(`${base}/api${url}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json() };
  };
  let mobile = 9800000000;
  const person = async (library, name, extra = {}) => {
    mobile += 1;
    return m.User.create({ role: 'student', name, email: `${mobile}@s.test`, mobile: String(mobile), password: 'Student@123', library: library._id, memberNo: mobile - 9800000000, membership: { status: 'active', shifts: [MORNING] }, ...extra });
  };
  const visit = (student, date, minutes, { shift = morning, start = '06:00', ...extra } = {}) => {
    const checkIn = new Date(`${date}T${start}:00+05:30`);
    return m.Attendance.create({ library: student.library, student: student._id, shift, date, checkIn, checkOut: new Date(checkIn.getTime() + minutes * 60_000), durationMinutes: minutes, status: 'out', ...extra });
  };
  const board = (student, args = {}) => leaderboard({ library: S.lib, student, now: NOW, ...args });

  before(async () => {
    if (!/test/i.test(new URL(MONGO_URI).pathname)) throw new Error('Refusing to drop a database whose name does not contain "test"');
    const { connectDB } = await import('../config/db.js');
    await connectDB(MONGO_URI);
    await mongoose.connection.dropDatabase();
    m = await import('../models/index.js');
    await Promise.all([m.User, m.Attendance, m.Library].map((model) => model.createIndexes()));
    const { createApp } = await import('../app.js');
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;

    const id = () => new mongoose.Types.ObjectId();
    const schedule = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, isOpen: day !== 0 }));
    const lib = (n) => m.Library.create({ name: `Lib ${n}`, code: `STRK${n}`, libraryId: `LIB-STRK${n}`, address: 'x', country: id(), state: id(), city: id(), pincode: '500016', contactNumber: '9876543210', status: 'approved', schedule });
    S.lib = await lib(1);
    S.other = await lib(2);
    S.me = await person(S.lib, 'Aryan Gupta');
    S.first = await person(S.lib, 'Satyam Gupta');
    S.evening = await person(S.lib, 'Esha Rao', { membership: { status: 'active', shifts: [EVENING] } });
    S.hidden = await person(S.lib, 'Hidden One', { leaderboardHidden: true });
    S.removed = await person(S.lib, 'Removed One', { enrollment: { status: 'removed' } });
    S.forgot = await person(S.lib, 'Forgot Checkout');
    S.outsider = await person(S.other, 'Other Library');
    await m.User.collection.updateMany({}, { $set: { createdAt: new Date('2026-11-01T00:00:00Z') } });

    for (const d of [18, 19, 21, 22, 23, 24, 25]) await visit(S.me, `2026-12-${d}`, 310);
    await visit(S.me, '2026-12-17', 100);
    await visit(S.me, '2026-11-30', 360);
    await m.Attendance.create({ library: S.lib._id, student: S.me._id, shift: morning, date: '2026-12-26', checkIn: new Date('2026-12-26T06:00:00+05:30'), status: 'in' });
    for (const d of [21, 22, 23, 24]) await visit(S.first, `2026-12-${d}`, 900);
    for (const d of [21, 22]) await visit(S.evening, `2026-12-${d}`, 350, { shift: evening, start: '16:00' });
    await visit(S.hidden, '2026-12-21', 5000);
    await visit(S.removed, '2026-12-21', 5000);
    await visit(S.outsider, '2026-12-21', 5000);
    await visit(S.forgot, '2026-12-21', 960, { autoClosed: true, autoCheckoutReason: 'max_session' });
    await visit(S.forgot, '2026-12-22', 60);
  });

  after(async () => {
    server?.close();
    await mongoose.disconnect();
  });

  test('my streak: goal, week strip, totals and badges', async () => {
    const s = await studentStreak({ library: S.lib, student: await m.User.findById(S.me._id), now: NOW });
    assert.deepEqual(s.today, { date: '2026-12-26', minutes: 270, goalMinutes: 300, met: false, isInside: true });
    assert.deepEqual(s.streak, { current: 7, best: 7, goalDays: 8 });
    assert.deepEqual(s.week.days.map((d) => d.status), ['met', 'met', 'met', 'met', 'met', 'running', 'holiday']);
    assert.equal(s.week.minutes, 5 * 310 + 270);
    assert.equal(s.week.lastWeekMinutes, 100 + 310 + 310, 'last week up to the same weekday');
    const badge = (k) => s.badges.find((b) => b.key === k);
    assert.equal(badge('streak_7').earned, true);
    assert.equal(badge('streak_30').progress, 7);
    assert.equal(badge('early_bird').progress, 10, 'ten days before 7 AM');
    assert.equal(badge('night_owl').progress, 0);
  });

  test('leaderboard by shift: own library and shift only, hidden, removed and forgotten check-outs left out', async () => {
    const b = await board(await m.User.findById(S.me._id));
    assert.equal(b.scope, 'shift');
    assert.equal(b.month, '2026-12');
    assert.equal(b.daysLeft, 5);
    assert.deepEqual(b.entries.map((e) => [e.rank, e.name, e.minutes, e.isMe]), [
      [1, 'Satyam Gupta', 3600, false],
      [2, 'Aryan Gupta', 7 * 310 + 100 + 270, true],
      [3, 'Forgot Checkout', 60, false],
    ]);
    assert.equal(b.entries[1].streak, 7);
    assert.deepEqual(Object.keys(b.entries[0]).sort(), ['avatar', 'isMe', 'minutes', 'name', 'rank', 'streak'], 'no ids or contact details');
    assert.deepEqual(b.me, { visible: true, rank: 2, minutes: 2540, target: { rank: 1, minutes: 1060 } });
  });

  test('leaderboard for the whole library includes other shifts; a foreign shift id is ignored', async () => {
    const me = await m.User.findById(S.me._id);
    assert.ok((await board(me, { scope: 'library' })).entries.some((e) => e.name === 'Esha Rao'));
    const b = await board(me, { scope: 'shift', shiftId: String(evening) });
    assert.equal(b.shift.name, 'Morning');
    assert.ok(!b.entries.some((e) => e.name === 'Esha Rao'));
  });

  test('a hidden student sees their own hours but no rank, and leaves no gap', async () => {
    const b = await board(await m.User.findById(S.hidden._id));
    assert.deepEqual(b.me, { visible: false, rank: null, minutes: 5000, target: null });
    assert.deepEqual(b.entries.map((e) => e.rank), [1, 2, 3]);
  });

  test('ties share a rank, the list stops at 10 and the target is the Top 10', async () => {
    const lib = S.other;
    const people = [];
    for (let i = 0; i < 12; i += 1) people.push(await person(lib, `P${String(i).padStart(2, '0')}`));
    for (const [i, p] of people.entries()) await visit(p, '2026-12-22', i < 2 ? 500 : 400 - i * 10);
    const b = await leaderboard({ library: lib, student: await m.User.findById(people[11]._id), scope: 'shift', now: NOW });
    assert.equal(b.entries.length, 10);
    assert.deepEqual(b.entries.slice(0, 4).map((e) => e.rank), [1, 2, 2, 4]);
    assert.equal(b.me.rank, 13);
    assert.equal(b.me.target.rank, 10);
    assert.equal(b.me.target.minutes, b.entries[9].minutes - 290);
  });

  test('changing the goal applies from today and keeps earlier days', async () => {
    const student = await m.User.findById(S.me._id);
    await setStudyGoal({ library: S.lib, student, minutes: 360, now: NOW });
    let s = await studentStreak({ library: S.lib, student: await m.User.findById(S.me._id), now: NOW });
    assert.equal(s.today.goalMinutes, 360);
    assert.equal(s.streak.current, 7, 'past 310-minute days still count');
    await setStudyGoal({ library: S.lib, student: await m.User.findById(S.me._id), minutes: 240, now: NOW });
    const saved = await m.User.findById(S.me._id);
    assert.deepEqual(saved.studyGoals.map((g) => [g.from, g.minutes]), [['0000-01-01', 300], ['2026-12-26', 240]]);
    s = await studentStreak({ library: S.lib, student: saved, now: NOW });
    assert.equal(s.streak.current, 8);
  });

  test('HTTP: login, streak, goal, leaderboard and visibility', async () => {
    const login = await call('POST', '/auth/student/login', { body: { identifier: S.first.email, password: 'Student@123', libraryId: String(S.lib._id) } });
    assert.equal(login.status, 200, JSON.stringify(login.body));
    const { token, user } = login.body.data;
    assert.equal('studyGoals' in user || 'leaderboardHidden' in user, false);

    const streak = await call('GET', '/me/streak', { token });
    assert.equal(streak.status, 200, JSON.stringify(streak.body));
    assert.equal(streak.body.data.board.visible, true);
    assert.equal(streak.body.data.week.days.length, 7);

    for (const minutes of [0, 45, 990, 'abc', null]) assert.equal((await call('PUT', '/me/study-goal', { token, body: { minutes } })).status, 422, String(minutes));
    assert.equal((await call('PUT', '/me/study-goal', { token, body: { minutes: 240 } })).status, 200);
    assert.equal((await call('GET', '/me/streak', { token })).body.data.today.goalMinutes, 240);

    assert.equal((await call('GET', '/me/leaderboard?scope=nope', { token })).status, 422);
    assert.equal((await call('GET', '/me/leaderboard?scope=library', { token })).body.data.scope, 'library');
    assert.equal((await call('PUT', '/me/leaderboard/visibility', { token, body: { visible: 'no' } })).status, 422);
    assert.equal((await call('PUT', '/me/leaderboard/visibility', { token, body: { visible: false } })).status, 200);
    assert.equal((await m.User.findById(S.first._id)).leaderboardHidden, true);
    assert.equal((await call('GET', '/me/leaderboard', { token })).body.data.me.visible, false);
    assert.equal((await call('GET', '/me/leaderboard')).status, 401);
  });
});
