import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import api, { assetUrl, getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { AuthCard } from '../../layouts/AuthLayout.jsx';
import { Alert, Button, Input, PasswordInput, Skeleton } from '../../components/ui/index.js';
import { initials } from '../../utils/format.js';

/** The library chosen in the discovery step, shown above student auth forms. */
export function SelectedLibrary({ libraryId, children }) {
  const { data: library, loading, error } = useFetch(libraryId ? `/libraries/${libraryId}` : null);
  if (!libraryId || error) {
    return (
      <AuthCard title="Select your library first" subtitle="Students log in to a specific library. Choose your state, city and library to continue.">
        {error && <Alert tone="error">{error}</Alert>}
        <Button as={Link} to="/libraries" className="mt-4 w-full">
          Find my library
        </Button>
      </AuthCard>
    );
  }
  return children(
    loading || !library ? (
      <Skeleton className="h-16 w-full" />
    ) : (
      <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
        {library.logo ? (
          <img src={assetUrl(library.logo)} alt="" className="size-11 rounded-lg object-cover" />
        ) : (
          <span className="flex size-11 items-center justify-center rounded-lg bg-primary-soft text-sm font-semibold text-primary">{initials(library.name)}</span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">{library.name}</p>
          <p className="flex items-center gap-1 truncate text-xs text-slate-500">
            <MapPin className="size-3" /> {[library.city?.name, library.state?.name].filter(Boolean).join(', ')}
          </p>
        </div>
        <Link to="/libraries" className="shrink-0 text-xs font-medium text-primary hover:underline">
          Change
        </Link>
      </div>
    ),
    library,
  );
}

export default function StudentLogin() {
  const [params] = useSearchParams();
  const libraryId = params.get('library');
  const { signIn } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ identifier: '', password: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const next = {};
    if (!form.identifier.trim()) next.identifier = 'Enter your registered email or mobile number';
    if (!form.password) next.password = 'Enter your password';
    setErrors(next);
    if (Object.keys(next).length) return;
    setLoading(true);
    try {
      const { data } = await api.post('/auth/student/login', { libraryId, ...form }, { skipAuthRedirect: true });
      signIn(data.data);
      toast.success(`Welcome back, ${data.data.user.name.split(' ')[0]}`);
      navigate('/student/dashboard', { replace: true });
    } catch (err) {
      setErrors(getFieldErrors(err));
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <SelectedLibrary libraryId={libraryId}>
      {(summary, library) => (
        <AuthCard
          title="Student login"
          subtitle="Log in to your library account."
          footer={
            library?.settings?.allowStudentSignup !== false && (
              <>
                New here?{' '}
                <Link to={`/student/signup?library=${libraryId}`} className="font-medium text-primary hover:underline">
                  Join this library
                </Link>
              </>
            )
          }
        >
          {summary}
          <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
            {error && <Alert tone="error">{error}</Alert>}
            <Input label="Registered email or mobile number" value={form.identifier} onChange={(e) => setForm({ ...form, identifier: e.target.value })} error={errors.identifier} autoComplete="username" autoFocus />
            <PasswordInput value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} error={errors.password} autoComplete="current-password" />
            <div className="flex justify-end">
              <Link to={`/forgot-password?role=student&library=${libraryId}`} className="text-sm text-primary hover:underline">
                Forgot password?
              </Link>
            </div>
            <Button type="submit" className="w-full" loading={loading}>
              Log in
            </Button>
          </form>
        </AuthCard>
      )}
    </SelectedLibrary>
  );
}
