import { useState } from 'react';
import { Crown, Trophy } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { useFetch } from '../../hooks/useFetch.js';
import { FlameIcon } from '../../components/StudyStreak.jsx';
import { Avatar, Card, EmptyState, ErrorState, PageHeader, PageLoader, Toggle } from '../../components/ui/index.js';
import { formatDayKey, formatMinutes } from '../../utils/format.js';
import { daysLeftText, targetText } from '../../utils/streaks.js';

const MEDALS = [
  { color: '#d97706', height: 72 },
  { color: '#7c8aa0', height: 50 },
  { color: '#b0672f', height: 36 },
];

/** First three places. The winner stands in the middle. */
function Podium({ entries }) {
  return (
    <ol className="flex items-end gap-2">
      {[1, 0, 2].map((i) => {
        const e = entries[i];
        if (!e) return <li key={i} className="flex-1" aria-hidden />;
        return (
          <li key={i} className="flex min-w-0 flex-1 flex-col items-center text-center">
            {i === 0 && <Crown className="size-6 fill-amber-200 text-amber-500" aria-hidden />}
            <span className="mb-1 rounded-full border-[3px]" style={{ borderColor: MEDALS[i].color }}>
              <Avatar src={e.avatar} name={e.name} size={i === 0 ? 'lg' : 'md'} />
            </span>
            <span className={`w-full truncate text-sm font-medium ${e.isMe ? 'text-blue-700' : 'text-slate-900'}`}>{e.isMe ? 'You' : e.name}</span>
            <span className="tabular text-xs text-slate-500">{formatMinutes(e.minutes)}</span>
            <span className="mt-1.5 flex w-full items-center justify-center rounded-t-lg text-xl font-bold text-white" style={{ height: MEDALS[i].height, backgroundColor: MEDALS[i].color }}>
              <span className="sr-only">Rank </span>
              {e.rank}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Row({ entry, target }) {
  const me = entry.isMe;
  return (
    <li className={`flex items-center gap-2 px-3 py-2.5 sm:gap-3 sm:px-4 ${me ? 'bg-blue-50' : ''}`}>
      <span className={`tabular w-6 text-center text-sm font-medium ${me ? 'text-blue-700' : 'text-slate-500'}`}>{entry.rank}</span>
      <Avatar src={entry.avatar} name={entry.name} size="sm" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-sm font-medium text-slate-900">{entry.name}</span>
          {me && <span className="rounded-full bg-primary px-2 text-xs font-medium text-white">You</span>}
        </span>
        {me && target && <span className="block text-xs text-blue-700">{targetText(target)}</span>}
      </span>
      {entry.streak > 0 && (
        <span className="flex w-9 items-center gap-1 text-xs text-slate-500" title={`${entry.streak}-day streak`}>
          <FlameIcon className="size-4" /> {entry.streak}
        </span>
      )}
      <span className={`tabular w-18 text-right text-sm font-medium ${me ? 'text-blue-700' : 'text-slate-900'}`}>{formatMinutes(entry.minutes)}</span>
    </li>
  );
}

/** Student: who studied the most this month, in their shift or in the whole library. */
export default function StudentLeaderboard() {
  const { user } = useAuth();
  const toast = useToast();
  // 'library', or the id of one of the student's shifts. Unset = the first shift.
  const [tab, setTab] = useState(null);
  const params = tab === 'library' ? { scope: 'library' } : tab ? { scope: 'shift', shiftId: tab } : { scope: 'shift' };
  const { data, loading, error, refetch } = useFetch('/me/leaderboard', params);
  const [saving, setSaving] = useState(false);
  if (!data) return error ? <ErrorState message={error} onRetry={refetch} /> : <PageLoader />;

  const setVisible = async (visible) => {
    setSaving(true);
    try {
      const res = await api.put('/me/leaderboard/visibility', { visible });
      toast.success(res.data.message);
      await refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const { me, shifts, entries } = data;
  const tabs = shifts.length ? [...shifts.map((s) => ({ key: s._id, label: shifts.length > 1 ? s.name : 'My shift' })), { key: 'library', label: 'Whole library' }] : [];
  const active = tab || shifts[0]?._id;
  const rest = entries.slice(3);
  const outside = me.rank && !entries.some((e) => e.isMe) ? { rank: me.rank, name: user?.name, avatar: user?.avatar, minutes: me.minutes, streak: 0, isMe: true } : null;
  const onPodium = entries.slice(0, 3).some((e) => e.isMe);
  const status = !me.visible ? `Your name is hidden. You studied ${formatMinutes(me.minutes)} this month.` : !me.rank ? 'You are not on the list yet. Your next visit puts you on it.' : onPodium && me.target ? `You are ${targetText(me.target)}.` : '';

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="Top 10" description="Most hours studied at the library this month." />
      {tabs.length > 0 && (
        <div className="mb-4 flex gap-1 rounded-lg bg-slate-100 p-1" role="tablist">
          {tabs.map((t) => (
            <button key={t.key} type="button" role="tab" aria-selected={active === t.key} onClick={() => setTab(t.key)} className={`flex-1 rounded-md px-3 py-2 text-sm font-medium ${active === t.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}>
              {t.label}
            </button>
          ))}
        </div>
      )}
      {error && <p className="mb-3 text-sm text-danger">{error}</p>}
      <div className={loading ? 'opacity-60' : ''} aria-busy={loading}>
        <div className="mb-2 flex items-center justify-between">
          <h2 className="font-semibold text-slate-900">{formatDayKey(`${data.month}-15`, { day: undefined, month: 'long' })}</h2>
          <span className="text-xs text-slate-500">{daysLeftText(data.daysLeft)}</span>
        </div>
        {entries.length ? (
          <>
            <Podium entries={entries} />
            <ol className="divide-y divide-slate-100 overflow-hidden rounded-b-xl border border-slate-200 bg-white">
              {rest.map((e, i) => (
                <Row key={`${i}-${e.name}`} entry={e} target={me.target} />
              ))}
              {outside && <Row entry={outside} target={me.target} />}
            </ol>
          </>
        ) : (
          <Card>
            <EmptyState icon={Trophy} title="No study hours yet this month" description="The first students to check in show up here." />
          </Card>
        )}
        {status && <p className="mt-3 text-center text-sm text-slate-500">{status}</p>}
      </div>
      <Card className="mt-5">
        <Toggle label="Show my name" description="Turn off to hide yourself from this list" checked={me.visible} onChange={setVisible} disabled={saving} />
      </Card>
      <div className="mt-4 space-y-1 text-xs text-slate-500">
        <p>Hours are counted from check-in to check-out, and the list starts again on the 1st. &quot;My shift&quot; counts only hours in your own shift.</p>
        <p>Remember to check out: a visit that the library closes because it ran too long is not counted. Only students of your library can see this list.</p>
      </div>
    </div>
  );
}
