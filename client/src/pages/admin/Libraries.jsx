import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, CheckCircle2, ExternalLink, Search } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { useDebounce, useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, Input, KeyValue, Modal, PageHeader, Pagination, Select, StatCard, StatusBadge, Tabs, Toggle } from '../../components/ui/index.js';
import { AD_SOURCE_OPTIONS } from './Ads.jsx';
import { formatDate, formatDateTime } from '../../utils/format.js';

const istDay = (d) => (d ? new Date(new Date(d).getTime() + 5.5 * 3600_000).toISOString().slice(0, 10) : '');
const plusDays = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

/** { label, tone } of a library's ad plan: paid and running, paid but expired, or free. */
export function adPlanBadge(lib) {
  const plan = lib?.adPlan || {};
  if (plan.tier !== 'paid') return { label: 'Free (ads)', tone: 'slate' };
  if (plan.paidUntil && new Date(plan.paidUntil) > new Date()) return { label: `Paid till ${formatDate(plan.paidUntil)}`, tone: 'green' };
  return { label: 'Plan expired (ads back)', tone: 'amber' };
}

/** Admin switches for one library: false only when the admin turned that audience's ads off. */
export const adSwitches = (lib) => ({ students: lib?.adVisibility?.students !== false, librarians: lib?.adVisibility?.librarians !== false });

/** Student / Librarian ads switches. Each one saves at once and only changes this library. */
export function AdVisibilitySwitches({ lib, onSaved }) {
  const toast = useToast();
  const [value, setValue] = useState(adSwitches(lib));
  const [busy, setBusy] = useState(null);
  useEffect(() => setValue(adSwitches(lib)), [lib]);
  const flip = async (key, on) => {
    setBusy(key);
    try {
      const { data } = await api.patch(`/admin/libraries/${lib._id}/ads`, key === 'students' ? { studentAds: on } : { librarianAds: on });
      setValue(adSwitches(data.data));
      toast.success(`${key === 'students' ? 'Student' : 'Librarian'} ads turned ${on ? 'on' : 'off'} for ${lib.name}`);
      onSaved?.();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-3">
      <Toggle label="Student ads" description="Off hides every ad from this library's students." checked={value.students} disabled={Boolean(busy)} onChange={(v) => flip('students', v)} />
      <Toggle label="Librarian ads" description="Off hides ads from this library's librarians. An active ad-free plan hides them too." checked={value.librarians} disabled={Boolean(busy)} onChange={(v) => flip('librarians', v)} />
    </div>
  );
}

/** Ads & plan for one library: ad source override and the paid (ad-free) plan with its valid-until date. */
function AdsPlanSection({ lib, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ adSource: 'inherit', tier: 'free', paidUntil: '', note: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (lib) setForm({ adSource: lib.adSource || 'inherit', tier: lib.adPlan?.tier || 'free', paidUntil: istDay(lib.adPlan?.paidUntil), note: lib.adPlan?.note || '' });
  }, [lib]);
  const save = async (patch = {}) => {
    const body = { ...form, ...patch };
    setBusy(true);
    try {
      const { data } = await api.patch(`/admin/libraries/${lib._id}/ads`, { adSource: body.adSource, tier: body.tier, paidUntil: body.tier === 'paid' ? body.paidUntil || null : null, note: body.note });
      toast.success(data.message);
      setForm(body);
      onSaved?.();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const badge = adPlanBadge({ adPlan: { tier: form.tier, paidUntil: form.paidUntil ? `${form.paidUntil}T23:59:59+05:30` : null } });
  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-slate-900">Ads &amp; plan</p>
        <Badge tone={badge.tone}>{badge.label}</Badge>
      </div>
      <div className="mb-4 border-b border-slate-100 pb-4">
        <AdVisibilitySwitches lib={lib} onSaved={onSaved} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Select label="Ad source for this library" value={form.adSource} onChange={(e) => setForm({ ...form, adSource: e.target.value })} options={[{ value: 'inherit', label: 'Same as global setting' }, ...AD_SOURCE_OPTIONS]} />
        <Select label="Ad-free plan (librarians)" hint="Paid hides librarian ads only. Students still see ads." value={form.tier} onChange={(e) => setForm({ ...form, tier: e.target.value, paidUntil: e.target.value === 'paid' && !form.paidUntil ? plusDays(30) : form.paidUntil })} options={[{ value: 'free', label: 'Free (with ads)' }, { value: 'paid', label: 'Paid (no librarian ads)' }]} />
        {form.tier === 'paid' && <Input label="Paid until" type="date" value={form.paidUntil} onChange={(e) => setForm({ ...form, paidUntil: e.target.value })} hint="Ads come back by themselves after this day." />}
        <Input label="Note (payment ref)" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="UPI ref, amount..." />
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {form.tier === 'paid' && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => save({ paidUntil: (() => { const base = form.paidUntil && new Date(form.paidUntil) > new Date() ? new Date(form.paidUntil) : new Date(); base.setDate(base.getDate() + 30); return base.toISOString().slice(0, 10); })() })}>
            Extend 30 days
          </Button>
        )}
        <Button size="sm" loading={busy} onClick={() => save()}>
          Save ads &amp; plan
        </Button>
      </div>
    </div>
  );
}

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
          <AdsPlanSection lib={lib} onSaved={onChanged} />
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
        <StatCard label="Librarians" value={stats.data?.librarians} tone="slate" loading={!s} to="/admin/librarians" hint="Open list" />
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
              key: 'ads',
              header: 'Ads',
              render: (l) => {
                const b = adPlanBadge(l);
                const sw = adSwitches(l);
                return (
                  <div className="flex flex-col items-start gap-1">
                    <Badge tone={b.tone}>{b.label}</Badge>
                    {(!sw.students || !sw.librarians) && <span className="text-xs text-slate-500">Off for {[!sw.students && 'students', !sw.librarians && 'librarians'].filter(Boolean).join(' & ')}</span>}
                  </div>
                );
              },
            },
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
          minWidth={940}
          empty={<EmptyState icon={Building2} title="No libraries in this list" />}
        />
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
      <ReviewDialog libraryId={reviewing} onClose={() => setReviewing(null)} onChanged={reload} />
    </>
  );
}
