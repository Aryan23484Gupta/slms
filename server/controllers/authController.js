import bcrypt from 'bcrypt';
import { Counter, Library, RevokedToken, User } from '../models/index.js';
import { ApiError } from '../utils/ApiError.js';
import { normalizePhone, sendSuccess } from '../utils/http.js';
import { hashToken, randomToken, signAuthToken } from '../utils/security.js';
import { config } from '../config/env.js';
import { audit } from '../services/audit.js';
import { isEmailEnabled, renderEmail, sendEmail } from '../services/email.js';
import { notify, notifyLibrarians } from '../services/notifications.js';
import { registerLibraryWithOwner, toPublicLibrary } from '../services/libraries.js';
import { isPushEnabled, removePushToken, savePushToken } from '../services/push.js';
import { findReferrer, linkReferral, referralSettings } from '../services/referrals.js';
import { avatarKindFor, deleteImage, keepRequestImages, storeRequestImage } from '../services/storage.js';
import { deleteOwnAccount } from '../services/accountDeletion.js';
import { applyStudentId } from '../utils/studentIds.js';

// Compared against when an account doesn't exist so response timing doesn't reveal valid emails.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password-1', 4);

const identifierQuery = (identifier) => {
  const value = String(identifier).trim();
  return value.includes('@') ? { email: value.toLowerCase() } : { mobile: normalizePhone(value) };
};

async function verifyPassword(user, password) {
  if (!user) {
    await bcrypt.compare(String(password), DUMMY_HASH);
    return false;
  }
  return user.comparePassword(password);
}

async function loadLibraryFor(user) {
  if (!user.library) return null;
  const library = await Library.findById(user.library).populate('state', 'name code').populate('city', 'name').populate('country', 'name code').lean();
  if (!library) return null;
  return user.role === 'student' ? toPublicLibrary(library) : library;
}

async function issueSession(res, user, message, status = 200) {
  const library = await loadLibraryFor(user);
  return sendSuccess(res, { token: signAuthToken(user), user, library }, message, status);
}

export async function librarianSignup(req, res) {
  const logo = await storeRequestImage(req, 'libraryLogo');
  const { user, library } = await registerLibraryWithOwner(req.body, { logoUrl: logo?.url, logoPath: logo?.path });
  keepRequestImages(req);
  await audit(req, 'librarian.signup', { actor: user, library: library._id, entityType: 'Library', entityId: library._id });
  await notify({
    library,
    recipients: [user._id],
    type: 'registration',
    title: 'Welcome to Smart Library',
    message: `Your library "${library.name}" (Library ID ${library.libraryId}) has been registered and is pending approval. You can set up seats and membership plans while you wait.`,
    link: '/librarian/dashboard',
  });
  const admins = await User.find({ role: 'admin', isActive: true }).select('_id').lean();
  await notify({
    recipients: admins,
    type: 'library_status',
    title: 'New library awaiting approval',
    message: `${library.name} (${library.libraryId}) was registered by ${user.name}.`,
    link: '/admin/libraries',
    email: false,
  });
  return issueSession(res, user, 'Registration successful. Your library is pending approval.', 201);
}

async function staffLogin(req, res, role) {
  const { identifier, password } = req.body;
  const query = role === 'admin' ? { email: String(identifier).trim().toLowerCase() } : identifierQuery(identifier);
  const user = await User.findOne({ role, ...query }).select('+password');
  if (!(await verifyPassword(user, password))) {
    await audit(req, 'auth.login_failed', { details: { role, identifier: String(identifier).slice(0, 80) }, actor: user || undefined });
    throw ApiError.unauthorized('Invalid email/mobile number or password', { code: 'INVALID_CREDENTIALS' });
  }
  if (!user.isActive) throw ApiError.forbidden('Your account has been deactivated.');
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  await audit(req, 'auth.login', { actor: user });
  return issueSession(res, user, 'Logged in successfully');
}

export const librarianLogin = (req, res) => staffLogin(req, res, 'librarian');
export const adminLogin = (req, res) => staffLogin(req, res, 'admin');

