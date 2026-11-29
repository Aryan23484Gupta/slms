import { Armchair } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { SeatSegmentedBar } from '../../components/charts/Charts.jsx';
import { Badge, Card, EmptyState, ErrorState, PageHeader, PageLoader } from '../../components/ui/index.js';
import { formatDate, formatTime } from '../../utils/format.js';

export default function StudentSeat() {
  const { data: d, loading, error, refetch } = useFetch('/me/seat');
  if (loading && !d) return <PageLoader />;
  if (error && !d) return <ErrorState message={error} onRetry={refetch} />;
  return (
    <>
      <PageHeader title="Seat information" />
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Right now">
          {d.isInside ? (
            d.current ? (
              <div className="flex items-center gap-4">
                <div className="flex size-16 items-center justify-center rounded-xl border-2 border-seat-occupied bg-blue-50 text-lg font-semibold text-slate-900">{d.current.number}</div>
                <div>
                  <p className="font-medium text-slate-900">
                    {d.current.floor} / {d.current.room}
                  </p>
                  <p className="text-sm text-slate-500">Checked in at {formatTime(d.checkIn)}</p>
                </div>
              </div>
            ) : (
              <p className="text-sm text-slate-600">You are inside the library (since {formatTime(d.checkIn)}) but no seat is assigned. Ask the librarian for a seat.</p>
            )
          ) : (
            <EmptyState icon={Armchair} title="You are not inside the library" description="A seat is given when you check in." />
          )}
        </Card>
        <Card title="Your seat plan">
          <p className="text-sm text-slate-700">
            Seat type: <Badge tone={d.seatType === 'fixed' ? 'amber' : 'blue'}>{d.seatType === 'fixed' ? 'Fixed seat' : 'Flexible seat'}</Badge>
          </p>
          {d.reserved ? (
            <div className="mt-4 flex items-center gap-4">
              <div className="flex size-16 items-center justify-center rounded-xl border-2 border-seat-reserved bg-amber-50 text-lg font-semibold text-slate-900">{d.reserved.number}</div>
              <div>
                <p className="font-medium text-slate-900">
                  {d.reserved.floor} / {d.reserved.room}
                </p>
                <p className="text-sm text-slate-500">Reserved for you until {formatDate(d.reserved.reservedUntil)}</p>
              </div>
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-500">{d.seatType === 'fixed' ? 'Your fixed seat will be assigned by the librarian.' : 'You get any free seat when you check in.'}</p>
          )}
        </Card>
        <Card title="Library seat availability" className="lg:col-span-2">
          <SeatSegmentedBar summary={d.librarySeats} />
        </Card>
      </div>
    </>
  );
}
