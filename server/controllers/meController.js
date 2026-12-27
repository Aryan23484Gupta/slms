import { Announcement, Attendance, BELL_NOTIFICATION_FILTER, Library, MembershipPlan, Notification, Payment, Seat, StudentMembership, User } from '../models/index.js';
import { purchasablePlans } from '../services/durations.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, sendPaginated, sendSuccess, setContentDisposition } from '../utils/http.js';
import { addDaysKey, addMonthsKey, dateKey, keysInRange, minutesBetween, monthStartKey, resolveRange, weekStartKey } from '../utils/dates.js';
import { cancelMembership, createMembershipRequest, effectiveStatus, isRemoved, quoteMembership, studentPaymentOptions } from '../services/memberships.js';
import { libraryHasShifts, parseShiftChoice, shiftTimeText } from '../services/shifts.js';
import { ShiftChangeRequest } from '../models/index.js';
import { assertUtrSubmission, submitUtr, upiPaymentDetails, upiPlanDetails } from '../services/upiPayments.js';
import { idCardData, idCardPdf, renderIdCardPng } from '../services/idCard.js';
import { listMembershipEvents } from '../services/membershipEvents.js';
import { privateFileKey } from '../middleware/upload.js';
import { purchasablePlanFilter } from '../services/libraries.js';
import { buildQrPayload, qrDataUrl } from '../services/qr.js';
import { attendanceStart, studentAttendanceSummary } from '../services/stats.js';
import { leaderboard, setStudyGoal, studentStreak, visitMinutes } from '../services/streaks.js';
import { isRazorpayEnabled } from '../services/razorpay.js';
import { linkReferral, previewReferralRewards, studentReferralOverview } from '../services/referrals.js';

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
    Notification.find({ recipient: student._id, ...BELL_NOTIFICATION_FILTER }).sort({ createdAt: -1 }).limit(5).lean(),
    Notification.countDocuments({ recipient: student._id, isRead: false, ...BELL_NOTIFICATION_FILTER }),
    Announcement.find({ library: library._id }).sort({ createdAt: -1 }).limit(3).lean(),
    student.membership?.membership ? StudentMembership.findById(student.membership.membership).lean() : null,
  ]);
  // Minutes of the running stay only: a re-opened visit already has its earlier minutes in durationMinutes.
  const liveMinutes = open ? minutesBetween(open.resumedAt || open.checkIn, now) : 0;
  const todayMinutes = todaySessions.reduce((s, a) => s + visitMinutes(a, now), 0);
  const summary = student.toObject().membership || { status: 'none' };
  const msLeft = summary.endDate && ['active', 'upcoming'].includes(summary.status) ? new Date(summary.endDate) - now : null;

  return sendSuccess(res, {
    student: { name: student.name, memberNo: student.memberNo, avatar: student.avatar, enrollment: student.enrollment?.status || 'active', removalReason: student.enrollment?.removalReason },
    membership: {
      ...summary,
      daysLeft: msLeft !== null && msLeft > 0 ? Math.ceil(msLeft / 86_400_000) : 0,
      accessRules: current?.planSnapshot?.accessRules,
      amount: current?.amount ?? null,
      shifts: (current?.shifts || []).map((s) => ({ shift: s.shift, name: s.name, startTime: s.startTime, endTime: s.endTime, timeText: shiftTimeText(s), seatNumber: s.seatNumber || null })),
      suspendReason: current?.status === 'suspended' ? current.suspendReason : undefined,
    },
    shiftRequest: await ShiftChangeRequest.findOne({ student: student._id }).sort({ createdAt: -1 }).select('toShiftName fromShiftName status reason reviewNote createdAt').lean(),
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
  if (isRemoved(s)) throw ApiError.forbidden('You have been removed from this library, so your entry QR code is disabled.', { code: 'STUDENT_REMOVED' });
  const payload = buildQrPayload(s);
  // `payload` lets the mobile app draw the same code offline; it carries no secrets.
  return sendSuccess(res, { qr: await qrDataUrl(payload), payload, name: s.name, memberNo: s.memberNo, libraryName: req.library.name });
}

export async function myMembership(req, res) {
  const student = req.user;
  const now = new Date();
  const [history, plans] = await Promise.all([
    StudentMembership.find({ student: student._id })
      .sort({ createdAt: -1 })
      .limit(50)
      .populate('payment', 'status method amount receiptNo gateway.orderId utr verification.status verification.rejectionReason verification.submittedAt verification.reviewedAt')
      .lean(),
    purchasablePlans(req.library._id, { select: 'name durationDays price description benefits seatType accessRules kind months discountPercent' }),
  ]);
  const rows = history.map((m) => ({ ...m, status: effectiveStatus(m, now) }));
  return sendSuccess(res, {
    summary: student.toObject().membership,
    current: rows.find((m) => ['active', 'suspended'].includes(m.status)) || null,
    upcoming: rows.filter((m) => m.status === 'upcoming'),
    pendingRequest: rows.find((m) => m.status === 'pending') || null,
    history: rows,
    plans,
    onlinePaymentsEnabled: isRazorpayEnabled() && req.library.paymentSettings?.acceptOnline !== false,
    paymentOptions: studentPaymentOptions(req.library, { onlineEnabled: isRazorpayEnabled() }),
    library: { _id: req.library._id, name: req.library.name, code: req.library.code, logo: req.library.logo },
    enrollment: { status: student.enrollment?.status || 'active', removedAt: student.enrollment?.removedAt, reason: student.enrollment?.removalReason },
    cancelled: rows.filter((m) => m.status === 'cancelled').map((m) => ({ _id: m._id, planName: m.planSnapshot?.name, cancelledAt: m.cancelledAt, reason: m.cancelReason, type: m.cancelType })),
    policy: req.library.settings?.membershipPolicy || '',
    shiftsEnabled: await libraryHasShifts(req.library._id),
    allowMultipleShifts: Boolean(req.library.settings?.allowMultipleShifts),
    shiftRequests: await ShiftChangeRequest.find({ student: student._id }).sort({ createdAt: -1 }).limit(10).select('-reviewedBy').lean(),
    // Earned refer & earn rewards, taken off the next plan automatically (discount = total rupees available).
    referralRewards: await referralRewardsAvailable(student._id),
  });
}

async function referralRewardsAvailable(studentId) {
  const r = await previewReferralRewards(studentId, Number.MAX_SAFE_INTEGER);
  return r.count ? { count: r.count, discount: r.discount, bonusDays: r.bonusDays } : null;
}

/** Final price of a plan with the selected shifts (?planId&shiftIds=a,b). */
export async function myMembershipQuote(req, res) {
  const plan = await MembershipPlan.findOne({ _id: req.query.planId, ...purchasablePlanFilter(req.library._id) });
  if (!plan) throw ApiError.badRequest('This plan is not available');
  const quote = await quoteMembership(req.library, plan, parseShiftChoice({ shiftIds: req.query.shiftIds || '' }));
  const reward = await previewReferralRewards(req.user._id, quote.price);
  return sendSuccess(res, {
    planId: plan._id,
    planName: plan.name,
    durationDays: plan.durationDays,
    price: Math.max(0, quote.price - reward.discount),
    basePrice: quote.price,
    parts: quote.parts,
    referral: reward.count ? { discount: reward.discount, bonusDays: reward.bonusDays, count: reward.count } : null,
  });
}

/** Library UPI ID, payee, exact plan amount, UPI link and QR, shown in the request form before sending it. */
export async function myPlanUpiDetails(req, res) {
  const plan = await MembershipPlan.findOne({ _id: req.query.planId, ...purchasablePlanFilter(req.library._id) });
  if (!plan) throw ApiError.badRequest('This plan is not available');
  if (!studentPaymentOptions(req.library).upi) throw ApiError.badRequest('This library does not accept UPI payments right now.', { code: 'UPI_NOT_CONFIGURED' });
  const quote = await quoteMembership(req.library, plan, parseShiftChoice({ shiftIds: req.query.shiftIds || '' }));
  const reward = await previewReferralRewards(req.user._id, quote.price);
  return sendSuccess(res, await upiPlanDetails(req.library, req.user, plan, Math.max(0, quote.price - reward.discount)));
}

/**
 * Membership request. Cash: pay at the desk. UPI: the student has already paid the library's UPI ID
 * and sends the UTR and the amount with the request; a wrong amount or a bad/duplicate UTR refuses
 * the whole request. Either way the membership stays pending until the librarian confirms/approves.
 */
export async function requestMembership(req, res) {
  const plan = await MembershipPlan.findOne({ _id: req.body.planId, ...purchasablePlanFilter(req.library._id) });
  if (!plan) throw ApiError.badRequest('This plan is not available');
  const method = req.body.method;
  const shiftChoice = parseShiftChoice(req.body);
  // The price comes from the server (plan + selected shifts), never from the client.
  const quote = await quoteMembership(req.library, plan, shiftChoice);
  // Earned referral rewards are taken off automatically, so the UPI amount must match the reduced price.
  const price = Math.max(0, quote.price - (await previewReferralRewards(req.user._id, quote.price)).discount);
  const withUtr = method === 'upi' && price > 0;
  const screenshot = req.file ? privateFileKey('payments', req.file) : undefined;
  let utrInput;
  if (withUtr) {
    if (!studentPaymentOptions(req.library).upi) throw ApiError.badRequest('This library does not accept UPI payments right now.', { code: 'UPI_NOT_CONFIGURED' });
    if (await StudentMembership.exists({ student: req.user._id, status: 'pending' })) {
      throw ApiError.conflict('You already have a pending membership request. Cancel it before creating another.', { code: 'REQUEST_PENDING' });
    }
    utrInput = await assertUtrSubmission({ library: req.library, utr: req.body.utr, amount: req.body.amount, expected: price, screenshot });
  }
  const result = await createMembershipRequest({ library: req.library, student: req.user, plan, method, utrIncluded: withUtr, shiftChoice });
  if (!withUtr) {
    const message = method === 'upi' ? 'Request sent. The librarian will confirm it.' : 'Request sent. Pay at the library desk to activate your membership.';
    return sendSuccess(res, result, message, 201);
  }
  try {
    const payment = await submitUtr({ library: req.library, student: req.user, payment: result.payment, ...utrInput, screenshot });
    return sendSuccess(res, { ...result, payment }, 'Request sent with your UTR. Your membership starts after the librarian verifies the payment.', 201);
  } catch (err) {
    // Rare race (e.g. the same UTR submitted elsewhere a moment ago): withdraw the half-made request.
    await cancelMembership(result.membership, { library: req.library, reason: 'Request could not be completed', actor: req.user, type: 'student' }).catch(() => {});
    throw err;
  }
}

async function findMyPayment(req) {
  const payment = await Payment.findOne({ _id: req.params.id, student: req.user._id, library: req.library._id });
  if (!payment) throw ApiError.notFound('Payment not found');
  return payment;
}

/** UPI ID, amount, payment link and QR for one of the student's pending UPI payments. */
export async function myUpiDetails(req, res) {
  const payment = await findMyPayment(req);
  if (payment.method !== 'upi' || payment.status !== 'pending') throw ApiError.badRequest('This payment is not waiting for a UPI payment');
  return sendSuccess(res, await upiPaymentDetails(req.library, payment));
}

/** Student submits the UTR / UPI reference (mandatory) and amount, plus an optional screenshot. */
export async function submitMyUtr(req, res) {
  const payment = await findMyPayment(req);
  const updated = await submitUtr({
    library: req.library,
    student: req.user,
    payment,
    utr: req.body.utr,
    amount: req.body.amount,
    screenshot: req.file ? privateFileKey('payments', req.file) : undefined,
  });
  return sendSuccess(res, updated, 'UTR submitted. Your membership starts after the librarian verifies the payment.');
}

export async function myHistory(req, res) {
  const items = await listMembershipEvents({ library: req.library._id, student: req.user._id, limit: 100 });
  return sendSuccess(res, items.map(({ actor, ...e }) => ({ ...e, actorName: e.actorRole === 'student' ? 'You' : e.actorName })));
}

async function myCardData(req) {
  const library = await Library.findById(req.library._id).populate('state', 'name').populate('city', 'name').lean();
  const locationText = [library.city?.name, library.state?.name, library.pincode].filter(Boolean).join(', ');
  return idCardData({ library, student: req.user, locationText });
}

export async function myIdCard(req, res) {
  return sendSuccess(res, await myCardData(req));
}

export async function downloadMyIdCard(req, res) {
  const data = await myCardData(req);
  const png = await renderIdCardPng(data);
  const base = `id-card-${data.membershipId}`;
  if (req.query.format === 'pdf') {
    res.setHeader('Content-Type', 'application/pdf');
    setContentDisposition(res, `${base}.pdf`);
    return res.send(idCardPdf(png, data));
  }
  res.setHeader('Content-Type', 'image/png');
  setContentDisposition(res, `${base}.png`);
  return res.send(png);
}

export async function cancelMyRequest(req, res) {
  const membership = await StudentMembership.findOne({ _id: req.params.id, student: req.user._id, status: 'pending' });
  if (!membership) throw ApiError.notFound('Pending request not found');
  const payment = membership.payment ? await Payment.findById(membership.payment).lean() : null;
  if (payment && payment.status !== 'pending') throw ApiError.badRequest('This request has already been paid and cannot be cancelled');
  if (payment?.verification?.status === 'submitted') throw ApiError.badRequest('Your UPI payment is being verified by the librarian, so this request cannot be cancelled now. Contact the library if you need help.');
  await cancelMembership(membership, { library: req.library, reason: 'Cancelled by student', actor: req.user, type: 'student' });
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
    studentAttendanceSummary({ library: req.library, studentId: req.user._id, from, to, joinedAt: attendanceStart(req.user) }),
  ]);
  return sendPaginated(res, items, { page, limit, total }, { summary });
}

