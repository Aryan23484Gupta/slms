import { useState } from 'react';
import { Copy, Gift, Share2, Users } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { useToast } from '../../context/ToastContext.jsx';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Input, PageHeader, PageLoader, StatCard } from '../../components/ui/index.js';
import { formatCurrency, formatDate } from '../../utils/format.js';

export const REFERRAL_STATUS = {
  pending: { label: 'Waiting for payment', tone: 'amber' },
  earned: { label: 'Reward ready', tone: 'green' },
  redeemed: { label: 'Reward used', tone: 'blue' },
  cancelled: { label: 'Cancelled', tone: 'slate' },
};

function rewardSummary(available) {
  const parts = [];
  if (available.discount > 0) parts.push(`${formatCurrency(available.discount)} off`);
  if (available.bonusDays > 0) parts.push(`${available.bonusDays} bonus day${available.bonusDays === 1 ? '' : 's'}`);
  return parts.join(' and ');
}

/** Student: share your referral code, see friends who joined with it and the rewards waiting for you. */
export default function StudentReferrals() {
  const toast = useToast();
  const { data: d, loading, error, refetch, setBody } = useFetch('/me/referrals');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  if (loading && !d) return <PageLoader />;
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;

  const link = d.code ? `${window.location.origin}/student/signup?library=${d.library._id}&ref=${d.code}` : '';
  const message = d.shareText ? `${d.shareText}\n${link}` : '';

  const copy = async (text, what) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(`${what} copied`);
    } catch {
      toast.error('Could not copy. Select the text and copy it instead.');
    }
  };

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: `Join ${d.library.name}`, text: d.shareText, url: link });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, '_blank', 'noopener');
  };

  const applyCode = async (e) => {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    try {
      const res = await api.post('/me/referrals/apply', { code: code.trim() });
      toast.success(res.data.message);
      setCode('');
      setBody(res.data);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PageHeader title="Refer & earn" description={d.enabled ? `Bring a friend to ${d.library.name} and get ${d.reward.text} on your next renewal.` : undefined} />
      {!d.enabled && !d.referrals.length && !d.available.count ? (
        <Card>
          <EmptyState icon={Gift} title="Refer & earn is not running" description="Your library has not started referral rewards yet." />
        </Card>
      ) : (
        <div className="grid max-w-4xl gap-5">
          {d.available.count > 0 && (
            <Alert tone="success" title={`You have ${rewardSummary(d.available)} waiting`}>
              It will be applied to your next membership or renewal automatically.
            </Alert>
          )}
          {d.code && d.enabled && (
            <Card title="Your referral code" description="Your friend enters this code when they register. You get the reward once they pay for their first membership.">
              <div className="flex flex-wrap items-center gap-4">
                <div className="rounded-xl border-2 border-dashed border-primary/40 bg-blue-50 px-6 py-3 font-mono text-3xl font-semibold tracking-[0.3em] text-primary">{d.code}</div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" icon={Copy} onClick={() => copy(d.code, 'Code')}>
                    Copy code
                  </Button>
                  <Button icon={Share2} onClick={share}>
                    Share invite
                  </Button>
                </div>
              </div>
              <button type="button" onClick={() => copy(link, 'Link')} className="mt-3 block max-w-full truncate text-left text-xs text-slate-500 hover:text-primary" title="Copy signup link">
                {link}
              </button>
            </Card>
          )}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <StatCard label="Friends joined" value={d.stats.total} icon={Users} />
            <StatCard label="Waiting for payment" value={d.stats.pending} tone="amber" />
            <StatCard label="Rewards ready" value={d.stats.earned} tone="green" />
            <StatCard label="Rewards used" value={d.stats.redeemed} tone="violet" />
          </div>
          <Card title="Friends you referred" flush>
            {d.referrals.length ? (
              <ul className="divide-y divide-slate-100">
                {d.referrals.map((r) => (
                  <li key={r._id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                    <div>
                      <p className="font-medium text-slate-900">{r.friend?.name}</p>
                      <p className="text-xs text-slate-500">
                        Joined {formatDate(r.createdAt)}
                        {r.reward?.text ? ` · ${r.reward.text}` : ''}
                        {r.status === 'redeemed' && r.redeemedAt ? ` · used ${formatDate(r.redeemedAt)}` : ''}
                      </p>
                    </div>
                    <Badge tone={REFERRAL_STATUS[r.status]?.tone} dot>
                      {REFERRAL_STATUS[r.status]?.label || r.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState icon={Users} title="No friends yet" description="Share your code. Friends who join with it show up here." />
            )}
          </Card>
          {d.referredBy && <p className="text-sm text-slate-500">You joined with {d.referredBy.name}'s referral code.</p>}
          {d.canAddCode && (
            <Card title="Joined because of a friend?" description="Add their code before you pay for your first membership, so they get their reward.">
              <form onSubmit={applyCode} className="flex flex-wrap items-end gap-3">
                <Input label="Friend's referral code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={20} className="w-56" />
                <Button type="submit" loading={busy} disabled={!code.trim()}>
                  Add code
                </Button>
              </form>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
