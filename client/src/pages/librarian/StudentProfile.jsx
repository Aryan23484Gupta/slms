import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, Camera, CheckCircle2, Copy, CreditCard, Download, KeyRound, LogIn, LogOut, Pencil, RefreshCcw, RotateCcw, Trash2, Undo2, UserMinus, UserPlus } from 'lucide-react';
import api, { downloadFile, getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import QrCodeCard from '../../components/QrCodeCard.jsx';
import { ColumnChart } from '../../components/charts/Charts.jsx';
import { ConfirmPaymentDialog, MembershipDialog, RecordPaymentDialog, RefundDialog } from '../../components/BillingDialogs.jsx';
import IdCardPanel from '../../components/IdCardPanel.jsx';
import MembershipTimeline from '../../components/MembershipTimeline.jsx';
import ImageUploadDialog from '../../components/ImageUploadDialog.jsx';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  DateRangeFilter,
  EmptyState,
  ErrorState,
  Input,
  KeyValue,
  Modal,
  PageLoader,
  Pagination,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
  Textarea,
  rangeFor,
} from '../../components/ui/index.js';
import { capitalize, dayKeyOf, formatCurrency, formatDate, formatDateTime, formatDayKey, formatMinutes, formatTime, paymentDisplayStatus, todayKey } from '../../utils/format.js';
import IdFields from '../../components/IdFields.jsx';
import { PAYMENT_METHODS } from '../../utils/constants.js';

function EditStudentDialog({ open, onClose, student, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open && student) {
      setForm({ name: student.name, email: student.email, mobile: student.mobile, joiningDate: dayKeyOf(student.joinedAt || student.createdAt), idType: student.idType || '', studentId: student.studentId || '', college: student.college || '', notes: student.notes || '' });
      setErrors({});
    }
  }, [open, student]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.put(`/students/${student._id}`, form);
      toast.success(data.message);
      onSaved();
      onClose();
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
      title="Edit student details"
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="edit-student" loading={saving}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="edit-student" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Input label="Full name" value={form.name || ''} onChange={set('name')} error={errors.name} required />
        <Input label="Mobile number" value={form.mobile || ''} onChange={set('mobile')} error={errors.mobile} required />
        <Input label="Email" type="email" value={form.email || ''} onChange={set('email')} error={errors.email} required />
        <Input label="Joining date" type="date" min="2000-01-01" max={todayKey()} value={form.joiningDate || ''} onChange={set('joiningDate')} error={errors.joiningDate} hint="Membership dates and fees do not change" required />
        <IdFields idType={form.idType} studentId={form.studentId} onChange={(id) => setForm((f) => ({ ...f, ...id }))} errors={errors} />
        <Input label="College / University" value={form.college || ''} onChange={set('college')} className="sm:col-span-2" />
        <Textarea label="Notes (visible to staff only)" value={form.notes || ''} onChange={set('notes')} className="sm:col-span-2" rows={2} />
      </form>
    </Modal>
  );
}

