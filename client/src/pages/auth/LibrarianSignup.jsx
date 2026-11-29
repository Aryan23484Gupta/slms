import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api, { getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { AuthCard } from '../../layouts/AuthLayout.jsx';
import LocationSelector from '../../components/LocationSelector.jsx';
import { Alert, Button, ImageInput, Input, PasswordInput, Textarea } from '../../components/ui/index.js';
import { isEmail, isMobile, normalizeMobile, passwordProblem, required, runChecks } from '../../utils/validation.js';

const INITIAL = {
  name: '',
  email: '',
  mobile: '',
  password: '',
  confirmPassword: '',
  libraryName: '',
  libraryDescription: '',
  libraryAddress: '',
  stateId: '',
  cityId: '',
  pincode: '',
  libraryContact: '',
};

const CHECKS = {
  name: required('Full name'),
  email: (v) => (isEmail(v) ? '' : 'Enter a valid email address'),
  mobile: (v) => (isMobile(v) ? '' : 'Enter a valid 10-digit mobile number'),
  password: passwordProblem,
  confirmPassword: (v, all) => (v === all.password ? '' : 'Passwords do not match'),
  libraryName: required('Library name'),
  libraryAddress: required('Library address'),
  stateId: required('State'),
  cityId: required('City/District'),
  pincode: (v) => (/^[1-9]\d{5}$/.test(v) ? '' : 'Enter a valid 6-digit PIN code'),
  libraryContact: (v) => (/^\d{10,12}$/.test(String(v).replace(/\D/g, '')) ? '' : 'Enter a valid contact number'),
};

export default function LibrarianSignup() {
  const { signIn } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState(INITIAL);
  const [logo, setLogo] = useState(null);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const found = runChecks(CHECKS, form);
    setErrors(found);
    if (Object.keys(found).length) {
      setError('Please fix the highlighted fields.');
      return;
    }
    const body = new FormData();
    Object.entries({ ...form, mobile: normalizeMobile(form.mobile) }).forEach(([k, v]) => body.append(k, v));
    if (logo) body.append('logo', logo);
    setLoading(true);
    try {
      const { data } = await api.post('/auth/librarian/signup', body, { skipAuthRedirect: true });
      signIn(data.data);
      toast.success(data.message);
      navigate('/librarian/dashboard', { replace: true });
    } catch (err) {
      setErrors(getFieldErrors(err));
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthCard
      wide
      title="Register your library"
      subtitle="Create your librarian account and library profile. Your library becomes visible to students after approval."
      footer={
        <>
          Already registered?{' '}
          <Link to="/librarian/login" className="font-medium text-primary hover:underline">
            Log in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-8" noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <fieldset className="space-y-4">
          <legend className="mb-1 text-sm font-semibold text-slate-900">Your details</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Full name" value={form.name} onChange={set('name')} error={errors.name} required autoComplete="name" />
            <Input label="Email address" type="email" value={form.email} onChange={set('email')} error={errors.email} required autoComplete="email" />
            <Input label="Mobile number" inputMode="numeric" value={form.mobile} onChange={set('mobile')} error={errors.mobile} required autoComplete="tel" placeholder="10-digit mobile" />
            <div className="hidden sm:block" />
            <PasswordInput value={form.password} onChange={set('password')} error={errors.password} required autoComplete="new-password" hint="At least 8 characters with a letter and a number" />
            <PasswordInput label="Confirm password" value={form.confirmPassword} onChange={set('confirmPassword')} error={errors.confirmPassword} required autoComplete="new-password" />
          </div>
        </fieldset>

        <fieldset className="space-y-4">
          <legend className="mb-1 text-sm font-semibold text-slate-900">Library details</legend>
          <Input label="Library name" value={form.libraryName} onChange={set('libraryName')} error={errors.libraryName} required maxLength={120} />
          <Textarea label="Library description" value={form.libraryDescription} onChange={set('libraryDescription')} error={errors.libraryDescription} maxLength={2000} placeholder="Facilities, environment, who it's for..." />
          <Input label="Library address" value={form.libraryAddress} onChange={set('libraryAddress')} error={errors.libraryAddress} required maxLength={300} placeholder="Building, street, area" />
          <LocationSelector stateId={form.stateId} cityId={form.cityId} onChange={(v) => setForm((f) => ({ ...f, ...v }))} errors={errors} required />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="PIN code" inputMode="numeric" maxLength={6} value={form.pincode} onChange={(e) => setForm((f) => ({ ...f, pincode: e.target.value.replace(/\D/g, '') }))} error={errors.pincode} required />
            <Input label="Library contact number" inputMode="tel" value={form.libraryContact} onChange={set('libraryContact')} error={errors.libraryContact} required />
          </div>
          <ImageInput label="Library logo (optional)" value={logo} onChange={setLogo} />
        </fieldset>

        <Button type="submit" className="w-full sm:w-auto" loading={loading}>
          Register library
        </Button>
      </form>
    </AuthCard>
  );
}
