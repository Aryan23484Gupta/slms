import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { CalendarClock, Megaphone, Sun, TriangleAlert, X } from 'lucide-react';
import api from '../services/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatTime } from '../utils/format.js';
import Button from './ui/Button.jsx';

const TYPES = {
  urgent: { label: 'Urgent', Icon: TriangleAlert, badge: 'bg-red-50 text-red-700', bar: 'border-l-red-600' },
  holiday: { label: 'Holiday', Icon: Sun, badge: 'bg-amber-50 text-amber-700', bar: 'border-l-amber-500' },
  schedule_change: { label: 'Timing change', Icon: CalendarClock, badge: 'bg-violet-50 text-violet-700', bar: 'border-l-violet-600' },
  general: { label: 'Announcement', Icon: Megaphone, badge: 'bg-blue-50 text-blue-700', bar: 'border-l-blue-600' },
};

/**
 * Student-only popup with today's new announcements from their library. Checked when the portal
 * opens and when the tab becomes visible again; each announcement is shown once (the server
 * records it as seen as soon as the popup appears), matching the mobile app.
 */
export default function AnnouncementPopup({ announcementsPath = '/student/announcements' }) {
  const { user, library } = useAuth();
  const [items, setItems] = useState([]);
  const busy = useRef(false);
  const okRef = useRef(null);
  const navigate = useNavigate();

  const check = useCallback(async () => {
    if (user?.role !== 'student' || busy.current) return;
    busy.current = true;
    try {
      const { data } = await api.get('/announcements/unseen');
      const fresh = data.data || [];
      if (fresh.length) {
        setItems((current) => {
          const known = new Set(current.map((a) => a._id));
          return [...current, ...fresh.filter((a) => !known.has(a._id))];
        });
        api.post('/announcements/seen', { ids: fresh.map((a) => a._id) }).catch(() => {});
      }
    } catch {
      /* best effort: try again next time */
    } finally {
      busy.current = false;
    }
  }, [user?.role]);

  useEffect(() => {
    check();
    const onVisible = () => document.visibilityState === 'visible' && check();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [check]);

  const open = items.length > 0;
  const close = useCallback(() => setItems([]), []);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && close();
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    setTimeout(() => okRef.current?.focus(), 30);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, close]);

  if (!open) return null;
  const many = items.length > 1;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="announcement-popup-title">
      <div className="absolute inset-0 bg-slate-900/50 backdrop-blur-[2px]" onClick={close} aria-hidden />
      <div className="relative flex max-h-[85vh] w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="relative flex flex-col items-center gap-1.5 bg-linear-to-br from-primary to-primary-dark px-6 pt-6 pb-5 text-center text-white">
          <button type="button" onClick={close} className="absolute top-3 right-3 rounded-md p-1 text-white/80 hover:bg-white/15 hover:text-white" aria-label="Close">
            <X className="size-5" />
          </button>
          <div className="mb-1 flex size-14 items-center justify-center rounded-full border border-white/35 bg-white/15">
            <Megaphone className="size-7" aria-hidden />
          </div>
          <p className="text-[11px] font-bold tracking-wider text-blue-100 uppercase">{many ? `${items.length} new announcements today` : 'New announcement today'}</p>
          <h2 id="announcement-popup-title" className="max-w-full truncate text-lg font-semibold">
            {library?.name || 'Your library'}
          </h2>
        </div>

        <div className="space-y-3 overflow-y-auto p-4">
          {items.map((a) => {
            const t = TYPES[a.type] || TYPES.general;
            return (
              <article key={a._id} className={`space-y-1.5 rounded-xl border-l-4 bg-slate-50 p-4 ${t.bar}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${t.badge}`}>
                    <t.Icon className="size-3.5" aria-hidden /> {t.label}
                  </span>
                  <span className="text-xs text-slate-500">{formatTime(a.createdAt)}</span>
                </div>
                <h3 className="font-semibold text-slate-900">{a.title}</h3>
                <p className="text-sm whitespace-pre-line text-slate-600">{a.message}</p>
                {a.createdBy?.name && <p className="text-xs text-slate-500">— {a.createdBy.name}</p>}
              </article>
            );
          })}
        </div>

        <div className="flex flex-col gap-1 px-4 pt-1 pb-4">
          <Button ref={okRef} className="w-full" onClick={close}>
            Got it
          </Button>
          <Button
            variant="link"
            className="self-center"
            onClick={() => {
              close();
              navigate(announcementsPath);
            }}
          >
            See all announcements
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
