import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BellRing, CreditCard, Download, Plus, Search, ShieldCheck, Undo2, X } from 'lucide-react';
import api, { downloadFile, getErrorMessage } from '../../services/api.js';
import { useDebounce, useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { ConfirmPaymentDialog, RecordPaymentDialog, RefundDialog } from '../../components/BillingDialogs.jsx';
import { Button, Card, ConfirmDialog, DataTable, DateRangeFilter, EmptyState, ExportButtons, Input, PageHeader, Pagination, Select, StatCard, StatusBadge, Tabs, rangeFor } from '../../components/ui/index.js';
import { capitalize, formatCurrency, formatDateTime, paymentDisplayStatus } from '../../utils/format.js';

const STATUS_TABS = [
  { key: '', label: 'All' },
  { key: 'paid', label: 'Paid' },
  { key: 'pending', label: 'Pending' },
  { key: 'refunded', label: 'Refunded' },
  { key: 'partially_refunded', label: 'Part refunded' },
  { key: 'cancelled', label: 'Cancelled' },
];

export default function Payments() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState(params.get('status') || '');
  const [method, setMethod] = useState('');
  // The dashboard's "Today's revenue" card links here with ?range=today.
  const linkedToday = params.get('range') === 'today';
  const [useRange, setUseRange] = useState(linkedToday);
  const [range, setRange] = useState(linkedToday ? { preset: 'today', ...rangeFor('today') } : { preset: 'month', ...rangeFor('month') });
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search);
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(params.get('record') === '1' ? { type: 'record' } : null);
  const [busy, setBusy] = useState(false);

  useEffect(() => setPage(1), [status, method, useRange, range.from, range.to, debounced]);
  const filters = { status: status || undefined, method: method || undefined, search: debounced || undefined, ...(useRange ? { from: range.from, to: range.to } : {}) };
  const { data, body, pagination, loading, refetch } = useFetch('/payments', { ...filters, page, limit: 20 });
  const pending = useFetch('/payments', { status: 'pending', limit: 1 });
  const month = useFetch('/reports/revenue', { from: rangeFor('month').from, to: rangeFor('month').to, limit: 1 });
  const today = useFetch('/reports/revenue', { from: rangeFor('today').from, to: rangeFor('today').to, limit: 1 });

  const reload = () => {
    refetch();
    pending.refetch();
    month.refetch();
    today.refetch();
  };

  const closeDialog = () => {
    setDialog(null);
    if (params.get('record')) setParams({}, { replace: true });
  };

  const receipt = (p) => downloadFile(`/payments/receipt/${p._id}`, {}, `receipt-${p.receiptNo}.pdf`).catch((err) => toast.error(getErrorMessage(err)));
  const run = async (fn) => {
    setBusy(true);
    try {
      const { data: res } = await fn();
      toast.success(res.message);
      reload();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setDialog(null);
    }
  };

  const columns = [
    { key: 'receiptNo', header: 'Receipt', render: (p) => <span className="tabular text-slate-700">{p.receiptNo || '-'}</span> },
    { key: 'date', header: 'Date', render: (p) => <span className="whitespace-nowrap">{formatDateTime(p.paidAt || p.createdAt)}</span> },
    {
      key: 'student',
      header: 'Student',
      render: (p) => (
        <Link to={`/librarian/students/${p.student?._id}`} className="font-medium text-slate-900 hover:text-primary">
          {p.student?.name} <span className="text-xs font-normal text-slate-500">#{p.student?.memberNo}</span>
        </Link>
      ),
    },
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
    {
      key: 'amount',
      header: 'Amount',
      render: (p) => (
        <span className="tabular whitespace-nowrap">
          {formatCurrency(p.amount)}
          {p.refundedAmount > 0 && <span className="block text-xs text-danger">-{formatCurrency(p.refundedAmount)}</span>}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (p) => <StatusBadge status={paymentDisplayStatus(p)} /> },
    {
      key: 'actions',
      header: '',
      render: (p) => (
        <div className="flex justify-end gap-1">
          {p.status === 'pending' && (
            <>
              {p.method === 'upi' && p.verification?.status === 'submitted' ? (
                <Button as={Link} size="xs" variant="success" to={`/librarian/payments/verification?payment=${p._id}`}>
                  Verify UTR
                </Button>
              ) : (
                <Button size="xs" variant="success" onClick={() => setDialog({ type: 'confirm', payment: p })}>
                  Confirm
                </Button>
              )}
              <Button size="xs" variant="ghost" icon={BellRing} onClick={() => run(() => api.post(`/payments/${p._id}/remind`))} aria-label="Send reminder" title="Send reminder" />
              <Button size="xs" variant="ghost" icon={X} onClick={() => setDialog({ type: 'cancel', payment: p })} aria-label="Cancel payment" title="Cancel" />
            </>
          )}
          {['paid', 'partially_refunded'].includes(p.status) && (
            <Button size="xs" variant="ghost" icon={Undo2} onClick={() => setDialog({ type: 'refund', payment: p })} title="Refund">
              Refund
            </Button>
          )}
          {['paid', 'partially_refunded', 'refunded'].includes(p.status) && (
            <Button size="xs" variant="ghost" icon={Download} onClick={() => receipt(p)} title="Download receipt">
              PDF
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Payments"
        description="Collections, pending dues, refunds and receipts."
        actions={
          <>
            <Button as={Link} to="/librarian/payments/verification" variant="secondary" icon={ShieldCheck}>
              Payment verification
            </Button>
            <Button icon={Plus} onClick={() => setDialog({ type: 'record' })}>
              Record payment
            </Button>
          </>
        }
      />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Today's collection" value={formatCurrency(today.data?.totals?.net)} icon={CreditCard} tone="green" loading={!today.data} />
        <StatCard label="This month (net)" value={formatCurrency(month.data?.totals?.net)} icon={CreditCard} tone="green" loading={!month.data} />
        <StatCard label="Pending dues" value={formatCurrency(pending.body?.summary?.amount)} hint={pending.body ? `${pending.body.summary.count} payment(s)` : undefined} icon={BellRing} tone="amber" loading={!pending.body} />
        <StatCard label="Refunds this month" value={formatCurrency(month.data?.totals?.refunds)} icon={Undo2} tone="red" loading={!month.data} />
      </div>
      <Tabs value={status} onChange={setStatus} tabs={STATUS_TABS} />
      <Card flush>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4">
          <div className="flex flex-col gap-3 md:flex-row">
            <Input icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search receipt no., reference or student" aria-label="Search payments" className="flex-1" />
            <Select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              aria-label="Method"
              className="md:w-40"
              options={[
                { value: '', label: 'All methods' },
                { value: 'cash', label: 'Cash' },
                { value: 'upi', label: 'UPI' },
                { value: 'online', label: 'Online' },
              ]}
            />
            <ExportButtons url="/payments" params={filters} filename="payments" />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-slate-600">
              <input type="checkbox" checked={useRange} onChange={(e) => setUseRange(e.target.checked)} className="size-4 accent-primary" /> Filter by date
            </label>
            {useRange && <DateRangeFilter value={range} onChange={setRange} />}
          </div>
        </div>
        {body?.summary && (
          <p className="border-b border-slate-100 px-4 py-2 text-xs text-slate-500">
            {body.summary.count} payment(s) · total {formatCurrency(body.summary.amount)}
            {body.summary.refunded > 0 ? ` · refunded ${formatCurrency(body.summary.refunded)}` : ''}
          </p>
        )}
        <DataTable columns={columns} rows={data || []} loading={loading} minWidth={980} empty={<EmptyState icon={CreditCard} title="No payments found" />} />
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>

      <RecordPaymentDialog open={dialog?.type === 'record'} onClose={closeDialog} onDone={reload} />
      <ConfirmPaymentDialog open={dialog?.type === 'confirm'} payment={dialog?.payment} onClose={() => setDialog(null)} onDone={reload} />
      <RefundDialog open={dialog?.type === 'refund'} payment={dialog?.payment} onClose={() => setDialog(null)} onDone={reload} />
      <ConfirmDialog
        open={dialog?.type === 'cancel'}
        onClose={() => setDialog(null)}
        loading={busy}
        tone="danger"
        title="Cancel this pending payment?"
        message="A linked membership request is declined as well."
        confirmLabel="Cancel payment"
        onConfirm={() => run(() => api.patch(`/payments/${dialog.payment._id}/cancel`))}
      />
    </>
  );
}
