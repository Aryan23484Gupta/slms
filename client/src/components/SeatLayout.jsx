import { SEAT_ORDER, SEAT_STATES } from '../utils/constants.js';

export function SeatLegend({ summary }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {SEAT_ORDER.map((key) => (
        <li key={key} className="flex items-center gap-1.5">
          <span className={`size-3 shrink-0 rounded border-2 ${SEAT_STATES[key].border} ${SEAT_STATES[key].tint}`} aria-hidden />
          {SEAT_STATES[key].label}
          {summary && <span className="tabular font-medium text-slate-900">{summary[key] || 0}</span>}
        </li>
      ))}
    </ul>
  );
}

function SeatCard({ seat, onSelect, selected }) {
  const state = SEAT_STATES[seat.status] || SEAT_STATES.available;
  const person = seat.currentOccupant?.name || seat.reservedFor?.name;
  const content = (
    <>
      <span className="text-sm font-semibold text-slate-900">{seat.number}</span>
      <span className="w-full truncate text-[11px] leading-tight text-slate-600">{state.label}</span>
      {person && <span className="w-full truncate text-[11px] leading-tight text-slate-500">{person}</span>}
    </>
  );
  const classes = `flex min-h-16 flex-col items-start rounded-lg border-2 px-2 py-1.5 text-left ${state.border} ${state.tint} ${selected ? 'ring-2 ring-slate-900 ring-offset-1' : ''}`;
  if (!onSelect) {
    return (
      <div className={classes} title={`Seat ${seat.number}: ${state.label}`}>
        {content}
      </div>
    );
  }
  return (
    <button type="button" onClick={() => onSelect(seat)} className={`${classes} transition hover:-translate-y-px hover:shadow-sm`} title={`Seat ${seat.number}: ${state.label}${person ? ` - ${person}` : ''}`}>
      {content}
    </button>
  );
}

/** Visual seating layout grouped by floor and room. */
export default function SeatLayout({ seats = [], onSelect, selectedId }) {
  const groups = [];
  const index = new Map();
  for (const seat of seats) {
    const key = `${seat.floor}|||${seat.room}`;
    if (!index.has(key)) {
      index.set(key, { floor: seat.floor, room: seat.room, seats: [] });
      groups.push(index.get(key));
    }
    index.get(key).seats.push(seat);
  }
  return (
    <div className="space-y-6">
      {groups.map((g) => {
        const free = g.seats.filter((s) => s.status === 'available').length;
        return (
          <section key={`${g.floor}-${g.room}`}>
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-800">
                {g.floor} <span className="font-normal text-slate-400">/</span> {g.room}
              </h3>
              <span className="text-xs text-slate-500">
                {free} of {g.seats.length} available
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8">
              {g.seats.map((seat) => (
                <SeatCard key={seat._id} seat={seat} onSelect={onSelect} selected={selectedId === seat._id} />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}
