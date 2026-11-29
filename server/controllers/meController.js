import { Announcement, Attendance, MembershipPlan, Notification, Payment, Seat, StudentMembership } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, sendPaginated, sendSuccess } from '../utils/http.js';
import { addDaysKey, addMonthsKey, dateKey, keysInRange, minutesBetween, monthStartKey, resolveRange, weekStartKey } from '../utils/dates.js';
import { cancelMembership, createMembershipRequest, effectiveStatus } from '../services/memberships.js';
import { purchasablePlanFilter } from '../services/libraries.js';
import { buildQrPayload, qrDataUrl } from '../services/qr.js';
import { studentAttendanceSummary } from '../services/stats.js';
import { isRazorpayEnabled } from '../services/razorpay.js';

const round1 = (n) => Math.round((n || 0) * 10) / 10;

async function minutesBetweenKeys(studentId, from, to) {
  const [row] = await Attendance.aggregate([
    { $match: { student: studentId, date: { $gte: from, $lte: to } } },
    { $group: { _id: null, minutes: { $sum: '$durationMinutes' }, days: { $addToSet: '$date' } } },
  ]);
  return { minutes: row?.minutes || 0, days: row?.days?.length || 0 };
}

export async function dashboard(req, res) {
  const student = req.user;
  const library = req.library;
  const tz = library.timezone;
  const now = new Date();
  const today = dateKey(now, tz);
  const [open, todaySessions, month, lifetime, reservedSeat, pending, lastPayment, notifications, unread, announcements, current] = await Promise.all([
    Attendance.findOne({ student: student._id, status: 'in' }).lean(),
    Attendance.find({ student: student._id, date: today }).sort({ checkIn: 1 }).lean(),
    minutesBetweenKeys(student._id, monthStartKey(today), today),
    minutesBetweenKeys(student._id, '0000-01-01', '9999-12-31'),
    Seat.findOne({ library: library._id, reservedFor: student._id }).select('number floor room status').lean(),
    Payment.aggregate([{ $match: { student: student._id, status: 'pending' } }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
    Payment.findOne({ student: student._id, status: { $in: ['paid', 'partially_refunded', 'refunded'] } }).sort({ paidAt: -1 }).lean(),
    Notification.find({ recipient: student._id }).sort({ createdAt: -1 }).limit(5).lean(),
    Notification.countDocuments({ recipient: student._id, isRead: false }),
    Announcement.find({ library: library._id }).sort({ createdAt: -1 }).limit(3).lean(),
    student.membership?.membership ? StudentMembership.findById(student.membership.membership).lean() : null,
  ]);
  const liveMinutes = open ? minutesBetween(open.checkIn, now) : 0;
  const todayMinutes = todaySessions.reduce((s, a) => s + (a.status === 'out' ? a.durationMinutes : 0), 0) + (open && open.date === today ? liveMinutes : 0);
  const summary = student.toObject().membership || { status: 'none' };
  const msLeft = summary.endDate && ['active', 'upcoming'].includes(summary.status) ? new Date(summary.endDate) - now : null;

  return sendSuccess(res, {
    student: { name: student.name, memberNo: student.memberNo, avatar: student.avatar },
    membership: {
      ...summary,
      daysLeft: msLeft !== null && msLeft > 0 ? Math.ceil(msLeft / 86_400_000) : 0,
      accessRules: current?.planSnapshot?.accessRules,
    },
    today: {
      date: today,
      isInside: Boolean(open),
      checkIn: open?.checkIn || null,
      seatNumber: open?.seatNumber || null,
      sessions: todaySessions.length,
      minutes: todayMinutes,
      firstEntry: todaySessions[0]?.checkIn || null,
    },
    studyTime: {
      monthMinutes: month.minutes + (open ? liveMinutes : 0),
      monthDays: month.days,
      totalMinutes: lifetime.minutes + (open ? liveMinutes : 0),
      totalDays: lifetime.days,
    },
    seat: { current: open?.seatNumber || null, reserved: reservedSeat },
    payments: { pendingCount: pending[0]?.count || 0, pendingAmount: pending[0]?.amount || 0, last: lastPayment },
    notifications,
    unreadNotifications: unread,
    announcements,
  });
}

export async function myQr(req, res) {
  const s = req.user;
  const payload = buildQrPayload(s);
  // `payload` lets the mobile app draw the same code offline; it carries no secrets.
  return sendSuccess(res, { qr: await qrDataUrl(payload), payload, name: s.name, memberNo: s.memberNo, libraryName: req.library.name });
}

export async function myMembership(req, res) {
  const student = req.user;
  const now = new Date();
  const [history, plans] = await Promise.all([
    StudentMembership.find({ student: student._id }).sort({ createdAt: -1 }).limit(50).populate('payment', 'status method amount receiptNo gateway.orderId').lean(),
    MembershipPlan.find(purchasablePlanFilter(req.library._id)).sort({ durationDays: 1, price: 1 }).select('name durationDays price description seatType accessRules').lean(),
  ]);
  const rows = history.map((m) => ({ ...m, status: effectiveStatus(m, now) }));
  return sendSuccess(res, {
    summary: student.toObject().membership,
    current: rows.find((m) => m.status === 'active') || null,
    upcoming: rows.filter((m) => m.status === 'upcoming'),
    pendingRequest: rows.find((m) => m.status === 'pending') || null,
    history: rows,
    plans,
    onlinePaymentsEnabled: isRazorpayEnabled(),
    policy: req.library.settings?.membershipPolicy || '',
  });
}

export async function requestMembership(req, res) {
  const plan = await MembershipPlan.findOne({ _id: req.body.planId, ...purchasablePlanFilter(req.library._id) });
  if (!plan) throw ApiError.badRequest('This plan is not available');
  const result = await createMembershipRequest({ library: req.library, student: req.user, plan, method: req.body.method });
  return sendSuccess(res, result, 'Request sent. Pay at the library desk to activate your membership.', 201);
}

export async function cancelMyRequest(req, res) {
  const membership = await StudentMembership.findOne({ _id: req.params.id, student: req.user._id, status: 'pending' });
  if (!membership) throw ApiError.notFound('Pending request not found');
  const payment = membership.payment ? await Payment.findById(membership.payment).lean() : null;
  if (payment && payment.status !== 'pending') throw ApiError.badRequest('This request has already been paid and cannot be cancelled');
  await cancelMembership(membership, { library: req.library, reason: 'Cancelled by student' });
  return sendSuccess(res, null, 'Request cancelled');
}

export async function myAttendance(req, res) {
  const tz = req.library.timezone;
  const { from, to } = resolveRange(req.query, tz, { defaultDays: 30 });
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 20 });
  const filter = { student: req.user._id, library: req.library._id, date: { $gte: from, $lte: to } };
  const [items, total, summary] = await Promise.all([
    Attendance.find(filter).sort({ checkIn: -1 }).skip(skip).limit(limit).select('-checkedInBy -checkedOutBy').lean(),
    Attendance.countDocuments(filter),
    studentAttendanceSummary({ library: req.library, studentId: req.user._id, from, to, joinedAt: req.user.createdAt }),
  ]);
  return sendPaginated(res, items, { page, limit, total }, { summary });
}