export async function myStudyHours(req, res) {
  const tz = req.library.timezone;
  const today = dateKey(new Date(), tz);
  const period = ['day', 'week', 'month'].includes(req.query.period) ? req.query.period : 'day';
  const defaults = { day: addDaysKey(today, -29), week: addDaysKey(weekStartKey(today), -7 * 11), month: addMonthsKey(monthStartKey(today), -11) };
  const { from, to } = resolveRange({ from: req.query.from || defaults[period], to: req.query.to || today }, tz, { maxDays: 400 });
  const summary = await studentAttendanceSummary({ library: req.library, studentId: req.user._id, from, to, joinedAt: attendanceStart(req.user) });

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

  // Same streak as the "My study streak" screen (days in a row that reached the daily goal).
  const { streak } = await studentStreak({ library: req.library, student: req.user });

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
      streak: streak.current,
    },
  });
}

export async function myStreak(req, res) {
  const args = { library: req.library, student: req.user };
  const [streak, board] = await Promise.all([studentStreak(args), leaderboard({ ...args, scope: 'shift' })]);
  return sendSuccess(res, { ...streak, board: { scope: board.scope, shift: board.shift, ...board.me } });
}

export async function updateStudyGoal(req, res) {
  await setStudyGoal({ library: req.library, student: req.user, minutes: req.body.minutes });
  return sendSuccess(res, { goalMinutes: req.body.minutes }, 'Daily goal saved');
}

