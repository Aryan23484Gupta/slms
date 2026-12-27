import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Copy, Search, UserPlus, Users } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useDebounce, useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  DataTable,
  EmptyState,
  ErrorState,
  ExportButtons,
  Input,
  Modal,
  PageHeader,
  Pagination,
  PasswordInput,
  Select,
  StatusBadge,
  Textarea,
} from '../../components/ui/index.js';
import { durationLabel, formatCurrency, formatDate, todayKey } from '../../utils/format.js';
import { PAYMENT_METHODS } from '../../utils/constants.js';
import IdFields from '../../components/IdFields.jsx';
import { idNumberProblem, isEmail, isMobile, normalizeMobile, passwordProblem, required, runChecks } from '../../utils/validation.js';

const MEMBERSHIP_FILTERS = [
  { value: '', label: 'All memberships' },
  { value: 'active', label: 'Active' },
  { value: 'expiring', label: 'Expiring in 7 days' },
  { value: 'expired', label: 'Expired' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'pending', label: 'Pending request' },
  { value: 'upcoming', label: 'Starts later' },
  { value: 'inactive', label: 'Inactive (no current plan)' },
  { value: 'none', label: 'No membership' },
];

const ENROLLMENT_FILTERS = [
  { value: '', label: 'Current students' },
  { value: 'removed', label: 'Removed students' },
  { value: 'all', label: 'Current and removed' },
];

const BLANK = { name: '', email: '', mobile: '', joiningDate: todayKey(), idType: '', studentId: '', college: '', notes: '', password: '', referralCode: '', assignPlan: false, planId: '', startDate: todayKey(), amount: '', paymentMethod: 'cash', paymentStatus: 'paid', paymentReference: '' };

