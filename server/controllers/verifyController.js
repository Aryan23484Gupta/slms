import { Library, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { sendSuccess } from '../utils/http.js';
import { cardStatus, isCardToken, membershipCode } from '../services/idCard.js';
import { formatDate } from '../utils/dates.js';
import { audit } from '../services/audit.js';
import { shiftTimeText } from '../services/shifts.js';

/**
 * ID-card verification (the target of the QR code on every card). Only a signed-in librarian can use
 * it, and only for students of their own library: a card from another library answers exactly like an
 * unknown card, and students cannot verify any card (route guard). The token is random and stored
 * server-side, so it cannot be guessed or forged, and the response is built from the live database
 * record: a cancelled, expired or removed membership can never show as active.
 */
export async function verifyCard(req, res) {
  const { token } = req.params;
  if (!isCardToken(token)) throw ApiError.notFound('This ID card could not be verified. It may be fake or replaced by a newer card.', { code: 'CARD_NOT_FOUND' });
  const student = await User.findOne({ cardToken: token, role: 'student' }).select('+cardToken name memberNo library membership isActive enrollment').lean();
  if (!student || String(student.library) !== String(req.libraryId)) {
    throw ApiError.notFound('This ID card could not be verified. It is not a card of your library, or it is fake or replaced by a newer card.', { code: 'CARD_NOT_FOUND' });
  }
  const library = await Library.findById(student.library).select('name code logo timezone status isActive').lean();
  if (!library) throw ApiError.notFound('This ID card could not be verified.', { code: 'CARD_NOT_FOUND' });

  const now = new Date();
  const status = library.isActive === false || library.status === 'suspended' ? 'inactive' : cardStatus(student, now);
  const m = student.membership || {};
  await audit(req, 'student.id_card_verified', { entityType: 'User', entityId: student._id, details: { status } });
  return sendSuccess(res, {
    valid: status === 'active',
    status,
    libraryName: library.name,
    libraryLogo: library.logo || null,
    studentName: student.name,
    membershipId: membershipCode(library, student),
    planName: status === 'active' ? m.planName || null : null,
    shifts: status === 'active' ? (m.shifts || []).map((x) => ({ name: x.name, timeText: shiftTimeText(x), seatNumber: x.seatNumber || null })) : [],
    expiryDate: m.endDate || null,
    expiryDateText: m.endDate ? formatDate(m.endDate, library.timezone) : null,
    checkedAt: now,
  });
}
