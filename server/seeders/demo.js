/**
 * Demo data for evaluation and local testing ONLY (run with `npm run seed:demo`).
 * Everything created here is clearly labelled "Demo" and uses example.com email addresses.
 * Production dashboards never use this data unless you seed it yourself.
 */
import { Announcement, Attendance, City, Library, MembershipPlan, Notification, Seat, State, StudentMembership, User, Counter } from '../models/index.js';
import { refreshPlanSummary, refreshSeatSummary, registerLibraryWithOwner } from '../services/libraries.js';
import { membershipWindow, planSnapshot, syncStudentMembership } from '../services/memberships.js';
import { createPayment } from '../services/payments.js';
import { reserveSeatForMembership } from '../services/seats.js';
import { addDaysKey, dateKey, zonedTimeToUtc } from '../utils/dates.js';

export const DEMO_PASSWORD = 'Demo@1234';
const TZ = 'Asia/Kolkata';
const HOUR = 3_600_000;

// Deterministic pseudo-random generator so every demo seed looks the same.
function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}
const random = makeRandom(20261129);
const between = (min, max) => min + Math.floor(random() * (max - min + 1));

async function location(stateName, districtName) {
  const state = await State.findOne({ name: stateName });
  const city = state && (await City.findOne({ state: state._id, name: districtName }));
  if (!state || !city) throw new Error(`Location ${districtName}, ${stateName} not found - run the location seed first`);
  return { stateId: String(state._id), cityId: String(city._id) };
}

const schedule = (weekday, sunday) => [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, isOpen: true, ...(day === 0 ? sunday : weekday) }));

async function addSeats(library, groups) {
  const docs = [];
  for (const { floor, room, prefix, count } of groups) {
    for (let i = 1; i <= count; i += 1) docs.push({ library: library._id, number: `${prefix}${i}`, floor, room, sortKey: i });
  }
  await Seat.insertMany(docs);
  await refreshSeatSummary(library._id);
}

async function addPlans(library, plans) {
  const created = await MembershipPlan.insertMany(plans.map((p) => ({ library: library._id, accessRules: { fullDay: true }, seatType: 'flexible', ...p })));
  await refreshPlanSummary(library._id);
  return Object.fromEntries(created.map((p) => [p.name, p]));
}

async function makeLibrary({ owner, details, status = 'approved', where, extra }) {
  const { library, user } = await registerLibraryWithOwner(
    { ...owner, password: DEMO_PASSWORD, ...details, ...(await location(...where)) },
    { status },
  );
  Object.assign(library, extra);
  await library.save();
  return { library, librarian: user };
}

/** Membership that started `startDaysAgo` days ago, with a paid (or pending) payment at that time. */
async function backdatedMembership({ library, student, plan, startKey, paymentStatus = 'paid', method }) {
  const now = new Date();
  const { startDate, endDate } = membershipWindow(startKey, plan.durationDays, TZ);
  const status = endDate < now ? 'expired' : startDate > now ? 'upcoming' : 'active';
  const membership = new StudentMembership({
    library: library._id,
    student: student._id,
    plan: plan._id,
    planSnapshot: planSnapshot(plan),
    startDate,
    endDate,
    status,
    type: (await StudentMembership.exists({ student: student._id })) ? 'renewal' : 'new',
    amount: plan.price,
    activatedAt: startDate,
  });
  const payment = await createPayment({
    library,
    student,
    membership,
    plan,
    amount: plan.price,
    method: method || (random() < 0.55 ? 'upi' : 'cash'),
    status: paymentStatus,
    purpose: membership.type === 'new' ? 'membership' : 'renewal',
    reference: paymentStatus === 'paid' ? `UPI${between(100000, 999999)}` : undefined,
  });
  const paidAt = new Date(startDate.getTime() + between(9, 18) * HOUR);
  await payment.collection.updateOne({ _id: payment._id }, { $set: paymentStatus === 'paid' ? { paidAt, createdAt: paidAt } : { createdAt: paidAt } });
  membership.payment = payment._id;
  await membership.save();
  await StudentMembership.collection.updateOne({ _id: membership._id }, { $set: { createdAt: paidAt } });
  return membership;
}