export async function studentSignup(req, res) {
  const b = req.body;
  const library = await Library.findOne({ _id: b.libraryId, status: 'approved', isActive: true });
  if (!library) throw ApiError.notFound('This library is not available for registration');
  if (library.settings?.allowStudentSignup === false) {
    throw ApiError.forbidden('This library does not accept online registrations. Please contact the librarian.');
  }
  const [emailTaken, mobileTaken] = await Promise.all([
    User.exists({ role: 'student', library: library._id, email: b.email, 'enrollment.status': { $ne: 'removed' } }),
    User.exists({ role: 'student', library: library._id, mobile: b.mobile, 'enrollment.status': { $ne: 'removed' } }),
  ]);
  if (emailTaken) throw ApiError.conflict('This email is already registered with this library. Please log in instead.', { code: 'DUPLICATE' });
  if (mobileTaken) throw ApiError.conflict('This mobile number is already registered with this library. Please log in instead.', { code: 'DUPLICATE' });

  // A friend's referral code is checked before the account is created, so a typo can be fixed.
  const referrer = b.referralCode && referralSettings(library).enabled ? await findReferrer(library, b.referralCode) : null;

  const identity = {};
  applyStudentId(identity, { idType: b.idType, studentId: b.studentId });

  const memberNo = await Counter.next(`member:${library._id}`);
  const photo = await storeRequestImage(req, 'studentAvatar');
  const user = await User.create({
    role: 'student',
    name: b.name,
    email: b.email,
    mobile: b.mobile,
    password: b.password,
    library: library._id,
    ...identity,
    college: b.college || undefined,
    memberNo,
    avatar: photo?.url,
    avatarPath: photo?.path,
  });
  keepRequestImages(req);
  if (referrer) {
    await linkReferral({ library, student: user, referrer }).catch((err) => console.error('[referrals] signup link failed', err.message));
  }
  await audit(req, 'student.signup', { actor: user, library: library._id, entityType: 'User', entityId: user._id });
  await notify({
    library,
    recipients: [user._id],
    type: 'registration',
    title: `Welcome to ${library.name}`,
    message: `Your registration is complete. Your member number is ${memberNo}. Choose a membership plan to start using the library.`,
    link: '/student/membership',
  });
  await notifyLibrarians(library._id, {
    type: 'registration',
    title: 'New student registration',
    message: `${user.name} (member no. ${memberNo}) registered online.`,
    link: `/librarian/students/${user._id}`,
    email: false,
  });
  return issueSession(res, user, 'Registration successful', 201);
}

export async function studentLogin(req, res) {
  const { libraryId, identifier, password } = req.body;
  const library = await Library.findById(libraryId);
  if (!library) throw ApiError.notFound('Library not found');
  // An enrolled account first; a removed one only to tell its owner why they can't sign in.
  const user =
    (await User.findOne({ role: 'student', library: library._id, 'enrollment.status': { $ne: 'removed' }, ...identifierQuery(identifier) }).select('+password')) ||
    (await User.findOne({ role: 'student', library: library._id, 'enrollment.status': 'removed', ...identifierQuery(identifier) }).sort({ 'enrollment.removedAt': -1 }).select('+password'));
  if (!(await verifyPassword(user, password))) {
    await audit(req, 'auth.login_failed', { library: library._id, details: { role: 'student' }, actor: user || undefined });
    throw ApiError.unauthorized('Invalid email/mobile number or password', { code: 'INVALID_CREDENTIALS' });
  }
  if (library.status !== 'approved' || !library.isActive) throw ApiError.forbidden('This library is not accepting logins right now.');
  if (user.enrollment?.status === 'removed') {
    throw ApiError.forbidden(`You were removed from ${library.name}. To rejoin, register again as a new student.`, { code: 'STUDENT_REMOVED' });
  }
  if (!user.isActive) throw ApiError.forbidden('Your account has been deactivated. Please contact the librarian.');
  await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date() } });
  await audit(req, 'auth.login', { actor: user });
  return issueSession(res, user, 'Logged in successfully');
}

export async function logout(req, res) {
  // End this sign-in token now (it would otherwise stay valid until it expires).
  const { jti, exp } = req.tokenPayload || {};
  if (jti && exp) {
    await RevokedToken.updateOne(
      { _id: String(jti) },
      { $setOnInsert: { user: req.user._id, expiresAt: new Date(exp * 1000) } },
      { upsert: true },
    );
  }
  if (req.body?.allDevices) await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 }, $unset: { pushTokens: 1 } });
  else if (typeof req.body?.pushToken === 'string') await removePushToken(req.user._id, req.body.pushToken);
  await audit(req, 'auth.logout', { details: { allDevices: Boolean(req.body?.allDevices) } });
  return sendSuccess(res, null, 'Logged out');
}

export async function forgotPassword(req, res) {
  const { role, email, libraryId } = req.body;
  const query = { role, email };
  if (role === 'student') {
    query.library = libraryId;
    query['enrollment.status'] = { $ne: 'removed' };
  }
  const user = await User.findOne(query);
  if (user?.isActive) {
    const token = randomToken(32);
    await User.updateOne(
      { _id: user._id },
      { $set: { resetPasswordToken: hashToken(token), resetPasswordExpires: new Date(Date.now() + 30 * 60 * 1000) } },
    );
    const url = `${config.clientUrl}/reset-password?token=${token}`;
    // Not awaited: waiting for the mail server only when an account exists would let response times
    // reveal which email addresses have accounts. sendEmail never throws (failures are logged).
    sendEmail({
      to: user.email,
      subject: 'Reset your Smart Library password',
      text: `Hi ${user.name},\n\nUse this link to set a new password (valid for 30 minutes):\n${url}\n\nIf you did not request this, you can ignore this email.`,
      html: renderEmail({
        heading: 'Reset your password',
        body: `Hi ${user.name},\n\nClick the button below to set a new password. The link is valid for 30 minutes.\n\nIf you did not request this, you can ignore this email.`,
        actionUrl: url,
        actionLabel: 'Reset password',
      }),
    });
    if (!isEmailEnabled() && !config.isProd && !config.isTest) console.log(`[dev] Password reset link for ${user.email}: ${url}`);
    await audit(req, 'auth.password_reset_requested', { actor: user });
  }
  return sendSuccess(res, null, 'If an account exists for this email, a password reset link has been sent.');
}

