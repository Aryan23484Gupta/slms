import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, ChevronUp, Clock } from 'lucide-react';
import { useFetch } from '../hooks/useFetch.js';
import { todayKey } from '../utils/format.js';
import { Badge, Card } from './ui/index.js';

/**
 * Free places in a shift today. A shift is full when its capacity is used up, even if seats are
 * still unbooked, so the smaller of "unbooked seats" and "capacity left" is what a new student can get.
 */
export function shiftFreeCount(s) {
  return s.seatsTotal ? Math.min(s.seatsAvailable, s.capacityLeft) : s.capacityLeft;
}

/** Active shifts only, for the free seat views. */
export const activeShifts = (data) => (data?.shifts || []).filter((s) => s.status === 'active');

/** One-line summary for the dashboard card, e.g. "Morning 12 · Evening 30". */
export function shiftFreeSummary(shifts) {
  return shifts.map((s) => `${s.name} ${shiftFreeCount(s)}`).join(' · ');
}

function FreeSeatNumbers({ shiftId }) {
  const today = todayKey();
  const { data, loading, error } = useFetch(`/shifts/${shiftId}/seats`, { from: today, to: today });
  if (loading && !data) return <div className="h-8 animate-pulse rounded bg-slate-100" />;
  if (error) return <p className="text-xs text-danger">{error}</p>;
  const free = (data?.seats || []).filter((s) => s.state === 'available');
  if (!free.length) return <p className="text-xs text-slate-500">No unbooked seats in this shift today.</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {free.map((s) => (
        <span key={s._id} className="rounded-md bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700 ring-1 ring-green-200 ring-inset" title={`${s.floor} / ${s.room}`}>
          {s.number}
        </span>
      ))}
    </div>
  );
}

/** "Free seats by shift" card: free places per active shift today, with the free seat numbers on tap. */
export default function ShiftFreeSeats({ className = '' }) {
  const { data, loading } = useFetch('/shifts');
  const [open, setOpen] = useState(null);
  const shifts = activeShifts(data);
  if (!loading && !shifts.length) return null;

  return (
    <Card
      title="Free seats by shift"
      description="Today. Tap a shift to see which seats are free."
      className={className}
      actions={
        <Link to="/librarian/shifts" className="text-sm font-medium text-primary hover:underline">
          Manage shifts
        </Link>
      }
    >
      {loading && !data ? (
        <div className="h-24 animate-pulse rounded bg-slate-100" />
      ) : (
        <ul className="divide-y divide-slate-100">
          {shifts.map((s) => {
            const free = shiftFreeCount(s);
            const isOpen = open === s._id;
            return (
              <li key={s._id} className="py-2">
                <button type="button" onClick={() => setOpen(isOpen ? null : s._id)} className="flex w-full items-center gap-3 rounded-lg px-1 py-1 text-left hover:bg-slate-50" aria-expanded={isOpen}>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{s.name}</p>
                    <p className="flex items-center gap-1 text-xs text-slate-500">
                      <Clock className="size-3" aria-hidden />
                      {s.timeText}
                      {s.seatsTotal ? ` · ${s.seatsBooked} of ${s.seatsTotal} seats booked` : ` · ${s.enrolled} of ${s.capacity} places used`}
                    </p>
                  </div>
                  <Badge tone={free > 0 ? 'green' : 'red'}>{free > 0 ? `${free} free` : 'Full'}</Badge>
                  {isOpen ? <ChevronUp className="size-4 text-slate-400" aria-hidden /> : <ChevronDown className="size-4 text-slate-400" aria-hidden />}
                </button>
                {isOpen && (
                  <div className="mt-2 px-1">
                    {s.seatsTotal && s.capacityLeft < s.seatsAvailable ? <p className="mb-2 text-xs text-amber-700">Only {s.capacityLeft} more student(s) can join: the shift's capacity is {s.capacity}.</p> : null}
                    <FreeSeatNumbers shiftId={s._id} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
