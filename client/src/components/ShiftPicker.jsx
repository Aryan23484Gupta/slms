import { Armchair, CheckCircle2, Clock, Users } from 'lucide-react';
import { useFetch } from '../hooks/useFetch.js';
import { formatCurrency } from '../utils/format.js';
import { Badge, Select } from './ui/index.js';

/** "05:00 AM - 11:00 AM" style label from a shift (server sends timeText). */
export const shiftTime = (s) => s?.timeText || (s?.startTime ? `${s.startTime} - ${s.endTime}` : '');

/** Do two daily windows overlap? (mirrors server/services/shifts.js) */
export function shiftsOverlap(a, b) {
  const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const parts = (s) => {
    const st = toMin(s.startTime);
    const en = toMin(s.endTime);
    if (en > st) return [[st, en]];
    return [
      [st, 1440],
      [0, en],
    ];
  };
  return parts(a).some(([as, ae]) => parts(b).some(([bs, be]) => as < be && bs < ae));
}

/** Seat dropdown for one shift: "Auto-assign" or any seat that is free in that shift for the period. */
export function ShiftSeatSelect({ shift, url, params, value, onChange, label }) {
  const { data, loading, error } = useFetch(url, params, { keepPrevious: false });
  const seats = data?.seats || [];
  const free = seats.filter((s) => s.available ?? s.state === 'available');
  const options = [
    { value: '', label: free.length ? `Auto-assign (first free seat)` : seats.length ? 'No seat free - join without a seat' : 'No seats set up' },
    ...free.map((s) => ({ value: s._id, label: `Seat ${s.number}${s.floor || s.room ? ` · ${[s.floor, s.room].filter(Boolean).join(', ')}` : ''}` })),
  ];
  return (
    <div>
      <Select
        label={label || `Seat in ${shift.name}`}
        value={value || ''}
        onChange={(e) => onChange(e.target.value || undefined)}
        options={options}
        disabled={loading}
        hint={loading ? 'Loading seats…' : error ? error : `${free.length} of ${seats.length} seats free in this shift`}
      />
      {value && !free.some((s) => s._id === value) && !loading && <p className="mt-1 text-xs text-danger">This seat is no longer free. Choose another seat.</p>}
    </div>
  );
}

/**
 * Lets a student (or librarian) choose one shift, or several non-overlapping shifts when the library
 * allows combined memberships, and a seat in each. `value` is [{ shiftId, seatId }].
 */
export default function ShiftPicker({ shifts = [], allowMultiple = false, value = [], onChange, seatUrl, seatParams, priceKey = 'planPrice', allowUnavailableIds = [], hideSeats = false }) {
  const selectedIds = value.map((v) => v.shiftId);
  const toggle = (shift) => {
    if (selectedIds.includes(shift._id)) return onChange(value.filter((v) => v.shiftId !== shift._id));
    if (!allowMultiple) return onChange([{ shiftId: shift._id }]);
    const kept = value.filter((v) => {
      const other = shifts.find((s) => s._id === v.shiftId);
      return other && !shiftsOverlap(other, shift);
    });
    return onChange([...kept, { shiftId: shift._id }]);
  };
  const setSeat = (shiftId, seatId) => onChange(value.map((v) => (v.shiftId === shiftId ? { ...v, seatId } : v)));

  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="label">{allowMultiple ? 'Choose one or more shifts' : 'Choose a shift'}</legend>
        {allowMultiple && <p className="mb-2 text-xs text-slate-500">You can combine shifts that do not overlap (for example Morning + Evening).</p>}
        <div className="grid gap-2 sm:grid-cols-2">
          {shifts.map((s) => {
            const selected = selectedIds.includes(s._id);
            const unavailable = !s.isAvailable && !allowUnavailableIds.includes(s._id);
            return (
              <button
                key={s._id}
                type="button"
                disabled={unavailable && !selected}
                onClick={() => toggle(s)}
                aria-pressed={selected}
                className={`rounded-lg border p-3 text-left transition-colors ${selected ? 'border-primary bg-primary-soft ring-1 ring-primary' : 'border-slate-200 hover:bg-slate-50'} ${unavailable && !selected ? 'cursor-not-allowed opacity-50' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="font-medium text-slate-900">{s.name}</span>
                  {selected ? <CheckCircle2 className="size-4 text-primary" aria-hidden /> : s[priceKey] !== undefined && <span className="text-sm font-semibold text-slate-900">{formatCurrency(s[priceKey])}</span>}
                </div>
                <p className="mt-1 flex items-center gap-1 text-xs text-slate-600">
                  <Clock className="size-3.5" aria-hidden /> {shiftTime(s)}
                </p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {unavailable ? (
                    <Badge tone="red">{s.status === 'inactive' ? 'Not available' : 'Full'}</Badge>
                  ) : (
                    <>
                      <Badge tone="green">
                        <Users className="size-3" aria-hidden /> {s.capacityLeft} place{s.capacityLeft === 1 ? '' : 's'} left
                      </Badge>
                      {s.seatsTotal > 0 && (
                        <Badge tone="blue">
                          <Armchair className="size-3" aria-hidden /> {s.seatsAvailable} seat{s.seatsAvailable === 1 ? '' : 's'} free
                        </Badge>
                      )}
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </fieldset>
      {!hideSeats && value.length > 0 && seatUrl && (
        <div className="grid gap-3 sm:grid-cols-2">
          {value.map((v) => {
            const shift = shifts.find((s) => s._id === v.shiftId);
            if (!shift) return null;
            return <ShiftSeatSelect key={v.shiftId} shift={shift} url={seatUrl(v.shiftId)} params={seatParams} value={v.seatId} onChange={(seatId) => setSeat(v.shiftId, seatId)} />;
          })}
        </div>
      )}
    </div>
  );
}
