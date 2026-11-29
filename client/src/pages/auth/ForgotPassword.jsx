import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { AuthCard } from '../../layouts/AuthLayout.jsx';
import { Alert, Button, Input } from '../../components/ui/index.js';
import { isEmail } from '../../utils/validation.js';

const BACK = { librarian: '/librarian/login', admin: '/admin/login' };

export default function ForgotPassword() {
  const [params] = useSearchParams();
  const role = ['student', 'librarian', 'admin'].includes(params.get('role')) ? params.get('role') : 'librarian';
  const libraryId = params.get('library');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const [loading, setLoading] = useState(false);
  const backTo = role === 'student' ? (libraryId ? `/student/login?library=${libraryId}` : '/libraries') : BACK[role];

  if (role === 'student' && !libraryId) {
    return (
      <AuthCard title="Reset your password" subtitle="Student accounts belong to a library. Select your library first, then use “Forgot password” on its login page.">
        <Button as={Link} to="/libraries" className="w-full">
          Find my library
        </Button>
      </AuthCard>
    );
  }

  const submit = async (e) => {
    e.preventDefault();
    if (!isEmail(email)) return setError('Enter the email address you registered with');
    setError('');
    setLoading(true);
    try {
      const { data } = await api.post('/auth/forgot-password', { role, email, libraryId: libraryId || undefined });
      setSent(data.message);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard
      title="Reset your password"
      subtitle="We'll email you a link to set a new password."
      footer={
        <Link to={backTo} className="font-medium text-primary hover:underline">
          Back to login
        </Link>
      }
    >
      {sent ? (
        <div className="text-center">
          <MailCheck className="mx-auto size-10 text-success" />
          <p className="mt-3 text-sm text-slate-700">{sent}</p>
          <p className="mt-2 text-xs text-slate-500">The link expires in 30 minutes. Check your spam folder if you don&apos;t see it.</p>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4" noValidate>
          {error && <Alert tone="error">{error}</Alert>}
          <Input label="Email address" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus />
          <Button type="submit" className="w-full" loading={loading}>
            Send reset link
          </Button>
        </form>
      )}
    </AuthCard>
  );
}