function AddStudentDialog({ open, onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState(BLANK);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const plans = useFetch(open ? '/memberships/plans' : null);
  const shiftList = useFetch(open ? '/shifts' : null);
  // With shifts, a membership needs a shift and seat: assign it from the student's page after creating.
  const shiftsEnabled = (shiftList.data?.shifts || []).some((s) => s.status === 'active');
  const activePlans = (plans.data || []).filter((p) => p.status === 'active' && p.kind !== 'duration');
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  useEffect(() => {
    if (open) {
      setForm({ ...BLANK, joiningDate: todayKey(), startDate: todayKey() });
      setErrors({});
    }
  }, [open]);

  const onPlan = (planId) => {
    const plan = activePlans.find((p) => p._id === planId);
    setForm((f) => ({ ...f, planId, amount: plan ? String(plan.price) : '' }));
  };

  const submit = async (e) => {
    e.preventDefault();
    const checks = {
      name: required('Full name'),
      email: (v) => (isEmail(v) ? '' : 'Enter a valid email address'),
      mobile: (v) => (isMobile(v) ? '' : 'Enter a valid 10-digit mobile number'),
      studentId: (v, all) => idNumberProblem(all.idType, v),
      password: (v) => (v ? passwordProblem(v) : ''),
      planId: (v, all) => (all.assignPlan && !shiftsEnabled && !v ? 'Choose a plan' : ''),
    };
    const found = runChecks(checks, form);
    setErrors(found);
    if (Object.keys(found).length) return;
    setSaving(true);
    try {
      const body = {
        name: form.name,
        email: form.email,
        mobile: normalizeMobile(form.mobile),
        joiningDate: form.joiningDate || undefined,
        idType: form.idType || undefined,
        studentId: form.studentId || undefined,
        college: form.college || undefined,
        notes: form.notes || undefined,
        password: form.password || undefined,
        referralCode: form.referralCode.trim() || undefined,
        ...(form.assignPlan && !shiftsEnabled
          ? { planId: form.planId, startDate: form.startDate, amount: Number(form.amount), paymentMethod: form.paymentMethod, paymentStatus: form.paymentStatus, paymentReference: form.paymentReference || undefined }
          : {}),
      };
      const { data } = await api.post('/students', body);
      toast.success(data.message);
      if (data.data.warning) toast.warning(data.data.warning);
      onCreated(data.data);
    } catch (err) {
      setErrors(getFieldErrors(err));
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Register a student"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="add-student" loading={saving}>
            Register student
          </Button>
        </>
      }
    >
      <form id="add-student" onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Full name" value={form.name} onChange={(e) => set('name', e.target.value)} error={errors.name} required />
          <Input label="Mobile number" inputMode="numeric" value={form.mobile} onChange={(e) => set('mobile', e.target.value)} error={errors.mobile} required />
          <Input label="Email address" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} error={errors.email} required />
          <Input label="Joining date" type="date" min="2000-01-01" max={todayKey()} value={form.joiningDate} onChange={(e) => set('joiningDate', e.target.value)} error={errors.joiningDate} hint="Change it if the student joined earlier" />
          <IdFields idType={form.idType} studentId={form.studentId} onChange={(id) => setForm((f) => ({ ...f, ...id }))} errors={errors} />
          <Input label="College / University (optional)" value={form.college} onChange={(e) => set('college', e.target.value)} maxLength={150} />
          <PasswordInput label="Password (optional)" value={form.password} onChange={(e) => set('password', e.target.value)} error={errors.password} hint="Leave empty to generate a temporary password" autoComplete="new-password" />
          <Input label="Referral code (optional)" value={form.referralCode} onChange={(e) => set('referralCode', e.target.value.toUpperCase())} error={errors.referralCode} maxLength={20} hint="Code of the student who brought them, if Refer & earn is on" />
        </div>
        <Textarea label="Notes (optional)" value={form.notes} onChange={(e) => set('notes', e.target.value)} rows={2} maxLength={1000} />
        {shiftsEnabled ? (
          <p className="text-xs text-slate-500">After creating the student, open their profile and use Assign membership to pick a shift, seat and number of months.</p>
        ) : (
        <div className="rounded-lg border border-slate-200 p-4">
          <Checkbox label="Assign a membership now" description="Records the fee and activates the plan." checked={form.assignPlan} onChange={(e) => set('assignPlan', e.target.checked)} />
          {form.assignPlan && (
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Select
                label="Plan"
                value={form.planId}
                onChange={(e) => onPlan(e.target.value)}
                placeholder={activePlans.length ? 'Select a plan' : 'No active plans - create one first'}
                options={activePlans.map((p) => ({ value: p._id, label: `${p.name} · ${durationLabel(p.durationDays)} · ${formatCurrency(p.price)}` }))}
                error={errors.planId}
                className="sm:col-span-2"
              />
              <Input label="Start date" type="date" min={todayKey()} value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
              <Input label="Amount (₹)" type="number" min="0" value={form.amount} onChange={(e) => set('amount', e.target.value)} error={errors.amount} />
              <Select label="Payment method" value={form.paymentMethod} onChange={(e) => set('paymentMethod', e.target.value)} options={PAYMENT_METHODS} />
              <Select
                label="Payment status"
                value={form.paymentStatus}
                onChange={(e) => set('paymentStatus', e.target.value)}
                options={[
                  { value: 'paid', label: 'Paid now' },
                  { value: 'pending', label: 'Pending' },
                ]}
              />
              {form.paymentMethod === 'upi' && <Input label="UPI transaction ID" value={form.paymentReference} onChange={(e) => set('paymentReference', e.target.value)} className="sm:col-span-2" />}
            </div>
          )}
        </div>
        )}
      </form>
    </Modal>
  );
}

function CreatedDialog({ result, onClose, onOpen }) {
  const toast = useToast();
  if (!result) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title="Student registered"
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={onOpen}>Open profile</Button>
        </>
      }
    >
      <p className="text-sm text-slate-600">
        <span className="font-medium text-slate-900">{result.student.name}</span> is member no. {result.student.memberNo}.
      </p>
      {result.tempPassword && (
        <Alert tone="warning" className="mt-4" title="Temporary password (shown once)">
          <div className="mt-1 flex items-center gap-2">
            <code className="rounded bg-white px-2 py-1 text-base font-semibold tracking-wide text-slate-900">{result.tempPassword}</code>
            <button
              type="button"
              className="rounded p-1 hover:bg-amber-100"
              aria-label="Copy password"
              onClick={() => navigator.clipboard?.writeText(result.tempPassword).then(() => toast.success('Copied'))}
            >
              <Copy className="size-4" />
            </button>
          </div>
          <p className="mt-2 text-xs">Share it privately. The student can log in with their email or mobile and change it under My Profile.</p>
        </Alert>
      )}
    </Modal>
  );
}

