import { Library, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { audit } from './audit.js';
import { notify } from './notifications.js';
import { removeStudentFromLibrary } from './memberships.js';
import { deleteImage } from './storage.js';

/**
 * Self-service account deletion (required by Google Play for apps with sign-up).
 *
 * - Student, or a librarian who does not own the library: the account is closed at once. Students are
 *   first removed from their library (memberships cancelled, QR / fingerprint / push / referral retired,
 *   records without historical value deleted - see purgeLibraryAccess). Then the personal details on the
 *   account are erased: name, email, mobile, photo, student ID, college and notes. Payments, receipts and
 *   attendance stay as the library's business records, linked to an anonymous "Deleted user".
 * - Library owner: closing the account also closes the library and every student's records, so it is
 *   not done automatically. The request is recorded and sent to the platform admin, who handles it.
 * - Platform admin: cannot delete itself here.
 */
export async function deleteOwnAccount({ req, user }) {
  if (user.role === 'admin') throw ApiError.forbidden('The platform admin account cannot be deleted from the app');

  const library = user.library ? await Library.findById(user.library) : null;
  const isOwner = user.role === 'librarian' && library && String(library.owner) === String(user._id);

  if (isOwner) {
    if (!user.deletionRequestedAt) {
      await User.updateOne({ _id: user._id }, { $set: { deletionRequestedAt: new Date() } });
      const admins = await User.find({ role: 'admin', isActive: true }).select('_id').lean();
      await notify({
        recipients: admins.map((a) => a._id),
        type: 'system',
        title: 'Account deletion request',
        message: `${user.name} (${user.email}, ${user.mobile}), owner of ${library.name}, asked to delete their account and library.`,
        link: '/admin/libraries',
        push: false,
      }).catch(() => {});
      await audit(req, 'auth.account_deletion_requested', { entityType: 'User', entityId: user._id, library: library._id });
    }
    return { status: 'requested' };
  }

  if (user.role === 'student' && library && user.enrollment?.status !== 'removed') {
    await removeStudentFromLibrary({ library, student: user, actor: user, reason: 'The student deleted their account', notifyStudent: false });
  }

  const id = String(user._id);
  const previousPhoto = { url: user.avatar, path: user.avatarPath };
  await User.updateOne(
    { _id: user._id },
    {
      $set: {
        name: 'Deleted user',
        email: `deleted-${id}@deleted.invalid`,
        // 10 digits, unique per account (librarian mobiles are unique), never a real number (starts with 0).
        mobile: `0${String(parseInt(id.slice(-8), 16)).padStart(9, '0').slice(-9)}`,
        isActive: false,
        deletedAt: new Date(),
        'notificationPrefs.email': false,
        'notificationPrefs.sms': false,
        'notificationPrefs.push': false,
      },
      $unset: { avatar: 1, avatarPath: 1, idType: 1, studentId: 1, college: 1, notes: 1, fingerprintId: 1, referralCode: 1, cardToken: 1, pushTokens: 1, studyGoals: 1, resetPasswordToken: 1, resetPasswordExpires: 1 },
      $inc: { tokenVersion: 1, qrVersion: 1 },
    },
  );
  await deleteImage(previousPhoto).catch(() => {});
  await audit(req, 'auth.account_deleted', { entityType: 'User', entityId: user._id, library: library?._id });
  return { status: 'deleted' };
}
