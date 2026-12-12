import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Megaphone } from 'lucide-react';
import api from '../services/api.js';
import { formatDateTime } from '../utils/format.js';

const CHANGED_EVENT = 'slms:announcements-changed';

/** Tells the header announcement icon to re-read its unread count. */
export function notifyAnnouncementsChanged() {
  window.dispatchEvent(new Event(CHANGED_EVENT));
}

const iconClass = 'relative rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800';

/**
 * Header megaphone, left of the bell. Librarians: opens their Announcements page.
 * Students: a dropdown with the library's latest announcements and an unread badge; opening it marks
 * them as seen. Other roles have no library announcements, so nothing is shown.
 */
export default function AnnouncementButton({ role }) {
  if (role === 'librarian') return <LibrarianAnnouncementLink />;
  if (role === 'student') return <StudentAnnouncements />;
  return null;
}

function LibrarianAnnouncementLink() {
  const { pathname } = useLocation();
  const active = pathname.startsWith('/librarian/announcements');
  return (
    <Link to="/librarian/announcements" className={`${iconClass} ${active ? 'bg-slate-100 text-primary' : ''}`} aria-label="Announcements" title="Announcements" aria-current={active ? 'page' : undefined}>
      <Megaphone className="size-5" />
    </Link>
  );
}

function StudentAnnouncements() {
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const rootRef = useRef(null);
  const { pathname } = useLocation();

  const loadCount = useCallback(() => {
    api
      .get('/announcements/unread-count')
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

  useEffect(() => {
    loadCount();
    setOpen(false);
  }, [pathname, loadCount]);

  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    setLoadingItems(true);
    api
      .get('/announcements', { params: { limit: 6 } })
      .then(({ data }) => {
        if (!alive) return;
        setItems(data.data);
        // Opening the list counts as reading them; the dots stay visible until the panel closes.
        if (data.unread > 0) api.post('/announcements/seen-all').then(() => alive && setUnread(0)).catch(() => {});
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

  return (
    <div ref={rootRef} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className={iconClass} aria-label={`Announcements${unread ? ` (${unread} new)` : ''}`} aria-expanded={open} aria-haspopup="true" title="Announcements">
        <Megaphone className="size-5" />
        {unread > 0 && <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-1.5rem)] rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Announcements</p>
          </div>
          <ul className="max-h-80 overflow-y-auto">
            {loadingItems && items.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-400">Loading...</li>}
            {!loadingItems && items.length === 0 && <li className="px-4 py-8 text-center text-sm text-slate-500">No announcements from your library yet</li>}
            {items.map((a) => (
              <li key={a._id} className="flex gap-3 border-b border-slate-50 px-4 py-3">
                <span className={`mt-1.5 size-2 shrink-0 rounded-full ${a.isNew ? 'bg-primary' : 'bg-transparent'}`} aria-hidden />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-slate-900">{a.title}</span>
                  <span className="line-clamp-3 block text-xs whitespace-pre-line text-slate-600">{a.message}</span>
                  <span className="mt-1 block text-[11px] text-slate-400">{formatDateTime(a.createdAt)}</span>
                </span>
              </li>
            ))}
          </ul>
          <Link to="/student/announcements" onClick={() => setOpen(false)} className="block rounded-b-xl px-4 py-2.5 text-center text-sm font-medium text-primary hover:bg-slate-50">
            View all
          </Link>
        </div>
      )}
    </div>
  );
}