function ReactivateDialog({ membership, onClose, onDone }) {
  const toast = useToast();
  const open = Boolean(membership);
  const options = useFetch(open ? `/memberships/${membership._id}/reactivation` : null);
  const o = open ? options.data : null; // the hook keeps the last body after closing
  const [form, setForm] = useState({ mode: 'resume', reason: '', amount: '', paymentMethod: 'cash', paymentStatus: 'paid', paymentReference: '' });
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState({});
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  useEffect(() => {
    if (open) setErrors({});
  }, [open]);
  useEffect(() => {
    if (o) setForm({ mode: o.canResume ? 'resume' : 'renew', reason: '', amount: o.plan ? String(o.plan.price) : '', paymentMethod: 'cash', paymentStatus: 'paid', paymentReference: '' });
  }, [o]);

  const submit = async () => {
    setSaving(true);
    setErrors({});
    try {
      const body = { mode: form.mode, reason: form.reason.trim() || undefined };
      if (form.mode === 'renew') Object.assign(body, { amount: Number(form.amount), paymentMethod: form.paymentMethod, paymentStatus: form.paymentStatus, paymentReference: form.paymentReference || undefined });
      const { data } = await api.post(`/memberships/${membership._id}/reactivate`, body);
      toast.success(data.message);
      onDone();
      onClose();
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
      title="Reactivate membership"
      description={membership ? `${membership.planSnapshot?.name} · ${capitalize(membership.status)}` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={submit} loading={saving} disabled={!o?.eligible || (form.mode === 'renew' && form.amount === '')}>
            {form.mode === 'resume' ? 'Resume membership' : 'Create new period'}
          </Button>
        </>
      }
    >
      {options.loading && !o && <p className="text-sm text-slate-500">Checking eligibility…</p>}
      {options.error && <Alert tone="error">{options.error}</Alert>}
      {o && !o.eligible && <Alert tone="warning">{o.reason}</Alert>}
      {o?.eligible && (
        <div className="space-y-4">
          <div className="space-y-2">
            <label className={`flex gap-3 rounded-lg border p-3 ${o.canResume ? 'cursor-pointer' : 'opacity-60'} ${form.mode === 'resume' ? 'border-primary bg-primary/5' : 'border-slate-200'}`}>
              <input type="radio" name="mode" value="resume" checked={form.mode === 'resume'} disabled={!o.canResume} onChange={() => set('mode', 'resume')} />
              <span className="text-sm">
                <span className="font-medium text-slate-900">Resume the original period</span>
                <span className="block text-slate-500">{o.canResume ? `Valid again till ${formatDate(membership.endDate)}. No new payment.` : o.resumeBlocked}</span>
              </span>
            </label>
            <label className={`flex gap-3 rounded-lg border p-3 ${o.canRenew ? 'cursor-pointer' : 'opacity-60'} ${form.mode === 'renew' ? 'border-primary bg-primary/5' : 'border-slate-200'}`}>
              <input type="radio" name="mode" value="renew" checked={form.mode === 'renew'} disabled={!o.canRenew} onChange={() => set('mode', 'renew')} />
              <span className="text-sm">
                <span className="font-medium text-slate-900">Start a new period</span>
                <span className="block text-slate-500">{o.plan ? `${o.plan.name} · ${formatCurrency(o.plan.price)} · starts today` : 'The plan is no longer available'}</span>
              </span>
            </label>
          </div>
          {form.mode === 'renew' && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Amount (₹)" type="number" min="0" value={form.amount} onChange={(e) => set('amount', e.target.value)} error={errors.amount} required />
              <Select label="Payment method" value={form.paymentMethod} onChange={(e) => set('paymentMethod', e.target.value)} options={PAYMENT_METHODS} />
              <Select
                label="Payment status"
                value={form.paymentStatus}
                onChange={(e) => set('paymentStatus', e.target.value)}
                options={[
                  { value: 'paid', label: 'Paid now (confirmed by me)' },
                  { value: 'pending', label: 'Pending - collect later' },
                ]}
              />
              <Input label="Reference (optional)" value={form.paymentReference} onChange={(e) => set('paymentReference', e.target.value)} maxLength={100} />
            </div>
          )}
          <Input label="Reason (optional)" value={form.reason} onChange={(e) => set('reason', e.target.value)} error={errors.reason} maxLength={300} />
        </div>
      )}
    </Modal>
  );
}

/** Replaced plans (plan change) and requests the student withdrew are history, not something to bring back. */
const canReactivate = (m) => m.status === 'expired' || (m.status === 'cancelled' && !['plan_change', 'student'].includes(m.cancelType));

