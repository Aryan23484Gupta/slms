import { useEffect, useState } from 'react';
import { Megaphone } from 'lucide-react';
import api from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { notifyAnnouncementsChanged } from '../../components/AnnouncementButton.jsx';
import { Badge, Card, EmptyState, PageHeader, Pagination } from '../../components/ui/index.js';
import { formatDateTime } from '../../utils/format.js';
import { LocalAdCard, useAds } from '../../components/AdSlot.jsx';

const TYPES = { general: 'General', schedule_change: 'Timing change', holiday: 'Holiday', urgent: 'Urgent' };
const TONE = { general: 'blue', schedule_change: 'violet', holiday: 'green', urgent: 'red' };

/** Student: every announcement their library posted. Opening the page marks them all as seen. */
export default function StudentAnnouncements() {
  const [page, setPage] = useState(1);
  const { data, body, pagination, loading } = useFetch('/announcements', { page, limit: 20 });
  const ads = useAds('student_announcements');
  const sponsor = ads?.show ? ads.local : null;
  // The sponsor card sits between items: after the 2nd announcement, or after the last one when there are fewer.
  const adAfter = data?.length ? Math.min(2, data.length) - 1 : -1;

  useEffect(() => {
    if (body?.unread > 0) api.post('/announcements/seen-all').then(notifyAnnouncementsChanged).catch(() => {});
  }, [body?.unread]);

  return (
    <>
      <PageHeader title="Announcements" description="Notices from your library." />
      <Card flush>
        {loading && !data ? (
          <div className="h-40 animate-pulse bg-slate-50" />
        ) : data?.length ? (
          <ul className="divide-y divide-slate-100">
            {data.map((a, i) => [
              <li key={a._id} className={`flex gap-3 px-5 py-4 ${a.isNew ? 'bg-blue-50/40' : ''}`}>
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${a.isNew ? 'bg-primary' : 'bg-slate-200'}`} aria-label={a.isNew ? 'New' : 'Seen'} />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-medium text-slate-900">{a.title}</p>
                    <Badge tone={TONE[a.type]}>{TYPES[a.type] || TYPES.general}</Badge>
                  </div>
                  <p className="mt-1 text-sm whitespace-pre-line text-slate-600">{a.message}</p>
                  <p className="mt-1.5 text-xs text-slate-400">
                    {formatDateTime(a.createdAt)}
                    {a.createdBy?.name ? ` · by ${a.createdBy.name}` : ''}
                  </p>
                </div>
              </li>,
              i === adAfter && sponsor ? (
                <li key="sponsored" className="bg-slate-50/60 px-3 py-3">
                  <LocalAdCard ad={sponsor} placement="student_announcements" className="shadow-none" />
                </li>
              ) : null,
            ])}
          </ul>
        ) : (
          <EmptyState icon={Megaphone} title="No announcements yet" />
        )}
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
    </>
  );
}
