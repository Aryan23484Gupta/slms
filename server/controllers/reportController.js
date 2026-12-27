import { Attendance, Payment, REVENUE_STATUSES, Seat, StudentMembership, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, searchRegex, sendSuccess, toObjectId } from '../utils/http.js';
import {
  DAY_MS,
  addDaysKey,
  addMonthsKey,
  dateKey,
  endOfDay,
  formatDate,
  formatDateTime,
  formatMinutes,
  formatTime,
  keysInRange,
  monthStartKey,
  resolveRange,
  startOfDay,
  timeToMinutes,
  weekStartKey,
  weekdayOfKey,
  zonedParts,
} from '../utils/dates.js';
import { refreshSeatSummary } from '../services/libraries.js';
import { autoCheckoutExpiredShifts } from '../services/attendance.js';
import { config } from '../config/env.js';
import { attendancePercent, attendanceStart, openDaysInRange } from '../services/stats.js';
import { rupees, sendTableExport } from '../services/documents.js';

const round1 = (n) => Math.round((n || 0) * 10) / 10;
const round2 = (n) => Math.round((n || 0) * 100) / 100;
const NET = { $subtract: ['$amount', { $ifNull: ['$refundedAmount', 0] }] };
const isExport = (q) => q.format === 'pdf' || q.format === 'xlsx';

async function revenueBetween(libraryId, start, end) {
  const [row] = await Payment.aggregate([
    { $match: { library: libraryId, status: { $in: REVENUE_STATUSES }, paidAt: { $gte: start, $lte: end } } },
    { $group: { _id: null, net: { $sum: NET }, gross: { $sum: '$amount' }, refunds: { $sum: '$refundedAmount' }, count: { $sum: 1 } } },
  ]);
  return { net: round2(row?.net), gross: round2(row?.gross), refunds: round2(row?.refunds), count: row?.count || 0 };
}

const monthLabel = (ym) => new Date(`${ym}-01T00:00:00Z`).toLocaleString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });

// ---------------------------------------------------------------- Dashboard

/** How many items the dashboard's "recent" lists (payments, registrations, entry/exit) show. */
const DASHBOARD_RECENT = 3;
/** The dashboard's recent entry/exit list only shows the last RECENT_ACTIVITY_TTL_DAYS days. */
const RECENT_ACTIVITY_DAYS = config.recentActivityTtlDays;

