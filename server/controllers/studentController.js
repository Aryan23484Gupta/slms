import { Attendance, Counter, MembershipPlan, Payment, Seat, StudentMembership, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex, getPagination, getSort, searchRegex, sendPaginated, sendSuccess } from '../utils/http.js';
import { temporaryPassword } from '../utils/security.js';
import { DAY_MS, addDaysKey, dateKey, formatDate } from '../utils/dates.js';
import { audit } from '../services/audit.js';
import { notify } from '../services/notifications.js';
import { assignMembership, effectiveStatus } from '../services/memberships.js';
import { checkOut } from '../services/attendance.js';
import { buildQrPayload, qrDataUrl } from '../services/qr.js';
import { studentAttendanceSummary } from '../services/stats.js';
import { sendTableExport } from '../services/documents.js';
import { deleteUpload, fileUrl } from '../middleware/upload.js';

const SORTS = { name: 'name', memberNo: 'memberNo', joined: 'createdAt', expiry: 'membership.endDate' };

/** Safe representation of a student for librarian views. */
export function studentView(s) {
  if (!s) return null;
  return {
    _id: s._id,
    name: s.name,
    email: s.email,
    mobile: s.mobile,
    avatar: s.avatar,
    studentId: s.studentId,
    college: s.college,
    memberNo: s.memberNo,
    notes: s.notes,
    isActive: s.isActive,
    membership: s.membership,
    createdAt: s.createdAt,
    lastLoginAt: s.lastLoginAt,
  };
}

export async function findLibraryStudent(libraryId, studentId) {
  const student = await User.findOne({ _id: studentId, library: libraryId, role: 'student' });
  if (!student) throw ApiError.notFound('Student not found in your library');
  return student;
}

function buildFilter(libraryId, q) {
  const filter = { library: libraryId, role: 'student' };
  if (q.status === 'active') filter.isActive = true;
  if (q.status === 'inactive') filter.isActive = false;
  if (q.membership === 'expiring') {
    filter['membership.status'] = 'active';
    filter['membership.endDate'] = { $lte: new Date(Date.now() + 7 * DAY_MS) };
  } else if (q.membership) {
    filter['membership.status'] = q.membership;
  }
  const term = String(q.search || '').trim();
  if (term) {
    const or = [{ name: searchRegex(term) }, { email: searchRegex(term) }, { studentId: searchRegex(term) }];
    const digits = term.replace(/\D/g, '');
    if (digits.length >= 3) or.push({ mobile: { $regex: escapeRegex(digits) } });
    if (/^\d{1,9}$/.test(term)) or.push({ memberNo: Number(term) });
    filter.$or = or;
  }
  return filter;
}

export async function listStudents(req, res) {
  const q = req.query;
  const filter = buildFilter(req.libraryId, q);
  const sort = getSort(q, SORTS, { createdAt: -1 });

  if (q.format === 'pdf' || q.format === 'xlsx') {
    const rows = await User.find(filter).sort(sort).limit(10000).lean();
    const tz = req.library.timezone;
    return sendTableExport(res, q.format, {
      title: 'Students',
      libraryName: req.library.name,
      filename: `students-${dateKey(new Date(), tz)}`,
      summary: [['Total students', rows.length]],
      columns: [
        { header: 'Member No.', key: 'memberNo', width: 11 },
        { header: 'Name', key: 'name', width: 26 },
        { header: 'Mobile', key: 'mobile', width: 14 },
        { header: 'Email', key: 'email', width: 28 },
        { header: 'Student ID', key: 'studentId', width: 14 },
        { header: 'College', key: 'college', width: 24 },
        { header: 'Plan', key: 'plan', width: 16 },
        { header: 'Membership', key: 'membershipStatus', width: 13 },
        { header: 'Valid till', key: 'validTill', width: 14 },
        { header: 'Account', key: 'account', width: 10 },
        { header: 'Joined', key: 'joined', width: 14 },
      ],
      rows: rows.map((s) => ({
        ...s,
        plan: s.membership?.planName || '',
        membershipStatus: s.membership?.status || 'none',
        validTill: s.membership?.endDate ? formatDate(s.membership.endDate, tz) : '',
        account: s.isActive ? 'Active' : 'Inactive',
        joined: formatDate(s.createdAt, tz),
      })),
    });
  }

  const { page, limit, skip } = getPagination(q);
  const [items, total] = await Promise.all([User.find(filter).sort(sort).skip(skip).limit(limit).lean(), User.countDocuments(filter)]);
  const present = await Attendance.find({ library: req.libraryId, status: 'in', student: { $in: items.map((s) => s._id) } })
    .select('student checkIn seatNumber')
    .lean();
  const presentBy = new Map(present.map((p) => [String(p.student), p]));
  return sendPaginated(
    res,
    items.map((s) => ({ ...studentView(s), presence: presentBy.get(String(s._id)) || null })),
    { page, limit, total },
  );
}

