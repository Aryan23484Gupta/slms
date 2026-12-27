import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Camera, Trash2 } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors, tokenStore } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Avatar, Button, Card, Input, PageHeader, PasswordInput, Toggle } from '../../components/ui/index.js';
import { passwordProblem } from '../../utils/validation.js';
import IdFields from '../../components/IdFields.jsx';
import ImageUploadDialog from '../../components/ImageUploadDialog.jsx';

export function ProfileForm() {
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const isStudent = user.role === 'student';
  const isLibrarian = user.role === 'librarian';
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);

  useEffect(() => {
    setForm({ name: user.name, email: user.email, mobile: user.mobile, college: user.college || '', idType: user.idType || '', studentId: user.studentId || '', notificationPrefs: { email: user.notificationPrefs?.email !== false, sms: user.notificationPrefs?.sms !== false } });
  }, [user]);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const body = { name: form.name, email: form.email, mobile: form.mobile, notificationPrefs: form.notificationPrefs, ...(isStudent ? { college: form.college, idType: form.idType, studentId: form.studentId } : {}) };
      const { data } = await api.put('/auth/me', body);
      updateUser(data.data.user);
      toast.success(data.message);
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };


  return (
    <Card title="Profile">
      <form onSubmit={save} className="space-y-4">
        {/* Librarians represent their library: only the library logo is uploaded (Settings > Profile). */}
        {!isLibrarian && (
          <>
            <div className="flex items-center gap-4">
              <Avatar src={user.avatar} name={user.name} size="lg" />
              <Button variant="secondary" size="sm" icon={Camera} onClick={() => setPhotoOpen(true)}>
                {user.avatar ? 'Change photo' : 'Add photo'}
              </Button>
            </div>
            <ImageUploadDialog
              open={photoOpen}
              onClose={() => setPhotoOpen(false)}
              title="Profile photo"
              uploadUrl="/auth/me/avatar"
              removeUrl="/auth/me/avatar"
              field="avatar"
              currentUrl={user.avatar}
              name={user.name}
              onDone={(data) => data?.user && updateUser({ ...data.user, avatar: data.user.avatar || null })}
            />
          </>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Full name" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errors.name} required />
          <Input label="Mobile number" value={form.mobile || ''} onChange={(e) => setForm({ ...form, mobile: e.target.value })} error={errors.mobile} required />
          <Input label="Email" type="email" value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} error={errors.email} required className="sm:col-span-2" />
          {isStudent && (
            <>
              <IdFields idType={form.idType} studentId={form.studentId} onChange={(id) => setForm({ ...form, ...id })} errors={errors} />
              <Input label="College / University" value={form.college || ''} onChange={(e) => setForm({ ...form, college: e.target.value })} error={errors.college} maxLength={150} />
            </>
          )}
        </div>
        {user.role !== 'admin' && (
          <div className="space-y-3 rounded-lg border border-slate-200 p-4">
            <p className="text-sm font-medium text-slate-800">Notifications</p>
            <Toggle label="Email notifications" description="Membership, payment and library notices by email (when the library has email enabled)." checked={form.notificationPrefs?.email} onChange={(v) => setForm({ ...form, notificationPrefs: { ...form.notificationPrefs, email: v } })} />
            <Toggle label="SMS notifications" description="Expiry and payment reminders by SMS (when available)." checked={form.notificationPrefs?.sms} onChange={(v) => setForm({ ...form, notificationPrefs: { ...form.notificationPrefs, sms: v } })} />
          </div>
        )}
        <Button type="submit" loading={saving}>
          Save profile
        </Button>
      </form>
    </Card>
  );
}

export function PasswordForm() {
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    if (!form.currentPassword) next.currentPassword = 'Enter your current password';
    const problem = passwordProblem(form.newPassword);
    if (problem) next.newPassword = problem;
    if (form.newPassword !== form.confirmPassword) next.confirmPassword = 'Passwords do not match';
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      const { data } = await api.put('/auth/change-password', form);
      tokenStore.set(data.data.token); // keep this session; other devices are signed out
      toast.success(`${data.message}. Other devices have been logged out.`);
      setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card title="Change password">
      <form onSubmit={submit} className="space-y-4">
        <PasswordInput label="Current password" value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} error={errors.currentPassword} autoComplete="current-password" />
        <PasswordInput label="New password" value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} error={errors.newPassword} autoComplete="new-password" hint="At least 8 characters with a letter and a number" />
        <PasswordInput label="Confirm new password" value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} error={errors.confirmPassword} autoComplete="new-password" />
        <Button type="submit" loading={saving}>
          Update password
        </Button>
      </form>
    </Card>
  );
}

/** Delete my account (Google Play requirement). Students and staff are closed at once; a library owner's request goes to the admin. */
export function DeleteAccountCard() {
  const { user, signOut } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [requested, setRequested] = useState(Boolean(user?.deletionRequestedAt));
  if (!user || user.role === 'admin') return null;
  const isLibrarian = user.role === 'librarian';

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { data } = await api.post('/auth/me/delete', { password, confirm: confirm.trim().toUpperCase() });
      if (data.data?.status === 'requested') {
        setRequested(true);
        setOpen(false);
        toast.success(data.message);
      } else {
        toast.success(data.message);
        await signOut();
        navigate('/', { replace: true });
      }
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setPassword('');
    }
  };

  return (
    <Card title="Delete account">
      <div className="space-y-3 text-sm text-slate-600">
        <p>
          {isLibrarian
            ? 'If you own the library, deleting your account also closes the library. We will process the request within 30 days.'
            : 'Your name, email, mobile number, photo and profile details are erased, your memberships end and you are signed out everywhere. Payment receipts and attendance stay with the library as business records, without your name.'}{' '}
          <Link to="/delete-account" className="text-primary hover:underline">Learn more</Link>
        </p>
        {requested ? (
          <p className="rounded-lg bg-amber-50 p-3 text-amber-800">Your deletion request has been sent. We will contact you before the library is closed.</p>
        ) : !open ? (
          <Button variant="danger-outline" icon={Trash2} onClick={() => setOpen(true)}>
            Delete my account
          </Button>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            <PasswordInput label="Your password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
            <Input label='Type DELETE to confirm' value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" required />
            <div className="flex gap-2">
              <Button type="submit" variant="danger" loading={busy} disabled={!password || confirm.trim().toUpperCase() !== 'DELETE'}>
                Delete permanently
              </Button>
              <Button variant="secondary" onClick={() => setOpen(false)} disabled={busy}>
                Cancel
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}

export default function Account() {
  return (
    <>
      <PageHeader title="Account" description="Your profile and password." />
      <div className="grid gap-5 lg:grid-cols-2">
        <ProfileForm />
        <PasswordForm />
        <DeleteAccountCard />
      </div>
    </>
  );
}
