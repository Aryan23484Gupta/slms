import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bell } from 'lucide-react';
import api from '../services/api.js';
import { formatDateTime } from '../utils/format.js';

const CHANGED_EVENT = 'slms:notifications-changed';

/** Tells the header bell to re-read the unread count (call after marking notifications read elsewhere). */
export function notifyNotificationsChanged() {
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

export default function NotificationBell({ pagePath }) {
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const rootRef = useRef(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const loadCount = useCallback(() => {
    api
      .get('/notifications/unread-count')
      .then(({ data }) => setUnread(data.data.unread))
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadCount();
    const timer = setInterval(loadCount, 60_000);
    const onFocus = () => loadCount();
    const onVisible = () => document.visibilityState === 'visible' && loadCount();
    window.addEventListener('focus', onFocus);
    window.addEventListener(CHANGED_EVENT, onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener(CHANGED_EVENT, onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [loadCount]);

  // New notifications usually follow an action (payment, approval...), so re-check on every page change.
  useEffect(() => {
    loadCount();
    setOpen(false);
  }, [pathname, loadCount]);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setLoadingItems(true);
    api
      .get('/notifications', { params: { limit: 6 } })
      .then(({ data }) => {
        if (!alive) return;
        setItems(data.data);
        if (typeof data.unread === 'number') setUnread(data.unread);
      })
      .catch(() => {})
      .finally(() => alive && setLoadingItems(false));
    const onDoc = (e) => !rootRef.current?.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      alive = false;
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const openItem = async (n) => {
    setOpen(false);
    if (!n.isRead) {
      setItems((list) => list.map((x) => (x._id === n._id ? { ...x, isRead: true } : x)));
      setUnread((c) => Math.max(0, c - 1));
      await api.patch(`/notifications/${n._id}/read`).catch(() => {});
      loadCount();
    }
    if (n.link) {
      if (/^https?:\/\//i.test(n.link)) window.open(n.link, '_blank', 'noopener');
      else navigate(n.link);
    }
  };

  const markAll = async () => {
    setItems((list) => list.map((n) => ({ ...n, isRead: true })));
    setUnread(0);
    await api.patch('/notifications/read-all').catch(() => {});
    loadCount();
  };

  return (
    <div ref={rootRef} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800" aria-label={`Notifications${unread ? ` (${unread} unread)` : ''}`} aria-expanded={open} aria-haspopup="true" title="Notifications">
        <Bell className="size-5" />
        {unread > 0 && <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Notifications</p>
            {unread > 0 && (
              <button type="button" onClick={markAll} className="text-xs font-medium text-primary hover:underline">
                Mark all read
              </button>
            )}
          </div>
          <ul className="max-h-80 overflow-y-auto">
            {loadingItems && items.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-400">Loading...</li>}
            {!loadingItems && items.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-500">You&apos;re all caught up</li>}
            {items.map((n) => (
              <li key={n._id}>
                <button type="button" onClick={() => openItem(n)} className="flex w-full gap-3 border-b border-slate-50 px-4 py-3 text-left hover:bg-slate-50">
                  <span className={`mt-1.5 size-2 shrink-0 rounded-full ${n.isRead ? 'bg-transparent' : 'bg-primary'}`} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-slate-900">{n.title}</span>
                    <span className="line-clamp-2 block text-xs text-slate-600">{n.message}</span>
                    <span className="mt-1 block text-[11px] text-slate-400">{formatDateTime(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Link to={pagePath} onClick={() => setOpen(false)} className="block rounded-b-xl px-4 py-2.5 text-center text-sm font-medium text-primary hover:bg-slate-50">
            View all
          </Link>
        </div>
      )}
    </div>
  );
}