export async function getStudent(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  const tz = req.library.timezone;
  const today = dateKey(new Date(), tz);
  const [memberships, open, reservedSeat, occupiedSeat, pending, lifetime, recent] = await Promise.all([
    StudentMembership.find({ student: student._id }).sort({ startDate: -1 }).limit(50).lean(),
    Attendance.findOne({ student: student._id, status: 'in' }).lean(),
    Seat.findOne({ library: req.libraryId, reservedFor: student._id }).select('number floor room status').lean(),
    Seat.findOne({ library: req.libraryId, currentOccupant: student._id }).select('number floor room status').lean(),
    Payment.aggregate([{ $match: { student: student._id, status: 'pending' } }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
    Attendance.aggregate([
      { $match: { student: student._id } },
      { $group: { _id: null, minutes: { $sum: '$durationMinutes' }, days: { $addToSet: '$date' }, sessions: { $sum: 1 }, lastVisit: { $max: '$checkIn' } } },
    ]),
    studentAttendanceSummary({ library: req.library, studentId: student._id, from: addDaysKey(today, -29), to: today, joinedAt: student.createdAt }),
  ]);
  const life = lifetime[0];
  return sendSuccess(res, {
    student: studentView(student),
    memberships: memberships.map((m) => ({ ...m, status: effectiveStatus(m) })),
    presence: open ? { checkIn: open.checkIn, seatNumber: open.seatNumber, attendanceId: open._id } : null,
    seats: { reserved: reservedSeat, occupied: occupiedSeat },
    pendingPayments: { count: pending[0]?.count || 0, amount: pending[0]?.amount || 0 },
    stats: {
      totalMinutes: life?.minutes || 0,
      daysPresent: life?.days?.length || 0,
      sessions: life?.sessions || 0,
      lastVisit: life?.lastVisit || null,
      last30Days: recent,
    },
  });
}

export async function createStudent(req, res) {
  const b = req.body;
  const library = req.library;
  const [emailTaken, mobileTaken] = await Promise.all([
    User.exists({ role: 'student', library: library._id, email: b.email }),
    User.exists({ role: 'student', library: library._id, mobile: b.mobile }),
  ]);
  if (emailTaken) throw ApiError.conflict('A student with this email is already registered', { code: 'DUPLICATE' });
  if (mobileTaken) throw ApiError.conflict('A student with this mobile number is already registered', { code: 'DUPLICATE' });

  let plan = null;
  if (b.planId) {
    plan = await MembershipPlan.findOne({ _id: b.planId, library: library._id, status: 'active' });
    if (!plan) throw ApiError.badRequest('Selected membership plan is not available');
  }

  const tempPassword = b.password ? null : temporaryPassword();
  const student = await User.create({
    role: 'student',
    name: b.name,
    email: b.email,
    mobile: b.mobile,
    password: b.password || tempPassword,
    library: library._id,
    studentId: b.studentId || undefined,
    college: b.college || undefined,
    notes: b.notes || undefined,
    memberNo: await Counter.next(`member:${library._id}`),
    createdBy: req.user._id,
  });

  let membership = null;
  if (plan) {
    membership = await assignMembership({
      library,
      student,
      plan,
      startKey: b.startDate,
      amount: b.amount,
      payment: { method: b.paymentMethod || 'cash', status: b.paymentStatus || 'paid', reference: b.paymentReference },
      actor: req.user,
      seatId: b.seatId,
    });
  }

  await notify({
    library,
    recipients: [student._id],
    type: 'registration',
    title: `Welcome to ${library.name}`,
    message: `Your student account has been created (member no. ${student.memberNo}). Log in with your email or mobile number. Use "Forgot password" on the login page if you need to set a new password.`,
    link: '/student/dashboard',
  });
  await audit(req, 'student.create', { entityType: 'User', entityId: student._id, details: { plan: plan?.name } });

  const fresh = await User.findById(student._id).lean();
  return sendSuccess(
    res,
    {
      student: studentView(fresh),
      tempPassword,
      membership: membership?.membership || null,
      payment: membership?.payment || null,
      warning: membership?.warning,
    },
    'Student registered',
    201,
  );
}

export async function updateStudent(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  const b = req.body;
  if (b.email && b.email !== student.email && (await User.exists({ role: 'student', library: req.libraryId, email: b.email, _id: { $ne: student._id } }))) {
    throw ApiError.conflict('Another student already uses this email', { code: 'DUPLICATE' });
  }
  if (b.mobile && b.mobile !== student.mobile && (await User.exists({ role: 'student', library: req.libraryId, mobile: b.mobile, _id: { $ne: student._id } }))) {
    throw ApiError.conflict('Another student already uses this mobile number', { code: 'DUPLICATE' });
  }
  for (const key of ['name', 'email', 'mobile']) if (b[key]) student[key] = b[key];
  for (const key of ['studentId', 'college', 'notes']) if (b[key] !== undefined) student[key] = b[key] || undefined;
  const statusChanged = b.isActive !== undefined && b.isActive !== student.isActive;
  if (statusChanged) student.isActive = b.isActive;
  await student.save();
  if (statusChanged && !student.isActive) await checkOutIfPresent(req, student);
  await audit(req, 'student.update', { entityType: 'User', entityId: student._id, details: { fields: Object.keys(b) } });
  return sendSuccess(res, studentView(student), 'Student details updated');
}

async function checkOutIfPresent(req, student) {
  const open = await Attendance.exists({ student: student._id, status: 'in' });
  if (open) await checkOut({ library: req.library, student, actor: req.user });
}

export async function setStudentStatus(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  student.isActive = req.body.isActive;
  if (!student.isActive) student.tokenVersion = (student.tokenVersion || 0) + 1; // sign the student out
  await student.save();
  if (!student.isActive) await checkOutIfPresent(req, student);
  await audit(req, student.isActive ? 'student.activate' : 'student.deactivate', { entityType: 'User', entityId: student._id });
  return sendSuccess(res, studentView(student), student.isActive ? 'Account activated' : 'Account deactivated');
}

export async function deleteStudent(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  const [attendance, payments, memberships] = await Promise.all([
    Attendance.exists({ student: student._id }),
    Payment.exists({ student: student._id }),
    StudentMembership.exists({ student: student._id }),
  ]);
  if (attendance || payments || memberships) {
    throw ApiError.conflict('This student has attendance, membership or payment history, so the account cannot be deleted. Deactivate it instead.', {
      code: 'HAS_HISTORY',
    });
  }
  await Seat.updateMany({ library: req.libraryId, reservedFor: student._id }, { $unset: { reservedFor: 1, reservedMembership: 1, reservedUntil: 1 }, $set: { status: 'available' } });
  await User.deleteOne({ _id: student._id });
  deleteUpload(student.avatar);
  await audit(req, 'student.delete', { entityType: 'User', entityId: student._id, details: { name: student.name, memberNo: student.memberNo } });
  return sendSuccess(res, null, 'Student deleted');
}

export async function getStudentQr(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  return sendSuccess(res, { qr: await qrDataUrl(buildQrPayload(student)), name: student.name, memberNo: student.memberNo, libraryName: req.library.name });
}

export async function regenerateStudentQr(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  student.qrVersion = (student.qrVersion || 1) + 1;
  await student.save();
  await audit(req, 'student.qr_regenerated', { entityType: 'User', entityId: student._id });
  return sendSuccess(res, { qr: await qrDataUrl(buildQrPayload(student)), name: student.name, memberNo: student.memberNo }, 'New QR code generated. Old codes no longer work.');
}

export async function resetStudentPassword(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  const tempPassword = temporaryPassword();
  student.password = tempPassword;
  student.tokenVersion = (student.tokenVersion || 0) + 1;
  await student.save();
  await audit(req, 'student.password_reset_by_librarian', { entityType: 'User', entityId: student._id });
  return sendSuccess(res, { tempPassword }, 'Temporary password generated. Share it with the student privately.');
}

export async function uploadStudentAvatar(req, res) {
  if (!req.file) throw ApiError.badRequest('Choose an image to upload');
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  const previous = student.avatar;
  student.avatar = fileUrl('avatars', req.file);
  await student.save();
  deleteUpload(previous);
  return sendSuccess(res, studentView(student), 'Photo updated');
}

/** Lightweight lookup used by pickers (check-in desk, seat assignment, payments). */
export async function searchStudents(req, res) {
  const term = String(req.query.q || '').trim();
  const filter = buildFilter(req.libraryId, { search: term, status: req.query.includeInactive ? undefined : 'active' });
  const items = await User.find(filter).sort({ name: 1 }).limit(15).select('name memberNo mobile avatar membership isActive').lean();
  const present = await Attendance.find({ status: 'in', student: { $in: items.map((s) => s._id) } }).select('student').lean();
  const presentIds = new Set(present.map((p) => String(p.student)));
  return sendSuccess(
    res,
    items.map((s) => ({ ...studentView(s), isPresent: presentIds.has(String(s._id)) })),
  );
}
