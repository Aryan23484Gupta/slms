import { Attendance, OfflineScan, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, searchRegex, sendPaginated, sendSuccess } from '../utils/http.js';
import { DAY_MS, dateKey, formatDate, formatMinutes, formatTime, isDateKey, resolveRange } from '../utils/dates.js';
import { checkIn, checkOut, scanAction } from '../services/attendance.js';
import { parseQrPayload } from '../services/qr.js';
import { studentAttendanceSummary } from '../services/stats.js';
import { sendTableExport } from '../services/documents.js';
import { cardStatus, isCardToken, memberNoFromCode, membershipCode } from '../services/idCard.js';
import { escapeRegex } from '../utils/http.js';
import { Shift, StudentMembership } from '../models/index.js';
import { HOLDING_STATUSES, SHIFT_SORT, shiftTimeText } from '../services/shifts.js';
import { endOfDay, startOfDay } from '../utils/dates.js';

/** Name, mobile, student ID, member number or membership ID ("HQ7K2M-0012") search. */
export function studentSearchOr(library, term) {
  const text = String(term || '').trim();
  const or = [{ name: searchRegex(text) }, { studentId: searchRegex(text) }];
  const digits = text.replace(/\D/g, '');
  if (digits.length >= 4) or.push({ mobile: { $regex: escapeRegex(digits) } });
  if (/^\d{1,9}$/.test(text)) or.push({ memberNo: Number(text) });
  const fromCode = memberNoFromCode(library, text);
  if (fromCode) or.push({ memberNo: fromCode });
  return or;
}
import { findLibraryStudent, studentView } from './studentController.js';

function describe(result, student, library) {
  const { action, attendance, seat, membership, shift } = result;
  let warning;
  if (action === 'check-in' && membership) {
    const msLeft = new Date(membership.endDate) - Date.now();
    if (msLeft < 0) warning = 'Membership has expired - entry allowed within the grace period. Please renew.';
    else if (msLeft < 3 * DAY_MS) warning = `Membership expires on ${formatDate(membership.endDate, library.timezone)}.`;
  }
  const seatText = `${shift ? ` - ${shift.name} shift` : ''}${seat ? ` - Seat ${seat.number}` : ''}`;
  const message =
    action === 'check-in'
      ? `${student.name} checked in at ${formatTime(attendance.checkIn, library.timezone)}${seatText}`
      : `${student.name} checked out - studied ${formatMinutes(attendance.durationMinutes)}`;
  return {
    message,
    data: {
      action,
      student: studentView(student, library),
      attendance,
      seat: seat ? { _id: seat._id, number: seat.number, floor: seat.floor, room: seat.room } : attendance.seatNumber ? { number: attendance.seatNumber } : null,
      membership: membership ? { planName: membership.planSnapshot?.name, endDate: membership.endDate } : null,
      shift: shift ? { _id: shift.shift, name: shift.name, startTime: shift.startTime, endTime: shift.endTime, timeText: shiftTimeText(shift) } : attendance.shiftName ? { _id: attendance.shift, name: attendance.shiftName } : null,
      warning,
    },
  };
}

export async function manualCheckIn(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.body.studentId);
  const result = await checkIn({ library: req.library, student, method: 'manual', actor: req.user, seatId: req.body.seatId, shiftId: req.body.shiftId });
  const { message, data } = describe(result, student, req.library);
  return sendSuccess(res, data, message, 201);
}

export async function manualCheckOut(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.body.studentId);
  const result = await checkOut({ library: req.library, student, actor: req.user });
  const { message, data } = describe(result, student, req.library);
  return sendSuccess(res, data, message);
}

