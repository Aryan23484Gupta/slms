import { Attendance, Counter, Library, MembershipPlan, Payment, Seat, StudentMembership, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { escapeRegex, getPagination, getSort, searchRegex, sendPaginated, sendSuccess, setContentDisposition } from '../utils/http.js';
import { temporaryPassword } from '../utils/security.js';
import { DAY_MS, addDaysKey, dateKey, formatDate, startOfDay } from '../utils/dates.js';
import { ID_TYPES, applyStudentId, displayIdNumber } from '../utils/studentIds.js';
import { audit } from '../services/audit.js';
import { notify } from '../services/notifications.js';
import { assignMembership, effectiveStatus, removeStudentFromLibrary, restoreStudentToLibrary } from '../services/memberships.js';
import { checkOut } from '../services/attendance.js';
import { buildQrPayload, qrDataUrl } from '../services/qr.js';
import { attendanceStart, studentAttendanceSummary } from '../services/stats.js';
import { sendTableExport } from '../services/documents.js';
import { deleteImage, keepRequestImages, storeRequestImage } from '../services/storage.js';
import { listMembershipEvents } from '../services/membershipEvents.js';
import { findReferrer, linkReferral, referralSettings } from '../services/referrals.js';
import { parseShiftChoice } from '../services/shifts.js';
import { idCardData, idCardPdf, memberNoFromCode, membershipCode, renderIdCardPng, rotateCardToken } from '../services/idCard.js';

const SORTS = { name: 'name', memberNo: 'memberNo', joined: 'joinedAt', expiry: 'membership.endDate' };

/** Safe representation of a student for librarian views. */
export function studentView(s, library) {
  if (!s) return null;
  return {
    membershipId: library ? membershipCode(library, s) : undefined,
    enrollment: { status: s.enrollment?.status || 'active', removedAt: s.enrollment?.removedAt, removalReason: s.enrollment?.removalReason, restoredAt: s.enrollment?.restoredAt },
    _id: s._id,
    name: s.name,
    email: s.email,
    mobile: s.mobile,
    referralCode: s.referralCode,
    avatar: s.avatar,
    idType: s.idType,
    idTypeLabel: ID_TYPES[s.idType],
    studentId: s.studentId,
    idNumberDisplay: displayIdNumber(s.idType, s.studentId) || undefined,
    college: s.college,
    memberNo: s.memberNo,
    notes: s.notes,
    isActive: s.isActive,
    membership: s.membership,
    joinedAt: s.joinedAt || s.createdAt,
    createdAt: s.createdAt,
    lastLoginAt: s.lastLoginAt,
  };
}

export async function findLibraryStudent(libraryId, studentId) {
  const student = await User.findOne({ _id: studentId, library: libraryId, role: 'student' });
  if (!student) throw ApiError.notFound('Student not found in your library');
  return student;
}

function buildFilter(library, q) {
  const libraryId = library._id ?? library;
  const filter = { library: libraryId, role: 'student' };
  if (q.status === 'active') filter.isActive = true;
  if (q.status === 'inactive') filter.isActive = false;
  // Removed students are hidden unless asked for (they keep their records).
  if (q.enrollment === 'removed') filter['enrollment.status'] = 'removed';
  else if (q.enrollment !== 'all') filter['enrollment.status'] = { $ne: 'removed' };
  if (q.membership === 'expiring') {
    filter['membership.status'] = 'active';
    filter['membership.endDate'] = { $lte: new Date(Date.now() + 7 * DAY_MS) };
  } else if (q.membership === 'inactive') {
    filter['membership.status'] = { $in: ['none', 'upcoming', null] };
  } else if (q.membership) {
    filter['membership.status'] = q.membership;
  }
  const term = String(q.search || '').trim();
  if (term) {
    const or = [{ name: searchRegex(term) }, { email: searchRegex(term) }, { studentId: searchRegex(term) }];
    const digits = term.replace(/\D/g, '');
    if (digits.length >= 3) or.push({ mobile: { $regex: escapeRegex(digits) } });
    if (/^\d{1,9}$/.test(term)) or.push({ memberNo: Number(term) });
    const fromCode = library.code ? memberNoFromCode(library, term) : null;
    if (fromCode) or.push({ memberNo: fromCode });
    filter.$or = or;
  }
  return filter;
}

export async function listStudents(req, res) {
  const q = req.query;
  const filter = buildFilter(req.library, q);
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
        { header: 'Membership ID', key: 'membershipId', width: 15 },
        { header: 'Name', key: 'name', width: 26 },
        { header: 'Mobile', key: 'mobile', width: 14 },
        { header: 'Email', key: 'email', width: 28 },
        { header: 'ID type', key: 'idTypeLabel', width: 16 },
        { header: 'ID number', key: 'idNumber', width: 16 },
        { header: 'College', key: 'college', width: 24 },
        { header: 'Plan', key: 'plan', width: 16 },
        { header: 'Membership', key: 'membershipStatus', width: 13 },
        { header: 'Valid till', key: 'validTill', width: 14 },
        { header: 'Account', key: 'account', width: 10 },
        { header: 'Joined', key: 'joined', width: 14 },
      ],
      rows: rows.map((s) => ({
        ...s,
        membershipId: membershipCode(req.library, s),
        idTypeLabel: ID_TYPES[s.idType] || '',
        idNumber: displayIdNumber(s.idType, s.studentId),
        plan: s.membership?.planName || '',
        membershipStatus: s.membership?.status || 'none',
        validTill: s.membership?.endDate ? formatDate(s.membership.endDate, tz) : '',
        account: s.isActive ? 'Active' : 'Inactive',
        joined: formatDate(s.joinedAt || s.createdAt, tz),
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
    items.map((s) => ({ ...studentView(s, req.library), presence: presentBy.get(String(s._id)) || null })),
    { page, limit, total },
  );
}

export async function getStudent(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  const tz = req.library.timezone;
  const today = dateKey(new Date(), tz);
  const [memberships, open, reservedSeat, occupiedSeat, pending, lifetime, recent, payments, history] = await Promise.all([
    StudentMembership.find({ student: student._id }).sort({ startDate: -1 }).limit(50).populate('cancelledBy', 'name').populate('payment', 'status method amount receiptNo utr verification.status').lean(),
    Attendance.findOne({ student: student._id, status: 'in' }).lean(),
    Seat.findOne({ library: req.libraryId, reservedFor: student._id }).select('number floor room status').lean(),
    Seat.findOne({ library: req.libraryId, currentOccupant: student._id }).select('number floor room status').lean(),
    Payment.aggregate([{ $match: { student: student._id, status: 'pending' } }, { $group: { _id: null, count: { $sum: 1 }, amount: { $sum: '$amount' } } }]),
    Attendance.aggregate([
      { $match: { student: student._id } },
      { $group: { _id: null, minutes: { $sum: '$durationMinutes' }, days: { $addToSet: '$date' }, sessions: { $sum: 1 }, lastVisit: { $max: '$checkIn' } } },
    ]),
    studentAttendanceSummary({ library: req.library, studentId: student._id, from: addDaysKey(today, -29), to: today, joinedAt: attendanceStart(student) }),
    Payment.find({ library: req.libraryId, student: student._id }).sort({ createdAt: -1 }).limit(50).select('-verification.history -refunds').lean(),
    listMembershipEvents({ library: req.libraryId, student: student._id, limit: 50 }),
  ]);
  const life = lifetime[0];
  return sendSuccess(res, {
    student: studentView(student, req.library),
    payments,
    history,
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
    User.exists({ role: 'student', library: library._id, email: b.email, 'enrollment.status': { $ne: 'removed' } }),
    User.exists({ role: 'student', library: library._id, mobile: b.mobile, 'enrollment.status': { $ne: 'removed' } }),
  ]);
  if (emailTaken) throw ApiError.conflict('A student with this email is already registered', { code: 'DUPLICATE' });
  if (mobileTaken) throw ApiError.conflict('A student with this mobile number is already registered', { code: 'DUPLICATE' });

  const identity = {};
  applyStudentId(identity, { idType: b.idType, studentId: b.studentId });

  let plan = null;
  if (b.planId) {
    plan = await MembershipPlan.findOne({ _id: b.planId, library: library._id, status: 'active' });
    if (!plan) throw ApiError.badRequest('Selected membership plan is not available');
  }

  const referrer = b.referralCode && referralSettings(library).enabled ? await findReferrer(library, b.referralCode) : null;

  const tempPassword = b.password ? null : temporaryPassword();
  const student = await User.create({
    role: 'student',
    name: b.name,
    email: b.email,
    mobile: b.mobile,
    password: b.password || tempPassword,
    library: library._id,
    ...identity,
    joinedAt: b.joiningDate ? startOfDay(b.joiningDate, library.timezone) : undefined,
    college: b.college || undefined,
    notes: b.notes || undefined,
    memberNo: await Counter.next(`member:${library._id}`),
    createdBy: req.user._id,
  });

  // Linked before the first payment, so a paid plan below already earns the referrer's reward.
  if (referrer) await linkReferral({ library, student, referrer, source: 'librarian' });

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
      shiftChoice: parseShiftChoice(b),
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
      student: studentView(fresh, library),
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
  if (b.email && b.email !== student.email && (await User.exists({ role: 'student', library: req.libraryId, email: b.email, 'enrollment.status': { $ne: 'removed' }, _id: { $ne: student._id } }))) {
    throw ApiError.conflict('Another student already uses this email', { code: 'DUPLICATE' });
  }
  if (b.mobile && b.mobile !== student.mobile && (await User.exists({ role: 'student', library: req.libraryId, mobile: b.mobile, 'enrollment.status': { $ne: 'removed' }, _id: { $ne: student._id } }))) {
    throw ApiError.conflict('Another student already uses this mobile number', { code: 'DUPLICATE' });
  }
  for (const key of ['name', 'email', 'mobile']) if (b[key]) student[key] = b[key];
  if (b.idType !== undefined || b.studentId !== undefined) applyStudentId(student, b);
  // Saving the form with the same day must not lose the original time of registration.
  const tz = req.library.timezone;
  if (b.joiningDate && b.joiningDate !== dateKey(student.joinedAt || student.createdAt, tz)) student.joinedAt = startOfDay(b.joiningDate, tz);
  for (const key of ['college', 'notes']) if (b[key] !== undefined) student[key] = b[key] || undefined;
  const statusChanged = b.isActive !== undefined && b.isActive !== student.isActive;
  if (statusChanged) student.isActive = b.isActive;
  await student.save();
  if (statusChanged && !student.isActive) await checkOutIfPresent(req, student);
  await audit(req, 'student.update', { entityType: 'User', entityId: student._id, details: { fields: Object.keys(b) } });
  return sendSuccess(res, studentView(student, req.library), 'Student details updated');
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
  return sendSuccess(res, studentView(student, req.library), student.isActive ? 'Account activated' : 'Account deactivated');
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
  await deleteImage({ url: student.avatar, path: student.avatarPath });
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

/** PUT /students/:id/avatar - a librarian sets the photo of a student of their own library. */
export async function uploadStudentAvatar(req, res) {
  if (!req.file) throw ApiError.badRequest('Choose an image to upload');
  const student = await findLibraryStudent(req.libraryId, req.params.id); // 404 for other libraries' students
  const previous = { url: student.avatar, path: student.avatarPath };
  const stored = await storeRequestImage(req, 'studentAvatar');
  student.avatar = stored.url;
  student.avatarPath = stored.path;
  await student.save();
  keepRequestImages(req);
  await deleteImage(previous);
  await audit(req, 'student.photo_updated', { entityType: 'User', entityId: student._id });
  return sendSuccess(res, studentView(student, req.library), 'Photo updated');
}

/** DELETE /students/:id/avatar - a librarian removes the photo of a student of their own library. */
export async function removeStudentAvatar(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  if (student.avatar) {
    const previous = { url: student.avatar, path: student.avatarPath };
    student.avatar = undefined;
    student.avatarPath = undefined;
    await student.save();
    await deleteImage(previous);
    await audit(req, 'student.photo_removed', { entityType: 'User', entityId: student._id });
  }
  return sendSuccess(res, studentView(student, req.library), 'Photo removed');
}

/** Lightweight lookup used by pickers (check-in desk, seat assignment, payments). */
export async function searchStudents(req, res) {
  const term = String(req.query.q || '').trim();
  const filter = buildFilter(req.library, { search: term, status: req.query.includeInactive ? undefined : 'active' });
  const items = await User.find(filter).sort({ name: 1 }).limit(15).select('name memberNo mobile avatar membership isActive').lean();
  const present = await Attendance.find({ status: 'in', student: { $in: items.map((s) => s._id) } }).select('student').lean();
  const presentIds = new Set(present.map((p) => String(p.student)));
  return sendSuccess(
    res,
    items.map((s) => ({ ...studentView(s, req.library), isPresent: presentIds.has(String(s._id)) })),
  );
}

// ---------------- Removal, history and ID cards ----------------

/** Removes the student from this library (memberships end, records stay). Reason is mandatory. */
export async function removeStudent(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  const open = await Attendance.exists({ student: student._id, status: 'in' });
  if (open) await checkOut({ library: req.library, student, actor: req.user });
  const result = await removeStudentFromLibrary({ library: req.library, student, actor: req.user, reason: req.body.reason });
  await audit(req, 'student.remove', { entityType: 'User', entityId: student._id, details: { reason: req.body.reason, cancelledMemberships: result.cancelledMemberships } });
  return sendSuccess(
    res,
    {
      student: studentView(result.student, req.library),
      cancelledMemberships: result.cancelledMemberships,
      purged: result.purged === true,
      deletedMemberships: result.deletedMemberships || 0,
      deletedRequests: result.deletedRequests || 0,
      deletedNotifications: result.deletedNotifications || 0,
    },
    `${student.name} was removed from the library. Their access, QR code and sign-in were revoked; payment history is kept. They can register again as a new student.`,
  );
}

export async function restoreStudent(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  const updated = await restoreStudentToLibrary({ library: req.library, student, actor: req.user, reason: req.body.reason });
  await audit(req, 'student.restore', { entityType: 'User', entityId: student._id, details: { reason: req.body.reason } });
  return sendSuccess(res, studentView(updated, req.library), `${student.name} was restored. Assign or reactivate a membership to give access again.`);
}

export async function studentHistory(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  return sendSuccess(res, await listMembershipEvents({ library: req.libraryId, student: student._id, limit: 200 }));
}

async function cardFor(req) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  const library = await Library.findById(req.libraryId).populate('state', 'name').populate('city', 'name').lean();
  const locationText = [library.city?.name, library.state?.name, library.pincode].filter(Boolean).join(', ');
  return idCardData({ library, student, locationText });
}

export async function getStudentIdCard(req, res) {
  return sendSuccess(res, await cardFor(req));
}

export async function downloadStudentIdCard(req, res) {
  const data = await cardFor(req);
  const png = await renderIdCardPng(data);
  await audit(req, 'student.id_card_download', { entityType: 'User', entityId: req.params.id, details: { format: req.query.format || 'png' } });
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

/** Issues a new verification token: previously downloaded/printed cards stop verifying. */
export async function regenerateStudentIdCard(req, res) {
  const student = await findLibraryStudent(req.libraryId, req.params.id);
  await rotateCardToken(student._id);
  await audit(req, 'student.id_card_regenerated', { entityType: 'User', entityId: student._id });
  return sendSuccess(res, await cardFor(req), 'New ID card QR issued. Previously downloaded cards no longer verify.');
}
