import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, Camera, CheckCircle2, Copy, CreditCard, Download, KeyRound, LogIn, LogOut, Pencil, RefreshCcw, Trash2, Undo2 } from 'lucide-react';
import api, { downloadFile, getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import QrCodeCard from '../../components/QrCodeCard.jsx';
import { ColumnChart } from '../../components/charts/Charts.jsx';
import { ConfirmPaymentDialog, MembershipDialog, RecordPaymentDialog, RefundDialog } from '../../components/BillingDialogs.jsx';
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
  StatCard,
  StatusBadge,
  Tabs,
  Textarea,
  rangeFor,
} from '../../components/ui/index.js';
import { capitalize, formatCurrency, formatDate, formatDateTime, formatDayKey, formatMinutes, formatTime, todayKey } from '../../utils/format.js';

function EditStudentDialog({ open, onClose, student, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open && student) {
      setForm({ name: student.name, email: student.email, mobile: student.mobile, studentId: student.studentId || '', college: student.college || '', notes: student.notes || '' });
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
        <Input label="Student ID" value={form.studentId || ''} onChange={set('studentId')} error={errors.studentId} />
        <Input label="College / University" value={form.college || ''} onChange={set('college')} className="sm:col-span-2" />
        <Textarea label="Notes (visible to staff only)" value={form.notes || ''} onChange={set('notes')} className="sm:col-span-2" rows={2} />
      </form>
    </Modal>
  );
}

function MembershipsTab({ memberships, onCancel }) {
  if (!memberships.length) return <EmptyState title="No memberships yet" description="Assign a plan to let this student enter the library." />;
  const columns = [
    { key: 'plan', header: 'Plan', render: (m) => <span className="font-medium text-slate-900">{m.planSnapshot?.name}</span> },
    { key: 'type', header: 'Type', render: (m) => capitalize(m.type) },
    { key: 'period', header: 'Period', render: (m) => (m.status === 'pending' ? 'Starts on activation' : `${formatDate(m.startDate)} - ${formatDate(m.endDate)}`) },
    { key: 'amount', header: 'Amount', render: (m) => formatCurrency(m.amount) },
    { key: 'status', header: 'Status', render: (m) => <StatusBadge status={m.status} /> },
    {
      key: 'actions',
      header: '',
      render: (m) =>
        ['active', 'upcoming', 'pending'].includes(m.status) && (
          <Button size="xs" variant="danger-outline" onClick={() => onCancel(m)}>
            {m.status === 'pending' ? 'Decline' : 'Cancel'}
          </Button>
        ),
    },
  ];
  return <DataTable columns={columns} rows={memberships} minWidth={720} />;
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
    { key: 'method', header: 'Method', render: (p) => p.method.toUpperCase() },
    { key: 'amount', header: 'Amount', render: (p) => formatCurrency(p.amount) },
    { key: 'status', header: 'Status', render: (p) => <StatusBadge status={p.status} /> },
    {
      key: 'actions',
      header: '',
      render: (p) => (
        <div className="flex justify-end gap-1">
          {p.status === 'pending' && (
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

export default function StudentProfile() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState('overview');
  const [dialog, setDialog] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tempPassword, setTempPassword] = useState('');
  const { data: p, loading, error, refetch } = useFetch(`/students/${id}`);

  if (loading && !p) return <PageLoader />;
  if (error && !p) return <ErrorState message={error} onRetry={refetch} />;
  const s = p.student;
  const m = s.membership || { status: 'none' };
  const hasLive = ['active', 'upcoming'].includes(m.status);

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

  const uploadPhoto = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const body = new FormData();
    body.append('avatar', file);
    act(() => api.put(`/students/${id}/avatar`, body));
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
              <label className="absolute -right-1 -bottom-1 cursor-pointer rounded-full border border-slate-200 bg-white p-1 text-slate-500 shadow-sm hover:text-primary" title="Change photo">
                <Camera className="size-3.5" />
                <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={uploadPhoto} />
              </label>
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold text-slate-900">{s.name}</h1>
              <p className="text-sm text-slate-500">
                Member no. {s.memberNo} · {s.mobile} · {s.email}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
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
              <Button icon={LogIn} loading={busy} disabled={!s.isActive} onClick={() => act(() => api.post('/attendance/check-in', { studentId: id }))}>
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
            <Button variant="ghost" icon={Trash2} onClick={() => setDialog({ type: 'delete' })} aria-label="Delete student" />
          </div>
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { key: 'overview', label: 'Overview' },
          { key: 'memberships', label: 'Memberships', count: p.memberships.length },
          { key: 'attendance', label: 'Attendance' },
          { key: 'payments', label: 'Payments' },
          { key: 'qr', label: 'QR code' },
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
                    <Button size="sm" onClick={() => setDialog({ type: 'assign' })} disabled={!s.isActive}>
                      Assign plan
                    </Button>
                  )}
                  {(hasLive || m.status === 'expired' || m.status === 'cancelled') && (
                    <Button size="sm" variant={hasLive ? 'secondary' : 'primary'} icon={RefreshCcw} onClick={() => setDialog({ type: 'renew' })}>
                      Renew
                    </Button>
                  )}
                  {hasLive && (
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
                    { label: 'Pending payments', value: p.pendingPayments.count ? `${p.pendingPayments.count} · ${formatCurrency(p.pendingPayments.amount)}` : 'None' },
                  ]}
                />
              )}
              {m.status === 'pending' && (
                <Alert tone="warning" className="mt-4">
                  This student requested a plan. Confirm the payment in the Payments tab to activate it.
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
                  { label: 'Student ID', value: s.studentId },
                  { label: 'College / University', value: s.college },
                  { label: 'Joined', value: formatDate(s.createdAt) },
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
          <MembershipsTab memberships={p.memberships} onCancel={(membership) => setDialog({ type: 'cancel', membership })} />
        </Card>
      )}
      {tab === 'attendance' && <AttendanceTab studentId={id} />}
      {tab === 'payments' && <PaymentsTab student={s} />}
      {tab === 'qr' && <QrTab studentId={id} />}

      <MembershipDialog open={['assign', 'renew', 'change'].includes(dialog?.type)} mode={dialog?.type} student={s} onClose={() => setDialog(null)} onDone={refetch} />
      <EditStudentDialog open={dialog?.type === 'edit'} onClose={() => setDialog(null)} student={s} onSaved={refetch} />
      <ConfirmDialog
        open={dialog?.type === 'deactivate'}
        onClose={() => setDialog(null)}
        loading={busy}
        tone="danger"
        title="Deactivate this account?"
        message="The student will be signed out and cannot log in or check in. If they are inside, they are checked out. History is kept."
        confirmLabel="Deactivate"
        onConfirm={() => act(() => api.patch(`/students/${id}/status`, { isActive: false }))}
      />
      <ConfirmDialog
        open={dialog?.type === 'reset'}
        onClose={() => setDialog(null)}
        loading={busy}
        title="Generate a temporary password?"
        message="The student's current password stops working and they are signed out everywhere."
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
        confirmLabel={dialog?.membership?.status === 'pending' ? 'Decline request' : 'Cancel membership'}
        onConfirm={(reason) => act(() => api.post(`/memberships/${dialog.membership._id}/cancel`, { reason: reason || undefined }))}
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
