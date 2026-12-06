import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { IdCard, Pencil, Plus, Search } from 'lucide-react';
import api, { getErrorMessage, getFieldErrors } from '../../services/api.js';
import { useDebounce, useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { ConfirmPaymentDialog, MembershipDialog } from '../../components/BillingDialogs.jsx';
import { MembershipActions } from '../../components/MembershipShiftDialogs.jsx';
import {
  Badge,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ExportButtons,
  Input,
  Modal,
  PageHeader,
  Pagination,
  Select,
  StatusBadge,
  Tabs,
  Textarea,
} from '../../components/ui/index.js';
import { capitalize, durationLabel, formatClock, formatCurrency, formatDate, paymentDisplayStatus } from '../../utils/format.js';
import { PLAN_PRESETS } from '../../utils/constants.js';

const toDateInput = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');

function PlanDialog({ open, plan, onClose, onSaved }) {
  const toast = useToast();
  const blank = { name: '', durationDays: '30', price: '', description: '', seatType: 'flexible', fullDay: true, startTime: '06:00', endTime: '14:00', validFrom: '', validUntil: '', status: 'active', benefits: '' };
  const [form, setForm] = useState(blank);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setForm(
      plan
        ? {
            name: plan.name,
            durationDays: String(plan.durationDays),
            price: String(plan.price),
            description: plan.description || '',
            seatType: plan.seatType,
            fullDay: plan.accessRules?.fullDay !== false,
            startTime: plan.accessRules?.startTime || '06:00',
            endTime: plan.accessRules?.endTime || '14:00',
            validFrom: toDateInput(plan.validFrom),
            validUntil: toDateInput(plan.validUntil),
            status: plan.status,
            benefits: (plan.benefits || []).join('\n'),
          }
        : blank,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, plan]);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    const body = {
      name: form.name,
      durationDays: Number(form.durationDays),
      price: Number(form.price),
      description: form.description,
      seatType: form.seatType,
      accessRules: { fullDay: form.fullDay, ...(form.fullDay ? {} : { startTime: form.startTime, endTime: form.endTime }) },
      validFrom: form.validFrom || '',
      validUntil: form.validUntil || '',
      status: form.status,
      benefits: form.benefits
        .split('\n')
        .map((b) => b.trim())
        .filter(Boolean),
    };
    try {
      const { data } = plan ? await api.put(`/memberships/plans/${plan._id}`, body) : await api.post('/memberships/plans', body);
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
      title={plan ? `Edit ${plan.name}` : 'New membership plan'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="plan-form" loading={saving}>
            Save plan
          </Button>
        </>
      }
    >
      <form id="plan-form" onSubmit={submit} className="space-y-4">
        {!plan && (
          <div>
            <p className="label">Start from a preset</p>
            <div className="flex flex-wrap gap-2">
              {PLAN_PRESETS.map((p) => (
                <button key={p.name} type="button" onClick={() => setForm((f) => ({ ...f, name: p.name, durationDays: String(p.durationDays) }))} className="rounded-full border border-slate-200 px-3 py-1 text-xs font-medium text-slate-600 hover:border-primary hover:text-primary">
                  {p.name} · {durationLabel(p.durationDays)}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Plan name" value={form.name} onChange={(e) => set('name', e.target.value)} error={errors.name} required className="sm:col-span-3" maxLength={80} />
          <Input label="Duration (days)" type="number" min="1" max="1095" value={form.durationDays} onChange={(e) => set('durationDays', e.target.value)} error={errors.durationDays} required />
          <Input label="Price (₹)" type="number" min="0" value={form.price} onChange={(e) => set('price', e.target.value)} error={errors.price} required />
          <Select
            label="Seat allocation"
            value={form.seatType}
            onChange={(e) => set('seatType', e.target.value)}
            options={[
              { value: 'flexible', label: 'Flexible (any free seat)' },
              { value: 'fixed', label: 'Fixed (reserved seat)' },
            ]}
          />
        </div>
        <Textarea label="Description" value={form.description} onChange={(e) => set('description', e.target.value)} rows={2} maxLength={1000} />
        <Textarea
          label="Benefits (optional)"
          hint="One per line, up to 15 (e.g. AC hall, Wi-Fi, Locker). Shown to students when they choose a plan."
          value={form.benefits}
          onChange={(e) => set('benefits', e.target.value)}
          rows={3}
          error={errors.benefits || Object.entries(errors).find(([k]) => k.startsWith('benefits['))?.[1]}
        />
        <div className="rounded-lg border border-slate-200 p-4">
          <Checkbox label="Full-day access" description="Untick for shift plans (e.g. morning only). Entry is blocked outside these hours." checked={form.fullDay} onChange={(e) => set('fullDay', e.target.checked)} />
          {!form.fullDay && (
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Input label="Entry from" type="time" value={form.startTime} onChange={(e) => set('startTime', e.target.value)} error={errors['accessRules.startTime']} />
              <Input label="Entry until" type="time" value={form.endTime} onChange={(e) => set('endTime', e.target.value)} error={errors['accessRules.endTime'] || errors.accessRules} />
            </div>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Sell from (optional)" type="date" value={form.validFrom} onChange={(e) => set('validFrom', e.target.value)} error={errors.validFrom} />
          <Input label="Sell until (optional)" type="date" value={form.validUntil} onChange={(e) => set('validUntil', e.target.value)} error={errors.validUntil} />
          <Select
            label="Status"
            value={form.status}
            onChange={(e) => set('status', e.target.value)}
            options={[
              { value: 'active', label: 'Active' },
              { value: 'inactive', label: 'Inactive (hidden)' },
            ]}
          />
        </div>
        <p className="text-xs text-slate-500">Editing or deactivating a plan never changes existing memberships - they keep the price and duration they were bought with.</p>
      </form>
    </Modal>
  );
}

function PlansTab() {
  const toast = useToast();
  const { data, loading, refetch } = useFetch('/memberships/plans');
  const [editing, setEditing] = useState(undefined);
  const toggle = async (plan) => {
    try {
      const { data: res } = await api.put(`/memberships/plans/${plan._id}`, { status: plan.status === 'active' ? 'inactive' : 'active' });
      toast.success(res.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  const plans = data || [];
  return (
    <>
      <div className="mb-4 flex justify-end">
        <Button icon={Plus} onClick={() => setEditing(null)}>
          New plan
        </Button>
      </div>
      {loading && !data ? (
        <div className="h-40 animate-pulse rounded-xl bg-slate-100" />
      ) : plans.length === 0 ? (
        <Card>
          <EmptyState icon={IdCard} title="No plans yet" description="Create daily, weekly, monthly or custom plans. Students see active plans on your library page." action={<Button icon={Plus} onClick={() => setEditing(null)}>Create first plan</Button>} />
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => (
            <div key={p._id} className={`card p-5 ${p.status === 'inactive' ? 'opacity-70' : ''}`}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-semibold text-slate-900">{p.name}</p>
                  <p className="text-sm text-slate-500">{durationLabel(p.durationDays)}</p>
                </div>
                <StatusBadge status={p.status} />
              </div>
              <p className="mt-3 text-2xl font-semibold text-slate-900">{formatCurrency(p.price)}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Badge tone={p.seatType === 'fixed' ? 'amber' : 'blue'}>{p.seatType === 'fixed' ? 'Fixed seat' : 'Flexible seat'}</Badge>
                <Badge>{p.accessRules?.fullDay === false ? `${formatClock(p.accessRules.startTime)} - ${formatClock(p.accessRules.endTime)}` : 'Full day'}</Badge>
                {(p.validFrom || p.validUntil) && <Badge tone="violet">{p.validUntil ? `Until ${formatDate(p.validUntil)}` : `From ${formatDate(p.validFrom)}`}</Badge>}
              </div>
              {p.description && <p className="mt-3 line-clamp-2 text-sm text-slate-600">{p.description}</p>}
              {p.benefits?.length > 0 && (
                <ul className="mt-3 list-inside list-disc space-y-0.5 text-sm text-slate-600">
                  {p.benefits.slice(0, 5).map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                  {p.benefits.length > 5 && <li className="list-none text-xs text-slate-500">+{p.benefits.length - 5} more</li>}
                </ul>
              )}
              <p className="mt-3 text-xs text-slate-500">{p.activeMembers} active member(s)</p>
              <div className="mt-4 flex gap-2">
                <Button size="sm" variant="secondary" icon={Pencil} onClick={() => setEditing(p)}>
                  Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => toggle(p)}>
                  {p.status === 'active' ? 'Deactivate' : 'Activate'}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}
      <PlanDialog open={editing !== undefined} plan={editing} onClose={() => setEditing(undefined)} onSaved={refetch} />
    </>
  );
}

const STATUS_FILTERS = [
  { value: 'active', label: 'Active now' },
  { value: 'expiring', label: 'Expiring in 7 days' },
  { value: 'upcoming', label: 'Starting later' },
  { value: 'suspended', label: 'Suspended' },
  { value: 'expired', label: 'Expired' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: '', label: 'All' },
];

function MembershipsTab() {
  const [status, setStatus] = useState('active');
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search);
  const [page, setPage] = useState(1);
  const [renewing, setRenewing] = useState(null);
  const [shift, setShift] = useState('');
  const shiftList = useFetch('/shifts');
  const shifts = shiftList.data?.shifts || [];
  useEffect(() => setPage(1), [status, debounced, shift]);
  const params = { status: status || undefined, search: debounced || undefined, shift: shift || undefined };
  const { data, pagination, loading, refetch } = useFetch('/memberships', { ...params, page, limit: 20 });
  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (m) => (
        <Link to={`/librarian/students/${m.student?._id}`} className="font-medium text-slate-900 hover:text-primary">
          {m.student?.name} <span className="text-xs font-normal text-slate-500">#{m.student?.memberNo}</span>
        </Link>
      ),
    },
    { key: 'plan', header: 'Plan', render: (m) => m.planSnapshot?.name },
    { key: 'type', header: 'Type', render: (m) => capitalize(m.type) },
    {
      key: 'shift',
      header: 'Shift / seat',
      render: (m) =>
        m.shifts?.length ? (
          <div className="space-y-0.5">
            {m.shifts.map((s) => (
              <p key={String(s.shift)} className="text-sm">
                {s.name}
                <span className="text-xs text-slate-500">{s.seatNumber ? ` · seat ${s.seatNumber}` : ' · no seat'}</span>
              </p>
            ))}
          </div>
        ) : (
          <span className="text-xs text-slate-500">Whole day</span>
        ),
    },
    { key: 'start', header: 'Start', render: (m) => formatDate(m.startDate) },
    { key: 'end', header: 'End', render: (m) => formatDate(m.endDate) },
    { key: 'amount', header: 'Amount', render: (m) => formatCurrency(m.amount) },
    { key: 'payment', header: 'Payment', render: (m) => (m.payment ? <StatusBadge status={paymentDisplayStatus(m.payment)} /> : '-') },
    { key: 'status', header: 'Status', render: (m) => <StatusBadge status={m.status} /> },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (m) => <MembershipActions membership={m} onChanged={refetch} onRenew={() => setRenewing({ ...m.student, membership: { plan: m.plan } })} />,
    },
  ];
  return (
    <Card flush>
      <div className="flex flex-col gap-3 border-b border-slate-100 p-4 md:flex-row md:items-center">
        <Input icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, membership ID or mobile" aria-label="Search memberships" className="flex-1" />
        <Select value={status} onChange={(e) => setStatus(e.target.value)} options={STATUS_FILTERS} aria-label="Status" className="md:w-52" />
        {shifts.length > 0 && <Select value={shift} onChange={(e) => setShift(e.target.value)} options={[{ value: '', label: 'All shifts' }, ...shifts.map((s) => ({ value: s._id, label: s.name }))]} aria-label="Shift" className="md:w-44" />}
        <ExportButtons url="/memberships" params={params} filename="memberships" />
      </div>
      <DataTable columns={columns} rows={data || []} loading={loading} minWidth={1050} empty={<EmptyState icon={IdCard} title="No memberships in this view" />} />
      <Pagination pagination={pagination} onPageChange={setPage} />
      <MembershipDialog open={Boolean(renewing)} mode="renew" student={renewing} onClose={() => setRenewing(null)} onDone={refetch} />
    </Card>
  );
}

function RequestsTab() {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const { data, pagination, loading, refetch } = useFetch('/memberships', { status: 'pending', page, limit: 20 });
  const [confirming, setConfirming] = useState(null);
  const [declining, setDeclining] = useState(null);
  const [busy, setBusy] = useState(false);
  const decline = async (reason) => {
    setBusy(true);
    try {
      const { data: res } = await api.post(`/memberships/${declining._id}/cancel`, { reason });
      toast.success(res.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setDeclining(null);
    }
  };
  const columns = [
    { key: 'student', header: 'Student', render: (m) => <Link to={`/librarian/students/${m.student?._id}`} className="font-medium text-slate-900 hover:text-primary">{m.student?.name}</Link> },
    { key: 'mobile', header: 'Mobile', render: (m) => m.student?.mobile },
    { key: 'plan', header: 'Plan', render: (m) => `${m.planSnapshot?.name} · ${durationLabel(m.planSnapshot?.durationDays)}` },
    { key: 'amount', header: 'Amount', render: (m) => formatCurrency(m.amount) },
    {
      key: 'method',
      header: 'Payment',
      render: (m) => (
        <div>
          <span>{(m.payment?.method || '').toUpperCase()}</span>
          {m.payment && <span className="ml-2"><StatusBadge status={paymentDisplayStatus(m.payment)} /></span>}
          {m.payment?.utr && <p className="font-mono text-xs text-slate-500">UTR {m.payment.utr}</p>}
        </div>
      ),
    },
    { key: 'requested', header: 'Requested', render: (m) => formatDate(m.createdAt) },
    {
      key: 'actions',
      header: '',
      render: (m) => (
        <div className="flex justify-end gap-1">
          {m.payment?.method === 'upi' && m.payment?.verification?.status === 'submitted' && (
            <Button as={Link} size="xs" variant="success" to={`/librarian/payments/verification?payment=${m.payment._id}`}>
              Verify UTR
            </Button>
          )}
          {m.payment && m.payment.method !== 'online' && !(m.payment.method === 'upi' && m.payment.verification?.status === 'submitted') && (
            <Button size="xs" variant="success" onClick={() => setConfirming({ ...m.payment, student: m.student, description: m.planSnapshot?.name })}>
              Confirm payment
            </Button>
          )}
          <Button size="xs" variant="danger-outline" onClick={() => setDeclining(m)}>
            Decline
          </Button>
        </div>
      ),
    },
  ];
  return (
    <Card flush description="Students who chose a plan online. Cash requests are activated when you confirm the payment; UPI requests after you verify the UTR. Submitting a UTR never activates a plan on its own.">
      <DataTable columns={columns} rows={data || []} loading={loading} minWidth={860} empty={<EmptyState icon={IdCard} title="No pending requests" />} />
      <Pagination pagination={pagination} onPageChange={setPage} />
      <ConfirmPaymentDialog open={Boolean(confirming)} payment={confirming} onClose={() => setConfirming(null)} onDone={refetch} />
      <ConfirmDialog open={Boolean(declining)} onClose={() => setDeclining(null)} onConfirm={decline} loading={busy} tone="danger" title="Decline this request?" message="Any payment submitted for it stays on record. Record a refund separately if money was received." reasonLabel="Reason (sent to the student)" reasonRequired confirmLabel="Decline" />
    </Card>
  );
}

export default function Memberships() {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'plans';
  return (
    <>
      <PageHeader title="Memberships" description="Plans, active memberships, renewals and student requests." />
      <Tabs
        value={tab}
        onChange={(t) => setParams({ tab: t }, { replace: true })}
        tabs={[
          { key: 'plans', label: 'Plans' },
          { key: 'memberships', label: 'Student memberships' },
          { key: 'requests', label: 'Requests' },
        ]}
      />
      {tab === 'plans' && <PlansTab />}
      {tab === 'memberships' && <MembershipsTab />}
      {tab === 'requests' && <RequestsTab />}
    </>
  );
}
