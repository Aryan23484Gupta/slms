import { Library, MembershipPlan, Seat, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { getPagination, searchRegex, sendPaginated, sendSuccess } from '../utils/http.js';
import { audit } from '../services/audit.js';
import { notify } from '../services/notifications.js';

export async function platformStats(req, res) {
  const [byStatus, students, librarians] = await Promise.all([
    Library.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    User.countDocuments({ role: 'student' }),
    User.countDocuments({ role: 'librarian' }),
  ]);
  const libraries = { pending: 0, approved: 0, rejected: 0, suspended: 0, total: 0 };
  for (const row of byStatus) {
    libraries[row._id] = row.count;
    libraries.total += row.count;
  }
  return sendSuccess(res, { libraries, students, librarians });
}

export async function listLibraries(req, res) {
  const q = req.query;
  const { page, limit, skip } = getPagination(q);
  const filter = {};
  if (['pending', 'approved', 'rejected', 'suspended'].includes(q.status)) filter.status = q.status;
  if (q.search && String(q.search).trim()) {
    const term = String(q.search).trim();
    filter.$or = [{ name: searchRegex(term) }, { libraryId: term.toUpperCase() }, { code: term.toUpperCase() }, { pincode: term }];
  }
  const [items, total] = await Promise.all([
    Library.find(filter)
      .select('libraryId code name address pincode contactNumber email status statusReason isActive createdAt approvedAt seatSummary state city owner adPlan adSource adVisibility')
      .populate('state', 'name')
      .populate('city', 'name')
      .populate('owner', 'name email mobile')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Library.countDocuments(filter),
  ]);
  return sendPaginated(res, items, { page, limit, total });
}

export async function getLibraryForReview(req, res) {
  const library = await Library.findById(req.params.id)
    .populate('state', 'name code')
    .populate('city', 'name')
    .populate('owner', 'name email mobile createdAt lastLoginAt')
    .lean();
  if (!library) throw ApiError.notFound('Library not found');
  const [students, seats, plans] = await Promise.all([
    User.countDocuments({ library: library._id, role: 'student' }),
    Seat.countDocuments({ library: library._id }),
    MembershipPlan.countDocuments({ library: library._id }),
  ]);
  return sendSuccess(res, { ...library, counts: { students, seats, plans } });
}

const STATUS_COPY = {
  approved: (lib) => ({ title: 'Library approved', message: `${lib.name} is approved and now visible to students in library search.` }),
  rejected: (lib, reason) => ({ title: 'Library registration rejected', message: `${lib.name} was not approved. Reason: ${reason}. Update your details in Settings to resubmit.` }),
  suspended: (lib, reason) => ({ title: 'Library suspended', message: `${lib.name} has been suspended. Reason: ${reason}. Please contact platform support.` }),
};

export async function updateLibraryStatus(req, res) {
  const { status } = req.body;
  const reason = req.body.reason?.trim();
  const library = await Library.findById(req.params.id);
  if (!library) throw ApiError.notFound('Library not found');
  if (library.status === status) throw ApiError.badRequest(`Library is already ${status}`);
  if (status === 'rejected' && library.status === 'approved') throw ApiError.badRequest('An approved library can be suspended, not rejected');
  if (status === 'suspended' && library.status !== 'approved') throw ApiError.badRequest('Only approved libraries can be suspended');
  if (status !== 'approved' && !reason) throw ApiError.unprocessable('Please provide a reason', [{ field: 'reason', message: 'Please provide a reason' }]);

  const previous = library.status;
  library.status = status;
  library.statusReason = status === 'approved' ? undefined : reason;
  library.statusUpdatedAt = new Date();
  library.statusUpdatedBy = req.user._id;
  if (status === 'approved' && !library.approvedAt) library.approvedAt = new Date();
  await library.save();

  await audit(req, 'library.status_changed', { library: library._id, entityType: 'Library', entityId: library._id, details: { from: previous, to: status, reason } });
  const copy = STATUS_COPY[status](library, reason);
  await notify({ library, recipients: [library.owner], type: 'library_status', ...copy, link: '/librarian/dashboard' });
  return sendSuccess(res, library, `Library ${status}`);
}

// ---------------------------------------------------------------- Librarians

const LIBRARIAN_FIELDS = 'name email mobile avatar isActive createdAt lastLoginAt library';

/** GET /admin/librarians?search=&status=active|inactive - every registered librarian with their library. */
export async function listLibrarians(req, res) {
  const q = req.query;
  const { page, limit, skip } = getPagination(q);
  const filter = { role: 'librarian' };
  if (q.status === 'active') filter.isActive = true;
  if (q.status === 'inactive') filter.isActive = false;
  if (q.search && String(q.search).trim()) {
    const term = String(q.search).trim();
    const rx = searchRegex(term);
    filter.$or = [{ name: rx }, { email: rx }, { mobile: rx }];
  }
  const [items, total] = await Promise.all([
    User.find(filter)
      .select(LIBRARIAN_FIELDS)
      .populate({ path: 'library', select: 'name libraryId code status owner city state', populate: [{ path: 'city', select: 'name' }, { path: 'state', select: 'name' }] })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    User.countDocuments(filter),
  ]);
  const rows = items.map((u) => ({ ...u, isOwner: Boolean(u.library?.owner && String(u.library.owner) === String(u._id)) }));
  return sendPaginated(res, rows, { page, limit, total });
}

/** GET /admin/librarians/:id - one librarian, their library and its headline numbers. */
export async function getLibrarian(req, res) {
  const user = await User.findOne({ _id: req.params.id, role: 'librarian' })
    .select(LIBRARIAN_FIELDS)
    .populate({
      path: 'library',
      select: 'name libraryId code status statusReason address pincode contactNumber email owner city state createdAt approvedAt adPlan adVisibility seatSummary',
      populate: [{ path: 'city', select: 'name' }, { path: 'state', select: 'name' }],
    })
    .lean();
  if (!user) throw ApiError.notFound('Librarian not found');
  let counts = null;
  if (user.library?._id) {
    const libId = user.library._id;
    const [students, activeStudents, staff] = await Promise.all([
      User.countDocuments({ library: libId, role: 'student', 'enrollment.status': { $ne: 'removed' } }),
      User.countDocuments({ library: libId, role: 'student', 'enrollment.status': { $ne: 'removed' }, 'membership.status': 'active' }),
      User.countDocuments({ library: libId, role: 'librarian' }),
    ]);
    counts = { students, activeStudents, staff };
  }
  return sendSuccess(res, { ...user, isOwner: Boolean(user.library?.owner && String(user.library.owner) === String(user._id)), counts });
}
