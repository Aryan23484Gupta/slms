import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import api, { getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { AuthCard } from '../../layouts/AuthLayout.jsx';
import { Alert, Button, ImageInput, Input, PasswordInput } from '../../components/ui/index.js';
import IdFields from '../../components/IdFields.jsx';
import { idNumberProblem, isEmail, isMobile, normalizeMobile, passwordProblem, required, runChecks } from '../../utils/validation.js';
import { SelectedLibrary } from './StudentLogin.jsx';

const CHECKS = {
  name: required('Full name'),
  email: (v) => (isEmail(v) ? '' : 'Enter a valid email address'),
  mobile: (v) => (isMobile(v) ? '' : 'Enter a valid 10-digit mobile number'),
  studentId: (v, all) => idNumberProblem(all.idType, v),
  password: passwordProblem,
  confirmPassword: (v, all) => (v === all.password ? '' : 'Passwords do not match'),
};

export default function StudentSignup() {
  const [params] = useSearchParams();
  const libraryId = params.get('library');
  const { signIn } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', mobile: '', idType: '', studentId: '', college: '', referralCode: (params.get('ref') || '').toUpperCase(), password: '', confirmPassword: '' });
  const [photo, setPhoto] = useState(null);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const found = runChecks(CHECKS, form);
    setErrors(found);
    if (Object.keys(found).length) return;
    const body = new FormData();
    body.append('libraryId', libraryId);
    Object.entries({ ...form, mobile: normalizeMobile(form.mobile) }).forEach(([k, v]) => v && body.append(k, v));
    if (photo) body.append('photo', photo);
    setLoading(true);
    try {
      const { data } = await api.post('/auth/student/signup', body, { skipAuthRedirect: true });
      signIn(data.data);
      toast.success('Welcome! Your account is ready. Choose a membership plan to get started.');
      navigate('/student/membership', { replace: true });
    } catch (err) {
      setErrors(getFieldErrors(err));
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <SelectedLibrary libraryId={libraryId}>
      {(summary, library) =>
        library?.settings?.allowStudentSignup === false ? (
          <AuthCard title="Online registration is closed" subtitle="This library registers students at the front desk. Please contact the librarian.">
            {summary}
            <Button as={Link} to={`/student/login?library=${libraryId}`} className="mt-5 w-full">
              I already have an account
            </Button>
          </AuthCard>
        ) : (
          <AuthCard
            wide
            title="Join this library"
            subtitle="Create your student account. You can choose a membership plan right after."
            footer={
              <>
                Already registered?{' '}
                <Link to={`/student/login?library=${libraryId}`} className="font-medium text-primary hover:underline">
                  Login
                </Link>
              </>
            }
          >
            {summary}
            <form onSubmit={submit} className="mt-5 space-y-4" noValidate>
              {error && <Alert tone="error">{error}</Alert>}
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Full name" value={form.name} onChange={set('name')} error={errors.name} required autoComplete="name" />
                <Input label="Email address" type="email" value={form.email} onChange={set('email')} error={errors.email} required autoComplete="email" />
                <Input label="Mobile number" inputMode="numeric" value={form.mobile} onChange={set('mobile')} error={errors.mobile} required autoComplete="tel" />
                <IdFields idType={form.idType} studentId={form.studentId} onChange={(id) => setForm((f) => ({ ...f, ...id }))} errors={errors} />
                <Input label="College / University (optional)" value={form.college} onChange={set('college')} error={errors.college} maxLength={150} className="sm:col-span-2" />
                {library?.referral?.enabled && (
                  <Input
                    label="Friend's referral code (optional)"
                    value={form.referralCode}
                    onChange={(e) => setForm((f) => ({ ...f, referralCode: e.target.value.toUpperCase() }))}
                    error={errors.referralCode}
                    maxLength={20}
                    autoCapitalize="characters"
                    hint="Joined because of a friend? Enter their code so they get a reward."
                    className="sm:col-span-2"
                  />
                )}
                <PasswordInput value={form.password} onChange={set('password')} error={errors.password} required autoComplete="new-password" hint="At least 8 characters with a letter and a number" />
                <PasswordInput label="Confirm password" value={form.confirmPassword} onChange={set('confirmPassword')} error={errors.confirmPassword} required autoComplete="new-password" />
              </div>
              <ImageInput label="Profile photo (optional)" value={photo} onChange={setPhoto} />
              <Button type="submit" className="w-full sm:w-auto" loading={loading}>
                Create account
              </Button>
            </form>
          </AuthCard>
        )
      }
    </SelectedLibrary>
  );
}
