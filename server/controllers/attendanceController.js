import { Attendance, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, searchRegex, sendPaginated, sendSuccess } from '../utils/http.js';
import { DAY_MS, dateKey, formatDate, formatMinutes, formatTime, isDateKey, resolveRange } from '../utils/dates.js';
import { checkIn, checkOut, scanAction } from '../services/attendance.js';
import { parseQrPayload } from '../services/qr.js';
import { studentAttendanceSummary } from '../services/stats.js';
import { sendTableExport } from '../services/documents.js';
import { cardStatus, isCardToken } from '../services/idCard.js';
import { findLibraryStudent, studentView } from './studentController.js';

function describe(result, student, library) {
  const { action, attendance, seat, membership } = result;
  let warning;
  if (action === 'check-in' && membership) {
    const msLeft = new Date(membership.endDate) - Date.now();
    if (msLeft < 0) warning = 'Membership has expired - entry allowed within the grace period. Please renew.';
    else if (msLeft < 3 * DAY_MS) warning = `Membership expires on ${formatDate(membership.endDate, library.timezone)}.`;
  }
  const seatText = seat ? ` - Seat ${seat.number}` : '';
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
      warning,
    },
  };
}

export async function manualCheckIn(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.body.studentId);
  const result = await checkIn({ library: req.library, student, method: 'manual', actor: req.user, seatId: req.body.seatId });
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
  inactive: (name) => `${name} has no active membership`,
  deactivated: (name) => `${name}'s account is deactivated`,
};

/**
 * ID card QR scanned at the desk. The card only works while the membership is active today (no grace
 * period): an expired, cancelled or removed member's card is refused for entry. A member who is already
 * inside can still be checked out with it, so the visit is closed properly.
 */
async function scanIdCard(req, res, token) {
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
  const requested = req.body.action || 'auto';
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
  const result = await scanAction({ library: req.library, student, requested, actor: req.user, seatId: req.body.seatId });
  const { message, data } = describe(result, student, req.library);
  return sendSuccess(res, { ...data, source: 'id-card' }, message, result.action === 'check-in' ? 201 : 200);
}

export async function scanQr(req, res) {
  const cardToken = cardTokenFromScan(req.body.qrData);
  if (cardToken) return scanIdCard(req, res, cardToken);
  const parsed = parseQrPayload(req.body.qrData);
  if (!parsed) throw ApiError.badRequest('This is not a valid Smart Library student QR code', { code: 'INVALID_QR' });
  if (parsed.libraryId !== String(req.libraryId)) {
    throw ApiError.forbidden('This student is registered with a different library', { code: 'WRONG_LIBRARY' });
  }
  const student = await User.findOne({ _id: parsed.studentId, library: req.libraryId, role: 'student' });
  if (!student) throw ApiError.notFound('Student not found', { code: 'STUDENT_NOT_FOUND' });
  if ((student.qrVersion || 1) !== parsed.version) {
    throw ApiError.badRequest('This QR code has been replaced. Ask the student to open their latest QR code.', { code: 'QR_REVOKED' });
  }
  const result = await scanAction({ library: req.library, student, requested: req.body.action || 'auto', actor: req.user, seatId: req.body.seatId });
  const { message, data } = describe(result, student, req.library);
  return sendSuccess(res, data, message, result.action === 'check-in' ? 201 : 200);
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
  if (q.search && String(q.search).trim()) {
    const ids = await User.find({ library: req.libraryId, role: 'student', name: searchRegex(q.search) }).distinct('_id');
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
