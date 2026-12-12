import { useEffect, useState } from 'react';
import { Gift, Users } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, ConfirmDialog, DataTable, EmptyState, ErrorState, Input, PageHeader, PageLoader, Pagination, Select, StatCard, Tabs, Toggle } from '../../components/ui/index.js';
import { formatCurrency, formatDate } from '../../utils/format.js';
import { REFERRAL_STATUS } from '../student/Referrals.jsx';

const TABS = [
  { key: '', label: 'All' },
  { key: 'pending', label: 'Waiting for payment' },
  { key: 'earned', label: 'Reward ready' },
  { key: 'redeemed', label: 'Used' },
  { key: 'cancelled', label: 'Cancelled' },
];

const rewardLabel = (type, value) => (type === 'discount' ? `${formatCurrency(value)} off` : `${value} bonus day${Number(value) === 1 ? '' : 's'}`);

/**
 * Refer & earn: the owner turns it on and picks the reward (bonus days or a discount). A student's
 * reward is earned when the friend they brought pays for a first membership, and is taken off their
 * next renewal automatically.
 */
export default function Referrals() {
  const toast = useToast();
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data: rows, body, pagination, loading, error, refetch } = useFetch('/referrals', { status: status || undefined, page, limit: 20 });
  const mine = useFetch('/libraries/mine');
  const isOwner = mine.data?.isOwner !== false;
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [cancelling, setCancelling] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (body?.settings && !form) setForm({ enabled: body.settings.enabled, rewardType: body.settings.rewardType, rewardValue: String(body.settings.rewardValue ?? '') });
  }, [body, form]);

  if (loading && !body) return <PageLoader />;
  if (error && !body) return <ErrorState message={error} onRetry={refetch} />;

  const counts = body.counts || {};
  const saved = body.settings;

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.put('/referrals/settings', { enabled: form.enabled, rewardType: form.rewardType, rewardValue: Number(form.rewardValue || 0) });
      toast.success(res.data.message);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/referrals/${cancelling._id}/cancel`, {});
      toast.success(res.data.message);
      setCancelling(null);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const columns = [
    { key: 'referrer', header: 'Referred by', render: (r) => <Person p={r.referrer} /> },
    { key: 'friend', header: 'New student', render: (r) => <Person p={r.friend} /> },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <Badge tone={REFERRAL_STATUS[r.status]?.tone} dot>
          {REFERRAL_STATUS[r.status]?.label || r.status}
        </Badge>
      ),
    },
    { key: 'reward', header: 'Reward', render: (r) => (r.reward ? r.reward.text : '-') },
    {
      key: 'date',
      header: 'Date',
      render: (r) => (
        <span className="text-xs text-slate-500">
          Joined {formatDate(r.createdAt)}
          {r.earnedAt ? <><br />Earned {formatDate(r.earnedAt)}</> : null}
          {r.redeemedAt ? <><br />Used {formatDate(r.redeemedAt)}</> : null}
        </span>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (r) =>
        ['pending', 'earned'].includes(r.status) ? (
          <Button size="sm" variant="secondary" onClick={() => setCancelling(r)}>
            Cancel
          </Button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader title="Refer & earn" description="Students who bring a friend get bonus days or a discount on their next renewal, once the friend pays for a first membership." />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Waiting for payment" value={counts.pending || 0} icon={Users} tone="amber" />
        <StatCard label="Rewards ready" value={counts.earned || 0} icon={Gift} tone="green" />
        <StatCard label="Rewards used" value={counts.redeemed || 0} tone="violet" />
        <StatCard label="Cancelled" value={counts.cancelled || 0} tone="slate" />
      </div>
      <div className="grid gap-5 xl:grid-cols-[340px_1fr]">
        <Card title="Reward settings" description={isOwner ? 'Only the library owner can change these.' : 'Set by the library owner.'} className="self-start">
          {form && (
            <form onSubmit={save} className="space-y-4">
              <Toggle label="Run refer & earn" description="Shows the referral code to students and asks for a friend's code at signup." checked={form.enabled} onChange={(v) => setForm((f) => ({ ...f, enabled: v }))} disabled={!isOwner} />
              <Select
                label="Reward"
                value={form.rewardType}
                onChange={(e) => setForm((f) => ({ ...f, rewardType: e.target.value }))}
                options={[
                  { value: 'days', label: 'Bonus days on the next renewal' },
                  { value: 'discount', label: 'Discount (Rs.) on the next renewal' },
                ]}
                disabled={!isOwner}
              />
              <Input
                label={form.rewardType === 'days' ? 'Bonus days' : 'Discount amount (Rs.)'}
                type="number"
                min={0}
                max={form.rewardType === 'days' ? 365 : 100000}
                step={form.rewardType === 'days' ? 1 : 'any'}
                value={form.rewardValue}
                onChange={(e) => setForm((f) => ({ ...f, rewardValue: e.target.value }))}
                disabled={!isOwner}
              />
              {saved?.enabled && <p className="text-xs text-slate-500">Now: {rewardLabel(saved.rewardType, saved.rewardValue)} per friend. Rewards already earned keep their value if you change this.</p>}
              {isOwner && (
                <Button type="submit" loading={saving}>
                  Save
                </Button>
              )}
            </form>
          )}
        </Card>
        <Card flush>
          <div className="px-4 pt-3">
            <Tabs
              tabs={TABS.map((t) => ({ ...t, count: t.key ? counts[t.key] || 0 : undefined }))}
              value={status}
              onChange={(v) => {
                setStatus(v);
                setPage(1);
              }}
            />
          </div>
          <DataTable
            columns={columns}
            rows={rows || []}
            loading={loading}
            minWidth={760}
            empty={<EmptyState icon={Gift} title="No referrals yet" description={saved?.enabled ? 'Students find their code under Refer & earn in the app.' : 'Turn on refer & earn to start.'} />}
          />
          <Pagination pagination={pagination} onPageChange={setPage} />
        </Card>
      </div>
      <ConfirmDialog
        open={Boolean(cancelling)}
        onClose={() => setCancelling(null)}
        onConfirm={cancel}
        title="Cancel this referral?"
        message={cancelling ? `${cancelling.referrer?.name} will not get ${cancelling.reward?.text || 'a reward'} for ${cancelling.friend?.name}.` : ''}
        confirmLabel="Cancel referral"
        tone="danger"
        loading={busy}
      />
    </>
  );
}

function Person({ p }) {
  if (!p) return '-';
  return (
    <div>
      <p className="font-medium text-slate-900">{p.name}</p>
      <p className="text-xs text-slate-500">
        {p.memberNo ? `#${p.memberNo}` : ''}
        {p.mobile ? ` · ${p.mobile}` : ''}
      </p>
    </div>
  );
}