function MembershipsTab({ memberships, onCancel, onReactivate, removed }) {
  if (!memberships.length) return <EmptyState title="No memberships yet" description="Assign a plan to let this student enter the library." />;
  const columns = [
    { key: 'plan', header: 'Plan', render: (m) => <span className="font-medium text-slate-900">{m.planSnapshot?.name}</span> },
    { key: 'type', header: 'Type', render: (m) => capitalize(m.type) },
    { key: 'period', header: 'Period', render: (m) => (m.status === 'pending' ? 'Starts on activation' : `${formatDate(m.startDate)} - ${formatDate(m.endDate)}`) },
    { key: 'amount', header: 'Amount', render: (m) => formatCurrency(m.amount) },
    { key: 'payment', header: 'Payment', render: (m) => (m.payment ? <StatusBadge status={paymentDisplayStatus(m.payment)} /> : '-') },
    {
      key: 'status',
      header: 'Status',
      render: (m) => (
        <div>
          <StatusBadge status={m.status} />
          {m.change?.fromPlanName && <p className="mt-1 text-xs text-slate-500">{capitalize(m.type)} from {m.change.fromPlanName}</p>}
          {m.status === 'cancelled' && (
            <p className="mt-1 max-w-60 text-xs text-slate-500">
              {formatDate(m.cancelledAt)}
              {m.cancelledBy?.name ? ` · ${m.cancelledBy.name}` : ''}
              {m.cancelReason ? ` · ${m.cancelReason}` : ''}
            </p>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (m) =>
        ['active', 'upcoming', 'pending'].includes(m.status) ? (
          <Button size="xs" variant="danger-outline" onClick={() => onCancel(m)}>
            {m.status === 'pending' ? 'Decline' : 'Cancel'}
          </Button>
        ) : (
          canReactivate(m) &&
          !removed && (
            <Button size="xs" variant="ghost" icon={RotateCcw} onClick={() => onReactivate(m)}>
              Reactivate
            </Button>
          )
        ),
    },
  ];
  return <DataTable columns={columns} rows={memberships} minWidth={860} />;
}

function AttendanceTab({ studentId }) {
  const [range, setRange] = useState({ preset: '30d', ...rangeFor('30d') });
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [range.from, range.to]);
  const { body, data, pagination, loading } = useFetch(`/attendance/student/${studentId}`, { from: range.from, to: range.to, page, limit: 15 });
  const summary = body?.summary;
  const columns = [
    { key: 'date', header: 'Date', render: (a) => formatDayKey(a.date) },
    { key: 'in', header: 'Check-in', render: (a) => formatTime(a.checkIn) },
    {
      key: 'out',
      header: 'Check-out',
      render: (a) =>
        a.status === 'in' ? (
          <Badge tone="green" dot>
            Inside
          </Badge>
        ) : (
          <span>
            {formatTime(a.checkOut)}
            {a.autoClosed && <span className="ml-1 text-xs text-amber-700">(auto)</span>}
          </span>
        ),
    },
    { key: 'duration', header: 'Duration', render: (a) => (a.status === 'out' ? formatMinutes(a.durationMinutes) : '-') },
    { key: 'seat', header: 'Seat', render: (a) => a.seatNumber || '-' },
    { key: 'method', header: 'Method', render: (a) => (a.method === 'qr' ? 'QR' : 'Manual') },
  ];
  return (
    <div className="space-y-4">
      <DateRangeFilter value={range} onChange={setRange} />
      {summary && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatCard label="Days present" value={`${summary.daysPresent} / ${summary.openDays}`} />
          <StatCard label="Attendance" value={`${summary.attendancePercent}%`} tone="green" />
          <StatCard label="Study time" value={formatMinutes(summary.totalMinutes)} tone="violet" />
          <StatCard label="Average per day" value={formatMinutes(summary.avgMinutesPerDay)} tone="slate" />
        </div>
      )}
      <Card flush>
        <DataTable columns={columns} rows={data || []} loading={loading} minWidth={640} empty={<EmptyState title="No visits in this period" />} />
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
    </div>
  );
}

function PaymentsTab({ student }) {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(null);
  const { data, pagination, loading, refetch } = useFetch('/payments', { student: student._id, page, limit: 15 });
  const receipt = (p) => downloadFile(`/payments/receipt/${p._id}`, {}, `receipt-${p.receiptNo}.pdf`).catch((err) => toast.error(getErrorMessage(err)));
  const columns = [
    { key: 'receiptNo', header: 'Receipt', render: (p) => p.receiptNo || <span className="text-slate-400">-</span> },
    { key: 'date', header: 'Date', render: (p) => formatDateTime(p.paidAt || p.createdAt) },
    { key: 'description', header: 'For', render: (p) => p.description || capitalize(p.purpose) },
    {
      key: 'method',
      header: 'Method',
      render: (p) => (
        <div>
          {p.method.toUpperCase()}
          {(p.utr || p.reference) && <p className="font-mono text-xs text-slate-500">{p.utr || p.reference}</p>}
        </div>
      ),
    },
    { key: 'amount', header: 'Amount', render: (p) => formatCurrency(p.amount) },
    {
      key: 'status',
      header: 'Status',
      render: (p) => (
        <div>
          <StatusBadge status={paymentDisplayStatus(p)} />
          {p.verification?.status === 'rejected' && p.verification.rejectionReason && <p className="mt-1 max-w-48 text-xs text-slate-500">{p.verification.rejectionReason}</p>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      render: (p) => (
        <div className="flex justify-end gap-1">
          {p.status === 'pending' && p.method === 'upi' && p.verification?.status === 'submitted' && (
            <Button as={Link} size="xs" variant="success" to={`/librarian/payments/verification?payment=${p._id}`}>
              Verify UTR
            </Button>
          )}
          {p.status === 'pending' && !(p.method === 'upi' && p.verification?.status === 'submitted') && (
            <Button size="xs" variant="success" onClick={() => setDialog({ type: 'confirm', payment: { ...p, student } })}>
              Confirm
            </Button>
          )}
          {['paid', 'partially_refunded'].includes(p.status) && (
            <Button size="xs" variant="ghost" icon={Undo2} onClick={() => setDialog({ type: 'refund', payment: p })}>
              Refund
            </Button>
          )}
          {['paid', 'partially_refunded', 'refunded'].includes(p.status) && (
            <Button size="xs" variant="ghost" icon={Download} onClick={() => receipt(p)} aria-label="Download receipt">
              PDF
            </Button>
          )}
        </div>
      ),
    },
  ];
  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button variant="secondary" icon={CreditCard} onClick={() => setDialog({ type: 'record' })}>
          Record other payment
        </Button>
      </div>
      <Card flush>
        <DataTable columns={columns} rows={data || []} loading={loading} minWidth={760} empty={<EmptyState title="No payments yet" />} />
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
      <RecordPaymentDialog open={dialog?.type === 'record'} onClose={() => setDialog(null)} student={student} onDone={refetch} />
      <ConfirmPaymentDialog open={dialog?.type === 'confirm'} onClose={() => setDialog(null)} payment={dialog?.payment} onDone={refetch} />
      <RefundDialog open={dialog?.type === 'refund'} onClose={() => setDialog(null)} payment={dialog?.payment} onDone={refetch} />
    </div>
  );
}

function QrTab({ studentId }) {
  const toast = useToast();
  const qr = useFetch(`/students/${studentId}/qr`);
  const [regen, setRegen] = useState(false);
  const [busy, setBusy] = useState(false);
  const regenerate = async () => {
    setBusy(true);
    try {
      const { data } = await api.post(`/students/${studentId}/qr/regenerate`);
      qr.setBody(data);
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setRegen(false);
    }
  };
  return (
    <Card>
      <div className="mx-auto max-w-sm py-4">
        <QrCodeCard data={qr.data} loading={qr.loading} onRegenerate={() => setRegen(true)} regenerating={busy} />
        <p className="mt-4 text-center text-xs text-slate-500">The code is signed by the server and only works at your library. Generate a new code if a printed card is lost - the old one stops working.</p>
      </div>
      <ConfirmDialog open={regen} onClose={() => setRegen(false)} onConfirm={regenerate} loading={busy} title="Generate a new QR code?" message="The student's current QR code (including printed copies) will stop working immediately." confirmLabel="Generate new code" />
    </Card>
  );
}

/** The user number this student has on the fingerprint machine (when the library matches by fingerprint ID). */
function FingerprintIdField({ studentId, value, memberNo, disabled, onSaved }) {
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(value || '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put(`/biometric/students/${studentId}`, { fingerprintId: text.trim() });
      toast.success(data.message);
      setEditing(false);
      onSaved?.();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  if (!editing) {
    return (
      <span className="inline-flex items-center gap-2">
        <span>{value || <span className="text-slate-400">Not set (member no. {memberNo} is used)</span>}</span>
        {!disabled && (
          <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => (setText(value || ''), setEditing(true))}>
            {value ? 'Change' : 'Set'}
          </button>
        )}
      </span>
    );
  }
  return (
    <span className="flex items-center gap-2">
      <input className="control h-8 w-28 py-1" inputMode="numeric" maxLength={9} value={text} onChange={(e) => setText(e.target.value.replace(/\D/g, ''))} aria-label="Fingerprint ID" placeholder="e.g. 105" />
      <Button size="xs" loading={busy} onClick={save}>
        Save
      </Button>
      <Button size="xs" variant="secondary" onClick={() => setEditing(false)}>
        Cancel
      </Button>
    </span>
  );
}

export default function StudentProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState('overview');
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tempPassword, setTempPassword] = useState('');
  const [photoOpen, setPhotoOpen] = useState(false);
  const { data: p, loading, error, refetch } = useFetch(`/students/${id}`);

  if (loading && !p) return <PageLoader />;
  if (error && !p) return <ErrorState message={error} onRetry={refetch} />;
  const s = p.student;
  const m = s.membership || { status: 'none' };
  const hasLive = ['active', 'upcoming'].includes(m.status);
  const removed = s.enrollment?.status === 'removed';

  const act = async (fn, after) => {
    setBusy(true);
    try {
      const { data } = await fn();
      toast.success(data.message);
      if (data.data?.warning) toast.warning(data.data.warning);
      after?.(data);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setDialog((d) => (d?.keepOpen ? d : null));
    }
  };


  const last30 = p.stats.last30Days;
  const byDay = new Map((last30.days || []).map((d) => [d.date, d.minutes]));
  const chartDays = Array.from({ length: 30 }, (_, i) => todayKey(i - 29)).map((date) => ({ date, hours: Math.round(((byDay.get(date) || 0) / 60) * 10) / 10 }));

  return (
    <>
      <Link to="/librarian/students" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" /> Students
      </Link>
      <div className="card mb-5 p-5">
        <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
          <div className="flex items-start gap-4">
            <div className="relative">
              <Avatar src={s.avatar} name={s.name} size="lg" />
              <button type="button" onClick={() => setPhotoOpen(true)} className="absolute -right-1 -bottom-1 cursor-pointer rounded-full border border-slate-200 bg-white p-1 text-slate-500 shadow-sm hover:text-primary" title="Change photo" aria-label="Change photo">
                <Camera className="size-3.5" />
              </button>
              <ImageUploadDialog
                open={photoOpen}
                onClose={() => setPhotoOpen(false)}
                title={`Photo of ${s.name}`}
                uploadUrl={`/students/${id}/avatar`}
                removeUrl={`/students/${id}/avatar`}
                field="avatar"
                currentUrl={s.avatar}
                name={s.name}
                onDone={() => refetch()}
              />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold text-slate-900">{s.name}</h1>
              <p className="text-sm text-slate-500">
                {s.membershipId ? `Membership ID ${s.membershipId}` : `Member no. ${s.memberNo}`} · {s.mobile} · {s.email}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {removed && <StatusBadge status="removed" label={`Removed ${formatDate(s.enrollment.removedAt)}`} />}
                <StatusBadge status={s.isActive ? 'active' : 'inactive'} label={s.isActive ? 'Account active' : 'Account deactivated'} />
                <StatusBadge status={m.status} label={m.status === 'none' ? 'No membership' : `${m.planName || 'Membership'}: ${capitalize(m.status)}`} />
                {p.presence && (
                  <Badge tone="green" dot>
                    Inside since {formatTime(p.presence.checkIn)}
                    {p.presence.seatNumber ? ` · Seat ${p.presence.seatNumber}` : ''}
                  </Badge>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {p.presence ? (
              <Button variant="secondary" icon={LogOut} loading={busy} onClick={() => act(() => api.post('/attendance/check-out', { studentId: id }))}>
                Check out
              </Button>
            ) : (
              <Button icon={LogIn} loading={busy} disabled={!s.isActive || removed} onClick={() => act(() => api.post('/attendance/check-in', { studentId: id }))}>
                Check in
              </Button>
            )}
            <Button variant="secondary" icon={Pencil} onClick={() => setDialog({ type: 'edit' })}>
              Edit
            </Button>
            <Button variant="secondary" icon={KeyRound} onClick={() => setDialog({ type: 'reset' })}>
              Reset password
            </Button>
            {s.isActive ? (
              <Button variant="danger-outline" icon={Ban} onClick={() => setDialog({ type: 'deactivate' })}>
                Deactivate
              </Button>
            ) : (
              <Button variant="success" icon={CheckCircle2} loading={busy} onClick={() => act(() => api.patch(`/students/${id}/status`, { isActive: true }))}>
                Activate
              </Button>
            )}
            {removed ? (
              <Button variant="success" icon={UserPlus} onClick={() => setDialog({ type: 'restore' })}>
                Restore to library
              </Button>
            ) : (
              <Button variant="danger-outline" icon={UserMinus} onClick={() => setDialog({ type: 'remove' })}>
                Remove from library
              </Button>
            )}
            <Button variant="ghost" icon={Trash2} onClick={() => setDialog({ type: 'delete' })} aria-label="Delete student" />
          </div>
        </div>
      </div>

      {removed && (
        <Alert tone="error" className="mb-5" title="Removed from this library">
          {s.enrollment.removalReason ? `Reason: ${s.enrollment.removalReason}. ` : ''}The student cannot check in or buy a plan. Payments and history are kept. Use “Restore to library” to undo.
        </Alert>
      )}
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'overview', label: 'Overview' },
          { key: 'memberships', label: 'Memberships', count: p.memberships.length },
          { key: 'attendance', label: 'Attendance' },
          { key: 'payments', label: 'Payments' },
          { key: 'history', label: 'History', count: p.history?.length },
          { key: 'idcard', label: 'ID card' },
          { key: 'qr', label: 'Entry QR' },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <Card
              title="Membership"
              actions={
                <>
                  {!hasLive && (
                    <Button size="sm" onClick={() => setDialog({ type: 'assign' })} disabled={!s.isActive || removed}>
                      Assign plan
                    </Button>
                  )}
                  {!removed && (hasLive || m.status === 'expired' || m.status === 'cancelled') && (
                    <Button size="sm" variant={hasLive ? 'secondary' : 'primary'} icon={RefreshCcw} onClick={() => setDialog({ type: 'renew' })}>
                      Renew
                    </Button>
                  )}
                  {hasLive && !removed && (
                    <Button size="sm" variant="secondary" onClick={() => setDialog({ type: 'change' })}>
                      Change plan
                    </Button>
                  )}
                </>
              }
            >
              {m.status === 'none' ? (
                <p className="text-sm text-slate-500">No membership yet. Assign a plan so the student can check in.</p>
              ) : (
                <KeyValue
                  items={[
                    { label: 'Plan', value: m.planName },
                    { label: 'Status', value: <StatusBadge status={m.status} /> },
                    { label: 'Valid from', value: m.status === 'pending' ? 'On activation' : formatDate(m.startDate) },
                    { label: 'Valid till', value: m.status === 'pending' ? '-' : formatDate(m.endDate) },
                    { label: 'Seat type', value: m.seatType === 'fixed' ? 'Fixed seat' : 'Flexible (any free seat)' },
                  { label: 'Membership ID', value: s.membershipId },
                    { label: 'Pending payments', value: p.pendingPayments.count ? `${p.pendingPayments.count} · ${formatCurrency(p.pendingPayments.amount)}` : 'None' },
                  ]}
                />
              )}
              {m.status === 'pending' && (
                <Alert tone="warning" className="mt-4">
                  This student requested a plan. Confirm the payment in the Payments tab (or verify the UTR under Payment verification) to activate it.
                </Alert>
              )}
            </Card>
            <Card title="Study hours" description="Last 30 days">
              <ColumnChart data={chartDays} xKey="date" yKey="hours" seriesName="Study hours" allowDecimals tickFormatter={(k) => formatDayKey(k, { day: 'numeric', month: 'short', year: undefined })} labelFormatter={(k) => formatDayKey(k, { weekday: 'short' })} valueFormatter={(v) => `${v}h`} height={200} />
            </Card>
          </div>
          <div className="space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <StatCard label="Total study time" value={formatMinutes(p.stats.totalMinutes)} tone="violet" />
              <StatCard label="Days present" value={p.stats.daysPresent} />
              <StatCard label="30-day attendance" value={`${last30.attendancePercent}%`} tone="green" />
              <StatCard label="Last visit" value={p.stats.lastVisit ? formatDate(p.stats.lastVisit, { year: undefined }) : '-'} tone="slate" />
            </div>
            <Card title="Seat">
              <KeyValue
                cols={1}
                items={[
                  { label: 'Reserved seat (fixed)', value: p.seats.reserved ? `${p.seats.reserved.number} · ${p.seats.reserved.floor} / ${p.seats.reserved.room}` : 'None' },
                  { label: 'Current seat', value: p.seats.occupied ? `${p.seats.occupied.number} · ${p.seats.occupied.floor} / ${p.seats.occupied.room}` : p.presence ? 'No seat assigned' : 'Not inside' },
                ]}
              />
              <Button as={Link} to="/librarian/seats" variant="link" size="sm" className="mt-3">
                Manage seats
              </Button>
            </Card>
            <Card title="Details">
              <KeyValue
                cols={1}
                items={[
                  { label: s.idTypeLabel || 'Student ID', value: s.idNumberDisplay || s.studentId || (s.idTypeLabel ? 'Number not given' : undefined) },
                  { label: 'Fingerprint ID', value: <FingerprintIdField studentId={id} value={s.fingerprintId} memberNo={s.memberNo} disabled={removed} onSaved={refetch} /> },
                  { label: 'College / University', value: s.college },
                  { label: 'Joined', value: formatDate(s.joinedAt || s.createdAt) },
                  ...(s.enrollment?.restoredAt ? [{ label: 'Restored', value: formatDate(s.enrollment.restoredAt) }] : []),
                  { label: 'Last login', value: s.lastLoginAt ? formatDateTime(s.lastLoginAt) : 'Never' },
                  { label: 'Notes', value: s.notes },
                ]}
              />
            </Card>
          </div>
        </div>
      )}
      {tab === 'memberships' && (
        <Card flush>
          <MembershipsTab memberships={p.memberships} removed={removed} onCancel={(membership) => setDialog({ type: 'cancel', membership })} onReactivate={(membership) => setDialog({ type: 'reactivate', membership })} />
        </Card>
      )}
      {tab === 'attendance' && <AttendanceTab studentId={id} />}
      {tab === 'payments' && <PaymentsTab student={s} />}
      {tab === 'history' && (
        <Card title="Membership history" description="Every plan, payment, cancellation and removal. Records are never overwritten.">
          <MembershipTimeline events={p.history} />
        </Card>
      )}
      {tab === 'idcard' && (
        <Card>
          <IdCardPanel basePath={`/students/${id}/id-card`} allowRegenerate />
        </Card>
      )}
      {tab === 'qr' && (removed ? <Alert tone="warning">The entry QR is disabled while the student is removed from the library.</Alert> : <QrTab studentId={id} />)}

      <MembershipDialog open={['assign', 'renew', 'change'].includes(dialog?.type)} mode={dialog?.type} student={s} onClose={() => setDialog(null)} onDone={refetch} />
      <EditStudentDialog open={dialog?.type === 'edit'} onClose={() => setDialog(null)} student={s} onSaved={refetch} />
      <ConfirmDialog
        open={dialog?.type === 'deactivate'}
        onClose={() => setDialog(null)}
        loading={busy}
        tone="danger"
        title="Deactivate this account?"
        message="The student will be logged out and cannot log in or check in. If they are inside, they are checked out. History is kept."
        confirmLabel="Deactivate"
        onConfirm={() => act(() => api.patch(`/students/${id}/status`, { isActive: false }))}
      />
      <ConfirmDialog
        open={dialog?.type === 'reset'}
        onClose={() => setDialog(null)}
        loading={busy}
        title="Generate a temporary password?"
        message="The student's current password stops working and they are logged out everywhere."
        confirmLabel="Generate password"
        onConfirm={() => act(() => api.post(`/students/${id}/reset-password`), (res) => setTempPassword(res.data.tempPassword))}
      />
      <ConfirmDialog
        open={dialog?.type === 'delete'}
        onClose={() => setDialog(null)}
        loading={busy}
        tone="danger"
        title="Delete this student?"
        message="Only students without attendance, membership or payment history can be deleted. Otherwise deactivate the account instead."
        confirmLabel="Delete"
        onConfirm={() => act(() => api.delete(`/students/${id}`), () => navigate('/librarian/students', { replace: true }))}
      />
      <ConfirmDialog
        open={dialog?.type === 'cancel'}
        onClose={() => setDialog(null)}
        loading={busy}
        tone="danger"
        title={dialog?.membership?.status === 'pending' ? 'Decline this request?' : 'Cancel this membership?'}
        message="Entry stops immediately and any fixed seat is released. Record refunds separately from the Payments tab."
        reasonLabel="Reason (sent to the student)"
        reasonRequired
        confirmLabel={dialog?.membership?.status === 'pending' ? 'Decline request' : 'Cancel membership'}
        onConfirm={(reason) => act(() => api.post(`/memberships/${dialog.membership._id}/cancel`, { reason }))}
      />
      <ReactivateDialog membership={dialog?.type === 'reactivate' ? dialog.membership : null} onClose={() => setDialog(null)} onDone={refetch} />
      <ConfirmDialog
        open={dialog?.type === 'remove'}
        onClose={() => setDialog(null)}
        loading={busy}
        tone="danger"
        title={`Remove ${s.name} from the library?`}
        message="Open memberships are cancelled, the seat is released, the QR code / ID card and fingerprint ID stop working and the student is logged out and cannot log in. Payments, receipts and attendance history are kept. The student can register again as a new student, and you can restore this record later."
        reasonLabel="Reason for removal (shared with the student)"
        reasonRequired
        confirmLabel="Remove student"
        onConfirm={(reason) => act(() => api.post(`/students/${id}/remove`, { reason }))}
      />
      <ConfirmDialog
        open={dialog?.type === 'restore'}
        onClose={() => setDialog(null)}
        loading={busy}
        title={`Restore ${s.name}?`}
        message="The student can use the library again. Cancelled memberships stay cancelled: reactivate one or assign a new plan afterwards."
        reasonLabel="Note (optional)"
        confirmLabel="Restore student"
        onConfirm={(reason) => act(() => api.post(`/students/${id}/restore`, { reason: reason || undefined }))}
      />
      <Modal
        open={Boolean(tempPassword)}
        onClose={() => setTempPassword('')}
        title="Temporary password"
        size="sm"
        footer={<Button onClick={() => setTempPassword('')}>Done</Button>}
      >
        <p className="text-sm text-slate-600">Share this password privately with {s.name}. It is shown only once.</p>
        <div className="mt-3 flex items-center gap-2">
          <code className="rounded bg-slate-100 px-3 py-2 text-lg font-semibold tracking-wide">{tempPassword}</code>
          <button type="button" className="rounded p-1.5 hover:bg-slate-100" aria-label="Copy" onClick={() => navigator.clipboard?.writeText(tempPassword).then(() => toast.success('Copied'))}>
            <Copy className="size-4" />
          </button>
        </div>
      </Modal>
    </>
  );
}
