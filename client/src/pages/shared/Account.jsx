import { useEffect, useState } from 'react';
import { Camera } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors, tokenStore } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Avatar, Button, Card, Input, PageHeader, PasswordInput, Toggle } from '../../components/ui/index.js';
import { passwordProblem } from '../../utils/validation.js';

export function ProfileForm() {
  const { user, updateUser } = useAuth();
  const toast = useToast();
  const isStudent = user.role === 'student';
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm({ name: user.name, email: user.email, mobile: user.mobile, college: user.college || '', studentId: user.studentId || '', notificationPrefs: { email: user.notificationPrefs?.email !== false, sms: user.notificationPrefs?.sms !== false } });
  }, [user]);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrors({});
    try {
      const body = { name: form.name, email: form.email, mobile: form.mobile, notificationPrefs: form.notificationPrefs, ...(isStudent ? { college: form.college, studentId: form.studentId } : {}) };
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

  const uploadPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const body = new FormData();
    body.append('avatar', file);
    try {
      const { data } = await api.put('/auth/me/avatar', body);
      updateUser(data.data.user);
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Card title="Profile">
      <form onSubmit={save} className="space-y-4">
        <div className="flex items-center gap-4">
          <Avatar src={user.avatar} name={user.name} size="lg" />
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <Camera className="size-4" /> Change photo
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={uploadPhoto} />
          </label>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Full name" value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} error={errors.name} required />
          <Input label="Mobile number" value={form.mobile || ''} onChange={(e) => setForm({ ...form, mobile: e.target.value })} error={errors.mobile} required />
          <Input label="Email" type="email" value={form.email || ''} onChange={(e) => setForm({ ...form, email: e.target.value })} error={errors.email} required className="sm:col-span-2" />
          {isStudent && (
            <>
              <Input label="Student ID" value={form.studentId || ''} onChange={(e) => setForm({ ...form, studentId: e.target.value })} error={errors.studentId} maxLength={50} />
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
      toast.success(`${data.message}. Other devices have been signed out.`);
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

export default function Account() {
  return (
    <>
      <PageHeader title="Account" description="Your profile and password." />
      <div className="grid gap-5 lg:grid-cols-2">
        <ProfileForm />
        <PasswordForm />
      </div>
    </>
  );
}