function sessionsFor(student, { fromKey, toKey, attendRate, todayKey }) {
  const docs = [];
  for (let key = fromKey; key <= toKey; key = addDaysKey(key, 1)) {
    if (key === todayKey || random() > attendRate) continue;
    const startHour = between(6, 11);
    const checkIn = new Date(zonedTimeToUtc(key, `${String(startHour).padStart(2, '0')}:${String(between(0, 59)).padStart(2, '0')}`, TZ));
    const minutes = between(150, 540);
    docs.push({
      library: student.library,
      student: student._id,
      date: key,
      checkIn,
      checkOut: new Date(checkIn.getTime() + minutes * 60_000),
      durationMinutes: minutes,
      status: 'out',
      method: random() < 0.8 ? 'qr' : 'manual',
    });
  }
  return docs;
}

const STUDENT_NAMES = [
  'Aarav Sharma', 'Ananya Reddy', 'Rohan Verma', 'Priya Nair', 'Karthik Rao', 'Sneha Patil', 'Vikram Singh', 'Meera Iyer',
  'Arjun Mehta', 'Divya Kulkarni', 'Siddharth Das', 'Pooja Gupta', 'Rahul Yadav', 'Kavya Menon', 'Aditya Joshi', 'Ishita Bose',
  'Manish Kumar', 'Lakshmi Prasad', 'Nikhil Chauhan', 'Fatima Shaikh', 'Harsha Vardhan', 'Neha Agarwal', 'Imran Khan', 'Tanvi Desai',
];
const COLLEGES = ['Osmania University', 'JNTU Hyderabad', 'University of Hyderabad', 'UPSC aspirant', 'Bank exam aspirant', 'CA Foundation'];