export async function dashboard(req, res) {
  const library = req.library;
  const libId = library._id;
  const tz = library.timezone;
  const now = new Date();
  const today = dateKey(now, tz);
  const from14 = addDaysKey(today, -13);
  const monthStart = monthStartKey(today);
  const sixMonthsStart = addMonthsKey(monthStart, -5);
  await autoCheckoutExpiredShifts(now, { libraryId: libId });

  const [
    totalStudents,
    activeAccounts,
    presentNow,
    todayVisitors,
    activeMemberships,
    expiredMembers,
    todayRevenue,
    monthRevenue,
    pending,
    seats,
    daily,
    monthly,
    revenueMonthly,
    recentStudents,
    recentActivity,
    expiring,
  ] = await Promise.all([
    User.countDocuments({ library: libId, role: 'student', 'enrollment.status': { $ne: 'removed' } }),
    User.countDocuments({ library: libId, role: 'student', isActive: true, 'enrollment.status': { $ne: 'removed' } }),
    Attendance.countDocuments({ library: libId, status: 'in' }),
    Attendance.distinct('student', { library: libId, date: today }),
    StudentMembership.countDocuments({ library: libId, status: { $in: ['active', 'upcoming'] }, startDate: { $lte: now }, endDate: { $gte: now } }),
    User.countDocuments({ library: libId, role: 'student', 'membership.status': 'expired' }),
    revenueBetween(libId, startOfDay(today, tz), now),
    revenueBetween(libId, startOfDay(monthStart, tz), now),
    Payment.aggregate([{ $match: { library: libId, status: 'pending' } }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
    refreshSeatSummary(libId),
    Attendance.aggregate([
      { $match: { library: libId, date: { $gte: from14, $lte: today } } },
      { $group: { _id: '$date', visitors: { $addToSet: '$student' }, sessions: { $sum: 1 }, minutes: { $sum: '$durationMinutes' } } },
      { $project: { visitors: { $size: '$visitors' }, sessions: 1, minutes: 1 } },
    ]),
    Attendance.aggregate([
      { $match: { library: libId, date: { $gte: sixMonthsStart } } },
      { $group: { _id: { month: { $substrBytes: ['$date', 0, 7] }, student: '$student', date: '$date' } } },
      { $group: { _id: { month: '$_id.month', student: '$_id.student' }, visits: { $sum: 1 } } },
      { $group: { _id: '$_id.month', uniqueStudents: { $sum: 1 }, visits: { $sum: '$visits' } } },
    ]),
    Payment.aggregate([
      { $match: { library: libId, status: { $in: REVENUE_STATUSES }, paidAt: { $gte: startOfDay(sixMonthsStart, tz) } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$paidAt', timezone: tz } }, net: { $sum: NET }, count: { $sum: 1 } } },
    ]),
    User.find({ library: libId, role: 'student' }).sort({ createdAt: -1 }).limit(DASHBOARD_RECENT).select('name memberNo avatar createdAt membership').lean(),
    Attendance.find({ library: libId, updatedAt: { $gte: new Date(now.getTime() - RECENT_ACTIVITY_DAYS * DAY_MS) } }).sort({ updatedAt: -1 }).limit(DASHBOARD_RECENT).populate('student', 'name memberNo avatar').lean(),
    StudentMembership.find({ library: libId, status: 'active', endDate: { $gte: now, $lte: new Date(now.getTime() + 7 * DAY_MS) } })
      .sort({ endDate: 1 })
      .limit(10)
      .populate('student', 'name memberNo mobile')
      .lean(),
  ]);

  const [statusCounts, cancelledMemberships, pendingApplications, verificationCounts, totalRevenue, recentPayments, removedStudents] = await Promise.all([
    User.aggregate([
      { $match: { library: libId, role: 'student', 'enrollment.status': { $ne: 'removed' } } },
      { $group: { _id: '$membership.status', count: { $sum: 1 } } },
    ]),
    StudentMembership.countDocuments({ library: libId, status: 'cancelled', cancelType: { $ne: 'plan_change' } }),
    StudentMembership.countDocuments({ library: libId, status: 'pending' }),
    Payment.aggregate([
      { $match: { library: libId, method: 'upi', 'verification.status': { $in: ['submitted', 'approved', 'rejected', 'awaiting_utr'] } } },
      { $group: { _id: '$verification.status', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
    ]),
    revenueBetween(libId, new Date(0), now),
    Payment.find({ library: libId, $or: [{ status: { $in: REVENUE_STATUSES } }, { 'verification.status': 'submitted' }] })
      .sort({ updatedAt: -1 })
      .limit(DASHBOARD_RECENT)
      .populate('student', 'name memberNo avatar')
      .select('student amount method status receiptNo paidAt createdAt updatedAt utr verification.status description')
      .lean(),
    User.countDocuments({ library: libId, role: 'student', 'enrollment.status': 'removed' }),
  ]);
  const byStatus = Object.fromEntries(statusCounts.map((r) => [r._id || 'none', r.count]));
  const byVerification = Object.fromEntries(verificationCounts.map((r) => [r._id, { count: r.count, amount: round2(r.amount) }]));

  const dailyBy = new Map(daily.map((d) => [d._id, d]));
  const months = Array.from({ length: 6 }, (_, i) => addMonthsKey(sixMonthsStart, i).slice(0, 7));
  const monthlyBy = new Map(monthly.map((m) => [m._id, m]));
  const revenueBy = new Map(revenueMonthly.map((m) => [m._id, m]));

  return sendSuccess(res, {
    generatedAt: now,
    setup: {
      profileComplete: Boolean(library.description && library.facilities?.length),
      planCount: library.planSummary?.count || 0,
    },
    stats: {
      totalStudents,
      activeAccounts,
      presentNow,
      todayVisitors: todayVisitors.length,
      totalSeats: seats.total,
      occupiedSeats: seats.occupied,
      availableSeats: seats.available,
      reservedSeats: seats.reserved,
      maintenanceSeats: seats.maintenance,
      activeMemberships,
      expiredMemberships: expiredMembers,
      todayRevenue: todayRevenue.net,
      monthlyRevenue: monthRevenue.net,
      pendingPayments: { count: pending[0]?.count || 0, amount: round2(pending[0]?.amount) },
      // Membership and payment-verification overview (all from live records).
      activeStudents: byStatus.active || 0,
      expiredStudents: byStatus.expired || 0,
      cancelledMemberships,
      pendingApplications,
      pendingVerifications: byVerification.submitted?.count || 0,
      pendingVerificationAmount: byVerification.submitted?.amount || 0,
      awaitingUtr: byVerification.awaiting_utr?.count || 0,
      approvedPayments: byVerification.approved?.count || 0,
      rejectedPayments: byVerification.rejected?.count || 0,
      totalRevenue: totalRevenue.net,
      removedStudents,
    },
    charts: {
      dailyAttendance: keysInRange(from14, today).map((date) => ({
        date,
        visitors: dailyBy.get(date)?.visitors || 0,
        sessions: dailyBy.get(date)?.sessions || 0,
        hours: round1((dailyBy.get(date)?.minutes || 0) / 60),
      })),
      monthlyVisitors: months.map((month) => ({
        month,
        label: monthLabel(month),
        visits: monthlyBy.get(month)?.visits || 0,
        uniqueStudents: monthlyBy.get(month)?.uniqueStudents || 0,
      })),
      revenue: months.map((month) => ({ month, label: monthLabel(month), revenue: round2(revenueBy.get(month)?.net), payments: revenueBy.get(month)?.count || 0 })),
      seatOccupancy: [
        { status: 'available', count: seats.available },
        { status: 'occupied', count: seats.occupied },
        { status: 'reserved', count: seats.reserved },
        { status: 'maintenance', count: seats.maintenance },
      ],
    },
    recentStudents,
    recentActivity: recentActivity.map((a) => ({
      _id: a._id,
      student: a.student,
      type: a.status === 'out' ? 'check-out' : 'check-in',
      at: a.status === 'out' ? a.checkOut : a.checkIn,
      seatNumber: a.seatNumber,
      durationMinutes: a.durationMinutes,
      autoClosed: a.autoClosed,
    })),
    upcomingExpirations: expiring,
    recentPayments,
  });
}

// ---------------------------------------------------------------- Revenue by student

/**
 * Total money received from each student (all time, net of refunds), the drill-down behind
 * the dashboard's "Total revenue" card. Sums match stats.totalRevenue.
 */
export async function revenueByStudent(req, res) {
  const libId = req.library._id;
  const rows = await Payment.aggregate([
    { $match: { library: libId, status: { $in: REVENUE_STATUSES } } },
    {
      $group: {
        _id: '$student',
        net: { $sum: NET },
        gross: { $sum: '$amount' },
        refunds: { $sum: { $ifNull: ['$refundedAmount', 0] } },
        count: { $sum: 1 },
        lastPaidAt: { $max: '$paidAt' },
      },
    },
    { $sort: { net: -1, lastPaidAt: -1 } },
  ]);
  const students = await User.find({ _id: { $in: rows.map((r) => r._id) }, library: libId })
    .select('name memberNo avatar mobile enrollment.status')
    .lean();
  const byId = new Map(students.map((u) => [String(u._id), u]));
  const items = rows.map((r) => ({
    student: byId.get(String(r._id)) || { _id: r._id, name: 'Deleted student' },
    total: round2(r.net),
    gross: round2(r.gross),
    refunds: round2(r.refunds),
    payments: r.count,
    lastPaidAt: r.lastPaidAt,
  }));
  const total = round2(items.reduce((sum, r) => sum + r.total, 0));
  return sendSuccess(res, { total, students: items.length, items });
}

/** Every payment of one student (any status), newest first, with the amount received so far. */
export async function studentRevenue(req, res) {
  const libId = req.library._id;
  const studentId = toObjectId(req.params.id);
  const student = await User.findOne({ _id: studentId, library: libId, role: 'student' }).select('name memberNo avatar mobile email enrollment.status membership').lean();
  if (!student) throw ApiError.notFound('Student not found');
  const payments = await Payment.find({ library: libId, student: studentId })
    .sort({ paidAt: -1, createdAt: -1 })
    .limit(500)
    .select('amount refundedAmount method status purpose description receiptNo utr paidAt createdAt updatedAt verification.status')
    .lean();
  const received = payments.filter((p) => REVENUE_STATUSES.includes(p.status));
  const summary = {
    total: round2(received.reduce((sum, p) => sum + (p.amount || 0) - (p.refundedAmount || 0), 0)),
    gross: round2(received.reduce((sum, p) => sum + (p.amount || 0), 0)),
    refunds: round2(received.reduce((sum, p) => sum + (p.refundedAmount || 0), 0)),
    received: received.length,
    payments: payments.length,
  };
  return sendSuccess(res, { student, summary, payments });
}

// ---------------------------------------------------------------- Attendance & study hours

function periodsFor(period, from, to) {
  if (period === 'day') return keysInRange(from, to);
  const out = [];
  if (period === 'week') for (let k = weekStartKey(from); k <= to; k = addDaysKey(k, 7)) out.push(k);
  else for (let k = monthStartKey(from); k <= to; k = addMonthsKey(k, 1)) out.push(k.slice(0, 7));
  return out;
}

function periodLabel(period, key) {
  if (period === 'month') return monthLabel(key);
  if (period === 'week') return `Week of ${formatDate(new Date(`${key}T12:00:00Z`), 'UTC')}`;
  return formatDate(new Date(`${key}T12:00:00Z`), 'UTC');
}

async function attendanceSummaryView(req, res, { from, to, match }) {
  const q = req.query;
  const library = req.library;
  const period = ['day', 'week', 'month'].includes(q.period) ? q.period : 'day';
  const rows = await Attendance.aggregate([
    { $match: match },
    { $group: { _id: { date: '$date', student: '$student' }, minutes: { $sum: '$durationMinutes' }, sessions: { $sum: 1 } } },
  ]);
  const keyOf = (d) => (period === 'day' ? d : period === 'week' ? weekStartKey(d) : d.slice(0, 7));
  const buckets = new Map();
  const everyone = new Set();
  let visits = 0;
  let sessions = 0;
  let minutes = 0;
  for (const r of rows) {
    const key = keyOf(r._id.date);
    const b = buckets.get(key) || { students: new Set(), visits: 0, sessions: 0, minutes: 0 };
    b.students.add(String(r._id.student));
    b.visits += 1;
    b.sessions += r.sessions;
    b.minutes += r.minutes;
    buckets.set(key, b);
    everyone.add(String(r._id.student));
    visits += 1;
    sessions += r.sessions;
    minutes += r.minutes;
  }
  const items = periodsFor(period, from, to).map((key) => {
    const b = buckets.get(key);
    return {
      period: key,
      label: periodLabel(period, key),
      uniqueStudents: b?.students.size || 0,
      visits: b?.visits || 0,
      sessions: b?.sessions || 0,
      totalHours: round1((b?.minutes || 0) / 60),
      avgHoursPerVisit: b?.visits ? round1(b.minutes / 60 / b.visits) : 0,
    };
  });
  const openDays = openDaysInRange(library, from, to);
  const totals = {
    uniqueStudents: everyone.size,
    visits,
    sessions,
    totalHours: round1(minutes / 60),
    avgDailyVisitors: openDays ? round1(visits / openDays) : 0,
    avgHoursPerVisit: visits ? round1(minutes / 60 / visits) : 0,
    openDays,
  };

  if (isExport(q)) {
    return sendTableExport(res, q.format, {
      title: `Attendance summary (${period === 'day' ? 'daily' : `${period}ly`})`,
      subtitle: `${from} to ${to}`,
      libraryName: library.name,
      filename: `attendance-${period}-${from}-to-${to}`,
      summary: [
        ['Unique students', totals.uniqueStudents],
        ['Total visits', totals.visits],
        ['Total study hours', totals.totalHours],
        ['Average daily visitors', totals.avgDailyVisitors],
      ],
      columns: [
        { header: period === 'day' ? 'Date' : period === 'week' ? 'Week' : 'Month', key: 'label', width: 22 },
        { header: 'Unique students', key: 'uniqueStudents', width: 15 },
        { header: 'Visits', key: 'visits', width: 9 },
        { header: 'Sessions', key: 'sessions', width: 10 },
        { header: 'Total hours', key: 'totalHours', width: 12 },
        { header: 'Avg hours / visit', key: 'avgHoursPerVisit', width: 16 },
      ],
      rows: items,
    });
  }
  return sendSuccess(res, { view: 'summary', period, from, to, items, totals });
}

const STUDENT_SORTS = {
  name: (a, b) => a.name.localeCompare(b.name),
  memberNo: (a, b) => (a.memberNo || 0) - (b.memberNo || 0),
  hours: (a, b) => a.totalMinutes - b.totalMinutes,
  days: (a, b) => a.daysPresent - b.daysPresent,
  attendance: (a, b) => a.attendancePercent - b.attendancePercent,
  average: (a, b) => a.avgMinutesPerDay - b.avgMinutesPerDay,
};

async function attendanceStudentsView(req, res, { from, to, match }) {
  const q = req.query;
  const library = req.library;
  const tz = library.timezone;
  const studentFilter = { library: library._id, role: 'student', createdAt: { $lte: endOfDay(to, tz) } };
  if (q.search && String(q.search).trim()) studentFilter.name = searchRegex(q.search);
  if (q.student) studentFilter._id = q.student;
  if (q.status === 'active') studentFilter.isActive = true;

  const [agg, students] = await Promise.all([
    Attendance.aggregate([
      { $match: match },
      { $group: { _id: '$student', days: { $addToSet: '$date' }, sessions: { $sum: 1 }, minutes: { $sum: '$durationMinutes' }, firstVisit: { $min: '$checkIn' }, lastVisit: { $max: '$checkIn' } } },
    ]),
    User.find(studentFilter).select('name memberNo mobile createdAt joinedAt isActive membership').lean(),
  ]);
  const byStudent = new Map(agg.map((a) => [String(a._id), a]));
  let rows = students.map((s) => {
    const a = byStudent.get(String(s._id));
    const joinKey = dateKey(attendanceStart(s), tz);
    const openDays = openDaysInRange(library, joinKey > from ? joinKey : from, to);
    const daysPresent = a?.days.length || 0;
    const totalMinutes = a?.minutes || 0;
    return {
      studentId: s._id,
      name: s.name,
      memberNo: s.memberNo,
      mobile: s.mobile,
      isActive: s.isActive,
      membershipStatus: s.membership?.status || 'none',
      daysPresent,
      openDays,
      attendancePercent: attendancePercent(daysPresent, openDays),
      sessions: a?.sessions || 0,
      totalMinutes,
      totalHours: round1(totalMinutes / 60),
      avgMinutesPerDay: daysPresent ? Math.round(totalMinutes / daysPresent) : 0,
      firstVisit: a?.firstVisit || null,
      lastVisit: a?.lastVisit || null,
    };
  });
  if (q.presentOnly === 'true') rows = rows.filter((r) => r.daysPresent > 0);

  const sortKey = String(q.sort || '-hours');
  const desc = sortKey.startsWith('-');
  const compare = STUDENT_SORTS[desc ? sortKey.slice(1) : sortKey] || STUDENT_SORTS.hours;
  rows.sort((a, b) => (desc ? compare(b, a) : compare(a, b)) || a.name.localeCompare(b.name));

  const totalMinutes = rows.reduce((s, r) => s + r.totalMinutes, 0);
  const totals = {
    students: rows.length,
    totalHours: round1(totalMinutes / 60),
    avgAttendancePercent: rows.length ? round1(rows.reduce((s, r) => s + r.attendancePercent, 0) / rows.length) : 0,
    avgHoursPerStudent: rows.length ? round1(totalMinutes / 60 / rows.length) : 0,
  };

  if (isExport(q)) {
    return sendTableExport(res, q.format, {
      title: 'Student attendance & study hours',
      subtitle: `${from} to ${to}`,
      libraryName: library.name,
      filename: `study-hours-${from}-to-${to}`,
      summary: [
        ['Students', totals.students],
        ['Total study hours', totals.totalHours],
        ['Average attendance', `${totals.avgAttendancePercent}%`],
        ['Average hours per student', totals.avgHoursPerStudent],
      ],
      columns: [
        { header: 'Member No.', key: 'memberNo', width: 11 },
        { header: 'Student', key: 'name', width: 26 },
        { header: 'Days present', key: 'daysPresent', width: 12 },
        { header: 'Open days', key: 'openDays', width: 10 },
        { header: 'Attendance %', key: 'attendancePercent', width: 13 },
        { header: 'Total hours', key: 'totalHours', width: 12 },
        { header: 'Avg / day', key: 'avg', width: 10 },
        { header: 'Last visit', key: 'last', width: 20 },
      ],
      rows: rows.map((r) => ({ ...r, avg: formatMinutes(r.avgMinutesPerDay), last: r.lastVisit ? formatDateTime(r.lastVisit, tz) : '-' })),
    });
  }
  const { page, limit, skip } = getPagination(q, { defaultLimit: 25 });
  return res.json({
    success: true,
    data: { view: 'students', from, to, items: rows.slice(skip, skip + limit), totals },
    pagination: { page, limit, total: rows.length, totalPages: Math.max(1, Math.ceil(rows.length / limit)) },
  });
}

async function attendanceDailyView(req, res, { from, to, match }) {
  const q = req.query;
  const library = req.library;
  const tz = library.timezone;
  if (q.search && String(q.search).trim()) {
    match.student = { $in: await User.find({ library: library._id, role: 'student', name: searchRegex(q.search) }).distinct('_id') };
  }
  const { page, limit, skip } = getPagination(q, { defaultLimit: 25 });
  const exporting = isExport(q);
  const [result] = await Attendance.aggregate([
    { $match: match },
    {
      $group: {
        _id: { date: '$date', student: '$student' },
        firstIn: { $min: '$checkIn' },
        lastOut: { $max: '$checkOut' },
        minutes: { $sum: '$durationMinutes' },
        sessions: { $sum: 1 },
        open: { $max: { $cond: [{ $eq: ['$status', 'in'] }, 1, 0] } },
      },
    },
    { $sort: { '_id.date': -1, firstIn: 1 } },
    { $facet: { items: exporting ? [{ $limit: 10000 }] : [{ $skip: skip }, { $limit: limit }], total: [{ $count: 'n' }] } },
  ]);
  const students = await User.find({ _id: { $in: result.items.map((r) => r._id.student) } }).select('name memberNo').lean();
  const byId = new Map(students.map((s) => [String(s._id), s]));
  const items = result.items.map((r) => {
    const s = byId.get(String(r._id.student));
    const nextDay = r.lastOut && dateKey(r.lastOut, tz) !== r._id.date;
    return {
      date: r._id.date,
      studentId: r._id.student,
      name: s?.name || 'Deleted student',
      memberNo: s?.memberNo,
      firstEntry: r.firstIn,
      lastExit: r.open ? null : r.lastOut,
      lastExitNextDay: Boolean(!r.open && nextDay),
      isInside: Boolean(r.open),
      sessions: r.sessions,
      totalMinutes: r.minutes,
    };
  });
  if (exporting) {
    return sendTableExport(res, q.format, {
      title: 'Daily attendance (first entry / last exit)',
      subtitle: `${from} to ${to}`,
      libraryName: library.name,
      filename: `daily-attendance-${from}-to-${to}`,
      summary: [['Student-days', items.length]],
      columns: [
        { header: 'Date', key: 'date', width: 12 },
        { header: 'Member No.', key: 'memberNo', width: 11 },
        { header: 'Student', key: 'name', width: 26 },
        { header: 'First entry', key: 'in', width: 12 },
        { header: 'Last exit', key: 'out', width: 14 },
        { header: 'Sessions', key: 'sessions', width: 9 },
        { header: 'Study time', key: 'time', width: 11 },
      ],
      rows: items.map((r) => ({
        ...r,
        in: formatTime(r.firstEntry, tz),
        out: r.isInside ? 'Inside' : `${formatTime(r.lastExit, tz)}${r.lastExitNextDay ? ' (+1 day)' : ''}`,
        time: formatMinutes(r.totalMinutes),
      })),
    });
  }
  const total = result.total[0]?.n || 0;
  return res.json({
    success: true,
    data: { view: 'daily', from, to, items },
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
}

export async function attendanceReport(req, res) {
  const { from, to } = resolveRange(req.query, req.library.timezone, { defaultDays: 30 });
  const match = { library: req.library._id, date: { $gte: from, $lte: to } };
  if (req.query.student) match.student = toObjectId(req.query.student);
  const view = req.query.view || 'summary';
  if (view === 'students') return attendanceStudentsView(req, res, { from, to, match });
  if (view === 'daily') return attendanceDailyView(req, res, { from, to, match });
  return attendanceSummaryView(req, res, { from, to, match });
}

// ---------------------------------------------------------------- Revenue

export async function revenueReport(req, res) {
  const q = req.query;
  const library = req.library;
  const tz = library.timezone;
  const { from, to, start, end } = resolveRange(q, tz, { defaultDays: 30 });
  const period = q.period === 'month' ? 'month' : 'day';
  const match = { library: library._id, status: { $in: REVENUE_STATUSES }, paidAt: { $gte: start, $lte: end } };
  if (['cash', 'upi', 'online'].includes(q.method)) match.method = q.method;

  const [series, byMethod, byDescription, pendingDues] = await Promise.all([
    Payment.aggregate([
      { $match: match },
      {
        $group: {
          _id: { $dateToString: { format: period === 'month' ? '%Y-%m' : '%Y-%m-%d', date: '$paidAt', timezone: tz } },
          gross: { $sum: '$amount' },
          refunds: { $sum: '$refundedAmount' },
          net: { $sum: NET },
          count: { $sum: 1 },
        },
      },
    ]),
    Payment.aggregate([{ $match: match }, { $group: { _id: '$method', net: { $sum: NET }, count: { $sum: 1 } } }]),
    Payment.aggregate([{ $match: match }, { $group: { _id: { $ifNull: ['$description', 'Other'] }, net: { $sum: NET }, count: { $sum: 1 } } }, { $sort: { net: -1 } }, { $limit: 10 }]),
    Payment.aggregate([{ $match: { library: library._id, status: 'pending' } }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
  ]);

  const seriesBy = new Map(series.map((s) => [s._id, s]));
  const keys = periodsFor(period, from, to);
  const items = keys.map((key) => {
    const s = seriesBy.get(key);
    return { period: key, label: periodLabel(period, key), gross: round2(s?.gross), refunds: round2(s?.refunds), net: round2(s?.net), payments: s?.count || 0 };
  });
  const totals = items.reduce(
    (t, i) => ({ gross: round2(t.gross + i.gross), refunds: round2(t.refunds + i.refunds), net: round2(t.net + i.net), payments: t.payments + i.payments }),
    { gross: 0, refunds: 0, net: 0, payments: 0 },
  );
  const methods = ['cash', 'upi', 'online'].map((m) => {
    const row = byMethod.find((b) => b._id === m);
    return { method: m, net: round2(row?.net), payments: row?.count || 0 };
  });

  if (isExport(q)) {
    const rows = await Payment.find(match).sort({ paidAt: -1 }).limit(10000).populate('student', 'name memberNo').lean();
    return sendTableExport(res, q.format, {
      title: 'Revenue report',
      subtitle: `${from} to ${to}`,
      libraryName: library.name,
      filename: `revenue-${from}-to-${to}`,
      summary: [
        ['Gross collections', rupees(totals.gross)],
        ['Refunds', rupees(totals.refunds)],
        ['Net revenue', rupees(totals.net)],
        ...methods.map((m) => [`${m.method.toUpperCase()} (net)`, rupees(m.net)]),
        ['Pending dues', rupees(pendingDues[0]?.amount)],
      ],
      columns: [
        { header: 'Receipt No.', key: 'receiptNo', width: 16 },
        { header: 'Paid on', key: 'paid', width: 20 },
        { header: 'Student', key: 'name', width: 24 },
        { header: 'Description', key: 'description', width: 22 },
        { header: 'Method', key: 'method', width: 9 },
        { header: 'Amount', key: 'amount', width: 12, numFmt: '#,##0.00' },
        { header: 'Refunded', key: 'refundedAmount', width: 11, numFmt: '#,##0.00' },
      ],
      rows: rows.map((p) => ({ ...p, paid: formatDateTime(p.paidAt, tz), name: p.student?.name, method: p.method.toUpperCase() })),
    });
  }

  const { page, limit, skip } = getPagination(q, { defaultLimit: 15 });
  const [payments, count] = await Promise.all([
    Payment.find(match).sort({ paidAt: -1 }).skip(skip).limit(limit).populate('student', 'name memberNo').lean(),
    Payment.countDocuments(match),
  ]);
  return res.json({
    success: true,
    data: {
      from,
      to,
      period,
      items,
      totals,
      methods,
      topItems: byDescription.map((d) => ({ description: d._id, net: round2(d.net), payments: d.count })),
      pendingDues: { count: pendingDues[0]?.count || 0, amount: round2(pendingDues[0]?.amount) },
      payments,
    },
    pagination: { page, limit, total: count, totalPages: Math.max(1, Math.ceil(count / limit)) },
  });
}

// ---------------------------------------------------------------- Seat occupancy

function openMinutesFor(library, key) {
  if (library.is24x7) return 1440;
  const entry = (library.schedule || []).find((d) => d.day === weekdayOfKey(key));
  if (!entry?.isOpen) return 0;
  const open = timeToMinutes(entry.open);
  const close = timeToMinutes(entry.close);
  if (open === close) return 1440;
  return close > open ? close - open : 1440 - open + close;
}

export async function occupancyReport(req, res) {
  const q = req.query;
  const library = req.library;
  const tz = library.timezone;
  const { from, to, start, end } = resolveRange(q, tz, { defaultDays: 14, maxDays: 92 });
  const now = new Date();

  const [seats, sessions] = await Promise.all([
    Seat.find({ library: library._id }).select('floor room status').lean(),
    Attendance.find({ library: library._id, checkIn: { $lte: end }, $or: [{ checkOut: { $gte: start } }, { status: 'in' }] })
      .select('checkIn checkOut status seat')
      .lean(),
  ]);
  const totalSeats = seats.length;
  const current = { total: totalSeats, available: 0, occupied: 0, reserved: 0, maintenance: 0 };
  const areas = new Map();
  for (const s of seats) {
    current[s.status] += 1;
    const key = `${s.floor} / ${s.room}`;
    const area = areas.get(key) || { area: key, floor: s.floor, room: s.room, total: 0, available: 0, occupied: 0, reserved: 0, maintenance: 0 };
    area.total += 1;
    area[s.status] += 1;
    areas.set(key, area);
  }

  const hourlyMs = new Array(24).fill(0);
  const days = keysInRange(from, to).map((key) => {
    const dayStart = startOfDay(key, tz).getTime();
    const dayEnd = startOfDay(addDaysKey(key, 1), tz).getTime();
    const events = [];
    let occupiedMs = 0;
    for (const s of sessions) {
      if (!s.seat && totalSeats) continue; // only seated visits count towards seat occupancy
      const a = Math.max(new Date(s.checkIn).getTime(), dayStart);
      const b = Math.min(s.checkOut ? new Date(s.checkOut).getTime() : now.getTime(), dayEnd);
      if (b <= a) continue;
      events.push([a, 1], [b, -1]);
      occupiedMs += b - a;
      for (let t = a; t < b; ) {
        const p = zonedParts(new Date(t), tz);
        const nextHour = t + ((60 - p.minute) * 60 - p.second) * 1000 - (t % 1000);
        const segmentEnd = Math.min(nextHour > t ? nextHour : t + 60_000, b);
        hourlyMs[p.hour] += segmentEnd - t;
        t = segmentEnd;
      }
    }
    events.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    let concurrent = 0;
    let peak = 0;
    for (const [, delta] of events) {
      concurrent += delta;
      peak = Math.max(peak, concurrent);
    }
    const openMinutes = openMinutesFor(library, key);
    const seatHours = occupiedMs / 3_600_000;
    return {
      date: key,
      label: formatDate(new Date(`${key}T12:00:00Z`), 'UTC'),
      peakOccupied: peak,
      peakPercent: totalSeats ? round1((peak / totalSeats) * 100) : 0,
      seatHours: round1(seatHours),
      utilization: totalSeats && openMinutes ? round1(Math.min(100, (seatHours * 60 * 100) / (totalSeats * openMinutes))) : 0,
      openMinutes,
    };
  });
  const dayCount = days.length || 1;
  const hourly = hourlyMs.map((ms, hour) => ({ hour, label: `${String(hour).padStart(2, '0')}:00`, avgOccupied: round1(ms / 3_600_000 / dayCount) }));
  const openDays = days.filter((d) => d.openMinutes > 0);
  const totals = {
    totalSeats,
    maxPeak: Math.max(0, ...days.map((d) => d.peakOccupied)),
    avgPeakPercent: openDays.length ? round1(openDays.reduce((s, d) => s + d.peakPercent, 0) / openDays.length) : 0,
    avgUtilization: openDays.length ? round1(openDays.reduce((s, d) => s + d.utilization, 0) / openDays.length) : 0,
    seatHours: round1(days.reduce((s, d) => s + d.seatHours, 0)),
  };

  if (isExport(q)) {
    return sendTableExport(res, q.format, {
      title: 'Seat occupancy report',
      subtitle: `${from} to ${to}`,
      libraryName: library.name,
      filename: `occupancy-${from}-to-${to}`,
      summary: [
        ['Total seats', totalSeats],
        ['Currently occupied', current.occupied],
        ['Highest peak', totals.maxPeak],
        ['Average peak occupancy', `${totals.avgPeakPercent}%`],
        ['Average utilisation (open hours)', `${totals.avgUtilization}%`],
      ],
      columns: [
        { header: 'Date', key: 'label', width: 14 },
        { header: 'Peak occupied seats', key: 'peakOccupied', width: 18 },
        { header: 'Peak %', key: 'peakPercent', width: 9 },
        { header: 'Seat hours used', key: 'seatHours', width: 15 },
        { header: 'Utilisation %', key: 'utilization', width: 13 },
      ],
      rows: [...days].reverse(),
    });
  }
  return sendSuccess(res, { from, to, current, areas: [...areas.values()], days, hourly, totals });
}

// ---------------------------------------------------------------- Memberships & students

export async function membershipReport(req, res) {
  const library = req.library;
  const tz = library.timezone;
  const { from, to, start, end } = resolveRange(req.query, tz, { defaultDays: 30 });
  const now = new Date();
  const [byStatus, created, activeByPlan, expiringSoon, pendingRequests] = await Promise.all([
    User.aggregate([{ $match: { library: library._id, role: 'student' } }, { $group: { _id: '$membership.status', count: { $sum: 1 } } }]),
    StudentMembership.aggregate([
      { $match: { library: library._id, createdAt: { $gte: start, $lte: end }, status: { $ne: 'pending' } } },
      { $group: { _id: '$type', count: { $sum: 1 }, amount: { $sum: '$amount' } } },
    ]),
    StudentMembership.aggregate([
      { $match: { library: library._id, status: { $in: ['active', 'upcoming'] }, startDate: { $lte: now }, endDate: { $gte: now } } },
      { $group: { _id: '$planSnapshot.name', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]),
    StudentMembership.countDocuments({ library: library._id, status: 'active', endDate: { $gte: now, $lte: new Date(now.getTime() + 7 * DAY_MS) } }),
    StudentMembership.countDocuments({ library: library._id, status: 'pending' }),
  ]);
  const statuses = Object.fromEntries(['active', 'upcoming', 'pending', 'expired', 'cancelled', 'none'].map((s) => [s, byStatus.find((b) => b._id === s)?.count || 0]));
  return sendSuccess(res, {
    from,
    to,
    studentsByStatus: statuses,
    expiringSoon,
    pendingRequests,
    newInRange: ['new', 'renewal', 'upgrade', 'downgrade'].map((t) => ({ type: t, count: created.find((c) => c._id === t)?.count || 0, amount: round2(created.find((c) => c._id === t)?.amount) })),
    activeByPlan: activeByPlan.map((p) => ({ plan: p._id || 'Unknown', count: p.count })),
  });
}

export async function studentReport(req, res) {
  const library = req.library;
  const tz = library.timezone;
  const today = dateKey(new Date(), tz);
  const sixMonthsStart = addMonthsKey(monthStartKey(today), -5);
  const [total, active, registrations] = await Promise.all([
    User.countDocuments({ library: library._id, role: 'student' }),
    User.countDocuments({ library: library._id, role: 'student', isActive: true }),
    User.aggregate([
      { $match: { library: library._id, role: 'student', joinedAt: { $gte: startOfDay(sixMonthsStart, tz) } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$joinedAt', timezone: tz } }, count: { $sum: 1 } } },
    ]),
  ]);
  const months = Array.from({ length: 6 }, (_, i) => addMonthsKey(sixMonthsStart, i).slice(0, 7));
  return sendSuccess(res, {
    total,
    active,
    inactive: total - active,
    registrations: months.map((m) => ({ month: m, label: monthLabel(m), count: registrations.find((r) => r._id === m)?.count || 0 })),
  });
}
