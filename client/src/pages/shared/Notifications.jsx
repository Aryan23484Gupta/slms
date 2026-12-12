import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import api, { getErrorMessage } from '../../services/api.js';
import { useFetch } from '../../hooks/useFetch.js';
import { notifyNotificationsChanged } from '../../components/NotificationBell.jsx';
import { useToast } from '../../context/ToastContext.jsx';
import { Badge, Button, Card, ConfirmDialog, EmptyState, PageHeader, Pagination, Tabs } from '../../components/ui/index.js';
import { capitalize, formatDateTime } from '../../utils/format.js';

export default function Notifications() {
  const toast = useToast();
  const navigate = useNavigate();
  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [clearing, setClearing] = useState(false);
  const { data, body, pagination, loading, refetch, setBody } = useFetch('/notifications', { unread: filter === 'unread' ? 'true' : undefined, page, limit: 20 });

  const open = async (n) => {
    if (!n.isRead) {
      await api.patch(`/notifications/${n._id}/read`).catch(() => {});
      setBody((b) => ({ ...b, unread: Math.max(0, (b.unread || 1) - 1), data: b.data.map((x) => (x._id === n._id ? { ...x, isRead: true } : x)) }));
      notifyNotificationsChanged();
    }
    if (n.link) navigate(n.link);
  };

  const markAll = async () => {
    try {
      const { data: res } = await api.patch('/notifications/read-all');
      toast.success(res.message);
      notifyNotificationsChanged();
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const clearAll = async () => {
    try {
      const { data: res } = await api.delete('/notifications');
      toast.success(res.message);
      notifyNotificationsChanged();
      setPage(1);
      refetch();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setClearing(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Registration, membership, payment and library updates."
        actions={
          <>
            {body?.unread > 0 && (
              <Button variant="secondary" icon={CheckCheck} onClick={markAll}>
                Mark all as read
              </Button>
            )}
            {pagination?.total > 0 && filter === 'all' && <Button variant="secondary" size="icon" icon={Trash2} onClick={() => setClearing(true)} aria-label="Clear all notifications" title="Clear all notifications" />}
          </>
        }
      />
      <Tabs
        value={filter}
        onChange={(f) => {
          setFilter(f);
          setPage(1);
        }}
        tabs={[
          { key: 'all', label: 'All' },
          { key: 'unread', label: 'Unread', count: body?.unread ?? undefined },
        ]}
      />
      <Card flush>
        {loading && !data ? (
          <div className="h-40 animate-pulse bg-slate-50" />
        ) : data?.length ? (
          <ul className="divide-y divide-slate-100">
            {data.map((n) => (
              <li key={n._id}>
                <button type="button" onClick={() => open(n)} className={`flex w-full gap-3 px-5 py-4 text-left hover:bg-slate-50 ${n.isRead ? '' : 'bg-blue-50/40'}`}>
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.isRead ? 'bg-slate-200' : 'bg-primary'}`} aria-label={n.isRead ? 'Read' : 'Unread'} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-medium text-slate-900">{n.title}</span>
                      <Badge>{capitalize(n.type)}</Badge>
                    </span>
                    <span className="mt-1 block text-sm text-slate-600">{n.message}</span>
                    <span className="mt-1 block text-xs text-slate-400">{formatDateTime(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState icon={Bell} title={filter === 'unread' ? 'No unread notifications' : 'No notifications yet'} />
        )}
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
      <ConfirmDialog open={clearing} onClose={() => setClearing(false)} onConfirm={clearAll} tone="danger" title="Clear all notifications?" message="Every notification in this list is deleted. This cannot be undone." confirmLabel="Clear all" />
    </>
  );
}