/** Extracts the card token from an ID card QR (".../verify/<token>") or a bare token. */
export function cardTokenFromScan(text) {
  const value = String(text || '').trim();
  if (isCardToken(value)) return value;
  const match = value.match(/\/verify\/([A-Za-z0-9_-]{32})(?:[/?#]|$)/);
  return match ? match[1] : null;
}

const CARD_REFUSAL = {
  expired: (name) => `${name}'s membership has expired`,
  cancelled: (name) => `${name}'s membership was cancelled`,
  suspended: (name) => `${name}'s membership is suspended`,
  inactive: (name) => `${name} has no active membership`,
  deactivated: (name) => `${name}'s account is deactivated`,
};

/**
 * ID card QR scanned at the desk. The card only works while the membership is active today (no grace
 * period): an expired, cancelled or removed member's card is refused for entry. A member who is already
 * inside can still be checked out with it, so the visit is closed properly.
 */
async function scanIdCard(req, token, { requested, at }) {
  const student = await User.findOne({ cardToken: token, role: 'student' });
  if (!student) {
    throw ApiError.badRequest('This ID card is not valid (it may have been replaced). Ask the student for their latest card.', { code: 'CARD_INVALID' });
  }
  if (String(student.library) !== String(req.libraryId)) {
    throw ApiError.forbidden('This student is registered with a different library', { code: 'WRONG_LIBRARY' });
  }
  if (student.enrollment?.status === 'removed') {
    throw ApiError.forbidden(`ID card not valid: ${student.name} has been removed from this library`, { code: 'STUDENT_REMOVED' });
  }
  const status = cardStatus(student);
  if (status !== 'active') {
    const inside = await Attendance.exists({ student: student._id, status: 'in' });
    if (!inside || requested === 'check-in') {
      const why = (!student.isActive ? CARD_REFUSAL.deactivated : CARD_REFUSAL[status] || CARD_REFUSAL.inactive)(student.name);
      throw ApiError.forbidden(`ID card not valid: ${why}. Entry not allowed.`, {
        code: 'CARD_INVALID',
        details: { cardStatus: status },
      });
    }
  }
  const result = await scanAction({ library: req.library, student, requested, actor: req.user, seatId: req.body.seatId, shiftId: req.body.shiftId, at });
  const { message, data } = describe(result, student, req.library);
  return { status: result.action === 'check-in' ? 201 : 200, message, data: { ...data, source: 'id-card' } };
}

/** Records one QR scan (student QR or ID card). `at` is the original time of a scan made offline. */
async function performScan(req, { qrData, requested = 'auto', at }) {
  const cardToken = cardTokenFromScan(qrData);
  if (cardToken) return scanIdCard(req, cardToken, { requested, at });
  const parsed = parseQrPayload(qrData);
  if (!parsed) throw ApiError.badRequest('This is not a valid Smart Library student QR code', { code: 'INVALID_QR' });
  if (parsed.libraryId !== String(req.libraryId)) {
    throw ApiError.forbidden('This student is registered with a different library', { code: 'WRONG_LIBRARY' });
  }
  const student = await User.findOne({ _id: parsed.studentId, library: req.libraryId, role: 'student' });
  if (!student) throw ApiError.notFound('Student not found', { code: 'STUDENT_NOT_FOUND' });
  if ((student.qrVersion || 1) !== parsed.version) {
    throw ApiError.badRequest('This QR code has been replaced. Ask the student to open their latest QR code.', { code: 'QR_REVOKED' });
  }
  const result = await scanAction({ library: req.library, student, requested, actor: req.user, seatId: req.body.seatId, shiftId: req.body.shiftId, at });
  const { message, data } = describe(result, student, req.library);
  return { status: result.action === 'check-in' ? 201 : 200, message, data };
}

export async function scanQr(req, res) {
  const { status, message, data } = await performScan(req, { qrData: req.body.qrData, requested: req.body.action || 'auto' });
  return sendSuccess(res, data, message, status);
}

/** Offline scans older than this are not recorded (the visit is long over and the rules may have changed). */
export const OFFLINE_SCAN_MAX_AGE_MS = 72 * 3_600_000;
const PROCESSING_TIMEOUT_MS = 2 * 60_000;

/** The parts of a scan result the app needs to show what happened to a saved scan. */
const syncSummary = (data) =>
  data
    ? {
        action: data.action,
        student: data.student ? { _id: data.student._id, name: data.student.name, memberNo: data.student.memberNo, avatar: data.student.avatar } : undefined,
        warning: data.warning,
      }
    : {};

/** Student named by a QR code, for failed offline scans (so the desk knows whose scan it was). */
async function studentForQr(req, qrData) {
  const token = cardTokenFromScan(qrData);
  const parsed = token ? null : parseQrPayload(qrData);
  const filter = token ? { cardToken: token } : parsed ? { _id: parsed.studentId } : null;
  if (!filter) return undefined;
  const s = await User.findOne({ ...filter, library: req.libraryId, role: 'student' }).select('name memberNo avatar').lean();
  return s ? { _id: s._id, name: s.name, memberNo: s.memberNo, avatar: s.avatar } : undefined;
}

/**
 * POST /attendance/sync - QR scans the librarian app saved while it had no internet. They are recorded
 * in the order they were scanned, each at its original scan time, with the same rules as a live scan.
 * Each scan carries the phone's id for it, so sending the same scan again (lost reply, retry) never
 * records it twice: the first result is returned with `duplicate: true`.
 */
export async function syncOfflineScans(req, res) {
  const now = Date.now();
  const scans = [...req.body.scans].sort((a, b) => new Date(a.scannedAt) - new Date(b.scannedAt));
  const results = [];
  for (const scan of scans) {
    const id = String(scan.id).trim();
    let at = new Date(scan.scannedAt);
    if (at.getTime() > now) at = new Date(now); // phone clock ahead of the server

    let entry;
    try {
      entry = await OfflineScan.create({ library: req.libraryId, clientId: id, scannedAt: at, syncedBy: req.user._id });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      const saved = await OfflineScan.findOne({ library: req.libraryId, clientId: id }).lean();
      if (saved?.status === 'done') {
        results.push({ ...saved.result, id, duplicate: true });
        continue;
      }
      if (saved && now - new Date(saved.updatedAt).getTime() < PROCESSING_TIMEOUT_MS) {
        results.push({ id, ok: false, retry: true, code: 'SYNC_IN_PROGRESS', message: 'This scan is being recorded. It will be checked again shortly.' });
        continue;
      }
      // A previous attempt stopped half way (server restart): try once more.
      entry = await OfflineScan.findOneAndUpdate({ library: req.libraryId, clientId: id }, { $set: { status: 'processing', syncedBy: req.user._id } }, { returnDocument: 'after' });
    }

    let result;
    if (now - at.getTime() > OFFLINE_SCAN_MAX_AGE_MS) {
      result = { id, ok: false, code: 'SCAN_TOO_OLD', message: 'This scan is more than 3 days old and was not recorded.', student: await studentForQr(req, scan.qrData) };
    } else {
      try {
        const done = await performScan(req, { qrData: scan.qrData, requested: scan.action || 'auto', at });
        result = { id, ok: true, message: done.message, ...syncSummary(done.data) };
      } catch (err) {
        if (!(err instanceof ApiError)) {
          await OfflineScan.deleteOne({ _id: entry._id }); // unexpected failure: let the phone send it again
          results.push({ id, ok: false, retry: true, code: 'SERVER_ERROR', message: 'Could not record this scan right now. It will be sent again.' });
          continue;
        }
        result = { id, ok: false, code: err.code, message: err.message, student: await studentForQr(req, scan.qrData) };
      }
    }
    result.scannedAt = at.toISOString();
    await OfflineScan.updateOne({ _id: entry._id }, { $set: { status: 'done', result } });
    results.push(result);
  }
  const recorded = results.filter((r) => r.ok).length;
  return sendSuccess(res, { results }, `${recorded} of ${results.length} offline scan${results.length === 1 ? '' : 's'} recorded`);
}

/**
 * GET /attendance/offline-roster - the library's students (name, member no., photo, inside now), saved by
 * the app so an offline scan can still show whose QR code it was.
 */
export async function offlineRoster(req, res) {
  const [students, inside] = await Promise.all([
    User.find({ library: req.libraryId, role: 'student', 'enrollment.status': { $ne: 'removed' } })
      .select('name memberNo avatar')
      .sort({ memberNo: 1 })
      .limit(5000)
      .lean(),
    Attendance.distinct('student', { library: req.libraryId, status: 'in' }),
  ]);
  const insideSet = new Set(inside.map(String));
  return sendSuccess(res, {
    libraryId: req.libraryId,
    generatedAt: new Date().toISOString(),
    students: students.map((s) => ({ _id: s._id, name: s.name, memberNo: s.memberNo, avatar: s.avatar, inside: insideSet.has(String(s._id)) })),
  });
}

export async function presentNow(req, res) {
  const sessions = await Attendance.find({ library: req.libraryId, status: 'in' })
    .sort({ checkIn: -1 })
    .populate('student', 'name memberNo mobile avatar membership')
    .lean();
  return sendSuccess(res, sessions);
}

export async function listAttendance(req, res) {
  const q = req.query;
  const tz = req.library.timezone;
  const filter = { library: req.libraryId };
  let rangeText;
  if (isDateKey(q.date)) {
    filter.date = q.date;
    rangeText = formatDate(new Date(`${q.date}T12:00:00Z`), 'UTC');
  } else {
    const { from, to } = resolveRange(q, tz, { defaultDays: 1 });
    filter.date = { $gte: from, $lte: to };
    rangeText = `${from} to ${to}`;
  }
  if (q.student) filter.student = q.student;
  if (q.status) filter.status = q.status;
  if (q.shift) filter.shift = q.shift;
  if (q.search && String(q.search).trim()) {
    const ids = await User.find({ library: req.libraryId, role: 'student', $or: studentSearchOr(req.library, q.search) }).distinct('_id');
    filter.student = { $in: q.student ? ids.filter((id) => String(id) === String(q.student)) : ids };
  }

  if (q.format === 'pdf' || q.format === 'xlsx') {
    const rows = await Attendance.find(filter).sort({ checkIn: -1 }).limit(10000).populate('student', 'name memberNo').lean();
    return sendTableExport(res, q.format, {
      title: 'Entry & exit log',
      subtitle: rangeText,
      libraryName: req.library.name,
      filename: `attendance-log-${dateKey(new Date(), tz)}`,
      summary: [['Sessions', rows.length]],
      columns: [
        { header: 'Date', key: 'date', width: 12 },
        { header: 'Member No.', key: 'memberNo', width: 11 },
        { header: 'Student', key: 'name', width: 26 },
        { header: 'Shift', key: 'shift', width: 14 },
        { header: 'Check-in', key: 'in', width: 12 },
        { header: 'Check-out', key: 'out', width: 14 },
        { header: 'Duration', key: 'duration', width: 11 },
        { header: 'Seat', key: 'seatNumber', width: 9 },
        { header: 'Method', key: 'method', width: 9 },
      ],
      rows: rows.map((r) => ({
        date: r.date,
        memberNo: r.student?.memberNo,
        name: r.student?.name,
        shift: r.shiftName || '',
        in: formatTime(r.checkIn, tz),
        out: r.checkOut ? `${formatTime(r.checkOut, tz)}${dateKey(r.checkOut, tz) !== r.date ? ' (+1)' : ''}${r.autoClosed ? ' auto' : ''}` : 'Inside',
        duration: r.status === 'out' ? formatMinutes(r.durationMinutes) : '',
        seatNumber: r.seatNumber || '',
        method: r.method,
      })),
    });
  }

  const { page, limit, skip } = getPagination(q, { defaultLimit: 25 });
  const [items, total] = await Promise.all([
    Attendance.find(filter).sort({ checkIn: -1 }).skip(skip).limit(limit).populate('student', 'name memberNo avatar').lean(),
    Attendance.countDocuments(filter),
  ]);
  return sendPaginated(res, items, { page, limit, total });
}

export async function studentAttendance(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  const tz = req.library.timezone;
  const { from, to } = resolveRange(req.query, tz, { defaultDays: 30 });
  const { page, limit, skip } = getPagination(req.query, { defaultLimit: 20 });
  const filter = { library: req.libraryId, student: student._id, date: { $gte: from, $lte: to } };
  const [items, total, summary] = await Promise.all([
    Attendance.find(filter).sort({ checkIn: -1 }).skip(skip).limit(limit).lean(),
    Attendance.countDocuments(filter),
    studentAttendanceSummary({ library: req.library, studentId: student._id, from, to, joinedAt: student.createdAt }),
  ]);
  return sendPaginated(res, items, { page, limit, total }, { summary, today: dateKey(new Date(), tz) });
}

/**
 * Shift-wise attendance for one day: for every shift (or the selected one), the students enrolled in
 * it that day, who checked in (with times) and who is absent.
 */
export async function shiftAttendance(req, res) {
  const tz = req.library.timezone;
  const date = isDateKey(req.query.date) ? req.query.date : dateKey(new Date(), tz);
  const dayStart = startOfDay(date, tz);
  const dayEnd = endOfDay(date, tz);
  const shiftFilter = { library: req.libraryId };
  if (req.query.shift) shiftFilter._id = req.query.shift;
  const shifts = await Shift.find(shiftFilter).sort(SHIFT_SORT).lean();
  const term = String(req.query.search || '').trim();
  const searchIds = term ? new Set((await User.find({ library: req.libraryId, role: 'student', $or: studentSearchOr(req.library, term) }).distinct('_id')).map(String)) : null;

  const [memberships, records] = await Promise.all([
    StudentMembership.find({
      library: req.libraryId,
      'shifts.shift': { $in: shifts.map((s) => s._id) },
      status: { $in: [...HOLDING_STATUSES.filter((s) => s !== 'pending'), 'expired'] },
      startDate: { $lte: dayEnd },
      endDate: { $gte: dayStart },
    })
      .populate('student', 'name memberNo mobile avatar enrollment')
      .lean(),
    Attendance.find({ library: req.libraryId, date, shift: { $in: shifts.map((s) => s._id) } }).lean(),
  ]);
  const recordKey = (studentId, shiftId) => `${studentId}:${shiftId}`;
  const byKey = new Map(records.map((r) => [recordKey(r.student, r.shift), r]));

  const result = shifts.map((shift) => {
    const rows = [];
    for (const m of memberships) {
      if (!m.student || m.student.enrollment?.status === 'removed') continue;
      if (searchIds && !searchIds.has(String(m.student._id))) continue;
      const entry = m.shifts.find((s) => String(s.shift) === String(shift._id));
      if (!entry) continue;
      const record = byKey.get(recordKey(m.student._id, shift._id));
      rows.push({
        student: { _id: m.student._id, name: m.student.name, memberNo: m.student.memberNo, mobile: m.student.mobile, avatar: m.student.avatar, membershipId: membershipCode(req.library, m.student) },
        membershipStatus: m.status,
        seatNumber: entry.seatNumber || null,
        status: record ? (record.status === 'in' ? 'present' : 'left') : 'absent',
        attendanceId: record?._id || null,
        checkIn: record?.checkIn || null,
        checkOut: record?.checkOut || null,
        durationMinutes: record?.durationMinutes || 0,
        visits: record?.visits || 0,
      });
    }
    // Visits recorded in the shift by students who are not (or no longer) enrolled in it.
    for (const r of records.filter((x) => String(x.shift) === String(shift._id))) {
      if (!rows.some((row) => String(row.student._id) === String(r.student))) rows.push({ student: { _id: r.student }, status: r.status === 'in' ? 'present' : 'left', checkIn: r.checkIn, checkOut: r.checkOut, attendanceId: r._id, durationMinutes: r.durationMinutes, visits: r.visits, notEnrolled: true });
    }
    rows.sort((a, b) => (a.status === 'absent') - (b.status === 'absent') || String(a.student.name || '').localeCompare(String(b.student.name || '')));
    const present = rows.filter((r) => r.status !== 'absent').length;
    return {
      shift: { _id: shift._id, name: shift.name, startTime: shift.startTime, endTime: shift.endTime, timeText: shiftTimeText(shift), status: shift.status, capacity: shift.capacity },
      enrolled: rows.filter((r) => !r.notEnrolled).length,
      present,
      inside: rows.filter((r) => r.status === 'present').length,
      absent: rows.filter((r) => r.status === 'absent').length,
      rows,
    };
  });

  // Fill names of non-enrolled visitors.
  const missing = result.flatMap((s) => s.rows.filter((r) => r.notEnrolled).map((r) => r.student._id));
  if (missing.length) {
    const users = new Map((await User.find({ _id: { $in: missing } }).select('name memberNo mobile avatar').lean()).map((u) => [String(u._id), u]));
    for (const s of result) for (const r of s.rows) if (r.notEnrolled) r.student = { ...users.get(String(r.student._id)), _id: r.student._id };
  }

  if (req.query.format === 'pdf' || req.query.format === 'xlsx') {
    const rows = result.flatMap((s) => s.rows.map((r) => ({ ...r, shiftName: s.shift.name })));
    return sendTableExport(res, req.query.format, {
      title: 'Shift-wise attendance',
      subtitle: formatDate(new Date(`${date}T12:00:00Z`), 'UTC'),
      libraryName: req.library.name,
      filename: `shift-attendance-${date}`,
      summary: result.map((s) => [s.shift.name, `${s.present}/${s.enrolled} present`]),
      columns: [
        { header: 'Shift', key: 'shiftName', width: 14 },
        { header: 'Membership ID', key: 'membershipId', width: 15 },
        { header: 'Student', key: 'name', width: 26 },
        { header: 'Seat', key: 'seat', width: 8 },
        { header: 'Status', key: 'status', width: 10 },
        { header: 'Check-in', key: 'in', width: 11 },
        { header: 'Check-out', key: 'out', width: 11 },
        { header: 'Duration', key: 'duration', width: 10 },
      ],
      rows: rows.map((r) => ({
        shiftName: r.shiftName,
        membershipId: r.student.membershipId || '',
        name: r.student.name || '',
        seat: r.seatNumber || '',
        status: r.status,
        in: r.checkIn ? formatTime(r.checkIn, tz) : '',
        out: r.checkOut ? formatTime(r.checkOut, tz) : r.status === 'present' ? 'Inside' : '',
        duration: r.durationMinutes ? formatMinutes(r.durationMinutes) : '',
      })),
    });
  }
  return sendSuccess(res, { date, shifts: result });
}
