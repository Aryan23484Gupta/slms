import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, Image as ImageIcon, Search, ShieldCheck, XCircle } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { useDebounce, useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Avatar, Button, Card, ConfirmDialog, DataTable, EmptyState, Input, KeyValue, Modal, PageHeader, Pagination, Spinner, StatCard, StatusBadge, Tabs } from '../../components/ui/index.js';
import { capitalize, durationLabel, formatCurrency, formatDate, formatDateTime, paymentDisplayStatus } from '../../utils/format.js';

const TABS = [
  { key: 'submitted', label: 'Pending verification' },
  { key: 'approved', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'awaiting_utr', label: 'Awaiting UTR' },
  { key: 'all', label: 'All' },
];

function Screenshot({ paymentId }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let alive = true;
    let objectUrl;
    api
      .get(`/payments/${paymentId}/screenshot`, { responseType: 'blob' })
      .then((res) => {
        objectUrl = URL.createObjectURL(res.data);
        if (alive) setUrl(objectUrl);
      })
      .catch((err) => alive && setError(getErrorMessage(err)));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [paymentId]);
  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!url) return <Spinner />;
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block">
      <img src={url} alt="Payment screenshot uploaded by the student" className="max-h-96 w-full rounded-lg object-contain ring-1 ring-slate-200" />
    </a>
  );
}

