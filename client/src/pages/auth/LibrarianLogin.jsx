import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import api, { getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { AuthCard } from '../../layouts/AuthLayout.jsx';
import { Alert, Button, Input, PasswordInput } from '../../components/ui/index.js';

/** Shared email/mobile + password login form for staff roles. */
export function StaffLoginForm({ endpoint, home, identifierLabel = 'Email or mobile number', forgotRole, footer, title, subtitle }) {
  const { signIn } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ identifier: '', password: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const next = {};
    if (!form.identifier.trim()) next.identifier = `Enter your ${identifierLabel.toLowerCase()}`;
    if (!form.password) next.password = 'Enter your password';
    setErrors(next);
    if (Object.keys(next).length) return;
    setLoading(true);
    try {
      const { data } = await api.post(endpoint, form, { skipAuthRedirect: true });
      signIn(data.data);
      toast.success(`Welcome back, ${data.data.user.name.split(' ')[0]}`);
      navigate(location.state?.from?.startsWith(home.split('/').slice(0, 2).join('/')) ? location.state.from : home, { replace: true });
    } catch (err) {
      setErrors(getFieldErrors(err));
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard title={title} subtitle={subtitle} footer={footer}>
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <Input label={identifierLabel} value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} error={errors.identifier} autoComplete="username" autoFocus />
        <PasswordInput value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} error={errors.password} autoComplete="current-password" />
        <div className="flex justify-end">
          <Link to={`/forgot-password?role=${forgotRole}`} className="text-sm text-primary hover:underline">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" className="w-full" loading={loading}>
          Log in
        </Button>
      </form>
    </AuthCard>
  );
}

export default function LibrarianLogin() {
  return (
    <StaffLoginForm
      endpoint="/auth/librarian/login"
      home="/librarian/dashboard"
      forgotRole="librarian"
      title="Librarian login"
      subtitle="Manage your library's students, seats, attendance and payments."
      footer={
        <>
          New to Smart Library?{' '}
          <Link to="/librarian/signup" className="font-medium text-primary hover:underline">
            Register your library
          </Link>
        </>
      }
    />
  );
}
