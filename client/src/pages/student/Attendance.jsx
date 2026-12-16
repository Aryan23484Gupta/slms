import { useEffect, useState } from 'react';
import { CalendarCheck } from 'lucide-react';
import { useFetch } from '../../hooks/useFetch.js';
import { Badge, Card, DataTable, DateRangeFilter, EmptyState, PageHeader, Pagination, StatCard, rangeFor } from '../../components/ui/index.js';
import { formatDayKey, formatMinutes, formatTime } from '../../utils/format.js';
import AdSlot from '../../components/AdSlot.jsx';

export default function StudentAttendance() {
  const [range, setRange] = useState({ preset: '30d', ...rangeFor('30d') });
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [range.from, range.to]);
  const { data, body, pagination, loading } = useFetch('/me/attendance', { from: range.from, to: range.to, page, limit: 20 });
  const s = body?.summary;
  return (
    <>
      <PageHeader title="Attendance history" description="Every check-in and check-out recorded at your library." />
      <div className="mb-4">
        <DateRangeFilter value={range} onChange={setRange} />
      </div>
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Days present" value={s ? `${s.daysPresent} / ${s.openDays}` : ''} loading={!s} hint="Open days since you joined" />
        <StatCard label="Attendance" value={s ? `${s.attendancePercent}%` : ''} loading={!s} tone="green" />
        <StatCard label="Total study time" value={s ? formatMinutes(s.totalMinutes) : ''} loading={!s} tone="violet" />
        <StatCard label="Average per day" value={s ? formatMinutes(s.avgMinutesPerDay) : ''} loading={!s} tone="slate" />
      </div>
      <Card flush>
        <DataTable
          columns={[
            { key: 'date', header: 'Date', render: (a) => formatDayKey(a.date, { weekday: 'short' }) },
            { key: 'in', header: 'Check-in', render: (a) => formatTime(a.checkIn) },
            {
              key: 'out',
              header: 'Check-out',
              render: (a) =>
                a.status === 'in' ? (
                  <Badge tone="green" dot>
                    Inside
                  </Badge>
                ) : (
                  <>
                    {formatTime(a.checkOut)}
                    {a.autoClosed && <span className="ml-1 text-xs text-amber-700">(auto)</span>}
                  </>
                ),
            },
            { key: 'duration', header: 'Duration', render: (a) => (a.status === 'out' ? formatMinutes(a.durationMinutes) : '-') },
            { key: 'seat', header: 'Seat', render: (a) => a.seatNumber || '-' },
          ]}
          rows={data || []}
          loading={loading}
          minWidth={560}
          empty={<EmptyState icon={CalendarCheck} title="No visits in this period" />}
        />
        <Pagination pagination={pagination} onPageChange={setPage} />
      </Card>
      <AdSlot placement="student_study_hours" />
      <p className="mt-3 text-xs text-slate-500">Late-night visits that end after midnight are counted on the day you checked in. “Auto” means the visit was closed automatically because no check-out was recorded.</p>
    </>
  );
}