function ReviewDialog({ paymentId, onClose, onDone }) {
  const toast = useToast();
  const { data: p, loading } = useFetch(paymentId ? `/payments/${paymentId}/verification` : null);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  const act = async (kind, reason) => {
    setBusy(true);
    try {
      const { data } = kind === 'approve' ? await api.post(`/payments/${paymentId}/approve`, {}) : await api.post(`/payments/${paymentId}/reject`, { reason });
      toast.success(data.message);
      setConfirm(null);
      onDone();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const v = p?.verification || {};
  const canReview = p && p.status === 'pending' && v.status === 'submitted';
  return (
    <Modal
      open={Boolean(paymentId)}
      onClose={onClose}
      title="Verify UPI payment"
      description="Check the UTR and amount against your bank or UPI statement before approving."
      size="xl"
      footer={
        canReview ? (
          <>
            <Button variant="danger-outline" icon={XCircle} onClick={() => setConfirm('reject')}>
              Reject
            </Button>
            <Button variant="success" icon={CheckCircle2} onClick={() => setConfirm('approve')}>
              Approve & activate
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        )
      }
    >
      {loading || !p ? (
        <Spinner />
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-4">
            <div className="flex items-center gap-3">
              <Avatar src={p.student?.avatar} name={p.student?.name} />
              <div>
                <Link to={`/librarian/students/${p.student?._id}`} className="font-semibold text-slate-900 hover:text-primary">
                  {p.student?.name}
                </Link>
                <p className="text-xs text-slate-500">
                  Member no. {p.student?.memberNo} · {p.student?.mobile}
                </p>
              </div>
            </div>
            <KeyValue
              items={[
                { label: 'UTR / reference', value: <span className="font-mono text-base font-semibold">{p.utr || v.history?.at(-1)?.utr || '-'}</span> },
                { label: 'Amount submitted', value: formatCurrency(v.submittedAmount, { decimals: 2 }) },
                { label: 'Amount due', value: formatCurrency(p.amount, { decimals: 2 }) },
                { label: 'Submitted', value: v.submittedAt ? formatDateTime(v.submittedAt) : '-' },
                { label: 'Plan', value: p.membership ? `${p.membership.planSnapshot?.name} · ${durationLabel(p.membership.planSnapshot?.durationDays)}` : p.description },
                { label: 'Status', value: <StatusBadge status={paymentDisplayStatus(p)} /> },
                { label: 'Attempts', value: v.attempts || 0 },
                p.receiptNo && { label: 'Receipt', value: p.receiptNo },
              ]}
            />
            {v.submittedAmount !== undefined && Number(v.submittedAmount) !== Number(p.amount) && <Alert tone="error">The submitted amount does not match the amount due.</Alert>}
            {v.status === 'rejected' && <Alert tone="error" title="Rejected">{v.rejectionReason}</Alert>}
            <div>
              <h3 className="mb-2 text-sm font-semibold text-slate-900">Verification history</h3>
              <ol className="space-y-2 border-l border-slate-200 pl-4">
                {(v.history || []).map((h, i) => (
                  <li key={i} className="text-sm">
                    <span className="font-medium text-slate-800">{capitalize(h.action)}</span>
                    {h.utr && <span className="text-slate-500"> · UTR {h.utr}</span>}
                    {h.amount !== undefined && <span className="text-slate-500"> · {formatCurrency(h.amount)}</span>}
                    <span className="block text-xs text-slate-500">
                      {formatDateTime(h.at)} · {h.by?.name || capitalize(h.byRole || '')}
                      {h.reason ? ` · ${h.reason}` : ''}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Payment screenshot</h3>
            {p.hasScreenshot ? <Screenshot paymentId={p._id} /> : <EmptyState icon={ImageIcon} title="No screenshot" description="The student did not attach one. Verify using the UTR." />}
          </div>
        </div>
      )}
      <ConfirmDialog
        open={confirm === 'approve'}
        onClose={() => setConfirm(null)}
        loading={busy}
        tone="success"
        title="Approve this payment?"
        message={p ? `Only approve if ${formatCurrency(p.amount)} with UTR ${p.utr} has reached your account. The membership is activated immediately and a receipt is issued.` : ''}
        confirmLabel="Approve"
        onConfirm={() => act('approve')}
      />
      <ConfirmDialog
        open={confirm === 'reject'}
        onClose={() => setConfirm(null)}
        loading={busy}
        tone="danger"
        title="Reject this payment?"
        message="The membership stays inactive. The student sees your reason and can submit the correct UTR again."
        reasonLabel="Reason for rejection (shown to the student)"
        reasonRequired
        confirmLabel="Reject payment"
        onConfirm={(reason) => act('reject', reason)}
      />
    </Modal>
  );
}

export default function PaymentVerification() {
  const [params, setParams] = useSearchParams();
  // ?tab=approved (dashboard "Approved" card) opens that tab instead of "Pending verification".
  const [tab, setTab] = useState(() => (TABS.some((t) => t.key === params.get('tab')) ? params.get('tab') : 'submitted'));
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search);
  const [page, setPage] = useState(1);
  const [reviewing, setReviewingState] = useState(() => params.get('payment'));
  const setReviewing = (id) => {
    setReviewingState(id);
    if (!id && params.has('payment')) setParams({}, { replace: true });
  };
  useEffect(() => setPage(1), [tab, debounced]);
  const { data, body, pagination, loading, refetch } = useFetch('/payments/verifications', { status: tab, search: debounced || undefined, page, limit: 20 });
  const summary = body?.summary || {};

  const columns = [
    {
      key: 'student',
      header: 'Student',
      render: (p) => (
        <div className="flex items-center gap-2">
          <Avatar src={p.student?.avatar} name={p.student?.name} size="sm" />
          <div>
            <p className="font-medium text-slate-900">{p.student?.name}</p>
            <p className="text-xs text-slate-500">
              {p.student?.membershipId} · {p.student?.mobile}
            </p>
          </div>
        </div>
      ),
    },
    { key: 'plan', header: 'Membership', render: (p) => (p.membership ? `${p.membership.planSnapshot?.name}` : p.description || '-') },
    { key: 'utr', header: 'UTR', render: (p) => <span className="font-mono text-sm">{p.utr || p.verification?.history?.at(-1)?.utr || '-'}</span> },
    { key: 'amount', header: 'Amount', render: (p) => <span className="tabular">{formatCurrency(p.verification?.submittedAmount ?? p.amount)}</span> },
    { key: 'submitted', header: 'Submitted', render: (p) => (p.verification?.submittedAt ? formatDateTime(p.verification.submittedAt) : formatDate(p.createdAt)) },
    {
      key: 'status',
      header: 'Status',
      render: (p) => (
        <div>
          <StatusBadge status={paymentDisplayStatus(p)} />
          {p.verification?.reviewedBy && <p className="mt-0.5 text-xs text-slate-500">by {p.verification.reviewedBy.name}</p>}
          {p.verification?.status === 'rejected' && <p className="max-w-48 text-xs text-danger">{p.verification.rejectionReason}</p>}
        </div>
      ),
    },
    { key: 'shot', header: '', render: (p) => (p.hasScreenshot ? <ImageIcon className="size-4 text-slate-400" aria-label="Has screenshot" /> : null) },
    {
      key: 'actions',
      header: '',
      render: (p) => (
        <Button size="xs" variant={p.verification?.status === 'submitted' ? 'primary' : 'secondary'} onClick={() => setReviewing(p._id)}>
          {p.verification?.status === 'submitted' ? 'Review' : 'View'}
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Payment verification" description="UPI payments submitted by students with their UTR numbers. A UTR is not proof of payment: approve only after checking your bank or UPI statement." />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Pending verification" value={summary.submitted?.count || 0} hint={formatCurrency(summary.submitted?.amount || 0)} icon={Clock} tone="amber" loading={!body} />
        <StatCard label="Approved" value={summary.approved?.count || 0} hint={formatCurrency(summary.approved?.amount || 0)} icon={CheckCircle2} tone="green" loading={!body} />
        <StatCard label="Rejected" value={summary.rejected?.count || 0} icon={XCircle} tone="red" loading={!body} />
        <StatCard label="Awaiting UTR" value={summary.awaiting_utr?.count || 0} icon={ShieldCheck} tone="slate" loading={!body} hint="Requested UPI, not submitted yet" />
      </div>
      <Tabs tabs={TABS.map((t) => ({ ...t, count: t.key === 'submitted' ? summary.submitted?.count || 0 : undefined }))} value={tab} onChange={setTab} />
      <Card flush>
        <div className="border-b border-slate-100 p-4">
          <Input icon={Search} placeholder="Search by UTR, student name or mobile" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search payments" className="max-w-md" />
        </div>
        <DataTable
          columns={columns}
          rows={data || []}
          loading={loading}
          minWidth={900}
          onRowClick={(p) => setReviewing(p._id)}
          empty={<EmptyState icon={ShieldCheck} title={tab === 'submitted' ? 'Nothing to verify' : 'No payments here'} description={tab === 'submitted' ? 'New UPI submissions will appear here.' : undefined} />}
        />
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
      <ReviewDialog paymentId={reviewing} onClose={() => setReviewing(null)} onDone={refetch} />
    </>
  );
}