export async function resetPassword(req, res) {
  const user = await User.findOne({ resetPasswordToken: hashToken(req.body.token), resetPasswordExpires: { $gt: new Date() } }).select(
    '+resetPasswordToken +resetPasswordExpires',
  );
  if (!user) throw ApiError.badRequest('This reset link is invalid or has expired. Please request a new one.', { code: 'INVALID_TOKEN' });
  user.password = req.body.password;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  user.tokenVersion = (user.tokenVersion || 0) + 1; // sign out everywhere
  await user.save();
  await audit(req, 'auth.password_reset', { actor: user });
  return sendSuccess(res, { role: user.role, library: user.library }, 'Your password has been updated. You can now log in.');
}

export async function me(req, res) {
  return sendSuccess(res, { user: req.user, library: await loadLibraryFor(req.user) });
}

export async function updateMe(req, res) {
  const user = req.user;
  const b = req.body;
  const scope = user.role === 'student' ? { role: 'student', library: user.library, 'enrollment.status': { $ne: 'removed' } } : { role: user.role };
  if (b.email && b.email !== user.email && (await User.exists({ ...scope, email: b.email, _id: { $ne: user._id } }))) {
    throw ApiError.conflict('This email address is already in use', { code: 'DUPLICATE' });
  }
  if (b.mobile && b.mobile !== user.mobile && (await User.exists({ ...scope, mobile: b.mobile, _id: { $ne: user._id } }))) {
    throw ApiError.conflict('This mobile number is already in use', { code: 'DUPLICATE' });
  }
  for (const key of ['name', 'email', 'mobile']) if (b[key]) user[key] = b[key];
  if (user.role === 'student') {
    if (b.college !== undefined) user.college = b.college || undefined;
    if (b.idType !== undefined || b.studentId !== undefined) applyStudentId(user, b);
  }
  if (b.notificationPrefs) {
    for (const channel of ['email', 'sms', 'push']) {
      if (b.notificationPrefs[channel] !== undefined) user.notificationPrefs[channel] = b.notificationPrefs[channel];
    }
  }
  await user.save();
  await audit(req, 'profile.update', { entityType: 'User', entityId: user._id });
  return sendSuccess(res, { user }, 'Profile updated');
}

/** PUT /auth/me/avatar - the signed-in user (student, librarian or admin) replaces their own photo. */
export async function updateMyAvatar(req, res) {
  if (!req.file) throw ApiError.badRequest('Choose an image to upload');
  const user = req.user;
  const previous = { url: user.avatar, path: user.avatarPath };
  const stored = await storeRequestImage(req, avatarKindFor(user.role));
  user.avatar = stored.url;
  user.avatarPath = stored.path;
  await user.save(); // if this fails the new image is deleted and the old one stays
  keepRequestImages(req);
  await deleteImage(previous);
  await audit(req, 'profile.photo_updated', { entityType: 'User', entityId: user._id });
  return sendSuccess(res, { user }, 'Profile photo updated');
}

/** DELETE /auth/me/avatar - removes the signed-in user's own photo (apps fall back to initials). */
export async function removeMyAvatar(req, res) {
  const user = req.user;
  if (!user.avatar) return sendSuccess(res, { user }, 'No profile photo to remove');
  const previous = { url: user.avatar, path: user.avatarPath };
  user.avatar = undefined;
  user.avatarPath = undefined;
  await user.save();
  await deleteImage(previous);
  await audit(req, 'profile.photo_removed', { entityType: 'User', entityId: user._id });
  return sendSuccess(res, { user }, 'Profile photo removed');
}

export async function changePassword(req, res) {
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.comparePassword(req.body.currentPassword))) throw ApiError.badRequest('Your current password is incorrect');
  user.password = req.body.newPassword;
  user.tokenVersion = (user.tokenVersion || 0) + 1; // other sessions are signed out
  await user.save();
  await audit(req, 'auth.password_changed');
  return sendSuccess(res, { token: signAuthToken(user) }, 'Password changed');
}

/** POST /auth/me/delete - the signed-in user deletes their own account (password + "DELETE" required). */
export async function deleteMyAccount(req, res) {
  const user = await User.findById(req.user._id).select('+password');
  if (!(await user.comparePassword(req.body.password))) throw ApiError.badRequest('Your password is incorrect');
  const result = await deleteOwnAccount({ req, user });
  const message = result.status === 'requested'
    ? 'Your deletion request was sent. Your library will be closed and your account deleted within 30 days.'
    : 'Your account was deleted';
  return sendSuccess(res, result, message);
}

/** Mobile app: link this device's Expo push token to the signed-in account. */
export async function registerPushToken(req, res) {
  await savePushToken(req.user._id, req.body.token, req.body.platform);
  return sendSuccess(res, { pushEnabled: isPushEnabled() }, 'Device registered for notifications');
}

export async function unregisterPushToken(req, res) {
  await removePushToken(req.user._id, req.body.token);
  return sendSuccess(res, null, 'Device removed');
}