export async function seedDemo() {
  if (await User.exists({ role: 'librarian', email: 'demo.librarian@example.com' })) {
    console.log('Demo: already present (skipped). Drop the database to re-create it.');
    return;
  }
  const today = dateKey(new Date(), TZ);

  // 1) Main demo library with history.
  const { library } = await makeLibrary({
    owner: { name: 'Demo Librarian', email: 'demo.librarian@example.com', mobile: '9876500001' },
    details: {
      libraryName: 'Demo Study Library',
      libraryDescription:
        'A quiet, air-conditioned self-study library for competitive exam aspirants and university students. (Demo data for evaluation.)',
      libraryAddress: '2nd Floor, Example Towers, Ameerpet',
      pincode: '500016',
      libraryContact: '04012345678',
    },
    where: ['Telangana', 'Hyderabad'],
    extra: {
      facilities: ['Air Conditioning', 'Wi-Fi', 'Power Backup', 'Charging Points', 'Lockers', 'CCTV', 'Drinking Water', 'Washrooms', 'Silent Zone'],
      rules: ['Keep phones on silent', 'No food inside the study hall', 'Show your QR code at the entrance', 'Seats cannot be reserved with bags'],
      schedule: schedule({ open: '06:00', close: '23:00' }, { open: '08:00', close: '20:00' }),
      settings: {
        defaultSeatType: 'flexible',
        autoAllocateSeat: true,
        requireSeatForEntry: false,
        requireActiveMembership: true,
        restrictToOpeningHours: false,
        allowStudentSignup: true,
        gracePeriodDays: 1,
        maxSessionHours: 16,
        expiryReminderDays: 3,
        membershipPolicy: 'Fees once paid are refundable within 3 days of purchase. Fixed seats are held for the plan duration only.',
        entryRules: 'Entry only with an active membership. Scan your QR code at the desk on entry and exit.',
        notifyEmail: true,
        notifySms: false,
      },
    },
  });
  await addSeats(library, [
    { floor: 'Ground Floor', room: 'Main Hall', prefix: 'A', count: 24 },
    { floor: 'First Floor', room: 'Silent Zone', prefix: 'B', count: 16 },
  ]);
  const plans = await addPlans(library, [
    { name: 'Daily Pass', durationDays: 1, price: 100, description: 'Single day access' },
    { name: 'Weekly', durationDays: 7, price: 500, description: 'Seven days of full-day access' },
    { name: 'Monthly', durationDays: 30, price: 1500, description: 'Most popular - full-day access, any free seat' },
    { name: 'Monthly Fixed Seat', durationDays: 30, price: 1800, seatType: 'fixed', description: 'Your own reserved seat for 30 days' },
    { name: 'Morning Shift', durationDays: 30, price: 900, accessRules: { fullDay: false, startTime: '06:00', endTime: '14:00' }, description: '06:00 - 14:00 access' },
    { name: 'Quarterly', durationDays: 90, price: 4200, description: '90 days, best value for exam preparation' },
    { name: 'Half-yearly', durationDays: 180, price: 8000 },
    { name: 'Yearly', durationDays: 365, price: 15000 },
  ]);

  const students = [];
  for (const [i, name] of STUDENT_NAMES.entries()) {
    const memberNo = await Counter.next(`member:${library._id}`);
    const student = await User.create({
      role: 'student',
      name,
      email: `demo.student${i + 1}@example.com`,
      mobile: `98765${String(10001 + i).padStart(5, '0')}`,
      password: DEMO_PASSWORD,
      library: library._id,
      memberNo,
      college: COLLEGES[i % COLLEGES.length],
      studentId: i % 3 === 0 ? `ST${2026}${String(i + 1).padStart(3, '0')}` : undefined,
    });
    const joinedDaysAgo = between(40, 160);
    const joinedAt = new Date(Date.now() - joinedDaysAgo * 24 * HOUR);
    await User.collection.updateOne({ _id: student._id }, { $set: { createdAt: joinedAt, joinedAt } });
    students.push(Object.assign(student, { joinedDaysAgo }));
  }

  // Memberships: a realistic mix of statuses with monthly renewal history (drives revenue charts).
  const scenarios = [
    ...Array(13).fill('monthly'),
    'fixed', 'fixed', 'fixed', 'quarterly', 'quarterly', 'morning', 'expiring', 'expired', 'expired', 'pending-request', 'none',
  ];
  const sessionDocs = [];
  for (const [i, student] of students.entries()) {
    const scenario = scenarios[i];
    if (scenario === 'none') continue;
    if (scenario === 'pending-request') {
      await backdatedMembership({ library, student, plan: plans['Daily Pass'], startKey: addDaysKey(today, -20) });
      const req = await backdatedMembership({ library, student, plan: plans.Monthly, startKey: today, paymentStatus: 'pending', method: 'cash' });
      await StudentMembership.updateOne({ _id: req._id }, { $set: { status: 'pending', requestedBy: 'student' } });
      await syncStudentMembership(student._id);
      continue;
    }
    // History: back-to-back monthly plans ending before the current one.
    const historyMonths = Math.min(5, Math.floor(student.joinedDaysAgo / 30));
    const currentStart = scenario === 'expired' ? addDaysKey(today, -between(34, 40)) : scenario === 'expiring' ? addDaysKey(today, -28) : addDaysKey(today, -between(0, 25));
    for (let m = historyMonths; m >= 1; m -= 1) {
      await backdatedMembership({ library, student, plan: plans.Monthly, startKey: addDaysKey(currentStart, -30 * m) });
    }
    const plan = { monthly: plans.Monthly, fixed: plans['Monthly Fixed Seat'], quarterly: plans.Quarterly, morning: plans['Morning Shift'], expiring: plans.Monthly, expired: plans.Monthly }[scenario];
    const current = await backdatedMembership({
      library,
      student,
      plan,
      startKey: scenario === 'quarterly' ? addDaysKey(today, -between(20, 60)) : currentStart,
      paymentStatus: i === 5 ? 'pending' : 'paid', // one student owes fees for the current month
    });
    if (scenario === 'fixed' && current.status === 'active') await reserveSeatForMembership({ library, student, membership: current });
    await syncStudentMembership(student._id);

    const fromKey = addDaysKey(today, -Math.min(student.joinedDaysAgo, 75));
    sessionDocs.push(...sessionsFor(student, { fromKey, toKey: addDaysKey(today, -1), attendRate: scenario === 'expired' ? 0.35 : 0.72, todayKey: today }));
  }

  // Two late-night sessions that cross midnight (shown as "+1 day" in reports).
  for (const student of students.slice(0, 2)) {
    const key = addDaysKey(today, -3);
    const checkIn = zonedTimeToUtc(key, '21:30', TZ);
    sessionDocs.push({ library: library._id, student: student._id, date: key, checkIn, checkOut: new Date(checkIn.getTime() + 4.5 * HOUR), durationMinutes: 270, status: 'out', method: 'qr' });
  }
  // Remove accidental overlaps on the same day and insert history.
  const seen = new Set();
  await Attendance.insertMany(sessionDocs.filter((d) => !seen.has(`${d.student}:${d.date}`) && seen.add(`${d.student}:${d.date}`)));

  // A few students are inside right now (only if the library is open at this hour).
  const hour = new Date().getUTCHours() + 5.5;
  if (hour >= 7 && hour < 23) {
    const presentIds = students.filter((s, i) => ['monthly', 'fixed', 'quarterly'].includes(scenarios[i])).slice(0, 7);
    for (const [n, student] of presentIds.entries()) {
      const checkIn = new Date(Date.now() - between(30, 180) * 60_000);
      const attendance = await Attendance.create({ library: library._id, student: student._id, date: today, checkIn, status: 'in', method: 'qr' });
      const seatFilter = { library: library._id, $or: [{ reservedFor: student._id, status: 'reserved' }, { status: 'available', reservedFor: null }] };
      const seat = await Seat.findOneAndUpdate(
        seatFilter,
        { $set: { status: 'occupied', currentOccupant: student._id, currentAttendance: attendance._id, occupiedSince: checkIn } },
        { sort: { reservedFor: -1, floor: 1, sortKey: 1 }, returnDocument: 'after' },
      );
      if (seat) await Attendance.updateOne({ _id: attendance._id }, { $set: { seat: seat._id, seatNumber: seat.number } });
      if (n === 6) break;
    }
  }
  await Seat.updateOne({ library: library._id, number: 'B16' }, { $set: { status: 'maintenance', notes: 'Chair being replaced' } });
  await refreshSeatSummary(library._id);

  const librarian = await User.findOne({ library: library._id, role: 'librarian' });
  for (const a of [
    { title: 'Extended hours during exam season', message: 'From next week the library will stay open until 11 PM on weekdays.', type: 'schedule_change' },
    { title: 'Welcome to Demo Study Library', message: 'Please keep your QR code handy - it is your entry pass.', type: 'general' },
  ]) {
    const ann = await Announcement.create({ library: library._id, ...a, recipientsCount: students.length, createdBy: librarian._id });
    await Notification.insertMany(students.map((s) => ({ library: library._id, recipient: s._id, type: a.type === 'schedule_change' ? 'schedule_change' : 'announcement', title: ann.title, message: ann.message, link: '/student/announcements', announcement: ann._id })));
  }

  // 2) Other libraries so discovery filters have something to show; one is pending admin approval.
  const others = [
    {
      owner: { name: 'Demo Owner Pune', email: 'demo.pune@example.com', mobile: '9876500002' },
      details: { libraryName: 'Sunrise Reading Room (Demo)', libraryDescription: 'Compact reading room near the university.', libraryAddress: 'FC Road, Shivajinagar', pincode: '411005', libraryContact: '02012345678' },
      where: ['Maharashtra', 'Pune'],
      facilities: ['Wi-Fi', 'Drinking Water', 'Washrooms', 'Newspapers'],
      seats: 20,
      plans: [{ name: 'Monthly', durationDays: 30, price: 1100 }, { name: 'Weekly', durationDays: 7, price: 350 }],
    },
    {
      owner: { name: 'Demo Owner Bengaluru', email: 'demo.bengaluru@example.com', mobile: '9876500003' },
      details: { libraryName: 'Knowledge Hub Library (Demo)', libraryDescription: '24x7 study space with private cabins.', libraryAddress: '80 Feet Road, Koramangala', pincode: '560034', libraryContact: '08012345678' },
      where: ['Karnataka', 'Bengaluru Urban'],
      facilities: ['Air Conditioning', 'Wi-Fi', 'Power Backup', 'Lockers', 'CCTV', 'Cafeteria', 'Parking'],
      seats: 30,
      is24x7: true,
      plans: [{ name: 'Monthly', durationDays: 30, price: 2500 }, { name: 'Quarterly', durationDays: 90, price: 6900 }, { name: 'Daily Pass', durationDays: 1, price: 150 }],
    },
    {
      owner: { name: 'Demo Owner Pending', email: 'demo.pending@example.com', mobile: '9876500004' },
      details: { libraryName: 'Pathshala Study Centre (Demo, pending)', libraryDescription: 'Awaiting approval by the platform admin.', libraryAddress: 'Dilsukhnagar Main Road', pincode: '500060', libraryContact: '04087654321' },
      where: ['Telangana', 'Hyderabad'],
      status: 'pending',
      facilities: ['Wi-Fi', 'Washrooms'],
      seats: 12,
      plans: [{ name: 'Monthly', durationDays: 30, price: 1000 }],
    },
  ];
  for (const o of others) {
    const { library: lib } = await makeLibrary({ ...o, extra: { facilities: o.facilities, is24x7: Boolean(o.is24x7) } });
    await addSeats(lib, [{ floor: 'Ground Floor', room: 'Main Hall', prefix: 'S', count: o.seats }]);
    await addPlans(lib, o.plans);
  }

  const count = await Library.countDocuments({ libraryId: { $exists: true } });
  console.log(`Demo: created 4 demo libraries (${count} total), ${students.length} students, ${sessionDocs.length} attendance sessions.`);
  console.log(`Demo logins (password ${DEMO_PASSWORD}): librarian demo.librarian@example.com, student demo.student1@example.com (Demo Study Library)`);
}