export async function myStudyHours(req, res) {
  const tz = req.library.timezone;
  const today = dateKey(new Date(), tz);
  const period = ['day', 'week', 'month'].includes(req.query.period) ? req.query.period : 'day';
  const defaults = { day: addDaysKey(today, -29), week: addDaysKey(weekStartKey(today), -7 * 11), month: addMonthsKey(monthStartKey(today), -11) };
  const { from, to } = resolveRange({ from: req.query.from || defaults[period], to: req.query.to || today }, tz, { maxDays: 400 });
  const summary = await studentAttendanceSummary({ library: req.library, studentId: req.user._id, from, to, joinedAt: req.user.createdAt });

  const keyOf = (d) => (period === 'day' ? d : period === 'week' ? weekStartKey(d) : d.slice(0, 7));
  const buckets = new Map();
  for (const d of summary.days) {
    const key = keyOf(d.date);
    const b = buckets.get(key) || { minutes: 0, days: 0 };
    b.minutes += d.minutes;
    b.days += 1;
    buckets.set(key, b);
  }
  let keys;
  if (period === 'day') keys = keysInRange(from, to);
  else if (period === 'week') {
    keys = [];
    for (let k = weekStartKey(from); k <= to; k = addDaysKey(k, 7)) keys.push(k);
  } else {
    keys = [];
    for (let k = monthStartKey(from); k <= to; k = addMonthsKey(k, 1)) keys.push(k.slice(0, 7));
  }
  const series = keys.map((key) => ({ period: key, hours: round1((buckets.get(key)?.minutes || 0) / 60), days: buckets.get(key)?.days || 0 }));
  const best = summary.days.reduce((top, d) => (!top || d.minutes > top.minutes ? d : top), null);

  // Current streak of consecutive attended days ending today/yesterday.
  const attended = new Set(summary.days.map((d) => d.date));
  let streak = 0;
  for (let k = attended.has(today) ? today : addDaysKey(today, -1); attended.has(k); k = addDaysKey(k, -1)) streak += 1;

  return sendSuccess(res, {
    period,
    from,
    to,
    series,
    summary: {
      totalHours: round1(summary.totalMinutes / 60),
      daysPresent: summary.daysPresent,
      avgHoursPerDay: round1(summary.avgMinutesPerDay / 60),
      attendancePercent: summary.attendancePercent,
      bestDay: best ? { date: best.date, hours: round1(best.minutes / 60) } : null,
      streak,
    },
  });
}

export async function mySeat(req, res) {
  const [open, reserved] = await Promise.all([
    Attendance.findOne({ student: req.user._id, status: 'in' }).lean(),
    Seat.findOne({ library: req.library._id, reservedFor: req.user._id }).select('number floor room status reservedUntil').lean(),
  ]);
  const occupied = open ? await Seat.findOne({ library: req.library._id, currentOccupant: req.user._id }).select('number floor room').lean() : null;
  return sendSuccess(res, {
    isInside: Boolean(open),
    checkIn: open?.checkIn || null,
    current: occupied,
    reserved,
    seatType: req.user.membership?.seatType || req.library.settings?.defaultSeatType,
    librarySeats: req.library.seatSummary,
  });
}

export async function myPayments(req, res) {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 20 });
  const filter = { student: req.user._id, library: req.library._id };
  const [items, total, pending] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).select('-createdBy -confirmedBy -notes').lean(),
    Payment.countDocuments(filter),
    Payment.aggregate([{ $match: { ...filter, status: 'pending' } }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
  ]);
  return sendPaginated(res, items, { page, limit, total }, { summary: { pendingCount: pending[0]?.count || 0, pendingAmount: pending[0]?.amount || 0 } });
}
