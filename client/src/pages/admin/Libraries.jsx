import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, CheckCircle2, ExternalLink, Search } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { useDebounce, useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Button, Card, ConfirmDialog, DataTable, EmptyState, Input, KeyValue, Modal, PageHeader, Pagination, StatCard, StatusBadge, Tabs } from '../../components/ui/index.js';
import { formatDate, formatDateTime } from '../../utils/format.js';

function ReviewDialog({ libraryId, onClose, onChanged }) {
  const toast = useToast();
  const { data: lib, loading } = useFetch(libraryId ? `/admin/libraries/${libraryId}` : null);
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const run = async (status, reason) => {
    setBusy(true);
    try {
      const { data } = await api.patch(`/admin/libraries/${libraryId}/status`, { status, reason: reason || undefined });
      toast.success(data.message);
      onChanged();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
      setAction(null);
    }
  };
  return (
    <Modal
      open={Boolean(libraryId)}
      onClose={onClose}
      title={lib ? lib.name : 'Library'}
      description={lib ? `${lib.libraryId} · registered ${formatDate(lib.createdAt)}` : ''}
      size="lg"
      footer={
        lib && (
          <>
            {lib.status === 'pending' && (
              <>
                <Button variant="danger-outline" onClick={() => setAction('rejected')}>
                  Reject
                </Button>
                <Button variant="success" icon={CheckCircle2} loading={busy} onClick={() => run('approved')}>
                  Approve
                </Button>
              </>
            )}
            {lib.status === 'approved' && (
              <Button variant="danger-outline" onClick={() => setAction('suspended')}>
                Suspend
              </Button>
            )}
            {['rejected', 'suspended'].includes(lib.status) && (
              <Button variant="success" loading={busy} onClick={() => run('approved')}>
                {lib.status === 'suspended' ? 'Reactivate' : 'Approve'}
              </Button>
            )}
          </>
        )
      }
    >
      {loading || !lib ? (
        <div className="h-48 animate-pulse rounded bg-slate-100" />
      ) : (
        <div className="space-y-5">
          <div className="flex items-center gap-2">
            <StatusBadge status={lib.status} />
            {lib.statusReason && <span className="text-sm text-slate-500">Reason: {lib.statusReason}</span>}
          </div>
          <KeyValue
            items={[
              { label: 'Address', value: `${lib.address}, ${lib.city?.name}, ${lib.state?.name} - ${lib.pincode}` },
              { label: 'Library contact', value: lib.contactNumber },
              { label: 'Owner', value: `${lib.owner?.name} · ${lib.owner?.email} · ${lib.owner?.mobile}` },
              { label: 'Owner last login', value: lib.owner?.lastLoginAt ? formatDateTime(lib.owner.lastLoginAt) : 'Never' },
              { label: 'Seats / plans / students', value: `${lib.counts.seats} / ${lib.counts.plans} / ${lib.counts.students}` },
              { label: 'Join code', value: lib.code },
            ]}
          />
          {lib.description && <p className="rounded-lg bg-slate-50 p-3 text-sm whitespace-pre-line text-slate-700">{lib.description}</p>}
          <Link to={`/libraries/${lib._id}`} target="_blank" className="inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline">
            Preview public page <ExternalLink className="size-3.5" />
          </Link>
          <p className="text-xs text-slate-500">Before approving, verify the library exists (call the contact number, check the address and the owner&apos;s identity). Every decision is recorded in the audit log and the librarian is notified.</p>
        </div>
      )}
      <ConfirmDialog
        open={Boolean(action)}
        onClose={() => setAction(null)}
        loading={busy}
        tone="danger"
        title={action === 'rejected' ? 'Reject this registration?' : 'Suspend this library?'}
        message={action === 'suspended' ? 'The library disappears from search, students cannot log in and the librarian cannot make changes.' : 'The librarian can edit the details and resubmit.'}
        reasonLabel="Reason (sent to the librarian)"
        reasonRequired
        confirmLabel={action === 'rejected' ? 'Reject' : 'Suspend'}
        onConfirm={(reason) => run(action, reason)}
      />
    </Modal>
  );
}

export default function AdminLibraries() {
  const [status, setStatus] = useState('pending');
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search);
  const [page, setPage] = useState(1);
  const [reviewing, setReviewing] = useState(null);
  useEffect(() => setPage(1), [status, debounced]);
  const stats = useFetch('/admin/stats');
  const { data, pagination, loading, refetch } = useFetch('/admin/libraries', { status: status || undefined, search: debounced || undefined, page, limit: 20 });
  const s = stats.data?.libraries;
  const reload = () => {
    refetch();
    stats.refetch();
  };
  return (
    <>
      <PageHeader title="Library approvals" description="Verify and approve libraries before students can find them." />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Pending review" value={s?.pending} tone="amber" loading={!s} icon={Building2} />
        <StatCard label="Approved" value={s?.approved} tone="green" loading={!s} />
        <StatCard label="Students on platform" value={stats.data?.students} loading={!s} />
        <StatCard label="Librarians" value={stats.data?.librarians} tone="slate" loading={!s} />
      </div>
      <Tabs
        value={status}
        onChange={setStatus}
        tabs={[
          { key: 'pending', label: 'Pending', count: s?.pending },
          { key: 'approved', label: 'Approved', count: s?.approved },
          { key: 'rejected', label: 'Rejected', count: s?.rejected },
          { key: 'suspended', label: 'Suspended', count: s?.suspended },
          { key: '', label: 'All', count: s?.total },
        ]}
      />
      <Card flush>
        <div className="border-b border-slate-100 p-4">
          <Input icon={Search} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, Library ID, code or PIN code" aria-label="Search libraries" />
        </div>
        <DataTable
          columns={[
            { key: 'name', header: 'Library', render: (l) => <div><p className="font-medium text-slate-900">{l.name}</p><p className="text-xs text-slate-500">{l.libraryId}</p></div> },
            { key: 'location', header: 'Location', render: (l) => `${l.city?.name || ''}, ${l.state?.name || ''}` },
            { key: 'owner', header: 'Owner', render: (l) => <div><p>{l.owner?.name}</p><p className="text-xs text-slate-500">{l.owner?.mobile}</p></div> },
            { key: 'createdAt', header: 'Registered', render: (l) => formatDate(l.createdAt) },
            { key: 'status', header: 'Status', render: (l) => <StatusBadge status={l.status} /> },
            {
              key: 'actions',
              header: '',
              render: (l) => (
                <Button size="xs" variant={l.status === 'pending' ? 'primary' : 'secondary'} onClick={() => setReviewing(l._id)}>
                  {l.status === 'pending' ? 'Review' : 'Open'}
                </Button>
              ),
            },
          ]}
          rows={data || []}
          loading={loading}
          minWidth={820}
          empty={<EmptyState icon={Building2} title="No libraries in this list" />}
        />
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
      <ReviewDialog libraryId={reviewing} onClose={() => setReviewing(null)} onChanged={reload} />
    </>
  );
}
