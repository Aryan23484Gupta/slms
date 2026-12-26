import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronRight, Clock, Flame, Lock, Minus, Moon, Plus, Sunrise, X } from 'lucide-react';
import api, { getErrorMessage } from '../services/api.js';
import { useFetch } from '../hooks/useFetch.js';
import { useToast } from '../context/ToastContext.jsx';
import { formatDayKey, formatMinutes } from '../utils/format.js';
import { Button, Modal } from './ui/index.js';

export function FlameIcon({ active = true, className = 'size-5' }) {
  return <Flame className={`${className} shrink-0 ${active ? 'fill-amber-500 text-amber-500' : 'fill-slate-300 text-slate-300'}`} aria-hidden />;
}

/** Progress ring for today's goal. */
export function GoalRing({ minutes, goal }) {
  const r = 50;
  const length = 2 * Math.PI * r;
  const part = goal ? Math.min(1, minutes / goal) : 0;
  return (
    <div className="relative size-30 shrink-0" role="progressbar" aria-label="Today's study goal" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(part * 100)}>
      <svg viewBox="0 0 120 120" className="size-full -rotate-90" aria-hidden>
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="11" className="stroke-slate-200" />
        {part > 0 && <circle cx="60" cy="60" r={r} fill="none" strokeWidth="11" strokeLinecap="round" strokeDasharray={`${length * part} ${length}`} className={part >= 1 ? 'stroke-success' : 'stroke-primary'} />}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-lg font-bold text-slate-900">{formatMinutes(minutes)}</span>
        <span className="text-xs text-slate-500">of {formatMinutes(goal)}</span>
      </div>
    </div>
  );
}

const DAY_LABEL = { met: 'goal reached', running: 'in progress', holiday: 'weekly holiday', upcoming: 'upcoming', missed: 'goal not reached', none: 'before you joined' };
const DAY_STYLE = { met: 'bg-amber-500 text-white', running: 'border-2 border-primary text-blue-700' };

/** Monday to Sunday with a tick for every day that reached the goal. */
export function WeekStrip({ days }) {
  return (
    <ul className="flex justify-between gap-1">
      {days.map((d) => {
        const name = formatDayKey(d.date, { weekday: 'short', day: undefined, month: undefined, year: undefined });
        const label = `${name}: ${DAY_LABEL[d.status]}${d.minutes ? `, ${formatMinutes(d.minutes)}` : ''}`;
        return (
          <li key={d.date} className="text-center" title={label}>
            <span className="sr-only">{label}</span>
            <span className="block text-xs text-slate-500" aria-hidden>
              {name}
            </span>
            <span className={`mt-1 flex size-9 items-center justify-center rounded-full text-sm font-medium ${DAY_STYLE[d.status] || 'bg-slate-100 text-slate-500'}`} aria-hidden>
              {d.status === 'met' ? <Check className="size-4.5" strokeWidth={3} /> : d.status === 'missed' ? <X className="size-4" /> : Number(d.date.slice(8))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const BADGE_LOOK = {
  streak: { icon: Flame, tone: 'bg-amber-50 text-amber-700' },
  hours: { icon: Clock, tone: 'bg-violet-50 text-violet-700' },
  early: { icon: Sunrise, tone: 'bg-green-50 text-green-700' },
  night: { icon: Moon, tone: 'bg-blue-50 text-blue-700' },
};

export function BadgeIcon({ badge, className = 'size-13' }) {
  const look = BADGE_LOOK[badge.key.split('_')[0]] || BADGE_LOOK.streak;
  const Icon = badge.earned ? look.icon : Lock;
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full ${className} ${badge.earned ? look.tone : 'border border-dashed border-slate-300 bg-slate-50 text-slate-400'}`}>
      <Icon className="size-6" aria-hidden />
    </span>
  );
}

/** Change the daily goal in half-hour steps. */
export function GoalDialog({ open, onClose, current, limits, onSaved }) {
  const toast = useToast();
  const [minutes, setMinutes] = useState(current);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setMinutes(current);
  }, [open, current]);
  const move = (by) => setMinutes((m) => Math.min(limits.max, Math.max(limits.min, m + by)));

  const save = async () => {
    setBusy(true);
    try {
      const { data } = await api.put('/me/study-goal', { minutes });
      toast.success(data.message);
      onSaved();
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="sm"
      title="Daily goal"
      description="How long do you want to study each day?"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy} disabled={minutes === current}>
            Save goal
          </Button>
        </>
      }
    >
      <div className="flex items-center justify-center gap-5 py-2">
        <Button variant="secondary" size="icon" icon={Minus} onClick={() => move(-limits.step)} disabled={minutes <= limits.min} aria-label="Less time" />
        <span className="min-w-32 text-center text-3xl font-bold text-slate-900" aria-live="polite">
          {formatMinutes(minutes)}
        </span>
        <Button variant="secondary" size="icon" icon={Plus} onClick={() => move(limits.step)} disabled={minutes >= limits.max} aria-label="More time" />
      </div>
      <p className="mt-2 text-center text-xs text-slate-500">The new goal counts from today. Earlier days keep their old goal.</p>
    </Modal>
  );
}

/** Dashboard card. Shows nothing until the streak has loaded, so the dashboard never breaks because of it. */
export function StreakDashboardCard() {
  const { data: d } = useFetch('/me/streak');
  if (!d) return null;
  const { minutes, goalMinutes, met } = d.today;
  return (
    <Link to="/student/streak" className="card mt-5 flex items-center gap-4 p-4 hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:outline-none">
      <FlameIcon className="size-9" active={d.streak.current > 0} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-slate-900">{d.streak.current ? `${d.streak.current}-day study streak` : 'Start a study streak'}</span>
        <span className="block text-xs text-slate-500">
          Today: {formatMinutes(minutes)} of {formatMinutes(goalMinutes)}
        </span>
        <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-100">
          <span className={`block h-full rounded-full ${met ? 'bg-success' : 'bg-primary'}`} style={{ width: `${Math.min(100, (minutes / goalMinutes) * 100)}%` }} />
        </span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-slate-400" aria-hidden />
    </Link>
  );
}