export default function Students() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search);
  const [status, setStatus] = useState('');
  const [enrollment, setEnrollment] = useState(params.get('enrollment') || '');
  const [membership, setMembership] = useState(params.get('membership') || '');
  const [sort, setSort] = useState('-joined');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(params.get('new') === '1');
  const [created, setCreated] = useState(null);

  useEffect(() => setPage(1), [debounced, status, membership, enrollment, sort]);
  const filters = { search: debounced || undefined, status: status || undefined, membership: membership || undefined, enrollment: enrollment || undefined, sort };
  const query = { ...filters, page, limit: 20 };
  const { data, pagination, loading, error, refetch } = useFetch('/students', query);

  const closeAdd = () => {
    setAdding(false);
    if (params.get('new')) setParams({}, { replace: true });
  };

  const columns = [
    { key: 'memberNo', header: 'Membership ID', sortKey: 'memberNo', render: (s) => <span className="tabular text-slate-500">{s.membershipId || `#${s.memberNo}`}</span> },
    {
      key: 'name',
      header: 'Student',
      sortKey: 'name',
      render: (s) => (
        <div className="flex items-center gap-3">
          <Avatar src={s.avatar} name={s.name} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{s.name}</p>
            <p className="truncate text-xs text-slate-500">{s.email}</p>
            {s.enrollment?.status === 'removed' && (
              <Badge tone="red" className="mt-1">
                Removed
              </Badge>
            )}
          </div>
        </div>
      ),
    },
    { key: 'mobile', header: 'Mobile', render: (s) => <span className="tabular">{s.mobile}</span> },
    {
      key: 'membership',
      header: 'Membership',
      sortKey: 'expiry',
      render: (s) => (
        <div>
          <StatusBadge status={s.membership?.status || 'none'} />
          {s.membership?.planName && (
            <p className="mt-1 text-xs text-slate-500">
              {s.membership.planName}
              {s.membership.endDate && ['active', 'upcoming', 'expired', 'cancelled'].includes(s.membership.status) ? ` · ${s.membership.status === 'cancelled' ? 'was till' : 'till'} ${formatDate(s.membership.endDate, { year: undefined })}` : ''}
            </p>
          )}
        </div>
      ),
    },
    { key: 'presence', header: 'Now', render: (s) => (s.presence ? <Badge tone="green" dot>Inside{s.presence.seatNumber ? ` · ${s.presence.seatNumber}` : ''}</Badge> : <span className="text-xs text-slate-400">-</span>) },
    { key: 'isActive', header: 'Account', render: (s) => <StatusBadge status={s.isActive ? 'active' : 'inactive'} /> },
    { key: 'joinedAt', header: 'Joined', sortKey: 'joined', render: (s) => <span className="text-slate-500">{formatDate(s.joinedAt || s.createdAt)}</span> },
  ];

  return (
    <>
      <PageHeader
        title="Students"
        description="Everyone registered with your library."
        actions={
          <>
            <ExportButtons url="/students" params={filters} filename="students" />
            <Button icon={UserPlus} onClick={() => setAdding(true)}>
              Add student
            </Button>
          </>
        }
      />
      <Card flush>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4 md:flex-row">
          <Input icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, mobile, email, student ID or membership ID" aria-label="Search students" className="flex-1" />
          <Select value={membership} onChange={(e) => setMembership(e.target.value)} options={MEMBERSHIP_FILTERS} aria-label="Membership filter" className="md:w-52" />
          <Select value={enrollment} onChange={(e) => setEnrollment(e.target.value)} options={ENROLLMENT_FILTERS} aria-label="Enrollment filter" className="md:w-48" />
          <Select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Account status"
            className="md:w-40"
            options={[
              { value: '', label: 'All accounts' },
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Deactivated' },
            ]}
          />
        </div>
        {error && !data ? (
          <div className="p-4">
            <ErrorState message={error} onRetry={refetch} />
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={data || []}
            loading={loading}
            sort={sort}
            onSort={setSort}
            onRowClick={(s) => navigate(`/librarian/students/${s._id}`)}
            minWidth={860}
            empty={<EmptyState icon={Users} title={debounced || status || membership || enrollment ? 'No students match these filters' : 'No students yet'} description="Students who sign up online or are added here will appear in this list." />}
          />
        )}
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>

      <AddStudentDialog
        open={adding}
        onClose={closeAdd}
        onCreated={(result) => {
          closeAdd();
          setCreated(result);
          refetch();
        }}
      />
      <CreatedDialog result={created} onClose={() => setCreated(null)} onOpen={() => navigate(`/librarian/students/${created.student._id}`)} />
    </>
  );
}
