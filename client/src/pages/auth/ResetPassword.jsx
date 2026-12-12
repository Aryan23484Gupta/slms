import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors } from '../../services/api.js';
import { AuthCard } from '../../layouts/AuthLayout.jsx';
import { Alert, Button, PasswordInput } from '../../components/ui/index.js';
import { passwordProblem } from '../../utils/validation.js';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const [form, setForm] = useState({ password: '', confirmPassword: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const [loading, setLoading] = useState(false);

  if (!token) {
    return (
      <AuthCard title="Invalid reset link" subtitle="This link is incomplete. Request a new password reset email.">
        <Button as={Link} to="/" className="w-full">
          Back to home
        </Button>
      </AuthCard>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    const next = {};
    const problem = passwordProblem(form.password);
    if (problem) next.password = problem;
    if (form.password !== form.confirmPassword) next.confirmPassword = 'Passwords do not match';
    setErrors(next);
    if (Object.keys(next).length) return;
    setLoading(true);
    setError('');
    try {
      const { data } = await api.post('/auth/reset-password', { token, ...form });
      setDone(data.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  if (done) {
    const loginPath = done.role === 'student' ? `/student/login?library=${done.library}` : done.role === 'admin' ? '/admin/login' : '/librarian/login';
    return (
      <AuthCard title="Password updated">
        <div className="text-center">
          <CheckCircle2 className="mx-auto size-10 text-success" />
          <p className="mt-3 text-sm text-slate-700">Your password has been changed and you have been logged out of other devices.</p>
          <Button as={Link} to={loginPath} className="mt-5 w-full">
            Go to login
          </Button>
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <PasswordInput label="New password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} error={errors.password} autoComplete="new-password" hint="At least 8 characters with a letter and a number" />
        <PasswordInput label="Confirm new password" value={form.confirmPassword} onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })} error={errors.confirmPassword} autoComplete="new-password" />
        <Button type="submit" className="w-full" loading={loading}>
          Update password
        </Button>
      </form>
    </AuthCard>
  );
}
