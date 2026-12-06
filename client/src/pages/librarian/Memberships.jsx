import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { IdCard, Search } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { useDebounce, useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { ConfirmPaymentDialog, MembershipDialog } from '../../components/BillingDialogs.jsx';
import { MembershipActions } from '../../components/MembershipShiftDialogs.jsx';
import { Button, Card, ConfirmDialog, DataTable, EmptyState, ExportButtons, Input, PageHeader, Pagination, Select, StatusBadge, Tabs } from '../../components/ui/index.js';
import { capitalize, durationLabel, formatCurrency, formatDate, paymentDisplayStatus } from '../../utils/format.js';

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
      render: (m) => <MembershipActions membership={m} onChanged={refetch} onRenew={() => setRenewing({ ...m.student, membership: { plan: m.plan, shifts: m.shifts || [] } })} />,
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
  const tab = params.get('tab') === 'requests' ? 'requests' : 'memberships';
  return (
    <>
      <PageHeader title="Memberships" description="Student memberships, renewals and requests. Shifts, prices and month options are set in Shift Management." />
      <Tabs
        value={tab}
        onChange={(t) => setParams({ tab: t }, { replace: true })}
        tabs={[
          { key: 'memberships', label: 'Student memberships' },
          { key: 'requests', label: 'Requests' },
        ]}
      />
      {tab === 'memberships' && <MembershipsTab />}
      {tab === 'requests' && <RequestsTab />}
    </>
  );
}
