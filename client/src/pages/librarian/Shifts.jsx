import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Armchair, CalendarClock, CheckCircle2, Clock, Fingerprint, QrCode, IndianRupee, LogIn, LogOut, Pencil, Plus, Power, RefreshCw, Search, Trash2, Users, XCircle } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useDebounce, useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import { MembershipActions } from '../../components/MembershipShiftDialogs.jsx';
import { ShiftSeatSelect, shiftTime } from '../../components/ShiftPicker.jsx';
import { ColumnChart } from '../../components/charts/Charts.jsx';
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
  ExportButtons,
  Input,
  Modal,
  PageHeader,
  PageLoader,
  Pagination,
  Select,
  StatCard,
  StatusBadge,
  Tabs,
  Textarea,
  Toggle,
  rangeFor,
} from '../../components/ui/index.js';
import { formatCurrency, formatDate, formatDateTime, formatMinutes, formatTime, todayKey } from '../../utils/format.js';

const EMPTY_SHIFT = { name: '', description: '', startTime: '06:00', endTime: '12:00', capacity: '', price: '', status: 'active', sortOrder: '0', seats: [] };

// ---------------------------------------------------------------- shift form

function ShiftFormModal({ open, shift, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY_SHIFT);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [limitSeats, setLimitSeats] = useState(false);
  const seats = useFetch(open && limitSeats ? '/seats' : null);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!open) return;
    setErrors({});
    if (shift) {
      setForm({ ...EMPTY_SHIFT, ...shift, capacity: String(shift.capacity), price: String(shift.price), sortOrder: String(shift.sortOrder || 0), seats: (shift.seats || []).map(String) });
      setLimitSeats((shift.seats || []).length > 0);
    } else {
      setForm(EMPTY_SHIFT);
      setLimitSeats(false);
    }
  }, [open, shift]);

  const allSeats = seats.data?.seats || [];
  const toggleSeat = (id) => set('seats', form.seats.includes(id) ? form.seats.filter((s) => s !== id) : [...form.seats, id]);
  const overnight = form.startTime && form.endTime && form.endTime < form.startTime;

  const save = async () => {
    setSaving(true);
    setErrors({});
    const body = {
      name: form.name.trim(),
      description: form.description.trim(),
      startTime: form.startTime,
      endTime: form.endTime,
      capacity: Number(form.capacity),
      price: Number(form.price),
      status: form.status,
      sortOrder: Number(form.sortOrder) || 0,
      seats: limitSeats ? form.seats : [],
    };
    try {
      const { data } = shift ? await api.put(`/shifts/${shift._id}`, body) : await api.post('/shifts', body);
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
      title={shift ? `Edit ${shift.name}` : 'Create shift'}
      description="A shift is a daily time window with its own capacity, seats and monthly price."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} loading={saving} disabled={!form.name.trim() || !form.capacity || form.price === ''}>
            {shift ? 'Save changes' : 'Create shift'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Shift name" value={form.name} onChange={(e) => set('name', e.target.value)} error={errors.name} placeholder="Morning" maxLength={60} required />
          <Select
            label="Status"
            value={form.status}
            onChange={(e) => set('status', e.target.value)}
            options={[
              { value: 'active', label: 'Active (open for enrollment)' },
              { value: 'inactive', label: 'Inactive (hidden from students)' },
            ]}
          />
          <Input label="Start time" type="time" value={form.startTime} onChange={(e) => set('startTime', e.target.value)} error={errors.startTime} required />
          <Input label="End time" type="time" value={form.endTime} onChange={(e) => set('endTime', e.target.value)} error={errors.endTime} hint={overnight ? 'Overnight shift: ends the next morning' : undefined} required />
          <Input label="Capacity (students)" type="number" min="1" value={form.capacity} onChange={(e) => set('capacity', e.target.value)} error={errors.capacity} required />
          <Input label="Price per month (₹)" type="number" min="0" value={form.price} onChange={(e) => set('price', e.target.value)} error={errors.price} hint="Multiplied by the months the student chooses" required />
          <Input label="Display order" type="number" min="0" value={form.sortOrder} onChange={(e) => set('sortOrder', e.target.value)} error={errors.sortOrder} />
        </div>
        <Textarea label="Description (optional)" value={form.description} onChange={(e) => set('description', e.target.value)} rows={2} maxLength={300} error={errors.description} />
        <Toggle label="Use only some seats in this shift" description="By default every seat of the library can be booked in this shift." checked={limitSeats} onChange={setLimitSeats} />
        {limitSeats && (
          <div>
            {seats.loading && !seats.data ? (
              <PageLoader />
            ) : allSeats.length === 0 ? (
              <Alert tone="info">No seats set up yet. Add seats in the Seats page.</Alert>
            ) : (
              <>
                <div className="mb-2 flex items-center justify-between text-xs text-slate-500">
                  <span>{form.seats.length} selected</span>
                  <span className="space-x-3">
                    <button type="button" className="text-primary hover:underline" onClick={() => set('seats', allSeats.map((s) => s._id))}>
                      Select all
                    </button>
                    <button type="button" className="text-primary hover:underline" onClick={() => set('seats', [])}>
                      Clear
                    </button>
                  </span>
                </div>
                <div className="grid max-h-56 grid-cols-4 gap-1.5 overflow-y-auto sm:grid-cols-8">
                  {allSeats.map((s) => {
                    const on = form.seats.includes(s._id);
                    return (
                      <button key={s._id} type="button" aria-pressed={on} onClick={() => toggleSeat(s._id)} className={`rounded-md border px-1 py-1.5 text-xs font-medium ${on ? 'border-primary bg-primary text-white' : 'border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
                        {s.number}
                      </button>
                    );
                  })}
                </div>
                {errors.seats && <p className="mt-1 text-xs text-danger">{errors.seats}</p>}
              </>
            )}
          </div>
        )}
        {shift && <p className="text-xs text-slate-500">Changing the timing or name updates every student enrolled in this shift. Changing the price applies to new enrollments and renewals only.</p>}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------- enrolled students

function ShiftStudentsModal({ shift, onClose }) {
  const { data, loading, error, refetch } = useFetch(shift ? `/shifts/${shift._id}/students` : null, undefined, { keepPrevious: false });
  const rows = data?.students || [];
  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (r) => (
        <div className="flex items-center gap-2">
          <Avatar src={r.student.avatar} name={r.student.name} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{r.student.name}</p>
            <p className="text-xs text-slate-500">{r.student.membershipId}</p>
          </div>
        </div>
      ),
    },
    { key: 'seat', header: 'Seat', render: (r) => r.seatNumber || <span className="text-slate-400">No seat</span> },
    { key: 'plan', header: 'Plan', render: (r) => r.planName || '-' },
    { key: 'dates', header: 'Validity', render: (r) => `${formatDate(r.startDate)} - ${formatDate(r.endDate)}` },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (r) => (
        <MembershipActions
          membership={{ _id: r.membershipId, status: r.status, endDate: r.endDate, startDate: r.startDate, student: r.student, planSnapshot: { name: r.planName }, shifts: r.shifts }}
          onChanged={refetch}
        />
      ),
    },
  ];
  return (
    <Modal open={Boolean(shift)} onClose={onClose} title={shift ? `${shift.name} · enrolled students` : ''} description={shift ? shiftTime(shift) : ''} size="xl">
      {error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : (
        <DataTable columns={columns} rows={rows} loading={loading} rowKey={(r) => r.membershipId} empty={<EmptyState icon={Users} title="No students in this shift" description="Students appear here once they enroll." />} />
      )}
    </Modal>
  );
}

function ShiftSeatsModal({ shift, onClose }) {
  const [from, setFrom] = useState(todayKey());
  const { data, loading, error, refetch } = useFetch(shift ? `/shifts/${shift._id}/seats` : null, { from }, { keepPrevious: false });
  const seats = data?.seats || [];
  const tone = { available: 'border-green-200 bg-green-50 text-green-800', booked: 'border-blue-200 bg-blue-50 text-blue-800', reserved: 'border-amber-200 bg-amber-50 text-amber-800', maintenance: 'border-slate-200 bg-slate-100 text-slate-500' };
  return (
    <Modal open={Boolean(shift)} onClose={onClose} title={shift ? `${shift.name} · seat map` : ''} description="Who holds each seat in this shift for the next 30 days" size="xl">
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Input label="From" type="date" value={from} min={todayKey()} onChange={(e) => e.target.value && setFrom(e.target.value)} className="w-44" />
        <div className="flex flex-wrap gap-2 text-xs">
          <Badge tone="green">Free</Badge>
          <Badge tone="blue">Booked in this shift</Badge>
          <Badge tone="amber">Reserved full-day</Badge>
          <Badge tone="slate">Unavailable</Badge>
        </div>
      </div>
      {error ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : loading && !seats.length ? (
        <PageLoader />
      ) : seats.length === 0 ? (
        <EmptyState icon={Armchair} title="No seats" description="Add seats in the Seats page to allocate them per shift." />
      ) : (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-8">
          {seats.map((s) => (
            <div key={s._id} className={`rounded-lg border p-2 text-center ${tone[s.state] || tone.maintenance}`} title={s.bookedByName ? `Booked by ${s.bookedByName}` : s.state}>
              <p className="text-sm font-semibold">{s.number}</p>
              <p className="truncate text-[11px]">{s.bookedByName || (s.state === 'available' ? 'Free' : s.state)}</p>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

// ---------------------------------------------------------------- shifts tab

function ShiftSettingsCard({ settings, onSaved }) {
  const toast = useToast();
  const { library, updateLibrary } = useAuth();
  const [values, setValues] = useState(settings);
  const [saving, setSaving] = useState(false);
  useEffect(() => setValues(settings), [settings]);
  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.put(`/libraries/${library._id}`, {
        settings: { allowMultipleShifts: values.allowMultipleShifts, enforceShiftTimings: values.enforceShiftTimings, shiftEntryGraceMinutes: Number(values.shiftEntryGraceMinutes) || 0 },
      });
      toast.success(data.message);
      updateLibrary(data.data);
      onSaved();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const dirty = JSON.stringify(values) !== JSON.stringify(settings);
  return (
    <Card title="Shift rules" description="Only the library owner can change these.">
      <div className="space-y-4">
        <Toggle label="Allow combined shifts" description="Students may book several non-overlapping shifts in one membership (e.g. Morning + Evening)." checked={values.allowMultipleShifts} onChange={(v) => setValues((s) => ({ ...s, allowMultipleShifts: v }))} />
        <Toggle label="Enforce shift timings at entry" description="Students can check in only during their shift (plus the grace period)." checked={values.enforceShiftTimings} onChange={(v) => setValues((s) => ({ ...s, enforceShiftTimings: v }))} />
        <Input label="Early entry grace (minutes)" type="number" min="0" max="120" value={values.shiftEntryGraceMinutes} onChange={(e) => setValues((s) => ({ ...s, shiftEntryGraceMinutes: e.target.value }))} className="max-w-xs" disabled={!values.enforceShiftTimings} />
        <Button size="sm" onClick={save} loading={saving} disabled={!dirty}>
          Save rules
        </Button>
      </div>
    </Card>
  );
}

const MONTH_OPTIONS = Array.from({ length: 36 }, (_, i) => ({ value: String(i + 1), label: `${i + 1} month${i ? 's' : ''}` }));
const activeDurations = (list) => (list || []).filter((d) => d.status === 'active').map((d) => ({ months: String(d.months), discountPercent: String(d.discountPercent || 0) }));

/**
 * Month options students and librarians choose from when enrolling ("how many months"). The price is
 * the shift's monthly price x months, less the option's discount.
 */
function DurationsCard({ durations, shifts, onSaved }) {
  const toast = useToast();
  const [rows, setRows] = useState(() => activeDurations(durations));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => setRows(activeDurations(durations)), [durations]);
  const setRow = (i, k, v) => setRows((list) => list.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const used = new Set(rows.map((r) => r.months));
  const addRow = () => {
    const next = MONTH_OPTIONS.find((o) => !used.has(o.value));
    if (next) setRows((list) => [...list, { months: next.value, discountPercent: '0' }]);
  };
  const sample = (shifts || []).find((sh) => sh.status === 'active');
  const save = async () => {
    setSaving(true);
    setError('');
    try {
      const { data } = await api.put('/shifts/durations', { durations: rows.map((r) => ({ months: Number(r.months), discountPercent: Number(r.discountPercent) || 0 })) });
      toast.success(data.message);
      onSaved();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  const dirty = JSON.stringify(rows) !== JSON.stringify(activeDurations(durations));
  const duplicate = used.size !== rows.length;
  return (
    <Card title="Membership durations" description="How many months a student can choose when enrolling, with an optional discount for longer stays. Only the library owner can change these." className="mt-4">
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i} className="flex max-w-md items-end gap-2">
            <Select label={i === 0 ? 'Months' : undefined} aria-label="Months" value={r.months} onChange={(e) => setRow(i, 'months', e.target.value)} options={MONTH_OPTIONS} className="flex-1" />
            <Input label={i === 0 ? 'Discount %' : undefined} aria-label="Discount percent" type="number" min="0" max="90" value={r.discountPercent} onChange={(e) => setRow(i, 'discountPercent', e.target.value)} className="w-24" />
            <Button size="sm" variant="ghost" icon={Trash2} className="text-danger" onClick={() => setRows((list) => list.filter((_, j) => j !== i))} disabled={rows.length === 1} aria-label={`Remove ${r.months} months`} />
          </div>
        ))}
        {duplicate && <p className="text-xs text-danger">Each number of months can be listed once.</p>}
        {error && <Alert tone="error">{error}</Alert>}
        {sample && rows.length > 0 && (
          <p className="text-xs text-slate-500">
            Example for {sample.name} ({formatCurrency(sample.price)}/month):{' '}
            {rows
              .map((r) => `${r.months} mo = ${formatCurrency(Math.round(sample.price * Number(r.months) * (1 - (Number(r.discountPercent) || 0) / 100)))}`)
              .join(', ')}
          </p>
        )}
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" icon={Plus} onClick={addRow} disabled={rows.length >= 12}>
            Add duration
          </Button>
          <Button size="sm" onClick={save} loading={saving} disabled={!dirty || duplicate || !rows.length}>
            Save durations
          </Button>
        </div>
      </div>
    </Card>
  );
}

function ShiftsTab({ body, loading, error, refetch }) {
  const toast = useToast();
  const [editing, setEditing] = useState(null); // shift | 'new' | null
  const [viewStudents, setViewStudents] = useState(null);
  const [viewSeats, setViewSeats] = useState(null);
  const [confirm, setConfirm] = useState(null); // { type: 'delete' | 'status', shift }
  const [busy, setBusy] = useState(false);
  const shifts = body?.shifts || [];

  const act = async () => {
    const { type, shift } = confirm;
    setBusy(true);
    try {
      const { data } = type === 'delete' ? await api.delete(`/shifts/${shift._id}`) : await api.patch(`/shifts/${shift._id}/status`, { status: shift.status === 'active' ? 'inactive' : 'active' });
      toast.success(data.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  if (error && !body) return <ErrorState message={error} onRetry={refetch} />;
  if (loading && !body) return <PageLoader />;

  return (
    <div className="grid gap-5 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        <div className="flex items-center justify-between">
          <p className="text-sm text-slate-500">
            {shifts.length} shift{shifts.length === 1 ? '' : 's'} · availability shown for today
          </p>
          <Button icon={Plus} onClick={() => setEditing('new')}>
            New shift
          </Button>
        </div>
        {shifts.length === 0 ? (
          <Card>
            <EmptyState
              icon={CalendarClock}
              title="No shifts yet"
              description="Create shifts such as Morning (6 AM - 12 PM) or Evening (4 PM - 10 PM). Until then, memberships cover the whole day as before."
              action={
                <Button icon={Plus} onClick={() => setEditing('new')}>
                  Create first shift
                </Button>
              }
            />
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {shifts.map((s) => {
              const used = s.capacity ? Math.min(100, Math.round((s.enrolled / s.capacity) * 100)) : 0;
              return (
                <Card key={s._id} className={s.status === 'inactive' ? 'opacity-75' : ''}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold text-slate-900">{s.name}</h3>
                      <p className="mt-0.5 flex items-center gap-1 text-sm text-slate-600">
                        <Clock className="size-3.5" aria-hidden /> {shiftTime(s)}
                      </p>
                    </div>
                    <Badge tone={s.status === 'active' ? 'green' : 'slate'} dot>
                      {s.status === 'active' ? 'Active' : 'Inactive'}
                    </Badge>
                  </div>
                  {s.description && <p className="mt-2 text-xs text-slate-500">{s.description}</p>}
                  <div className="mt-3 grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-lg bg-slate-50 p-2">
                      <p className="text-xs text-slate-500">Price / month</p>
                      <p className="font-semibold text-slate-900">{formatCurrency(s.price)}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2">
                      <p className="text-xs text-slate-500">Enrolled</p>
                      <p className="font-semibold text-slate-900">
                        {s.enrolled}/{s.capacity}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2">
                      <p className="text-xs text-slate-500">Seats free</p>
                      <p className="font-semibold text-slate-900">{s.seatsTotal ? `${s.seatsAvailable}/${s.seatsTotal}` : '-'}</p>
                    </div>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-label={`${used}% of capacity used`}>
                    <div className={`h-full rounded-full ${used >= 100 ? 'bg-danger' : used >= 80 ? 'bg-amber-500' : 'bg-primary'}`} style={{ width: `${used}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    {s.members.active} active · {s.members.upcoming} upcoming · {s.members.pending} pending{s.members.suspended ? ` · ${s.members.suspended} suspended` : ''} · {s.today.present} visited today
                  </p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <Button size="xs" variant="secondary" icon={Users} onClick={() => setViewStudents(s)}>
                      Students
                    </Button>
                    <Button size="xs" variant="secondary" icon={Armchair} onClick={() => setViewSeats(s)}>
                      Seats
                    </Button>
                    <Button size="xs" variant="ghost" icon={Pencil} onClick={() => setEditing(s)}>
                      Edit
                    </Button>
                    <Button size="xs" variant="ghost" icon={Power} onClick={() => setConfirm({ type: 'status', shift: s })}>
                      {s.status === 'active' ? 'Deactivate' : 'Activate'}
                    </Button>
                    <Button size="xs" variant="ghost" icon={Trash2} className="text-danger" onClick={() => setConfirm({ type: 'delete', shift: s })}>
                      Delete
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
        {body?.durations && <DurationsCard durations={body.durations} shifts={shifts} onSaved={refetch} />}
      </div>
      <div className="space-y-4">
        {body?.settings && <ShiftSettingsCard settings={body.settings} onSaved={refetch} />}
        <Card title="How shifts work">
          <ul className="list-disc space-y-1.5 pl-4 text-xs text-slate-600">
            <li>Students pick a shift and how many months; the price is the monthly price x months, less any discount.</li>
            <li>A seat can be booked by different students in shifts that do not overlap.</li>
            <li>Capacity limits how many students can hold the shift at the same time.</li>
            <li>Inactive shifts stay with current students but cannot be chosen for new enrollments.</li>
            <li>A shift with students or pending requests cannot be deleted; deactivate it instead.</li>
          </ul>
        </Card>
      </div>

      <ShiftFormModal open={Boolean(editing)} shift={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refetch} />
      <ShiftStudentsModal shift={viewStudents} onClose={() => setViewStudents(null)} />
      <ShiftSeatsModal shift={viewSeats} onClose={() => setViewSeats(null)} />
      <ConfirmDialog
        open={Boolean(confirm)}
        onClose={() => setConfirm(null)}
        onConfirm={act}
        loading={busy}
        tone={confirm?.type === 'delete' || confirm?.shift.status === 'active' ? 'danger' : 'primary'}
        title={confirm?.type === 'delete' ? `Delete ${confirm?.shift.name}?` : confirm?.shift.status === 'active' ? `Deactivate ${confirm?.shift.name}?` : `Activate ${confirm?.shift.name}?`}
        message={
          confirm?.type === 'delete'
            ? 'This cannot be undone. Only shifts that no student has used can be deleted.'
            : confirm?.shift.status === 'active'
              ? 'Students can no longer enroll or move into this shift. Current students keep their bookings until expiry.'
              : 'Students will be able to enroll in this shift again.'
        }
        confirmLabel={confirm?.type === 'delete' ? 'Delete' : confirm?.shift.status === 'active' ? 'Deactivate' : 'Activate'}
      />
    </div>
  );
}

// ---------------------------------------------------------------- attendance tab

function AttendanceTab({ shifts }) {
  const toast = useToast();
  const [date, setDate] = useState(todayKey());
  const [shift, setShift] = useState('');
  const [search, setSearch] = useState('');
  const term = useDebounce(search);
  const [busyId, setBusyId] = useState(null);
  const params = { date, shift: shift || undefined, search: term || undefined };
  const { data: attendance, loading, error, refetch } = useFetch('/attendance/shifts', params);
  const data = attendance?.shifts;
  const isToday = date === todayKey();

  const mark = async (action, row, shiftId) => {
    setBusyId(`${row.student._id}:${shiftId}`);
    try {
      const { data: res } = await api.post(`/attendance/${action}`, { studentId: row.student._id, ...(action === 'check-in' ? { shiftId } : {}) });
      toast.success(res.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const columns = (shiftId) => [
    {
      key: 'student',
      header: 'Student',
      render: (r) => (
        <div className="flex items-center gap-2">
          <Avatar src={r.student.avatar} name={r.student.name} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{r.student.name || 'Unknown'}</p>
            <p className="text-xs text-slate-500">
              {r.student.membershipId || r.student.memberNo}
              {r.notEnrolled ? ' · not enrolled in this shift' : ''}
            </p>
          </div>
        </div>
      ),
    },
    { key: 'seat', header: 'Seat', render: (r) => r.seatNumber || '-' },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    { key: 'in', header: 'In', render: (r) => (r.checkIn ? formatTime(r.checkIn) : '-') },
    { key: 'out', header: 'Out', render: (r) => (r.checkOut && r.status !== 'present' ? formatTime(r.checkOut) : '-') },
    { key: 'duration', header: 'Time', render: (r) => (r.durationMinutes ? formatMinutes(r.durationMinutes) : '-') },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (r) =>
        !isToday ? null : r.status === 'present' ? (
          <Button size="xs" variant="secondary" icon={LogOut} loading={busyId === `${r.student._id}:${shiftId}`} onClick={() => mark('check-out', r, shiftId)}>
            Check out
          </Button>
        ) : (
          !r.notEnrolled &&
          ['active'].includes(r.membershipStatus) && (
            <Button size="xs" icon={LogIn} loading={busyId === `${r.student._id}:${shiftId}`} onClick={() => mark('check-in', r, shiftId)}>
              {r.status === 'left' ? 'Re-enter' : 'Check in'}
            </Button>
          )
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <Input label="Date" type="date" value={date} max={todayKey()} onChange={(e) => e.target.value && setDate(e.target.value)} className="w-44" />
          <Select label="Shift" value={shift} onChange={(e) => setShift(e.target.value)} options={[{ value: '', label: 'All shifts' }, ...shifts.map((s) => ({ value: s._id, label: `${s.name} (${shiftTime(s)})` }))]} className="w-64" />
          <Input label="Search" icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, membership ID or mobile" className="w-72" />
          <div className="ml-auto flex gap-2">
            <Button variant="secondary" size="sm" icon={RefreshCw} onClick={refetch}>
              Refresh
            </Button>
            <ExportButtons url="/attendance/shifts" params={params} filename={`shift-attendance-${date}`} />
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">QR scans at the entry desk are recorded against the student&apos;s current shift automatically.</p>
      </Card>
      {error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : loading && !data ? (
        <PageLoader />
      ) : !data?.length ? (
        <Card>
          <EmptyState icon={CalendarClock} title="No shifts" description="Create shifts to track attendance shift-wise." />
        </Card>
      ) : (
        data.map((group) => (
          <Card
            key={group.shift._id}
            title={`${group.shift.name} · ${group.shift.timeText}`}
            description={`${group.present} of ${group.enrolled} present · ${group.inside} inside now · ${group.absent} absent`}
            flush
          >
            <DataTable
              columns={columns(group.shift._id)}
              rows={group.rows}
              loading={loading}
              rowKey={(r) => String(r.student._id)}
              empty={<p className="p-4 text-center text-sm text-slate-500">{term ? 'No matching students in this shift.' : 'No students enrolled in this shift on this date.'}</p>}
            />
          </Card>
        ))
      )}
    </div>
  );
}

// ---------------------------------------------------------------- requests tab

function ApproveDialog({ request, onClose, onDone }) {
  const toast = useToast();
  const [seatId, setSeatId] = useState();
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    setSeatId(request?.preferredSeat ? String(request.preferredSeat) : undefined);
    setNote('');
  }, [request]);
  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.post(`/shifts/requests/${request._id}/approve`, { seatId, note: note || undefined });
      toast.success(data.message);
      onDone();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={Boolean(request)}
      onClose={onClose}
      title="Approve shift change"
      description={request ? `${request.student?.name}: ${request.fromShiftName || 'No shift'} → ${request.toShiftName}` : ''}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="success" onClick={save} loading={saving}>
            Approve
          </Button>
        </>
      }
    >
      {request && (
        <div className="space-y-4">
          {request.availability && !request.availability.isAvailable && <Alert tone="warning">The {request.toShiftName} shift looks full for this period. Approving will fail unless a place frees up.</Alert>}
          <ShiftSeatSelect shift={{ name: request.toShiftName }} url={`/shifts/${request.toShift}/seats`} params={{ membershipId: request.membership?._id }} value={seatId} onChange={setSeatId} label={`Seat in ${request.toShiftName}`} />
          <Textarea label="Note to student (optional)" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={300} />
          <p className="text-xs text-slate-500">The old shift seat is released and the new booking runs until the membership ends. Collect any price difference from the Memberships page.</p>
        </div>
      )}
    </Modal>
  );
}

function RequestsTab({ onChanged }) {
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const { data, pagination, loading, error, refetch } = useFetch('/shifts/requests', { status, page });
  const [approving, setApproving] = useState(null);
  const [rejecting, setRejecting] = useState(null);
  const [busy, setBusy] = useState(false);
  const done = () => {
    refetch();
    onChanged();
  };
  const reject = async (reason) => {
    setBusy(true);
    try {
      const { data: res } = await api.post(`/shifts/requests/${rejecting._id}/reject`, { reason });
      toast.success(res.message);
      done();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setRejecting(null);
    }
  };
  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (r) => (
        <div className="flex items-center gap-2">
          <Avatar src={r.student?.avatar} name={r.student?.name} size="sm" />
          <div className="min-w-0">
            <p className="truncate font-medium text-slate-900">{r.student?.name}</p>
            <p className="text-xs text-slate-500">{r.student?.mobile}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'change',
      header: 'Change',
      render: (r) => (
        <div>
          <p className="text-sm">
            {r.fromShiftName || 'No shift'} → <span className="font-medium">{r.toShiftName}</span>
          </p>
          {r.toShiftTime && <p className="text-xs text-slate-500">{r.toShiftTime}</p>}
        </div>
      ),
    },
    { key: 'reason', header: 'Reason', render: (r) => <p className="max-w-xs text-sm text-slate-700">{r.reason}</p> },
    {
      key: 'availability',
      header: 'Availability',
      render: (r) =>
        r.status !== 'pending' ? (
          r.assignedSeatNumber ? `Seat ${r.assignedSeatNumber}` : r.reviewNote || '-'
        ) : r.availability ? (
          r.availability.isAvailable ? (
            <Badge tone="green">{r.availability.capacityLeft} place(s) left</Badge>
          ) : (
            <Badge tone="red">Full</Badge>
          )
        ) : (
          '-'
        ),
    },
    { key: 'date', header: 'Requested', render: (r) => formatDateTime(r.createdAt) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge status={r.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (r) =>
        r.status === 'pending' && (
          <div className="flex justify-end gap-1.5">
            <Button size="xs" variant="success" icon={CheckCircle2} onClick={() => setApproving(r)}>
              Approve
            </Button>
            <Button size="xs" variant="danger-outline" icon={XCircle} onClick={() => setRejecting(r)}>
              Reject
            </Button>
          </div>
        ),
    },
  ];
  return (
    <Card flush>
      <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 p-4">
        <Select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          options={[
            { value: 'pending', label: 'Pending' },
            { value: 'approved', label: 'Approved' },
            { value: 'rejected', label: 'Rejected' },
            { value: 'cancelled', label: 'Cancelled' },
            { value: 'all', label: 'All requests' },
          ]}
          className="w-48"
          aria-label="Request status"
        />
      </div>
      {error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : (
        <DataTable columns={columns} rows={data || []} loading={loading} minWidth={900} empty={<EmptyState icon={RefreshCw} title="No shift change requests" description="Requests from students appear here." />} />
      )}
      <Pagination pagination={pagination} onPageChange={setPage} />
      <ApproveDialog request={approving} onClose={() => setApproving(null)} onDone={done} />
      <ConfirmDialog
        open={Boolean(rejecting)}
        onClose={() => setRejecting(null)}
        onConfirm={reject}
        loading={busy}
        tone="danger"
        title="Reject this request?"
        message={rejecting ? `${rejecting.student?.name} stays in their current shift.` : ''}
        reasonLabel="Reason (sent to the student)"
        reasonRequired
        confirmLabel="Reject"
      />
    </Card>
  );
}

// ---------------------------------------------------------------- analytics tab

function AnalyticsTab({ shifts }) {
  const [range, setRange] = useState(() => ({ preset: 'month', ...rangeFor('month') }));
  const [shift, setShift] = useState('');
  const [status, setStatus] = useState('all');
  const { data, loading, error, refetch } = useFetch('/shifts/stats', { from: range.from, to: range.to, shift: shift || undefined, status });
  const t = data?.totals;
  const rows = data?.shifts || [];
  const chartRows = useMemo(() => rows.map((s) => ({ name: s.name, students: status === 'all' ? s.enrolledStudents : s.matching, revenue: s.revenue, present: s.todayPresent, utilization: s.utilization })), [rows, status]);
  const columns = [
    {
      key: 'name',
      header: 'Shift',
      render: (s) => (
        <div>
          <p className="font-medium text-slate-900">{s.name}</p>
          <p className="text-xs text-slate-500">{s.timeText}</p>
        </div>
      ),
    },
    { key: 'status', header: 'Status', render: (s) => <Badge tone={s.status === 'active' ? 'green' : 'slate'}>{s.status === 'active' ? 'Active' : 'Inactive'}</Badge> },
    { key: 'students', header: 'Students', render: (s) => s.enrolledStudents },
    { key: 'members', header: 'Active / upcoming / pending / expired', render: (s) => `${s.memberships.active} / ${s.memberships.upcoming} / ${s.memberships.pending} / ${s.memberships.expired}` },
    { key: 'capacity', header: 'Capacity used', render: (s) => `${s.enrolled}/${s.capacity} (${s.utilization}%)` },
    { key: 'seats', header: 'Seats booked / free', render: (s) => (s.seatsTotal ? `${s.seatsBooked} / ${s.seatsAvailable}` : '-') },
    { key: 'today', header: 'Today', render: (s) => `${s.todayPresent} present` },
    { key: 'revenue', header: 'Revenue', render: (s) => formatCurrency(s.revenue) },
  ];
  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <DateRangeFilter value={range} onChange={setRange} presets={['7d', '30d', 'month', 'lastMonth']} />
          <Select value={shift} onChange={(e) => setShift(e.target.value)} options={[{ value: '', label: 'All shifts' }, ...shifts.map((s) => ({ value: s._id, label: s.name }))]} className="w-48" aria-label="Shift" />
          <Select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            options={[
              { value: 'all', label: 'All statuses' },
              { value: 'active', label: 'Active' },
              { value: 'upcoming', label: 'Upcoming' },
              { value: 'pending', label: 'Pending payment' },
              { value: 'suspended', label: 'Suspended' },
              { value: 'expired', label: 'Expired' },
            ]}
            className="w-44"
            aria-label="Membership status"
          />
        </div>
      </Card>
      {error && !data ? (
        <ErrorState message={error} onRetry={refetch} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Shifts" value={t ? `${t.activeShifts} active / ${t.shifts}` : ''} icon={CalendarClock} loading={loading && !t} />
            <StatCard label="Students in shifts" value={t?.enrolledStudents ?? ''} icon={Users} tone="violet" loading={loading && !t} hint={t ? `${t.activeMemberships} active memberships` : undefined} />
            <StatCard label="Seats booked today" value={t ? `${t.occupiedSeats}` : ''} icon={Armchair} tone="amber" loading={loading && !t} hint={t ? `${t.availableSeats} free across shifts` : undefined} />
            <StatCard label="Shift revenue" value={t ? formatCurrency(t.revenue) : ''} icon={IndianRupee} tone="green" loading={loading && !t} hint={t ? `${t.todayAttendance} visits today · ${t.pendingRequests} pending requests` : undefined} />
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={status === 'all' ? 'Students per shift' : `Students per shift (${status})`}>
              {rows.length ? <ColumnChart data={chartRows} xKey="name" yKey="students" seriesName="Students" /> : <EmptyState title="No data" />}
            </Card>
            <Card title="Revenue per shift" description={`${formatDate(range.from)} - ${formatDate(range.to)}`}>
              {rows.length ? <ColumnChart data={chartRows} xKey="name" yKey="revenue" seriesName="Revenue" valueFormatter={(v) => formatCurrency(v)} yTickFormatter={(v) => formatCurrency(v)} /> : <EmptyState title="No data" />}
            </Card>
            <Card title="Capacity utilization (%)">{rows.length ? <ColumnChart data={chartRows} xKey="name" yKey="utilization" seriesName="Utilization" valueFormatter={(v) => `${v}%`} /> : <EmptyState title="No data" />}</Card>
            <Card title="Attendance today">{rows.length ? <ColumnChart data={chartRows} xKey="name" yKey="present" seriesName="Present" /> : <EmptyState title="No data" />}</Card>
          </div>
          <Card title="Shift breakdown" flush>
            <DataTable columns={columns} rows={rows} loading={loading} minWidth={900} empty={<EmptyState icon={CalendarClock} title="No shifts" />} />
          </Card>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- page

const TABS = ['shifts', 'requests', 'analytics'];

export default function Shifts() {
  const [params, setParams] = useSearchParams();
  const list = useFetch('/shifts');
  const shifts = list.data?.shifts || [];
  // Attendance is no longer a tab here: the dashboard's Attendance button opens
  // ?tab=attendance, which shows only the shift-wise attendance view.
  if (params.get('tab') === 'attendance') {
    return (
      <>
        <PageHeader
          title="Attendance"
          description="Shift-wise attendance for the day. Check students in or out and export the list."
          actions={
            <>
              <Link to="/librarian/attendance" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                <QrCode className="size-4" /> QR scan
              </Link>
              <Link to="/librarian/attendance?view=fingerprint" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50">
                <Fingerprint className="size-4" /> Fingerprint
              </Link>
            </>
          }
        />
        <AttendanceTab shifts={shifts} />
      </>
    );
  }
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'shifts';
  return (
    <>
      <PageHeader title="Shift Management" description="Create shifts with a monthly price, choose the month options students can buy, allocate seats, and handle shift change requests." />
      <Tabs
        value={tab}
        onChange={(t) => setParams({ tab: t }, { replace: true })}
        tabs={[
          { key: 'shifts', label: 'Shifts', count: shifts.length || undefined },
          { key: 'requests', label: 'Change requests', count: list.data?.pendingRequests || undefined },
          { key: 'analytics', label: 'Analytics' },
        ]}
      />
      {tab === 'shifts' && <ShiftsTab body={list.data} loading={list.loading} error={list.error} refetch={list.refetch} />}
      {tab === 'requests' && <RequestsTab onChanged={list.refetch} />}
      {tab === 'analytics' && <AnalyticsTab shifts={shifts} />}
    </>
  );
}