export async function myLeaderboard(req, res) {
  return sendSuccess(res, await leaderboard({ library: req.library, student: req.user, scope: req.query.scope, shiftId: req.query.shiftId }));
}

export async function updateLeaderboardVisibility(req, res) {
  const { visible } = req.body;
  await User.updateOne({ _id: req.user._id }, { $set: { leaderboardHidden: !visible } });
  return sendSuccess(res, { visible }, visible ? 'Your name is shown on the leaderboard' : 'Your name is hidden from the leaderboard');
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
    shifts: (req.user.membership?.shifts || []).filter(() => ['active', 'upcoming', 'suspended', 'pending'].includes(req.user.membership?.status)).map((s) => ({ name: s.name, timeText: shiftTimeText(s), seatNumber: s.seatNumber || null })),
    seatType: req.user.membership?.seatType || req.library.settings?.defaultSeatType,
    librarySeats: req.library.seatSummary,
  });
}

export async function myPayments(req, res) {
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 20 });
  const filter = { student: req.user._id, library: req.library._id };
  const [items, total, pending] = await Promise.all([
    Payment.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).select('-createdBy -confirmedBy -notes -verification.history.by').lean(),
    Payment.countDocuments(filter),
    Payment.aggregate([{ $match: { ...filter, status: 'pending' } }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
  ]);
  return sendPaginated(res, items, { page, limit, total }, { summary: { pendingCount: pending[0]?.count || 0, pendingAmount: pending[0]?.amount || 0 } });
}

/** Refer & earn: the student's code, rewards and friends who joined with it. */
export async function myReferrals(req, res) {
  return sendSuccess(res, await studentReferralOverview(req.library, req.user));
}

/** Adds a friend's referral code after signing up (only before the first membership payment). */
export async function applyReferralCode(req, res) {
  await linkReferral({ library: req.library, student: req.user, code: req.body.code });
  return sendSuccess(res, await studentReferralOverview(req.library, req.user), 'Referral code added');
}
